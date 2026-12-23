-- XML values come from the frozen document. PostgreSQL escapes text and attributes.
create function trainer_billing.ubl_party(p jsonb, country text) returns xml
language sql immutable set search_path='' as $$
 select xmlelement(name "cac:Party",
   xmlelement(name "cbc:EndpointID",xmlattributes('0225' as "schemeID"),p->>'routing_address'),
   xmlelement(name "cac:PostalAddress",xmlelement(name "cbc:StreetName",p->>'address'),
     xmlelement(name "cac:Country",xmlelement(name "cbc:IdentificationCode",country))),
   case when nullif(p->>'vat_number','') is not null then xmlelement(name "cac:PartyTaxScheme",
     xmlelement(name "cbc:CompanyID",p->>'vat_number'),xmlelement(name "cac:TaxScheme",xmlelement(name "cbc:ID",'VAT')))
   when nullif(p->>'siren','') is not null then xmlelement(name "cac:PartyTaxScheme",
     xmlelement(name "cbc:CompanyID",p->>'siren'),xmlelement(name "cac:TaxScheme",xmlelement(name "cbc:ID",'TAX'))) end,
   xmlelement(name "cac:PartyLegalEntity",xmlelement(name "cbc:RegistrationName",p->>'name'),
     case when nullif(p->>'siren','') is not null then xmlelement(name "cbc:CompanyID",xmlattributes('0002' as "schemeID"),p->>'siren') end))
$$;

create function trainer_billing.ubl_category(regime text,rate numeric,reason boolean) returns xml
language sql immutable set search_path='' as $$
 select xmlconcat(xmlelement(name "cbc:ID",case when regime='standard' then 'S' else 'E' end),
   xmlelement(name "cbc:Percent",rate),
   case when reason and regime<>'standard' then xmlelement(name "cbc:TaxExemptionReason",
     case regime when 'franchise' then 'Franchise en base de TVA' when 'training_exempt' then 'Exonération des prestations de formation professionnelle' end) end,
   xmlelement(name "cac:TaxScheme",xmlelement(name "cbc:ID",'VAT')))
$$;

create or replace function trainer_billing.ubl(s jsonb) returns text language plpgsql immutable set search_path='' as $$
declare
  a jsonb:=s->'amounts'; credit boolean:=s->>'kind'='credit'; line jsonb; band jsonb; deposit jsonb;
  header xml; lines xml; subtotals xml; adjustments xml; part xml; totals xml;
  qty xml; price numeric; ext numeric:=0; allowance numeric:=0; idx integer:=0; u text;
  root text:=case when credit then 'CreditNote' else 'Invoice' end; refs xml;
begin
  if s->'simulation' is distinct from 'false'::jsonb or coalesce(s->>'kind','') not in ('invoice','credit') or s->>'number' is null or a->>'currency' is distinct from 'EUR'
    then raise exception 'BILLING_UBL_LEGAL_FIELDS'; end if;
  if coalesce(s->>'recovery_notice','')='' or coalesce(s->>'penalty_notice','')='' or coalesce(s->>'discount_notice','')=''
   or coalesce(s->'buyer'->>'routing_address','')='' or coalesce(s->'seller'->>'routing_address','')='' then raise exception 'BILLING_UBL_LEGAL_FIELDS'; end if;
  if (select count(*) from jsonb_each(a->'vat_breakdown') where value->>'regime'<>'standard')>1 then
    raise exception 'BILLING_UBL_REVIEW_EXEMPTIONS'; end if;
  if nullif(s->>'original_number','') is not null then
    refs:=xmlelement(name "cac:BillingReference",xmlelement(name "cac:InvoiceDocumentReference",xmlelement(name "cbc:ID",s->>'original_number'),xmlelement(name "cbc:IssueDate",s->>'original_date')));
  end if;
  for deposit in select value from jsonb_array_elements(a->'deposits') loop
    refs:=xmlconcat(refs,xmlelement(name "cac:BillingReference",xmlelement(name "cac:InvoiceDocumentReference",xmlelement(name "cbc:ID",deposit->>'number'),xmlelement(name "cbc:IssueDate",deposit->>'issued_on'))));
    for band in select value from jsonb_each(deposit->'amounts'->'vat_breakdown') order by key loop
      allowance:=allowance+(band->>'net')::numeric;
      adjustments:=xmlconcat(adjustments,xmlelement(name "cac:AllowanceCharge",xmlelement(name "cbc:ChargeIndicator",false),
        xmlelement(name "cbc:AllowanceChargeReason",'Acompte '||(deposit->>'number')),
        xmlelement(name "cbc:Amount",xmlattributes('EUR' as "currencyID"),band->>'net'),
        xmlelement(name "cac:TaxCategory",trainer_billing.ubl_category(band->>'regime',(band->>'rate')::numeric,false))));
    end loop;
  end loop;
  header:=xmlconcat(xmlelement(name "cbc:CustomizationID",'urn:cen.eu:en16931:2017'),
    xmlelement(name "cbc:ProfileID",(case a->>'category' when 'goods' then 'B' when 'mixed' then 'M' else 'S' end)||
      (case when jsonb_array_length(coalesce(a->'deposits','[]'))>0 then '4'
       when coalesce(s->>'electronic_framework',s->>'service_framework')='subcontract' then '5'
       when coalesce(s->>'electronic_framework',s->>'service_framework')='joint' then '6' else '1' end)),
    xmlelement(name "cbc:ID",s->>'number'),
    xmlelement(name "cbc:IssueDate",s->>'issued_on'),
    case when not credit then xmlelement(name "cbc:DueDate",s->>'due_date') end,
    case when credit then xmlelement(name "cbc:CreditNoteTypeCode",'381') else xmlelement(name "cbc:InvoiceTypeCode",
      case s->>'kind' when 'deposit' then '386' when 'correction' then '384' else '380' end) end,
    xmlelement(name "cbc:Note",concat_ws(E'\n','#PMT#'||(s->>'recovery_notice'),'#PMD#'||(s->>'penalty_notice'),'#AAB#'||(s->>'discount_notice'),
      '#AAI#'||(case when credit then s->>'credit_reason' else 'Prestations de services' end),nullif(s->>'notices',''),nullif(s->>'notes',''),nullif(s->>'framework_label',''))),
    xmlelement(name "cbc:DocumentCurrencyCode",'EUR'),
    case when nullif(s->>'reference','') is not null then xmlelement(name "cbc:BuyerReference",s->>'reference') end,
    case when nullif(s->>'service_start','') is not null then xmlelement(name "cac:InvoicePeriod",
      xmlelement(name "cbc:StartDate",s->>'service_start'),xmlelement(name "cbc:EndDate",s->>'service_date')) end,refs,
    xmlelement(name "cac:AccountingSupplierParty",trainer_billing.ubl_party(case when s->'seller'->'print_identity'->>'status'='ei' then
      (s->'seller')||jsonb_build_object('name',(s->'seller'->'print_identity'->>'civil_name')||' EI') else s->'seller' end,'FR')),
    xmlelement(name "cac:AccountingCustomerParty",trainer_billing.ubl_party(s->'buyer',s->'buyer'->>'country')),
    xmlelement(name "cac:Delivery",xmlelement(name "cbc:ActualDeliveryDate",s->>'service_date'),
      case when jsonb_typeof(s->'ship_to')='object' then xmlelement(name "cac:DeliveryLocation",
        xmlelement(name "cac:Address",xmlelement(name "cbc:StreetName",s->'ship_to'->>'street'),
          xmlelement(name "cbc:CityName",s->'ship_to'->>'city'),xmlelement(name "cbc:PostalZone",s->'ship_to'->>'postal'),
          xmlelement(name "cac:Country",xmlelement(name "cbc:IdentificationCode",s->'ship_to'->>'country')))) end),
    case when a->>'transfer_iban' is not null then xmlelement(name "cac:PaymentMeans",
      xmlelement(name "cbc:PaymentMeansCode",'30'),xmlelement(name "cac:PayeeFinancialAccount",
       xmlelement(name "cbc:ID",a->>'transfer_iban'))) end,
    xmlelement(name "cac:PaymentTerms",xmlelement(name "cbc:Note",s->>'terms')),adjustments);
  for line in select value from jsonb_array_elements(a->'lines') loop
    idx:=idx+1; ext:=ext+(line->>'net')::numeric;
    u:=case lower(btrim(line->>'unit')) when 'heure' then 'HUR' when 'heures' then 'HUR' when 'h' then 'HUR' when 'hour' then 'HUR'
      when 'pièce' then 'C62' when 'pièces' then 'C62' when 'kg' then 'KGM' when 'litre' then 'LTR' when 'jour' then 'DAY' when 'jours' then 'DAY' when 'day' then 'DAY' when 'km' then 'KMT' when 'forfait' then 'C62'
      when 'prestation' then 'C62' when 'unité' then 'C62' when 'session' then 'C62' when 'forfaitaire' then 'C62' else null end;
    if u is null then raise exception 'BILLING_UBL_UNKNOWN_UNIT'; end if;
    price:=(line->>'unit_price')::numeric*(100-coalesce((line->>'discount_pct')::numeric,0))/100;
    qty:=case when credit then xmlelement(name "cbc:CreditedQuantity",xmlattributes(u as "unitCode"),line->>'quantity')
      else xmlelement(name "cbc:InvoicedQuantity",xmlattributes(u as "unitCode"),line->>'quantity') end;
    part:=xmlconcat(xmlelement(name "cbc:ID",idx),
      case when line->>'line_note' ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]' then xmlelement(name "cbc:Note",line->>'line_note') end,
      qty,xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),line->>'net'),
      case when line ? 'service_dates' then xmlelement(name "cac:InvoicePeriod",
        xmlelement(name "cbc:StartDate",coalesce(line->>'period_start',line->'service_dates'->>0)),
        xmlelement(name "cbc:EndDate",line->'service_dates'->>-1)) end,
      xmlelement(name "cac:Item",
        case when jsonb_array_length(line->'service_dates')>1 or nullif(line->>'final_client','') is not null
          or nullif(line->>'city','') is not null or nullif(line->>'postal_prefix','') is not null then xmlelement(name "cbc:Description",concat_ws(' · ',
          case when not(line ? 'period_start') and jsonb_array_length(line->'service_dates')>1 then
            (select string_agg(dt,', ' order by dt) from jsonb_array_elements_text(line->'service_dates') dt) end,
          nullif(line->>'final_client',''),nullif(concat_ws(' ',nullif(line->>'city',''),
            case when nullif(line->>'postal_prefix','') is not null then '('||(line->>'postal_prefix')||')' end),''))) end,
        xmlelement(name "cbc:Name",line->>'label'),
        case when a->>'category'='mixed' and line->>'nature'='goods' then xmlelement(name "cac:CommodityClassification",
          xmlelement(name "cbc:ItemClassificationCode",xmlattributes('ZZZ' as "listID"),'G')) end,
        xmlelement(name "cac:ClassifiedTaxCategory",trainer_billing.ubl_category(line->>'regime',(line->>'vat_rate')::numeric,false))),
      xmlelement(name "cac:Price",xmlelement(name "cbc:PriceAmount",xmlattributes('EUR' as "currencyID"),trim_scale(price))));
    lines:=xmlconcat(lines,case when credit then xmlelement(name "cac:CreditNoteLine",part) else xmlelement(name "cac:InvoiceLine",part) end);
  end loop;
  for band in select value from jsonb_each(a->'vat_breakdown') order by key loop
    subtotals:=xmlconcat(subtotals,xmlelement(name "cac:TaxSubtotal",
      xmlelement(name "cbc:TaxableAmount",xmlattributes('EUR' as "currencyID"),band->>'net'),
      xmlelement(name "cbc:TaxAmount",xmlattributes('EUR' as "currencyID"),band->>'tax'),
      xmlelement(name "cac:TaxCategory",trainer_billing.ubl_category(band->>'regime',(band->>'rate')::numeric,true))));
  end loop;
  totals:=xmlconcat(xmlelement(name "cac:TaxTotal",xmlelement(name "cbc:TaxAmount",xmlattributes('EUR' as "currencyID"),a->>'tax'),subtotals),
    xmlelement(name "cac:LegalMonetaryTotal",
      xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),round(ext,2)),
      xmlelement(name "cbc:TaxExclusiveAmount",xmlattributes('EUR' as "currencyID"),a->>'net'),
      xmlelement(name "cbc:TaxInclusiveAmount",xmlattributes('EUR' as "currencyID"),a->>'gross'),
      case when allowance>0 then xmlelement(name "cbc:AllowanceTotalAmount",xmlattributes('EUR' as "currencyID"),round(allowance,2)) end,
      xmlelement(name "cbc:PayableAmount",xmlattributes('EUR' as "currencyID"),a->>'gross')));
  return '<'||root||' xmlns="urn:oasis:names:specification:ubl:schema:xsd:'||root||'-2" '||
    'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" '||
    'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">'||
    xmlconcat(header,totals,lines)::text||'</'||root||'>';
end $$;

revoke all on function trainer_billing.ubl_party(jsonb,text),trainer_billing.ubl_category(text,numeric,boolean),
  trainer_billing.ubl(jsonb) from public,anon,authenticated,service_role,trainer_billing_writer;

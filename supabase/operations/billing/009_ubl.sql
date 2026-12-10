begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

-- XML values come from the frozen document. PostgreSQL escapes text and attributes.
create function billing.ubl_party(p jsonb, country text) returns xml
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

create function billing.ubl_category(regime text,rate numeric,reason boolean) returns xml
language sql immutable set search_path='' as $$
 select xmlconcat(xmlelement(name "cbc:ID",case when regime='standard' then 'S' else 'E' end),
   xmlelement(name "cbc:Percent",rate),
   case when reason and regime<>'standard' then xmlelement(name "cbc:TaxExemptionReason",
     case regime when 'franchise' then 'Franchise en base de TVA' when 'training_exempt' then 'Exonération des prestations de formation professionnelle' end) end,
   xmlelement(name "cac:TaxScheme",xmlelement(name "cbc:ID",'VAT')))
$$;

create function billing.ubl(s jsonb) returns text language plpgsql immutable set search_path='' as $$
declare
  a jsonb:=s->'amounts'; credit boolean:=s->>'kind'='credit'; line jsonb; band jsonb; deposit jsonb;
  header xml; lines xml; subtotals xml; adjustments xml; part xml; totals xml;
  qty xml; price numeric; ext numeric:=0; allowance numeric:=0; idx integer:=0; u text;
  root text:=case when credit then 'CreditNote' else 'Invoice' end; refs xml;
begin
  if s->>'simulation' is distinct from 'true' or s->>'number' is null or a->>'currency' is distinct from 'EUR'
    then raise exception 'BILLING_UBL_REQUIRES_ISSUED_FIXTURE'; end if;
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
        xmlelement(name "cac:TaxCategory",billing.ubl_category(band->>'regime',(band->>'rate')::numeric,false))));
    end loop;
  end loop;
  header:=xmlconcat(xmlelement(name "cbc:CustomizationID",'urn:cen.eu:en16931:2017'),
    xmlelement(name "cbc:ProfileID",case when jsonb_array_length(coalesce(a->'deposits','[]'))>0 then 'S4'
      when s->>'service_framework'='subcontract' then 'S5' when s->>'service_framework'='joint' then 'S6' else 'S1' end),
    xmlelement(name "cbc:ID",s->>'number'),
    xmlelement(name "cbc:IssueDate",s->>'issued_on'),
    case when not credit then xmlelement(name "cbc:DueDate",s->>'due_date') end,
    case when credit then xmlelement(name "cbc:CreditNoteTypeCode",'381') else xmlelement(name "cbc:InvoiceTypeCode",
      case s->>'kind' when 'deposit' then '386' when 'correction' then '384' else '380' end) end,
    xmlelement(name "cbc:Note",concat_ws(E'\n','#PMT#'||(s->>'recovery_notice'),'#PMD#'||(s->>'penalty_notice'),'#AAB#'||(s->>'discount_notice'),
      '#AAI#Simulation Clementplane',nullif(s->>'notices',''),nullif(s->>'notes',''))),
    xmlelement(name "cbc:DocumentCurrencyCode",'EUR'),
    case when nullif(s->>'reference','') is not null then xmlelement(name "cbc:BuyerReference",s->>'reference') end,refs,
    xmlelement(name "cac:AccountingSupplierParty",billing.ubl_party(s->'seller','FR')),
    xmlelement(name "cac:AccountingCustomerParty",billing.ubl_party(s->'buyer',s->'buyer'->>'country')),
    xmlelement(name "cac:Delivery",xmlelement(name "cbc:ActualDeliveryDate",s->>'service_date')),
    xmlelement(name "cac:PaymentTerms",xmlelement(name "cbc:Note",s->>'terms')),adjustments);
  for line in select value from jsonb_array_elements(a->'lines') loop
    idx:=idx+1; ext:=ext+(line->>'net')::numeric;
    u:=case lower(btrim(line->>'unit')) when 'heure' then 'HUR' when 'heures' then 'HUR' when 'h' then 'HUR' when 'hour' then 'HUR'
      when 'jour' then 'DAY' when 'jours' then 'DAY' when 'day' then 'DAY' when 'km' then 'KMT' when 'forfait' then 'C62'
      when 'prestation' then 'C62' when 'unité' then 'C62' when 'session' then 'C62' when 'forfaitaire' then 'C62' else null end;
    if u is null then raise exception 'BILLING_UBL_UNKNOWN_UNIT'; end if;
    price:=(line->>'unit_price')::numeric*(100-coalesce((line->>'discount_pct')::numeric,0))/100;
    qty:=case when credit then xmlelement(name "cbc:CreditedQuantity",xmlattributes(u as "unitCode"),line->>'quantity')
      else xmlelement(name "cbc:InvoicedQuantity",xmlattributes(u as "unitCode"),line->>'quantity') end;
    part:=xmlconcat(xmlelement(name "cbc:ID",idx),qty,xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),line->>'net'),
      xmlelement(name "cac:Item",xmlelement(name "cbc:Name",line->>'label'),
        xmlelement(name "cac:ClassifiedTaxCategory",billing.ubl_category(line->>'regime',(line->>'vat_rate')::numeric,false))),
      xmlelement(name "cac:Price",xmlelement(name "cbc:PriceAmount",xmlattributes('EUR' as "currencyID"),trim_scale(price))));
    lines:=xmlconcat(lines,case when credit then xmlelement(name "cac:CreditNoteLine",part) else xmlelement(name "cac:InvoiceLine",part) end);
  end loop;
  for band in select value from jsonb_each(a->'vat_breakdown') order by key loop
    subtotals:=xmlconcat(subtotals,xmlelement(name "cac:TaxSubtotal",
      xmlelement(name "cbc:TaxableAmount",xmlattributes('EUR' as "currencyID"),band->>'net'),
      xmlelement(name "cbc:TaxAmount",xmlattributes('EUR' as "currencyID"),band->>'tax'),
      xmlelement(name "cac:TaxCategory",billing.ubl_category(band->>'regime',(band->>'rate')::numeric,true))));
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
revoke all on function billing.ubl_party(jsonb,text),billing.ubl_category(text,numeric,boolean),billing.ubl(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function billing.ubl_party(jsonb,text),billing.ubl_category(text,numeric,boolean),billing.ubl(jsonb) to billing_writer;
commit;

begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

create or replace function billing.priced_lines(p_lines jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
  item jsonb; lines jsonb := '[]'; quantity numeric; price numeric; discount numeric;
  rate numeric; net numeric; tax numeric; total_net numeric := 0; total_tax numeric := 0;
  bands jsonb := '{}'; band text; previous_net numeric; band_net numeric; band_tax numeric;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'BILLING_LINES_REQUIRED';
  end if;
  for item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(item) <> 'object' or not (item ?& array['label','unit','quantity','unit_price','regime','vat_rate'])
      or item - array['label','unit','quantity','unit_price','regime','vat_rate','discount_pct','nature'] <> '{}'
      or coalesce(item->>'nature','service') not in ('goods','service')
      or (item->>'nature'='goods' and item->>'regime'='training_exempt')
      or jsonb_typeof(item->'label') <> 'string' or jsonb_typeof(item->'unit') <> 'string'
      or coalesce(length(btrim(item->>'label')),0) not between 1 and 1000
      or coalesce(length(btrim(item->>'unit')),0) not between 1 and 30 then
      raise exception 'BILLING_INVALID_LINE';
    end if;
    quantity := (item->>'quantity')::numeric;
    price := (item->>'unit_price')::numeric;
    discount := coalesce((item->>'discount_pct')::numeric,0);
    rate := (item->>'vat_rate')::numeric;
    if quantity is null or quantity not between 0.0001 and 1000000 or scale(quantity)>4
      or price is null or price not between 0 and 99999999 or scale(price)>4
      or discount not between 0 and 100 or scale(discount)>2
      or rate is null or rate not between 0 and 100 or scale(rate)>2
      or coalesce(item->>'regime','') not in ('standard','franchise','training_exempt')
      or ((item->>'regime'='standard') <> (rate>0)) then
      raise exception 'BILLING_INVALID_TAX_OR_AMOUNT';
    end if;
    net := round(quantity*price*(100-discount)/100,2);
    band := (item->>'regime')||'/'||trim_scale(rate)::text;
    previous_net := coalesce((bands->band->>'net')::numeric,0);
    band_net := previous_net+net;
    band_tax := round(band_net*rate/100,2);
    tax := band_tax-round(previous_net*rate/100,2);
    bands := jsonb_set(bands,array[band],jsonb_build_object('regime',item->>'regime','rate',rate,'net',band_net,'tax',band_tax));
    total_net := total_net+net;
    total_tax := total_tax+tax;
    lines := lines || jsonb_build_array(item || jsonb_build_object('net',net,'tax',tax));
  end loop;
  return jsonb_build_object('category',(select case when bool_and(coalesce(v->>'nature','service')='goods') then 'goods'
    when bool_or(v->>'nature'='goods') then 'mixed' else 'service' end from jsonb_array_elements(lines) v),'lines',lines,'net',total_net,'tax',total_tax,'gross',total_net+total_tax,'currency','EUR','vat_breakdown',bands);
end $$;

create or replace function billing.ubl(s jsonb) returns text language plpgsql immutable set search_path='' as $$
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
      '#AAI#Simulation Clementplane',nullif(s->>'notices',''),nullif(s->>'notes',''),nullif(s->>'framework_label',''))),
    xmlelement(name "cbc:DocumentCurrencyCode",'EUR'),
    case when nullif(s->>'reference','') is not null then xmlelement(name "cbc:BuyerReference",s->>'reference') end,
    case when nullif(s->>'service_start','') is not null then xmlelement(name "cac:InvoicePeriod",
      xmlelement(name "cbc:StartDate",s->>'service_start'),xmlelement(name "cbc:EndDate",s->>'service_date')) end,refs,
    xmlelement(name "cac:AccountingSupplierParty",billing.ubl_party(s->'seller','FR')),
    xmlelement(name "cac:AccountingCustomerParty",billing.ubl_party(s->'buyer',s->'buyer'->>'country')),
    xmlelement(name "cac:Delivery",xmlelement(name "cbc:ActualDeliveryDate",s->>'service_date')),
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
    part:=xmlconcat(xmlelement(name "cbc:ID",idx),qty,xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),line->>'net'),
      xmlelement(name "cac:Item",xmlelement(name "cbc:Name",line->>'label'),
        case when a->>'category'='mixed' and line->>'nature'='goods' then xmlelement(name "cac:CommodityClassification",
          xmlelement(name "cbc:ItemClassificationCode",xmlattributes('ZZZ' as "listID"),'G')) end,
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

create or replace function billing.delivery_plan(s jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare
  f jsonb:=s->'fiscal'; b jsonb:=s->'buyer'; channel text:='review'; report text:='none'; payment text:='none';
  reason text:='qualification'; active boolean; training boolean; mixed boolean; taxed boolean;
begin
  select bool_and(value->>'regime'='training_exempt'),bool_or(value->>'regime'='training_exempt'),
    bool_or(value->>'regime'='standard') into training,mixed,taxed from jsonb_each(s->'amounts'->'vat_breakdown');
  active:=case f->>'reform_group' when 'large_eti' then (s->>'issued_on')::date>=date '2026-09-01'
    when 'sme_micro' then (s->>'issued_on')::date>=date '2027-09-01' end;
  if b->>'category'='public' and b->>'country'='FR' then channel:='chorus';reason:='public';
  elsif f->>'french_services'='true' and f->>'fiscal_verified'='true' and active is not null then
    if b->>'category'='public' then reason:='territoriality_review';
    elsif b->>'country'<>'FR' and f->>'foreign_french_vat' is distinct from 'true' then reason:='territoriality_review';report:='review';
    elsif training and f->>'training_certificate'='true' then channel:='direct';reason:='training_exempt';
    elsif mixed then reason:='exemption_review';
    elsif b->>'category'='business' and b->>'country'='FR' and nullif(b->>'siren','') is null then reason:='missing_siren';
    elsif not active then channel:='direct';reason:='before_mandate';
    elsif b->>'category'='business' and b->>'country'='FR' then channel:='platform';reason:='domestic_b2b';
    elsif b->>'category'='individual' and b->>'country'='FR' then channel:='direct';reason:='b2c';report:='b2c';
    elsif b->>'country'<>'FR' and b->>'category' in ('business','individual') then
      report:=case b->>'category' when 'business' then 'b2bint' else 'b2c' end;channel:='direct';reason:=report;
    end if;
    if active and taxed and channel in ('direct','platform') and not training then
      payment:=case f->>'tax_basis' when 'cash' then 'by_rate' when 'debits' then 'none' else 'review' end;
    end if;
  end if;
  if coalesce(s->'amounts'->>'category','service') in ('goods','mixed') then
    if channel='platform' and coalesce(s->>'electronic_framework',s->>'service_framework') in ('subcontract','joint') then channel:='review';reason:='special_goods';
    elsif b->>'country'<>'FR' then channel:='review';reason:='goods_territory';report:='review';payment:='review';
    elsif active and taxed and s->'amounts'->>'category'='goods' then
      payment:=case when s->>'kind'='deposit' then 'review' else 'none' end;
    elsif active and taxed and payment='by_rate' then payment:='review';
    end if;
    if report='b2c' and jsonb_array_length(coalesce(s->'amounts'->'deposits','[]'))>0 then report:='review';end if;
  end if;
  if channel='platform' and s->>'service_framework'='other' and nullif(s->>'electronic_framework','') is null then channel:='review';reason:='framework_review'; end if;
  if channel='platform' and (coalesce(b->>'routing_address','')='' or coalesce(s->'seller'->>'routing_address','')=''
    or not starts_with(b->>'routing_address',b->>'siren') or coalesce(s->>'recovery_notice','')=''
    or coalesce(s->>'penalty_notice','')='' or coalesce(s->>'discount_notice','')=''
    or coalesce(s->>'electronic_framework',s->>'service_framework','ordinary') not in ('ordinary','subcontract','joint')) then channel:='review';reason:='routing_or_terms'; end if;
  if channel='direct' then
    if f->>'email_consent'='true' and coalesce(b->>'email','') ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      channel:='email';
    else channel:='manual'; end if;
  end if;
  if channel='review' and reason in ('qualification','exemption_review','territoriality_review','missing_siren') then
    report:='review';payment:='review';
  end if;
  return jsonb_build_object('channel',channel,'reason',reason,'transactions',report,'payments',payment);
end $$;

create or replace view billing_api.report_contributions with (security_invoker=true) as
select d.entity_id,d.id document_id,d.id source_id,d.number,d.snapshot->>'issued_on' issue_date,
 d.snapshot->>'issued_on' actual_date,'transaction' kind,r.plan->>'transactions' scope,
 (d.kind='credit') correction,d.snapshot->'amounts'->'vat_breakdown' breakdown, null::numeric amount,null::jsonb allocation,
 coalesce(d.snapshot->'amounts'->>'category','service') category,d.snapshot->'amounts'->'lines' lines
from billing.documents d cross join lateral(select billing.delivery_plan(d.snapshot) plan) r
where d.status='issued' and r.plan->>'transactions' in ('b2c','b2bint','review')
union all
select d.entity_id,d.id,a.id,d.number,d.snapshot->>'issued_on',coalesce(a.data->>'date',original.data->>'date'),
 'payment',case when r.plan->>'payments'='review' then 'review' when r.plan->>'transactions'='none' then 'domestic'
 else r.plan->>'transactions' end,a.kind='reverse',d.snapshot->'amounts'->'vat_breakdown',(a.data->>'amount')::numeric,
 coalesce(a.data->'rate_allocations',original.data->'rate_allocations',
 (select jsonb_object_agg(key,a.data->'amount') from jsonb_each(d.snapshot->'amounts'->'vat_breakdown') having count(*)=1)),coalesce(d.snapshot->'amounts'->>'category','service'),null::jsonb
from billing.actions a join billing.documents d on (d.entity_id,d.id)=(a.entity_id,a.document_id)
left join billing.actions original on a.kind='reverse' and original.entity_id=a.entity_id and original.id=(a.data->>'payment_id')::uuid
cross join lateral(select billing.delivery_plan(d.snapshot) plan) r
where a.kind in ('payment','reverse') and r.plan->>'payments' in ('review','by_rate');

commit;

begin;
do $$ begin
 if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

create function billing_api.mission_line_options(p_entity uuid)
returns table(origin text,mission_id uuid,title text,customer_name text,unit text,price numeric,day date,billing_state text,last_day date,
  service_dates jsonb,final_client text,city text,postal_prefix text)
language sql stable security definer set search_path='' as $$
  select s.*,coalesce(d.days,'[]'),case when s.origin='personal' then p.title else m.client end,
    coalesce(p.city,m.ville),substring(btrim(coalesce(p.postal_code,m.code_postal)) from '^[0-9]{2}')
  from billing_api.mission_options_with_period(p_entity) s
  left join public.trainer_personal_missions p on s.origin='personal' and p.id=s.mission_id
  left join public.missions m on s.origin='organization' and m.id=s.mission_id
  cross join lateral (select jsonb_agg(distinct dt order by dt) filter(where dt is not null) as days from (
    select (v->>'date')::date dt from jsonb_array_elements(p.dates) v
    union all select md.date from public.mission_dates md where md.mission_id=m.id
  ) t) d
$$;
revoke all on function billing_api.mission_line_options(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.mission_line_options(uuid) to authenticated;


create or replace function billing.valid_contacts(items jsonb,primary_email text) returns boolean language plpgsql immutable set search_path='' as $$
declare item jsonb; addr text; field text;
begin
 if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>30 then return false; end if;
 for item in select value from jsonb_array_elements(items) loop
   if jsonb_typeof(item)<>'object' or item-array['first','last','phone','job','email','invoice_mail']<>'{}' then return false; end if;
   foreach field in array array['first','last','phone','job','email'] loop
     if item ? field and (jsonb_typeof(item->field)<>'string' or length(item->>field)>254 or item->>field ~ '[[:cntrl:]]') then return false; end if;
   end loop;
   if item ? 'invoice_mail' and jsonb_typeof(item->'invoice_mail')<>'boolean' then return false; end if;
   addr:=lower(btrim(coalesce(item->>'email','')));
   if btrim(concat_ws('',item->>'first',item->>'last',item->>'phone',item->>'job',addr))='' then return false; end if;
   if addr<>'' then
     if addr !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then return false; end if;
   elsif item->>'invoice_mail'='true' then return false; end if;
 end loop;
 return true;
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
  if exists(select from jsonb_array_elements(p_lines) l where l ? 'service_dates')
     and exists(select from jsonb_array_elements(p_lines) l where not (l ? 'service_dates')) then
    raise exception 'BILLING_LINE_DATES';
  end if;
  for item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(item) <> 'object' or not (item ?& array['label','unit','quantity','unit_price','regime','vat_rate'])
      or item - array['label','unit','quantity','unit_price','regime','vat_rate','discount_pct','nature','service_dates','period_start','final_client','city','postal_prefix'] <> '{}'
      or coalesce(item->>'nature','service') not in ('goods','service')
      or (item->>'nature'='goods' and item->>'regime'='training_exempt')
      or jsonb_typeof(item->'label') <> 'string' or jsonb_typeof(item->'unit') <> 'string'
      or coalesce(length(btrim(item->>'label')),0) not between 1 and 1000
      or coalesce(length(btrim(item->>'unit')),0) not between 1 and 30 then
      raise exception 'BILLING_INVALID_LINE';
    end if;
    if item ?| array['service_dates','period_start','city','final_client','postal_prefix'] then
      if jsonb_typeof(item->'service_dates') is distinct from 'array' then raise exception 'BILLING_LINE_DATES'; end if;
      if jsonb_array_length(item->'service_dates') not between 1 and 366
        or exists(select from jsonb_array_elements(item->'service_dates') v
          where jsonb_typeof(v)<>'string' or (v#>>'{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        then raise exception 'BILLING_LINE_DATES'; end if;
      begin
        select jsonb_set(item,'{service_dates}',jsonb_agg(distinct dt order by dt)) into item
        from (select v::date dt from jsonb_array_elements_text(item->'service_dates') v) days;
        if item ? 'period_start' and (jsonb_array_length(item->'service_dates')<>1
          or jsonb_typeof(item->'period_start')<>'string' or item->>'period_start' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          or (item->>'period_start')::date>(item->'service_dates'->>0)::date) then raise exception 'BILLING_LINE_DATES'; end if;
      exception when invalid_datetime_format or datetime_field_overflow then raise exception 'BILLING_LINE_DATES'; end;
      if exists(select from jsonb_each(item) f where key in ('final_client','city','postal_prefix')
        and (jsonb_typeof(value)<>'string' or length(value#>>'{}')>200 or value#>>'{}' ~ '[[:cntrl:]]'))
        or coalesce(item->>'postal_prefix','') !~ '^([0-9]{2})?$' then raise exception 'BILLING_LINE_LOCATION'; end if;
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

create or replace function billing.issue_simulation(p_entity uuid,p_document uuid,p_command uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  d billing.documents%rowtype; seller billing.entities%rowtype; buyer billing.customers%rowtype;
  counter billing.series%rowtype; stamp timestamptz; issued_on date; due_on date; start_on date; total jsonb;
  reference text; original_number text; original_date date; frozen jsonb; response jsonb;
  digest bytea := sha256(convert_to(jsonb_build_array('issue',p_document,p_revision)::text,'UTF8'));
begin
  response := billing.replay(p_entity,p_command,digest);
  if response is not null then return response; end if;
  select * into d from billing.documents where entity_id=p_entity and id=p_document for update;
  if not found or d.status<>'draft' or d.revision is distinct from p_revision then
    raise exception 'BILLING_REVISION_CONFLICT';
  end if;
  total := billing.priced_lines(d.content->'lines');
  if total->'lines'->0 ? 'service_dates' then
    -- Derive the electronic document period from the validated line dates, including discontinuous sessions.
    select d.content || jsonb_build_object('service_date',max(v),'service_start',
      case when min(least(v,coalesce(l->>'period_start',v)))<>max(v) then min(least(v,coalesce(l->>'period_start',v))) end)
      into d.content from jsonb_array_elements(total->'lines') l cross join lateral jsonb_array_elements_text(l->'service_dates') v;
  end if;
  total := billing.adjust_totals(d,total);
  perform billing.validate_sources(p_entity,coalesce(d.content->'missions','[]'),true,p_document,d.kind);
  select * into strict seller from billing.entities where id=p_entity;
  select * into strict buyer from billing.customers where entity_id=p_entity and id=d.customer_id;
  if d.original_id is not null then
    select number,(snapshot->>'issued_on')::date into strict original_number,original_date from billing.documents where entity_id=p_entity and id=d.original_id and status='issued';
  end if;
  select * into counter from billing.series where entity_id=p_entity for update;
  if not found then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  stamp := clock_timestamp();
  issued_on := (stamp at time zone 'Europe/Paris')::date;
  if issued_on < counter.last_issue_date then raise exception 'BILLING_SERIES_CHRONOLOGY'; end if;
  due_on := case when d.content->'due_auto'='true'::jsonb then issued_on+coalesce(buyer.terms_days,seller.terms_days)
    else (d.content->>'due_date')::date end;
  start_on := nullif(d.content->>'service_start','')::date;
  if not coalesce(isfinite(due_on) and due_on >= issued_on and isfinite((d.content->>'service_date')::date),false)
    or (start_on is not null and (not isfinite(start_on) or start_on>(d.content->>'service_date')::date))
    then raise exception 'BILLING_DATES_REQUIRED'; end if;
  if coalesce(d.content->>'service_framework','ordinary') not in ('ordinary','subcontract','joint','other')
    or (d.content->>'service_framework'='other' and nullif(btrim(d.content->>'framework_label'),'') is null)
    then raise exception 'BILLING_FRAMEWORK_REQUIRED'; end if;
  if coalesce(d.content->>'framework_profile','') not in ('','ordinary','subcontract','joint') then
    raise exception 'BILLING_FRAMEWORK_REVIEW'; end if;
  reference := counter.prefix || (counter.last_value+1)::text;
  frozen := jsonb_build_object('version',2,'simulation',true,'kind',d.kind,'number',reference,
    'issued_on',issued_on,'issued_at',stamp,'original_number',original_number,'original_date',original_date,
    'seller',jsonb_build_object('name',seller.legal_name,'siren',seller.siren,'address',seller.address,'vat_number',seller.vat_number,'routing_address',seller.routing_address),
    'buyer',jsonb_build_object('name',coalesce(nullif(btrim(d.content->>'buyer_name'),''),buyer.legal_name),'address',coalesce(nullif(btrim(d.content->>'buyer_address'),''),buyer.address),'email',coalesce(nullif(btrim(d.content->>'billing_email'),''),buyer.billing_email),'siren',buyer.siren,'vat_number',buyer.vat_number,'country',buyer.country,'category',buyer.category,'routing_address',buyer.routing_address),
    'recovery_notice',case when buyer.category='individual' then null else coalesce(nullif(btrim(d.content->>'recovery_notice'),''),buyer.recovery_notice,seller.recovery_notice) end,
    'penalty_notice',coalesce(nullif(btrim(d.content->>'penalty_notice'),''),buyer.penalty_notice,seller.penalty_notice),
    'discount_notice',coalesce(nullif(btrim(d.content->>'discount_notice'),''),buyer.discount_notice,seller.discount_notice),
    'service_framework',coalesce(nullif(d.content->>'service_framework',''),'ordinary'),
    'framework_label',case when d.content->>'service_framework'='other' then btrim(d.content->>'framework_label') end,
    'electronic_framework',case when d.content->>'service_framework'='other' then nullif(d.content->>'framework_profile','')
      when d.content->'special_validation'='true'::jsonb then d.content->>'service_framework' else 'ordinary' end,
    'service_start',start_on,'fiscal',jsonb_build_object('reform_group',seller.reform_group,'french_services',seller.french_services,'tax_basis',seller.tax_basis,
      'training_certificate',seller.training_certificate,'fiscal_verified',buyer.fiscal_verified,'foreign_french_vat',buyer.foreign_french_vat,
      'has_invoice_contacts',exists(select from jsonb_array_elements(buyer.contacts) contact where contact->>'invoice_mail'='true'),
      'email_consent',buyer.email_consent and (nullif(btrim(d.content->>'billing_email'),'') is null or d.content->>'billing_email'=buyer.billing_email)),
    'terms',coalesce(nullif(btrim(d.content->>'terms'),''),buyer.payment_terms,seller.default_terms),
    'reference',d.content->>'reference','notes',d.content->>'notes','service_date',(d.content->>'service_date')::date,
    'due_date',due_on,'amounts',total,'notices',seller.notices,'missions',coalesce(d.content->'missions','[]'));
  if billing.delivery_plan(frozen)->>'reason'='framework_review' then raise exception 'BILLING_FRAMEWORK_REVIEW'; end if;
  if billing.delivery_plan(frozen)->>'reason'='routing_or_terms' then raise exception 'BILLING_UBL_LEGAL_FIELDS'; end if;
  if billing.delivery_plan(frozen)->>'channel'='platform' then perform billing.ubl(frozen); end if;
  update billing.series set last_value=last_value+1,last_issue_date=issued_on where entity_id=p_entity;
  update billing.documents set status='issued',number=reference,issued_at=stamp,snapshot=frozen,revision=revision+1
    where entity_id=p_entity and id=p_document;
  insert into billing.archives(entity_id,document_id,format,content)
    values(p_entity,p_document,'snapshot-json-v1',convert_to(frozen::text,'UTF8'));
  response := jsonb_build_object('id',p_document,'number',reference,'status','issued','revision',p_revision+1);
  insert into billing.events(entity_id,command_id,document_id,action,actor_id,input_digest,result)
    values(p_entity,p_command,p_document,'issued_simulation',auth.uid(),digest,response);
  return response;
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
    part:=xmlconcat(xmlelement(name "cbc:ID",idx),qty,xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),line->>'net'),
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

commit;

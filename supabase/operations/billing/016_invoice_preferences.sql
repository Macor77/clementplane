-- Forward migration for existing isolated fixtures. Issued snapshots are immutable.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

alter table billing.customers
  add column recovery_notice text,
  add column penalty_notice text,
  add column discount_notice text;
grant update(recovery_notice,penalty_notice,discount_notice) on billing.customers to billing_writer;
create or replace view billing_api.customers with (security_invoker=true) as select * from billing.customers;

-- Membership and assignment checks run in billing.sources before returning any mission.
create function billing_api.mission_options_with_period(p_entity uuid)
returns table(origin text,mission_id uuid,title text,customer_name text,unit text,price numeric,day date,billing_state text,last_day date)
language sql stable security definer set search_path='' as $$
 select s.*,case s.origin when 'personal' then
   (select max((v->>'date')::date) from public.trainer_personal_missions p
    cross join lateral jsonb_array_elements(p.dates) v where p.id=s.mission_id)
   else (select max(md.date) from public.mission_dates md where md.mission_id=s.mission_id) end
 from billing.sources(p_entity) s
$$;
revoke all on function billing_api.mission_options_with_period(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.mission_options_with_period(uuid) to authenticated;

create or replace function billing.action(p_entity uuid,p_document uuid,p_command uuid,p_kind text,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous billing.actions%rowtype; entry billing.actions%rowtype; d billing.documents%rowtype;
  b billing_api.balances%rowtype; payload jsonb:=p_data; amount numeric; customer uuid; version integer;
  digest bytea:=sha256(convert_to(jsonb_build_array(p_document,p_kind,p_data)::text,'UTF8'));
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_command is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>24000
    then raise exception 'BILLING_INVALID_ACTION'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_entity::text||p_command::text,0));
  select * into previous from billing.actions where entity_id=p_entity and id=p_command;
  if found then
    if previous.actor<>auth.uid() or previous.digest<>digest then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
    return p_command;
  end if;
  if p_kind in ('settings','customer') then
    if p_document is not null or coalesce(length(btrim(p_data->>'name')),0) not between 1 and 250
      or coalesce(length(btrim(p_data->>'address')),0) not between 1 and 500 then raise exception 'BILLING_PARTY_REQUIRED'; end if;
    version:=(p_data->>'revision')::integer;
    if p_kind='settings' then
      if coalesce(auth.jwt()->>'aal','')<>'aal2' then raise insufficient_privilege using message='BILLING_SETTINGS_MFA_REQUIRED'; end if;
      if not exists(select from billing.memberships where entity_id=p_entity and permission='owner') then
        raise insufficient_privilege using message='BILLING_OWNER_REQUIRED'; end if;
      update billing.entities set legal_name=p_data->>'name',address=p_data->>'address',default_terms=p_data->>'terms',
        terms_days=(p_data->>'days')::integer,tax_regime=p_data->>'regime',notices=coalesce(p_data->>'notices',''),
        routing_address=coalesce(p_data->>'routing_address',routing_address),recovery_notice=coalesce(p_data->>'recovery_notice',recovery_notice),
        penalty_notice=coalesce(p_data->>'penalty_notice',penalty_notice),discount_notice=coalesce(p_data->>'discount_notice',discount_notice),
        reform_group=coalesce(p_data->>'reform_group',reform_group), french_services=coalesce((p_data->>'french_services')::boolean,french_services),
        training_certificate=coalesce((p_data->>'training_certificate')::boolean,training_certificate),tax_basis=coalesce(p_data->>'tax_basis',tax_basis),
        vat_number=coalesce(p_data->>'vat_number',''),revision=revision+1 where id=p_entity and revision=version;
    else
      customer := (p_data->>'id')::uuid;
      insert into billing.customers as c(entity_id,id,legal_name,address,billing_email,payment_terms,terms_days,siren,vat_number,country,category,fiscal_verified,email_consent,foreign_french_vat,routing_address,recovery_notice,penalty_notice,discount_notice)
      select p_entity,customer,p_data->>'name',p_data->>'address',nullif(p_data->>'email',''),nullif(p_data->>'terms',''),
        nullif(p_data->>'days','')::integer,coalesce(p_data->>'siren',''),coalesce(p_data->>'vat_number',''),
        coalesce(p_data->>'country','FR'),coalesce(p_data->>'category','business'),coalesce((p_data->>'fiscal_verified')::boolean,false),coalesce((p_data->>'email_consent')::boolean,false),coalesce((p_data->>'foreign_french_vat')::boolean,false),coalesce(p_data->>'routing_address',''),
        nullif(btrim(p_data->>'recovery_notice'),''),nullif(btrim(p_data->>'penalty_notice'),''),nullif(btrim(p_data->>'discount_notice'),'')
        where version=0 or exists(select from billing.customers where entity_id=p_entity and id=customer and revision=version)
      on conflict(entity_id,id) do update set legal_name=excluded.legal_name,address=excluded.address,billing_email=excluded.billing_email,
        payment_terms=excluded.payment_terms,terms_days=excluded.terms_days,siren=excluded.siren,vat_number=excluded.vat_number,
        country=excluded.country,category=excluded.category,fiscal_verified=excluded.fiscal_verified,email_consent=excluded.email_consent,foreign_french_vat=excluded.foreign_french_vat,routing_address=excluded.routing_address,
        recovery_notice=case when p_data ? 'recovery_notice' then excluded.recovery_notice else c.recovery_notice end,
        penalty_notice=case when p_data ? 'penalty_notice' then excluded.penalty_notice else c.penalty_notice end,
        discount_notice=case when p_data ? 'discount_notice' then excluded.discount_notice else c.discount_notice end,revision=c.revision+1 where c.revision=version;
    end if;
    if not found then raise exception 'BILLING_REVISION_CONFLICT'; end if;
    payload:=jsonb_build_object('id',coalesce(customer,p_entity),'revision',version+1);
  else
    select * into d from billing.documents where entity_id=p_entity and id=p_document and status='issued' for update;
    if not found or d.kind='credit' then raise exception 'BILLING_RECEIVABLE_REQUIRED'; end if;
    select * into strict b from billing_api.balances where entity_id=p_entity and id=p_document;
    case p_kind
    when 'payment' then
      amount:=(p_data->>'amount')::numeric;
      if amount is null or amount not between 0.01 and b.remaining or scale(amount)>2
        or coalesce(p_data->>'method','') not in ('transfer','cheque','card','cash','other')
        or not coalesce(isfinite((p_data->>'date')::date) and (p_data->>'date')::date<=(clock_timestamp() at time zone 'Europe/Paris')::date,false)
        then raise exception 'BILLING_INVALID_PAYMENT'; end if;
      payload:=jsonb_build_object('amount',amount,'method',p_data->>'method','date',(p_data->>'date')::date,'reference',p_data->>'reference');
      if p_data ? 'rate_allocations' then
        if not billing.valid_payment_split(b.vat_breakdown,p_data->'rate_allocations',amount)
          then raise exception 'BILLING_INVALID_PAYMENT_SPLIT'; end if;
        payload:=payload||jsonb_build_object('rate_allocations',p_data->'rate_allocations');
      end if;
    when 'reverse' then
      if exists(select from billing.applied_deposits where entity_id=p_entity and deposit_id=p_document) then raise exception 'BILLING_APPLIED_DEPOSIT'; end if;
      select * into entry from billing.actions where entity_id=p_entity and document_id=p_document and id=(p_data->>'payment_id')::uuid and kind='payment';
      if not found or coalesce(length(btrim(p_data->>'reason')),0)=0 then raise exception 'BILLING_PAYMENT_REQUIRED'; end if;
      payload:=jsonb_build_object('amount',entry.data->'amount','payment_id',entry.id,'reason',p_data->>'reason');
    when 'open_case' then
      if b.suspended or b.remaining<=0 or coalesce(p_data->>'type','') not in ('unpaid','dispute','safeguard','reorganization','liquidation')
        then raise exception 'BILLING_INVALID_CASE'; end if;
      if p_data - array['type','agent','deadline','judgment_date','claimed','evidence','note'] <> '{}' then raise exception 'BILLING_INVALID_CASE'; end if;
      if nullif(p_data->>'claimed','')::numeric < 0 then raise exception 'BILLING_INVALID_CASE'; end if;
      perform nullif(p_data->>'deadline','')::date, nullif(p_data->>'judgment_date','')::date;
    when 'case_action','close_case' then
      if not b.suspended or coalesce(length(btrim(p_data->>'note')),0)=0 then raise exception 'BILLING_CASE_REQUIRED'; end if;
      payload:=jsonb_build_object('note',p_data->>'note','evidence',p_data->>'evidence','deadline',nullif(p_data->>'deadline','')::date);
    when 'reminder' then
      if b.suspended or b.remaining<=0 then raise exception 'BILLING_REMINDER_SUSPENDED'; end if;
      if coalesce(length(btrim(p_data->>'subject')),0)=0 or coalesce(length(btrim(p_data->>'body')),0)=0
        or coalesce(p_data->>'to','') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'BILLING_INVALID_REMINDER'; end if;
      payload:=jsonb_build_object('subject',p_data->>'subject','body',p_data->>'body','to',p_data->>'to','status','simulated');
    else raise exception 'BILLING_UNKNOWN_ACTION'; end case;
  end if;
  insert into billing.actions(entity_id,id,document_id,kind,actor,data,digest) values(p_entity,p_command,p_document,p_kind,auth.uid(),payload,digest);
  return p_command;
end $$;

create or replace function billing.save_draft(p_entity uuid,p_document uuid,p_command uuid,p_revision integer,
  p_customer uuid,p_kind text,p_original uuid,p_content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  d billing.documents%rowtype; response jsonb;
  digest bytea := sha256(convert_to(jsonb_build_array('save',p_document,p_revision,p_customer,p_kind,p_original,p_content)::text,'UTF8'));
begin
  response := billing.replay(p_entity,p_command,digest);
  if response is not null then return response; end if;
  if p_document is null or p_revision is null or p_revision < 0
    or jsonb_typeof(p_content) is distinct from 'object' or octet_length(p_content::text)>262144
    or p_content - array['lines','terms','reference','notes','due_date','service_date','missions','deposits','buyer_name','buyer_address','billing_email','recovery_notice','penalty_notice','discount_notice','service_framework','framework_label','framework_profile','special_validation','service_start','due_auto'] <> '{}' then
    raise exception 'BILLING_INVALID_DRAFT';
  end if;
  if not exists (select from billing.customers where entity_id=p_entity and id=p_customer) then
    raise exception 'BILLING_CUSTOMER_UNAVAILABLE';
  end if;
  if p_original is not null and not exists (
    select from billing.documents where entity_id=p_entity and id=p_original and status='issued'
      and customer_id=p_customer and kind in ('invoice','deposit','correction')
  ) then raise exception 'BILLING_ORIGINAL_UNAVAILABLE'; end if;
  perform billing.validate_sources(p_entity,coalesce(p_content->'missions','[]'),false,p_document,p_kind);
  if p_revision=0 then
    insert into billing.documents(entity_id,id,customer_id,kind,original_id,revision,content)
      values(p_entity,p_document,p_customer,p_kind,p_original,1,p_content)
      on conflict (entity_id,id) do nothing returning * into d;
  else
    update billing.documents set customer_id=p_customer,kind=p_kind,original_id=p_original,
      revision=revision+1,content=p_content
      where entity_id=p_entity and id=p_document and revision=p_revision and status='draft'
      returning * into d;
  end if;
  if d.id is null then raise exception 'BILLING_REVISION_CONFLICT'; end if;
  response := jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status);
  insert into billing.events(entity_id,command_id,document_id,action,actor_id,input_digest,result)
    values(p_entity,p_command,p_document,'draft_saved',auth.uid(),digest,response);
  return response;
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
    xmlelement(name "cbc:ProfileID",case when jsonb_array_length(coalesce(a->'deposits','[]'))>0 then 'S4'
      when coalesce(s->>'electronic_framework',s->>'service_framework')='subcontract' then 'S5' when coalesce(s->>'electronic_framework',s->>'service_framework')='joint' then 'S6' else 'S1' end),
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
commit;

-- Print settings are owned by the issuer. New originals freeze the raster and identity.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

create function billing.valid_print_identity(p jsonb, issuer_siren text) returns boolean
language plpgsql immutable set search_path='' as $$
declare logo jsonb := p->'logo'; width integer; height integer;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>170000 or
    p-array['status','civil_name','form','capital','office','registry','siret','ape','nda','region','logo']<>'{}' then return false; end if;
  if exists(select from jsonb_each(p-'logo') field where jsonb_typeof(value)<>'string'
    or length(value#>>'{}')>250 or (value#>>'{}') ~ '[[:cntrl:]]') then return false; end if;
  if coalesce(p->>'status','') not in ('','ei','company','other')
    or (p->>'status'='ei' and coalesce(btrim(p->>'civil_name'),'')='')
    or (p->>'status'='company' and (coalesce(btrim(p->>'form'),'')='' or coalesce(p->>'capital','') !~ '^[0-9]{1,13}([.][0-9]{1,2})?$'))
    or (coalesce(p->>'siret','')<>'' and (p->>'siret' !~ '^[0-9]{14}$' or left(p->>'siret',9)<>issuer_siren))
    or coalesce(p->>'ape','') !~ '^([0-9]{2}[.]?[0-9]{2}[a-zA-Z])?$'
    or coalesce(p->>'nda','') !~ '^([0-9]{11})?$'
    or ((coalesce(p->>'nda','')='')<>(coalesce(btrim(p->>'region'),'')='')) then return false; end if;
  if logo is null or logo='null' then return true; end if;
  if jsonb_typeof(logo)<>'object' or not (logo ?& array['w','h','rgb']) or logo-array['w','h','rgb']<>'{}'
    or jsonb_typeof(logo->'w')<>'number' or jsonb_typeof(logo->'h')<>'number' or jsonb_typeof(logo->'rgb')<>'string'
    or logo->>'w' !~ '^[1-9][0-9]{0,2}$' or logo->>'h' !~ '^[1-9][0-9]{0,2}$' then return false; end if;
  width:=(logo->>'w')::integer; height:=(logo->>'h')::integer;
  -- Each RGB pixel is three bytes, hence exactly four unpadded base64 characters.
  return width<=320 and height<=128 and length(logo->>'rgb')=4*width*height and logo->>'rgb' !~ '[^a-zA-Z0-9+/]';
end $$;

alter table billing.entities add column print_identity jsonb not null default '{}'
  check(billing.valid_print_identity(print_identity,siren));
grant update(print_identity) on billing.entities to billing_writer;
revoke all on function billing.valid_print_identity(jsonb,text) from public,anon,authenticated,service_role;
grant execute on function billing.valid_print_identity(jsonb,text) to billing_writer;
create or replace view billing_api.settings with(security_invoker=true) as select * from billing.entities;

create or replace function billing.action(p_entity uuid,p_document uuid,p_command uuid,p_kind text,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous billing.actions%rowtype; entry billing.actions%rowtype; d billing.documents%rowtype;
  b billing_api.balances%rowtype; payload jsonb:=p_data; amount numeric; customer uuid; version integer;
  digest bytea:=sha256(convert_to(jsonb_build_array(p_document,p_kind,p_data)::text,'UTF8'));
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_command is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>(case when p_kind='settings' then 195000 else 24000 end)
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
      if not exists(select from billing.memberships where entity_id=p_entity and user_id=auth.uid() and permission='owner') then
        raise insufficient_privilege using message='BILLING_OWNER_REQUIRED'; end if;
      if p_data ? 'print_identity' and not billing.valid_print_identity(p_data->'print_identity',(select siren from billing.entities where id=p_entity)) then
        raise exception 'BILLING_PRINT_IDENTITY';
      end if;
      update billing.entities set print_identity=coalesce(p_data->'print_identity',print_identity),legal_name=p_data->>'name',address=p_data->>'address',default_terms=p_data->>'terms',
        terms_days=(p_data->>'days')::integer,tax_regime=p_data->>'regime',notices=coalesce(p_data->>'notices',''),
        routing_address=coalesce(p_data->>'routing_address',routing_address),recovery_notice=coalesce(p_data->>'recovery_notice',recovery_notice),
        penalty_notice=coalesce(p_data->>'penalty_notice',penalty_notice),discount_notice=coalesce(p_data->>'discount_notice',discount_notice),
        reform_group=coalesce(p_data->>'reform_group',reform_group), french_services=coalesce((p_data->>'french_services')::boolean,french_services),
        training_certificate=coalesce((p_data->>'training_certificate')::boolean,training_certificate),tax_basis=coalesce(p_data->>'tax_basis',tax_basis),
        vat_number=coalesce(p_data->>'vat_number',''),revision=revision+1 where id=p_entity and revision=version;
    else
      customer := (p_data->>'id')::uuid;
      if p_data ? 'contacts' and (coalesce(btrim(p_data->>'email'),'') !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'
        or not billing.valid_contacts(p_data->'contacts',p_data->>'email')) then raise exception 'BILLING_CONTACT_DETAILS'; end if;
      insert into billing.customers as c(entity_id,id,legal_name,address,billing_email,payment_terms,terms_days,siren,vat_number,country,category,fiscal_verified,email_consent,foreign_french_vat,routing_address,contacts,recovery_notice,penalty_notice,discount_notice)
      select p_entity,customer,p_data->>'name',p_data->>'address',nullif(p_data->>'email',''),nullif(p_data->>'terms',''),
        nullif(p_data->>'days','')::integer,coalesce(p_data->>'siren',''),coalesce(p_data->>'vat_number',''),
        coalesce(p_data->>'country','FR'),coalesce(p_data->>'category','business'),coalesce((p_data->>'fiscal_verified')::boolean,false),coalesce((p_data->>'email_consent')::boolean,false),coalesce((p_data->>'foreign_french_vat')::boolean,false),coalesce(p_data->>'routing_address',''),coalesce(p_data->'contacts','[]'),
        nullif(btrim(p_data->>'recovery_notice'),''),nullif(btrim(p_data->>'penalty_notice'),''),nullif(btrim(p_data->>'discount_notice'),'')
        where version=0 or exists(select from billing.customers where entity_id=p_entity and id=customer and revision=version)
      on conflict(entity_id,id) do update set legal_name=excluded.legal_name,address=excluded.address,billing_email=excluded.billing_email,
        payment_terms=excluded.payment_terms,terms_days=excluded.terms_days,siren=excluded.siren,vat_number=excluded.vat_number,
        contacts=case when p_data ? 'contacts' then excluded.contacts else c.contacts end,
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
    -- Serialize the comparison with the write. An exact command replay
    -- already returned above, even if its first response was lost.
    if p_kind in ('payment','reverse') and p_data ? 'expected_remaining'
      and (p_data->>'expected_remaining')::numeric is distinct from b.remaining
      then raise exception 'BILLING_BALANCE_CHANGED'; end if;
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
      if exists(select from billing.actions a where a.entity_id=p_entity and a.document_id=p_document
          and a.kind='reverse' and a.data->>'payment_id'=entry.id::text)
        then raise exception 'BILLING_PAYMENT_REVERSED'; end if;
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
      -- The invoice row is locked above. A retry of the same command was handled first.
      if (p_data->>'previous_reminder')::uuid is distinct from
           (select id from billing.actions where entity_id=p_entity and document_id=p_document and kind='reminder'
            order by at desc,id desc limit 1)
         or (p_data ? 'expected_remaining' and (p_data->>'expected_remaining')::numeric is distinct from b.remaining)
      then raise exception 'BILLING_REMINDER_CHANGED'; end if;
      if coalesce(length(btrim(p_data->>'subject')),0) not between 1 and 250
        or p_data->>'subject' ~ '[[:cntrl:]]' or coalesce(length(btrim(p_data->>'body')),0)=0
        or coalesce(p_data->>'to','') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'BILLING_INVALID_REMINDER'; end if;
      payload:=jsonb_build_object('subject',p_data->>'subject','body',p_data->>'body','to',p_data->>'to','status','simulated');
    else raise exception 'BILLING_UNKNOWN_ACTION'; end case;
  end if;
  insert into billing.actions(entity_id,id,document_id,kind,actor,data,digest) values(p_entity,p_command,p_document,p_kind,auth.uid(),payload,digest);
  return p_command;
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
  if total->>'category' in ('mixed','goods') and d.content ? 'ship_to'
    and (not ((d.content->'ship_to') ?& array['street','city','postal','country'])
      or d.content->'ship_to'->>'country' !~ '^[A-Z]{2}$'
      or exists(select from jsonb_each_text(d.content->'ship_to') where btrim(value)='')) then
    raise exception 'BILLING_PRINT_ADDRESS'; end if;
  frozen := jsonb_build_object('version',2,'print_layout',2,'simulation',true,'kind',d.kind,'number',reference,
    'issued_on',issued_on,'issued_at',stamp,'original_number',original_number,'original_date',original_date,
    'seller',jsonb_build_object('name',seller.legal_name,'print_identity',seller.print_identity,'siren',seller.siren,'address',seller.address,'vat_number',seller.vat_number,'routing_address',seller.routing_address),
    'ship_to',case when total->>'category' in ('goods','mixed') then d.content->'ship_to' end,
    'buyer',jsonb_build_object('office',nullif(btrim(d.content->>'buyer_office'),''),'name',coalesce(nullif(btrim(d.content->>'buyer_name'),''),buyer.legal_name),'address',coalesce(nullif(btrim(d.content->>'buyer_address'),''),buyer.address),'email',coalesce(nullif(btrim(d.content->>'billing_email'),''),buyer.billing_email),'siren',buyer.siren,'vat_number',buyer.vat_number,'country',buyer.country,'category',buyer.category,'routing_address',buyer.routing_address),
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
    or p_content - array['lines','terms','reference','notes','due_date','service_date','missions','deposits','buyer_name','buyer_address','buyer_office','ship_to','billing_email','recovery_notice','penalty_notice','discount_notice','service_framework','framework_label','framework_profile','special_validation','service_start','due_auto'] <> '{}' then
    raise exception 'BILLING_INVALID_DRAFT';
  end if;
  if p_content ? 'buyer_office' and (jsonb_typeof(p_content->'buyer_office')<>'string' or length(p_content->>'buyer_office')>500)
    then raise exception 'BILLING_PRINT_ADDRESS'; end if;
  if p_content ? 'ship_to' then
    if jsonb_typeof(p_content->'ship_to')<>'object' or (p_content->'ship_to')-array['street','postal','city','country']<>'{}' then
      raise exception 'BILLING_PRINT_ADDRESS'; end if;
    if exists(select from jsonb_each(p_content->'ship_to') f where jsonb_typeof(value)<>'string'
      or length(value#>>'{}')>250 or (value#>>'{}') ~ '[[:cntrl:]]') then raise exception 'BILLING_PRINT_ADDRESS'; end if;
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
    xmlelement(name "cac:AccountingSupplierParty",billing.ubl_party(case when s->'seller'->'print_identity'->>'status'='ei' then
      (s->'seller')||jsonb_build_object('name',(s->'seller'->'print_identity'->>'civil_name')||' EI') else s->'seller' end,'FR')),
    xmlelement(name "cac:AccountingCustomerParty",billing.ubl_party(s->'buyer',s->'buyer'->>'country')),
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

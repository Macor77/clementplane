-- Install after 000_lines in the same transaction. No fixture data, counters,
-- issue, banking, outbox, attachment, or self-registration capabilities.
-- The operator owns the tables. The API role cannot create or grant access.
set local createrole_self_grant = 'inherit,set';
create role trainer_billing_writer nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
set local createrole_self_grant = '';
grant usage on schema trainer_billing, public to trainer_billing_writer;
grant execute on function trainer_billing.uid(), trainer_billing.jwt() to trainer_billing_writer,authenticated;
grant execute on function public.current_trainer_profile_id(), trainer_billing.priced_lines(jsonb)
  to trainer_billing_writer;

create table trainer_billing.pilot_control (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into trainer_billing.pilot_control default values;
create table trainer_billing.pilot_seats (
  slot smallint primary key check(slot between 1 and 5),
  user_id uuid unique not null references auth.users(id) on delete cascade,
  trainer_id uuid unique not null,
  enabled boolean not null default false
);
create table trainer_billing.entities (
  id uuid primary key default gen_random_uuid(),
  siren text unique not null check(siren ~ '^[0-9]{9}$'),
  legal_name text not null check(length(btrim(legal_name)) between 1 and 250),
  address text not null default '' check(length(address)<=500),
  settings jsonb not null default '{}' check(jsonb_typeof(settings)='object' and octet_length(settings::text)<=32768),
  revision integer not null default 0 check(revision>=0),
  updated_at timestamptz not null default now()
);
create table trainer_billing.memberships (
  entity_id uuid not null references trainer_billing.entities(id),
  user_id uuid not null references trainer_billing.pilot_seats(user_id) on delete cascade,
  permission text not null check(permission in ('owner','editor','reader')),
  primary key (entity_id,user_id)
);
create index memberships_by_account on trainer_billing.memberships(user_id,entity_id);
create table trainer_billing.customers (
  entity_id uuid not null references trainer_billing.entities(id),
  id uuid not null,
  data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<=32768),
  revision integer not null check(revision>0),
  updated_at timestamptz not null default now(),
  primary key (entity_id,id)
);
create table trainer_billing.documents (
  entity_id uuid not null references trainer_billing.entities(id),
  id uuid not null,
  customer_id uuid,
  created_by uuid not null,
  kind text not null check(kind='invoice'),
  content jsonb not null check(jsonb_typeof(content)='object' and octet_length(content::text)<=262144),
  net numeric,
  gross numeric,
  revision integer not null check(revision>0),
  updated_at timestamptz not null default now(),
  discarded_at timestamptz,
  primary key (entity_id,id),
  foreign key (entity_id,customer_id) references trainer_billing.customers(entity_id,id)
);
create index drafts_by_customer on trainer_billing.documents(entity_id,customer_id);
create table trainer_billing.events (
  entity_id uuid not null references trainer_billing.entities(id),
  command_id uuid not null,
  actor uuid not null,
  action text not null check(action in ('settings','customer','save_draft','discard_draft')),
  subject_id uuid not null,
  digest bytea not null check(octet_length(digest)=32),
  result jsonb not null check(octet_length(result::text)<=512),
  at timestamptz not null default now(),
  primary key (entity_id,command_id)
);
alter table trainer_billing.pilot_control enable row level security;
alter table trainer_billing.pilot_seats enable row level security;
alter table trainer_billing.memberships enable row level security;
alter table trainer_billing.entities enable row level security;
alter table trainer_billing.customers enable row level security;
alter table trainer_billing.documents enable row level security;
alter table trainer_billing.events enable row level security;
revoke all on all tables in schema trainer_billing from public, anon, authenticated, service_role;
grant select on trainer_billing.pilot_control, trainer_billing.pilot_seats,
  trainer_billing.memberships, trainer_billing.entities, trainer_billing.customers,
  trainer_billing.documents, trainer_billing.events to trainer_billing_writer;
grant insert on trainer_billing.customers, trainer_billing.documents, trainer_billing.events to trainer_billing_writer;
grant update(legal_name,address,settings,revision,updated_at) on trainer_billing.entities to trainer_billing_writer;
grant update(data,revision,updated_at) on trainer_billing.customers to trainer_billing_writer;
grant update(customer_id,content,revision,net,gross,updated_at,discarded_at)
  on trainer_billing.documents to trainer_billing_writer;

create policy active on trainer_billing.pilot_control for select to trainer_billing_writer using(enabled);
create policy own_seat on trainer_billing.pilot_seats for select to trainer_billing_writer
  using(enabled and user_id=(select trainer_billing.uid()));
create policy own_memberships on trainer_billing.memberships for select to trainer_billing_writer
  using(user_id=(select trainer_billing.uid()));

-- Check revocation even if an old JWT has not expired.
create function trainer_billing.confirmed_trainer() returns uuid
language sql stable security definer set search_path='' as $$
  select t.id from auth.users u join public.trainers t on t.user_id=u.id
  where u.id=(select trainer_billing.uid()) and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
    and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
$$;
revoke all on function trainer_billing.confirmed_trainer() from public,anon,authenticated,service_role;
grant execute on function trainer_billing.confirmed_trainer() to trainer_billing_writer;

create function trainer_billing.access_grants()
returns table(account_id uuid,trainer_id uuid,entity_id uuid,permission text)
language sql stable security definer set search_path='' as $$
  select s.user_id,s.trainer_id,m.entity_id,m.permission
  from trainer_billing.pilot_seats s join trainer_billing.memberships m using(user_id)
  where s.enabled and s.user_id=(select trainer_billing.uid())
    and s.trainer_id=(select public.current_trainer_profile_id())
    and s.trainer_id=(select trainer_billing.confirmed_trainer())
    and exists(select from trainer_billing.pilot_control where enabled)
$$;

create function trainer_billing.permitted(p_entity uuid,p_write boolean)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from trainer_billing.access_grants() a where a.entity_id=p_entity
      and (not p_write or a.permission in ('owner','editor')))
$$;
create policy read_settings on trainer_billing.entities for select to trainer_billing_writer
  using(trainer_billing.permitted(id,false));
create policy write_settings on trainer_billing.entities for update to trainer_billing_writer
  using((select trainer_billing.jwt()->>'aal')='aal2' and id in (
    select a.entity_id from trainer_billing.access_grants() a where a.permission='owner'));
create policy read_customers on trainer_billing.customers for select to trainer_billing_writer
  using(trainer_billing.permitted(entity_id,false));
create policy add_customers on trainer_billing.customers for insert to trainer_billing_writer
  with check(trainer_billing.permitted(entity_id,true));
create policy write_customers on trainer_billing.customers for update to trainer_billing_writer
  using(trainer_billing.permitted(entity_id,true)) with check(trainer_billing.permitted(entity_id,true));
-- The private archive and settlement tables are created later in this
-- same transaction. An incomplete installation must never expose drafts.
create function trainer_billing.is_issued(p_entity uuid,p_document uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
  return exists(select from trainer_billing.issued_records a
                where a.entity_id=p_entity and a.document_id=p_document);
end $$;
revoke all on function trainer_billing.is_issued(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function trainer_billing.is_issued(uuid,uuid) to trainer_billing_writer;
create policy drafts_only on trainer_billing.documents as restrictive for all to trainer_billing_writer
  using(not trainer_billing.is_issued(entity_id,id))
  with check(not trainer_billing.is_issued(entity_id,id));
create policy read_drafts on trainer_billing.documents for select to trainer_billing_writer
  using(trainer_billing.permitted(entity_id,false));
create policy add_drafts on trainer_billing.documents for insert to trainer_billing_writer
  with check(trainer_billing.permitted(entity_id,true));
create policy write_drafts on trainer_billing.documents for update to trainer_billing_writer
  using(trainer_billing.permitted(entity_id,true)) with check(trainer_billing.permitted(entity_id,true));
create policy read_commands on trainer_billing.events for select to trainer_billing_writer
  using(trainer_billing.permitted(entity_id,true));
create policy log_command on trainer_billing.events for insert to trainer_billing_writer
  with check(actor=(select trainer_billing.uid()) and trainer_billing.permitted(entity_id,true));

-- Synchronize operator changes with in-flight writes, without granting the
-- writer UPDATE privileges on the roster just to obtain row locks.
create function trainer_billing.change_gate() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(1946517362, 1);
  return null;
end $$;
create trigger control_gate before insert or update or delete or truncate on trainer_billing.pilot_control
  for each statement execute function trainer_billing.change_gate();
create trigger seat_gate before insert or update or delete or truncate on trainer_billing.pilot_seats
  for each statement execute function trainer_billing.change_gate();
create trigger membership_gate before insert or update or delete or truncate on trainer_billing.memberships
  for each statement execute function trainer_billing.change_gate();

-- Normalize the two forms to the display names consumed by the editor.
-- In particular, a blank delay inherits the setting, while zero is due immediately.
create function trainer_billing.party_data(p jsonb, issuer boolean, fixed_siren text)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare
  delay integer;
  identity_data jsonb:=coalesce(p->'print_identity','{}'::jsonb);
  contacts jsonb:=coalesce(p->'contacts','[]'::jsonb);
  item jsonb;
  common_fields jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>26000
     or p - array['id','revision','name','address','email','siren','vat_number','country','routing_address',
       'recovery_notice','penalty_notice','discount_notice','reform_group','tax_basis','french_services',
       'training_certificate','foreign_french_vat','fiscal_verified','email_consent','category','terms','days',
       'regime','notices','print_identity','contacts'] <> '{}'
     or coalesce(length(btrim(p->>'name')),0) not between 1 and 250
     or coalesce(length(btrim(p->>'address')),0) not between 1 and 500
     or coalesce(p->>'siren','') !~ '^([0-9]{9})?$'
     or coalesce(p->>'country','FR') !~ '^[A-Z]{2}$'
     or coalesce(p->>'category','business') not in ('business','individual','public')
     or coalesce(p->>'regime','standard') not in ('standard','franchise','training_exempt')
     or coalesce(p->>'tax_basis','unknown') not in ('unknown','debits','cash')
     or coalesce(p->>'reform_group','unknown') not in ('unknown','sme_micro','large_eti')
     or exists(select from jsonb_each(p - array['revision','print_identity','contacts','days']) f
       where case when key in ('french_services','training_certificate','foreign_french_vat',
                                'fiscal_verified','email_consent') then jsonb_typeof(value)<>'boolean'
             else jsonb_typeof(value)<>'string' or length(value#>>'{}')>4000
               or translate(value#>>'{}',E'\r\n\t','') ~ '[[:cntrl:]]' end)
     or coalesce(p->>'days','') !~ '^([0-9]{1,3})?$'
  then raise exception 'BILLING_PARTY_REQUIRED'; end if;
  delay:=nullif(p->>'days','')::integer;
  if delay>120 or (issuer and (delay is null or coalesce(btrim(p->>'terms'),'')='')) then
    raise exception 'BILLING_PARTY_REQUIRED';
  end if;
  common_fields:=jsonb_build_object('terms_days',delay,'vat_number',coalesce(p->>'vat_number',''),
    'routing_address',coalesce(p->>'routing_address',''),'recovery_notice',coalesce(p->>'recovery_notice',''),
    'penalty_notice',coalesce(p->>'penalty_notice',''),'discount_notice',coalesce(p->>'discount_notice',''));
  if issuer then
    if p->>'siren' is distinct from fixed_siren or p ? 'contacts'
       or jsonb_typeof(identity_data)<>'object'
       or identity_data-array['status','civil_name','form','capital','office','registry','siret','ape','nda','region']<>'{}'
       or exists(select from jsonb_each(identity_data) f where jsonb_typeof(value)<>'string'
          or length(value#>>'{}')>250 or (value#>>'{}') ~ '[[:cntrl:]]')
       or coalesce(identity_data->>'status','') not in ('','ei','company','other')
       or (identity_data->>'status'='ei' and coalesce(btrim(identity_data->>'civil_name'),'')='')
       or (identity_data->>'status'='company' and (coalesce(btrim(identity_data->>'form'),'')=''
           or coalesce(identity_data->>'capital','') !~ '^[0-9]{1,13}([.][0-9]{1,2})?$'))
       or (coalesce(identity_data->>'siret','')<>'' and (identity_data->>'siret' !~ '^[0-9]{14}$'
           or left(identity_data->>'siret',9)<>fixed_siren))
       or coalesce(identity_data->>'ape','') !~ '^([0-9]{2}[.]?[0-9]{2}[a-zA-Z])?$'
       or coalesce(identity_data->>'nda','') !~ '^([0-9]{11})?$'
       or ((coalesce(identity_data->>'nda','')='')<>(coalesce(btrim(identity_data->>'region'),'')=''))
    then raise exception 'BILLING_PRINT_IDENTITY'; end if;
    return common_fields||jsonb_build_object('print_identity',identity_data,'default_terms',p->>'terms',
      'tax_regime',coalesce(p->>'regime','standard'),'notices',coalesce(p->>'notices',''),
      'reform_group',coalesce(p->>'reform_group','unknown'),'tax_basis',coalesce(p->>'tax_basis','unknown'),
      'french_services',coalesce(p->'french_services','false'::jsonb),
      'training_certificate',coalesce(p->'training_certificate','false'::jsonb));
  end if;
  if p ? 'print_identity' or jsonb_typeof(contacts)<>'array' or jsonb_array_length(contacts)>30
     or length(p->>'email')>254 or coalesce(btrim(p->>'email'),'') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  then raise exception 'BILLING_CONTACT_DETAILS'; end if;
  for item in select value from jsonb_array_elements(contacts) loop
    if jsonb_typeof(item)<>'object' or item-array['first','last','job','phone','email','invoice_mail']<>'{}'
       or exists(select from jsonb_each(item-'invoice_mail') f where jsonb_typeof(value)<>'string'
         or length(value#>>'{}')>254 or value#>>'{}' ~ '[[:cntrl:]]')
       or (item ? 'invoice_mail' and jsonb_typeof(item->'invoice_mail')<>'boolean')
       or (coalesce(item->>'email','')<>'' and item->>'email' !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
       or (item->'invoice_mail'='true' and coalesce(item->>'email','')='')
    then raise exception 'BILLING_CONTACT_DETAILS'; end if;
  end loop;
  return common_fields||jsonb_build_object('legal_name',btrim(p->>'name'),'address',btrim(p->>'address'),
    'siren',coalesce(p->>'siren',''),'billing_email',btrim(p->>'email'),'contacts',contacts,
    'country',coalesce(p->>'country','FR'),'category',coalesce(p->>'category','business'),
    'foreign_french_vat',coalesce(p->'foreign_french_vat','false'::jsonb),
    'fiscal_verified',coalesce(p->'fiscal_verified','false'::jsonb),
    'email_consent',coalesce(p->'email_consent','false'::jsonb),'payment_terms',nullif(btrim(p->>'terms'),''));
end $$;

-- Keep unfinished lines editable. Price only validated line fields. Omitted
-- service dates do not affect a draft amount and are never filled by the API.
create function trainer_billing.draft_totals(p jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare
  line jsonb;
  prices jsonb:='[]';
  incomplete boolean:=false;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>262144
     or p - array['lines','terms','reference','notes','due_date','service_date','missions','deposits',
        'buyer_name','buyer_address','buyer_office','ship_to','billing_email','recovery_notice','penalty_notice',
        'discount_notice','service_framework','framework_label','framework_profile','special_validation',
        'service_start','due_auto','requires_order','requires_nda','buyer_revision'] <> '{}'
     or jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 1 and 200
     or jsonb_typeof(coalesce(p->'missions','[]'))<>'array' or jsonb_array_length(p->'missions')>200
     or coalesce(p->'deposits','[]')<>'[]'
     or exists(select from jsonb_each(p-array['lines','missions','deposits','ship_to','buyer_revision']) f where
       case when key in ('requires_order','requires_nda','due_auto','special_validation')
           then jsonb_typeof(value)<>'boolean'
          else jsonb_typeof(value)<>'string' or length(value#>>'{}')>4000 end)
     or (p?'ship_to' and (jsonb_typeof(p->'ship_to')<>'object'
        or (p->'ship_to')-array['street','postal','city','country']<>'{}'
        or exists(select from jsonb_each(p->'ship_to') f where jsonb_typeof(value)<>'string'
          or length(value#>>'{}')>250)))
  then raise exception 'BILLING_INVALID_DRAFT'; end if;
  for line in select value from jsonb_array_elements(p->'lines') loop
    if jsonb_typeof(line)<>'object'
       or not (line ?& array['label','unit','quantity','unit_price','regime','vat_rate'])
       or line-array['label','unit','quantity','unit_price','regime','vat_rate','discount_pct','nature',
         'service_dates','period_start','final_client','city','postal_prefix','line_note']<>'{}'
       or exists(select from jsonb_each(line-'service_dates') f where
         case when key in ('quantity','unit_price','vat_rate','discount_pct') then
           jsonb_typeof(value) not in ('number','string') or (value#>>'{}') !~ '^([0-9]{1,10}([.][0-9]{1,4})?)?$'
         else jsonb_typeof(value)<>'string' or length(value#>>'{}')>1000 end)
       or length(line->>'line_note')>500 or length(line->>'unit')>30
       or (line?'service_dates' and (jsonb_typeof(line->'service_dates')<>'array'
          or jsonb_array_length(line->'service_dates') not between 1 and 366
          or exists(select from jsonb_array_elements(line->'service_dates') v
            where jsonb_typeof(v)<>'string' or v#>>'{}' !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$')))
    then raise exception 'BILLING_INVALID_LINE'; end if;
    -- The calculation works on a copy. Never replace or invent a saved value.
    if coalesce(btrim(line->>'label'),'')='' or coalesce(btrim(line->>'unit'),'')=''
        or line->>'quantity'='' or line->>'unit_price'='' or line->>'vat_rate'='' then
      incomplete:=true;
    end if;
    prices:=prices||jsonb_build_array(line-array['service_dates','period_start','final_client','city','postal_prefix']);
  end loop;
  if incomplete then return null; end if;
  return trainer_billing.priced_lines(prices);
end $$;

-- A single projection of frozen party names, numbering and signed payment
-- events is used in both spaces. No archive bytes, bank data or user IDs.
create function trainer_billing.history_rows(p_entity uuid,p_recent boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select from trainer_billing.access_grants() g where g.entity_id=p_entity)
    then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.document_id,'entity_id',p_entity,'number',r.number,'issued_on',r.issued_on,'customer',r.customer,
      'kind',r.kind,'credited',r.credited,'originals',r.originals,'gross',r.gross,'paid',r.paid,
      'remaining',case when r.kind='credit' or r.credited then 0 else r.gross-r.paid end) order by r.sequence_value desc),'[]'::jsonb)
    from (
      select a.document_id,a.number,a.issued_on,a.sequence_value,d.gross,
        coalesce(convert_from(a.snapshot,'UTF8')::jsonb->>'kind','invoice') as kind,
        (convert_from(a.snapshot,'UTF8')::jsonb->'simulation' is not distinct from 'false'::jsonb) as originals,
        exists(select from trainer_billing.credit_links c
          where c.entity_id=a.entity_id and c.original_id=a.document_id) as credited,
        convert_from(a.snapshot,'UTF8')::jsonb#>>'{buyer,name}' as customer,
        coalesce((select sum(case when f.reverses is null then f.amount else -f.amount end)
          from trainer_billing.settlements f
          where f.entity_id=a.entity_id and f.document_id=a.document_id),0) as paid
      from trainer_billing.issued_records a join trainer_billing.documents d
        on d.entity_id=a.entity_id and d.id=a.document_id
      where a.entity_id=p_entity order by a.sequence_value desc limit case when p_recent then 5 end
    ) r);
end $$;
revoke all on function trainer_billing.history_rows(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function trainer_billing.history_rows(uuid,boolean) to trainer_billing_writer;

create function trainer_billing.dispatch(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor_id uuid:=trainer_billing.uid();
  company uuid;
  trainer uuid;
  permission_name text;
  mutation boolean:=p_action in ('record_action','save_draft','discard_draft');
  company_row trainer_billing.entities%rowtype;
  previous trainer_billing.events%rowtype;
  old_doc trainer_billing.documents%rowtype;
  input_hash bytea;
  command_key uuid;
  subject uuid;
  client_id uuid;
  operation text;
  version_number integer;
  payload jsonb;
  normalized jsonb;
  totals jsonb;
  response jsonb;
  affected integer;
begin
  if actor_id is null then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_action is null or p_action not in ('my_entities','workspace','document','mission_options',
      'mission_options_for_invoice','draft_for_mission','record_action','save_draft','discard_draft')
     or jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>270000
  then raise exception 'BILLING_INVALID_ACTION'; end if;
  if p_action='my_entities' then
    if p_args<>'{}' then raise exception 'BILLING_INVALID_ACTION'; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'legal_name',e.legal_name,
      'siren',e.siren,'permission',g.permission) order by e.id)
      from trainer_billing.access_grants() g join trainer_billing.entities e on e.id=g.entity_id),'[]');
  end if;
  company:=(p_args->>'p_entity')::uuid;
  if mutation then perform pg_advisory_xact_lock_shared(1946517362, 1); end if;
  select g.trainer_id,g.permission into trainer,permission_name
    from trainer_billing.access_grants() g where g.entity_id=company;
  if not found or (mutation and permission_name='reader') then
    raise insufficient_privilege using message='BILLING_ACCESS_DENIED';
  end if;

  if p_action in ('workspace','mission_options_for_invoice','mission_options') then
    if p_args-array['p_entity','p_only']<>'{}' or (p_action<>'mission_options' and p_args?'p_only')
       or (p_action='mission_options' and p_args->>'p_only' is null)
    then raise exception 'BILLING_INVALID_ACTION'; end if;
    if p_action='mission_options' then
      return coalesce((select jsonb_agg(v) from jsonb_array_elements(
        trainer_billing.mission_options_for_invoice(company)) v
        where v->>'mission_id'=((p_args->>'p_only')::uuid)::text),'[]');
    end if;
    if p_action='mission_options_for_invoice' then
      return trainer_billing.mission_options_for_invoice(company);
    end if;
    select * into strict company_row from trainer_billing.entities where id=company;
    return jsonb_build_object(
      'settings',jsonb_build_object('terms_days',30,'default_terms','',
        'tax_regime','standard','print_identity','{}'::jsonb)||company_row.settings||
          jsonb_build_object('id',company,'siren',company_row.siren,'legal_name',company_row.legal_name,
            'address',company_row.address,'revision',company_row.revision),
      'customers',coalesce((select jsonb_agg(c.data||jsonb_build_object('id',c.id,'entity_id',c.entity_id,
        'revision',c.revision) order by c.data->>'legal_name',c.id)
        from trainer_billing.customers c where c.entity_id=company),'[]'),
      'documents',coalesce((select jsonb_agg(jsonb_build_object(
          'id',d.id,'entity_id',d.entity_id,'kind',d.kind,'status','draft','revision',d.revision,
          'customer_id',d.customer_id,'customer_name',coalesce(nullif(btrim(d.content->>'buyer_name'),''),c.data->>'legal_name'),
          'reference',d.content->>'reference','first_line',d.content#>>'{lines,0,label}',
          'gross',d.gross,'net',d.net,'updated_at',d.updated_at)
        order by d.updated_at desc,d.id) from trainer_billing.documents d
          left join trainer_billing.customers c on c.entity_id=d.entity_id and c.id=d.customer_id
          where d.entity_id=company and d.discarded_at is null),'[]'),
      'missions',trainer_billing.mission_options_for_invoice(company),
      'live',trainer_billing.is_live(company),
      'issued',trainer_billing.history_rows(company,false),
      'balances','[]'::jsonb,'deposits','[]'::jsonb,'history','[]'::jsonb,
      'evidence','[]'::jsonb,'directory','[]'::jsonb);
  elsif p_action='document' then
    if p_args-array['p_entity','p_document']<>'{}' then raise exception 'BILLING_INVALID_ACTION'; end if;
    return (select jsonb_build_object('id',d.id,'entity_id',d.entity_id,'kind',d.kind,'status','draft',
      'customer_id',d.customer_id,'revision',d.revision,'content',d.content,'updated_at',d.updated_at,
      'gross',d.gross,'net',d.net)
      from trainer_billing.documents d where d.entity_id=company
        and d.id=(p_args->>'p_document')::uuid and d.discarded_at is null);
  elsif p_action='draft_for_mission' then
    if p_args-array['p_entity','p_origin','p_mission']<>'{}'
       or coalesce(p_args->>'p_origin','') not in ('personal','organization') or p_args->>'p_mission' is null
    then raise exception 'BILLING_INVALID_ACTION'; end if;
    return to_jsonb(trainer_billing.draft_for_mission(company,p_args->>'p_origin',(p_args->>'p_mission')::uuid));
  end if;

  -- Restrict each command independently. A caller cannot turn a settings
  -- command into a different action, nor pass role, amount or document status.
  if p_action='record_action' then
    operation:=p_args->>'p_kind';
    payload:=p_args->'p_data';
    if p_args-array['p_entity','p_document','p_command','p_kind','p_data']<>'{}'
       or p_args->>'p_document' is not null or coalesce(operation,'') not in ('customer','settings')
       or jsonb_typeof(payload) is distinct from 'object'
    then raise exception 'BILLING_INVALID_ACTION'; end if;
    subject:=(payload->>'id')::uuid;
    version_number:=(payload->>'revision')::integer;
    if operation='settings' then
      if permission_name<>'owner' or subject is distinct from company then
        raise insufficient_privilege using message='BILLING_OWNER_REQUIRED';
      end if;
      if trainer_billing.jwt()->>'aal' is distinct from 'aal2' then
        raise insufficient_privilege using message='BILLING_SETTINGS_MFA_REQUIRED';
      end if;
    end if;
  else
    operation:=p_action;
    subject:=(p_args->>'p_document')::uuid;
    version_number:=(p_args->>'p_revision')::integer;
    if operation='save_draft' then
      if p_args-array['p_entity','p_command','p_document','p_revision','p_customer','p_kind','p_original','p_content']<>'{}'
         or p_args->>'p_kind' is distinct from 'invoice' or p_args->>'p_original' is not null
      then raise exception 'BILLING_INVALID_DRAFT'; end if;
      payload:=p_args->'p_content';
      client_id:=(p_args->>'p_customer')::uuid;
    elsif operation<>'discard_draft' or p_args-array['p_entity','p_command','p_document','p_revision']<>'{}' then
      raise exception 'BILLING_INVALID_ACTION';
    end if;
  end if;
  command_key:=(p_args->>'p_command')::uuid;
  if command_key is null or subject is null or version_number is null
      or version_number not between 0 and 2147483646 then raise exception 'BILLING_INVALID_ACTION'; end if;

  -- Serialize all mutations for the trainer across their issuers, then for
  -- the issuer across its editors. Resolve a replay before testing revisions.
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||trainer::text,0));
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||company::text,0));
  input_hash:=sha256(convert_to(jsonb_build_array(p_action,p_args)::text,'UTF8'));
  select * into previous from trainer_billing.events where entity_id=company and command_id=command_key;
  if found then
    if previous.actor<>actor_id or previous.digest<>input_hash then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
    return previous.result;
  end if;
  if operation in ('settings','customer') then
    select * into strict company_row from trainer_billing.entities where id=company;
    normalized:=trainer_billing.party_data(payload,operation='settings',company_row.siren);
    if operation='settings' then
      update trainer_billing.entities set legal_name=btrim(payload->>'name'),address=btrim(payload->>'address'),
        settings=normalized,revision=revision+1,updated_at=clock_timestamp()
        where id=company and revision=version_number;
    elsif version_number=0 then
      insert into trainer_billing.customers(entity_id,id,data,revision) values(company,subject,normalized,1)
        on conflict (entity_id,id) do nothing;
    else
      update trainer_billing.customers set data=normalized,revision=revision+1,updated_at=clock_timestamp()
        where entity_id=company and id=subject and revision=version_number;
    end if;
  else
    select * into old_doc from trainer_billing.documents
      where entity_id=company and id=subject;
    if (found and (old_doc.discarded_at is not null or old_doc.revision<>version_number))
       or (not found and (version_number<>0 or operation='discard_draft')) then
      raise exception 'BILLING_REVISION_CONFLICT';
    end if;
    if old_doc.created_by<>actor_id and (coalesce(old_doc.content->'missions','[]')<>'[]'
        or coalesce(payload->'missions','[]')<>'[]') then
      raise insufficient_privilege using message='BILLING_ACCESS_DENIED';
    end if;
    if operation='discard_draft' then
      update trainer_billing.documents set discarded_at=clock_timestamp(),updated_at=clock_timestamp(),
        revision=revision+1 where entity_id=company and id=subject and revision=version_number and discarded_at is null;
    else
      if client_id is not null and not exists(select from trainer_billing.customers
           where entity_id=company and id=client_id) then raise exception 'BILLING_CUSTOMER_UNAVAILABLE'; end if;
      if payload?'buyer_revision' and not exists(select from trainer_billing.customers
           where entity_id=company and id=client_id and to_jsonb(revision)=payload->'buyer_revision') then
        raise exception 'BILLING_REVISION_CONFLICT';
      end if;
      totals:=trainer_billing.draft_totals(payload);
      perform trainer_billing.check_sources(company,subject,payload);
      if version_number=0 then
        insert into trainer_billing.documents(entity_id,id,created_by,customer_id,kind,content,revision,net,gross)
          values(company,subject,actor_id,client_id,'invoice',payload,1,(totals->>'net')::numeric,(totals->>'gross')::numeric)
          on conflict (entity_id,id) do nothing;
      else
        update trainer_billing.documents set content=payload,customer_id=client_id,
          net=(totals->>'net')::numeric,gross=(totals->>'gross')::numeric,revision=revision+1,updated_at=clock_timestamp()
          where entity_id=company and id=subject and revision=version_number and discarded_at is null;
      end if;
    end if;
  end if;
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'BILLING_REVISION_CONFLICT'; end if;
  response:=jsonb_build_object('id',subject,'revision',version_number+1);
  if operation in ('save_draft','discard_draft') then
    response:=response||jsonb_build_object('status',case when operation='save_draft' then 'draft' else 'discarded' end);
  end if;
  insert into trainer_billing.events(entity_id,command_id,actor,action,subject_id,digest,result)
    values(company,command_key,actor_id,operation,subject,input_hash,response);
  return response;
exception when data_exception then
  -- Do not echo raw address, customer, identifier or line values on cast errors.
  raise exception 'BILLING_INVALID_ACTION';
end $$;

-- Only the two private entry points run under the restricted role. The API
-- wrappers are parsed at creation to avoid granting USAGE on this schema.
revoke all on function trainer_billing.access_grants(),trainer_billing.permitted(uuid,boolean),
  trainer_billing.party_data(jsonb,boolean,text),trainer_billing.draft_totals(jsonb),
  trainer_billing.change_gate(),trainer_billing.dispatch(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function trainer_billing.permitted(uuid,boolean), trainer_billing.party_data(jsonb,boolean,text),
  trainer_billing.draft_totals(jsonb) to trainer_billing_writer;
grant create on schema trainer_billing to trainer_billing_writer;
alter function trainer_billing.access_grants() owner to trainer_billing_writer;
alter function trainer_billing.dispatch(text,jsonb) owner to trainer_billing_writer;
revoke create on schema trainer_billing from trainer_billing_writer;
grant execute on function trainer_billing.access_grants(),trainer_billing.dispatch(text,jsonb) to authenticated;
-- The deployer's source_rows projection (002) also verifies the request's
-- grants after the temporary membership below has been revoked.
grant execute on function trainer_billing.access_grants() to current_user;

create function public.trainer_billing_access()
returns table(account_id uuid,trainer_id uuid,entity_id uuid,permission text)
language sql stable security invoker set search_path=''
begin atomic
  select a.account_id,a.trainer_id,a.entity_id,a.permission from trainer_billing.access_grants() a;
end;
create function public.trainer_billing(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.dispatch(p_action,p_args);
revoke all on function public.trainer_billing_access(), public.trainer_billing(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.trainer_billing_access(), public.trainer_billing(text,jsonb) to authenticated;

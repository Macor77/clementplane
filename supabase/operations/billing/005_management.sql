begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

alter table billing.entities add column routing_address text not null default '' check(length(routing_address)<=125),
  add column recovery_notice text not null default '',add column penalty_notice text not null default '',add column discount_notice text not null default '',
  add column reform_group text not null default 'unknown' check(reform_group in ('unknown','large_eti','sme_micro')),
  add column french_services boolean not null default false, add column training_certificate boolean not null default false,
  add column tax_basis text not null default 'unknown' check(tax_basis in ('cash','debits','unknown')),
  add column terms_days integer not null default 30 check(terms_days between 0 and 120),
  add column tax_regime text not null default 'standard' check(tax_regime in ('standard','franchise','training_exempt')),
  add column notices text not null default '', add column vat_number text not null default '', add column revision integer not null default 1;
alter table billing.customers add column routing_address text not null default '' check(length(routing_address)<=125),add column foreign_french_vat boolean not null default false, add column fiscal_verified boolean not null default false,
  add column email_consent boolean not null default false, add column terms_days integer check(terms_days between 0 and 120),
  add column siren text not null default '' check(siren='' or siren ~ '^[0-9]{9}$'),
  add column vat_number text not null default '', add column country text not null default 'FR' check(country ~ '^[A-Z]{2}$'),
  add column category text not null default 'business' check(category in ('business','public','individual')),
  add column revision integer not null default 1;
create policy manage_settings on billing.entities for update to billing_writer
  using(exists(select from billing.memberships m where m.entity_id=id and m.permission='owner'))
  with check(exists(select from billing.memberships m where m.entity_id=id and m.permission='owner'));
grant update(legal_name,address,default_terms,terms_days,tax_regime,notices,vat_number,routing_address,recovery_notice,penalty_notice,discount_notice,reform_group,french_services,training_certificate,tax_basis,revision) on billing.entities to billing_writer;
create policy insert_customer on billing.customers for insert to billing_writer with check(billing.permitted(entity_id,true));
create policy edit_customer on billing.customers for update to billing_writer using(billing.permitted(entity_id,true)) with check(billing.permitted(entity_id,true));
grant insert,update(legal_name,address,billing_email,payment_terms,terms_days,siren,vat_number,country,category,fiscal_verified,email_consent,foreign_french_vat,routing_address,revision)
  on billing.customers to billing_writer;

-- All management commands share a journal and a tenant-scoped retry key.
create table billing.actions (
  entity_id uuid not null references billing.entities(id), id uuid not null, document_id uuid,
  kind text not null check(kind in ('customer','settings','payment','reverse','open_case','case_action','close_case','reminder','external')),
  actor uuid not null, at timestamptz not null default clock_timestamp(), data jsonb not null, digest bytea not null,
  primary key(entity_id,id), foreign key(entity_id,document_id) references billing.documents(entity_id,id)
);
create index billing_actions_doc on billing.actions(entity_id,document_id,at);
create unique index billing_one_payment_reversal on billing.actions(entity_id,(data->>'payment_id')) where kind='reverse';
alter table billing.actions enable row level security;
create policy read_actions on billing.actions for select to authenticated,billing_writer using(billing.permitted(entity_id,false));
create policy append_action on billing.actions for insert to billing_writer with check(billing.permitted(entity_id,true) and actor=auth.uid());
create trigger preserve_actions before update or delete on billing.actions for each row execute function billing.guard_history();
revoke all on billing.actions from public,anon,authenticated,service_role;
grant select on billing.actions to authenticated,billing_writer;
grant insert on billing.actions to billing_writer;

create view billing_api.customers with (security_invoker=true) as select * from billing.customers;
create view billing_api.settings with (security_invoker=true) as select * from billing.entities;
create view billing_api.history with (security_invoker=true) as select entity_id,id,document_id,kind,at,data from billing.actions
  where document_id is not null;
create view billing_api.balances with (security_invoker=true) as
select d.entity_id,d.id,d.number,d.customer_id,d.kind,d.snapshot->>'due_date' as due_date,
  (d.snapshot->'amounts'->>'gross')::numeric as gross,
  amounts.paid,credits.applied,
  (d.snapshot->'amounts'->>'gross')::numeric-credits.applied-amounts.paid as remaining,
  d.snapshot->'amounts'->'vat_breakdown' as vat_breakdown,
  coalesce((select a.kind='open_case' from billing.actions a
    where a.entity_id=d.entity_id and a.document_id=d.id and a.kind in ('open_case','close_case') order by a.at desc,a.id desc limit 1),false) as suspended
from billing.documents d
cross join lateral (select coalesce(sum(case a.kind when 'payment' then (a.data->>'amount')::numeric
    when 'reverse' then -(a.data->>'amount')::numeric end),0) as paid from billing.actions a
    where a.entity_id=d.entity_id and a.document_id=d.id) amounts
cross join lateral (select coalesce(sum((c.snapshot->'amounts'->>'gross')::numeric),0) as applied from billing.documents c
    where c.entity_id=d.entity_id and c.original_id=d.id and c.kind='credit' and c.status='issued') credits
where d.status='issued' and d.kind<>'credit';
grant usage on schema billing_api to billing_writer;
grant select on billing_api.balances to billing_writer;

create function billing.action(p_entity uuid,p_document uuid,p_command uuid,p_kind text,p_data jsonb)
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
      insert into billing.customers as c(entity_id,id,legal_name,address,billing_email,payment_terms,terms_days,siren,vat_number,country,category,fiscal_verified,email_consent,foreign_french_vat,routing_address)
      select p_entity,customer,p_data->>'name',p_data->>'address',nullif(p_data->>'email',''),nullif(p_data->>'terms',''),
        nullif(p_data->>'days','')::integer,coalesce(p_data->>'siren',''),coalesce(p_data->>'vat_number',''),
        coalesce(p_data->>'country','FR'),coalesce(p_data->>'category','business'),coalesce((p_data->>'fiscal_verified')::boolean,false),coalesce((p_data->>'email_consent')::boolean,false),coalesce((p_data->>'foreign_french_vat')::boolean,false),coalesce(p_data->>'routing_address','')
        where version=0 or exists(select from billing.customers where entity_id=p_entity and id=customer and revision=version)
      on conflict(entity_id,id) do update set legal_name=excluded.legal_name,address=excluded.address,billing_email=excluded.billing_email,
        payment_terms=excluded.payment_terms,terms_days=excluded.terms_days,siren=excluded.siren,vat_number=excluded.vat_number,
        country=excluded.country,category=excluded.category,fiscal_verified=excluded.fiscal_verified,email_consent=excluded.email_consent,foreign_french_vat=excluded.foreign_french_vat,routing_address=excluded.routing_address,revision=c.revision+1 where c.revision=version;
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
grant create on schema billing to billing_writer;
alter function billing.action(uuid,uuid,uuid,text,jsonb) owner to billing_writer;
revoke create on schema billing from billing_writer;
create function billing_api.record_action(p_entity uuid,p_document uuid,p_command uuid,p_kind text,p_data jsonb) returns uuid
language sql security invoker set search_path='' as $$select billing.action(p_entity,p_document,p_command,p_kind,p_data)$$;
create function billing_api.preview_amounts(p_entity uuid,p_lines jsonb) returns jsonb language sql stable security invoker set search_path='' as $$
  select billing.priced_lines(p_lines) where billing.permitted(p_entity,false);
$$;
revoke all on function billing.action(uuid,uuid,uuid,text,jsonb),billing_api.record_action(uuid,uuid,uuid,text,jsonb),
  billing_api.preview_amounts(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function billing.action(uuid,uuid,uuid,text,jsonb),billing.priced_lines(jsonb),
  billing_api.record_action(uuid,uuid,uuid,text,jsonb),billing_api.preview_amounts(uuid,jsonb) to authenticated;
revoke all on billing_api.customers,billing_api.settings,billing_api.history,billing_api.balances from public,anon,authenticated,service_role;
grant select on billing_api.customers,billing_api.settings,billing_api.history,billing_api.balances to authenticated;
grant select on billing_api.balances to billing_writer;
commit;

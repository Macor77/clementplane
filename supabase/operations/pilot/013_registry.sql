-- No pre-existing person, invitation or organization is itself a billing mandate.
alter table trainer_billing.pilot_control add column lookup_enabled boolean not null default false;
alter table trainer_billing.setup_requests
  add column self_series_account bytea,
  add column verified_siren text,
  add column verified_until timestamptz,
  add column verified_account bytea,
  add column registry_identity jsonb,
  add constraint verified_setup check(
    num_nonnulls(verified_siren,verified_until,verified_account)=0 or
    (num_nonnulls(verified_siren,verified_until,verified_account)=3 and verified_siren ~ '^[0-9]{9}$'));

-- The approval evidence stays outside the client API. Record only the scope and
-- expiry of a private check. Passing a null SIREN cancels that check.
create function trainer_billing.verify_authority(p_slot integer,p_account uuid,p_trainer uuid,
    p_siren text,p_revision uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(1946517362,1);
  update trainer_billing.setup_requests r set
    verified_siren=p_siren,
    verified_until=case when p_siren is not null then clock_timestamp()+interval '30 days' end,
    verified_account=case when p_siren is not null then sha256(convert_to(lower(u.email),'UTF8')) end
    from auth.users u
    where r.slot=p_slot and r.user_id=p_account and r.trainer_id=p_trainer
      and r.revision is not distinct from p_revision and u.id=r.user_id
      and (p_siren is null or (
        p_siren ~ '^[0-9]{9}$' and p_siren<>'000000000' and (r.siren is null or r.siren=p_siren)
        and r.review_state='pending' and u.email_confirmed_at is not null and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=now())
        and exists(select from public.trainers t where t.user_id=u.id and t.id=p_trainer)
        and not exists(select from public.trainers t where t.user_id=u.id and t.id<>p_trainer)));
  if not found then raise exception 'PILOT_SETUP_CHANGED'; end if;
end $$;
revoke all on function trainer_billing.verify_authority(integer,uuid,uuid,text,uuid)
  from public,anon,authenticated,service_role,trainer_billing_writer;

-- Bind an official reply to one invitation, one request revision and one SIREN.
-- Keep neither the response body nor a second copy of the legal name and address.
create table trainer_billing.registry_checks(
  ticket uuid primary key default gen_random_uuid(),
  slot smallint not null references trainer_billing.setup_requests(slot) on delete cascade,
  revision uuid, siren text not null check(siren ~ '^[0-9]{9}$'),
  started_at timestamptz not null default clock_timestamp(),
  lookup_id uuid unique, status text check(status in ('active','closed','manual','unavailable')),
  fingerprint bytea, identity_data jsonb
);
alter table trainer_billing.registry_checks enable row level security;
revoke all on trainer_billing.registry_checks from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.registry_query(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  request trainer_billing.setup_requests%rowtype;
  entry trainer_billing.registry_checks%rowtype;
  identifier text:=p_args->>'siren';
  current_time_utc timestamptz;
  state text:=p_args->>'status';
  company text:=p_args->>'legal_name';
  address_line text:=p_args->>'address';
  siret text:=p_args->>'siret';
  ape text:=p_args->>'ape';
  category text:=p_args->>'legal_category';
begin
  if p_action not in ('begin','finish') or p_action is null or jsonb_typeof(p_args) is distinct from 'object'
    or octet_length(p_args::text)>8192 or coalesce(identifier,'') !~ '^[0-9]{9}$' or identifier='000000000'
    or exists(select from jsonb_each(p_args) a where jsonb_typeof(a.value)<>'string')
    or (select sum(n/10+n%10)%10 from (
      select substr(identifier,i,1)::integer * case when i%2=0 then 2 else 1 end as n
      from generate_series(1,9) i) digits)<>0 then return null; end if;
  perform pg_advisory_xact_lock(1946517362,1);
  current_time_utc:=clock_timestamp();
  select r.* into request from trainer_billing.setup_requests r
    join auth.users u on u.id=r.user_id join public.trainers t on t.user_id=u.id and t.id=r.trainer_id
    where u.id::text=p_args->>'account_id' and t.id::text=p_args->>'trainer_id'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
      and r.review_state<>'refused'
      and exists(select from trainer_billing.pilot_control where enabled and lookup_enabled);
  if not found then return null; end if;

  if p_action='begin' then
    delete from trainer_billing.registry_checks where started_at<current_time_utc-interval '10 minutes' and status is distinct from 'closed';
    if (select count(*) from trainer_billing.registry_checks where slot=request.slot
          and started_at>current_time_utc-interval '1 minute')>=10
       or (select count(*) from trainer_billing.registry_checks
          where started_at>current_time_utc-interval '1 second')>=6 then return null; end if;
    insert into trainer_billing.registry_checks(slot,revision,siren)
      values(request.slot,request.revision,identifier) returning * into entry;
    return jsonb_build_object('ticket',entry.ticket);
  end if;
  select * into entry from trainer_billing.registry_checks
    where slot=request.slot order by started_at desc,ticket desc limit 1;
  if not found or entry.ticket::text is distinct from p_args->>'ticket'
    or entry.revision is distinct from request.revision or entry.siren<>identifier
    or entry.status is not null or entry.started_at<current_time_utc-interval '15 seconds'
    or state is null or state not in ('active','closed','manual','unavailable')
    or num_nonnulls(company,address_line,siret,ape,category)<>5 then return null; end if;
  if state='active' then
    if length(company) not between 1 and 250 or company<>btrim(company)
       or length(address_line) not between 1 and 500 or address_line<>btrim(address_line)
       or (company||address_line) ~ '[[:cntrl:]]'
       or siret !~ '^[0-9]{14}$' or left(siret,9)<>identifier
       or ape !~ '^([0-9]{2}[.]?[0-9]{2}[A-Z])?$' or category !~ '^([0-9]{4})?$'
      then return null; end if;
    entry.fingerprint:=sha256(convert_to(jsonb_build_array(company,address_line)::text,'UTF8'));
    entry.identity_data:=jsonb_build_object('siret',siret,'ape',ape);
  elsif (company||address_line||siret||ape||category)<>'' then return null; end if;
  -- Keep the most recent known cessation even after a lookup expires.
  -- Supersede it only on a fresh public active/closed answer for this SIREN.
  if state in ('active','closed') then
    delete from trainer_billing.registry_checks where slot=request.slot and siren=identifier and status='closed';
  end if;
  update trainer_billing.registry_checks set status=state,lookup_id=gen_random_uuid(),
    fingerprint=entry.fingerprint,identity_data=entry.identity_data
    where ticket=entry.ticket returning * into entry;
  return jsonb_build_object('siren',identifier,'status',state,'legal_name',company,'address',address_line,
    'siret',siret,'ape',ape,'legal_category',category,'lookup_id',entry.lookup_id);
end $$;
revoke all on function trainer_billing.registry_query(text,jsonb) from public,anon,authenticated,trainer_billing_writer;
grant execute on function trainer_billing.registry_query(text,jsonb) to service_role;
create function public.trainer_billing_lookup(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.registry_query(p_action,p_args);
revoke all on function public.trainer_billing_lookup(text,jsonb) from public,anon,authenticated;
grant execute on function public.trainer_billing_lookup(text,jsonb) to service_role;

-- A manual decision or a different company cancels any earlier clearance.
create function trainer_billing.clear_authority() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.review_state<>'pending' or new.siren is distinct from old.verified_siren then
    new.verified_siren:=null; new.verified_until:=null; new.verified_account:=null;
  end if;
  if new.siren is distinct from old.siren then new.registry_identity:=null; end if;
  return new;
end $$;
revoke all on function trainer_billing.clear_authority() from public,anon,authenticated,service_role,trainer_billing_writer;
create trigger clear_authority before update of review_state,siren on trainer_billing.setup_requests
  for each row execute function trainer_billing.clear_authority();

-- Keep the existing personal RLS checks and input validation, but disallow
-- bypass of the company status check by calling the old internal routine.
grant trainer_billing_writer to current_user with inherit true, set true;
grant execute on function trainer_billing.enrollment(text,jsonb) to current_user;
revoke execute on function trainer_billing.enrollment(text,jsonb) from authenticated;
revoke trainer_billing_writer from current_user;

create function trainer_billing.registry_enrollment(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  request trainer_billing.setup_requests%rowtype;
  entry trainer_billing.registry_checks%rowtype;
  actor uuid:=trainer_billing.uid();
  saved jsonb; company_id uuid;
  enabled_lookup boolean;
  match_registry boolean:=false;
begin
  if p_action='submit' then perform pg_advisory_xact_lock(1946517362,1); end if;
  -- Authorize through the original RLS-protected endpoint before examining any slot.
  saved:=trainer_billing.enrollment('status','{}');
  if saved is null or actor is null or saved->>'account_id' is distinct from actor::text then return null; end if;
  select exists(select from trainer_billing.pilot_control where enabled and lookup_enabled) into enabled_lookup;
  if p_action='status' and p_args='{}' then
    return saved||jsonb_build_object('lookup_enabled',enabled_lookup);
  end if;
  if p_action is distinct from 'submit' or jsonb_typeof(p_args) is distinct from 'object' then
    raise exception 'BILLING_INVALID_SETUP'; end if;
  select * into strict request from trainer_billing.setup_requests
    where user_id=actor and trainer_id::text=saved->>'trainer_id';
  if p_args?'lookup_id' then
    select * into entry from trainer_billing.registry_checks where slot=request.slot
      order by started_at desc,ticket desc limit 1;
    if not found or not enabled_lookup or entry.lookup_id is null
       or entry.lookup_id::text is distinct from p_args->>'lookup_id'
       or entry.siren is distinct from p_args->>'siren' or entry.revision is distinct from request.revision
       or entry.started_at<clock_timestamp()-interval '10 minutes'
      then raise exception 'BILLING_LOOKUP_CHANGED'; end if;
  end if;
  saved:=trainer_billing.enrollment('submit',p_args-'lookup_id');
  if saved is null then return null; end if;
  -- Omitting the ticket cannot turn a known closure into an approved request.
  if (select c.status from trainer_billing.registry_checks c where c.slot=request.slot
        and c.siren=saved->>'siren' and c.status in ('active','closed')
        order by c.started_at desc,c.ticket desc limit 1)='closed'
    then raise exception 'BILLING_COMPANY_CLOSED'; end if;
  match_registry:=entry.status='active' and entry.fingerprint=sha256(convert_to(
    jsonb_build_array(saved->>'legal_name',saved->>'address')::text,'UTF8'));
  update trainer_billing.setup_requests set registry_identity=case when match_registry then entry.identity_data end
    where slot=request.slot returning * into strict request;
  if match_registry and request.verified_siren=request.siren and request.verified_until>clock_timestamp()
      and exists(select from auth.users u where u.id=actor
        and request.verified_account=sha256(convert_to(lower(u.email),'UTF8')))
      and not exists(select from trainer_billing.entities where siren=request.siren)
      and not exists(select from trainer_billing.setup_requests r where r.slot<>request.slot and r.siren=request.siren)
    then
    company_id:=trainer_billing.approve_setup(request.slot,actor,request.trainer_id,request.revision);
    perform trainer_billing.seat_access(request.slot,actor,company_id,true);
    if not exists(select from trainer_billing.access_grants() g where g.account_id=actor
        and g.entity_id=company_id and g.trainer_id=request.trainer_id and g.permission='owner')
      then raise exception 'PILOT_SEAT_MISMATCH'; end if;
    return jsonb_build_object('account_id',actor,'trainer_id',request.trainer_id,
                             'state','activated','entity_id',company_id,'permission','owner');
  end if;
  return saved||jsonb_build_object('lookup_enabled',enabled_lookup);
end $$;
revoke all on function trainer_billing.registry_enrollment(text,jsonb)
  from public,anon,service_role,trainer_billing_writer;
grant execute on function trainer_billing.registry_enrollment(text,jsonb) to authenticated;
create or replace function public.trainer_billing_enrollment(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.registry_enrollment(p_action,p_args);

-- Use the same new-issuer boundary for operator and automatic approval. Never
-- adopt an existing company, start a series or open issuance in this path.
create or replace function trainer_billing.approve_setup(p_slot integer,p_account uuid,p_trainer uuid,p_revision uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare request trainer_billing.setup_requests%rowtype; issuer uuid;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  select * into request from trainer_billing.setup_requests
    where slot=p_slot and user_id=p_account and trainer_id=p_trainer and revision=p_revision and review_state='pending';
  if not found then raise exception 'PILOT_SETUP_CHANGED'; end if;
  if (select c.status from trainer_billing.registry_checks c where c.slot=request.slot
        and c.siren=request.siren and c.status in ('active','closed')
        order by c.started_at desc,c.ticket desc limit 1)='closed'
    then raise exception 'BILLING_COMPANY_CLOSED'; end if;
  delete from trainer_billing.setup_requests where slot=request.slot and revision=request.revision;
  issuer:=trainer_billing.stage_owner(p_slot,p_account,p_trainer,request.siren,request.legal_name,request.address);
  if request.registry_identity is not null then
    update trainer_billing.entities set settings=jsonb_build_object('print_identity',request.registry_identity)
      where id=issuer and revision=0 and settings='{}';
  end if;
  update trainer_billing.pilot_seats set admission_revision=p_revision,
    self_series_account=request.self_series_account,
    self_series_issuer=case when request.self_series_account is not null then issuer end
    where slot=p_slot and user_id=p_account;
  update trainer_billing.access_notices set status='cancelled',finished_at=now()
    where user_id=p_account and revision=p_revision and status='pending';
  return issuer;
end $$;

do $boundary$
begin
  if pg_has_role(current_user,'trainer_billing_writer','USAGE') or pg_has_role(current_user,'trainer_billing_writer','SET')
    or has_function_privilege('authenticated','trainer_billing.enrollment(text,jsonb)','execute')
    or has_function_privilege('authenticated','public.trainer_billing_lookup(text,jsonb)','execute')
    or has_function_privilege('anon','public.trainer_billing_lookup(text,jsonb)','execute')
    or exists(select from trainer_billing.pilot_control where lookup_enabled)
    or exists(select from trainer_billing.setup_requests where verified_siren is not null)
    then raise exception 'PILOT_REGISTRY_INSTALLATION_NOT_CLOSED'; end if;
end $boundary$;

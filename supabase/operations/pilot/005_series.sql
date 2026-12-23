-- Record the opening of a series independently of all drafts. A reviewed
-- opening is an immutable handover, not a running counter or an issuance.
create function trainer_billing.series_number(p_prefix text,p_value bigint,p_width integer)
returns text language sql immutable strict security invoker set search_path=''
return p_prefix || lpad(p_value::text,greatest(p_width,length(p_value::text)),'0');

-- One validator for the owner's submission, stored opening and approval.
-- Match the operator rehearsal, including exact padding and the Paris date.
create function trainer_billing.series_opening(p_plan jsonb,p_today date)
returns bigint language plpgsql immutable strict security invoker set search_path='' as $$
declare
  fields constant text[]:=array['mode','prefix','min_digits','expected_next','issuer_confirmed',
    'last_reference','last_issue_date','reconciled','previous_stopped'];
  v_prefix text:=p_plan->>'prefix';
  v_digits integer;
  v_last bigint:=0;
  suffix text;
begin
  if jsonb_typeof(p_plan)<>'object' or octet_length(p_plan::text)>2048
     or not (p_plan ?& fields) or p_plan-fields<>'{}'
     or coalesce(p_plan->>'mode','') not in ('first','resume')
     or jsonb_typeof(p_plan->'prefix')<>'string' or v_prefix !~ '^[A-Za-z0-9/-]{0,23}[A-Za-z/-]$'
     or jsonb_typeof(p_plan->'min_digits')<>'number' or p_plan->>'min_digits' !~ '^([1-9]|1[0-5])$'
     or jsonb_typeof(p_plan->'expected_next')<>'string' or p_plan->'issuer_confirmed'<>'true'
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  v_digits:=(p_plan->>'min_digits')::integer;
  if p_plan->>'mode'='first' then
    if p_plan->'last_reference'<>'null' or p_plan->'last_issue_date'<>'null'
       or p_plan->'reconciled'<>'false' or p_plan->'previous_stopped'<>'false'
      then raise exception 'BILLING_INVALID_SERIES'; end if;
  else
    if p_plan->'reconciled'<>'true' or p_plan->'previous_stopped'<>'true'
       or jsonb_typeof(p_plan->'last_issue_date')<>'string'
       or p_plan->>'last_issue_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (p_plan->>'last_issue_date')::date>p_today
       or jsonb_typeof(p_plan->'last_reference')<>'string'
      then raise exception 'BILLING_INVALID_SERIES'; end if;
    suffix:=substr(p_plan->>'last_reference',length(v_prefix)+1);
    if suffix !~ '^[0-9]{1,15}$' then raise exception 'BILLING_INVALID_SERIES'; end if;
    v_last:=suffix::bigint;
    if v_last not between 1 and 999999999999998
       or p_plan->>'last_reference'<>trainer_billing.series_number(v_prefix,v_last,v_digits)
      then raise exception 'BILLING_INVALID_SERIES'; end if;
  end if;
  if p_plan->>'expected_next'<>trainer_billing.series_number(v_prefix,v_last+1,v_digits)
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  return v_last;
exception when data_exception then
  raise exception 'BILLING_INVALID_SERIES';
end $$;

-- Bind the verified SIREN permanently to this issuer. Neither a profile
-- deletion nor switching between trainer and OF creates a fresh opening.
alter table trainer_billing.entities add constraint issuer_identity unique(id,siren);
create table trainer_billing.series_plans (
  entity_id uuid primary key,
  siren text unique not null,
  revision uuid not null default gen_random_uuid(),
  submitted_by uuid not null,
  submitted_at timestamptz not null default statement_timestamp(),
  plan jsonb not null,
  last_value bigint not null,
  approved_at timestamptz,
  foreign key(entity_id,siren) references trainer_billing.entities(id,siren),
  check(last_value=trainer_billing.series_opening(plan,(submitted_at at time zone 'Europe/Paris')::date))
);
alter table trainer_billing.series_plans enable row level security;
revoke all on trainer_billing.series_plans from public,anon,authenticated,service_role;
grant select,insert(entity_id,siren,submitted_by,plan,last_value),
  update(revision,submitted_at,plan,last_value) on trainer_billing.series_plans to trainer_billing_writer;

-- The operator can approve a pending revision only. Preserve its exact
-- contents and prohibit subsequent replacement, even via a direct edit.
create function trainer_billing.freeze_opening() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if old.approved_at is not null then raise exception 'BILLING_SERIES_LOCKED'; end if;
  if tg_op='DELETE' then return old; end if;
  if (to_jsonb(new)-'approved_at')<>(to_jsonb(old)-'approved_at')
     and (new.approved_at is not null or new.revision=old.revision)
    then raise exception 'PILOT_SERIES_CHANGED'; end if;
  return new;
end $$;
create trigger protect_opening before update or delete on trainer_billing.series_plans
  for each row execute function trainer_billing.freeze_opening();

-- Recheck the confirmed account and the exact trainer at both boundaries.
-- No client or billing role needs table privileges on the identity service.
create function trainer_billing.series_owner(p_entity uuid,p_account uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select from trainer_billing.memberships m join trainer_billing.pilot_seats s using(user_id)
    join auth.users u on u.id=s.user_id join public.trainers t on t.id=s.trainer_id and t.user_id=u.id
    where m.entity_id=p_entity and m.user_id=p_account and m.permission='owner' and s.enabled
      and exists(select from trainer_billing.pilot_control where enabled)
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())
      and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
  )
$$;
revoke all on function trainer_billing.series_number(text,bigint,integer),
  trainer_billing.series_opening(jsonb,date),trainer_billing.series_owner(uuid,uuid),
  trainer_billing.freeze_opening() from public,anon,authenticated,service_role;
grant execute on function trainer_billing.series_number(text,bigint,integer),
  trainer_billing.series_opening(jsonb,date),trainer_billing.series_owner(uuid,uuid) to trainer_billing_writer;
create policy read_opening on trainer_billing.series_plans for select to trainer_billing_writer
  using(trainer_billing.series_owner(entity_id,(select trainer_billing.uid())));
create policy propose_opening on trainer_billing.series_plans for all to trainer_billing_writer
  using(approved_at is null and submitted_by=(select trainer_billing.uid())
    and (select trainer_billing.jwt()->>'aal')='aal2'
    and trainer_billing.series_owner(entity_id,submitted_by));

create function trainer_billing.approve_series(p_entity uuid,p_revision uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare proposal trainer_billing.series_plans%rowtype;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  select * into proposal from trainer_billing.series_plans
    where entity_id=p_entity and revision=p_revision for update;
  if not found then raise exception 'PILOT_SERIES_CHANGED'; end if;
  if not trainer_billing.series_owner(p_entity,proposal.submitted_by)
    then raise exception 'PILOT_SERIES_OWNER_REQUIRED'; end if;
  if proposal.approved_at is not null then return; end if;
  if proposal.last_value<>trainer_billing.series_opening(proposal.plan,
      (statement_timestamp() at time zone 'Europe/Paris')::date)
    then raise exception 'PILOT_SERIES_CHANGED'; end if;
  update trainer_billing.series_plans set approved_at=clock_timestamp()
    where entity_id=p_entity and revision=p_revision;
end $$;
revoke all on function trainer_billing.approve_series(uuid,uuid)
  from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.series_request(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid:=trainer_billing.uid();
  issuer uuid;
  issuer_siren text;
  proposal trainer_billing.series_plans%rowtype;
  payload jsonb;
  opening bigint;
begin
  if p_action is null or p_action not in ('status','submit')
     or jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>2304
     or jsonb_typeof(p_args->'p_entity') is distinct from 'string'
     or (p_action='status' and p_args-'p_entity'<>'{}')
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  issuer:=(p_args->>'p_entity')::uuid;
  if p_action='submit' then perform pg_advisory_xact_lock_shared(1946517362,1); end if;
  select e.siren into issuer_siren from trainer_billing.entities e
    join trainer_billing.access_grants() g on g.entity_id=e.id
    where e.id=issuer and g.account_id=actor and g.permission='owner'
      and trainer_billing.series_owner(issuer,actor);
  if not found then return null; end if;
  if p_action='submit' then
    if trainer_billing.jwt()->>'aal' is distinct from 'aal2' then
      raise insufficient_privilege using message='BILLING_SERIES_MFA_REQUIRED';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||issuer::text,0));
  end if;
  select * into proposal from trainer_billing.series_plans where entity_id=issuer;
  if p_action='submit' then
    if proposal.approved_at is not null then raise exception 'BILLING_SERIES_LOCKED'; end if;
    payload:=p_args-'p_entity';
    opening:=trainer_billing.series_opening(payload,(statement_timestamp() at time zone 'Europe/Paris')::date);
    if proposal.entity_id is null then
      insert into trainer_billing.series_plans(entity_id,siren,submitted_by,plan,last_value)
        values(issuer,issuer_siren,actor,payload,opening) returning * into proposal;
    elsif proposal.submitted_by<>actor then
      raise exception 'BILLING_SERIES_LOCKED';
    elsif proposal.plan<>payload then
      update trainer_billing.series_plans set plan=payload,last_value=opening,
        revision=gen_random_uuid(),submitted_at=statement_timestamp()
        where entity_id=issuer and submitted_by=actor and approved_at is null returning * into proposal;
      if not found then raise exception 'BILLING_SERIES_LOCKED'; end if;
    end if;
  end if;
  return jsonb_build_object('p_entity',issuer,'state',case
    when proposal.entity_id is null then 'empty' when proposal.approved_at is null then 'pending'
    else 'approved' end)||coalesce(proposal.plan,'{}'::jsonb);
exception when data_exception then
  raise exception 'BILLING_INVALID_SERIES';
end $$;
revoke all on function trainer_billing.series_request(text,jsonb) from public,anon,authenticated,service_role;
grant create on schema trainer_billing to trainer_billing_writer;
alter function trainer_billing.series_request(text,jsonb) owner to trainer_billing_writer;
revoke create on schema trainer_billing from trainer_billing_writer;
grant execute on function trainer_billing.series_request(text,jsonb) to authenticated;

create function public.trainer_billing_series(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.series_request(p_action,p_args);
revoke all on function public.trainer_billing_series(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.trainer_billing_series(text,jsonb) to authenticated;
revoke trainer_billing_writer from current_user;

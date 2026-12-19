-- Disposable fixture only. No account is enrolled by this script.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

-- The operator can suspend the whole pilot without modifying memberships.
-- No row (including immediately after installation) means no access.
create table billing.pilot_control (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
create table billing.pilot_seats (
  slot smallint primary key check(slot between 1 and 5),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  enabled boolean not null default false
);
alter table billing.pilot_control enable row level security;
alter table billing.pilot_seats enable row level security;
revoke all on billing.pilot_control,billing.pilot_seats
  from public,anon,authenticated,service_role,billing_writer,billing_report_worker;
create policy pilot_switch on billing.pilot_control for select to authenticated,billing_writer
  using(enabled);
create policy own_pilot_seat on billing.pilot_seats for select to authenticated,billing_writer
  using(enabled and user_id=(select auth.uid()));
grant select(enabled) on billing.pilot_control to authenticated,billing_writer;
grant select(user_id,enabled) on billing.pilot_seats to authenticated,billing_writer;

create function billing.in_pilot() returns boolean language sql stable security invoker set search_path='' as $$
  select exists (select 1 from billing.pilot_control where enabled)
     and exists (select 1 from billing.pilot_seats where enabled and user_id=(select auth.uid()))
     and (select public.current_trainer_profile_id()) is not null
$$;
revoke all on function billing.in_pilot() from public,anon,authenticated,service_role;
grant execute on function billing.in_pilot() to authenticated,billing_writer;

-- Guard membership reads (including owner-only actions). The explicit check
-- inside permitted also applies when called by a privileged mission function.
create policy require_pilot on billing.memberships as restrictive for select to authenticated,billing_writer
  using ((select billing.in_pilot()));
create or replace function billing.permitted(p_entity uuid,p_write boolean) returns boolean
language sql stable security invoker set search_path='' as $$
  select (select billing.in_pilot()) and exists (
    select 1 from billing.memberships m
    where m.entity_id=p_entity and m.user_id=(select auth.uid()) and m.entity_kind='trainer'
      and (not p_write or m.permission in ('owner','editor')))
$$;

-- The client checks this projection for its own session only. It never
-- receives the roster, slot numbers or a reusable capability.
create view billing_api.pilot_access with (security_invoker=true) as
  select m.user_id as account_id, public.current_trainer_profile_id() as trainer_id,
         m.entity_id,m.permission
  from billing.memberships m
  where m.user_id=(select auth.uid()) and m.entity_kind='trainer' and (select billing.in_pilot());
revoke all on billing_api.pilot_access from public,anon,authenticated,service_role;
grant select on billing_api.pilot_access to authenticated;
commit;

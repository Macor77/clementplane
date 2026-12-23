-- Isolated consent rehearsal only. No tokens, external actions or privileges
-- for actual transmission. Never consult this table in a live adapter.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

create table billing.fixture_delegations(
  entity_id uuid not null,
  user_id uuid not null references billing.pilot_seats(user_id) on delete cascade,
  primary key(entity_id,user_id),
  foreign key(entity_id,user_id) references billing.memberships(entity_id,user_id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  phase text not null check(phase in ('pending','cancelled','mismatch','linked','revoked')),
  session_key bytea,
  expected_siren text not null,
  changed_at timestamptz not null default clock_timestamp(),
  check ((phase='pending')=(session_key is not null))
);
alter table billing.fixture_delegations enable row level security;
revoke all on billing.fixture_delegations from public,anon,authenticated,service_role,billing_report_worker;
grant select,insert,update on billing.fixture_delegations to billing_writer;
create policy manage_own_fixture_links on billing.fixture_delegations for all to billing_writer
  using (user_id=auth.uid() and auth.jwt()->>'aal'='aal2' and exists(
    select 1 from billing.memberships m where m.entity_id=fixture_delegations.entity_id
    and m.user_id=auth.uid() and m.permission='owner'))
  with check(user_id=auth.uid() and auth.jwt()->>'aal'='aal2' and exists(
    select 1 from billing.memberships m where m.entity_id=fixture_delegations.entity_id
    and m.user_id=auth.uid() and m.permission='owner'));

-- A suspended participant must not recover a pending or active grant when
-- re-enrolled. The operator owns these maintenance triggers, not the browser.
create function billing.clear_fixture_delegations() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='pilot_control' and tg_op='UPDATE' then
    if old.enabled is not distinct from new.enabled then return null; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('billing.fixture_delegations',0));
  if tg_table_name='pilot_control' then
    delete from billing.fixture_delegations;
  elsif tg_table_name='pilot_seats' then
    delete from billing.fixture_delegations d where d.user_id=old.user_id;
  elsif tg_table_name='memberships' then
    delete from billing.fixture_delegations d where d.entity_id=old.entity_id and d.user_id=old.user_id;
  end if;
  return null;
end $$;
revoke all on function billing.clear_fixture_delegations() from public,anon,authenticated,service_role,billing_writer;
create trigger fixture_pause after update of enabled or delete on billing.pilot_control
  for each row execute function billing.clear_fixture_delegations();
create trigger fixture_disable after update of enabled on billing.pilot_seats
  for each row when(old.enabled is distinct from new.enabled) execute function billing.clear_fixture_delegations();
create trigger fixture_change_owner after update of permission on billing.memberships
  for each row when(old.permission is distinct from new.permission) execute function billing.clear_fixture_delegations();

create function billing.fixture_connection(p_entity uuid,p_action text,p_version uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  session_key_hash bytea:=sha256(convert_to(nullif(auth.jwt()->>'session_id',''),'UTF8'));
  row_link billing.fixture_delegations%rowtype;
  expected text;
  result text;
begin
  if p_action is null or p_action not in ('status','start','cancel','other_company','accept','disconnect')
    then raise exception 'BILLING_CONNECTION_ACTION'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('billing.fixture_delegations',0));
  perform pg_advisory_xact_lock(hashtextextended('fixture.link.'||p_entity::text||who::text,0));
  if session_key_hash is null or coalesce(auth.jwt()->>'aal','')<>'aal2'
     or not billing.permitted(p_entity,true) or not exists(
       select 1 from billing.memberships m where m.entity_id=p_entity and m.user_id=who and m.permission='owner')
    then raise insufficient_privilege using message='BILLING_OWNER_MFA_REQUIRED'; end if;
  select siren into strict expected from billing.entities where id=p_entity;
  select * into row_link from billing.fixture_delegations d where d.entity_id=p_entity and d.user_id=who;
  result:=coalesce(row_link.phase,'unlinked');
  if row_link.expected_siren is distinct from expected and row_link.version is not null then
    result:='mismatch';
  elsif result='pending' and
        (row_link.session_key is distinct from session_key_hash or row_link.changed_at<=clock_timestamp()-interval '5 minutes') then
    result:='expired';
  end if;
  if p_action<>'status' then
    if row_link.version is distinct from p_version then raise exception 'BILLING_CONNECTION_CHANGED'; end if;
    if p_action='start' and result not in ('linked','pending') then
      result:='pending';
    elsif p_action='disconnect' and result='linked' then
      result:='revoked';
    elsif result='pending' and p_action in ('cancel','other_company','accept') then
      result:=case p_action when 'cancel' then 'cancelled' when 'other_company' then 'mismatch' else 'linked' end;
    else
      raise exception 'BILLING_CONNECTION_CHANGED';
    end if;
    insert into billing.fixture_delegations(entity_id,user_id,phase,session_key,expected_siren)
      values(p_entity,who,result,case when result='pending' then session_key_hash end,expected)
      on conflict (entity_id,user_id) do update set phase=excluded.phase,session_key=excluded.session_key,
        expected_siren=excluded.expected_siren,version=excluded.version,changed_at=excluded.changed_at
      returning * into row_link;
  end if;
  return jsonb_build_object('simulation',true,'phase',result,'version',row_link.version,'entity',p_entity,
      'siren',expected,'transmission',false);
end $$;
grant create on schema billing to billing_writer;
alter function billing.fixture_connection(uuid,text,uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
create function billing_api.fixture_connection(p_entity uuid,p_action text,p_version uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select billing.fixture_connection(p_entity,p_action,p_version)
$$;
revoke all on function billing.fixture_connection(uuid,text,uuid),billing_api.fixture_connection(uuid,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function billing.fixture_connection(uuid,text,uuid),billing_api.fixture_connection(uuid,text,uuid)
  to authenticated;
commit;

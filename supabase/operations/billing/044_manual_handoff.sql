-- Disposable fixture. A file reservation and a self-reported deposit are
-- distinct from provider events. Neither grants a provider permission.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

-- One immutable route per issued document, even across concurrent sessions.
create table billing.fixture_channels(
  entity_id uuid not null, document_id uuid not null, manual boolean not null,
  actor uuid not null, reserved_at timestamptz not null default clock_timestamp(),
  payload bytea, primary key(entity_id,document_id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id),
  check (manual=(payload is not null))
);
create table billing.fixture_deposits(
  entity_id uuid not null, document_id uuid not null,
  actor uuid not null, recorded_at timestamptz not null default clock_timestamp(),
  deposit_day date not null, reference text not null,
  primary key(entity_id,document_id),
  foreign key(entity_id,document_id) references billing.fixture_channels(entity_id,document_id),
  check (length(reference) between 1 and 80 and reference !~ '[[:cntrl:]]')
);
alter table billing.fixture_channels enable row level security;
alter table billing.fixture_deposits enable row level security;
revoke all on billing.fixture_channels,billing.fixture_deposits from public,anon,authenticated,service_role;
grant select,insert on billing.fixture_channels,billing.fixture_deposits to billing_writer;
create policy read_channels on billing.fixture_channels for select to billing_writer using(billing.permitted(entity_id,false));
create policy write_channels on billing.fixture_channels for insert to billing_writer
  with check(billing.permitted(entity_id,true) and actor=auth.uid());
create policy read_deposits on billing.fixture_deposits for select to billing_writer using(billing.permitted(entity_id,false));
create policy write_deposits on billing.fixture_deposits for insert to billing_writer
  with check(billing.permitted(entity_id,true) and actor=auth.uid());
create trigger preserve_fixture_channels before update or delete on billing.fixture_channels
  for each row execute function billing.guard_history();
create trigger preserve_fixture_deposits before update or delete on billing.fixture_deposits
  for each row execute function billing.guard_history();

create function billing.lock_fixture_channel() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  insert into billing.fixture_channels(entity_id,document_id,manual,actor)
    values(new.entity_id,new.document_id,false,new.actor)
    on conflict(entity_id,document_id) do nothing;
  if not exists(select 1 from billing.fixture_channels
       where entity_id=new.entity_id and document_id=new.document_id and not manual)
    then raise exception 'BILLING_CHANNEL_TAKEN'; end if;
  return new;
end $$;
revoke all on function billing.lock_fixture_channel() from public,anon,authenticated,service_role;
grant execute on function billing.lock_fixture_channel() to billing_writer;
create trigger fixture_channel before insert on billing.dispatches
  for each row when (new.plan->>'channel'='platform') execute function billing.lock_fixture_channel();

create function billing.fixture_handoff(p_entity uuid,p_document uuid,p_action text,p_day date,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  doc billing.documents%rowtype;
  channel billing.fixture_channels%rowtype;
  receipt billing.fixture_deposits%rowtype;
  ref text:=btrim(p_reference);
  linked boolean;
begin
  if p_action is null or p_action not in ('status','reserve','confirm') then raise exception 'BILLING_HANDOFF_ACTION'; end if;
  if not billing.permitted(p_entity,p_action<>'status') then
    raise insufficient_privilege using message='BILLING_ACCESS_DENIED';
  end if;
  -- Match the lock order of prepare_delivery (document, then channel).
  -- The competing insert must not hold the channel while waiting on its FK.
  if p_action='reserve' then
    select * into strict doc from billing.documents
      where entity_id=p_entity and id=p_document and status='issued' for update;
  else
    select * into strict doc from billing.documents
      where entity_id=p_entity and id=p_document and status='issued';
  end if;
  if billing.delivery_plan(doc.snapshot)->>'channel' is distinct from 'platform'
    then raise exception 'BILLING_ROUTE_REQUIRES_REVIEW'; end if;
  if exists(select 1 from billing.dispatches where entity_id=p_entity and document_id=p_document) then
    if p_action<>'status' then raise exception 'BILLING_CHANNEL_TAKEN'; end if;
    return jsonb_build_object('phase','automatic','simulation',true);
  end if;

  if p_action='reserve' then
    insert into billing.fixture_channels(entity_id,document_id,manual,actor,payload)
      values(p_entity,p_document,true,auth.uid(),convert_to(billing.ubl(doc.snapshot),'UTF8'))
      on conflict(entity_id,document_id) do nothing;
  end if;
  select * into channel from billing.fixture_channels where entity_id=p_entity and document_id=p_document;
  if channel.manual is false or (channel.manual is null and p_action<>'status') then
    raise exception 'BILLING_CHANNEL_TAKEN';
  end if;
  if p_action='confirm' then
    if ref is null or length(ref) not between 1 and 80 or ref !~ '[^[:space:]]' or ref ~ '[[:cntrl:]]'
      or p_day is null or p_day<(doc.snapshot->>'issued_on')::date
      or p_day>(clock_timestamp() at time zone 'Europe/Paris')::date
      then raise exception 'BILLING_HANDOFF_DETAILS'; end if;
    insert into billing.fixture_deposits(entity_id,document_id,actor,deposit_day,reference)
      values(p_entity,p_document,auth.uid(),p_day,ref)
      on conflict(entity_id,document_id) do nothing;
  end if;
  select * into receipt from billing.fixture_deposits where entity_id=p_entity and document_id=p_document;
  if p_action='confirm' and (receipt.reference is distinct from ref or receipt.deposit_day is distinct from p_day)
    then raise exception 'BILLING_CHANNEL_TAKEN'; end if;
  select exists(select 1 from billing.fixture_delegations l join billing.entities e on e.id=l.entity_id
    where l.entity_id=p_entity and l.user_id=auth.uid() and l.phase='linked' and l.expected_siren=e.siren) into linked;
  return jsonb_build_object('simulation',true,'linked',linked,'issued',doc.snapshot->>'issued_on',
    'phase',case when receipt.reference is not null then 'declared' when channel.manual then 'reserved' else 'available' end,
    'day',receipt.deposit_day,'reference',receipt.reference,
    'xml',case when channel.manual and receipt.reference is null then convert_from(channel.payload,'UTF8') end);
end $$;
grant create on schema billing to billing_writer;
alter function billing.fixture_handoff(uuid,uuid,text,date,text) owner to billing_writer;
revoke create on schema billing from billing_writer;
create function billing_api.fixture_handoff(p_entity uuid,p_document uuid,p_action text,p_day date,p_reference text)
returns jsonb language sql security invoker set search_path='' as $$
  select billing.fixture_handoff(p_entity,p_document,p_action,p_day,p_reference)
$$;
revoke all on function billing.fixture_handoff(uuid,uuid,text,date,text),billing_api.fixture_handoff(uuid,uuid,text,date,text)
  from public,anon,authenticated,service_role;
grant execute on function billing.fixture_handoff(uuid,uuid,text,date,text),billing_api.fixture_handoff(uuid,uuid,text,date,text)
  to authenticated;
commit;

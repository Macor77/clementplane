-- Disposable fixture only. Never replace the buyer or rewrite an issued XML.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

-- Only the fixture owner can lock the operator's directory rows. This trigger
-- has no caller-supplied arguments and grants no new rights to the web roles.
create function billing.check_dispatch_recipient() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  frozen jsonb; explicit_choice boolean;
  buyer_siren text; destination text;
begin
  select d.snapshot,d.content ? 'recipient_route' into strict frozen,explicit_choice
    from billing.documents d
    where d.entity_id=new.entity_id and d.id=new.document_id and d.status='issued';
  -- The two bound sandbox companies have separate technical endpoints.
  if frozen->'sandbox_route_verified'='true'::jsonb then return null; end if;
  buyer_siren:=frozen#>>'{buyer,siren}';
  destination:=frozen#>>'{buyer,routing_address}';
  if billing.valid_recipient_address(buyer_siren,destination) is not true then
    raise exception 'BILLING_RECIPIENT_INACTIVE';
  end if;

  -- Older snapshots can lack the marker. Respect explicit choices from their
  -- saved content and any directory now available for the frozen SIREN.
  if frozen->'recipient_directory_verified' is distinct from 'true'::jsonb
    and not explicit_choice and not exists(select from billing.fixture_recipient_entries r
      where r.entity_id=new.entity_id and r.siren=buyer_siren)
    then return null; end if;

  -- A concurrent deactivation must finish before this check or wait for our
  -- commit. Never hold a PostgreSQL lock during a call to the provider.
  perform 1 from billing.fixture_recipient_entries r
    where r.entity_id=new.entity_id and r.siren=buyer_siren
      and r.address=destination and r.active for share;
  if not found then raise exception 'BILLING_RECIPIENT_INACTIVE'; end if;
  return null;
end $$;
revoke all on function billing.check_dispatch_recipient()
  from public,anon,authenticated,service_role,billing_writer,billing_report_worker;

-- AFTER INSERT runs only on a new reservation or first attempt. On failure
-- the whole write rolls back. ON CONFLICT DO NOTHING keeps replays readable.
create trigger check_channel_recipient after insert on billing.fixture_channels
  for each row execute function billing.check_dispatch_recipient();
create trigger check_attempt_recipient after insert on billing.sandbox_attempts
  for each row execute function billing.check_dispatch_recipient();
commit;

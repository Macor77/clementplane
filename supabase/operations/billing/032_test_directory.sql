-- Only the resettable fixture. The test operator loads synthetic records per
-- issuer. The browser has no write route to this table or to SUPER PDP.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

-- Same conservative 0225 subset as recipientAddress in the directory reader.
create function billing.valid_recipient_address(siren text,address text)
returns boolean language sql immutable strict set search_path='' as $$
  select left(address,9)=siren and address ~ '^[0-9]{9}(_[A-Za-z0-9_]{1,100})?$'
    and lower(right(address,8))<>'_replyto'
$$;
revoke all on function billing.valid_recipient_address(text,text) from public,anon,authenticated,service_role;
grant execute on function billing.valid_recipient_address(text,text) to authenticated,billing_writer;

create table billing.fixture_recipient_entries(
  entity_id uuid not null references billing.entities(id),
  siren text not null check(siren ~ '^00000[0-9]{4}$'),
  address text not null check(billing.valid_recipient_address(siren,address)),
  active boolean not null,
  primary key(entity_id,siren,address)
);
create unique index recipient_case_identity on billing.fixture_recipient_entries(entity_id,siren,lower(address));
alter table billing.fixture_recipient_entries enable row level security;
revoke all on billing.fixture_recipient_entries from public,anon,authenticated,service_role,billing_writer;
create policy recipient_lookup on billing.fixture_recipient_entries for select to authenticated,billing_writer
  using (billing.permitted(entity_id,true));
grant select on billing.fixture_recipient_entries to authenticated,billing_writer;

create function billing_api.fixture_recipient_directory(p_entity uuid,p_siren text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not billing.permitted(p_entity,true) then
    raise insufficient_privilege using message='BILLING_ACCESS_DENIED';
  end if;
  if p_siren is null or p_siren !~ '^00000[0-9]{4}$' then raise exception 'BILLING_DIRECTORY_FIXTURE_ONLY'; end if;
  return (select jsonb_build_object('simulation',true,'entity',p_entity,'siren',p_siren,
    'known',count(*)>0,'data',coalesce(jsonb_agg(jsonb_build_object(
      'identifier','0225:'||r.address,'company',jsonb_build_object('number',r.siren),
      'is_active',r.active) order by r.address),'[]'::jsonb))
    from billing.fixture_recipient_entries r where r.entity_id=p_entity and r.siren=p_siren);
end $$;
revoke all on function billing_api.fixture_recipient_directory(uuid,text) from public,anon,authenticated,service_role;
grant execute on function billing_api.fixture_recipient_directory(uuid,text) to authenticated;

-- An explicitly selected endpoint is tied to both the customer UUID and its
-- current SIREN. Re-read eligibility at issue, never fall back on a stale pick.
-- Keep the existing special mapping for the two sandbox companies separate.
create function billing.fixture_recipient_address(e billing.entities,c billing.customers,content jsonb)
returns text language plpgsql stable security invoker set search_path='' as $$
declare
  choice jsonb:=content->'recipient_route';
  options text[];
  known boolean;
begin
  if e.id is distinct from c.entity_id or c.id is null then return null; end if;
  if c.category<>'business' or c.country<>'FR' or billing.fixture_route_match(e,c) is not null then
    if choice is not null then return null; end if;
    return c.routing_address;
  end if;
  select count(*)>0,array_agg(address) filter(where active) into known,options
    from billing.fixture_recipient_entries where entity_id=e.id and siren=c.siren;
  if choice is not null then
    if choice=jsonb_build_object('customer_id',c.id,'siren',c.siren,'address',choice->>'address')
      and (choice->>'address')=any(options) then return choice->>'address'; end if;
    return null;
  end if;
  if not known then
    if billing.valid_recipient_address(c.siren,c.routing_address) then return c.routing_address; end if;
    return null;
  end if;
  if cardinality(options)=1 and c.routing_address=options[1] then return options[1]; end if;
  return null;
end $$;
revoke all on function billing.fixture_recipient_address(billing.entities,billing.customers,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function billing.fixture_recipient_address(billing.entities,billing.customers,jsonb)
  to authenticated,billing_writer;
commit;

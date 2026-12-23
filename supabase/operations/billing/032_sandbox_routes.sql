-- Disposable fixture only. An operator binds two synthetic legal identities to
-- a specific pair of SUPER PDP test endpoints. No API credentials are stored.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

create table billing.sandbox_routes (
  entity_id uuid not null, customer_id uuid not null,
  company_id bigint not null check(company_id between 1 and 9007199254740991),
  buyer_company_id bigint not null check(buyer_company_id between 1 and 9007199254740991),
  seller_siren text not null check(seller_siren ~ '^00000[0-9]{4}$'),
  buyer_siren text not null check(buyer_siren ~ '^00000[0-9]{4}$'),
  primary key(entity_id,customer_id),
  foreign key(entity_id,company_id) references billing.sandbox_companies(entity_id,company_id),
  foreign key(entity_id,customer_id) references billing.customers(entity_id,id),
  check(company_id<>buyer_company_id and seller_siren<>buyer_siren)
);
alter table billing.sandbox_routes enable row level security;
revoke all on billing.sandbox_routes from public,anon,authenticated,service_role,billing_writer;
create policy read_fixture_routes on billing.sandbox_routes for select to authenticated,billing_writer
  using (billing.permitted(entity_id,false));
grant select on billing.sandbox_routes to authenticated,billing_writer;
create trigger preserve_fixture_route before update or delete on billing.sandbox_routes
  for each row execute function billing.guard_history();

-- NULL means use the normal routing check. A mismatched registered pair must
-- always fail, including a fallback to an ordinary SIREN or a reply-to address.
create function billing.fixture_route_match(e billing.entities,c billing.customers)
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce(e.siren=r.seller_siren and c.siren=r.buyer_siren
    and e.routing_address='315143296_'||r.company_id::text
    and c.routing_address='315143296_'||r.buyer_company_id::text
    and c.category='business' and c.country='FR',false)
  from billing.sandbox_routes r
  where r.entity_id=e.id and r.entity_id=c.entity_id and r.customer_id=c.id
$$;
revoke all on function billing.fixture_route_match(billing.entities,billing.customers)
  from public,anon,authenticated,service_role;
grant execute on function billing.fixture_route_match(billing.entities,billing.customers)
  to authenticated,billing_writer;
commit;

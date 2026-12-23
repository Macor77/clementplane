begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
-- Server-side credentials live outside PostgreSQL. Only the operator provisions this binding.
create table billing.sandbox_companies (
 entity_id uuid primary key references billing.entities(id),company_id bigint not null unique check(company_id>0),
 unique(entity_id,company_id)
);
create table billing.sandbox_attempts (
 entity_id uuid not null,document_id uuid not null,company_id bigint not null,
 external_id uuid not null unique,requested_at timestamptz not null default clock_timestamp(), primary key(entity_id,document_id),
 foreign key(entity_id,document_id) references billing.dispatches(entity_id,document_id),
 foreign key(entity_id,company_id) references billing.sandbox_companies(entity_id,company_id)
);
create table billing.transmission_events (
 entity_id uuid not null,document_id uuid not null,provider text not null check(provider in ('superpdp-sandbox','brevo-fixture')),
 event_id text not null check(length(event_id) between 1 and 160),code text not null check(length(code) between 1 and 120),
 occurred_at timestamptz not null, primary key(entity_id,provider,event_id),
 foreign key(entity_id,document_id) references billing.dispatches(entity_id,document_id)
);
do $$ declare t text; begin
 foreach t in array array['sandbox_companies','sandbox_attempts','transmission_events'] loop
   execute format('alter table billing.%I enable row level security',t);
   execute format('revoke all on billing.%I from public,anon,authenticated,service_role',t);
 end loop;
 foreach t in array array['sandbox_attempts','transmission_events'] loop
   execute format('create trigger preserve_fixture_log before update or delete on billing.%I for each row execute function billing.guard_history()',t);
   execute format('create policy event_read on billing.%I for select to billing_writer using(billing.permitted(entity_id,false))',t);
   execute format('grant select on billing.%I to billing_writer',t);
 end loop;
end $$;
create policy event_member_read on billing.transmission_events for select to authenticated using(billing.permitted(entity_id,false));
grant select on billing.transmission_events to authenticated;
create function billing.claim_sandbox_attempt(p_entity uuid,p_document uuid,p_company bigint,p_hash text,p_external uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select from billing.dispatches d join billing.sandbox_companies c using(entity_id) where d.entity_id=p_entity
  and d.document_id=p_document and d.plan->>'channel'='platform' and encode(d.sha256,'hex')=p_hash and c.company_id=p_company)
 then raise exception 'BILLING_SANDBOX_BINDING'; end if;
 insert into billing.sandbox_attempts(entity_id,document_id,company_id,external_id) values(p_entity,p_document,p_company,p_external)
   on conflict(entity_id,document_id) do nothing;
 return found;
end $$;
revoke all on function billing.claim_sandbox_attempt(uuid,uuid,bigint,text,uuid) from public,anon,authenticated,service_role;
create or replace function billing_api.delivery(p_entity uuid,p_document uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('plan',billing.delivery_plan(d.snapshot),'state',t.state,'at',t.at,
   'xml',convert_from(t.xml_bytes,'UTF8'),'sha256',encode(t.sha256,'hex'),'events',coalesce((
    select jsonb_agg(jsonb_build_object('provider',e.provider,'code',e.code,'at',e.occurred_at) order by e.occurred_at,e.event_id)
     from billing.transmission_events e where e.entity_id=d.entity_id and e.document_id=d.id),'[]'::jsonb))
 from billing.documents d left join billing.dispatches t on t.entity_id=d.entity_id and t.document_id=d.id
 where d.entity_id=p_entity and d.id=p_document and d.status='issued'
$$;
commit;

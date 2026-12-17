-- Local fixture only. A receipt must survive even if the first event arrives much later.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

alter table billing.sandbox_links
  alter column provider_document_id drop not null,
  add column outcome text not null default 'submitted',
  add column recorded_at timestamptz not null default clock_timestamp(),
  add constraint receipt_consistency check (
    (outcome='submitted' and provider_document_id is not null)
    or (outcome='rejected' and provider_document_id is null)
  );

-- Never accept a bound receipt for a third party's attempt. The document lock also
-- serializes the first receipt with the existing save_sandbox_page implementation.
create function billing.save_sandbox_receipt(p_entity uuid,p_document uuid,p_company bigint,p_external uuid,
  p_hash text,p_state text,p_provider_id bigint) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from billing.sandbox_attempts a
    join billing.dispatches t using(entity_id,document_id)
    where a.entity_id=p_entity and a.document_id=p_document and a.company_id=p_company
      and a.external_id=p_external and encode(t.sha256,'hex')=p_hash and t.plan->>'channel'='platform'
    for update of a;
  if not found then raise exception 'BILLING_SANDBOX_BINDING'; end if;
  insert into billing.sandbox_links(entity_id,document_id,company_id,provider_document_id,outcome)
    values(p_entity,p_document,p_company,p_provider_id,p_state) on conflict do nothing;
  if not exists(select from billing.sandbox_links
    where entity_id=p_entity and document_id=p_document and company_id=p_company
      and outcome=p_state and provider_document_id is not distinct from p_provider_id)
  then raise exception 'BILLING_SANDBOX_RECEIPT_CONFLICT'; end if;
  return true;
end $$;

-- The deterministic dispatch reference is used only if no earlier attempt exists.
create function billing.sandbox_dispatch_context(p_entity uuid,p_document uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'companyId',c.company_id,'externalId',coalesce(a.external_id,t.id),
    'expectedHash',encode(t.sha256,'hex'),
    'xml',case when l.outcome is null then convert_from(t.xml_bytes,'UTF8') end,
    'state',coalesce(l.outcome,case when a.external_id is null then 'not_requested' else 'reconciliation_required' end),
    'providerDocumentId',l.provider_document_id,'afterId',coalesce((
      select max(e.event_id::bigint) from billing.transmission_events e
      where e.entity_id=t.entity_id and e.document_id=t.document_id and e.provider='superpdp-sandbox'
    ),0))
  from billing.dispatches t join billing.sandbox_companies c using(entity_id)
    join billing.documents d on d.entity_id=t.entity_id and d.id=t.document_id
    left join billing.sandbox_attempts a on a.entity_id=t.entity_id and a.document_id=t.document_id
    left join billing.sandbox_links l on l.entity_id=t.entity_id and l.document_id=t.document_id
  where t.entity_id=p_entity and t.document_id=p_document and t.state='simulated'
    and t.plan->>'channel'='platform' and d.status='issued' and d.snapshot->'simulation'='true'::jsonb
    and (a.company_id is null or a.company_id=c.company_id)
$$;
revoke all on function billing.sandbox_dispatch_context(uuid,uuid),
  billing.save_sandbox_receipt(uuid,uuid,bigint,uuid,text,text,bigint)
  from public,anon,authenticated,service_role,billing_writer,billing_report_worker;

-- Each call shares the attempt lock with receipt and page writes. No lock is
-- held during the provider request. A later run fences out earlier readers.
create function billing.begin_sandbox_sync(p_entity uuid,p_document uuid,p_company bigint,p_external uuid,
  p_provider_id bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare session_id uuid:=gen_random_uuid(); cursor_id bigint;
begin
  perform 1 from billing.sandbox_attempts a
    join billing.sandbox_links l using(entity_id,document_id,company_id)
    where a.entity_id=p_entity and a.document_id=p_document and a.company_id=p_company
      and a.external_id=p_external and l.outcome='submitted' and l.provider_document_id=p_provider_id
    for update of a;
  if not found then raise exception 'BILLING_SANDBOX_BINDING'; end if;
  -- Preserve the promise of another page across interruptions. An empty
  -- restart cannot cancel that promise and accidentally unblock payment.
  insert into billing.sandbox_syncs(entity_id,document_id,run_id)
    values(p_entity,p_document,session_id)
    on conflict(entity_id,document_id) do update set run_id=excluded.run_id,checked_through=null;
  select coalesce(max(event_id::bigint),0) into cursor_id from billing.transmission_events
    where entity_id=p_entity and document_id=p_document and provider='superpdp-sandbox';
  return jsonb_build_object('runId',session_id,'afterId',cursor_id);
end $$;

create function billing.finish_sandbox_sync(p_entity uuid,p_document uuid,p_run uuid,p_after bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from billing.sandbox_attempts where entity_id=p_entity and document_id=p_document for update;
  if not found then return false; end if;
  update billing.sandbox_syncs set checked_through=p_after
    where entity_id=p_entity and document_id=p_document and run_id=p_run and not more_expected
      and p_after=(select coalesce(max(event_id::bigint),0) from billing.transmission_events
        where entity_id=p_entity and document_id=p_document and provider='superpdp-sandbox');
  return found;
end $$;
revoke all on function billing.begin_sandbox_sync(uuid,uuid,bigint,uuid,bigint),
  billing.finish_sandbox_sync(uuid,uuid,uuid,bigint)
  from public,anon,authenticated,service_role,billing_writer,billing_report_worker;

-- Expose a status, never an operator credential, external reference or company ID.
-- prepare_recipients calls delivery under the restricted billing_writer role.
create policy read_my_sync on billing.sandbox_syncs for select to authenticated,billing_writer
  using (billing.permitted(entity_id,false));
grant select(entity_id,document_id,complete) on billing.sandbox_syncs to authenticated,billing_writer;
create policy read_my_attempt on billing.sandbox_attempts for select to authenticated
  using (billing.permitted(entity_id,false));
create policy read_my_receipt on billing.sandbox_links for select to authenticated
  using (billing.permitted(entity_id,false));
grant select(entity_id,document_id) on billing.sandbox_attempts to authenticated;
grant select(entity_id,document_id,outcome) on billing.sandbox_links to authenticated;
create or replace function billing_api.delivery(p_entity uuid,p_document uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('plan',coalesce(t.plan,billing.delivery_plan(d.snapshot)),'state',t.state,'at',t.at,
    'sandbox',coalesce(l.outcome,case when a.document_id is not null then 'reconciliation_required' end),
    'history_complete',case when l.outcome='submitted' then coalesce(s.complete,false) end,
    'xml',convert_from(t.xml_bytes,'UTF8'),'sha256',encode(t.sha256,'hex'),'events',coalesce((
      select jsonb_agg(jsonb_build_object('provider',e.provider,'code',e.code,'at',e.occurred_at)
        order by e.occurred_at,e.event_id)
      from billing.transmission_events e where e.entity_id=d.entity_id and e.document_id=d.id),'[]'::jsonb))
  from billing.documents d
    left join billing.dispatches t on t.entity_id=d.entity_id and t.document_id=d.id
    left join billing.sandbox_attempts a on a.entity_id=d.entity_id and a.document_id=d.id
    left join billing.sandbox_links l on l.entity_id=d.entity_id and l.document_id=d.id
    left join billing.sandbox_syncs s on s.entity_id=d.entity_id and s.document_id=d.id
  where d.entity_id=p_entity and d.id=p_document and d.status='issued'
$$;
commit;

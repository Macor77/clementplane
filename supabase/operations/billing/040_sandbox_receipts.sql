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

-- Use the same invoker-scoped contribution view as the preview. Neither a
-- technical receipt nor a match creates or updates billing.actions.
grant select(entity_id,document_id,kind,scope,category,correction,amount,actual_date,breakdown,allocation)
  on billing_api.report_contributions to billing_writer;
create function billing.sandbox_payment_review(p_entity uuid,p_document uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with history as (
    select e.code,e.payment_digest from billing.transmission_events e
    where e.entity_id=p_entity and e.document_id=p_document and e.provider='superpdp-sandbox'
  ), received as (
    select count(*) n,count(payment_digest) detailed,count(distinct payment_digest) distinct_keys,
           array_agg(payment_digest order by payment_digest) keys
    from history where code='fr:212'
  ), local_entries as (
    -- One key per payment, not one sum per day. Rates are in hundredths of
    -- a percentage point and amounts in cents. Reject any loss of precision.
    select c.amount,c.actual_date,p.id,p.at,
      exists(select from billing.actions undo where undo.entity_id=p.entity_id and undo.document_id=p.document_id
        and undo.kind='reverse' and undo.data->>'payment_id'=p.id::text
        and (undo.data->>'amount')::numeric=c.amount) as cancelled,
      case when c.scope='domestic' and c.category='service'
                 and c.amount>0 and bands.checked and bands.total=c.amount
                 and bands.n between 1 and 32 and bands.n=bands.unique_rates
      then encode(sha256(convert_to('fr:212|EUR|MEN|'||c.actual_date||'|'||bands.parts,'UTF8')),'hex')
      end as digest
    from billing_api.report_contributions c
    join billing.actions p on p.entity_id=c.entity_id and p.document_id=c.document_id
      and p.id=c.source_id and p.kind='payment'
    cross join lateral (
      select sum(x.part) total,
        count(*) filter(where x.part>0) n,
        count(distinct x.rate) filter(where x.part>0) unique_rates,
        bool_and(coalesce(x.regime='standard' and x.rate>0 and x.rate<=100
          and x.rate*100=trunc(x.rate*100) and x.part>=0 and x.part*100=trunc(x.part*100),false)) checked,
        string_agg(trim_scale(x.rate*100)::text||':'||trim_scale(x.part*100)::text,'|' order by x.rate)
          filter(where x.part>0) parts
      from (
        select split.value::numeric part,(c.breakdown->split.key->>'rate')::numeric rate,
               c.breakdown->split.key->>'regime' regime
        from jsonb_each_text(c.allocation) split
      ) x
    ) bands
    where c.entity_id=p_entity and c.document_id=p_document and c.kind='payment' and not c.correction
  ), recorded as (
    select count(*) n,count(digest) detailed,count(distinct digest) distinct_keys,
           array_agg(digest order by digest) keys from local_entries
  ), reversed as (
    select count(*) n,sum((a.data->>'amount')::numeric) total
    from billing.actions a
    where a.entity_id=p_entity and a.document_id=p_document and a.kind='reverse'
  ), comparison as (
    select r.n received_count,l.n local_count,r.keys remote_keys,l.keys local_keys,
      rev.n reversed_count,rev.total reversed_total,
      r.n=r.detailed and r.n=r.distinct_keys and l.n=l.detailed and l.n=l.distinct_keys and r.keys=l.keys
        and rev.n=(select count(*) from local_entries where cancelled)
        and rev.total=(select sum(amount) from local_entries where cancelled)
        and not exists(select from billing.documents adj where adj.entity_id=p_entity
          and adj.original_id=p_document and adj.status='issued') as exact_reversal,
      exists(select from history having bool_or(code='api:validated')
        or count(distinct code) filter(where code in ('fr:200','fr:201','fr:202','fr:203'))=4) validated,
      case
    when r.n=0 then null
    when exists(select from history where code in ('api:rejected','api:invalid','fr:206','fr:207','fr:208',
         'fr:210','fr:213','fr:501','ppf:refused','ppf:rejected') or code like 'ppf:%-rejected')
      then 'unavailable'
    when rev.n>0
      or exists(select from billing.documents a where a.entity_id=p_entity and a.original_id=p_document and a.status='issued')
      then 'correction'
    when r.n<>r.detailed or l.n<>l.detailed then 'unavailable'
    when l.n=0 then 'missing'
    when r.n<>r.distinct_keys or l.n<>l.distinct_keys then 'ambiguous'
    when r.keys<>l.keys then 'mismatch'
    else 'matched' end as result
    from received r cross join recorded l cross join reversed rev
    join billing.sandbox_syncs s on s.entity_id=p_entity and s.document_id=p_document and s.complete
    join billing.documents d on d.entity_id=s.entity_id and d.id=s.document_id
    where d.kind='invoice' and d.status='issued' and d.snapshot->'simulation'='true'::jsonb
  )
  -- Keep the previous check code. A partial explanation is trustworthy only
  -- when all the keys from one side are unique and present on the other.
  select case when result is not null then jsonb_build_object(
    'check',case when result='matched' and not validated then 'unavailable' else result end,
    -- Read-only explanation of a possible adjustment. Keep payment IDs and
    -- fingerprints on the server. No match is inferred from the amount alone.
    'projection',case when result='correction' and reversed_count>0 and validated and exact_reversal then
      (select jsonb_agg(jsonb_build_object('cents',amount*100,'day',actual_date,'cancelled',cancelled)
         order by at,id) from local_entries) end,
    'summary',case
      when result='correction' and reversed_count>0 then
        jsonb_build_object('reversed',reversed_count,'reversed_amount',reversed_total)
      when result='matched' and validated then
        jsonb_build_object('matched',received_count)
      when result='mismatch' and validated and received_count<local_count and remote_keys <@ local_keys then
        jsonb_build_object('matched',received_count,'pending',local_count-received_count,
          'pending_amount',(select sum(amount) from local_entries where not (digest=any(remote_keys))))
      when result='mismatch' and validated and received_count>local_count and local_keys <@ remote_keys then
        jsonb_build_object('matched',local_count,'unlinked',received_count-local_count)
    end)
  end from comparison
$$;
revoke all on function billing.sandbox_payment_review(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing.sandbox_payment_review(uuid,uuid) to authenticated,billing_writer;

create function billing.sandbox_payment_status(p_entity uuid,p_document uuid)
returns text language sql stable security invoker set search_path='' as $$
  select billing.sandbox_payment_review(p_entity,p_document)->>'check'
$$;
revoke all on function billing.sandbox_payment_status(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing.sandbox_payment_status(uuid,uuid) to authenticated,billing_writer;

create or replace function billing_api.delivery(p_entity uuid,p_document uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('plan',coalesce(t.plan,billing.delivery_plan(d.snapshot)),'state',t.state,'at',t.at,
    'sandbox',coalesce(l.outcome,case when a.document_id is not null then 'reconciliation_required' end),
    'history_complete',case when l.outcome='submitted' then coalesce(s.complete,false) end,
    'payment_check',review.result->>'check','payment_summary',review.result->'summary',
    'payment_projection',review.result->'projection',
    'xml',convert_from(t.xml_bytes,'UTF8'),'sha256',encode(t.sha256,'hex'),'events',coalesce((
      select jsonb_agg(jsonb_build_object('provider',e.provider,'code',e.code,'at',e.occurred_at)
        order by e.occurred_at,e.event_id)
      from billing.transmission_events e where e.entity_id=d.entity_id and e.document_id=d.id),'[]'::jsonb))
  from billing.documents d
    left join billing.dispatches t on t.entity_id=d.entity_id and t.document_id=d.id
    left join billing.sandbox_attempts a on a.entity_id=d.entity_id and a.document_id=d.id
    left join billing.sandbox_links l on l.entity_id=d.entity_id and l.document_id=d.id
    left join billing.sandbox_syncs s on s.entity_id=d.entity_id and s.document_id=d.id
    left join lateral (
      select case when l.outcome='submitted' and s.complete
        then billing.sandbox_payment_review(d.entity_id,d.id) end as result
      offset 0
    ) review on true
  where d.entity_id=p_entity and d.id=p_document and d.status='issued'
$$;
commit;

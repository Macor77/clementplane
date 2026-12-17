-- Private fixture operator only. No external endpoint or credential.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

create table billing.sandbox_links (
  entity_id uuid not null, document_id uuid not null, company_id bigint not null,
  provider_document_id bigint not null check(provider_document_id between 1 and 9007199254740991),
  primary key(entity_id,document_id), unique(company_id,provider_document_id),
  foreign key(entity_id,document_id) references billing.sandbox_attempts(entity_id,document_id),
  foreign key(entity_id,company_id) references billing.sandbox_companies(entity_id,company_id)
);
alter table billing.sandbox_links enable row level security;
revoke all on billing.sandbox_links from public,anon,authenticated,service_role,billing_writer;
create trigger preserve_sandbox_link before update or delete on billing.sandbox_links
  for each row execute function billing.guard_history();

-- Only a comparison key is kept for explicit, supported incoming payments.
-- An absent key is a reason for review, never a full-amount receipt.
alter table billing.transmission_events add column payment_digest text
  check(payment_digest is null or (provider='superpdp-sandbox' and code='fr:212'
    and payment_digest ~ '^[0-9a-f]{64}$'));

-- A receipt and a fully read event history are separate facts. This temporary
-- operator state contains no credentials and is not an authoritative event.
create table billing.sandbox_syncs (
  entity_id uuid not null, document_id uuid not null, run_id uuid not null,
  more_expected boolean not null default false,
  checked_through bigint check(checked_through between 0 and 9007199254740991),
  complete boolean generated always as (checked_through is not null) stored,
  primary key(entity_id,document_id),
  foreign key(entity_id,document_id) references billing.sandbox_links(entity_id,document_id),
  check(not more_expected or checked_through is null)
);
alter table billing.sandbox_syncs enable row level security;
revoke all on billing.sandbox_syncs from public,anon,authenticated,service_role,billing_writer,billing_report_worker;

-- Bind a receipt to the reserved attempt and store a whole page or nothing.
-- The cursor comes from the immutable journal, including on a restart.
create function billing.save_sandbox_page(p_entity uuid,p_document uuid,p_page jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare
  company bigint := (p_page->>'companyId')::bigint;
  remote_id bigint := (p_page->>'providerDocumentId')::bigint;
  cursor_in bigint := (p_page->>'afterId')::bigint;
  item jsonb; last_seen bigint; saved bigint; incoming bigint; code_in text; stamp timestamptz;
  active_run uuid; finished boolean; payment_key text;
begin
  perform 1 from billing.sandbox_attempts
   where entity_id=p_entity and document_id=p_document and company_id=company
     and external_id=(p_page->>'externalId')::uuid for update;
  if not found then raise exception 'BILLING_SANDBOX_BINDING'; end if;
  select run_id,complete into active_run,finished from billing.sandbox_syncs
    where entity_id=p_entity and document_id=p_document;
  if active_run is distinct from (p_page->>'runId')::uuid or finished
     or (active_run is not null and jsonb_typeof(p_page->'hasMore') is distinct from 'boolean')
  then raise exception 'BILLING_SANDBOX_STALE_SYNC'; end if;
  if cursor_in is null or cursor_in<0 or jsonb_typeof(p_page->'events') is distinct from 'array'
     or jsonb_array_length(p_page->'events') not between 1 and 100 then
    raise exception 'BILLING_SANDBOX_PAGE';
  end if;
  insert into billing.sandbox_links values(p_entity,p_document,company,remote_id) on conflict do nothing;
  if not exists (select from billing.sandbox_links where entity_id=p_entity and document_id=p_document
      and company_id=company and provider_document_id=remote_id) then
    raise exception 'BILLING_SANDBOX_DOCUMENT';
  end if;
  select coalesce(max(event_id::bigint),0) into saved from billing.transmission_events
    where entity_id=p_entity and document_id=p_document and provider='superpdp-sandbox';
  if cursor_in>saved then raise exception 'BILLING_SANDBOX_CURSOR'; end if;
  last_seen:=cursor_in;
  for item in select value from jsonb_array_elements(p_page->'events') loop
    incoming:=(item->>'providerEventId')::bigint;
    code_in:=item->>'code';
    payment_key:=item->>'paymentDigest';
    stamp:=(item->>'occurredAt')::timestamptz;
    if incoming is null or incoming<=last_seen or incoming>9007199254740991
       or nullif(btrim(code_in),'') is null or code_in ~ '[[:cntrl:]]'
       or (payment_key is not null and (code_in<>'fr:212' or jsonb_typeof(item->'paymentDigest')<>'string'
           or payment_key !~ '^[0-9a-f]{64}$'))
       or stamp is null or not isfinite(stamp) or item->>'occurredAt' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
    then raise exception 'BILLING_SANDBOX_EVENT'; end if;
    if cursor_in<saved then
      if not exists(select from billing.transmission_events where entity_id=p_entity and document_id=p_document
        and provider='superpdp-sandbox' and event_id=incoming::text and code=code_in and occurred_at=stamp
        and payment_digest is not distinct from payment_key)
      then raise exception 'BILLING_SANDBOX_REPLAY'; end if;
    else
      insert into billing.transmission_events values
        (p_entity,p_document,'superpdp-sandbox',incoming::text,code_in,stamp,payment_key);
    end if;
    last_seen:=incoming;
  end loop;
  if active_run is not null and cursor_in=saved then
    update billing.sandbox_syncs set more_expected=(p_page->>'hasMore')::boolean
      where entity_id=p_entity and document_id=p_document and run_id=active_run;
  end if;
  return greatest(saved,last_seen);
end $$;
revoke all on function billing.save_sandbox_page(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role,billing_writer;
commit;

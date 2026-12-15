-- Only for the disposable billing database. No cron, credential or external call.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

create role billing_report_worker nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema billing to billing_report_worker;

create table billing.report_jobs (
  entity_id uuid not null references billing.entities(id),
  report_day date not null check (isfinite(report_day)),
  revision bigint not null default 1 check (revision>0),
  status text not null default 'pending' check(status in ('pending','prepared','review','retry')),
  lease uuid,
  available_at timestamptz not null default clock_timestamp(),
  failures int not null default 0 check(failures>=0),
  primary key (entity_id,report_day)
);
create index report_due on billing.report_jobs(entity_id,available_at,report_day)
  where status in ('pending','retry');
create table billing.report_drafts (
  entity_id uuid not null, report_day date not null, revision bigint not null,
  prepared_at timestamptz not null default clock_timestamp(),
  draft jsonb not null check (jsonb_typeof(draft)='object' and draft ?& array['date','ready','review']
    and draft->>'date'=to_char(report_day,'YYYY-MM-DD') and jsonb_typeof(draft->'ready')='boolean'),
  primary key(entity_id,report_day,revision),
  foreign key(entity_id,report_day) references billing.report_jobs(entity_id,report_day)
);
create trigger preserve_report before update or delete on billing.report_drafts
  for each row execute function billing.guard_history();
alter table billing.report_jobs enable row level security;
alter table billing.report_drafts enable row level security;
revoke all on billing.report_jobs,billing.report_drafts from public,anon,authenticated,service_role,billing_writer;
create policy report_status_read on billing.report_jobs for select to authenticated
  using (billing.permitted(entity_id,false));
grant select(entity_id,report_day,revision,status) on billing.report_jobs to authenticated;
create view billing_api.reporting_status with (security_invoker=true) as
  select entity_id,report_day,revision,status from billing.report_jobs;
revoke all on billing_api.reporting_status from public,anon,authenticated,service_role;
grant select on billing_api.reporting_status to authenticated;

-- Every source change invalidates the old lease in the very same transaction.
create function billing.invalidate_report_day() returns trigger
language plpgsql security definer set search_path='' as $$
declare affected date;
begin
  if tg_table_name='documents' then
    affected:=(new.snapshot->>'issued_on')::date;
  elsif new.kind='payment' then
    affected:=(new.data->>'date')::date;
  else
    select (a.data->>'date')::date into strict affected from billing.actions a
      where a.entity_id=new.entity_id and a.document_id=new.document_id and a.kind='payment'
      and a.id=(new.data->>'payment_id')::uuid;
  end if;
  insert into billing.report_jobs as j(entity_id,report_day) values(new.entity_id,affected)
    on conflict(entity_id,report_day) do update set revision=j.revision+1,
      lease=null,available_at=clock_timestamp(),status='pending',failures=0;
  return null;
end $$;
revoke all on function billing.invalidate_report_day() from public,anon,authenticated,service_role,billing_writer;
create trigger report_issued after insert or update of status on billing.documents
  for each row when (new.status='issued') execute function billing.invalidate_report_day();
create trigger report_receipt after insert on billing.actions
  for each row when (new.kind in ('payment','reverse')) execute function billing.invalidate_report_day();

-- Existing days, including reversed receipts, start at their first server revision.
insert into billing.report_jobs(entity_id,report_day)
select entity_id,(snapshot->>'issued_on')::date from billing.documents where status='issued'
union select entity_id,(data->>'date')::date from billing.actions where kind='payment';

-- The worker can reserve one day, never read tables or retrieve customer contact details.
create function billing.reserve_report(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job billing.report_jobs%rowtype; items jsonb;
begin
  select * into job from billing.report_jobs where entity_id=p_entity
    and status in ('pending','retry') and available_at<=clock_timestamp()
    order by available_at,report_day limit 1 for update skip locked;
  if not found then return null; end if;
  update billing.report_jobs set lease=gen_random_uuid(),available_at=clock_timestamp()+interval '2 minutes'
    where entity_id=job.entity_id and report_day=job.report_day returning * into job;
  select coalesce(jsonb_agg(
    (to_jsonb(c)-'lines') || jsonb_build_object(
      'reversal_of',a.data->>'payment_id',
      'lines',case when c.category='mixed' and c.kind='transaction' then
        (select jsonb_agg(jsonb_build_object('nature',l->>'nature','vat_rate',l->>'vat_rate',
          'net',l->>'net','tax',l->>'tax')) from jsonb_array_elements(c.lines) l) end
    ) order by c.kind,c.source_id),'[]'::jsonb)
    into items from billing_api.report_contributions c
    left join billing.actions a on c.kind='payment' and a.entity_id=c.entity_id and a.id=c.source_id
      and a.document_id=c.document_id and a.kind='reverse'
    where c.entity_id=job.entity_id and c.actual_date=to_char(job.report_day,'YYYY-MM-DD');
  return jsonb_build_object('entity',job.entity_id,'day',to_char(job.report_day,'YYYY-MM-DD'),
    'revision',job.revision,'lease',job.lease,'rows',items);
end $$;

-- Losing a lease, a concurrent correction or a repeated acknowledgement is a no-op.
create function billing.finish_report(p_entity uuid,p_day date,p_revision bigint,p_lease uuid,p_draft jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update billing.report_jobs set lease=null,
    failures=case when p_draft is null then failures+1 else 0 end,
    available_at=clock_timestamp()+make_interval(secs=>least(3600,30*(1<<least(7,failures)))),
    status=case when p_draft is null then 'retry' when p_draft->'ready'='true' then 'prepared' else 'review' end
    where entity_id=p_entity and report_day=p_day and revision=p_revision and lease=p_lease
      and available_at>clock_timestamp();
  if not found then return false; end if;
  if p_draft is not null then
    insert into billing.report_drafts(entity_id,report_day,revision,draft)
      values(p_entity,p_day,p_revision,p_draft);
  end if;
  return true;
end $$;
revoke all on function billing.reserve_report(uuid),billing.finish_report(uuid,date,bigint,uuid,jsonb)
  from public,anon,authenticated,service_role,billing_writer;
grant execute on function billing.reserve_report(uuid),billing.finish_report(uuid,date,bigint,uuid,jsonb)
  to billing_report_worker;
commit;

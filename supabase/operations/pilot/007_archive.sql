-- Private persistence boundary for a future trusted finalizer. No issuance
-- endpoint or client grants. The renderer must bind and validate the PDF
-- and UBL before this step. Preserve the three originals byte for byte.
create table trainer_billing.issued_records (
  entity_id uuid not null references trainer_billing.series_plans(entity_id),
  document_id uuid not null,
  revision integer not null,
  sequence_value bigint not null check(sequence_value between 1 and 999999999999999),
  number text not null,
  issued_on date not null,
  snapshot bytea not null,
  pdf bytea not null,
  ubl bytea not null,
  snapshot_sha256 bytea generated always as (sha256(snapshot)) stored,
  pdf_sha256 bytea generated always as (sha256(pdf)) stored,
  ubl_sha256 bytea generated always as (sha256(ubl)) stored,
  primary key(entity_id,document_id),
  unique(entity_id,sequence_value),
  unique(entity_id,number),
  foreign key(entity_id,document_id) references trainer_billing.documents(entity_id,id)
);
alter table trainer_billing.issued_records enable row level security;
revoke all on trainer_billing.issued_records from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.validate_archive() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  trainer uuid;
  actor uuid;
  opening trainer_billing.series_plans%rowtype;
  draft trainer_billing.documents%rowtype;
  previous_value bigint;
  previous_date date;
  totals jsonb;
  wire text;
  bill jsonb;
begin
  -- Same ordering as dispatch, including cross-company mission reservations.
  perform pg_advisory_xact_lock_shared(1946517362,1);
  select d.created_by,s.trainer_id into actor,trainer from trainer_billing.documents d
    join trainer_billing.pilot_seats s on s.user_id=d.created_by
    where d.entity_id=new.entity_id and d.id=new.document_id;
  if trainer is not null then
    perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||trainer::text,0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||new.entity_id::text,0));
  if exists(select from trainer_billing.issued_records
            where entity_id=new.entity_id and document_id=new.document_id)
    then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;

  -- No independent mutable counter. A rejected or rolled-back insert never
  -- consumes a number. The opening remains frozen after the first insert.
  select * into opening from trainer_billing.series_plans
    where entity_id=new.entity_id and approved_at is not null;
  if not found or not trainer_billing.series_owner(new.entity_id,opening.submitted_by)
    then raise exception 'BILLING_ARCHIVE_SERIES'; end if;
  select sequence_value,issued_on into previous_value,previous_date from trainer_billing.issued_records
    where entity_id=new.entity_id order by sequence_value desc limit 1;
  if not found then
    previous_value:=opening.last_value;
    previous_date:=(opening.plan->>'last_issue_date')::date;
  end if;
  if new.sequence_value is distinct from previous_value+1 or new.sequence_value>999999999999999
     or new.number is distinct from trainer_billing.series_number(
       opening.plan->>'prefix',new.sequence_value,(opening.plan->>'min_digits')::integer)
     or new.issued_on is null or new.issued_on<coalesce(previous_date,date '0001-01-01')
     or new.issued_on>(statement_timestamp() at time zone 'Europe/Paris')::date
    then raise exception 'BILLING_ARCHIVE_SERIES'; end if;

  select * into draft from trainer_billing.documents where entity_id=new.entity_id and id=new.document_id
    and created_by=actor and revision=new.revision and discarded_at is null for update;
  if not found or draft.customer_id is null or draft.net is null or draft.gross is null then raise exception 'BILLING_ARCHIVE_DRAFT'; end if;
  begin
    totals:=trainer_billing.draft_totals(draft.content);
  exception when data_exception or raise_exception then
    raise exception 'BILLING_ARCHIVE_DRAFT';
  end;
  if totals->'net' is distinct from to_jsonb(draft.net) or totals->'gross' is distinct from to_jsonb(draft.gross)
    then raise exception 'BILLING_ARCHIVE_DRAFT'; end if;

  -- No partial allocation is finalizable here. Every persisted reservation
  -- must still match the original draft and have no partial sibling.
  if jsonb_array_length(coalesce(draft.content->'missions','[]'::jsonb))<>(
    select count(*) from trainer_billing.draft_sources
      where entity_id=new.entity_id and document_id=new.document_id
  ) or exists(
    select from trainer_billing.draft_sources r
    where r.entity_id=new.entity_id and r.document_id=new.document_id
      and (r.source_user<>actor or r.trainer_id<>trainer or r.allocation<>'final'
        or not exists(select from jsonb_array_elements(draft.content->'missions') j
          where j->>'origin'=r.origin and j->>'id'=r.mission_id::text and j->>'allocation'=r.allocation)
        or exists(select from trainer_billing.draft_sources other
          where other.trainer_id=r.trainer_id and other.origin=r.origin
            and other.mission_id=r.mission_id and other.allocation='partial'))
  ) then raise exception 'BILLING_ARCHIVE_DRAFT'; end if;

  if coalesce(octet_length(new.snapshot),0)=0 or coalesce(octet_length(new.pdf),0)=0
     or coalesce(octet_length(new.ubl),0)=0 then raise exception 'BILLING_ARCHIVE_CONTENT'; end if;
  begin
    wire:=convert_from(new.snapshot,'UTF8');
    if not (wire is json object with unique keys) then raise exception 'BILLING_ARCHIVE_CONTENT'; end if;
    bill:=wire::jsonb;
  exception when data_exception then
    raise exception 'BILLING_ARCHIVE_CONTENT';
  end;
  if bill->'entity_id' is distinct from to_jsonb(new.entity_id)
     or bill->'document_id' is distinct from to_jsonb(new.document_id)
     or bill->'revision' is distinct from to_jsonb(new.revision)
     or bill->'number' is distinct from to_jsonb(new.number)
     or bill->'issued_on' is distinct from to_jsonb(new.issued_on)
     or bill->'customer_id' is distinct from to_jsonb(draft.customer_id)
     or bill->'content' is distinct from draft.content
     or jsonb_typeof(bill#>'{buyer,name}') is distinct from 'string'
     or btrim(bill#>>'{buyer,name}')=''
     or bill#>'{amounts,tax}' is distinct from totals->'tax'
     or bill#>'{amounts,net}' is distinct from to_jsonb(draft.net)
     or bill#>'{amounts,gross}' is distinct from to_jsonb(draft.gross)
    then raise exception 'BILLING_ARCHIVE_CONTENT'; end if;
  return new;
end $$;
create trigger require_archive before insert on trainer_billing.issued_records
  for each row execute function trainer_billing.validate_archive();

-- Run only the check as the installer. The application cannot read the
-- archive regardless of whether it is changing a draft or its reservations.
create function trainer_billing.protect_archive() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='issued_records' then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;
  if tg_op='TRUNCATE' then
    if exists(select from trainer_billing.issued_records) then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;
    return null;
  end if;
  if tg_table_name='documents' then
    perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||old.entity_id::text,0));
    if exists(select from trainer_billing.issued_records
              where entity_id=old.entity_id and document_id=old.id)
      then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;
  else
    if tg_op in ('UPDATE','DELETE') then
      perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||old.trainer_id::text,0));
      if exists(select from trainer_billing.issued_records
                where entity_id=old.entity_id and document_id=old.document_id)
        then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;
    end if;
    if tg_op in ('INSERT','UPDATE') then
      perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||new.trainer_id::text,0));
      if exists(select from trainer_billing.issued_records
                where entity_id=new.entity_id and document_id=new.document_id)
         or exists(select from trainer_billing.draft_sources r join trainer_billing.issued_records a
              on a.entity_id=r.entity_id and a.document_id=r.document_id
              where r.trainer_id=new.trainer_id and r.origin=new.origin and r.mission_id=new.mission_id)
        then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger archive_immutable before update or delete on trainer_billing.issued_records
  for each row execute function trainer_billing.protect_archive();
create trigger archive_documents before update or delete on trainer_billing.documents
  for each row execute function trainer_billing.protect_archive();
create trigger archive_sources before insert or update or delete on trainer_billing.draft_sources
  for each row execute function trainer_billing.protect_archive();
create trigger archive_no_truncate before truncate on trainer_billing.issued_records
  for each statement execute function trainer_billing.protect_archive();
create trigger documents_no_truncate before truncate on trainer_billing.documents
  for each statement execute function trainer_billing.protect_archive();
create trigger sources_no_truncate before truncate on trainer_billing.draft_sources
  for each statement execute function trainer_billing.protect_archive();
revoke all on function trainer_billing.validate_archive(),trainer_billing.protect_archive()
  from public,anon,authenticated,service_role,trainer_billing_writer;

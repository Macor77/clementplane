-- Disposable fixture only. The operator opts an issuer in before issuance.
-- The PDF is rendered from the existing JSON archive by an isolated process.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;
create role billing_pdf_worker nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema billing to billing_pdf_worker;
create table billing.pdf_issuers (
  entity_id uuid primary key references billing.entities(id)
);
create table billing.pdf_jobs (
  entity_id uuid not null, document_id uuid not null,
  source_sha256 bytea not null check(octet_length(source_sha256)=32),
  lease uuid, available_at timestamptz not null default clock_timestamp(), failures int not null default 0,
  primary key(entity_id,document_id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id)
);
create index pdf_due on billing.pdf_jobs(entity_id,available_at,document_id);
create table billing.pdf_copies (
  entity_id uuid not null, document_id uuid not null,
  source_sha256 bytea not null check(octet_length(source_sha256)=32),
  content bytea not null check(octet_length(content) between 10 and 8388608),
  sha256 bytea generated always as (pg_catalog.sha256(content)) stored,
  created_at timestamptz not null default clock_timestamp(),
  primary key(entity_id,document_id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id)
);
alter table billing.pdf_issuers enable row level security;
alter table billing.pdf_jobs enable row level security;
alter table billing.pdf_copies enable row level security;
revoke all on billing.pdf_issuers,billing.pdf_jobs,billing.pdf_copies
  from public,anon,authenticated,service_role,billing_writer,billing_pdf_worker;
create policy read_pdf_flag on billing.pdf_issuers for select to billing_writer using(billing.permitted(entity_id,true));
create policy read_pdf on billing.pdf_copies for select to billing_writer using(billing.permitted(entity_id,false));
grant select on billing.pdf_copies,billing.pdf_issuers to billing_writer;
create trigger preserve_pdf before update or delete on billing.pdf_copies
  for each row execute function billing.guard_history();

-- Keep the printed text representable with the fixture's Helvetica / WinAnsi.
-- As in invoice-layout.mjs, accept normalized accents and whitespace. Do not
-- transcribe, replace or discard characters in a legal name on the user's behalf.
create function billing.pdf_text_supported(p_text text) returns boolean
language sql immutable security invoker set search_path='' as $$
  select pg_catalog.normalize(coalesce(p_text,''),'NFC') collate "C"
    !~ U&'[^\0009-\000D\0020-\007E\00A0-\00FFŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
$$;
create function billing.check_pdf_print(s jsonb) returns void
language plpgsql immutable security invoker set search_path='' as $$
begin
  if not billing.pdf_text_supported(concat_ws(' ',s#>>'{seller,name}',s#>>'{seller,address}',
      s#>>'{seller,vat_number}',((s#>'{seller,print_identity}')-'logo')::text,
      s#>>'{buyer,name}',s#>>'{buyer,address}',s#>>'{buyer,office}',s#>>'{buyer,vat_number}',
      s#>>'{buyer,country}',s->>'ship_to')) then
    raise exception 'BILLING_PDF_PARTY_TEXT';
  end if;
  if exists(select from jsonb_array_elements(s#>'{amounts,lines}') l
      where not billing.pdf_text_supported(concat_ws(' ',l->>'label',l->>'unit',l->>'final_client',l->>'city'))) then
    raise exception 'BILLING_PDF_LINE_TEXT';
  end if;
  if not billing.pdf_text_supported(concat_ws(' ',s->>'reference',s->>'terms',s->>'discount_notice',
      s->>'penalty_notice',s->>'recovery_notice',s->>'notices',s->>'notes',
      case when s->>'service_framework'='other' then s->>'framework_label' end)) then
    raise exception 'BILLING_PDF_NOTE_TEXT';
  end if;
end $$;
revoke all on function billing.pdf_text_supported(text),billing.check_pdf_print(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function billing.pdf_text_supported(text),billing.check_pdf_print(jsonb) to billing_writer;

-- A missing renderer never makes a marked document silently become a legacy one.
create function billing.queue_pdf() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from billing.documents d where d.entity_id=new.entity_id and d.id=new.document_id
      and d.status='issued' and d.snapshot->'pdf_archive'='1'::jsonb) then
    insert into billing.pdf_jobs(entity_id,document_id,source_sha256)
      values(new.entity_id,new.document_id,new.sha256);
  end if;
  return null;
end $$;
revoke all on function billing.queue_pdf() from public,anon,authenticated,billing_writer,service_role;
create trigger queue_issued_pdf after insert on billing.archives
  for each row when (new.format='snapshot-json-v1') execute function billing.queue_pdf();

create function billing.reserve_pdf(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job billing.pdf_jobs%rowtype; source bytea;
begin
  select * into job from billing.pdf_jobs where entity_id=p_entity and available_at<=clock_timestamp()
    order by available_at,document_id limit 1 for update skip locked;
  if not found then return null; end if;
  select a.content into strict source from billing.archives a where a.entity_id=job.entity_id
    and a.document_id=job.document_id and a.format='snapshot-json-v1' and a.sha256=job.source_sha256;
  update billing.pdf_jobs set lease=gen_random_uuid(),available_at=clock_timestamp()+interval '2 minutes'
    where entity_id=job.entity_id and document_id=job.document_id returning * into job;
  return jsonb_build_object('entity',job.entity_id,'document',job.document_id,'lease',job.lease,
    'sha256',encode(job.source_sha256,'hex'),'source',convert_from(source,'UTF8'));
end $$;

create function billing.finish_pdf(p_entity uuid,p_document uuid,p_lease uuid,p_source text,p_bytes bytea)
returns boolean language plpgsql security definer set search_path='' as $$
declare job billing.pdf_jobs%rowtype;
begin
  select * into job from billing.pdf_jobs where entity_id=p_entity and document_id=p_document
    and lease=p_lease and encode(source_sha256,'hex')=p_source for update;
  if not found or job.available_at<=clock_timestamp() then return false; end if;
  if p_bytes is null then
    update billing.pdf_jobs set lease=null,failures=failures+1,
      available_at=clock_timestamp()+make_interval(secs=>least(3600,15*power(2,least(failures,8)))::int)
      where entity_id=p_entity and document_id=p_document;
    return true;
  end if;
  if octet_length(p_bytes) not between 10 and 8388608 or substring(p_bytes from 1 for 5)<>convert_to('%PDF-','UTF8')
     or substring(p_bytes from octet_length(p_bytes)-4)<>convert_to('%%EOF','UTF8') then
    raise exception 'BILLING_PDF_INVALID';
  end if;
  insert into billing.pdf_copies(entity_id,document_id,source_sha256,content)
    values(p_entity,p_document,job.source_sha256,p_bytes);
  delete from billing.pdf_jobs where entity_id=p_entity and document_id=p_document;
  return true;
end $$;
revoke all on function billing.reserve_pdf(uuid),billing.finish_pdf(uuid,uuid,uuid,text,bytea)
  from public,anon,authenticated,service_role,billing_writer;
grant execute on function billing.reserve_pdf(uuid),billing.finish_pdf(uuid,uuid,uuid,text,bytea) to billing_pdf_worker;

-- The caller can only retrieve a copy issued within its current scope.
create function billing.document_pdf(p_entity uuid,p_document uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare reply jsonb;
begin
  if not billing.permitted(p_entity,false) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  select jsonb_build_object('entity_id',d.entity_id,'document_id',d.id,'number',d.number,
    'state',case when p.document_id is null then 'pending' else 'ready' end,
    'sha256',encode(p.sha256,'hex'),'base64',encode(p.content,'base64'))
    into reply from billing.documents d
    join billing.archives a on a.entity_id=d.entity_id and a.document_id=d.id and a.format='snapshot-json-v1'
    left join billing.pdf_copies p on p.entity_id=d.entity_id and p.document_id=d.id and p.source_sha256=a.sha256
    where d.entity_id=p_entity and d.id=p_document and d.status='issued' and d.snapshot->'pdf_archive'='1'::jsonb;
  if not found then raise exception 'BILLING_PDF_UNAVAILABLE'; end if;
  return reply;
end $$;
grant create on schema billing to billing_writer;
alter function billing.document_pdf(uuid,uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
create function billing_api.document_pdf(p_entity uuid,p_document uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select billing.document_pdf(p_entity,p_document)
$$;
revoke all on function billing.document_pdf(uuid,uuid),billing_api.document_pdf(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function billing.document_pdf(uuid,uuid),billing_api.document_pdf(uuid,uuid) to authenticated;

-- An email simulation cannot claim a prepared attachment before the worker succeeds.
create function billing.require_pdf_copy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from billing.documents d where d.entity_id=new.entity_id and d.id=new.document_id
            and d.snapshot->'pdf_archive'='1'::jsonb)
     and not exists(select from billing.pdf_copies p where p.entity_id=new.entity_id and p.document_id=new.document_id)
     then raise exception 'BILLING_PDF_PENDING'; end if;
  return new;
end $$;
revoke all on function billing.require_pdf_copy() from public,anon,authenticated,billing_writer,service_role;
create trigger require_mail_pdf before insert on billing.dispatches
  for each row when (new.plan->>'channel'='email') execute function billing.require_pdf_copy();
commit;

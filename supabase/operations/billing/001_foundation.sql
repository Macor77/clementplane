-- Candidate for isolated acceptance only. Intentionally outside automatic migrations.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture', true) is distinct from 'on' then
    raise exception 'Installation réservée à la base de recette facturation';
  end if;
end $$;

create role billing_writer nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
create schema billing;
revoke all on schema billing from public, anon, authenticated, service_role;
grant usage on schema billing to authenticated, billing_writer;
grant usage on schema auth, public to billing_writer;
grant execute on function auth.uid(), public.current_trainer_profile_id() to billing_writer;

-- Provisioning and sequence cutover are operator-only. A user cannot claim a SIREN.
create table billing.entities (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('trainer','organization')),
  siren text not null unique check (siren ~ '^[0-9]{9}$'),
  legal_name text not null check (btrim(legal_name) <> ''),
  address text not null check (btrim(address) <> ''),
  default_terms text not null check (btrim(default_terms) <> ''),
  unique (id,kind)
);
create table billing.memberships (
  entity_id uuid not null,
  entity_kind text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in ('owner','editor','reader')),
  primary key (entity_id,user_id),
  foreign key (entity_id,entity_kind) references billing.entities(id,kind)
);
create index billing_memberships_user on billing.memberships(user_id,entity_id);
create table billing.customers (
  entity_id uuid not null references billing.entities(id),
  id uuid not null default gen_random_uuid(),
  legal_name text not null check (btrim(legal_name) <> ''),
  address text not null check (btrim(address) <> ''),
  billing_email text,
  payment_terms text check (btrim(payment_terms) <> ''),
  primary key (entity_id,id)
);
-- One ongoing series per legal entity in this candidate, including credit notes.
create table billing.series (
  entity_id uuid primary key references billing.entities(id),
  prefix text not null check (prefix ~ '^[A-Za-z0-9/-]{1,24}$'),
  -- Keep the fixture counter exact in the numeric JSON export, even in JS.
  last_value bigint not null check (last_value between 0 and 999999999999999),
  last_issue_date date,
  min_digits smallint not null default 1 check (min_digits between 1 and 15),
  check (last_value = 0 or last_issue_date is not null)
);
-- The width is a minimum. A fixed-length lpad alone truncates 10000 to 1000.
create function billing.series_number(prefix text,n bigint,width integer) returns text
language sql immutable strict security invoker set search_path='' as $$
  select prefix || lpad(n::text,greatest(width,length(n::text)),'0')
$$;
create table billing.documents (
  entity_id uuid not null references billing.entities(id),
  id uuid not null,
  customer_id uuid not null,
  kind text not null check (kind in ('invoice','deposit','credit','correction')),
  original_id uuid,
  revision integer not null check (revision > 0),
  status text not null default 'draft' check (status in ('draft','issued')),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  issued_at timestamptz,
  number text,
  snapshot jsonb,
  primary key (entity_id,id),
  unique (entity_id,number),
  foreign key (entity_id,customer_id) references billing.customers(entity_id,id),
  foreign key (entity_id,original_id) references billing.documents(entity_id,id),
  check (original_id is distinct from id),
  check ((kind in ('credit','correction')) = (original_id is not null)),
  check ((status='issued' and num_nonnulls(issued_at,number,snapshot)=3)
      or (status='draft' and num_nonnulls(issued_at,number,snapshot)=0))
);
create table billing.events (
  entity_id uuid not null,
  command_id uuid not null,
  document_id uuid not null,
  action text not null,
  actor_id uuid not null, -- pseudonymous audit reference survives Auth deletion
  at timestamptz not null default clock_timestamp(),
  input_digest bytea not null check (octet_length(input_digest)=32),
  result jsonb not null,
  primary key (entity_id,command_id),
  foreign key (entity_id,document_id) references billing.documents(entity_id,id)
);
create index billing_events_document on billing.events(entity_id,document_id,at);
create table billing.archives (
  entity_id uuid not null,
  document_id uuid not null,
  format text not null check (format='snapshot-json-v1'),
  content bytea not null,
  sha256 bytea generated always as (pg_catalog.sha256(content)) stored,
  primary key (entity_id,document_id,format),
  foreign key (entity_id,document_id) references billing.documents(entity_id,id)
);

alter table billing.memberships enable row level security;
create policy own_membership on billing.memberships for select to authenticated,billing_writer
  using (user_id=(select auth.uid()) and entity_kind='trainer'
    and (select public.current_trainer_profile_id()) is not null);

create function billing.permitted(p_entity uuid, p_write boolean) returns boolean
language sql stable security invoker set search_path='' as $$
  select exists (select from billing.memberships m
    where m.entity_id=p_entity and m.user_id=auth.uid() and m.entity_kind='trainer'
      and public.current_trainer_profile_id() is not null
      and (not p_write or m.permission in ('owner','editor')));
$$;

do $$
declare t text; k text;
begin
  foreach t in array array['entities','customers','series','documents','events','archives'] loop
    k := case when t='entities' then 'id' else 'entity_id' end;
    execute format('alter table billing.%I enable row level security',t);
    execute format('create policy entity_read on billing.%I for select to authenticated,billing_writer using (billing.permitted(%I,false))',t,k);
  end loop;
  foreach t in array array['documents','events','archives'] loop
    execute format('create policy entity_insert on billing.%I for insert to billing_writer with check (billing.permitted(entity_id,true))',t);
  end loop;
  foreach t in array array['series','documents'] loop
    execute format('create policy entity_update on billing.%I for update to billing_writer using (billing.permitted(entity_id,true)) with check (billing.permitted(entity_id,true))',t);
  end loop;
end $$;

create function billing.guard_history() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_table_name='documents' then
    if old.status='draft' then
      if tg_op='DELETE' then return old; end if;
      return new;
    end if;
  end if;
  raise exception 'BILLING_IMMUTABLE' using errcode='55000';
end $$;
create trigger preserve_issued before update or delete on billing.documents
for each row execute function billing.guard_history();
create trigger preserve_event before update or delete on billing.events
for each row execute function billing.guard_history();
create trigger preserve_archive before update or delete on billing.archives
for each row execute function billing.guard_history();

-- Explicit permissions also work on projects with legacy Supabase default grants.
revoke all on all tables in schema billing from public,anon,authenticated,service_role;
revoke all on all functions in schema billing from public,anon,authenticated,service_role;
grant select on billing.memberships,billing.entities,billing.customers,billing.documents to authenticated;
grant select on all tables in schema billing to billing_writer;
grant insert on billing.documents,billing.events,billing.archives to billing_writer;
grant update (customer_id,kind,original_id,revision,content,status,issued_at,number,snapshot)
  on billing.documents to billing_writer;
grant update (last_value,last_issue_date) on billing.series to billing_writer;
grant execute on function billing.permitted(uuid,boolean) to authenticated,billing_writer;
grant execute on function billing.series_number(text,bigint,integer) to billing_writer;
commit;

begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
-- A disposable Supabase-style database may already have pgcrypto. Never
-- relocate it or change the shared schema's existing permissions.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
do $$ begin
  if not exists (select from pg_catalog.pg_extension
                 where extname='pgcrypto' and extnamespace='extensions'::regnamespace)
     or exists (select from (values ('anon'),('authenticated'),('service_role'),('billing_writer')) as r(name)
                where has_schema_privilege(r.name, 'extensions', 'CREATE')) then
    raise exception 'Expected a controlled extensions schema with pgcrypto';
  end if;
end $$;
grant usage on schema extensions to billing_writer;

create table billing.bank_accounts(
 entity_id uuid primary key references billing.entities(id), revision integer not null check(revision>0),suffix text not null,
 key_version integer not null check(key_version>0),ciphertext bytea not null
);
create table billing.bank_audit(
 entity_id uuid not null references billing.entities(id),id uuid not null,actor uuid not null,at timestamptz not null default clock_timestamp(),
 revision integer not null, key_version integer not null,digest bytea not null,primary key(entity_id,id)
);
alter table billing.bank_accounts enable row level security;
alter table billing.bank_audit enable row level security;
create policy read_bank on billing.bank_accounts for select to billing_writer,authenticated using(billing.permitted(entity_id,false));
-- A write policy for ALL would also participate in each SELECT.
create policy insert_bank on billing.bank_accounts for insert to billing_writer with check(billing.permitted(entity_id,true));
create policy update_bank on billing.bank_accounts for update to billing_writer using(billing.permitted(entity_id,true)) with check(billing.permitted(entity_id,true));
create policy bank_audit_read on billing.bank_audit for select to billing_writer using(billing.permitted(entity_id,false));
create policy bank_audit_write on billing.bank_audit for insert to billing_writer with check(billing.permitted(entity_id,true) and actor=auth.uid());
create trigger preserve_bank_audit before update or delete on billing.bank_audit for each row execute function billing.guard_history();
revoke all on billing.bank_accounts,billing.bank_audit from public,anon,authenticated,service_role;
grant select,insert,update on billing.bank_accounts to billing_writer;
grant select,insert on billing.bank_audit to billing_writer;
grant select(entity_id,revision,suffix) on billing.bank_accounts to authenticated;

create function billing.bank_key(v integer) returns text language plpgsql stable security invoker set search_path='' as $$
declare k text:=current_setting('app.settings.billing_bank_v'||v::text,true);
begin
 if v is null or coalesce(k,'') !~ '^[a-f0-9]{64}$' then raise exception 'BILLING_BANK_KEY_UNAVAILABLE'; end if;
 return k;
end $$;
create function billing.bank_plain(p_entity uuid) returns text language plpgsql stable security invoker set search_path='' as $$
declare a billing.bank_accounts%rowtype; envelope jsonb;
begin
 select * into a from billing.bank_accounts where entity_id=p_entity;
 if not found then return null; end if;
 envelope:=extensions.pgp_sym_decrypt(a.ciphertext,billing.bank_key(a.key_version))::jsonb;
 if envelope->>'entity' is distinct from p_entity::text or envelope->>'revision' is distinct from a.revision::text
   then raise exception 'BILLING_BANK_INTEGRITY'; end if;
 return envelope->>'iban';
end $$;

create function billing.set_fixture_bank(p_entity uuid,p_command uuid,p_revision integer,p_iban text) returns integer
language plpgsql security definer set search_path='' as $$
declare
 iban text:=upper(replace(p_iban,' ','')); v integer:=nullif(current_setting('app.settings.billing_bank_active',true),'')::integer;
 current_revision integer; cmd billing.bank_audit%rowtype; k text; fingerprint bytea; boxed bytea;
begin
 if coalesce(auth.jwt()->>'aal','')<>'aal2' or not billing.permitted(p_entity,true)
   or not exists(select from billing.memberships where entity_id=p_entity and user_id=auth.uid() and permission='owner')
   then raise insufficient_privilege using message='BILLING_OWNER_MFA_REQUIRED'; end if;
 -- The zero bank code is reserved by this isolated application to reject actual bank details.
 if p_command is null or p_revision is null or p_revision<0 or coalesce(iban,'') !~ '^FR[0-9]{2}00000[0-9]{18}$' then raise exception 'BILLING_TEST_IBAN_REQUIRED'; end if;
 if mod((substr(iban,5)||'1527'||substr(iban,3,2))::numeric,97)<>1 then raise exception 'BILLING_TEST_IBAN_REQUIRED'; end if;
 perform pg_advisory_xact_lock(hashtextextended('bank'||p_entity::text,0));
 select * into cmd from billing.bank_audit where entity_id=p_entity and id=p_command;
 if found then
   if cmd.actor<>auth.uid() or cmd.revision<>p_revision+1 or cmd.digest<>
     extensions.hmac(p_command::text||iban,billing.bank_key(cmd.key_version),'sha256') then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
   return cmd.revision;
 end if;
 select revision into current_revision from billing.bank_accounts where entity_id=p_entity;
 if coalesce(current_revision,0)<>p_revision then raise exception 'BILLING_REVISION_CONFLICT'; end if;
 k:=billing.bank_key(v);
 boxed:=extensions.pgp_sym_encrypt(jsonb_build_object('entity',p_entity,'revision',p_revision+1,'iban',iban)::text,k,'cipher-algo=aes256');
 fingerprint:=extensions.hmac(p_command::text||iban,k,'sha256');
 insert into billing.bank_accounts values(p_entity,p_revision+1,right(iban,4),v,boxed)
 on conflict(entity_id) do update set revision=excluded.revision,suffix=excluded.suffix,key_version=excluded.key_version,ciphertext=excluded.ciphertext;
 insert into billing.bank_audit(entity_id,id,actor,revision,key_version,digest) values(p_entity,p_command,auth.uid(),p_revision+1,v,fingerprint);
 return p_revision+1;
end $$;
grant create on schema billing to billing_writer;
alter function billing.set_fixture_bank(uuid,uuid,integer,text) owner to billing_writer;
revoke create on schema billing from billing_writer;
create view billing_api.bank_summary with(security_invoker=true) as select entity_id,revision,suffix from billing.bank_accounts;
create function billing_api.set_fixture_bank(p_entity uuid,p_command uuid,p_revision integer,p_iban text) returns integer
language sql security invoker set search_path='' as $$select billing.set_fixture_bank(p_entity,p_command,p_revision,p_iban)$$;
revoke all on billing_api.bank_summary from public,anon,authenticated,service_role;
grant select on billing_api.bank_summary to authenticated;
revoke all on function billing.bank_key(integer),billing.bank_plain(uuid),billing.set_fixture_bank(uuid,uuid,integer,text),
 billing_api.set_fixture_bank(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function billing.bank_key(integer),billing.bank_plain(uuid) to billing_writer;
grant execute on function billing.set_fixture_bank(uuid,uuid,integer,text),billing_api.set_fixture_bank(uuid,uuid,integer,text) to authenticated;
commit;

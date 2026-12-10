-- Private evidence files for the local fixture. No HTTP file URL or inline rendering.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
create table billing.evidence (
  entity_id uuid not null, document_id uuid not null,id uuid not null,actor uuid not null,
  at timestamptz not null default clock_timestamp(),name text not null,kind text not null,bytes bytea not null,
  digest bytea generated always as(sha256(bytes)) stored,primary key(entity_id,id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id),
  check(octet_length(bytes) between 1 and 1048576),check(length(name) between 1 and 160),
  check(kind in ('application/pdf','image/png','image/jpeg'))
);
alter table billing.evidence enable row level security;
create policy read_evidence on billing.evidence for select to authenticated,billing_writer using(billing.permitted(entity_id,false));
create policy append_evidence on billing.evidence for insert to billing_writer with check(billing.permitted(entity_id,true) and actor=auth.uid());
create trigger preserve_evidence before update or delete on billing.evidence for each row execute function billing.guard_history();
revoke all on billing.evidence from public,anon,authenticated,service_role;
grant select(entity_id,document_id,id,at,name,kind,digest) on billing.evidence to authenticated;
grant select,insert on billing.evidence to billing_writer;
create view billing_api.evidence_list with(security_invoker=true) as
select entity_id,document_id,id,at,name,kind,encode(digest,'hex') as sha256 from billing.evidence;
create function billing.store_evidence(p_entity uuid,p_document uuid,p_command uuid,p_name text,p_kind text,p_base64 text) returns uuid
language plpgsql security definer set search_path='' as $$
declare raw bytea; old billing.evidence%rowtype;
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_command is null or p_name is null or length(btrim(p_name)) not between 1 and 160 or p_name ~ '[[:cntrl:]/\\]'
    or p_base64 is null or length(p_base64)>1398104 then raise exception 'BILLING_INVALID_EVIDENCE'; end if;
  raw:=decode(p_base64,'base64');
  if p_kind is null or not (case p_kind when 'application/pdf' then substring(raw for 5)=convert_to('%PDF-','UTF8')
    when 'image/png' then substring(raw for 8)=decode('89504e470d0a1a0a','hex') when 'image/jpeg' then substring(raw for 3)=decode('ffd8ff','hex')
    else false end) then raise exception 'BILLING_INVALID_EVIDENCE'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_entity::text||p_command::text,0));
  select * into old from billing.evidence where entity_id=p_entity and id=p_command;
  if found then
    if (old.document_id,old.actor,old.name,old.kind,old.digest) is distinct from
      (p_document,auth.uid(),p_name,p_kind,sha256(raw)) then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
    return p_command;
  end if;
  perform 1 from billing.documents where entity_id=p_entity and id=p_document for update;
  if not exists(select from billing_api.balances where entity_id=p_entity and id=p_document and suspended) then raise exception 'BILLING_CASE_REQUIRED'; end if;
  insert into billing.evidence(entity_id,document_id,id,actor,name,kind,bytes) values(p_entity,p_document,p_command,auth.uid(),p_name,p_kind,raw);
  return p_command;
end $$;
create function billing.fetch_evidence(p_entity uuid,p_id uuid) returns text language sql stable security definer set search_path='' as $$
  select encode(bytes,'base64') from billing.evidence where entity_id=p_entity and id=p_id and billing.permitted(p_entity,false);
$$;
grant create on schema billing to billing_writer;
alter function billing.store_evidence(uuid,uuid,uuid,text,text,text) owner to billing_writer;
alter function billing.fetch_evidence(uuid,uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
create function billing_api.store_evidence(p_entity uuid,p_document uuid,p_command uuid,p_name text,p_kind text,p_base64 text)
returns uuid language sql security invoker set search_path='' as $$select billing.store_evidence(p_entity,p_document,p_command,p_name,p_kind,p_base64)$$;
create function billing_api.fetch_evidence(p_entity uuid,p_id uuid) returns text language sql stable security invoker set search_path='' as $$
select billing.fetch_evidence(p_entity,p_id)$$;
revoke all on function billing.store_evidence(uuid,uuid,uuid,text,text,text),billing.fetch_evidence(uuid,uuid),
  billing_api.store_evidence(uuid,uuid,uuid,text,text,text),billing_api.fetch_evidence(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing.store_evidence(uuid,uuid,uuid,text,text,text),billing.fetch_evidence(uuid,uuid),
  billing_api.store_evidence(uuid,uuid,uuid,text,text,text),billing_api.fetch_evidence(uuid,uuid) to authenticated;
revoke all on billing_api.evidence_list from public,anon,authenticated,service_role;
grant select on billing_api.evidence_list to authenticated;
commit;

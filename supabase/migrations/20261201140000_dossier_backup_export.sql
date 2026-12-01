begin;
-- Only the digest of a random export token is registered. An empty table disables the RPC.
create table dossier.backup_authorization (
    singleton boolean primary key default true check (singleton),
    fingerprint bytea not null check (octet_length(fingerprint) = 32)
);
alter table dossier.backup_authorization enable row level security;
revoke all on dossier.backup_authorization from public, anon, authenticated, service_role, dossier_runtime;

-- A private view spells out the archive contract. Transaction IDs detect edits during paging.
create view dossier.backup_inventory as
select d.owner_id as owner, d.id as document, d.current_version, d.created_at as document_created,
       v.id as version, v.created_at as version_created, v.retired_at, v.kind, v.title, v.note,
       v.issued, v.expiry_set_on, v.expiry, v.expiry_mode, v.mime, v.key_id,
       octet_length(v.bytes) as size,
       d.xmin::text || ':' || v.xmin::text as revision
from dossier.documents d join dossier.versions v on v.doc_id = d.id;
revoke all on dossier.backup_inventory from public, anon, authenticated, service_role, dossier_runtime;

create function public.clementplane_dossier_backup(
    operation text, as_of timestamptz default null, after_version uuid default null,
    wanted uuid default null, byte_offset integer default 0
) returns jsonb language plpgsql stable security definer
set search_path = '' set timezone = 'UTC' as $$
declare
    token text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-dossier-backup-token';
    stamp timestamptz := statement_timestamp();
    result jsonb;
begin
    if token is null or length(token) <> 64 or not exists (
        select from dossier.backup_authorization where fingerprint = sha256(convert_to(token, 'UTF8'))
    ) then
        raise insufficient_privilege using message = 'Backup credential required';
    end if;
    if operation = 'snapshot' then
        select jsonb_build_object('snapshot_utc', stamp, 'versions', count(*),
            'signature', encode(sha256(convert_to(coalesce(string_agg(
                i.version::text || ':' || i.revision || chr(10), '' order by i.version), ''), 'UTF8')), 'hex'))
        into result from dossier.backup_inventory i
        where i.version = i.current_version or i.retired_at > stamp - interval '30 days';
    elsif operation = 'page' and as_of between stamp - interval '2 hours' and stamp then
        select coalesce(jsonb_agg(to_jsonb(p) order by p.version), '[]'::jsonb) into result from (
            select i.* from dossier.backup_inventory i
            where (after_version is null or i.version > after_version)
              and (i.version = i.current_version or i.retired_at > as_of - interval '30 days')
            order by i.version limit 32
        ) p;
    elsif operation = 'bytes' and byte_offset between 0 and 5242907
            and as_of between stamp - interval '2 hours' and stamp then
        select jsonb_build_object('data', replace(encode(substring(v.bytes from byte_offset + 1 for 524288),
               'base64'), chr(10), ''), 'revision', d.xmin::text || ':' || v.xmin::text)
        into result from dossier.versions v join dossier.documents d on d.id = v.doc_id
        where v.id = wanted and (v.id = d.current_version or v.retired_at > as_of - interval '30 days');
    else
        raise invalid_parameter_value using message = 'Invalid export request';
    end if;
    return result;
end;
$$;
revoke all on function public.clementplane_dossier_backup(text,timestamptz,uuid,uuid,integer)
    from public, anon, authenticated, service_role;
grant execute on function public.clementplane_dossier_backup(text,timestamptz,uuid,uuid,integer) to anon;
notify pgrst, 'reload schema';
commit;

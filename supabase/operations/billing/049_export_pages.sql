-- Disposable fixture. No permanent export copy, file URL or external store.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

create function billing.export_begin(p_entity uuid) returns jsonb
language sql security definer set search_path='' as $$
  select billing.prepare_export(p_entity,true)
$$;

-- Page limits are on decoded bytes. Each call checks current entitlements
-- and the same authenticated session, including the final empty request.
create function billing.export_page(p_entity uuid,p_export uuid,p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare
  sid text:=auth.jwt()->>'session_id'; item jsonb; result jsonb:='[]';
  section text; target uuid; pos integer; size integer; total integer:=0; payload bytea;
begin
  if not billing.permitted(p_entity,true) or coalesce(auth.jwt()->>'aal','')<>'aal2'
     or coalesce(sid,'')='' or not exists (
       select from billing.export_log x join billing.memberships m
         on m.entity_id=x.entity_id and m.user_id=x.requested_by and m.permission='owner'
       where x.entity_id=p_entity and x.id=p_export and x.requested_by=auth.uid()
         and x.session_digest=sha256(convert_to(p_export::text||sid,'UTF8'))
         and x.requested_at>statement_timestamp()-interval '1 hour') then
    raise insufficient_privilege using message='BILLING_OWNER_MFA_REQUIRED';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>32 then
    raise exception 'BILLING_EXPORT_PAGE';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if not coalesce(jsonb_typeof(item)='object' and jsonb_typeof(item->'offset')='number'
        and jsonb_typeof(item->'length')='number' and item->>'offset' ~ '^(0|[1-9][0-9]{0,9})$'
        and item->>'length' ~ '^[1-9][0-9]{0,5}$' and item->>'sha256' ~ '^[0-9a-f]{64}$'
        and item->>'id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false) then
      raise exception 'BILLING_EXPORT_PAGE';
    end if;
    section:=item->>'section'; target:=(item->>'id')::uuid;
    pos:=(item->>'offset')::integer; size:=(item->>'length')::integer;
    total:=total+size;
    if total>524288 then raise exception 'BILLING_EXPORT_PAGE'; end if;
    case section
      when 'documents' then
        select convert_to(to_jsonb(d)::text,'UTF8') into payload from billing.documents d
          where d.entity_id=p_entity and d.id=target and d.discarded_at is null;
      when 'pdf_copies' then
        select p.content into payload from billing.pdf_copies p
          where p.entity_id=p_entity and p.document_id=target;
      when 'archives' then
        select a.content into payload from billing.archives a
          where a.entity_id=p_entity and a.document_id=target and a.format='snapshot-json-v1';
      when 'evidence' then
        select e.bytes into payload from billing.evidence e where e.entity_id=p_entity and e.id=target;
      when 'dispatches' then
        select d.xml_bytes into payload from billing.dispatches d where d.entity_id=p_entity and d.document_id=target;
      when 'manual_handoffs' then
        select c.payload into payload from billing.fixture_channels c
          where c.entity_id=p_entity and c.document_id=target and c.manual;
      else raise exception 'BILLING_EXPORT_PAGE';
    end case;
    if payload is null or pos>octet_length(payload)-size or encode(sha256(payload),'hex')<>item->>'sha256' then
      raise exception 'BILLING_EXPORT_CHANGED';
    end if;
    result:=result||jsonb_build_array(jsonb_build_object('section',section,'id',target,'offset',pos,
      'base64',encode(substring(payload from pos+1 for size),'base64')));
  end loop;
  return jsonb_build_object('entity_id',p_entity,'export_id',p_export,'items',result);
end $$;

grant create on schema billing to billing_writer;
alter function billing.export_begin(uuid) owner to billing_writer;
alter function billing.export_page(uuid,uuid,jsonb) owner to billing_writer;
revoke create on schema billing from billing_writer;
revoke all on function billing.export_begin(uuid),billing.export_page(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function billing.export_begin(uuid),billing.export_page(uuid,uuid,jsonb) to authenticated;

create function billing_api.export_begin(p_entity uuid) returns jsonb
language sql security invoker set search_path='' as $$
  select billing.export_begin(p_entity)
$$;
create function billing_api.export_page(p_entity uuid,p_export uuid,p_items jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$
  select billing.export_page(p_entity,p_export,p_items)
$$;
revoke all on function billing_api.export_begin(uuid),billing_api.export_page(uuid,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function billing_api.export_begin(uuid),billing_api.export_page(uuid,uuid,jsonb) to authenticated;
commit;

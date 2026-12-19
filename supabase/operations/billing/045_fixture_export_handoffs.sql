-- Only the isolated fixture. Capture manual reservations in the same statement
-- as automatic dispatches and originals. Retain the owner and MFA guards of 039.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
-- One immutable audit row per export, never a copy of the contact details
-- or the files. The session binding is excluded from all exported formats.
alter table billing.export_log add column session_digest bytea;
create function billing.part_descriptor(p_id uuid,p_bytes bytea) returns jsonb
language sql strict immutable security invoker set search_path='' as $$
  select jsonb_build_object('id',p_id,'bytes',octet_length(p_bytes),'sha256',encode(sha256(p_bytes),'hex'))
$$;
revoke all on function billing.part_descriptor(uuid,bytea) from public,anon,authenticated,service_role;
grant execute on function billing.part_descriptor(uuid,bytea) to billing_writer;

-- Build both export variants from the same statement. In paged mode the
-- heavy columns never enter the aggregate, only their byte counts and hashes.
create function billing.prepare_export(p_entity uuid,p_paged boolean) returns jsonb
language plpgsql security invoker set search_path='' set timezone='UTC' as $$
declare bundle jsonb; ticket uuid:=gen_random_uuid(); sid text:=auth.jwt()->>'session_id';
begin
  if not billing.permitted(p_entity,false) or not exists (select from billing.memberships where entity_id=p_entity
      and user_id=auth.uid() and permission='owner')
    or coalesce(auth.jwt()->>'aal','') <> 'aal2' or (p_paged and coalesce(sid,'')='') then
    raise insufficient_privilege using message='BILLING_OWNER_MFA_REQUIRED';
  end if;
  insert into billing.export_log(id,entity_id,requested_by,session_digest)
    values (ticket,p_entity,auth.uid(),case when p_paged then sha256(convert_to(ticket::text||sid,'UTF8')) end);
  select jsonb_build_object('format','clementplane-billing-fixture-v1','entity',to_jsonb(e),'event_index_version',1,
    'access_history',coalesce((select jsonb_agg(h order by h.at,h.id) from billing.access_history h where h.entity_id=p_entity),'[]'),
    'beneficiary_iban',billing.bank_plain(p_entity),
    'bank_history',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'at',a.at,'actor',a.actor,'revision',a.revision) order by a.revision)
      from billing.bank_audit a where a.entity_id=p_entity),'[]'),
    'series',(select to_jsonb(s) from billing.series s where s.entity_id=p_entity),
    'customers',coalesce((select jsonb_agg(c order by c.id) from billing.customers c where c.entity_id=p_entity),'[]'),
    'documents',coalesce((select jsonb_agg(case when p_paged then
      billing.part_descriptor(d.id,convert_to(to_jsonb(d)::text,'UTF8')) else to_jsonb(d) end order by d.id)
      from billing.documents d where d.entity_id=p_entity and d.discarded_at is null),'[]'),
    'events',coalesce((select jsonb_agg(v order by v.at,v.command_id) from billing.events v where v.entity_id=p_entity),'[]'),
    'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'document_id',v.document_id,'at',v.at,'name',v.name,
      'kind',v.kind,'sha256',encode(v.digest,'hex'),'base64',case when p_paged then billing.part_descriptor(v.id,v.bytes)
      else to_jsonb(encode(v.bytes,'base64')) end) order by v.id) from billing.evidence v where v.entity_id=p_entity),'[]'),
    'actions',coalesce((select jsonb_agg(a order by a.at,a.id) from billing.actions a where a.entity_id=p_entity),'[]'),
    'missions',coalesce((select jsonb_agg(m order by m.id) from billing.mission_postings m where m.entity_id=p_entity),'[]'),
    'applied_deposits',coalesce((select jsonb_agg(t order by t.deposit_id) from billing.applied_deposits t where t.entity_id=p_entity),'[]'),
    -- Include an independent per-document index in the same SQL snapshot.
    -- It detects incomplete copies and misassigned events before archiving.
    'dispatches',coalesce((select jsonb_agg(jsonb_build_object('document',t.document_id,'id',t.id,'actor',t.actor,'at',t.at,
      'event_codes',coalesce(history.codes,'{}'::jsonb),
      'plan',t.plan,'state',t.state,'sha256',encode(t.sha256,'hex'),'xml_base64',
      case when p_paged then billing.part_descriptor(t.document_id,t.xml_bytes)
      else to_jsonb(encode(t.xml_bytes,'base64')) end) order by t.document_id)
      from billing.dispatches t left join (
        select v.entity_id,v.document_id,jsonb_object_agg(v.event_id,v.code) as codes
        from billing.transmission_events v where v.entity_id=p_entity group by v.entity_id,v.document_id
      ) history using(entity_id,document_id) where t.entity_id=p_entity),'[]'),
    'manual_handoffs',coalesce((select jsonb_agg(jsonb_build_object(
      'entity_id',c.entity_id,'document_id',c.document_id,
      'phase',case when m.document_id is null then 'reserved' else 'declared' end,
      'day',m.deposit_day,'reference',m.reference,
      'sha256',encode(sha256(c.payload),'hex'),'xml_base64',case when p_paged then billing.part_descriptor(c.document_id,c.payload)
      else to_jsonb(encode(c.payload,'base64')) end) order by c.document_id)
      from billing.fixture_channels c left join billing.fixture_deposits m using(entity_id,document_id)
      where c.entity_id=p_entity and c.manual),'[]'),
    'sandbox_attempts',coalesce((select jsonb_agg(t order by t.document_id) from billing.sandbox_attempts t where t.entity_id=p_entity),'[]'),
    'transmission_events',coalesce((select jsonb_agg(to_jsonb(t)-'payment_digest' order by t.occurred_at,t.event_id)
      from billing.transmission_events t where t.entity_id=p_entity),'[]'),
    'report_drafts',coalesce((select jsonb_agg(r order by r.report_day,r.revision)
      from billing.report_drafts r where r.entity_id=p_entity),'[]'),
    'report_status',coalesce((select jsonb_agg(jsonb_build_object('day',j.report_day,'revision',j.revision,
      'status',j.status) order by j.report_day) from billing.report_jobs j where j.entity_id=p_entity),'[]'),
    'sandbox_links',coalesce((select jsonb_agg(l order by l.document_id)
      from billing.sandbox_links l where l.entity_id=p_entity),'[]'),
    'exports',coalesce((select jsonb_agg(to_jsonb(x)-'session_digest' order by x.requested_at,x.id) from billing.export_log x where x.entity_id=p_entity),'[]'),
    'pdf_expected',(select count(*) from billing.documents d
      where d.entity_id=p_entity and d.status='issued' and d.snapshot->'pdf_archive'='1'::jsonb),
    'pdf_copies',coalesce((select jsonb_agg(jsonb_build_object('entity_id',p.entity_id,'document_id',p.document_id,
      'source_sha256',encode(p.source_sha256,'hex'),'sha256',encode(p.sha256,'hex'),
      'base64',case when p_paged then billing.part_descriptor(p.document_id,p.content)
      else to_jsonb(encode(p.content,'base64')) end) order by p.document_id)
      from billing.pdf_copies p join billing.archives a on a.entity_id=p.entity_id and a.document_id=p.document_id
      and a.format='snapshot-json-v1' and a.sha256=p.source_sha256 where p.entity_id=p_entity),'[]'),
    'archives',coalesce((select jsonb_agg(jsonb_build_object('document_id',a.document_id,'format',a.format,
      'sha256',encode(a.sha256,'hex'),'base64',case when p_paged then billing.part_descriptor(a.document_id,a.content)
      else to_jsonb(encode(a.content,'base64')) end) order by a.document_id,a.format)
      from billing.archives a where a.entity_id=p_entity),'[]'))
    into strict bundle from billing.entities e where e.id=p_entity;
  -- Count in the same statement so that a concurrent issuance cannot make
  -- a partially prepared bundle look complete.
  if (bundle->>'pdf_expected')::int<>jsonb_array_length(bundle->'pdf_copies') then
    raise exception 'BILLING_PDF_PENDING';
  end if;
  if (bundle->>'pdf_expected')::int=0 then bundle:=bundle-'pdf_copies'; end if;
  bundle:=bundle-'pdf_expected';
  -- Bind each original to its document independently of the array order.
  -- Derive this inventory from the same snapshot. The receipt for the
  -- encrypted copy is still required to authenticate the entire export.
  bundle := bundle || jsonb_build_object('recovery_index_version',2,'recovery_index',jsonb_build_object(
    'entity_id',p_entity,
    'counts',(select jsonb_object_agg(k,jsonb_array_length(items))
        from jsonb_each(bundle) as sections(k,items) where jsonb_typeof(items)='array'),
    'archives',coalesce((select jsonb_object_agg(a->>'document_id',a->'sha256')
        from jsonb_array_elements(bundle->'archives') a),'{}'::jsonb),
    'dispatches',coalesce((select jsonb_object_agg(d->>'document',
        jsonb_build_array(d->'plan'->'channel',d->'sha256'))
        from jsonb_array_elements(bundle->'dispatches') d),'{}'::jsonb),
    'manual_handoffs',coalesce((select jsonb_object_agg(m->>'document_id',
        jsonb_build_array(m->'sha256',m->'phase',m->'day',m->'reference'))
        from jsonb_array_elements(bundle->'manual_handoffs') m),'{}'::jsonb),
    'evidence',coalesce((select jsonb_object_agg(e->>'id',jsonb_build_array(e->'document_id',e->'sha256'))
        from jsonb_array_elements(bundle->'evidence') e),'{}'::jsonb),
    'payments',coalesce((select jsonb_object_agg(a->>'id',
        jsonb_build_array(a->'document_id',a->'kind',a->'data'->'amount',a->'data'->'payment_id',a->'data'->'date'))
        from jsonb_array_elements(bundle->'actions') a where a->>'kind' in ('payment','reverse')),'{}'::jsonb)
  ));
  if bundle ? 'pdf_copies' then
    bundle:=jsonb_set(bundle,'{recovery_index_version}','3');
    bundle:=jsonb_set(bundle,'{recovery_index,pdf_copies}',(
      select jsonb_object_agg(p->>'document_id',jsonb_build_array(p->'source_sha256',p->'sha256'))
      from jsonb_array_elements(bundle->'pdf_copies') p));
  end if;
  if p_paged then return jsonb_build_object('entity_id',p_entity,'export_id',ticket,'bundle',bundle); end if;
  return bundle;
end $$;
revoke all on function billing.prepare_export(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function billing.prepare_export(uuid,boolean) to billing_writer;

create or replace function billing.export_entity(p_entity uuid) returns jsonb
language sql security definer set search_path='' as $$
  select billing.prepare_export(p_entity,false)
$$;
commit;

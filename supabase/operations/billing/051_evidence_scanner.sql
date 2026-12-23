-- Only the isolated scanner service may persist evidence on this disposable fixture.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
  perform 'billing.store_evidence(uuid,uuid,uuid,text,text,text)'::regprocedure,
          'billing_api.store_evidence(uuid,uuid,uuid,text,text,text)'::regprocedure;
end $$;

create role billing_evidence_worker nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
revoke all on function billing.store_evidence(uuid,uuid,uuid,text,text,text),
  billing_api.store_evidence(uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role;
grant usage on schema billing to billing_evidence_worker;
grant execute on function billing.store_evidence(uuid,uuid,uuid,text,text,text) to billing_evidence_worker;

-- Keep actor and bytes private. An unused command returns NULL, a collision
-- returns false even if the new document is currently suspended.
create function billing.evidence_replay(p_entity uuid,p_document uuid,p_command uuid)
returns boolean language sql stable strict security definer set search_path='' as $$
  select e.actor=(select auth.uid()) and e.document_id=p_document
    from billing.evidence e
   where e.entity_id=p_entity and e.id=p_command and billing.permitted(p_entity,true)
$$;
grant create on schema billing to billing_writer;
alter function billing.evidence_replay(uuid,uuid,uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
revoke all on function billing.evidence_replay(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing.evidence_replay(uuid,uuid,uuid) to authenticated;

-- Preflight under the caller's session. The scanner sets only this verified
-- subject for the write. store_evidence checks permissions, status and the
-- exact original payload again under its lock, including after a lost reply.
create function billing_api.evidence_authority(p_entity uuid,p_document uuid,p_command uuid)
returns uuid language sql stable strict security invoker set search_path='' as $$
  select auth.uid()
   where billing.permitted(p_entity,true)
     and coalesce(billing.evidence_replay(p_entity,p_document,p_command),
                  exists(select from billing_api.balances
                          where entity_id=p_entity and id=p_document and suspended))
$$;
revoke all on function billing_api.evidence_authority(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.evidence_authority(uuid,uuid,uuid) to authenticated;
commit;

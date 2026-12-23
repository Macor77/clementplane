begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Installation réservée à la base de recette facturation';
  end if;
end $$;

-- Record administrative changes without copying customer details or banking fields.
create table billing.access_history (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references billing.entities(id),
  subject_id uuid,
  change text not null,
  details jsonb not null,
  actor text not null,
  at timestamptz not null default clock_timestamp()
);
alter table billing.access_history enable row level security;
create policy access_history_read on billing.access_history for select to billing_writer
  using (billing.permitted(entity_id,false));
revoke all on billing.access_history from public,anon,authenticated,service_role;
grant select on billing.access_history to billing_writer;
create trigger preserve_access_history before update or delete on billing.access_history
for each row execute function billing.guard_history();

-- Only the provisioning operator can change memberships or initialize a series.
create function billing.audit_provisioning() returns trigger
language plpgsql security definer set search_path='' as $$
declare entity uuid; subject uuid; details jsonb;
begin
  if tg_table_name='memberships' then
    entity := coalesce(new.entity_id,old.entity_id);
    subject := coalesce(new.user_id,old.user_id);
    if tg_op='UPDATE' and (new.entity_id,new.user_id) is distinct from (old.entity_id,old.user_id) then
      raise exception 'BILLING_REVOKE_THEN_GRANT';
    end if;
    details := jsonb_build_object('before',old.permission,'after',new.permission);
  else
    entity := new.entity_id;
    details := jsonb_build_object('last_value',new.last_value,'prefix',new.prefix,
      'min_digits',new.min_digits,'date',new.last_issue_date);
  end if;
  insert into billing.access_history(entity_id,subject_id,change,details,actor)
    values(entity,subject,tg_table_name||'.'||tg_op,details,coalesce(auth.uid()::text,session_user::text));
  return null;
end $$;
revoke all on function billing.audit_provisioning() from public,anon,authenticated,service_role,billing_writer;
create trigger audit_membership after insert or update or delete on billing.memberships
for each row execute function billing.audit_provisioning();
create trigger audit_series after insert on billing.series
for each row execute function billing.audit_provisioning();

create table billing.export_log (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references billing.entities(id),
  requested_by uuid not null,
  requested_at timestamptz not null default clock_timestamp()
);
alter table billing.export_log enable row level security;
create policy export_read on billing.export_log for select to billing_writer
  using (billing.permitted(entity_id,false));
create policy export_write on billing.export_log for insert to billing_writer
  with check (billing.permitted(entity_id,true) and requested_by=auth.uid());
create trigger preserve_export before update or delete on billing.export_log
for each row execute function billing.guard_history();
revoke all on billing.export_log from public,anon,authenticated,service_role;
grant select,insert on billing.export_log to billing_writer;

-- V1 export for the bounded fixture. Only the owner can export financial history.
-- One SELECT fixes the MVCC snapshot for all collections, including original archive bytes.
create function billing.export_entity(p_entity uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare bundle jsonb;
begin
  if not exists (select from billing.memberships where entity_id=p_entity
      and user_id=auth.uid() and permission='owner')
    or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise insufficient_privilege using message='BILLING_OWNER_MFA_REQUIRED';
  end if;
  insert into billing.export_log(entity_id,requested_by) values (p_entity,auth.uid());
  select jsonb_build_object('format','clementplane-billing-fixture-v1','entity',to_jsonb(e),
    'access_history',coalesce((select jsonb_agg(h order by h.at,h.id) from billing.access_history h where h.entity_id=p_entity),'[]'),
    'beneficiary_iban',billing.bank_plain(p_entity),
    'bank_history',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'at',a.at,'actor',a.actor,'revision',a.revision) order by a.revision)
      from billing.bank_audit a where a.entity_id=p_entity),'[]'),
    'series',(select to_jsonb(s) from billing.series s where s.entity_id=p_entity),
    'customers',coalesce((select jsonb_agg(c order by c.id) from billing.customers c where c.entity_id=p_entity),'[]'),
    'documents',coalesce((select jsonb_agg(d order by d.id) from billing.documents d where d.entity_id=p_entity),'[]'),
    'events',coalesce((select jsonb_agg(v order by v.at,v.command_id) from billing.events v where v.entity_id=p_entity),'[]'),
    'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'document_id',v.document_id,'at',v.at,'name',v.name,
      'kind',v.kind,'sha256',encode(v.digest,'hex'),'base64',encode(v.bytes,'base64')) order by v.id) from billing.evidence v where v.entity_id=p_entity),'[]'),
    'actions',coalesce((select jsonb_agg(a order by a.at,a.id) from billing.actions a where a.entity_id=p_entity),'[]'),
    'missions',coalesce((select jsonb_agg(m order by m.id) from billing.mission_postings m where m.entity_id=p_entity),'[]'),
    'applied_deposits',coalesce((select jsonb_agg(t order by t.deposit_id) from billing.applied_deposits t where t.entity_id=p_entity),'[]'),
    'dispatches',coalesce((select jsonb_agg(jsonb_build_object('document',t.document_id,'id',t.id,'actor',t.actor,'at',t.at,
      'plan',t.plan,'state',t.state,'sha256',encode(t.sha256,'hex'),'xml_base64',encode(t.xml_bytes,'base64')) order by t.document_id)
      from billing.dispatches t where t.entity_id=p_entity),'[]'),
    'sandbox_attempts',coalesce((select jsonb_agg(t order by t.document_id) from billing.sandbox_attempts t where t.entity_id=p_entity),'[]'),
    'transmission_events',coalesce((select jsonb_agg(t order by t.occurred_at,t.event_id) from billing.transmission_events t where t.entity_id=p_entity),'[]'),
    'exports',coalesce((select jsonb_agg(x order by x.requested_at,x.id) from billing.export_log x where x.entity_id=p_entity),'[]'),
    'archives',coalesce((select jsonb_agg(jsonb_build_object('document_id',a.document_id,'format',a.format,
      'sha256',encode(a.sha256,'hex'),'base64',encode(a.content,'base64')) order by a.document_id,a.format)
      from billing.archives a where a.entity_id=p_entity),'[]'))
    into strict bundle from billing.entities e where e.id=p_entity;
  return bundle;
end $$;
grant execute on function auth.jwt() to billing_writer;
grant create on schema billing to billing_writer;
alter function billing.export_entity(uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
revoke all on function billing.export_entity(uuid) from public,anon,authenticated,service_role;
grant execute on function billing.export_entity(uuid) to authenticated;
commit;

-- Isolated acceptance installation only.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

alter table billing.customers add column directory_contact_id uuid
  references public.trainer_availability_contacts(id) on delete set null;
create unique index billing_customer_directory on billing.customers(entity_id,directory_contact_id);
create or replace view billing_api.customers with (security_invoker=true) as select * from billing.customers;

grant select(id,trainer_id,organization_id,organization_name,contact_name,email) on public.trainer_availability_contacts to billing_writer;
create policy billing_directory_read on public.trainer_availability_contacts for select to billing_writer using(trainer_id=public.current_trainer_profile_id());
grant update(directory_contact_id) on billing.customers to billing_writer;
create function billing_api.directory(p_entity uuid)
returns table(contact_id uuid,organization_id uuid,organization_name text,contact_name text,email text,customer_id uuid)
language sql stable security definer set search_path='' as $$
 select c.id,c.organization_id,c.organization_name,c.contact_name,c.email,b.id
 from public.trainer_availability_contacts c left join billing.customers b
 on b.entity_id=p_entity and b.directory_contact_id=c.id
 where c.trainer_id=public.current_trainer_profile_id() and billing.permitted(p_entity,false)
$$;
create function billing_api.save_contact_customer(p_entity uuid,p_contact uuid,p_command uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare customer uuid:=(p_data->>'id')::uuid; linked uuid;
begin
 if not billing.permitted(p_entity,true) or not exists(select from public.trainer_availability_contacts
      where id=p_contact and trainer_id=public.current_trainer_profile_id()) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_entity::text||p_contact::text,0));
 select id into linked from billing.customers where entity_id=p_entity and directory_contact_id=p_contact;
 if linked is not null and linked<>customer then raise exception 'BILLING_CONTACT_LINKED'; end if;
 perform billing.action(p_entity,null,p_command,'customer',p_data||jsonb_build_object('linked_contact',p_contact));
 update billing.customers set directory_contact_id=p_contact where entity_id=p_entity and id=customer
    and (directory_contact_id is null or directory_contact_id=p_contact);
 if not found then raise exception 'BILLING_CONTACT_LINKED';end if;
 return customer;
end $$;
grant create on schema billing_api to billing_writer;
alter function billing_api.directory(uuid) owner to billing_writer;
alter function billing_api.save_contact_customer(uuid,uuid,uuid,jsonb) owner to billing_writer;
revoke create on schema billing_api from billing_writer;
revoke all on function billing_api.directory(uuid),billing_api.save_contact_customer(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function billing_api.directory(uuid),billing_api.save_contact_customer(uuid,uuid,uuid,jsonb) to authenticated;

-- Keep the id for the audit trail and reject future writes with a stale revision.
alter table billing.documents add column discarded_at timestamptz;
grant update(discarded_at) on billing.documents to billing_writer;
create or replace view billing_api.invoice_list with (security_invoker=true) as
 select d.entity_id,d.id,d.customer_id,c.legal_name as customer_name,d.kind,d.status,
  d.number,d.issued_at,d.revision,d.snapshot->'amounts'->'gross' as gross
 from billing.documents d join billing.customers c on (c.entity_id,c.id)=(d.entity_id,d.customer_id)
 where d.discarded_at is null;
create or replace function billing_api.document(p_entity uuid,p_document uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select to_jsonb(d) - 'discarded_at' from billing.documents d where d.entity_id=p_entity and d.id=p_document and d.discarded_at is null;
$$;
create function billing.discard_draft(p_entity uuid,p_document uuid,p_command uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; digest bytea:=sha256(convert_to(jsonb_build_array('discard',p_document,p_revision)::text,'UTF8'));
begin
 result:=billing.replay(p_entity,p_command,digest);
 if result is not null then return result;end if;
 update billing.documents set discarded_at=clock_timestamp(),content='{}',revision=revision+1
 where entity_id=p_entity and id=p_document and status='draft' and revision=p_revision and discarded_at is null;
 if not found then raise exception 'BILLING_REVISION_CONFLICT';end if;
 result:=jsonb_build_object('id',p_document,'discarded',true);
 insert into billing.events(entity_id,command_id,document_id,action,actor_id,input_digest,result)
 values(p_entity,p_command,p_document,'draft_discarded',auth.uid(),digest,result);
 return result;
end $$;
alter function billing.discard_draft(uuid,uuid,uuid,integer) owner to billing_writer;
create function billing_api.discard_draft(p_entity uuid,p_document uuid,p_command uuid,p_revision integer)
returns jsonb language sql security invoker set search_path='' as $$select billing.discard_draft(p_entity,p_document,p_command,p_revision)$$;
revoke all on function billing.discard_draft(uuid,uuid,uuid,integer),billing_api.discard_draft(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function billing.discard_draft(uuid,uuid,uuid,integer),billing_api.discard_draft(uuid,uuid,uuid,integer) to authenticated;
create function billing.guard_discarded() returns trigger language plpgsql set search_path='' as $$
begin
 if old.discarded_at is not null then raise exception 'BILLING_REVISION_CONFLICT';end if;return new;
end $$;
create trigger guard_discarded before update on billing.documents for each row execute function billing.guard_discarded();

create table billing.open_missions(entity_id uuid not null,origin text not null,mission_id uuid not null,document_id uuid not null,
 primary key(entity_id,origin,mission_id),foreign key(entity_id,document_id) references billing.documents(entity_id,id));
alter table billing.open_missions enable row level security;
create policy open_mission_read on billing.open_missions for select to authenticated using (billing.permitted(entity_id,false));
revoke all on billing.open_missions from public,anon,authenticated,service_role;
grant select on billing.open_missions to authenticated;
grant select,insert,delete on billing.open_missions to billing_writer;
create policy open_mission_write on billing.open_missions for all to billing_writer
 using (billing.permitted(entity_id,true)) with check (billing.permitted(entity_id,true));
insert into billing.open_missions
 select distinct on (d.entity_id,m->>'origin',(m->>'id')::uuid) d.entity_id,m->>'origin',(m->>'id')::uuid,d.id
 from billing.documents d cross join lateral jsonb_array_elements(d.content->'missions') m
 where d.status='draft' and m->>'allocation'='final' order by d.entity_id,m->>'origin',(m->>'id')::uuid,d.id;
create function billing.reserve_draft_missions() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 delete from billing.open_missions where entity_id=new.entity_id and document_id=new.id;
 if new.discarded_at is null and new.status='draft' then
   insert into billing.open_missions select new.entity_id,m->>'origin',(m->>'id')::uuid,new.id
   from jsonb_array_elements(new.content->'missions') m where m->>'allocation'='final' order by m->>'origin',m->>'id';
 end if;
 return null;
exception when unique_violation then raise exception 'BILLING_MISSION_DRAFT_EXISTS';
end $$;
revoke all on function billing.reserve_draft_missions(),billing.guard_discarded() from public,anon,authenticated,service_role;
create trigger reserve_draft_missions after insert or update on billing.documents for each row execute function billing.reserve_draft_missions();
create function billing_api.draft_for_mission(p_entity uuid,p_origin text,p_mission uuid) returns uuid
language sql stable security invoker set search_path='' as $$
 select document_id from billing.open_missions where entity_id=p_entity and origin=p_origin and mission_id=p_mission;
$$;
revoke all on function billing_api.draft_for_mission(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.draft_for_mission(uuid,text,uuid) to authenticated;
create or replace function billing.export_entity(p_entity uuid) returns jsonb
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
    'documents',coalesce((select jsonb_agg(d order by d.id) from billing.documents d where d.entity_id=p_entity and d.discarded_at is null),'[]'),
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
commit;

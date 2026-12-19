begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
create or replace function billing.claim_sandbox_attempt(p_entity uuid,p_document uuid,p_company bigint,p_hash text,p_external uuid) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select from billing.dispatches d join billing.sandbox_companies c using(entity_id) where d.entity_id=p_entity
  and d.document_id=p_document and d.plan->>'channel'='platform' and encode(d.sha256,'hex')=p_hash and c.company_id=p_company)
 then raise exception 'BILLING_SANDBOX_BINDING'; end if;
 insert into billing.sandbox_attempts(entity_id,document_id,company_id,external_id) values(p_entity,p_document,p_company,p_external)
   on conflict(entity_id,document_id) do nothing;
 if found then return true; end if;
 if not exists (
   select from billing.sandbox_attempts where entity_id=p_entity and document_id=p_document
     and company_id=p_company and external_id=p_external
 ) then raise exception 'BILLING_SANDBOX_ATTEMPT_MISMATCH'; end if;
 return false;
end $$;
commit;

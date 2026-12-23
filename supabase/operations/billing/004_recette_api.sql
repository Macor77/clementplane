-- The local HTTP fixture exposes only billing_api. This schema is not configured in Clementplane.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Installation réservée à la base de recette facturation';
  end if;
end $$;
create schema billing_api;
revoke all on schema billing_api from public,anon,authenticated,service_role;
grant usage on schema billing_api to authenticated;

create view billing_api.my_entities with (security_invoker=true) as
select e.id,e.legal_name,m.permission,e.siren
from billing.entities e join billing.memberships m on m.entity_id=e.id and m.user_id=auth.uid();

create view billing_api.invoice_list with (security_invoker=true) as
select d.entity_id,d.id,d.customer_id,c.legal_name as customer_name,d.kind,d.status,
  d.number,d.issued_at,d.revision,d.snapshot->'amounts'->'gross' as gross
from billing.documents d join billing.customers c on (c.entity_id,c.id)=(d.entity_id,d.customer_id);

create function billing_api.document(p_entity uuid,p_document uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select to_jsonb(d) from billing.documents d where d.entity_id=p_entity and d.id=p_document;
$$;
create function billing_api.save_draft(p_entity uuid,p_document uuid,p_command uuid,p_revision integer,
  p_customer uuid,p_kind text,p_original uuid,p_content jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select billing.save_draft(p_entity,p_document,p_command,p_revision,p_customer,p_kind,p_original,p_content);
$$;
create function billing_api.issue_simulation(p_entity uuid,p_document uuid,p_command uuid,p_revision integer)
returns jsonb language sql security invoker set search_path='' as $$
  select billing.issue_simulation(p_entity,p_document,p_command,p_revision);
$$;
create function billing_api.export_entity(p_entity uuid) returns jsonb
language sql security invoker set search_path='' as $$ select billing.export_entity(p_entity); $$;

revoke all on all functions in schema billing_api from public,anon,authenticated,service_role;
revoke all on all tables in schema billing_api from public,anon,authenticated,service_role;
grant execute on all functions in schema billing_api to authenticated;
grant select on billing_api.my_entities,billing_api.invoice_list to authenticated;
commit;

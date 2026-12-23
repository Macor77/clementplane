-- Disposable fixture. Only the authenticated user's read projection.
-- No service key, HTTP extension, token storage or authorization to transmit.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

create function billing_api.recipient_scope(p_entity uuid,p_customer uuid,p_document uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  target jsonb;
  sid text:=auth.jwt()->>'session_id';
begin
  if (p_customer is null)=(p_document is null) or not billing.permitted(p_entity,true)
    or coalesce(sid,'')='' then
    raise insufficient_privilege using message='BILLING_DIRECTORY_SCOPE';
  end if;
  if p_customer is not null then
    select jsonb_build_object('customer',c.id,'revision',c.revision,'siren',c.siren)
      into target from billing.customers c
      where c.entity_id=p_entity and c.id=p_customer and c.category='business' and c.country='FR'
        and c.siren ~ '^[0-9]{9}$'
        and not exists(select from billing.sandbox_routes r
          where r.entity_id=p_entity and r.customer_id=c.id);
  else
    -- Use the issued snapshot even if someone has renamed the customer or
    -- edited their SIREN, contacts or preferred endpoint in the meantime.
    select jsonb_build_object('document',d.id,'revision',d.revision,
      'siren',d.snapshot#>>'{buyer,siren}','endpoint',d.snapshot#>>'{buyer,routing_address}')
      into target from billing.documents d
      where d.entity_id=p_entity and d.id=p_document and d.status='issued'
        and not (d.snapshot ? 'sandbox_route_verified')
        and d.snapshot#>>'{buyer,category}'='business' and d.snapshot#>>'{buyer,country}'='FR'
        and billing.valid_recipient_address(d.snapshot#>>'{buyer,siren}',d.snapshot#>>'{buyer,routing_address}');
  end if;
  if target is null then raise insufficient_privilege using message='BILLING_DIRECTORY_SCOPE'; end if;
  return target||jsonb_build_object('entity',p_entity,'actor',auth.uid(),'session',sid);
end $$;
revoke all on function billing_api.recipient_scope(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.recipient_scope(uuid,uuid,uuid) to authenticated;
commit;

-- Only for disposable billing environments.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

-- Use the same buyer and totals as the PDF. Never load the full snapshots for the list.
create or replace view billing_api.invoice_list with (security_invoker=true) as
 select d.entity_id,d.id,d.customer_id,
  coalesce(d.snapshot->'buyer'->>'name',nullif(btrim(d.content->>'buyer_name'),''),c.legal_name) as customer_name,
  d.kind,d.status,d.number,d.issued_at,d.revision,d.snapshot->'amounts'->'gross' as gross,
  d.snapshot->'amounts'->'net' as net,d.snapshot->>'issued_on' as issued_on,
  coalesce(d.snapshot->>'reference',d.content->>'reference') as reference
 from billing.documents d left join billing.customers c on (c.entity_id,c.id)=(d.entity_id,d.customer_id)
 where d.discarded_at is null;
commit;

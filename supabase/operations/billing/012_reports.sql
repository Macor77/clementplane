begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
create function billing.valid_payment_split(bands jsonb,split jsonb,total numeric) returns boolean language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(split) is distinct from 'object' or split='{}' then return false; end if;
 return not exists(select from jsonb_each_text(split) t where not bands ? key or value is null
   or value !~ '^[0-9]{1,14}([.][0-9]{1,2})?$') and (select sum(value::numeric)=total and bool_and(value::numeric<=
     ((bands->key->>'net')::numeric+(bands->key->>'tax')::numeric)) from jsonb_each_text(split));
end $$;
revoke all on function billing.valid_payment_split(jsonb,jsonb,numeric) from public,anon,authenticated,service_role;
grant execute on function billing.valid_payment_split(jsonb,jsonb,numeric) to billing_writer;

-- Rows are unit contributions. Keep identities for reconciliation; never transmit this view as a batch.
create view billing_api.report_contributions with (security_invoker=true) as
select d.entity_id,d.id document_id,d.id source_id,d.number,d.snapshot->>'issued_on' issue_date,
 d.snapshot->>'issued_on' actual_date,'transaction' kind,r.plan->>'transactions' scope,
 (d.kind='credit') correction,d.snapshot->'amounts'->'vat_breakdown' breakdown, null::numeric amount,null::jsonb allocation
from billing.documents d cross join lateral(select billing.delivery_plan(d.snapshot) plan) r
where d.status='issued' and r.plan->>'transactions' in ('b2c','b2bint','review')
union all
select d.entity_id,d.id,a.id,d.number,d.snapshot->>'issued_on',coalesce(a.data->>'date',original.data->>'date'),
 'payment',case when r.plan->>'payments'='review' then 'review' when r.plan->>'transactions'='none' then 'domestic'
 else r.plan->>'transactions' end,a.kind='reverse',d.snapshot->'amounts'->'vat_breakdown',(a.data->>'amount')::numeric,
 coalesce(a.data->'rate_allocations',original.data->'rate_allocations',
 (select jsonb_object_agg(key,a.data->'amount') from jsonb_each(d.snapshot->'amounts'->'vat_breakdown') having count(*)=1))
from billing.actions a join billing.documents d on (d.entity_id,d.id)=(a.entity_id,a.document_id)
left join billing.actions original on a.kind='reverse' and original.entity_id=a.entity_id and original.id=(a.data->>'payment_id')::uuid
cross join lateral(select billing.delivery_plan(d.snapshot) plan) r
where a.kind in ('payment','reverse') and r.plan->>'payments' in ('review','by_rate');
revoke all on billing_api.report_contributions from public,anon,authenticated,service_role;
grant select on billing_api.report_contributions to authenticated;
commit;

-- A preview only. This function never queues or sends an event.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

-- Limit this rehearsal to validated domestic service invoices, with an explicit
-- cash allocation in the latest prepared revision. Any ambiguity returns NULL.
create function billing.preview_sandbox_payment(p_entity uuid,p_document uuid,p_payment uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('invoice_id',link.provider_document_id,'status_code','fr:212',
      'details',jsonb_build_array(jsonb_build_object('reported_data',bands.data)))
  from billing_api.report_contributions c
  join billing.documents d on (d.entity_id,d.id)=(c.entity_id,c.document_id)
  join billing.sandbox_links link on (link.entity_id,link.document_id)=(c.entity_id,c.document_id)
  join billing.sandbox_syncs s on (s.entity_id,s.document_id)=(c.entity_id,c.document_id)
  join billing.report_jobs j on j.entity_id=c.entity_id and j.report_day=c.actual_date::date
  join billing.report_drafts r on (r.entity_id,r.report_day,r.revision)=(j.entity_id,j.report_day,j.revision)
  cross join lateral (
    select sum(x.amount) as total, bool_and(x.regime='standard' and x.rate>0 and x.amount>=0) as checked,
      jsonb_agg(jsonb_build_object(
        'amount',round(x.amount,2)::text,'currency_code','EUR','type_code','MEN',
        'value_percent',case when x.rate=trunc(x.rate) then trunc(x.rate)::text||'.0' else trim_scale(x.rate)::text end,
        'date',c.actual_date
      ) order by x.rate) filter (where x.amount>0) as data
    from (
      select split.value::numeric amount,(c.breakdown->split.key->>'rate')::numeric rate,
             c.breakdown->split.key->>'regime' regime
      from jsonb_each_text(c.allocation) split
    ) x
  ) bands
  where c.entity_id=p_entity and c.document_id=p_document and c.source_id=p_payment
    and c.kind='payment' and c.scope='domestic' and c.category='service' and not c.correction
    and d.kind='invoice' and d.status='issued' and d.snapshot->'simulation'='true'::jsonb
    and link.outcome='submitted' and j.status='prepared' and r.draft->'ready'='true'::jsonb
    and s.checked_through=(select max(e.event_id::bigint) from billing.transmission_events e
        where e.entity_id=c.entity_id and e.document_id=c.document_id and e.provider='superpdp-sandbox')
    and c.amount>0 and bands.checked and bands.total=c.amount and bands.data is not null
    and billing.valid_payment_split(c.breakdown,c.allocation,c.amount)
    and not exists(select from billing.actions a where a.entity_id=c.entity_id and a.document_id=c.document_id
      and a.kind='reverse' and a.data->>'payment_id'=c.source_id::text)
    and not exists(select from billing.documents adj where adj.entity_id=d.entity_id and adj.original_id=d.id
      and adj.status='issued')
    -- French test pieces may only have api:uploaded and the four French delivery events.
    -- Require the complete trail for this fallback. Only a separate local payment
    -- supplies an amount. Provider events never create an accounting entry.
    and exists(select from billing.transmission_events e where e.entity_id=c.entity_id and e.document_id=c.document_id
      and e.provider='superpdp-sandbox'
      having bool_or(e.code='api:validated') or
        count(distinct e.code) filter(where e.code in ('fr:200','fr:201','fr:202','fr:203'))=4)
    and not exists(select from billing.transmission_events e where e.entity_id=c.entity_id and e.document_id=c.document_id
      and e.provider='superpdp-sandbox' and
        (e.code in ('fr:206','fr:207','fr:208','fr:210','fr:212','fr:213','fr:501','api:rejected','api:invalid',
                    -- The PPF file may appear before the corresponding French event.
                    'ppf:refused','ppf:rejected','ppf:payment-received','ppf:payment-received-ack')
         or e.code like 'ppf:%-rejected'))
$$;
revoke all on function billing.preview_sandbox_payment(uuid,uuid,uuid)
  from public,anon,authenticated,service_role,billing_writer,billing_report_worker;
commit;

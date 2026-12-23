-- Read-only estimate in a disposable fixture. No reservation or user-facing
-- counter changes. Issue still locks and reads the actual series independently.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
end $$;

create function billing.series_preview(p_entity uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  s billing.series%rowtype;
  state text;
begin
  if not billing.permitted(p_entity,true) then
    raise insufficient_privilege using message='BILLING_SERIES_ACCESS';
  end if;
  select * into s from billing.series where entity_id=p_entity;
  state := case
    when not found then 'missing'
    when s.last_issue_date>(statement_timestamp() at time zone 'Europe/Paris')::date then 'future'
    when s.last_value>=999999999999999 then 'exhausted'
    when billing.external_series_conflict(p_entity,s.prefix,s.last_value,s.min_digits) then 'external'
    else 'ready' end;
  return jsonb_build_object(
    'entity_id',p_entity,'status',state,
    'last_number',case when s.last_value>0 then billing.series_number(s.prefix,s.last_value,s.min_digits) end,
    'last_date',case when s.last_value>0 then s.last_issue_date end,
    'next_number',case when state='ready' then billing.series_number(s.prefix,s.last_value+1,s.min_digits) end);
end $$;
grant create on schema billing to billing_writer;
alter function billing.series_preview(uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
revoke all on function billing.series_preview(uuid) from public,anon,authenticated,service_role;
grant execute on function billing.series_preview(uuid) to authenticated;

create function billing_api.series_preview(p_entity uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select billing.series_preview(p_entity)
$$;
revoke all on function billing_api.series_preview(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.series_preview(uuid) to authenticated;
commit;

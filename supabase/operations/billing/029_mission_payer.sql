begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

-- The existing projection already restricts rows to the issuer and the trainer's assigned missions.
create function billing_api.mission_options_for_invoice(p_entity uuid)
returns table(origin text,mission_id uuid,title text,customer_name text,unit text,price numeric,day date,billing_state text,last_day date,
  service_dates jsonb,final_client text,city text,postal_prefix text,organization_id uuid)
language sql stable security definer set search_path='' as $$
  select s.*,m.organization_id
  from billing_api.mission_line_options(p_entity) s
  left join public.missions m on s.origin='organization' and m.id=s.mission_id
$$;
revoke all on function billing_api.mission_options_for_invoice(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_api.mission_options_for_invoice(uuid) to authenticated;
commit;

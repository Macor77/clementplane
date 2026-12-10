begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
-- PostgREST invokes this hook only on the dedicated billing gateway.
create function billing_api.private_response() returns void language plpgsql security invoker set search_path='' as $$
begin
 perform set_config('response.headers','[{"Cache-Control":"private, no-store"},{"Referrer-Policy":"no-referrer"},{"X-Content-Type-Options":"nosniff"}]',true);
end $$;
revoke all on function billing_api.private_response() from public,anon,authenticated,service_role;
grant execute on function billing_api.private_response() to anon,authenticated;
commit;

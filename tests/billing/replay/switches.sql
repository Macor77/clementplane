-- Only QA-0001 on a disposable recovery target. No public activation.
do $reopen$
declare
  owner_id uuid;
  peer_id uuid;
  issuer uuid;
  peer_issuer uuid;
  inv uuid;
  original jsonb;
  locked boolean;
  marker boolean := false;
begin
  if current_setting('clementplane.recovery',true) is distinct from 'synthetic_qa_0001'
    or current_setting('clementplane.replay',true) is distinct from 'local'
    or inet_server_addr() is distinct from inet '127.0.0.1'
    or inet_client_addr() is distinct from inet '127.0.0.1'
    or not exists(select from pg_roles where rolname='fixture_owner' and rolsuper)
    or exists(select from pg_extension where extname in ('pg_net','http','pg_cron'))
    or current_user <> 'postgres'
    or not exists(select from pg_roles where rolname=current_user and rolbypassrls and not rolsuper)
    or exists(select from auth.identities)
    or exists(select from public.calendar_connections)
    or exists(select from public.microsoft_calendar_connections)
    or (select count(*) from auth.users)<>3 or exists(select from auth.sessions)
    or exists(select from auth.users where email is not null or phone is not null or encrypted_password is not null)
    or (select count(*) from billing.documents)<>1 or (select count(*) from billing.pilot_seats where enabled)<>2
    or exists(select from billing.dispatches) or exists(select from public.email_logs) then
    raise exception 'Unexpected pilot fixture';
  end if;
  select m.user_id,d.entity_id,d.id,d.snapshot into strict owner_id,issuer,inv,original
    from billing.memberships m join billing.documents d on d.entity_id=m.entity_id
    where d.number='QA-0001' and d.snapshot->'simulation'='true'::jsonb;
  select m.user_id,e.id into strict peer_id,peer_issuer from billing.entities e
    join billing.memberships m on m.entity_id=e.id where e.siren='000000002';
  begin
    foreach locked in array array[false,true] loop
      if locked then update billing.pilot_control set enabled=false;
      else update billing.pilot_seats set enabled=false where user_id=owner_id;end if;
      set local role authenticated;
      perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','aal','aal1')::text,true);
      perform set_config('request.jwt.claim.sub',owner_id::text,true);
      if exists(select from billing_api.pilot_access)
         or exists(select from billing_api.invoice_list)
         or billing_api.document(issuer,inv) is not null
         or exists(select from billing_api.mission_options_for_invoice(issuer))
         or not exists(select from public.trainer_personal_missions where owner_user_id=owner_id) then
        raise exception 'Pilot switch did not isolate billing from the agenda';
      end if;
      begin
        perform billing_api.issue_simulation(issuer,inv,gen_random_uuid(),1);
        raise exception 'Issue accepted while disabled';
      exception when insufficient_privilege then null;
      end;
      perform set_config('request.jwt.claims',jsonb_build_object('sub',peer_id,'role','authenticated','aal','aal1')::text,true);
      perform set_config('request.jwt.claim.sub',peer_id::text,true);
      if exists(select from billing_api.pilot_access where entity_id=peer_issuer)=locked
         or billing_api.document(issuer,inv) is not null then
        raise exception 'Unexpected peer access';
      end if;
      reset role;
      update billing.pilot_control set enabled=true;
      update billing.pilot_seats set enabled=true where user_id=owner_id;
      set local role authenticated;
      perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','aal','aal1')::text,true);
      perform set_config('request.jwt.claim.sub',owner_id::text,true);
      if billing_api.document(issuer,inv)->'snapshot' is distinct from original
         or billing_api.series_preview(issuer)->>'next_number' is distinct from 'QA-0002'
         or (select count(*) from billing_api.mission_options_for_invoice(issuer) where billing_state='final') <> 2
         or (select count(*) from billing_api.balances where id=inv and remaining=480)<>1 then
        raise exception 'Business state lost across pilot interruption';
      end if;
      reset role;
    end loop;
    marker:=true;
    raise exception using errcode='ZQ908', message='Rollback pilot switches';
  exception when sqlstate 'ZQ908' then
    if not marker or sqlerrm<>'Rollback pilot switches' then raise;end if;
  end;
  if current_user <> 'postgres'
     or not exists(select from billing.pilot_control where enabled)
     or (select count(*) from billing.pilot_seats where enabled)<>2
     or not exists(select from billing.documents where id=inv and snapshot=original)
     or exists(select from public.email_logs) or exists(select from billing.dispatches) then
    raise exception 'Pilot switch rollback failed';
  end if;
end $reopen$;

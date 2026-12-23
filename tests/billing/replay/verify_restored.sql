-- Only for the disposable cluster restored from mission_invoice.sql.
-- Exercise restored privileges, not just row counts. Every new command rolls back.
do $recovery$
declare
  operator_name text := current_user;
  owner_id uuid;
  peer_id uuid;
  of_user uuid;
  issuer uuid;
  peer_issuer uuid;
  relation uuid;
  of_mission uuid;
  personal uuid;
  inv uuid;
  new_inv uuid := gen_random_uuid();
  buyer uuid;
  command_id uuid;
  prior_result jsonb;
  original jsonb;
  payload jsonb;
  next_issue jsonb;
  queue_id uuid;
  item record;
  finished boolean := false;
begin
  if current_setting('clementplane.replay',true) is distinct from 'local'
     or coalesce(current_setting('clementplane.keep_fixture',true),'') <> ''
     or inet_server_addr() is distinct from inet '127.0.0.1'
     or inet_client_addr() is distinct from inet '127.0.0.1'
     or current_user <> 'postgres'
     or not exists (select from pg_roles where rolname='fixture_owner' and rolsuper)
     or exists (select from pg_extension where extname in ('pg_net','http','pg_cron'))
     or exists (select from public.calendar_connections)
     or exists (select from public.microsoft_calendar_connections)
     or exists (select from public.email_logs)
     or exists (select from billing.dispatches)
     or (select count(*) from auth.users)<>3 or exists(select from auth.users where email is not null)
     or (select count(*) from billing.documents)<>1 or (select count(*) from billing.entities)<>2
     or (select count(*) from public.mission_response_outbox)<>1 then
    raise exception 'An isolated restoration of the synthetic dataset is required';
  end if;
  if has_schema_privilege('anon','billing_api','USAGE')
     or has_schema_privilege('service_role','billing','USAGE')
     or has_function_privilege('authenticated','public.claim_mission_response()','EXECUTE')
     or has_table_privilege('authenticated','public.mission_response_outbox','SELECT')
     or has_table_privilege('authenticated','billing.documents','INSERT')
     or not exists (select from pg_roles where rolname='billing_writer' and not rolcanlogin
                    and not rolbypassrls and not rolsuper)
     or not exists (select from pg_proc where oid='billing.issue_simulation(uuid,uuid,uuid,integer)'::regprocedure
                    and prosecdef and proowner='billing_writer'::regrole)
     or exists (select from pg_class where relnamespace='billing'::regnamespace
                and relkind in ('r','p') and not relrowsecurity) then
    raise exception 'Restored roles or permissions differ';
  end if;

  -- Resolve all IDs from the restored records. No IDs are passed in by the source.
  select e.id,m.user_id into strict issuer,owner_id
    from billing.entities e join billing.memberships m on m.entity_id=e.id
    where e.siren='000000001' and m.permission='owner';
  select e.id,m.user_id into strict peer_issuer,peer_id
    from billing.entities e join billing.memberships m on m.entity_id=e.id
    where e.siren='000000002' and m.permission='owner';
  select f.id,f.mission_id,o.user_id into strict relation,of_mission,of_user
    from public.mission_formateurs f join public.trainers t on t.id=f.formateur_id
    join public.missions m on m.id=f.mission_id
    join public.organization_members o on o.organization_id=m.organization_id
    where f.statut='affecte' and t.user_id=owner_id and o.role='owner';
  select id into strict personal from public.trainer_personal_missions
    where owner_user_id=owner_id and status='confirmed' and private_notes='PRIVATE_FIXTURE_ONLY';
  select d.id,d.customer_id,d.snapshot,v.command_id,v.result into strict inv,buyer,original,command_id,prior_result
    from billing.documents d join billing.events v on v.entity_id=d.entity_id and v.document_id=d.id
    join billing.archives a on a.entity_id=d.entity_id and a.document_id=d.id
    where d.entity_id=issuer and d.number='QA-0001' and d.status='issued'
      and v.action='issued_simulation' and v.actor_id=owner_id
      and a.format='snapshot-json-v1' and convert_from(a.content,'UTF8')::jsonb=d.snapshot
      and sha256(a.content)=a.sha256;
  select id into strict queue_id from public.mission_response_outbox
    where relation_id=relation and response='accepte' and status='pending' and attempts=0
      and locked_at is null and lock_id is null;
  if original->'simulation' is distinct from 'true'::jsonb
     or (original#>>'{amounts,net}')::numeric is distinct from 400
     or (original#>>'{amounts,gross}')::numeric is distinct from 480
     or (original->>'due_date')::date is distinct from (original->>'issued_on')::date+15
     or original->'missions' is distinct from jsonb_build_array(
       jsonb_build_object('origin','organization','id',of_mission,'allocation','final','line_number',1),
       jsonb_build_object('origin','personal','id',personal,'allocation','final','line_number',2))
     or not exists (select from public.mission_trainer_history where mission_formateur_id=relation
                    and actor_user_id=owner_id and action='accepted')
     or not exists (select from public.mission_trainer_history where mission_formateur_id=relation
                    and actor_user_id=of_user and action='assigned')
     or (select count(*) from billing.mission_postings where entity_id=issuer and document_id=inv
         and source_user=owner_id and allocation='final')<>2 then
    raise exception 'Archive, assignment, or mission links inconsistent';
  end if;

  begin
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',peer_id,'role','authenticated','aal','aal1')::text,true);
    perform set_config('request.jwt.claim.sub',peer_id::text,true);
    if (select array_agg(id) from billing_api.my_entities) is distinct from array[peer_issuer]
       or exists (select from billing_api.invoice_list)
       or exists (select from billing_api.mission_options_for_invoice(peer_issuer))
       or exists (select from public.trainer_personal_missions)
       or billing_api.document(issuer,inv) is not null
       or billing_api.series_preview(peer_issuer)->>'next_number' is distinct from 'QA-0001' then
      raise exception 'Other trainer received the restored invoice or missions';
    end if;
    begin
      perform billing_api.issue_simulation(issuer,inv,command_id,1);
      raise exception 'Restored command reusable by another trainer';
    exception when insufficient_privilege then null;
    end;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',of_user,'role','authenticated','aal','aal1')::text,true);
    perform set_config('request.jwt.claim.sub',of_user::text,true);
    if not exists (select from public.mission_formateurs where id=relation and statut='affecte')
       or exists (select from billing_api.invoice_list) or exists (select from public.trainer_personal_missions) then
      raise exception 'Restored OF visibility mismatch';
    end if;

    -- Replay a lost response, then create a fresh, unrelated invoice under the restored counter.
    perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','aal','aal1')::text,true);
    perform set_config('request.jwt.claim.sub',owner_id::text,true);
    if billing_api.document(issuer,inv)->'snapshot' is distinct from original
       or billing_api.issue_simulation(issuer,inv,command_id,1) is distinct from prior_result
       or billing_api.series_preview(issuer)->>'next_number' is distinct from 'QA-0002'
       or (select count(*) from billing_api.mission_options_for_invoice(issuer)
           where mission_id in (of_mission,personal) and billing_state='final')<>2
       or not exists (select from billing_api.balances where id=inv and paid=0 and remaining=480) then
      raise exception 'Restored invoice, replay, or sequence mismatch';
    end if;
    payload := billing_api.document(issuer,inv)->'content';
    begin
      perform billing_api.save_draft(issuer,new_inv,gen_random_uuid(),0,buyer,'invoice',null,payload);
      raise exception 'Already billed mission accepted after restoration';
    exception when raise_exception then
      if sqlerrm<>'BILLING_MISSION_UNAVAILABLE' then raise; end if;
    end;
    payload := jsonb_build_object('due_auto',true,'service_date',original->>'issued_on','lines',
      '[{"label":"Autre prestation de test","unit":"heure","quantity":"1","unit_price":"100","regime":"standard","vat_rate":"20"}]'::jsonb);
    perform billing_api.save_draft(issuer,new_inv,gen_random_uuid(),0,buyer,'invoice',null,payload);
    next_issue := billing_api.issue_simulation(issuer,new_inv,gen_random_uuid(),1);
    if next_issue->>'number' is distinct from 'QA-0002'
       or billing_api.series_preview(issuer)->>'next_number' is distinct from 'QA-0003'
       or billing_api.document(issuer,inv)->'snapshot' is distinct from original then
      raise exception 'Restored counter could not advance exactly once';
    end if;
    -- The worker only claims the pending item. Never begin a send or call a provider.
    perform set_config('request.jwt.claims','{}',true);
    perform set_config('request.jwt.claim.sub','',true);
    set local role service_role;
    select * into strict item from public.claim_mission_response();
    if item.id is distinct from queue_id or item.relation_id is distinct from relation
       or item.status is distinct from 'processing' or item.attempts<>1 or item.lock_id is null
       or exists (select from public.claim_mission_response()) then
      raise exception 'Restored outbox event was missing or claimed twice';
    end if;
    finished := true;
    raise exception using errcode='ZQ903',message='Rollback restoration checks';
  exception when sqlstate 'ZQ903' then
    if not finished or sqlerrm<>'Rollback restoration checks' then raise; end if;
  end;
  if current_user is distinct from operator_name or (select count(*) from billing.documents)<>1
     or (select last_value from billing.series where entity_id=issuer) is distinct from 1
     or not exists (select from public.mission_response_outbox
                    where id=queue_id and status='pending' and attempts=0 and lock_id is null)
     or exists (select from public.email_logs) or exists (select from billing.dispatches) then
    raise exception 'Recovery exercise did not roll back';
  end if;
end
$recovery$;
select 'PASS · Roles, invoice, next number, mission links and pending outbox restored' as result;

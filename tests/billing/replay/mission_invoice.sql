-- Disposable loopback database, after replaying both application and billing SQL.
-- Auth claims model three different sessions. No worker, mail provider or calendar.
-- Roll back every exercise, including the outbox, except when the replay harness
-- requests a committed synthetic source for an immediate local backup test.
do $rehearsal$
declare
  operator_name text := current_user;
  keep_fixture boolean := coalesce(current_setting('clementplane.keep_fixture',true),'')='local_restore_source';
  -- Only the isolated phone harness supplies pre-registered GoTrue users.
  phone_users boolean := coalesce(current_setting('clementplane.phone_users',true),'')='local_gotrue';
  of_user uuid := gen_random_uuid();
  trainer_user uuid := gen_random_uuid();
  colleague_user uuid := gen_random_uuid();
  trainer uuid := gen_random_uuid();
  colleague uuid := gen_random_uuid();
  org uuid := gen_random_uuid();
  of_name text := 'Organisme fictif';
  job uuid := gen_random_uuid();
  relation uuid := gen_random_uuid();
  personal uuid := gen_random_uuid();
  issuer uuid := gen_random_uuid();
  other_issuer uuid := gen_random_uuid();
  customer uuid := gen_random_uuid();
  inv uuid := gen_random_uuid();
  command_id uuid;
  today date := (statement_timestamp() at time zone 'Europe/Paris')::date;
  of_session jsonb := jsonb_build_object('sub',of_user,'role','authenticated','aal','aal1');
  trainer_session jsonb := jsonb_build_object('sub',trainer_user,'role','authenticated','aal','aal1');
  colleague_session jsonb := jsonb_build_object('sub',colleague_user,'role','authenticated','aal','aal1');
  source record;
  lines jsonb := '[]';
  links jsonb := '[]';
  draft jsonb;
  saved jsonb;
  issued jsonb;
  frozen jsonb;
  finished boolean := false;
begin
  if current_setting('clementplane.replay',true) is distinct from 'local'
     or inet_server_addr() is distinct from inet '127.0.0.1'
     or inet_client_addr() is distinct from inet '127.0.0.1'
     or current_user <> 'postgres'
     or not exists (select from pg_roles where rolname='fixture_owner' and rolsuper)
     or exists (select from pg_extension where extname in ('pg_net','http','pg_cron'))
     or (not phone_users and exists (select from auth.users))
     or (phone_users and (not keep_fixture or (select count(*) from auth.users)<>2))
     or exists (select from public.missions)
     or exists (select from public.trainer_personal_missions)
     or exists (select from public.calendar_connections)
     or exists (select from public.microsoft_calendar_connections)
     or exists (select from public.mission_response_outbox)
     or exists (select from public.email_logs)
     or exists (select from billing.entities)
     or exists (select from billing.pilot_control) then
    raise exception 'Local empty replay database required';
  end if;
  begin
    if phone_users then
      select id into strict trainer_user from auth.users
        where email='alex-test@example.invalid' and email_confirmed_at is not null;
      select id into strict colleague_user from auth.users
        where email='sam-test@example.invalid' and email_confirmed_at is not null;
      trainer_session := jsonb_set(trainer_session,'{sub}',to_jsonb(trainer_user));
      colleague_session := jsonb_set(colleague_session,'{sub}',to_jsonb(colleague_user));
      insert into auth.users(id,raw_user_meta_data) values (of_user,'{}');
    else
      -- Standard replay does not require the Auth server to be running.
      insert into auth.users(id,raw_user_meta_data)
        values (of_user,'{}'), (trainer_user,'{}'), (colleague_user,'{}');
    end if;
    insert into public.trainers(id,user_id,prenom,nom)
      values (trainer,trainer_user,'Alex','Exemple'), (colleague,colleague_user,'Sam','Exemple');
    insert into public.organizations(id,name,slug) values (org,of_name,'organisme-fictif');
    insert into public.organization_members(organization_id,user_id,role,status)
      values (org,of_user,'owner','active');
    insert into billing.entities(id,kind,siren,legal_name,address,default_terms,terms_days,
        vat_number,print_identity,recovery_notice,discount_notice,penalty_notice)
      select entity,'trainer',siren,'Atelier fictif','Rue fictive','À 30 jours',30,'FR00'||siren,
        jsonb_build_object('status','ei','civil_name',person),'Indemnité fictive','Sans escompte','Taux fictif'
      from (values (issuer,'000000001','Alex Exemple'),(other_issuer,'000000002','Sam Exemple')) t(entity,siren,person);
    insert into billing.memberships(entity_id,entity_kind,user_id,permission)
      values (issuer,'trainer',trainer_user,'owner'), (other_issuer,'trainer',colleague_user,'owner');
    insert into billing.series(entity_id,prefix,last_value,min_digits)
      values (issuer,'QA-',0,4), (other_issuer,'QA-',0,4);
    insert into billing.pilot_control(enabled) values (true);
    insert into billing.pilot_seats(slot,user_id,enabled) values (1,trainer_user,true),(2,colleague_user,true);

    -- Organization creates a two-day assignment and prepares a proposal via the app RPC.
    set local role authenticated;
    perform set_config('request.jwt.claims',of_session::text,true);
    perform set_config('request.jwt.claim.sub',of_user::text,true);
    perform public.add_trainer_to_my_organization(org,trainer);
    insert into public.missions(id,organization_id,formation,lieu,client,ville,code_postal,cout_formateur,prix_vente)
      values (job,org,'Formation SST','Centre fictif','Client final fictif','Chelles','77500',280,900);
    insert into public.mission_dates(mission_id,date) values (job,today-2),(job,today-3);
    insert into public.mission_formateurs(id,mission_id,formateur_id,statut)
      values (relation,job,trainer,'selectionne');
    if public.create_mission_proposal(relation) is null then raise exception 'Missing proposal'; end if;

    -- Accepting an offer reserves the calendar, but does not yet release it for billing.
    perform set_config('request.jwt.claims',trainer_session::text,true);
    perform set_config('request.jwt.claim.sub',trainer_user::text,true);
    if not exists (select from public.get_my_mission_proposals()
                   where mission_formateur_id=relation and status='proposition_envoyee' and offered_fee=280)
       or exists (select from billing_api.mission_options_for_invoice(issuer)) then
      raise exception 'Incorrect proposal or premature billing';
    end if;
    if public.respond_to_my_mission_proposal(relation,'accepte','') is distinct from true then
      raise exception 'Acceptance failed';
    end if;
    if (select count(*) from public.get_my_trainer_commitments_with_mission(today-3,today)
        where mission_id=job and status='option') <> 2
       or exists (select from billing_api.mission_options_for_invoice(issuer)) then
      raise exception 'Accepted option exposed as an assigned mission';
    end if;

    -- A new OF request must not inherit the trainer attribution from the acceptance RPC.
    perform set_config('formaplane.actor_type','',true);
    perform set_config('request.jwt.claims',of_session::text,true);
    perform set_config('request.jwt.claim.sub',of_user::text,true);
    if not exists (select from public.assign_mission_trainer(job,trainer)
                   where id=relation and statut='affecte' and affecte_le is not null) then
      raise exception 'Assignment failed';
    end if;
    update public.missions set statut='affectee' where id=job;
    if not found then raise exception 'Mission status unchanged'; end if;

    -- A trainer enters a private mission for the same payer on a different day.
    perform set_config('request.jwt.claims',trainer_session::text,true);
    perform set_config('request.jwt.claim.sub',trainer_user::text,true);
    insert into public.trainer_personal_missions
        (id,title,formation,client_name,city,postal_code,fee,fee_unit,dates,private_notes)
      values (personal,'Site privé fictif','Atelier incendie',of_name,'Paris','75012',120,'day',
        jsonb_build_array(jsonb_build_object('date',today-1,'heure_debut','09:00','heure_fin','16:00')),
        'PRIVATE_FIXTURE_ONLY');
    if not exists (select from public.get_my_trainer_mission(job)
                   where relation_status='affecte' and jsonb_array_length(dates)=2)
       or (select count(*) from public.get_my_trainer_commitments_with_mission(today-3,today)
           where status='mission' and mission_id in (job,personal)) <> 3 then
      raise exception 'Calendar and assignment disagree';
    end if;

    -- Build each line from the actual projection. Only the trainer fee enters the invoice.
    for source in select * from billing_api.mission_options_for_invoice(issuer) order by day loop
      if source.customer_name is distinct from of_name or source.billing_state is distinct from 'available'
         or to_jsonb(source)::text like '%PRIVATE_FIXTURE_ONLY%' then
        raise exception 'Incorrect payer, availability or private notes';
      end if;
      if source.origin='organization' then
        if source.mission_id is distinct from job or source.organization_id is distinct from org
           or source.price is distinct from 280 or source.final_client is distinct from 'Client final fictif'
           or source.postal_prefix is distinct from '77'
           or source.service_dates is distinct from jsonb_build_array(today-3,today-2) then
          raise exception 'Incorrect organization mission';
        end if;
      elsif source.origin='personal' then
        if source.mission_id is distinct from personal or source.organization_id is not null
           or source.price is distinct from 120 or source.unit is distinct from 'jour'
           or source.postal_prefix is distinct from '75' or source.service_dates is distinct from jsonb_build_array(today-1) then
          raise exception 'Incorrect personal mission';
        end if;
      else
        raise exception 'Unexpected mission source';
      end if;
      lines := lines || jsonb_build_array(jsonb_build_object(
        'label',source.title,'quantity','1','unit',source.unit,'unit_price',source.price::text,
        'regime','standard','vat_rate','20','service_dates',source.service_dates,
        'final_client',source.final_client,'city',source.city,'postal_prefix',source.postal_prefix));
      links := links || jsonb_build_array(jsonb_build_object('origin',source.origin,'id',source.mission_id,
        'allocation','final','line_number',jsonb_array_length(lines)));
    end loop;
    if jsonb_array_length(lines)<>2 then raise exception 'Two billable missions expected'; end if;
    perform billing_api.record_action(issuer,null,gen_random_uuid(),'customer',jsonb_build_object(
      'id',customer,'revision',0,'name',of_name,'address','Rue du test','days','15','terms','À 15 jours'));
    draft := jsonb_build_object('lines',lines,'missions',links,'due_auto',true);
    if billing_api.review_invoice(issuer,customer,'invoice',null,draft) is distinct from '[]'::jsonb then
      raise exception 'Unexpected invoice warnings';
    end if;
    command_id := gen_random_uuid();
    saved := billing_api.save_draft(issuer,inv,command_id,0,customer,'invoice',null,draft);
    if (saved->>'revision')::int is distinct from 1
       or billing_api.save_draft(issuer,inv,command_id,0,customer,'invoice',null,draft) is distinct from saved
       or billing_api.draft_for_mission(issuer,'organization',job) is distinct from inv
       or billing_api.draft_for_mission(issuer,'personal',personal) is distinct from inv
       or billing_api.document(issuer,inv)->>'number' is not null then
      raise exception 'Draft reservation or retry failed';
    end if;
    begin
      perform billing_api.save_draft(issuer,gen_random_uuid(),gen_random_uuid(),0,customer,'invoice',null,draft);
      raise exception 'Duplicate reservation accepted';
    exception when raise_exception then
      if sqlerrm<>'BILLING_MISSION_DRAFT_EXISTS' then raise; end if;
    end;
    command_id := gen_random_uuid();
    issued := billing_api.issue_simulation(issuer,inv,command_id,1);
    frozen := billing_api.document(issuer,inv)->'snapshot';
    if issued->>'number' is distinct from 'QA-0001'
       or billing_api.issue_simulation(issuer,inv,command_id,1) is distinct from issued
       or frozen->'missions' is distinct from links or frozen->'simulation' is distinct from 'true'::jsonb
       or frozen#>>'{buyer,name}' is distinct from of_name or frozen::text like '%PRIVATE_FIXTURE_ONLY%'
       or (frozen#>>'{amounts,net}')::numeric is distinct from 400
       or (frozen#>>'{amounts,gross}')::numeric is distinct from 480
       or (frozen->>'service_start')::date is distinct from today-3
       or (frozen->>'service_date')::date is distinct from today-1
       or (frozen->>'due_date')::date is distinct from (frozen->>'issued_on')::date+15
       or (select count(*) from billing_api.mission_options_for_invoice(issuer) where billing_state='final') <> 2
       or billing_api.draft_for_mission(issuer,'organization',job) is not null
       or billing_api.draft_for_mission(issuer,'personal',personal) is not null
       or billing_api.series_preview(issuer)->>'next_number' is distinct from 'QA-0002' then
      raise exception 'Incorrect final invoice, allocation or number';
    end if;
    begin
      perform billing_api.save_draft(issuer,gen_random_uuid(),gen_random_uuid(),0,customer,'invoice',null,draft);
      raise exception 'Completed mission invoiced twice';
    exception when raise_exception then
      if sqlerrm<>'BILLING_MISSION_UNAVAILABLE' then raise; end if;
    end;

    -- Both trainers are in the pilot. Only the assigned trainer can see either source.
    perform set_config('request.jwt.claims',colleague_session::text,true);
    perform set_config('request.jwt.claim.sub',colleague_user::text,true);
    if (select array_agg(id) from billing_api.my_entities) is distinct from array[other_issuer]
       or exists (select from billing_api.mission_options_for_invoice(other_issuer))
       or exists (select from billing_api.mission_options_for_invoice(issuer))
       or exists (select from billing_api.invoice_list)
       or exists (select from public.trainer_personal_missions)
       or exists (select from public.get_my_trainer_commitments_with_mission(today-3,today))
       or billing_api.document(issuer,inv) is not null
       or billing_api.series_preview(other_issuer)->>'next_number' is distinct from 'QA-0001' then
      raise exception 'Second trainer visibility mismatch';
    end if;
    begin
      perform public.get_my_trainer_mission(job);
      raise exception 'Assignment disclosed to another trainer';
    exception when raise_exception then
      if sqlerrm<>'MISSION_ACCESS_DENIED' then raise; end if;
    end;
    perform set_config('request.jwt.claims',of_session::text,true);
    perform set_config('request.jwt.claim.sub',of_user::text,true);
    if not exists(select from public.mission_formateurs where id=relation and statut='affecte')
       or exists (select from public.trainer_personal_missions)
       or exists (select from billing_api.invoice_list) or billing_api.document(issuer,inv) is not null then
      raise exception 'Incorrect organization visibility';
    end if;

    -- No email address, provider or attempt. The outbox event is for the local worker test only.
    perform set_config('role',operator_name,true);
    if not exists (select from public.mission_trainer_history where mission_id=job and action='accepted'
                   and actor_user_id=trainer_user and actor_type='trainer')
       or not exists (select from public.mission_trainer_history where mission_id=job and action='assigned'
                      and actor_user_id=of_user and actor_type='organization')
       or (select count(*) from public.mission_response_outbox)<>1
       or not exists (select from public.mission_response_outbox where relation_id=relation and response='accepte'
                      and status='pending' and attempts=0)
       or exists(select from public.email_logs) or exists(select from billing.dispatches)
       or (select count(*) from billing.archives where document_id=inv and format='snapshot-json-v1')<>1 then
      raise exception 'History, notification or archive mismatch';
    end if;
    if keep_fixture then
      return;
    end if;
    finished := true;
    raise exception using errcode='ZQ902',message='Rollback local rehearsal';
  exception when sqlstate 'ZQ902' then
    if not finished or sqlerrm<>'Rollback local rehearsal' then raise; end if;
  end;
  if current_user is distinct from operator_name or exists (select from auth.users)
     or exists (select from public.missions) or exists (select from public.trainer_personal_missions)
     or exists (select from public.mission_response_outbox) or exists (select from public.email_logs)
     or exists (select from billing.entities) or exists (select from billing.documents)
     or exists (select from billing.pilot_seats) then
    raise exception 'Local rehearsal left records behind';
  end if;
end
$rehearsal$;
select case when current_setting('clementplane.keep_fixture',true)='local_restore_source'
  then 'PASS · Synthetic backup source ready on loopback'
  else 'PASS · OF assignment, personal mission, one invoice, no duplicate, isolated sessions, rollback'
end as result;

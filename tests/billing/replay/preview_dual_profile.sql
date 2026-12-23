-- Only on an independently verified empty test branch or a disposable local equivalent.
-- Simulated claims and documents are rolled back before the result is returned.
do $double_profile$
declare
  u uuid[]:=array[gen_random_uuid(),gen_random_uuid()];
  t uuid[]:=array[gen_random_uuid(),gen_random_uuid()];
  e uuid[]:=array[gen_random_uuid(),gen_random_uuid()];
  doc uuid:=gen_random_uuid(); client uuid:=gen_random_uuid(); org uuid:=gen_random_uuid();
  who uuid; own uuid; other uuid; i int; phase int; wanted boolean; active int;
  finished boolean:=false; draft jsonb; issued jsonb; first_snapshot jsonb; nxt text;
begin
  set local search_path=pg_catalog;
  set local lock_timeout='3s';
  set local jit=off;
  if current_user<>'postgres' or current_database()<>'postgres'
     or not exists(select from pg_roles where rolname=current_user and rolbypassrls and not rolsuper)
     or not pg_try_advisory_xact_lock(153084372,22122026)
     or exists(select from pg_class where relnamespace='public'::regnamespace)
     or exists(select from pg_extension where extname in ('pg_cron','http'))
     or exists(select from auth.users) or exists(select from auth.sessions)
     or exists(select from auth.identities) or exists(select from cp_rehearsal.profiles)
     or exists(select from billing.pilot_control) or exists(select from billing.entities)
     or exists(select from cp_rehearsal.support_requests) or exists(select from cp_rehearsal.mission_trainer_history)
     or exists(select from cp_rehearsal.trainers) or exists(select from cp_rehearsal.organizations)
     or exists(select from cp_rehearsal.missions) or exists(select from cp_rehearsal.email_logs)
     or (select count(*) from pg_class where relnamespace='cp_rehearsal'::regnamespace
         and relkind='r' and relrowsecurity)<>44
     or (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal)<>2
  then raise exception 'Empty isolated target required'; end if;

  if exists(select from billing.documents) or exists(select from billing.dispatches)
      or exists(select from billing.pilot_seats) or exists(select from storage.objects)
      then raise exception 'Unexpected trial data'; end if;
  set local row_security=on;
  begin
    insert into auth.users(id,raw_user_meta_data) values(u[1],'{}'),(u[2],'{}');
    insert into cp_rehearsal.trainers(id,user_id,prenom,nom)
      values(t[1],u[1],'Alex','Exemple'),(t[2],u[2],'Sam','Exemple');
    insert into cp_rehearsal.organizations(id,name,slug) values(org,'Organisme fictif','test-double-profil');
    insert into cp_rehearsal.organization_members(organization_id,user_id,role,status)
      values(org,u[2],'owner','active');
    insert into cp_rehearsal.organization_trainers(organization_id,trainer_id) values(org,t[1]);
    insert into billing.entities(id,kind,siren,legal_name,address,default_terms,terms_days,
        vat_number,print_identity,recovery_notice,discount_notice,penalty_notice)
      select entity,'trainer',siren,'Atelier fictif','Rue fictive','À 30 jours',30,'FR00'||siren,
        jsonb_build_object('status','ei','civil_name',person),'Indemnité fictive','Sans escompte','Taux fictif'
      from (values (e[1],'000000001','Alex Exemple'),(e[2],'000000002','Sam Exemple')) v(entity,siren,person);
    insert into billing.entities(id,kind,siren,legal_name,address,default_terms,terms_days)
      values(org,'organization','000000003','Organisme fictif','Rue fictive','À 30 jours',30);
    insert into billing.memberships(entity_id,entity_kind,user_id,permission)
      values(e[1],'trainer',u[1],'owner'),(e[2],'trainer',u[2],'owner'),(org,'organization',u[2],'owner');
    insert into billing.series(entity_id,prefix,last_value,min_digits) values(e[1],'QA-',0,4),(e[2],'QA-',0,4);
    insert into billing.pilot_control(enabled) values(true);
    insert into billing.pilot_seats(slot,user_id,enabled) values(1,u[1],true),(2,u[2],false);
    for phase in 1..5 loop
      if phase=2 then update billing.pilot_seats set enabled=true where slot=2;
      elsif phase=3 then update billing.pilot_seats set enabled=false where slot=2;
      elsif phase=4 then update billing.pilot_control set enabled=false;
      elsif phase=5 then update billing.pilot_control set enabled=true;
      end if;
      for i in 1..2 loop
        who:=u[i]; own:=e[i]; other:=e[3-i]; wanted:=phase<>4 and (i=1 or phase=2);
        active:=case when wanted then 1 else 0 end;
        set local role authenticated;
        perform set_config('request.jwt.claims',jsonb_build_object('sub',who,'role','authenticated','aal','aal1')::text,true);
        perform set_config('request.jwt.claim.sub',who::text,true);
        if cp_rehearsal.uid() is distinct from who
          or (select count(*) from billing_api.pilot_access)<>active
          or (select count(*) from billing_api.my_entities)<>active
          or (select count(*) from billing_api.settings)<>active
          or (wanted and not exists(select from billing_api.pilot_access p where p.account_id=who
              and p.trainer_id=t[i] and p.entity_id=own and p.permission='owner'))
          or billing.permitted(own,true) is distinct from wanted
          or billing.permitted(own,false) is distinct from wanted
          or billing.permitted(other,true) or billing.permitted(other,false)
          or billing.permitted(org,true) or billing.permitted(org,false)
          then raise exception 'Access mismatch, phase % account %',phase,i; end if;
        if i=2 and (not exists(select from cp_rehearsal.trainers where id=t[1])
          or not exists(select from cp_rehearsal.organization_members where organization_id=org
                     and user_id=who and role='owner' and status='active'))
          then raise exception 'OF interrupted'; end if;
        if phase=1 and i=1 then
          perform billing_api.record_action(own,null,gen_random_uuid(),'customer',jsonb_build_object(
            'id',client,'revision',0,'name','Organisme fictif','address','Rue du test','days','15','terms','À 15 jours'));
          draft:=jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('label','Essai facturation',
              'quantity','1','unit','jour','unit_price','400','regime','standard','vat_rate','20',
              'service_dates',jsonb_build_array(current_date-2))),'missions','[]'::jsonb,'due_auto',true);
          perform billing_api.save_draft(own,doc,gen_random_uuid(),0,client,'invoice',null,draft);
          issued:=billing_api.issue_simulation(own,doc,gen_random_uuid(),1);
          first_snapshot:=billing_api.document(own,doc)->'snapshot';
          if issued->>'number' is distinct from 'QA-0001' or first_snapshot->>'simulation' is distinct from 'true'
            or (first_snapshot#>>'{amounts,gross}')::numeric is distinct from 480
            then raise exception 'Unexpected simulated document'; end if;
        end if;
        if (select count(*) from billing_api.invoice_list)<>(case when i=1 then active else 0 end)
          or (billing_api.document(e[1],doc)->'snapshot') is distinct from
            (case when i=1 and wanted then first_snapshot else null::jsonb end)
          then raise exception 'Invoice visibility mismatch, phase % account %',phase,i; end if;
        if wanted then
          nxt:=case when i=1 then 'QA-0002' else 'QA-0001' end;
          if billing_api.series_preview(own)->>'next_number' is distinct from nxt then raise exception 'Series error'; end if;
        end if;
        begin
          perform billing_api.series_preview(other);
          raise exception 'Cross-company access';
        exception when insufficient_privilege then
          if sqlerrm<>'BILLING_SERIES_ACCESS' then raise; end if;
        end;
        reset role;
      end loop;
    end loop;
    if exists(select from cp_rehearsal.email_logs) or exists(select from billing.dispatches)
       or exists(select from auth.sessions) or exists(select from storage.objects)
       or (select count(*) from billing.documents)<>1 then raise exception 'Unexpected side effect'; end if;
    finished:=true;
    raise sqlstate 'PZ007' using message='Undo fixtures';
  exception when sqlstate 'PZ007' then if not finished then raise; end if;
  end;
  if current_user<>'postgres' or exists(select from auth.users) or exists(select from billing.documents)
      or exists(select from cp_rehearsal.organizations) or exists(select from cp_rehearsal.trainers)
      or exists(select from billing.entities) or exists(select from billing.pilot_seats)
      or exists(select from billing.pilot_control) then raise exception 'Residual trial data'; end if;
  perform set_config('clementplane.qa_result','dual-profile-ok',true);
end $double_profile$;
select current_setting('clementplane.qa_result') as result;

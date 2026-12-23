-- Only on a verified, empty, disposable development branch or its local equivalent.
-- All synthetic rows are rolled back before returning the timings.
do $qa_measure$
declare
  alex uuid:=gen_random_uuid(); sam uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid();
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  office uuid:=gen_random_uuid(); job uuid:=gen_random_uuid();
  who uuid; n int; expected int; i int; label text; query_text text; plan json;
  samples numeric[]; summary jsonb:='{}'; done boolean:=false;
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
  begin
    insert into auth.users(id,raw_user_meta_data) values (alex,'{}'),(sam,'{}'),(manager,'{}');
    insert into cp_rehearsal.platform_admins(user_id) values(manager);
    insert into cp_rehearsal.trainers(id,user_id,prenom,nom)
      values(a,alex,'Alex','Exemple'),(b,sam,'Sam','Exemple');
    insert into cp_rehearsal.organizations(id,name,slug) values(office,'Fictif','essai-volume');
    insert into cp_rehearsal.missions(id,organization_id,lieu) values(job,office,'Essai');
    insert into cp_rehearsal.support_requests
      (requester_user_id,requester_email,audience,category,category_key,requester_profile,message)
      select case when k%50=0 then alex else sam end,'essai@example.invalid','trainer',
             'Compte','account_question','trainer','Question fictive' from generate_series(1,20000) k;
    insert into cp_rehearsal.mission_trainer_history(mission_id,trainer_id,action,actor_type)
      select job,case when k%50=0 then a else b end,'assigned','system' from generate_series(1,20000) k;
    analyze cp_rehearsal.support_requests;
    analyze cp_rehearsal.mission_trainer_history;
    set local role authenticated;
    foreach label in array array['support_requests','mission_trainer_history'] loop
      query_text:=format('select count(*) from cp_rehearsal.%I',label);
      foreach who in array array[sam,manager,alex] loop
        perform set_config('request.jwt.claims',jsonb_build_object('sub',who,'role','authenticated')::text,true);
        perform set_config('request.jwt.claim.sub',who::text,true);
        execute query_text into strict n;
        expected:=case when who=alex then 400 when who=sam then 19600
                       when label='support_requests' then 20000 else 0 end;
        if n is distinct from expected then raise exception 'Unexpected scope on %',label; end if;
      end loop;
      -- The previous loop ends with Alex's warm-up read. Measure his next seven reads.
      samples:='{}';
      for i in 1..7 loop
        execute 'explain (analyze, buffers, timing off, format json) '||query_text into strict plan;
        samples:=array_append(samples,(plan->0->>'Execution Time')::numeric);
      end loop;
      summary:=summary||jsonb_build_object(label,jsonb_build_object('visible',n,
           'ms',(select percentile_disc(0.5) within group (order by ms) from unnest(samples) ms)));
    end loop;
    done:=true;
    raise sqlstate 'PZ007' using message='Roll back rehearsal';
  exception when sqlstate 'PZ007' then
    if not done then raise; end if;
  end;
  if current_user<>'postgres' or exists(select from auth.users) or exists(select from cp_rehearsal.profiles)
     or exists(select from cp_rehearsal.support_requests) or exists(select from cp_rehearsal.mission_trainer_history)
     or exists(select from cp_rehearsal.missions) or exists(select from cp_rehearsal.trainers)
     or exists(select from cp_rehearsal.platform_admins) or exists(select from cp_rehearsal.email_logs)
     or exists(select from cp_rehearsal.organizations) or exists(select from billing.pilot_control)
  then raise exception 'Unexpected residual trial data'; end if;
  perform set_config('clementplane.qa_readings',summary::text,true);
end $qa_measure$;
select current_setting('clementplane.qa_readings')::jsonb as readings;

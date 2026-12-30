-- Only for an empty, disposable development branch. Keep outside automatic migrations.
-- A single statement means even a failure in the final checks rolls back the DDL.
do $cp_install$
begin
  set local search_path=pg_catalog;
  set local lock_timeout='3s';
  set local timezone='UTC';
  set local standard_conforming_strings=on;
  if not pg_try_advisory_xact_lock(153084372, 22122026)
     or current_user <> 'postgres' or current_database() <> 'postgres'
     or not exists(select from pg_roles where rolname=current_user and rolbypassrls and not rolsuper)
     or current_setting('server_version_num')::integer / 10000 <> 17
     or not exists(select from pg_extension where extname='pgcrypto' and extnamespace='extensions'::regnamespace)
     or exists(select from pg_extension where extname in ('pg_cron','http'))
     or not has_table_privilege('auth.users','references')
     or not has_table_privilege('auth.users','trigger') then
    raise exception 'Unexpected rehearsal environment';
  end if;
  if exists(select from pg_namespace where nspname in
        ('cp_rehearsal','cp_recovery','billing','billing_api','activity_private','calendar_private',
         'dossier','email_delivery_private','microsoft_calendar_private','notification_private'))
     or exists(select from pg_roles where rolname in
        ('dossier_runtime','clementplane_dossier_service','billing_writer','billing_report_worker','billing_pdf_worker','billing_evidence_worker'))
     or exists(select from pg_class where relnamespace='public'::regnamespace)
     or exists(select from pg_proc where pronamespace='public'::regnamespace)
     or exists(select from pg_type where typnamespace='public'::regnamespace)
     or exists(select from auth.users) or exists(select from auth.sessions) or exists(select from auth.identities)
     or exists(select from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal) then
    raise exception 'Empty rehearsal required';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    if exists(select from supabase_migrations.schema_migrations where version is distinct from '20260716180000')
       or (select count(*) from supabase_migrations.schema_migrations)>1 then
      raise exception 'Unexpected migration history';
    end if;
  end if;
  if exists(select from pg_extension where extname='pg_net') then
    if exists(select from net.http_request_queue) then raise exception 'Network queue not empty'; end if;
  end if;
  if to_regclass('storage.objects') is not null or to_regclass('storage.buckets') is not null then
    if exists(select from storage.objects) or exists(select from storage.buckets) then
      raise exception 'Storage not empty';
    end if;
  end if;

  create schema cp_rehearsal;
  revoke all on schema cp_rehearsal from public,anon,authenticated,service_role;
  grant usage on schema cp_rehearsal to authenticated,service_role;
  create role dossier_runtime nologin noinherit;
  create role clementplane_dossier_service nologin inherit;
  grant dossier_runtime to clementplane_dossier_service;

  execute $cp_package$
-- INSERT REVIEWED DDL HERE
$cp_package$;

  set local search_path=pg_catalog;
  if (select count(*) from pg_class where relnamespace='cp_rehearsal'::regnamespace
         and relkind='r' and relrowsecurity)<>44
     or (select count(*) from pg_class where relnamespace='billing'::regnamespace
         and relkind='r' and relrowsecurity)<>34
     or (select count(*) from pg_class where relnamespace='dossier'::regnamespace and relkind='r')<>12
     or (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal and tgenabled='O')<>2
     or (select array_agg(case when t.tgenabled='O' then pg_get_triggerdef(t.oid) end
                          order by pg_get_triggerdef(t.oid) collate "C")
           from pg_trigger t join pg_class c on t.tgrelid=c.oid
          where not t.tgisinternal and (t.tgrelid='auth.users'::regclass
                or c.relnamespace in ('cp_rehearsal'::regnamespace,'email_delivery_private'::regnamespace)))
        is distinct from array[/* REVIEWED TRIGGER DEFINITIONS */]::text[]
     or exists(select from pg_class where relnamespace in ('billing'::regnamespace,'cp_rehearsal'::regnamespace,'email_delivery_private'::regnamespace)
         and relkind in ('r','p') and not relrowsecurity)
     or (select count(*) from pg_class where relnamespace='email_delivery_private'::regnamespace
         and relkind='r' and relrowsecurity)<>5
     or exists(select from pg_roles r where r.rolname in ('anon','authenticated')
         and (has_schema_privilege(r.oid,'email_delivery_private','USAGE')
           or has_schema_privilege(r.oid,'email_delivery_private','CREATE')))
     or exists(select from pg_class c cross join pg_roles r
         where c.relnamespace='email_delivery_private'::regnamespace and c.relkind='r'
           and r.rolname in ('anon','authenticated')
           and (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
             or has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
     or exists(select from pg_roles r cross join (values
         ('cp_rehearsal.reserve_email_delivery(uuid,text,text,text)'),
         ('cp_rehearsal.finish_email_delivery(uuid,text,text)'),
         ('cp_rehearsal.record_email_provider_event(uuid,text,timestamptz,text)'),
         ('cp_rehearsal.purge_email_delivery_history()'),
         ('cp_rehearsal.merge_email_delivery_metadata(uuid,jsonb)')) f(signature)
         where (r.rolname in ('anon','authenticated') and has_function_privilege(r.oid,f.signature,'EXECUTE'))
            or (r.rolname='service_role' and not has_function_privilege(r.oid,f.signature,'EXECUTE')))
     or exists(select from pg_class where relnamespace='public'::regnamespace)
     or has_schema_privilege('anon','cp_rehearsal','usage') or has_schema_privilege('anon','billing_api','usage')
     or has_schema_privilege('anon','billing','usage') or has_schema_privilege('service_role','billing','usage')
     or has_table_privilege('authenticated','cp_rehearsal.feature_announcements','insert')
     or has_function_privilege('authenticated','cp_rehearsal.calendar_claim()','execute')
     or exists(select from pg_roles where rolname='billing_evidence_worker'
               and (rolcanlogin or rolbypassrls or rolsuper or rolcreaterole or rolcreatedb))
     or not has_function_privilege('billing_evidence_worker',
               'billing.store_evidence(uuid,uuid,uuid,text,text,text)','execute')
     or has_any_column_privilege('billing_evidence_worker','billing.evidence','select')
     or exists(select from pg_roles where rolname in ('authenticated','anon','service_role') and
              (pg_has_role(oid,'billing_evidence_worker','member')
               or has_function_privilege(oid,'billing.store_evidence(uuid,uuid,uuid,text,text,text)','execute')
               or has_function_privilege(oid,'billing_api.store_evidence(uuid,uuid,uuid,text,text,text)','execute')))
     or pg_has_role(current_user,'billing_writer','set')
     -- BEGIN EXPECTED EMPTY RECORDS
     or (select jsonb_agg(jsonb_build_array(stream,paused,hourly_limit,daily_limit) order by stream)
           from email_delivery_private.controls) is distinct from
          '[["billing",true,100,1000],["billing_reminders",true,100,1000],["essential",false,1000,10000],["news",true,100,1000]]'::jsonb
     or exists(select from email_delivery_private.controls where updated_by is not null)
     or exists(select from auth.users) or exists(select from auth.sessions) or exists(select from auth.identities)
     or exists(select from cp_rehearsal.organizations) or exists(select from cp_rehearsal.profiles)
     or exists(select from cp_rehearsal.missions) or exists(select from cp_rehearsal.email_logs)
     or exists(select from cp_rehearsal.mission_response_outbox)
     or exists(select from billing.entities) or exists(select from billing.documents)
     or exists(select from billing.pilot_control) or exists(select from billing.pilot_seats)
     or exists(select from email_delivery_private.attempts) or exists(select from email_delivery_private.events)
     or exists(select from email_delivery_private.suppressions) or exists(select from email_delivery_private.control_history)
     -- END EXPECTED EMPTY RECORDS
     or exists(select from billing.dispatches)
     or (select count(*) from cp_rehearsal.competency_catalog)<>2
     or (select count(*) from cp_rehearsal.equipment_catalog)<>4
     or (select count(*) from cp_rehearsal.support_request_categories)<>6 then
    raise exception 'Invalid rehearsal installation';
  end if;
end $cp_install$;

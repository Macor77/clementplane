-- Only for the disposable, previously verified three-actor QA-0001 fixture.
-- This definition and its call must use the SAME transaction and session.
-- Restricted to the loopback database built by test_replay on PostgreSQL 17.
-- The archive text must travel unchanged. Never convert it to native floats.
create or replace function pg_temp.qa_billing(mode text, body text default null, expected text default null)
returns jsonb language plpgsql security invoker
set search_path = pg_catalog
set timezone = 'UTC'
set datestyle = 'ISO, YMD'
set bytea_output = 'hex'
set lock_timeout = '4s'
as $qa$
declare
  -- Parent rows precede children. The simulation flag is inserted last.
  ordered constant text[] := array['entities','memberships','series','access_history','customers',
    'documents','events','actions','archives','mission_postings','report_jobs','pilot_seats','pilot_control'];
  sizes constant jsonb := '{"access_history":4,"actions":1,"archives":1,"customers":1,"documents":1,
    "entities":2,"events":2,"memberships":2,"mission_postings":2,"pilot_control":1,
    "pilot_seats":2,"report_jobs":1,"series":2}';
  -- v050. Pin the 227 names, positions, types, nullability, identity and generated flags.
  -- Review the column inventory below before accepting a new fixture version.
  shape constant text := 'bde8a71c1a7e85f99540d72eaf240500185ccb9ecc1852c6fd413d853c6b01ea';
  marker constant text := 'synthetic_qa_0001';
  effects constant text[] := array['memberships.audit_membership','series.audit_series',
    'archives.queue_issued_pdf','documents.report_issued','actions.report_receipt','documents.reserve_draft_missions'];
  tab text;
  keys text;
  rows_in_table bigint;
  input jsonb;
  observed jsonb;
  block jsonb;
  actors jsonb;
  check_shape text;
  actual text;
  effect text;
  effects_seen text[];
begin
  if current_setting('clementplane.recovery',true) is distinct from marker
      or current_setting('clementplane.replay',true) is distinct from 'local'
      or inet_server_addr() is distinct from inet '127.0.0.1'
      or inet_client_addr() is distinct from inet '127.0.0.1'
      or not exists(select from pg_roles where rolname='fixture_owner' and rolsuper)
      or exists(select from pg_extension where extname in ('pg_net','http','pg_cron'))
      or current_user <> 'postgres' or current_database() <> 'postgres'
      or not exists(select from pg_roles where rolname=current_user and rolbypassrls and not rolsuper)
      or current_setting('server_version_num')::integer / 10000 <> 17
      or mode is null or mode not in ('export','restore')
      or coalesce(current_setting('request.jwt.claim.sub',true),'')<>''
      or coalesce(current_setting('request.jwt.claims',true),'') not in ('','{}') then
    raise exception 'QA_OPERATOR_OR_MARKER';
  end if;
  if (select count(*) from auth.users)<>3
      or exists(select from auth.users where email is not null or phone is not null or encrypted_password is not null)
      or exists(select from auth.sessions)
      or exists(select from auth.identities) then
    raise exception 'QA_ACTORS';
  end if;
  select jsonb_agg(id order by id) into actors from auth.users;
  if (select count(*) from pg_class where relnamespace='billing'::regnamespace and relkind in ('r','p'))<>34
      or exists(select from pg_class where relnamespace='billing'::regnamespace and
          (relkind in ('f','p','S','m') or (relkind='r' and (not relrowsecurity or relowner <> current_user::regrole)))) then
    raise exception 'QA_SCHEMA_OR_OWNERS';
  end if;
  -- Serialize writers in this isolated rehearsal. Never export concurrent mutations.
  for tab in select relname from pg_class where relnamespace='billing'::regnamespace
            and relkind='r' order by relname::text collate "C" loop
    execute format('lock table billing.%I in %s mode',tab,
       case when mode='export' then 'share' else 'access exclusive' end);
  end loop;
  select encode(sha256(convert_to(string_agg(format('%s/%s/%s/%s/%s/%s/%s',
         t.relname, a.attnum, a.attname, pg_catalog.format_type(a.atttypid,a.atttypmod),
         a.attnotnull, a.attidentity, a.attgenerated),
         E'\n' order by t.relname::text collate "C", a.attnum),'UTF8')),'hex') into check_shape
    from pg_catalog.pg_class t join pg_catalog.pg_attribute a on a.attrelid=t.oid
    where t.relnamespace='billing'::regnamespace and t.relkind in ('r','p')
      and a.attnum>0 and not a.attisdropped;
  if check_shape is distinct from shape then raise exception 'QA_COLUMN_DRIFT'; end if;

  if mode='export' then
    if body is not null or expected is not null then raise exception 'QA_EXPORT_ARGS'; end if;
  else
    if expected is null or body is null or expected !~ '^[0-9a-f]{64}$'
        or octet_length(body) not between 1000 and 60000
        or encode(sha256(convert_to(body,'UTF8')),'hex')<>expected then
      raise exception 'QA_DIGEST';
    end if;
    input:=body::jsonb;
    if input::text is distinct from body or input->>'format' is distinct from marker
        or input->>'shape' is distinct from shape or input->'actors' is distinct from actors
        or jsonb_typeof(input->'rows') is distinct from 'object'
        or (input-'format'-'shape'-'actors'-'rows')<>'{}'::jsonb
        or (input->'rows')-ordered<>'{}'::jsonb then
      raise exception 'QA_ENVELOPE_OR_IDENTITIES';
    end if;
    foreach tab in array ordered loop
      if jsonb_typeof(input->'rows'->tab) is distinct from 'array'
          or jsonb_array_length(input->'rows'->tab) is distinct from (sizes->>tab)::integer then
        raise exception 'QA_TABLE_COUNT %', tab;
      end if;
      if exists(select from jsonb_array_elements(input->'rows'->tab) r
                where jsonb_typeof(r) is distinct from 'object'
                   or (select array_agg(k order by k collate "C") from jsonb_object_keys(r) k)
                      is distinct from (select array_agg(attname::text order by attname::text collate "C")
                          from pg_attribute where attrelid=format('billing.%I',tab)::regclass
                            and attnum>0 and not attisdropped)) then
        raise exception 'QA_RECORD_COLUMNS %', tab;
      end if;
    end loop;
  end if;

  -- Both phases check the trigger inventory and every table, including empty ones.
  for phase in 1..(case when mode='restore' then 2 else 1 end) loop
    select array_agg(c.relname||'.'||t.tgname order by t.tgname::text collate "C")
      into effects_seen
      from pg_trigger t join pg_class c on t.tgrelid=c.oid
      where c.relnamespace='billing'::regnamespace and c.relname::text=any(ordered)
        and not t.tgisinternal and t.tgtype & 4=4 and t.tgenabled='O';
    if effects_seen is distinct from effects or exists(
        select from pg_trigger t join pg_class c on t.tgrelid=c.oid
        where c.relnamespace='billing'::regnamespace and t.tgenabled<>'O') then
      raise exception 'QA_TRIGGERS';
    end if;
    for tab in select relname from pg_class where relnamespace='billing'::regnamespace and relkind='r' loop
      execute format('select count(*) from billing.%I',tab) into rows_in_table;
      if mode='restore' and phase=1 then
        if rows_in_table<>0 then raise exception 'QA_NONEMPTY_TARGET'; end if;
      elsif rows_in_table<>coalesce((sizes->>tab)::integer,0) then
        raise exception 'QA_UNEXPECTED_ROWS %',tab;
      end if;
    end loop;
    if mode='restore' and phase=1 then
      -- Only the six named application side effects. Keep FK checks, generated
      -- columns, immutable-history guards and row security intact throughout.
      foreach effect in array effects loop
        execute format('alter table billing.%I disable trigger %I',split_part(effect,'.',1),split_part(effect,'.',2));
      end loop;
      foreach tab in array ordered loop
        select string_agg(quote_ident(attname),',' order by attnum) into keys
          from pg_attribute where attrelid=format('billing.%I',tab)::regclass
            and attnum>0 and not attisdropped and attgenerated='' and attidentity='';
        execute format('insert into billing.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::billing.%1$I,$1)',
                       tab,keys) using input->'rows'->tab;
      end loop;
      foreach effect in array effects loop
        execute format('alter table billing.%I enable trigger %I',split_part(effect,'.',1),split_part(effect,'.',2));
      end loop;
    end if;
  end loop;

  if (select count(*) from billing.entities where siren in ('000000001','000000002')
       and legal_name='Atelier fictif' and address='Rue fictive' and kind='trainer')<>2
      or (select count(*) from billing.memberships where permission='owner')<>2
      or (select count(*) from billing.pilot_seats s join billing.memberships m on m.user_id=s.user_id
         where s.enabled)<>2
      or not exists(select from billing.pilot_control where enabled)
      or not exists(select from billing.customers where legal_name='Organisme fictif' and address='Rue du test'
                    and terms_days=15 and billing_email is null and contacts='[]'::jsonb)
      or not exists(select from billing.documents d
          join billing.entities e on e.id=d.entity_id
          join billing.archives a on a.document_id=d.id and a.entity_id=d.entity_id
          join billing.series s on s.entity_id=d.entity_id
          where e.siren='000000001' and d.kind='invoice' and d.status='issued'
            and d.number='QA-0001' and s.prefix='QA-' and s.last_value=1
            and d.snapshot->'simulation'='true'::jsonb
            and d.snapshot#>>'{buyer,name}'='Organisme fictif'
            and d.snapshot#>>'{seller,name}'='Atelier fictif'
            and (d.snapshot#>>'{amounts,net}')::numeric=400
            and (d.snapshot#>>'{amounts,gross}')::numeric=480
            and (d.snapshot->>'due_date')::date=(d.snapshot->>'issued_on')::date+15
            and a.format='snapshot-json-v1' and convert_from(a.content,'UTF8')::jsonb=d.snapshot
            and sha256(a.content)=a.sha256)
      or (select count(*) from billing.events where action in ('draft_saved','issued_simulation'))<>2
      or (select count(*) from billing.mission_postings where allocation='final')<>2
      or not exists(select from billing.actions where kind='customer' and document_id is null)
      or not exists(select from billing.report_jobs where status='pending' and lease is null and failures=0) then
    raise exception 'QA_FIXTURE_CONTENT';
  end if;
  observed:='{}'::jsonb;
  foreach tab in array ordered loop
    execute format('select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text collate "C") from billing.%I t',tab) into block;
    observed:=observed||jsonb_build_object(tab,block);
  end loop;
  actual:=jsonb_build_object('format',marker,'actors',actors,'shape',shape,'rows',observed)::text;
  if mode='restore' and actual is distinct from body then raise exception 'QA_RESTORE_MISMATCH'; end if;
  return jsonb_build_object('sha256',encode(sha256(convert_to(actual,'UTF8')),'hex'),
         'body',case when mode='export' then actual end,'records',22,'tables',13,'operation',mode);
end;
$qa$;

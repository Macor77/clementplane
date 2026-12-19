begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
create table billing.mission_postings (
  entity_id uuid not null references billing.entities(id), id uuid not null default gen_random_uuid(),
  source_user uuid not null, origin text not null check(origin in ('personal','organization')), mission_id uuid not null,
  allocation text not null check(allocation in ('partial','final','external')), document_id uuid,
  reference text, at timestamptz not null default clock_timestamp(), primary key(entity_id,id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id),
  check((allocation='external')=(document_id is null)),
  unique(entity_id,document_id,origin,mission_id)
);
create unique index billing_mission_final on billing.mission_postings(source_user,origin,mission_id) where allocation in ('external','final');
create index billing_mission_issuer on billing.mission_postings(source_user,origin,mission_id,entity_id);
alter table billing.mission_postings enable row level security;
create policy read_missions on billing.mission_postings for select to authenticated,billing_writer using(billing.permitted(entity_id,false));
create trigger preserve_mission before update or delete on billing.mission_postings for each row execute function billing.guard_history();
revoke all on billing.mission_postings from public,anon,authenticated,service_role;
grant select on billing.mission_postings to authenticated,billing_writer;

-- Only final drafts hold a reservation. The same OF mission can have
-- several assigned trainers, each with a separate choice of issuer.
create table billing.open_missions (
  source_user uuid not null, origin text not null, mission_id uuid not null,
  entity_id uuid not null, document_id uuid not null,
  primary key(source_user,origin,mission_id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id)
);
create index billing_open_document on billing.open_missions(entity_id,document_id);
alter table billing.open_missions enable row level security;
create policy open_mission_read on billing.open_missions for select to authenticated
  using (source_user=auth.uid() and billing.permitted(entity_id,true));
revoke all on billing.open_missions from public,anon,authenticated,service_role;
grant select(entity_id,origin,mission_id,document_id) on billing.open_missions to authenticated;
grant select,insert,delete on billing.open_missions to billing_writer;
create policy open_mission_write on billing.open_missions for all to billing_writer
  using (billing.permitted(entity_id,true))
  with check (source_user=auth.uid() and billing.permitted(entity_id,true));

-- A known external invoice in the same format beyond the confirmed counter
-- needs reconciliation. It can never advance the counter by itself.
create index billing_external_refs on billing.mission_postings(entity_id) where allocation='external';
create function billing.external_series_conflict(p_entity uuid,p_prefix text,p_last bigint,p_digits integer)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from billing.mission_postings m
      cross join lateral (select btrim(m.reference) as ref) r
      cross join lateral (select substring(r.ref from length(p_prefix)+1) as suffix) n
    where m.entity_id=p_entity and m.allocation='external' and starts_with(r.ref,p_prefix)
      and case when n.suffix ~ '^[0-9]{1,15}$' then
        n.suffix::bigint>p_last and r.ref=billing.series_number(p_prefix,n.suffix::bigint,p_digits)
      else false end
  )
$$;
revoke all on function billing.external_series_conflict(uuid,text,bigint,integer)
  from public,anon,authenticated,service_role;
grant execute on function billing.external_series_conflict(uuid,text,bigint,integer) to billing_writer;

-- This read projections needs assignment records that are not general client grants.
-- Keep it private and independent of the OF's visibility into the source mission.
create function billing.sources(p_entity uuid,p_only uuid default null)
returns table(origin text,mission_id uuid,title text,customer_name text,unit text,price numeric,day date,billing_state text)
language sql stable security definer set search_path='' as $$
  with permitted as materialized (
    select public.current_trainer_profile_id() trainer,auth.uid() uid where billing.permitted(p_entity,true)
  ), sources as (
    select 'personal'::text origin,p.id,coalesce(nullif(p.formation,''),p.title) title,p.client_name customer_name,
      case p.fee_unit when 'day' then 'jour' when 'hour' then 'heure' else 'prestation' end unit,p.fee price,
      (select min((v->>'date')::date) from jsonb_array_elements(p.dates) v) as day
    from permitted a join public.trainer_personal_missions p on p.trainer_id=a.trainer and p.owner_user_id=a.uid
    where p.status='confirmed' and (p_only is null or p.id=p_only)
    union all
    select 'organization',m.id,coalesce(nullif(m.formation,''),m.intitule,'Mission'),o.name,'prestation',m.cout_formateur,
      (select min(md.date) from public.mission_dates md where md.mission_id=m.id)
    from permitted a join public.mission_formateurs mf on mf.formateur_id=a.trainer and mf.statut='affecte'
    join public.missions m on m.id=mf.mission_id join public.organizations o on o.id=m.organization_id
    where p_only is null or m.id=p_only
  )
  select s.*,coalesce((select pm.allocation from billing.mission_postings pm where pm.entity_id=p_entity and pm.source_user=auth.uid()
    and pm.origin=s.origin and pm.mission_id=s.id order by (pm.allocation<>'partial') desc,pm.at desc limit 1),'available')
  from sources s
  -- Enforce the binding here as well as on writes, even when the original
  -- issuer is no longer visible to the trainer. Never return the other ID.
  where not exists (select from billing.mission_postings pm where pm.source_user=auth.uid()
           and pm.origin=s.origin and pm.mission_id=s.id and pm.entity_id<>p_entity)
    and not exists (select from billing.open_missions om where om.source_user=auth.uid()
           and om.origin=s.origin and om.mission_id=s.id and om.entity_id<>p_entity);
$$;

create function billing.validate_sources(p_entity uuid,p_sources jsonb,p_post boolean,p_document uuid,p_kind text,
  p_lines jsonb default null) returns void
language plpgsql security definer set search_path='' as $$
declare item jsonb; source record; source_id uuid;
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if jsonb_typeof(p_sources) is distinct from 'array' then raise exception 'BILLING_INVALID_MISSIONS'; end if;
  if jsonb_array_length(p_sources)>100 then raise exception 'BILLING_INVALID_MISSIONS'; end if;
  -- Legacy drafts have no line numbers. Once present, every link must point
  -- to a different line. JSONB equality avoids coercing strings or rounding.
  if exists(select from jsonb_array_elements(p_sources) m where m ? 'line_number') then
    if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'BILLING_INVALID_MISSIONS'; end if;
    if (select count(distinct l.n) from jsonb_array_elements(p_sources) m
        join jsonb_array_elements(p_lines) with ordinality l(item_line,n)
          on m->'line_number'=to_jsonb(l.n)
        where jsonb_typeof(l.item_line)='object') <> jsonb_array_length(p_sources)
      then raise exception 'BILLING_INVALID_MISSIONS'; end if;
  end if;
  if (select count(*)<>count(distinct (v->>'origin',(v->>'id')::uuid)) from jsonb_array_elements(p_sources) v)
    then raise exception 'BILLING_DUPLICATE_MISSION'; end if;
  for item in select value from jsonb_array_elements(p_sources) order by value->>'origin',(value->>'id')::uuid loop
    source_id := (item->>'id')::uuid;
    if source_id is null or coalesce(item->>'allocation','') not in ('partial','final')
      or item - array['origin','id','allocation','line_number'] <> '{}' or p_kind in ('credit','correction')
      or (p_kind='deposit' and item->>'allocation'<>'partial') then raise exception 'BILLING_INVALID_MISSIONS'; end if;
    perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||(item->>'origin')||source_id::text,0));
    select * into source from billing.sources(p_entity,source_id) s where s.origin=item->>'origin';
    if not found or source.billing_state in ('final','external') then raise exception 'BILLING_MISSION_UNAVAILABLE'; end if;
    -- Editing a shared document must not silently switch the original
    -- trainer's OF assignment to a colleague with the same mission.
    if exists (select from billing.open_missions om where om.entity_id=p_entity and om.document_id=p_document
               and om.origin=source.origin and om.mission_id=source_id and om.source_user<>auth.uid())
      then raise exception 'BILLING_MISSION_UNAVAILABLE'; end if;
    if p_post then
      insert into billing.mission_postings(entity_id,source_user,origin,mission_id,allocation,document_id)
        values(p_entity,auth.uid(),source.origin,source_id,item->>'allocation',p_document);
    end if;
  end loop;
end $$;
create function billing.external_mission(p_entity uuid,p_command uuid,p_origin text,p_mission uuid,p_reference text)
returns uuid language plpgsql security definer set search_path='' as $$
declare old billing.mission_postings%rowtype; state text;
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_command is null or p_mission is null or p_origin is null or p_origin not in ('personal','organization')
     or coalesce(length(btrim(p_reference)),0) not between 1 and 200 then raise exception 'BILLING_REFERENCE_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_origin||p_mission::text,0));
  select * into old from billing.mission_postings where entity_id=p_entity and id=p_command;
  if found then
    if (old.source_user,old.origin,old.mission_id,old.reference,old.allocation) is distinct from
       (auth.uid(),p_origin,p_mission,p_reference,'external'::text) then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
    return p_command;
  end if;
  select s.billing_state into state from billing.sources(p_entity,p_mission) s where s.origin=p_origin;
  if not found or state in ('external','final') then raise exception 'BILLING_MISSION_UNAVAILABLE'; end if;
  -- Same ordering as issue_simulation: lock the mission first, then its series.
  perform 1 from billing.series where entity_id=p_entity for update;
  if exists(select from billing.documents where entity_id=p_entity and number=btrim(p_reference)) then
    raise exception 'BILLING_REFERENCE_ALREADY_ISSUED';
  end if;
  insert into billing.mission_postings(entity_id,id,source_user,origin,mission_id,allocation,reference)
    values(p_entity,p_command,auth.uid(),p_origin,p_mission,'external',p_reference);
  return p_command;
end $$;
create function billing_api.mission_options(p_entity uuid,p_only uuid default null)
returns table(origin text,mission_id uuid,title text,customer_name text,unit text,price numeric,day date,billing_state text)
language sql stable security invoker set search_path='' as $$select * from billing.sources(p_entity,p_only)$$;
create function billing_api.mark_external(p_entity uuid,p_command uuid,p_origin text,p_mission uuid,p_reference text)
returns uuid language sql security invoker set search_path='' as $$select billing.external_mission(p_entity,p_command,p_origin,p_mission,p_reference)$$;
revoke all on function billing.sources(uuid,uuid),billing.validate_sources(uuid,jsonb,boolean,uuid,text,jsonb),
  billing.external_mission(uuid,uuid,text,uuid,text),billing_api.mission_options(uuid,uuid),billing_api.mark_external(uuid,uuid,text,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function billing.sources(uuid,uuid),billing.external_mission(uuid,uuid,text,uuid,text),
  billing_api.mission_options(uuid,uuid),billing_api.mark_external(uuid,uuid,text,uuid,text) to authenticated;
grant execute on function billing.validate_sources(uuid,jsonb,boolean,uuid,text,jsonb) to billing_writer;
commit;

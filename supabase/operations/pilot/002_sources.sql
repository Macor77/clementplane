-- Installed inside the pilot transaction, after the access gates and documents.
-- Reservations live exclusively in the pilot. The assignments and the OF's
-- records are read only. Two trainers assigned to the same session stay independent.
create table trainer_billing.draft_sources (
  entity_id uuid not null,
  document_id uuid not null,
  source_user uuid not null,
  trainer_id uuid not null,
  origin text not null check (origin in ('personal','organization')),
  mission_id uuid not null,
  allocation text not null check (allocation in ('partial','final')),
  primary key (entity_id,document_id,origin,mission_id),
  foreign key (entity_id,document_id) references trainer_billing.documents(entity_id,id)
    on delete cascade
);
-- The final reservation is unique even across issuers and concurrent sessions.
create unique index trainer_billing_one_final_draft
  on trainer_billing.draft_sources(trainer_id,origin,mission_id) where allocation='final';
create index trainer_billing_source_issuer
  on trainer_billing.draft_sources(trainer_id,origin,mission_id,entity_id);
alter table trainer_billing.draft_sources enable row level security;
revoke all on trainer_billing.draft_sources from public,anon,authenticated,service_role;
grant select,insert,delete on trainer_billing.draft_sources to trainer_billing_writer;
create policy manage_own_draft_sources on trainer_billing.draft_sources for all to trainer_billing_writer
  using (source_user=(select trainer_billing.uid()) and trainer_billing.permitted(entity_id,true))
  with check (source_user=(select trainer_billing.uid()) and trainer_billing.permitted(entity_id,true));

-- Only this projection needs to read assignment tables not granted to the
-- billing writer. Never expose the organization's contacts, notes or other trainers.
-- The same gate and projection are used for listing, direct links and saving.
create function trainer_billing.source_rows(p_entity uuid,p_only uuid[])
returns table(origin text,mission_id uuid,title text,customer_name text,unit text,price numeric,
  day date,billing_state text,last_day date,service_dates jsonb,final_client text,city text,
  postal_prefix text,organization_id uuid)
language sql stable security definer set search_path='' as $$
  with actor as materialized (
    select g.account_id,g.trainer_id from trainer_billing.access_grants() g
    where g.entity_id=p_entity and g.permission in ('owner','editor')
      and g.account_id=(select trainer_billing.uid())
  ), candidates as (
    select a.trainer_id,'personal'::text as origin,p.id as mission_id,
      coalesce(nullif(p.formation,''),p.title) as title,p.client_name as customer_name,
      case p.fee_unit when 'day' then 'jour' when 'hour' then 'heure' else 'prestation' end as unit,
      p.fee as price,p.dates,p.title as final_client,p.city,p.postal_code,null::uuid as organization_id
    from actor a join public.trainer_personal_missions p
      on p.trainer_id=a.trainer_id and p.owner_user_id=a.account_id
    where p.status='confirmed' and (p_only is null or p.id=any(p_only))
    union all
    select a.trainer_id,'organization',m.id,coalesce(nullif(m.formation,''),m.intitule,'Mission'),
      o.name,'prestation',m.cout_formateur,null::jsonb,m.client,m.ville,m.code_postal,m.organization_id
    from actor a join public.mission_formateurs mf on mf.formateur_id=a.trainer_id and mf.statut='affecte'
    join public.missions m on m.id=mf.mission_id
    join public.organizations o on o.id=m.organization_id
    where m.statut<>'annulee' and (p_only is null or m.id=any(p_only))
  )
  select s.origin,s.mission_id,s.title,s.customer_name,s.unit,s.price,
    d.first_day,'available'::text,d.last_day,coalesce(d.days,'[]'::jsonb),s.final_client,s.city,
    substring(btrim(s.postal_code) from '^[0-9]{2}'),s.organization_id
  from candidates s
  cross join lateral (
    select min(dt) as first_day,max(dt) as last_day,
      jsonb_agg(distinct dt order by dt) filter(where dt is not null) as days
    from (
      select (v->>'date')::date as dt from jsonb_array_elements(s.dates) v
      union all
      select md.date from public.mission_dates md
      where s.origin='organization' and md.mission_id=s.mission_id
    ) t
  ) d
  where not exists (
    select from trainer_billing.draft_sources r
    where r.trainer_id=s.trainer_id and r.origin=s.origin and r.mission_id=s.mission_id
      and (r.entity_id<>p_entity or (r.allocation='final' and
            trainer_billing.is_issued(r.entity_id,r.document_id)))
  )
$$;

create function trainer_billing.mission_options_for_invoice(p_entity uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.day desc nulls last,s.origin,s.mission_id),'[]'::jsonb)
  from trainer_billing.source_rows(p_entity,null) s
$$;

create function trainer_billing.draft_for_mission(p_entity uuid,p_origin text,p_mission uuid)
returns uuid language sql stable security invoker set search_path='' as $$
  select r.document_id from trainer_billing.draft_sources r
  join trainer_billing.source_rows(p_entity,array[p_mission]) s
    on s.origin=r.origin and s.mission_id=r.mission_id
  where r.entity_id=p_entity and r.source_user=(select trainer_billing.uid())
    and r.trainer_id=(select g.trainer_id from trainer_billing.access_grants() g
                      where g.entity_id=p_entity and g.account_id=trainer_billing.uid())
    and r.origin=p_origin and r.mission_id=p_mission and r.allocation='final'
$$;

create function trainer_billing.check_sources(p_entity uuid,p_document uuid,p_content jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare
  v_trainer uuid;
  v_links jsonb:=coalesce(p_content->'missions','[]'::jsonb);
  v_lines jsonb:=p_content->'lines';
  v_count int;
  v_matches int;
  v_organizations int;
  v_customers int;
begin
  select g.trainer_id into v_trainer from trainer_billing.access_grants() g
    where g.account_id=trainer_billing.uid() and g.entity_id=p_entity and g.permission in ('owner','editor');
  if v_trainer is null then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_document is null or jsonb_typeof(p_content) is distinct from 'object'
     or jsonb_typeof(v_links) is distinct from 'array' then
    raise exception 'BILLING_INVALID_MISSIONS';
  end if;
  v_count:=jsonb_array_length(v_links);
  if v_count=0 then return; end if;
  if v_count>100 or jsonb_typeof(v_lines) is distinct from 'array'
     or exists (select from jsonb_array_elements(v_links) x where jsonb_typeof(x)<>'object') then
    raise exception 'BILLING_INVALID_MISSIONS';
  end if;
  if exists (
    select from jsonb_array_elements(v_links) x
    where x - array['origin','id','allocation','line_number']<>'{}'::jsonb
      or coalesce(x->>'origin','') not in ('personal','organization')
      or coalesce(x->>'allocation','') not in ('final','partial')
      or coalesce(x->>'id','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
  ) then raise exception 'BILLING_INVALID_MISSIONS'; end if;
  -- Match JSON numbers directly. Strings, non-integers and two links to the
  -- same line must all fail before any reservation is changed.
  if (select count(distinct l.n) from jsonb_array_elements(v_links) x
      join jsonb_array_elements(v_lines) with ordinality l(item,n)
        on x->'line_number'=to_jsonb(l.n) and jsonb_typeof(l.item)='object')<>v_count
     or (select count(distinct (x->>'origin',x->>'id')) from jsonb_array_elements(v_links) x)<>v_count
    then raise exception 'BILLING_INVALID_MISSIONS'; end if;

  -- Same transaction lock as the command dispatcher, including across issuers.
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||v_trainer::text,0));
  select count(*),count(distinct s.organization_id),
    count(distinct nullif(lower(btrim(regexp_replace(s.customer_name,'[[:space:]]+',' ','g'))),''))
  into v_matches,v_organizations,v_customers
  from trainer_billing.source_rows(p_entity,
    array(select (x->>'id')::uuid from jsonb_array_elements(v_links) x)) s
  join jsonb_array_elements(v_links) j on j->>'origin'=s.origin and (j->>'id')::uuid=s.mission_id;
  if v_matches<>v_count then raise exception 'BILLING_MISSION_UNAVAILABLE'; end if;
  if v_organizations>1 or v_customers>1 then raise exception 'BILLING_INVALID_MISSIONS'; end if;
  if exists (
    select from jsonb_array_elements(v_links) x
    join trainer_billing.draft_sources r on r.trainer_id=v_trainer
      and r.origin=x->>'origin' and r.mission_id=(x->>'id')::uuid
    where r.entity_id=p_entity and r.document_id<>p_document
      and r.allocation='final' and x->>'allocation'='final'
  ) then raise exception 'BILLING_MISSION_DRAFT_EXISTS'; end if;
end $$;

-- This trigger participates in the draft transaction. A conflict therefore
-- rolls back the edit and preserves the previous document and its reservations.
create function trainer_billing.reserve_sources()
returns trigger language plpgsql security invoker set search_path='' as $$
declare v_trainer uuid;
begin
  -- Leave a manual draft with no source on either side to the normal edit policy.
  if coalesce(new.content->'missions','[]'::jsonb)='[]'::jsonb
     and (tg_op='INSERT' or coalesce(old.content->'missions','[]'::jsonb)='[]'::jsonb)
     then return null; end if;
  if tg_op='UPDATE' and old.content->'missions' is not distinct from new.content->'missions'
     and old.discarded_at is not distinct from new.discarded_at then return null; end if;
  if new.created_by is distinct from trainer_billing.uid() then
    raise insufficient_privilege using message='BILLING_ACCESS_DENIED';
  end if;
  select g.trainer_id into v_trainer from trainer_billing.access_grants() g
    where g.account_id=trainer_billing.uid() and g.entity_id=new.entity_id and g.permission in ('owner','editor');
  if v_trainer is null then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  delete from trainer_billing.draft_sources where entity_id=new.entity_id and document_id=new.id;
  if new.discarded_at is null then
    insert into trainer_billing.draft_sources(entity_id,document_id,source_user,trainer_id,origin,mission_id,allocation)
    select new.entity_id,new.id,trainer_billing.uid(),v_trainer,x->>'origin',(x->>'id')::uuid,x->>'allocation'
    from jsonb_array_elements(new.content->'missions') x order by x->>'origin',x->>'id';
  end if;
  return null;
exception when unique_violation then
  raise exception 'BILLING_MISSION_DRAFT_EXISTS';
end $$;
create trigger trainer_billing_reserve_sources after insert or update on trainer_billing.documents
  for each row execute function trainer_billing.reserve_sources();

revoke all on function trainer_billing.source_rows(uuid,uuid[]),
  trainer_billing.mission_options_for_invoice(uuid),trainer_billing.draft_for_mission(uuid,text,uuid),
  trainer_billing.check_sources(uuid,uuid,jsonb),trainer_billing.reserve_sources()
  from public,anon,authenticated,service_role;
grant execute on function trainer_billing.source_rows(uuid,uuid[]),
  trainer_billing.mission_options_for_invoice(uuid),trainer_billing.draft_for_mission(uuid,text,uuid),
  trainer_billing.check_sources(uuid,uuid,jsonb),trainer_billing.reserve_sources()
  to trainer_billing_writer;

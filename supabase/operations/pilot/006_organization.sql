-- A personal view of an existing issuer, never a new ledger or rights for coworkers.
-- No data from the trainer is written to organizations or organization_members.
create table trainer_billing.organization_views (
  entity_id uuid not null,
  user_id uuid not null,
  organization_id uuid not null,
  membership_id uuid not null,
  primary key(user_id,organization_id),
  foreign key(entity_id,user_id) references trainer_billing.memberships(entity_id,user_id) on delete cascade
);
alter table trainer_billing.organization_views enable row level security;
revoke all on trainer_billing.organization_views from public,anon,authenticated,service_role,trainer_billing_writer;

-- This helper is available only to the operator and the private projection below.
-- Re-evaluate the exact membership at each read, including after a revocation and re-invite.
create function trainer_billing.same_company(p_account uuid,p_entity uuid,p_org uuid)
returns uuid language sql stable security invoker set search_path='' as $$
  select m.id from public.organization_members m join public.organizations o on o.id=m.organization_id
    join trainer_billing.entities e on e.id=p_entity
    join trainer_billing.memberships b on b.entity_id=e.id and b.user_id=m.user_id
    join trainer_billing.pilot_seats s on s.user_id=m.user_id
    join public.trainers t on t.id=s.trainer_id and t.user_id=s.user_id
    join auth.users u on u.id=m.user_id
    where m.user_id=p_account and m.organization_id=p_org and m.role='owner' and m.status='active'
      and o.status='active' and b.permission='owner'
      and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and regexp_replace(o.siren,'[[:space:]]','','g')=e.siren
      and (nullif(btrim(o.siret),'') is null or
        regexp_replace(o.siret,'[[:space:]]','','g') ~ ('^'||e.siren||'[0-9]{5}$'))
$$;

create function trainer_billing.organization_view(p_account uuid,p_entity uuid,p_org uuid,p_on boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare member_id uuid;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if p_on is false then
    delete from trainer_billing.organization_views
      where user_id=p_account and entity_id=p_entity and organization_id=p_org;
    return;
  end if;
  member_id:=trainer_billing.same_company(p_account,p_entity,p_org);
  if p_on is null or member_id is null or exists(select from trainer_billing.organization_views
      where user_id=p_account and organization_id=p_org and (entity_id<>p_entity or membership_id<>member_id))
    then raise exception 'PILOT_COMPANY_MISMATCH'; end if;
  insert into trainer_billing.organization_views(entity_id,user_id,organization_id,membership_id)
    values(p_entity,p_account,p_org,member_id) on conflict do nothing;
end $$;

-- Minimal read model. An unopened panel does not load client names or amounts.
create function trainer_billing.organization_summary(p_org uuid,p_open boolean)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('organization_id',v.organization_id,'account_id',v.user_id,
    'trainer_id',a.trainer_id,'entity_id',v.entity_id,'legal_name',e.legal_name,
    'issued',case when p_open then trainer_billing.history_rows(v.entity_id,true) end,
    'drafts',case when p_open then coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'gross',r.gross,'customer',r.customer)
        order by r.updated_at desc,r.id) from (
        select d.id,d.updated_at,d.gross,coalesce(nullif(btrim(d.content->>'buyer_name'),''),c.data->>'legal_name') as customer
        from trainer_billing.documents d left join trainer_billing.customers c
          on c.entity_id=d.entity_id and c.id=d.customer_id
        where d.entity_id=v.entity_id and d.discarded_at is null
          and not trainer_billing.is_issued(d.entity_id,d.id)
        order by d.updated_at desc,d.id limit 5
      ) r),'[]'::jsonb) end)
  from trainer_billing.organization_views v
  join trainer_billing.access_grants() a on a.entity_id=v.entity_id and a.account_id=v.user_id
  join trainer_billing.entities e on e.id=v.entity_id
  where v.organization_id=p_org and v.user_id=(select trainer_billing.uid()) and a.permission='owner'
    and v.membership_id=trainer_billing.same_company(v.user_id,v.entity_id,v.organization_id)
$$;
revoke all on function trainer_billing.same_company(uuid,uuid,uuid),
  trainer_billing.organization_view(uuid,uuid,uuid,boolean),trainer_billing.organization_summary(uuid,boolean)
  from public,anon,authenticated,service_role,trainer_billing_writer;
grant execute on function trainer_billing.organization_summary(uuid,boolean) to authenticated;
create function public.trainer_billing_organization(p_org uuid,p_open boolean)
returns jsonb language sql stable security invoker set search_path=''
return trainer_billing.organization_summary(p_org,p_open);
revoke all on function public.trainer_billing_organization(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.trainer_billing_organization(uuid,boolean) to authenticated;

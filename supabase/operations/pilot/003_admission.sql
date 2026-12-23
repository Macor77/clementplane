-- Operator only. These invoker functions have no Data API grants.
-- A roster change never edits a profile, an organization or an invoice.
create function trainer_billing.stage_owner(p_slot integer,p_account uuid,p_trainer uuid,
    p_siren text,p_name text,p_address text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare issuer uuid;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if p_slot is null or p_slot not between 1 and 5
      or p_account is null or p_trainer is null
      or coalesce(p_siren,'') !~ '^[0-9]{9}$'
      or coalesce(length(btrim(p_name)),0) not between 1 and 250
      or coalesce(length(btrim(p_address)),0) not between 1 and 500
      or not exists (
        select from auth.users u join public.trainers t on t.user_id=u.id
        where u.id=p_account and t.id=p_trainer and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
        and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
      ) then raise exception 'PILOT_IDENTITY_REQUIRED'; end if;
  -- Rerunning the exact same preparation leaves enabled state untouched.
  select e.id into issuer from trainer_billing.pilot_seats s
    join trainer_billing.memberships m using(user_id)
    join trainer_billing.entities e on m.entity_id=e.id
    where s.slot=p_slot and s.user_id=p_account and s.trainer_id=p_trainer
      and e.siren=p_siren and e.legal_name=btrim(p_name) and e.address=btrim(p_address)
      and m.permission='owner';
  if found then return issuer; end if;
  if exists(select from trainer_billing.pilot_seats where slot=p_slot
      or user_id=p_account or trainer_id=p_trainer)
     or exists(select from trainer_billing.entities where siren=p_siren)
    then raise exception 'PILOT_EXISTING_ALLOCATION'; end if;
  insert into trainer_billing.entities(siren,legal_name,address)
    values(p_siren,btrim(p_name),btrim(p_address)) returning id into issuer;
  insert into trainer_billing.pilot_seats(slot,user_id,trainer_id,enabled)
    values(p_slot,p_account,p_trainer,false);
  insert into trainer_billing.memberships(entity_id,user_id,permission) values(issuer,p_account,'owner');
  return issuer;
end $$;

create function trainer_billing.seat_access(p_slot integer,p_account uuid,p_issuer uuid,p_on boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if p_on is null or not exists(
    select from trainer_billing.pilot_seats s join trainer_billing.memberships m using(user_id)
    where s.slot=p_slot and s.user_id=p_account and m.entity_id=p_issuer
      and (not p_on or (m.permission='owner' and exists(
        select from auth.users u join public.trainers t on t.user_id=u.id
        where u.id=p_account and t.id=s.trainer_id and u.email_confirmed_at is not null
          and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
          and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
      ) and not exists(select from trainer_billing.memberships other
        where other.user_id=s.user_id and other.entity_id<>p_issuer)))
    ) then raise exception 'PILOT_SEAT_MISMATCH'; end if;
  update trainer_billing.pilot_seats set enabled=p_on where user_id=p_account and slot=p_slot;
end $$;
revoke all on function trainer_billing.stage_owner(integer,uuid,uuid,text,text,text),
  trainer_billing.seat_access(integer,uuid,uuid,boolean)
  from public,anon,authenticated,service_role,trainer_billing_writer;

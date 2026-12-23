-- An invitation reserves a pilot slot, never a company or billing rights.
-- Only an operator may create, withdraw or approve it. A submitted SIREN
-- is a declaration, not proof of authority over an existing issuer.
create table trainer_billing.setup_requests (
  slot smallint primary key check(slot between 1 and 5),
  user_id uuid unique not null references auth.users(id) on delete cascade,
  trainer_id uuid unique not null,
  revision uuid,
  siren text check(siren ~ '^[0-9]{9}$' and siren<>'000000000'),
  legal_name text check(length(legal_name) between 1 and 250),
  address text check(length(address) between 1 and 500),
  check(num_nonnulls(revision,siren,legal_name,address) in (0,4))
);
alter table trainer_billing.setup_requests enable row level security;
revoke all on trainer_billing.setup_requests from public,anon,authenticated,service_role;
grant select,update(revision,siren,legal_name,address) on trainer_billing.setup_requests
  to trainer_billing_writer;
create trigger setup_gate before insert or update or delete or truncate on trainer_billing.setup_requests
  for each statement execute function trainer_billing.change_gate();

-- Protect the reservation against a parallel direct stage_owner operation.
-- The seat_gate statement trigger already holds the roster lock.
create function trainer_billing.reserved_setup() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if exists(select from trainer_billing.setup_requests
            where slot=new.slot or user_id=new.user_id or trainer_id=new.trainer_id)
    then raise exception 'PILOT_EXISTING_ALLOCATION'; end if;
  return new;
end $$;
create trigger check_reservation before insert or update of slot,user_id,trainer_id
  on trainer_billing.pilot_seats for each row execute function trainer_billing.reserved_setup();

create function trainer_billing.offer_setup(p_slot integer,p_account uuid,p_trainer uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if p_slot is null or p_slot not between 1 and 5 or not exists(
    select from auth.users u join public.trainers t on t.user_id=u.id
    where u.id=p_account and t.id=p_trainer and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
      and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
  ) then raise exception 'PILOT_IDENTITY_REQUIRED'; end if;
  if exists(select from trainer_billing.pilot_seats
            where slot=p_slot or user_id=p_account or trainer_id=p_trainer)
    then raise exception 'PILOT_EXISTING_ALLOCATION'; end if;
  if exists(select from trainer_billing.setup_requests
            where slot=p_slot and user_id=p_account and trainer_id=p_trainer) then return; end if;
  if exists(select from trainer_billing.setup_requests
            where slot=p_slot or user_id=p_account or trainer_id=p_trainer)
    then raise exception 'PILOT_EXISTING_ALLOCATION'; end if;
  insert into trainer_billing.setup_requests(slot,user_id,trainer_id) values(p_slot,p_account,p_trainer);
end $$;

-- Check the exact revision reviewed by the operator. On any failure, including
-- an already registered SIREN, the deletion rolls back with stage_owner.
create function trainer_billing.approve_setup(p_slot integer,p_account uuid,p_trainer uuid,p_revision uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare request trainer_billing.setup_requests%rowtype;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  delete from trainer_billing.setup_requests
    where slot=p_slot and user_id=p_account and trainer_id=p_trainer and revision=p_revision
    returning * into request;
  if not found then raise exception 'PILOT_SETUP_CHANGED'; end if;
  return trainer_billing.stage_owner(p_slot,p_account,p_trainer,request.siren,request.legal_name,request.address);
end $$;
revoke all on function trainer_billing.reserved_setup(),trainer_billing.offer_setup(integer,uuid,uuid),
  trainer_billing.approve_setup(integer,uuid,uuid,uuid)
  from public,anon,authenticated,service_role,trainer_billing_writer;

-- Recheck the account even with a still-valid session after a ban or a
-- profile change. The writer has no direct access to auth.users.
create function trainer_billing.setup_actor() returns uuid
language sql stable security definer set search_path='' as $$
  select t.id from auth.users u join public.trainers t on t.user_id=u.id
  where u.id=(select trainer_billing.uid()) and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
    and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id)
    and not exists(select from trainer_billing.pilot_seats s where s.user_id=u.id or s.trainer_id=t.id)
$$;
revoke all on function trainer_billing.setup_actor() from public,anon,authenticated,service_role;
grant execute on function trainer_billing.setup_actor() to trainer_billing_writer;
create policy setup_own on trainer_billing.setup_requests for all to trainer_billing_writer
  using(user_id=(select trainer_billing.uid()) and trainer_id=(select public.current_trainer_profile_id())
    and trainer_id=(select trainer_billing.setup_actor())
    and exists(select from trainer_billing.pilot_control where enabled));

-- Never look up or return any existing issuer here, even on a duplicate.
create function trainer_billing.enrollment(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  request trainer_billing.setup_requests%rowtype;
  v_siren text;
  v_name text;
  v_address text;
begin
  select * into request from trainer_billing.setup_requests where user_id=trainer_billing.uid();
  if not found then return null; end if;
  if p_action='submit' then
    if jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>8192
       or p_args-array['account_id','trainer_id','siren','legal_name','address']<>'{}'
       or p_args->>'account_id' is distinct from request.user_id::text
       or p_args->>'trainer_id' is distinct from request.trainer_id::text
       or jsonb_typeof(p_args->'siren') is distinct from 'string'
       or jsonb_typeof(p_args->'legal_name') is distinct from 'string'
       or jsonb_typeof(p_args->'address') is distinct from 'string'
      then raise exception 'BILLING_INVALID_SETUP'; end if;
    v_siren:=translate(p_args->>'siren',U&' \00a0\202f','');
    v_name:=btrim(p_args->>'legal_name',E' \r\n\t');
    v_address:=btrim(p_args->>'address',E' \r\n\t');
    if v_siren !~ '^[0-9]{9}$' or v_siren='000000000'
       or length(v_name) not between 1 and 250 or v_name ~ '[[:cntrl:]]'
       or length(v_address) not between 1 and 500 or translate(v_address,E'\r\n','') ~ '[[:cntrl:]]'
      then raise exception 'BILLING_INVALID_SETUP'; end if;
    if (select sum(n/10+n%10)%10 from (
      select substr(v_siren,i,1)::integer * case when i%2=0 then 2 else 1 end as n
      from generate_series(1,9) i
    ) digits)<>0 then raise exception 'BILLING_INVALID_SETUP'; end if;
    -- Lock only after checking the caller and input. Approval and withdrawal
    -- serialize with this update. A revoked invitation produces no response.
    perform pg_advisory_xact_lock(1946517362,1);
    update trainer_billing.setup_requests
      set siren=v_siren,legal_name=v_name,address=v_address,
          revision=case when (siren,legal_name,address) is distinct from (v_siren,v_name,v_address)
            then gen_random_uuid() else revision end
      where slot=request.slot and user_id=request.user_id and trainer_id=request.trainer_id
      returning * into request;
    if not found then return null; end if;
  elsif p_action is distinct from 'status' or p_args is distinct from '{}'::jsonb then
    raise exception 'BILLING_INVALID_SETUP';
  end if;
  return jsonb_build_object('account_id',request.user_id,'trainer_id',request.trainer_id) ||
    case when request.revision is null then jsonb_build_object('state','invited')
         else jsonb_build_object('state','pending','siren',request.siren,
           'legal_name',request.legal_name,'address',request.address) end;
end $$;
revoke all on function trainer_billing.enrollment(text,jsonb) from public,anon,authenticated,service_role;
grant create on schema trainer_billing to trainer_billing_writer;
alter function trainer_billing.enrollment(text,jsonb) owner to trainer_billing_writer;
revoke create on schema trainer_billing from trainer_billing_writer;
grant execute on function trainer_billing.enrollment(text,jsonb) to authenticated;

create function public.trainer_billing_enrollment(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.enrollment(p_action,p_args);
revoke all on function public.trainer_billing_enrollment(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.trainer_billing_enrollment(text,jsonb) to authenticated;
revoke trainer_billing_writer from current_user;

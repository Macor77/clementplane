-- Upgrade for an installed pilot, also included at the end of a new install.
-- No activation, backfill, address change or replay of previous decisions.
alter table trainer_billing.pilot_control add column notifications_enabled boolean not null default false;
alter table trainer_billing.setup_requests
  add column review_state text not null default 'pending',
  add column reason_code text,
  add column review_note text,
  add column submitted_at timestamptz,
  add column reviewed_at timestamptz,
  add constraint setup_review check (
    (review_state='pending' and reason_code is null and review_note is null and reviewed_at is null)
    or (revision is not null and reviewed_at is not null and reason_code is not null and (
      (review_state='correction' and reason_code in ('address','siren','legal_name')
       and (review_note is null or (length(review_note) between 1 and 280 and review_note !~ '[[:cntrl:]]')))
      or (review_state='refused' and reason_code in ('authority','duplicate','ineligible') and review_note is null))));
alter table trainer_billing.pilot_seats add column admission_revision uuid, add column first_activation timestamptz;

alter table trainer_billing.pilot_seats
  add column self_series_account bytea,
  add column self_series_issuer uuid references trainer_billing.entities(id),
  add constraint scoped_activation check ((self_series_account is null)=(self_series_issuer is null));

-- Never store a recipient, address, SIREN, free text or provider body in the outbox.
create table trainer_billing.access_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trainer_id uuid not null,
  revision uuid not null,
  outcome text not null check(outcome in ('review','approved','correction','refused')),
  status text not null default 'pending' check(status in ('pending','sending','sent','failed','uncertain','cancelled')),
  attempts integer not null default 0,
  token uuid, started_at timestamptz, finished_at timestamptz,
  due_at timestamptz not null default now(),
  unique(user_id,revision,outcome)
);
alter table trainer_billing.access_notices enable row level security;
revoke all on trainer_billing.access_notices from public,anon,authenticated,service_role,trainer_billing_writer;

-- Trigger is the only path from a submission to a notification. A correction
-- resets the review, while repeated edits of a pending form do not spam support.
create function trainer_billing.setup_notice() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_outcome text;
begin
  if new.revision is not distinct from old.revision then return new; end if;
  if new.review_state='pending' then
    new.submitted_at:=statement_timestamp();
    if old.revision is not null and old.review_state='pending' then
      update trainer_billing.access_notices set revision=new.revision
        where user_id=new.user_id and revision=old.revision and status='pending' and outcome='review';
      return new;
    end if;
    v_outcome:='review';
  else
    v_outcome:=new.review_state;
  end if;
  update trainer_billing.access_notices set status='cancelled',finished_at=now()
    where user_id=old.user_id and revision=old.revision and status='pending';
  if exists(select from trainer_billing.pilot_control where enabled and notifications_enabled) then
    insert into trainer_billing.access_notices(user_id,trainer_id,revision,outcome)
      values(new.user_id,new.trainer_id,new.revision,v_outcome);
  end if;
  return new;
end $$;
revoke all on function trainer_billing.setup_notice() from public,anon,authenticated,service_role,trainer_billing_writer;
create trigger setup_notice before update of revision on trainer_billing.setup_requests
  for each row execute function trainer_billing.setup_notice();

-- Operator only. Review exactly the version inspected. Reopening on appeal
-- returns it for human review and never creates an issuer.
create function trainer_billing.review_setup(p_slot integer,p_account uuid,p_trainer uuid,p_revision uuid,
    p_decision text,p_reason text,p_note text default null)
returns void language plpgsql security invoker set search_path='' as $$
declare note text:=nullif(btrim(p_note),'');
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if not coalesce((
      (p_decision='correction' and p_reason in ('address','siren','legal_name')
         and (note is null or (length(note)<=280 and note !~ '[[:cntrl:]]')))
      or (p_decision='refused' and p_reason in ('authority','duplicate','ineligible') and note is null)
      or (p_decision='reopen' and p_reason is null and note is null)
    ),false) then raise exception 'PILOT_INVALID_REVIEW'; end if;
  update trainer_billing.setup_requests set
    review_state=case when p_decision='reopen' then 'pending' else p_decision end,
    reviewed_at=case when p_decision<>'reopen' then statement_timestamp() end,
    reason_code=p_reason,review_note=note,revision=gen_random_uuid()
    where slot=p_slot and user_id=p_account and trainer_id=p_trainer and revision=p_revision
      and (review_state='pending')=(p_decision<>'reopen');
  if not found then raise exception 'PILOT_SETUP_CHANGED'; end if;
end $$;
revoke all on function trainer_billing.review_setup(integer,uuid,uuid,uuid,text,text,text)
  from public,anon,authenticated,service_role,trainer_billing_writer;

create or replace function trainer_billing.approve_setup(p_slot integer,p_account uuid,p_trainer uuid,p_revision uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare request trainer_billing.setup_requests%rowtype; issuer uuid;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  delete from trainer_billing.setup_requests
    where slot=p_slot and user_id=p_account and trainer_id=p_trainer and revision=p_revision
      and review_state='pending' returning * into request;
  if not found then raise exception 'PILOT_SETUP_CHANGED'; end if;
  issuer:=trainer_billing.stage_owner(p_slot,p_account,p_trainer,request.siren,request.legal_name,request.address);
  update trainer_billing.pilot_seats set admission_revision=p_revision where slot=p_slot and user_id=p_account;
  update trainer_billing.access_notices set status='cancelled',finished_at=now()
    where user_id=p_account and revision=p_revision and status='pending';
  return issuer;
end $$;

create function trainer_billing.activation_notice() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if not new.enabled then
    update trainer_billing.access_notices set status='cancelled',finished_at=now()
      where user_id=new.user_id and revision=new.admission_revision and status='pending';
  elsif not old.enabled and old.first_activation is null and new.admission_revision is not null then
    new.first_activation:=statement_timestamp();
    if exists(select from trainer_billing.pilot_control where enabled and notifications_enabled) then
      insert into trainer_billing.access_notices(user_id,trainer_id,revision,outcome)
        values(new.user_id,new.trainer_id,new.admission_revision,'approved');
    end if;
  end if;
  return new;
end $$;
revoke all on function trainer_billing.activation_notice() from public,anon,authenticated,service_role,trainer_billing_writer;
create trigger activation_notice before update of enabled on trainer_billing.pilot_seats
  for each row execute function trainer_billing.activation_notice();

-- The original installer holds ADMIN OPTION only. Restore that exact boundary
-- before commit. Enrollment continues to use the non-login role and its RLS.
grant trainer_billing_writer to current_user with inherit true, set true;
grant create on schema trainer_billing to trainer_billing_writer;
grant update(review_state,reason_code,review_note,reviewed_at) on trainer_billing.setup_requests to trainer_billing_writer;
create or replace function trainer_billing.enrollment(p_action text,p_args jsonb)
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
       or p_args-array['account_id','trainer_id','siren','legal_name','address','revision']<>'{}'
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
    if request.review_state='refused'
       or (p_args->>'revision') is distinct from request.revision::text
       or (request.review_state='correction' and case request.reason_code
            when 'address' then request.address=v_address
            when 'siren' then request.siren=v_siren
            when 'legal_name' then request.legal_name=v_name else true end)
      then raise exception 'BILLING_REVIEW_CHANGED'; end if;
    update trainer_billing.setup_requests
      set siren=v_siren,legal_name=v_name,address=v_address,
          review_state='pending',review_note=null,reason_code=null,reviewed_at=null,
          revision=case when (siren,legal_name,address) is distinct from (v_siren,v_name,v_address)
            then gen_random_uuid() else revision end
      where slot=request.slot and user_id=request.user_id and trainer_id=request.trainer_id
        and revision is not distinct from request.revision and review_state<>'refused'
      returning * into request;
    if not found then return null; end if;
  elsif p_action is distinct from 'status' or p_args is distinct from '{}'::jsonb then
    raise exception 'BILLING_INVALID_SETUP';
  end if;
  return jsonb_build_object('account_id',request.user_id,'trainer_id',request.trainer_id,
    'notifications_enabled',exists(select from trainer_billing.pilot_control where enabled and notifications_enabled)) ||
    case when request.revision is null then jsonb_build_object('state','invited')
         else jsonb_build_object('state',request.review_state,'siren',request.siren,
           'reason_code',request.reason_code,'review_note',request.review_note,'revision',request.revision,
           'legal_name',request.legal_name,'address',request.address) end;
end $$;
revoke create on schema trainer_billing from trainer_billing_writer;
revoke trainer_billing_writer from current_user;

-- Only the existing server secret can start this worker. A worker cannot supply
-- an address or choose whose decision to deliver. Revalidate at the point of send.
create function trainer_billing.consume_access_notice(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  job trainer_billing.access_notices%rowtype;
  destination text; reason text; result_code text:=p_args->>'result';
begin
  if p_action='finish' then
    if result_code is null or result_code not in ('sent','failed','retry','uncertain')
      then return 'false'::jsonb; end if;
    update trainer_billing.access_notices set
      status=case when result_code<>'retry' then result_code when attempts<5 then 'pending' else 'failed' end,
      finished_at=case when result_code<>'retry' or attempts>=5 then now() end,
      due_at=now()+make_interval(mins=>1<<(attempts-1)),token=null
      where id::text=p_args->>'id' and token::text=p_args->>'token' and status='sending';
    return to_jsonb(found);
  end if;
  if p_action is distinct from 'take' or p_args is distinct from '{}'::jsonb then
    raise exception 'PILOT_INVALID_NOTICE'; end if;
  perform pg_advisory_xact_lock(1946517362,1);
  update trainer_billing.access_notices set status='uncertain',finished_at=now(),token=null
    where status='sending' and started_at < now()-interval '5 minutes';
  delete from trainer_billing.access_notices where finished_at < now()-interval '30 days';
  if not exists(select from trainer_billing.pilot_control where enabled and notifications_enabled)
    then return null; end if;
  loop
    select * into job from trainer_billing.access_notices where status='pending' and due_at<=now()
      order by due_at,id limit 1 for update skip locked;
    if not found then return null; end if;
    reason:=null;
    select u.email into destination from auth.users u join public.trainers t on t.user_id=u.id
      where u.id=job.user_id and t.id=job.trainer_id and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
        and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id);
    if job.outcome='approved' then
      -- Select the activation message only for a currently eligible account.
      -- A generic access message must not promise a new series on a locked issuer.
      select case when s.self_series_issuer=m.entity_id
          and s.self_series_account=sha256(convert_to(lower(destination),'UTF8'))
          and not exists(select from trainer_billing.memberships x
            where x.user_id=s.user_id and x.entity_id<>m.entity_id)
          and not exists(select from trainer_billing.series_plans p where p.entity_id=m.entity_id
            and (p.approved_at is not null or p.submitted_by<>s.user_id))
          and not exists(select from trainer_billing.live_issuers l where l.entity_id=m.entity_id)
        then 'self_series' end into reason
        from trainer_billing.pilot_seats s join trainer_billing.memberships m using(user_id)
        where s.user_id=job.user_id and s.trainer_id=job.trainer_id and s.enabled
          and s.admission_revision=job.revision and m.permission='owner';
      if not found then destination:=null; end if;
    else
      select r.reason_code into reason from trainer_billing.setup_requests r
        where r.user_id=job.user_id and r.trainer_id=job.trainer_id and r.revision=job.revision
          and r.review_state=case when job.outcome='review' then 'pending' else job.outcome end;
      if not found then destination:=null; end if;
    end if;
    exit when nullif(btrim(destination),'') is not null;
    update trainer_billing.access_notices set status='cancelled',finished_at=now() where id=job.id;
  end loop;
  if job.outcome='review' then destination:='contact@clementplane.fr'; end if;
  update trainer_billing.access_notices set status='sending',token=gen_random_uuid(),
    started_at=now(),attempts=attempts+1 where id=job.id returning * into job;
  return jsonb_build_object('id',job.id,'token',job.token,'recipient',destination,
                            'outcome',job.outcome,'reason_code',reason);
end $$;
revoke all on function trainer_billing.consume_access_notice(text,jsonb)
  from public,anon,authenticated,trainer_billing_writer;
grant execute on function trainer_billing.consume_access_notice(text,jsonb) to service_role;
create function public.trainer_billing_notice(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.consume_access_notice(p_action,p_args);
revoke all on function public.trainer_billing_notice(text,jsonb) from public,anon,authenticated;
grant execute on function public.trainer_billing_notice(text,jsonb) to service_role;

do $check$
begin
  if pg_has_role(current_user,'trainer_billing_writer','USAGE') or pg_has_role(current_user,'trainer_billing_writer','SET')
     or has_function_privilege('authenticated','public.trainer_billing_notice(text,jsonb)','execute')
     or has_function_privilege('anon','public.trainer_billing_notice(text,jsonb)','execute')
     or exists(select from trainer_billing.pilot_control where notifications_enabled)
     or exists(select from trainer_billing.access_notices)
  then raise exception 'PILOT_REVIEW_INSTALLATION_NOT_CLOSED'; end if;
end $check$;

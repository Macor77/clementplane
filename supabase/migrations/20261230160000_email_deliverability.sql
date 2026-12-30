-- Sprint #53. Apply separately after reviewing production migration history.
-- No scheduling, sender configuration or real sending is enabled by this migration.
create schema if not exists email_delivery_private;
revoke all on schema email_delivery_private from public, anon, authenticated;

create table email_delivery_private.controls (
  stream text primary key check (stream in ('essential','billing','billing_reminders','news')),
  paused boolean not null,
  hourly_limit integer not null check (hourly_limit between 1 and 1000000),
  daily_limit integer not null check (daily_limit between hourly_limit and 1000000),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid
);
insert into email_delivery_private.controls(stream,paused,hourly_limit,daily_limit)
values ('essential',false,1000,10000),('billing',true,100,1000),('billing_reminders',true,100,1000),('news',true,100,1000);

create table email_delivery_private.attempts (
  email_log_id uuid primary key references public.email_logs(id) on delete cascade,
  stream text not null references email_delivery_private.controls(stream),
  recipient_email text not null,
  fingerprint text not null check (length(fingerprint)=64),
  outcome text not null check (outcome in ('reserved','accepted','failed','uncertain')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index email_delivery_attempt_window on email_delivery_private.attempts(stream,created_at);
create index email_delivery_attempt_duplicate on email_delivery_private.attempts(stream,recipient_email,fingerprint);

create table email_delivery_private.events (
  id bigint generated always as identity primary key,
  email_log_id uuid not null references public.email_logs(id) on delete cascade,
  stream text not null check (stream in ('essential','billing','billing_reminders','news')),
  event text not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(),
  provider_message_id text,
  unique(email_log_id,event,occurred_at)
);
create index email_delivery_events_window on email_delivery_private.events(received_at desc);

create table email_delivery_private.suppressions (
  recipient_email text not null,
  scope text not null check(scope in ('*','essential','billing','billing_reminders','news')),
  reason text not null check(reason in ('hard_bounce','invalid','spam','unsubscribed')),
  created_at timestamptz not null default clock_timestamp(),
  primary key(recipient_email,scope)
);
create table email_delivery_private.control_history (
  id bigint generated always as identity primary key,
  stream text not null,
  changed_at timestamptz not null default clock_timestamp(),
  changed_by uuid,
  previous_value jsonb not null,
  next_value jsonb not null
);

alter table email_delivery_private.controls enable row level security;
alter table email_delivery_private.attempts enable row level security;
alter table email_delivery_private.events enable row level security;
alter table email_delivery_private.suppressions enable row level security;
alter table email_delivery_private.control_history enable row level security;
revoke all on all tables in schema email_delivery_private from public, anon, authenticated;

create function email_delivery_private.reject_event_change() returns trigger
language plpgsql set search_path = '' as $$begin
  if TG_OP='DELETE' and (pg_trigger_depth()>1 or current_setting('email_delivery.retention',true)='on') then return old; end if;
  raise exception 'immutable_delivery_history';
end$$;
create trigger immutable_email_delivery_events before update or delete on email_delivery_private.events
for each row execute function email_delivery_private.reject_event_change();
create trigger immutable_email_delivery_controls before update or delete on email_delivery_private.control_history
for each row execute function email_delivery_private.reject_event_change();
revoke all on function email_delivery_private.reject_event_change() from public, anon, authenticated;

create function public.reserve_email_delivery(p_log_id uuid,p_stream text,p_fingerprint text,p_recipient_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c email_delivery_private.controls%rowtype; l public.email_logs%rowtype; why text;
begin
  -- Lock a stream for the complete check+reservation; concurrent senders share its quota.
  select * into c from email_delivery_private.controls where stream=p_stream for update;
  if not found or p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$' then raise exception 'invalid_delivery_request'; end if;
  select * into l from public.email_logs where id=p_log_id for update;
  if not found then raise exception 'email_log_missing'; end if;
  if lower(btrim(l.recipient_email)) is distinct from lower(btrim(p_recipient_email)) then raise exception 'delivery_recipient_mismatch'; end if;
  if exists(select 1 from email_delivery_private.attempts where email_log_id=p_log_id) then
    return jsonb_build_object('allowed',false,'reason','already_reserved');
  end if;
  if l.status <> 'pending' then return jsonb_build_object('allowed',false,'reason','already_processed'); end if;
  if c.paused then why:='stream_paused';
  elsif exists(select 1 from email_delivery_private.suppressions where recipient_email=lower(btrim(l.recipient_email)) and scope in ('*',p_stream,case when p_stream='billing_reminders' then 'billing' else p_stream end)) then why:='recipient_suppressed';
  elsif exists(select 1 from email_delivery_private.attempts where stream=p_stream and recipient_email=lower(btrim(l.recipient_email)) and fingerprint=p_fingerprint and (outcome in ('reserved','uncertain') or (outcome='accepted' and created_at>clock_timestamp()-interval '1 minute'))) then why:='duplicate_or_uncertain';
  elsif (select count(*) from email_delivery_private.attempts where stream=p_stream and created_at>clock_timestamp()-interval '1 hour')>=c.hourly_limit then why:='hourly_limit';
  elsif (select count(*) from email_delivery_private.attempts where stream=p_stream and created_at>clock_timestamp()-interval '24 hours')>=c.daily_limit then why:='daily_limit';
  end if;
  if why is not null then
    insert into email_delivery_private.events(email_log_id,stream,event,occurred_at) values(p_log_id,p_stream,why,clock_timestamp());
    update public.email_logs set status='blocked',error_message=why,failed_at=clock_timestamp() where id=p_log_id;
    return jsonb_build_object('allowed',false,'reason',why);
  end if;
  insert into email_delivery_private.attempts(email_log_id,stream,recipient_email,fingerprint,outcome)
  values(p_log_id,p_stream,lower(btrim(l.recipient_email)),p_fingerprint,'reserved');
  insert into email_delivery_private.events(email_log_id,stream,event,occurred_at) values(p_log_id,p_stream,'reserved',clock_timestamp());
  return jsonb_build_object('allowed',true);
end$$;

create function public.finish_email_delivery(p_log_id uuid,p_outcome text,p_provider_message_id text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare a email_delivery_private.attempts%rowtype; t timestamptz:=clock_timestamp();
begin
  if p_outcome not in ('accepted','failed','uncertain') or (p_outcome='accepted' and nullif(btrim(p_provider_message_id),'') is null) then raise exception 'invalid_delivery_outcome'; end if;
  perform 1 from public.email_logs where id=p_log_id for update;
  select * into a from email_delivery_private.attempts where email_log_id=p_log_id for update;
  if not found then raise exception 'delivery_attempt_missing'; end if;
  if a.outcome<>'reserved' then return a.outcome=p_outcome; end if;
  update email_delivery_private.attempts set outcome=p_outcome,updated_at=t where email_log_id=p_log_id;
  insert into email_delivery_private.events(email_log_id,stream,event,occurred_at,provider_message_id)
  values(p_log_id,a.stream,p_outcome,t,left(p_provider_message_id,500));
  -- Provider webhooks may have arrived before the synchronous HTTP response.
  update public.email_logs set
    status=case when status='pending' and p_outcome='accepted' then 'sent' when status='pending' and p_outcome='failed' then 'failed' else status end,
    provider_message_id=coalesce(provider_message_id,p_provider_message_id),
    sent_at=case when p_outcome='accepted' then coalesce(sent_at,t) else sent_at end,
    failed_at=case when p_outcome='failed' then coalesce(failed_at,t) else failed_at end,
    metadata=metadata||jsonb_build_object('delivery_outcome',p_outcome)
  where id=p_log_id;
  return true;
end$$;

create function public.record_email_provider_event(p_log_id uuid,p_event text,p_occurred_at timestamptz,p_provider_message_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.email_logs%rowtype; s text; inserted_id bigint; target_status text;
begin
  if p_event not in ('delivered','opened','click','soft_bounce','hard_bounce','blocked','invalid','deferred','error','spam','unsubscribed') or p_occurred_at is null or p_occurred_at>clock_timestamp()+interval '1 day' then raise exception 'invalid_provider_event'; end if;
  select * into l from public.email_logs where id=p_log_id for update;
  if not found then return jsonb_build_object('recorded',false,'reason','unknown_log'); end if;
  if l.provider_message_id is not null and p_provider_message_id is not null and l.provider_message_id<>p_provider_message_id then raise exception 'provider_message_mismatch'; end if;
  select stream into s from email_delivery_private.attempts where email_log_id=p_log_id;
  s:=coalesce(s,case when l.email_type='feature_announcement' then 'news' else 'essential' end);
  insert into email_delivery_private.events(email_log_id,stream,event,occurred_at,provider_message_id)
  values(p_log_id,s,p_event,p_occurred_at,left(p_provider_message_id,500)) on conflict do nothing returning id into inserted_id;
  if inserted_id is null then return jsonb_build_object('recorded',false,'duplicate',true); end if;
  -- Positive provider evidence resolves uncertainty without deleting its original events or resending.
  if p_event in ('delivered','opened','click') then
    update email_delivery_private.attempts set outcome='accepted',updated_at=clock_timestamp()
    where email_log_id=p_log_id and outcome in ('reserved','uncertain');
  end if;
  if p_event in ('hard_bounce','invalid','spam','unsubscribed') then
    insert into email_delivery_private.suppressions(recipient_email,scope,reason)
    values(lower(btrim(l.recipient_email)),case when p_event in ('hard_bounce','invalid') then '*' when s='billing_reminders' then 'billing' else s end,p_event)
    on conflict do nothing;
  end if;
  target_status:=case when p_event in ('spam','unsubscribed') then 'blocked' when p_event='error' then 'failed' when p_event in ('delivered','soft_bounce','hard_bounce','blocked','invalid','deferred') then p_event else null end;
  update public.email_logs set
    status=case when p_event in ('hard_bounce','invalid','spam','unsubscribed') then target_status
      when l.status in ('hard_bounce','invalid','blocked') then l.status
      when l.status='delivered' and p_event in ('soft_bounce','deferred','error') then l.status
      when target_status is not null and (l.last_provider_event_at is null or p_occurred_at>=l.last_provider_event_at) then target_status else l.status end,
    delivered_at=case when p_event='delivered' then least(delivered_at,p_occurred_at) else delivered_at end,
    opened_at=case when p_event='opened' then least(opened_at,p_occurred_at) else opened_at end,
    clicked_at=case when p_event='click' then least(clicked_at,p_occurred_at) else clicked_at end,
    last_provider_event=case when l.last_provider_event_at is null or p_occurred_at>=l.last_provider_event_at then p_event else l.last_provider_event end,
    last_provider_event_at=greatest(l.last_provider_event_at,p_occurred_at),
    provider_message_id=coalesce(l.provider_message_id,p_provider_message_id)
  where id=p_log_id;
  return jsonb_build_object('recorded',true,'stream',s);
end$$;

create function public.admin_email_delivery_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
 if not coalesce(public.is_platform_admin(),false) then raise exception 'admin_required'; end if;
 return jsonb_build_object(
 'streams',(select jsonb_agg(to_jsonb(x) order by stream) from (select c.*,
   (select count(*) from email_delivery_private.attempts a where a.stream=c.stream and a.created_at>now()-interval '1 hour') as sent_1h,
   (select count(*) from email_delivery_private.attempts a where a.stream=c.stream and a.created_at>now()-interval '24 hours') as attempts_24h,
   (select count(*) from email_delivery_private.attempts a where a.stream=c.stream and a.outcome='accepted' and a.created_at>now()-interval '24 hours') as sent_24h,
   (select count(*) from email_delivery_private.attempts a where a.stream=c.stream and a.outcome='failed' and a.created_at>now()-interval '24 hours') as failed_24h,
   (select count(*) from email_delivery_private.attempts a where a.stream=c.stream and (a.outcome='uncertain' or (a.outcome='reserved' and a.created_at<now()-interval '5 minutes')) and a.created_at>now()-interval '24 hours') as uncertain_24h
   from email_delivery_private.controls c) x),
 'recent_events',coalesce((select jsonb_agg(to_jsonb(e)) from (select id,email_log_id,stream,event,occurred_at from email_delivery_private.events order by id desc limit 100) e),'[]'::jsonb),
 'alerts',coalesce((select jsonb_agg(to_jsonb(a)) from (
   select stream,event as kind,count(*) as count from email_delivery_private.events where received_at>now()-interval '24 hours' and event in ('failed','soft_bounce','blocked','error','hard_bounce','invalid','spam','hourly_limit','daily_limit','recipient_suppressed') group by stream,event
   union all select stream,'uncertain' as kind,count(*) as count from email_delivery_private.attempts where outcome='uncertain' or (outcome='reserved' and created_at<now()-interval '5 minutes') group by stream
 ) a),'[]'::jsonb),
 'suppression_count',(select count(*) from email_delivery_private.suppressions));
end$$;

create function public.admin_set_email_delivery_control(p_stream text,p_paused boolean,p_hourly_limit integer,p_daily_limit integer,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c email_delivery_private.controls%rowtype; n email_delivery_private.controls%rowtype;
begin
 if not coalesce(public.is_platform_admin(),false) then raise exception 'admin_required'; end if;
 if p_stream not in ('essential','billing','billing_reminders','news') or p_paused is null or p_hourly_limit is null or p_daily_limit is null or p_hourly_limit not between 1 and 1000000 or p_daily_limit not between p_hourly_limit and 1000000 or (p_stream='essential' and p_paused) then raise exception 'invalid_delivery_policy'; end if;
 select * into c from email_delivery_private.controls where stream=p_stream for update;
 if not found or p_expected_updated_at is distinct from c.updated_at then raise exception 'delivery_policy_conflict'; end if;
 update email_delivery_private.controls set paused=p_paused,hourly_limit=p_hourly_limit,daily_limit=p_daily_limit,updated_at=clock_timestamp(),updated_by=auth.uid() where stream=p_stream returning * into n;
 insert into email_delivery_private.control_history(stream,changed_by,previous_value,next_value) values(p_stream,auth.uid(),to_jsonb(c),to_jsonb(n));
 return to_jsonb(n);
end$$;
revoke all on function public.reserve_email_delivery(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.finish_email_delivery(uuid,text,text) from public,anon,authenticated;
revoke all on function public.record_email_provider_event(uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.reserve_email_delivery(uuid,text,text,text),public.finish_email_delivery(uuid,text,text),public.record_email_provider_event(uuid,text,timestamptz,text) to service_role;
revoke all on function public.admin_email_delivery_overview(),public.admin_set_email_delivery_control(text,boolean,integer,integer,timestamptz) from public,anon;
grant execute on function public.admin_email_delivery_overview(),public.admin_set_email_delivery_control(text,boolean,integer,integer,timestamptz) to authenticated;

-- Service-only controlled maintenance; not scheduled or executed by this migration.
create function public.purge_email_delivery_history() returns bigint
language plpgsql security definer set search_path = '' as $$
declare deleted_count bigint;
begin
  perform set_config('email_delivery.retention','on',true);
  delete from public.email_logs where created_at<clock_timestamp()-interval '12 months';
  get diagnostics deleted_count=row_count;
  delete from email_delivery_private.control_history where changed_at<clock_timestamp()-interval '12 months';
  perform set_config('email_delivery.retention','off',true);
  return deleted_count;
end$$;
create function public.merge_email_delivery_metadata(p_log_id uuid,p_values jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if jsonb_typeof(p_values)<>'object' or octet_length(p_values::text)>16384 then raise exception 'invalid_delivery_metadata'; end if;
 update public.email_logs set metadata=metadata||p_values where id=p_log_id;
 return found;
end$$;
revoke all on function public.purge_email_delivery_history(),public.merge_email_delivery_metadata(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.purge_email_delivery_history(),public.merge_email_delivery_metadata(uuid,jsonb) to service_role;

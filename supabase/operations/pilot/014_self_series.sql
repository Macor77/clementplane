-- An invitation does not enable issuance. The release switch is scoped to the
-- slot, verified account and issuer. Existing openings and originals stay frozen.
--
-- Compute the next visible number of a dated series from the last confirmed
-- reference. Never use a draft date, the user's time zone or a mutable counter.
-- The ledger's sequence_value remains strictly increasing across all periods.
create function trainer_billing.series_reference(p_plan jsonb,p_day date,p_last_number text,p_last_day date)
returns text language plpgsql immutable security invoker set search_path='' as $$
declare
  literal text:=p_plan->>'prefix';
  sep text:=p_plan->>'separator';
  monthly boolean:=p_plan->>'period'='month';
  annual boolean:=(p_plan->>'reset_year')::boolean;
  width integer:=(p_plan->>'min_digits')::integer;
  head text;
  suffix text;
  value bigint:=0;
begin
  if p_day is null or not isfinite(p_day) or extract(year from p_day) not between 1 and 9999
     or (p_last_number is null)<>(p_last_day is null) or p_last_day>p_day
     or coalesce(p_plan->>'period','') not in ('year','month')
     or coalesce(sep,'') not in ('-','/') or annual is null or literal is null
     or width is null or width not between 1 and 15
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  if p_last_number is not null then
    head:=literal||lpad(extract(year from p_last_day)::text,4,'0')||sep||
      case when monthly then lpad(extract(month from p_last_day)::text,2,'0')||sep else '' end;
    suffix:=substr(p_last_number,length(head)+1);
    if not starts_with(p_last_number,head) or suffix !~ '^[0-9]{1,15}$' or suffix::bigint<1
      then raise exception 'BILLING_INVALID_SERIES'; end if;
    value:=suffix::bigint;
    if annual then
      if extract(year from p_last_day)<>extract(year from p_day) then
        value:=0;
      else
        -- A handover in midyear preserves the old padding until January.
        width:=length(suffix);
      end if;
    elsif p_last_number<>trainer_billing.series_number(head,value,width) then
      raise exception 'BILLING_INVALID_SERIES';
    end if;
  end if;
  if value>=999999999999999 then raise exception 'BILLING_INVALID_SERIES'; end if;
  head:=literal||lpad(extract(year from p_day)::text,4,'0')||sep||
    case when monthly then lpad(extract(month from p_day)::text,2,'0')||sep else '' end;
  return trainer_billing.series_number(head,value+1,width);
exception when data_exception then
  raise exception 'BILLING_INVALID_SERIES';
end $$;
revoke all on function trainer_billing.series_reference(jsonb,date,text,date)
  from public,anon,authenticated,service_role;
grant execute on function trainer_billing.series_reference(jsonb,date,text,date) to trainer_billing_writer;

-- Keep the old fixed-prefix payload intact. Only a complete, explicitly dated
-- plan can roll over. The opening estimate is bound to the Paris submission day.
create or replace function trainer_billing.series_opening(p_plan jsonb,p_today date)
returns bigint language plpgsql immutable strict security invoker set search_path='' as $$
declare
  fields text[]:=array['mode','prefix','min_digits','expected_next','issuer_confirmed',
    'last_reference','last_issue_date','reconciled','previous_stopped'];
  dated boolean:=p_plan ? 'period';
  v_prefix text:=p_plan->>'prefix';
  v_digits integer;
  v_last bigint:=0;
  suffix text;
  previous_day date;
  proposed text;
begin
  if dated then
    fields:=fields||array['period','separator','reset_year','opening_day'];
    if coalesce(p_plan->>'period','') not in ('year','month')
       or coalesce(p_plan->>'separator','') not in ('-','/')
       or jsonb_typeof(p_plan->'reset_year') is distinct from 'boolean'
       or jsonb_typeof(p_plan->'opening_day') is distinct from 'string'
       or p_plan->>'opening_day' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (p_plan->>'opening_day')::date<>p_today
       or length(v_prefix)>(case p_plan->>'period' when 'year' then 19 else 16 end)
      then raise exception 'BILLING_INVALID_SERIES'; end if;
  end if;
  if jsonb_typeof(p_plan)<>'object' or octet_length(p_plan::text)>2048
     or not (p_plan ?& fields) or p_plan-fields<>'{}'
     or coalesce(p_plan->>'mode','') not in ('first','resume')
     or jsonb_typeof(p_plan->'prefix')<>'string' or (v_prefix<>'' and v_prefix !~ '^[A-Za-z0-9/-]{0,23}[A-Za-z/-]$')
     or jsonb_typeof(p_plan->'min_digits')<>'number' or p_plan->>'min_digits' !~ '^([1-9]|1[0-5])$'
     or jsonb_typeof(p_plan->'expected_next')<>'string' or p_plan->'issuer_confirmed'<>'true'
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  v_digits:=(p_plan->>'min_digits')::integer;
  if p_plan->>'mode'='first' then
    if p_plan->'last_reference'<>'null' or p_plan->'last_issue_date'<>'null'
       or p_plan->'reconciled'<>'false' or p_plan->'previous_stopped'<>'false'
      then raise exception 'BILLING_INVALID_SERIES'; end if;
  else
    if p_plan->'reconciled'<>'true' or p_plan->'previous_stopped'<>'true'
       or jsonb_typeof(p_plan->'last_issue_date')<>'string'
       or p_plan->>'last_issue_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or (p_plan->>'last_issue_date')::date>p_today
       or jsonb_typeof(p_plan->'last_reference')<>'string'
      then raise exception 'BILLING_INVALID_SERIES'; end if;
    previous_day:=(p_plan->>'last_issue_date')::date;
    suffix:=substring(p_plan->>'last_reference' from '[0-9]+$');
    if suffix is null or length(suffix)>15 then raise exception 'BILLING_INVALID_SERIES'; end if;
    v_last:=suffix::bigint;
    if v_last not between 1 and 999999999999998
       or (not dated and p_plan->>'last_reference'<>trainer_billing.series_number(v_prefix,v_last,v_digits))
      then raise exception 'BILLING_INVALID_SERIES'; end if;
  end if;
  proposed:=case when dated then trainer_billing.series_reference(
      p_plan,p_today,p_plan->>'last_reference',previous_day)
    else trainer_billing.series_number(v_prefix,v_last+1,v_digits) end;
  if p_plan->>'expected_next' is distinct from proposed
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  return v_last;
exception when data_exception then
  raise exception 'BILLING_INVALID_SERIES';
end $$;

-- Replace the two existing private functions in place for upgrades from 011.
-- Recompute using the *actual* issue date both at review and at persistence.
-- Do not touch the sequence, immutable archive, RLS or grants.
create or replace function trainer_billing.issue_snapshot(q trainer_billing.issue_tickets,p_trainer uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  opening trainer_billing.series_plans%rowtype;
  serial bigint;
  prior_day date;
  prior_number text;
  issue_day date:=(q.created_at at time zone 'Europe/Paris')::date;
  next_number text;
  s jsonb;
begin
  if q.expires_at<=clock_timestamp() or (clock_timestamp() at time zone 'Europe/Paris')::date<>issue_day
    then raise exception 'BILLING_REVIEW_EXPIRED'; end if;
  select * into opening from trainer_billing.series_plans
    where entity_id=q.entity_id and approved_at is not null and submitted_by=q.account_id;
  if not found then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  select a.sequence_value,a.issued_on,a.number into serial,prior_day,prior_number
    from trainer_billing.issued_records a
    where a.entity_id=q.entity_id order by a.sequence_value desc limit 1;
  if not found then
    serial:=opening.last_value;
    prior_day:=(opening.plan->>'last_issue_date')::date;
    prior_number:=opening.plan->>'last_reference';
  end if;
  if serial>=999999999999999 or prior_day>issue_day
     or (opening.plan ? 'period' and issue_day<(opening.plan->>'opening_day')::date)
    then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  next_number:=case when opening.plan ? 'period'
    then trainer_billing.series_reference(opening.plan,issue_day,prior_number,prior_day)
    else trainer_billing.series_number(opening.plan->>'prefix',serial+1,(opening.plan->>'min_digits')::integer) end;
  if q.original_id is null then
    s:=trainer_billing.invoice_payload(q,p_trainer,issue_day);
  else
    s:=trainer_billing.credit_payload(q,issue_day);
  end if;
  perform trainer_billing.check_manual_delivery(s,issue_day);
  s:=s||jsonb_build_object('version',2,'print_layout',2,'pdf_archive',1,'simulation',false,
    'document_id',q.document_id,'entity_id',q.entity_id,'revision',q.revision,
    'issued_on',issue_day,'issued_at',to_char(q.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'number',next_number,'sequence_value',serial+1);
  if q.snapshot_digest is not null and q.snapshot_digest<>sha256(convert_to(s::text,'UTF8'))
    then raise exception 'BILLING_REVIEW_CHANGED'; end if;
  return s;
end $$;

create or replace function trainer_billing.validate_archive() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  trainer uuid;
  actor uuid;
  opening trainer_billing.series_plans%rowtype;
  draft trainer_billing.documents%rowtype;
  previous_value bigint;
  previous_date date;
  previous_number text;
  expected_number text;
  totals jsonb;
  wire text;
  bill jsonb;
begin
  -- Same ordering as dispatch, including cross-company mission reservations.
  perform pg_advisory_xact_lock_shared(1946517362,1);
  select d.created_by,s.trainer_id into actor,trainer from trainer_billing.documents d
    join trainer_billing.pilot_seats s on s.user_id=d.created_by
    where d.entity_id=new.entity_id and d.id=new.document_id;
  if trainer is not null then
    perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||trainer::text,0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||new.entity_id::text,0));
  if exists(select from trainer_billing.issued_records
            where entity_id=new.entity_id and document_id=new.document_id)
    then raise exception 'BILLING_ARCHIVE_LOCKED'; end if;

  -- No independent mutable counter. A rejected or rolled-back insert never
  -- consumes a number. The opening remains frozen after the first insert.
  select * into opening from trainer_billing.series_plans
    where entity_id=new.entity_id and approved_at is not null;
  if not found or not trainer_billing.series_owner(new.entity_id,opening.submitted_by)
    then raise exception 'BILLING_ARCHIVE_SERIES'; end if;
  select sequence_value,issued_on,number into previous_value,previous_date,previous_number
    from trainer_billing.issued_records
    where entity_id=new.entity_id order by sequence_value desc limit 1;
  if not found then
    previous_value:=opening.last_value;
    previous_date:=(opening.plan->>'last_issue_date')::date;
    previous_number:=opening.plan->>'last_reference';
  end if;
  if new.sequence_value is distinct from previous_value+1 or new.sequence_value>999999999999999
     or new.issued_on is null or new.issued_on<coalesce(previous_date,date '0001-01-01')
     or new.issued_on>(statement_timestamp() at time zone 'Europe/Paris')::date
     or (opening.plan ? 'period' and new.issued_on<(opening.plan->>'opening_day')::date)
    then raise exception 'BILLING_ARCHIVE_SERIES'; end if;
  expected_number:=case when opening.plan ? 'period'
    then trainer_billing.series_reference(opening.plan,new.issued_on,previous_number,previous_date)
    else trainer_billing.series_number(opening.plan->>'prefix',new.sequence_value,(opening.plan->>'min_digits')::integer) end;
  if new.number is distinct from expected_number then raise exception 'BILLING_ARCHIVE_SERIES'; end if;

  select * into draft from trainer_billing.documents where entity_id=new.entity_id and id=new.document_id
    and created_by=actor and revision=new.revision and discarded_at is null for update;
  if not found or draft.customer_id is null or draft.net is null or draft.gross is null then raise exception 'BILLING_ARCHIVE_DRAFT'; end if;
  begin
    totals:=trainer_billing.draft_totals(draft.content);
  exception when data_exception or raise_exception then
    raise exception 'BILLING_ARCHIVE_DRAFT';
  end;
  if totals->'net' is distinct from to_jsonb(draft.net) or totals->'gross' is distinct from to_jsonb(draft.gross)
    then raise exception 'BILLING_ARCHIVE_DRAFT'; end if;

  -- No partial allocation is finalizable here. Every persisted reservation
  -- must still match the original draft and have no partial sibling.
  if jsonb_array_length(coalesce(draft.content->'missions','[]'::jsonb))<>(
    select count(*) from trainer_billing.draft_sources
      where entity_id=new.entity_id and document_id=new.document_id
  ) or exists(
    select from trainer_billing.draft_sources r
    where r.entity_id=new.entity_id and r.document_id=new.document_id
      and (r.source_user<>actor or r.trainer_id<>trainer or r.allocation<>'final'
        or not exists(select from jsonb_array_elements(draft.content->'missions') j
          where j->>'origin'=r.origin and j->>'id'=r.mission_id::text and j->>'allocation'=r.allocation)
        or exists(select from trainer_billing.draft_sources other
          where other.trainer_id=r.trainer_id and other.origin=r.origin
            and other.mission_id=r.mission_id and other.allocation='partial'))
  ) then raise exception 'BILLING_ARCHIVE_DRAFT'; end if;

  if coalesce(octet_length(new.snapshot),0)=0 or coalesce(octet_length(new.pdf),0)=0
     or coalesce(octet_length(new.ubl),0)=0 then raise exception 'BILLING_ARCHIVE_CONTENT'; end if;
  begin
    wire:=convert_from(new.snapshot,'UTF8');
    if not (wire is json object with unique keys) then raise exception 'BILLING_ARCHIVE_CONTENT'; end if;
    bill:=wire::jsonb;
  exception when data_exception then
    raise exception 'BILLING_ARCHIVE_CONTENT';
  end;
  if bill->'entity_id' is distinct from to_jsonb(new.entity_id)
     or bill->'document_id' is distinct from to_jsonb(new.document_id)
     or bill->'revision' is distinct from to_jsonb(new.revision)
     or bill->'number' is distinct from to_jsonb(new.number)
     or bill->'issued_on' is distinct from to_jsonb(new.issued_on)
     or bill->'customer_id' is distinct from to_jsonb(draft.customer_id)
     or bill->'content' is distinct from draft.content
     or jsonb_typeof(bill#>'{buyer,name}') is distinct from 'string'
     or btrim(bill#>>'{buyer,name}')=''
     or bill#>'{amounts,tax}' is distinct from totals->'tax'
     or bill#>'{amounts,net}' is distinct from to_jsonb(draft.net)
     or bill#>'{amounts,gross}' is distinct from to_jsonb(draft.gross)
    then raise exception 'BILLING_ARCHIVE_CONTENT'; end if;
  return new;
end $$;

-- Operators can authorize use of the feature before inviting the pilot to
-- start billing. This never approves a company, a plan or a real invoice.
create function trainer_billing.allow_self_series(p_slot integer,p_account uuid,p_trainer uuid,p_enabled boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare identity_key bytea; company uuid;
begin
  perform pg_advisory_xact_lock(1946517362,1);
  if p_enabled is null then raise exception 'PILOT_SEAT_MISMATCH'; end if;
  if p_enabled then
    select sha256(convert_to(lower(u.email),'UTF8')) into identity_key
      from auth.users u join public.trainers t on t.user_id=u.id and t.id=p_trainer
      where u.id=p_account and u.email_confirmed_at is not null and u.deleted_at is null
        and (u.banned_until is null or u.banned_until<=now())
        and not exists(select from public.trainers x where x.user_id=u.id and x.id<>t.id);
    if identity_key is null then raise exception 'PILOT_IDENTITY_REQUIRED'; end if;
  end if;
  update trainer_billing.setup_requests set self_series_account=identity_key
    where slot=p_slot and user_id=p_account and trainer_id=p_trainer
      and (not p_enabled or review_state<>'refused');
  if found then return; end if;
  if p_enabled then
    select m.entity_id into company from trainer_billing.memberships m
      where m.user_id=p_account and m.permission='owner'
      and not exists(select from trainer_billing.memberships x
        where x.user_id=p_account and x.entity_id<>m.entity_id);
    if company is null then raise exception 'PILOT_SEAT_MISMATCH'; end if;
  end if;
  update trainer_billing.pilot_seats set self_series_account=identity_key,self_series_issuer=company
    where slot=p_slot and user_id=p_account and trainer_id=p_trainer;
  if not found then raise exception 'PILOT_SEAT_MISMATCH'; end if;
end $$;
revoke all on function trainer_billing.allow_self_series(integer,uuid,uuid,boolean)
  from public,anon,authenticated,service_role,trainer_billing_writer;

-- Avoid locking an opening for a company with incomplete defaults or a
-- delivery channel outside the pilot. Invoice-specific checks still apply.
create function trainer_billing.series_checks(e trainer_billing.entities,p_day date)
returns text[] language plpgsql security invoker stable set search_path='' as $$
declare
  s jsonb:=e.settings;
  problems text[]:='{}';
begin
  if coalesce(s#>>'{print_identity,status}','') not in ('ei','company','other')
     or e.address !~ U&'[^[:space:]\00A0\202F]' or e.legal_name !~ U&'[^[:space:]\00A0\202F]'
    then problems:=array_append(problems,'identity'); end if;
  if coalesce(s->>'routing_address','') !~ ('^'||e.siren||'(_[A-Za-z0-9_]{1,100})?$')
      or lower(right(s->>'routing_address',8))='_replyto'
    then problems:=array_append(problems,'routing'); end if;
  if not trainer_billing.issuer_identifiers(e.siren,s->>'vat_number')
      or coalesce(s->>'tax_regime','') not in ('standard','franchise','training_exempt')
      or coalesce(s->>'reform_group','') not in ('sme_micro','large_eti')
      or (s->>'tax_regime'='standard' and (coalesce(s->>'vat_number','')=''
          or coalesce(s->>'tax_basis','') not in ('cash','debits')))
      or (s->>'tax_regime'='training_exempt' and s->'training_certificate' is distinct from 'true'::jsonb)
    then problems:=array_append(problems,'tax'); end if;
  if s->>'terms_days' is null or exists(select from unnest(array['default_terms','recovery_notice',
      'penalty_notice','discount_notice']) k where coalesce(s->>k,'') !~ U&'[^[:space:]\00A0\202F]')
    then problems:=array_append(problems,'payment'); end if;
  if s->'french_services' is distinct from 'true'::jsonb
    then problems:=array_append(problems,'scope'); end if;
  if s->>'reform_group' in ('sme_micro','large_eti') and s->>'tax_regime' in ('standard','franchise') then
    begin
      perform trainer_billing.check_manual_delivery(jsonb_build_object(
        'fiscal',s,'amounts',jsonb_build_object('lines',jsonb_build_array(
        jsonb_build_object('regime',s->>'tax_regime')))),p_day);
    exception when raise_exception then
      if sqlerrm<>'BILLING_PLATFORM_REQUIRED' then raise; end if;
      problems:=array_append(problems,'platform');
    end;
  end if;
  return problems;
end $$;
revoke all on function trainer_billing.series_checks(trainer_billing.entities,date)
  from public,anon,authenticated,service_role,trainer_billing_writer;

-- Keep the established API and the original RLS-checking writer. Only this
-- wrapper can approve the owner's plan and open the same issuer atomically.
grant trainer_billing_writer to current_user with inherit true, set true;
grant execute on function trainer_billing.series_request(text,jsonb) to current_user;
revoke execute on function trainer_billing.series_request(text,jsonb) from authenticated;
revoke trainer_billing_writer from current_user;

create function trainer_billing.series_transition(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid:=trainer_billing.uid();
  company uuid;
  current_plan trainer_billing.series_plans%rowtype;
  e trainer_billing.entities%rowtype;
  visible jsonb;
  requested_plan jsonb;
  problems text[];
  permitted boolean;
  live boolean;
begin
  if p_action='submit' then
    -- Compatibility with clients which can only save a proposal.
    return trainer_billing.series_request('submit',p_args);
  end if;
  if p_action is null or p_action not in ('status','activate')
     or jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>2540
     or jsonb_typeof(p_args->'p_entity') is distinct from 'string'
     or (p_action='status' and p_args-'p_entity'<>'{}')
    then raise exception 'BILLING_INVALID_SERIES'; end if;
  company:=(p_args->>'p_entity')::uuid;
  if p_action='activate' then
    if not exists(select from trainer_billing.access_grants() g where g.account_id=actor
        and g.entity_id=company and g.permission='owner') then return null; end if;
    if trainer_billing.jwt()->>'aal' is distinct from 'aal2' then
      raise insufficient_privilege using message='BILLING_SERIES_MFA_REQUIRED';
    end if;
    -- Exclusive first: never upgrade a shared lock while another request
    -- is submitting a competing proposal or issuing a document.
    perform pg_advisory_xact_lock(1946517362,1);
    perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||company::text,0));
  end if;
  visible:=trainer_billing.series_request('status',jsonb_build_object('p_entity',company));
  if visible is null then return null; end if;
  select * into strict e from trainer_billing.entities where id=company;
  select * into current_plan from trainer_billing.series_plans where entity_id=company;
  live:=exists(select from trainer_billing.live_issuers l where l.entity_id=company);
  permitted:=exists(select from trainer_billing.pilot_seats s join auth.users u on u.id=s.user_id
      where s.enabled and s.user_id=actor and s.self_series_issuer=company
        and s.self_series_account=sha256(convert_to(lower(u.email),'UTF8'))
        and not exists(select from trainer_billing.memberships m
          where m.user_id=actor and m.entity_id<>company))
    and (current_plan.entity_id is null or current_plan.submitted_by=actor);
  if p_action='status' and (not permitted or current_plan.approved_at is not null or live)
    then return visible; end if;
  if not permitted then raise exception 'BILLING_SERIES_UNAVAILABLE'; end if;
  if p_action='activate' then
    if not (p_args ?& array['revision','settings_revision']) or
       jsonb_typeof(p_args->'revision') not in ('null','string') or
       jsonb_typeof(p_args->'settings_revision')<>'number'
      then raise exception 'BILLING_INVALID_SERIES'; end if;
    requested_plan:=p_args-array['p_entity','revision','settings_revision'];
    if current_plan.approved_at is not null or live then
      -- A lost response can be acknowledged. A disabled live gate must
      -- never be re-opened, even by the original owner replaying the plan.
      if live and current_plan.approved_at is not null and current_plan.plan=requested_plan then
        return visible||jsonb_build_object('live',true);
      end if;
      raise exception 'BILLING_SERIES_LOCKED';
    end if;
    if p_args->>'revision' is distinct from current_plan.revision::text
       or p_args->'settings_revision' is distinct from to_jsonb(e.revision)
      then raise exception 'BILLING_SERIES_CHANGED'; end if;
  end if;
  if exists(select from trainer_billing.issued_records a where a.entity_id=company)
    then raise exception 'BILLING_SERIES_LOCKED'; end if;
  problems:=trainer_billing.series_checks(e,(clock_timestamp() at time zone 'Europe/Paris')::date);
  if p_action='status' then
    return visible||jsonb_build_object('can_activate',true,'revision',current_plan.revision,
      'settings_revision',e.revision,'setup_issues',problems);
  end if;
  if 'platform'=any(problems) then raise exception 'BILLING_PLATFORM_REQUIRED'; end if;
  if cardinality(problems)>0 then raise exception 'BILLING_SETTINGS_INCOMPLETE'; end if;
  visible:=trainer_billing.series_request('submit',p_args-array['revision','settings_revision']);
  if visible is null or visible->>'state' is distinct from 'pending'
      or visible-array['p_entity','state'] is distinct from requested_plan
    then raise exception 'BILLING_SERIES_CHANGED'; end if;
  select * into strict current_plan from trainer_billing.series_plans
    where entity_id=company and submitted_by=actor and approved_at is null and plan=requested_plan;
  perform trainer_billing.approve_series(company,current_plan.revision);
  insert into trainer_billing.live_issuers(entity_id) values(company);
  return visible||jsonb_build_object('state','approved','live',true);
exception when data_exception then
  raise exception 'BILLING_INVALID_SERIES';
end $$;
revoke all on function trainer_billing.series_transition(text,jsonb)
  from public,anon,authenticated,service_role,trainer_billing_writer;
grant execute on function trainer_billing.series_transition(text,jsonb) to authenticated;
create or replace function public.trainer_billing_series(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.series_transition(p_action,p_args);

do $closed$
begin
  if exists(select from trainer_billing.setup_requests where self_series_account is not null)
    or exists(select from trainer_billing.pilot_seats where self_series_account is not null)
    or has_function_privilege('authenticated','trainer_billing.series_request(text,jsonb)','execute')
    or has_function_privilege('authenticated','trainer_billing.allow_self_series(integer,uuid,uuid,boolean)','execute')
    or pg_has_role(current_user,'trainer_billing_writer','USAGE') or pg_has_role(current_user,'trainer_billing_writer','SET')
    then raise exception 'PILOT_ACTIVATION_INSTALLATION_NOT_CLOSED'; end if;
end $closed$;

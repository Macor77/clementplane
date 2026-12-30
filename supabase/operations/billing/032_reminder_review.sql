-- Isolated billing fixture only. No transport or production access is enabled.
-- Previous exact retries stay idempotent; all new decisions are serialized on
-- the invoice row, after membership and balance/case checks.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

create or replace function billing.action(p_entity uuid,p_document uuid,p_command uuid,p_kind text,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous billing.actions%rowtype; reminder billing.actions%rowtype; entry billing.actions%rowtype; d billing.documents%rowtype;
  b billing_api.balances%rowtype; payload jsonb:=p_data; amount numeric; customer uuid; version integer;
  digest bytea:=sha256(convert_to(jsonb_build_array(p_document,p_kind,p_data)::text,'UTF8'));
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_command is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>(case when p_kind='settings' then 195000 else 24000 end)
    then raise exception 'BILLING_INVALID_ACTION'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_entity::text||p_command::text,0));
  select * into previous from billing.actions where entity_id=p_entity and id=p_command;
  if found then
    if previous.actor<>auth.uid() or previous.digest<>digest then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
    return p_command;
  end if;
  if p_kind in ('settings','customer') then
    if p_document is not null or coalesce(length(btrim(p_data->>'name')),0) not between 1 and 250
      or coalesce(length(btrim(p_data->>'address')),0) not between 1 and 500 then raise exception 'BILLING_PARTY_REQUIRED'; end if;
    version:=(p_data->>'revision')::integer;
    if p_kind='settings' then
      if coalesce(auth.jwt()->>'aal','')<>'aal2' then raise insufficient_privilege using message='BILLING_SETTINGS_MFA_REQUIRED'; end if;
      if not exists(select from billing.memberships where entity_id=p_entity and user_id=auth.uid() and permission='owner') then
        raise insufficient_privilege using message='BILLING_OWNER_REQUIRED'; end if;
      if p_data ? 'print_identity' and not billing.valid_print_identity(p_data->'print_identity',(select siren from billing.entities where id=p_entity)) then
        raise exception 'BILLING_PRINT_IDENTITY';
      end if;
      update billing.entities set print_identity=coalesce(p_data->'print_identity',print_identity),legal_name=p_data->>'name',address=p_data->>'address',default_terms=p_data->>'terms',
        terms_days=(p_data->>'days')::integer,tax_regime=p_data->>'regime',notices=coalesce(p_data->>'notices',''),
        routing_address=coalesce(p_data->>'routing_address',routing_address),recovery_notice=coalesce(p_data->>'recovery_notice',recovery_notice),
        penalty_notice=coalesce(p_data->>'penalty_notice',penalty_notice),discount_notice=coalesce(p_data->>'discount_notice',discount_notice),
        reform_group=coalesce(p_data->>'reform_group',reform_group), french_services=coalesce((p_data->>'french_services')::boolean,french_services),
        training_certificate=coalesce((p_data->>'training_certificate')::boolean,training_certificate),tax_basis=coalesce(p_data->>'tax_basis',tax_basis),
        vat_number=coalesce(p_data->>'vat_number',''),revision=revision+1 where id=p_entity and revision=version;
    else
      customer := (p_data->>'id')::uuid;
      if p_data ? 'contacts' and (coalesce(btrim(p_data->>'email'),'') !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'
        or not billing.valid_contacts(p_data->'contacts',p_data->>'email')) then raise exception 'BILLING_CONTACT_DETAILS'; end if;
      insert into billing.customers as c(entity_id,id,legal_name,address,billing_email,payment_terms,terms_days,siren,vat_number,country,category,fiscal_verified,email_consent,foreign_french_vat,routing_address,contacts,recovery_notice,penalty_notice,discount_notice)
      select p_entity,customer,p_data->>'name',p_data->>'address',nullif(p_data->>'email',''),nullif(p_data->>'terms',''),
        nullif(p_data->>'days','')::integer,coalesce(p_data->>'siren',''),coalesce(p_data->>'vat_number',''),
        coalesce(p_data->>'country','FR'),coalesce(p_data->>'category','business'),coalesce((p_data->>'fiscal_verified')::boolean,false),coalesce((p_data->>'email_consent')::boolean,false),coalesce((p_data->>'foreign_french_vat')::boolean,false),coalesce(p_data->>'routing_address',''),coalesce(p_data->'contacts','[]'),
        nullif(btrim(p_data->>'recovery_notice'),''),nullif(btrim(p_data->>'penalty_notice'),''),nullif(btrim(p_data->>'discount_notice'),'')
        where version=0 or exists(select from billing.customers where entity_id=p_entity and id=customer and revision=version)
      on conflict(entity_id,id) do update set legal_name=excluded.legal_name,address=excluded.address,billing_email=excluded.billing_email,
        payment_terms=excluded.payment_terms,terms_days=excluded.terms_days,siren=excluded.siren,vat_number=excluded.vat_number,
        contacts=case when p_data ? 'contacts' then excluded.contacts else c.contacts end,
        country=excluded.country,category=excluded.category,fiscal_verified=excluded.fiscal_verified,email_consent=excluded.email_consent,foreign_french_vat=excluded.foreign_french_vat,routing_address=excluded.routing_address,
        recovery_notice=case when p_data ? 'recovery_notice' then excluded.recovery_notice else c.recovery_notice end,
        penalty_notice=case when p_data ? 'penalty_notice' then excluded.penalty_notice else c.penalty_notice end,
        discount_notice=case when p_data ? 'discount_notice' then excluded.discount_notice else c.discount_notice end,revision=c.revision+1 where c.revision=version;
    end if;
    if not found then raise exception 'BILLING_REVISION_CONFLICT'; end if;
    payload:=jsonb_build_object('id',coalesce(customer,p_entity),'revision',version+1);
  else
    select * into d from billing.documents where entity_id=p_entity and id=p_document and status='issued' for update;
    if not found or d.kind='credit' then raise exception 'BILLING_RECEIVABLE_REQUIRED'; end if;
    select * into strict b from billing_api.balances where entity_id=p_entity and id=p_document;
    -- Serialize the comparison with the write. An exact command replay
    -- already returned above, even if its first response was lost.
    if p_kind in ('payment','reverse') and p_data ? 'expected_remaining'
      and (p_data->>'expected_remaining')::numeric is distinct from b.remaining
      then raise exception 'BILLING_BALANCE_CHANGED'; end if;
    case p_kind
    when 'payment' then
      amount:=(p_data->>'amount')::numeric;
      if amount is null or amount not between 0.01 and b.remaining or scale(amount)>2
        or coalesce(p_data->>'method','') not in ('transfer','cheque','card','cash','other')
        or not coalesce(isfinite((p_data->>'date')::date) and (p_data->>'date')::date<=(clock_timestamp() at time zone 'Europe/Paris')::date,false)
        then raise exception 'BILLING_INVALID_PAYMENT'; end if;
      payload:=jsonb_build_object('amount',amount,'method',p_data->>'method','date',(p_data->>'date')::date,'reference',p_data->>'reference');
      if p_data ? 'rate_allocations' then
        if not billing.valid_payment_split(b.vat_breakdown,p_data->'rate_allocations',amount)
          then raise exception 'BILLING_INVALID_PAYMENT_SPLIT'; end if;
        payload:=payload||jsonb_build_object('rate_allocations',p_data->'rate_allocations');
      end if;
    when 'reverse' then
      if exists(select from billing.applied_deposits where entity_id=p_entity and deposit_id=p_document) then raise exception 'BILLING_APPLIED_DEPOSIT'; end if;
      select * into entry from billing.actions where entity_id=p_entity and document_id=p_document and id=(p_data->>'payment_id')::uuid and kind='payment';
      if not found or coalesce(length(btrim(p_data->>'reason')),0)=0 then raise exception 'BILLING_PAYMENT_REQUIRED'; end if;
      if exists(select from billing.actions a where a.entity_id=p_entity and a.document_id=p_document
          and a.kind='reverse' and a.data->>'payment_id'=entry.id::text)
        then raise exception 'BILLING_PAYMENT_REVERSED'; end if;
      payload:=jsonb_build_object('amount',entry.data->'amount','payment_id',entry.id,'reason',p_data->>'reason');
    when 'open_case' then
      if b.suspended or b.remaining<=0 or coalesce(p_data->>'type','') not in ('unpaid','dispute','safeguard','reorganization','liquidation')
        then raise exception 'BILLING_INVALID_CASE'; end if;
      if p_data - array['type','agent','deadline','judgment_date','claimed','evidence','note'] <> '{}' then raise exception 'BILLING_INVALID_CASE'; end if;
      if nullif(p_data->>'claimed','')::numeric < 0 then raise exception 'BILLING_INVALID_CASE'; end if;
      perform nullif(p_data->>'deadline','')::date, nullif(p_data->>'judgment_date','')::date;
    when 'case_action','close_case' then
      if not b.suspended or coalesce(length(btrim(p_data->>'note')),0)=0 then raise exception 'BILLING_CASE_REQUIRED'; end if;
      payload:=jsonb_build_object('note',p_data->>'note','evidence',p_data->>'evidence','deadline',nullif(p_data->>'deadline','')::date);
    when 'reminder' then
      if b.suspended or b.remaining<=0 then raise exception 'BILLING_REMINDER_SUSPENDED'; end if;
      -- The invoice row is locked above. A retry of the same command was handled first.
      select * into reminder from billing.actions
        where entity_id=p_entity and document_id=p_document and kind='reminder'
        order by at desc,id desc limit 1;
      if (p_data->>'previous_reminder')::uuid is distinct from reminder.id
         or (p_data ? 'expected_remaining' and (p_data->>'expected_remaining')::numeric is distinct from b.remaining)
      then raise exception 'BILLING_REMINDER_CHANGED'; end if;
      -- Manual acknowledgement is tied to the exact most recent entry. A second
      -- tab cannot reuse acknowledgement after another reminder is recorded.
      -- Clock anomalies are conservative: a future timestamp also needs review.
      if reminder.id is not null and reminder.at > clock_timestamp()-interval '24 hours'
         and p_data->>'acknowledged_recent_reminder' is distinct from reminder.id::text
      then raise exception 'BILLING_REMINDER_RECENT'; end if;
      if coalesce(length(btrim(p_data->>'subject')),0) not between 1 and 250
        or p_data->>'subject' ~ '[[:cntrl:]]' or coalesce(length(btrim(p_data->>'body')),0)=0
        or length(coalesce(p_data->>'to',''))>254
        or coalesce(p_data->>'to','') !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then raise exception 'BILLING_INVALID_REMINDER'; end if;
      payload:=jsonb_build_object('subject',p_data->>'subject','body',p_data->>'body','to',p_data->>'to','status','simulated',
        'reviewed_reminder',case when p_data->>'acknowledged_recent_reminder'=reminder.id::text then reminder.id else null end);
    else raise exception 'BILLING_UNKNOWN_ACTION'; end case;
  end if;
  insert into billing.actions(entity_id,id,document_id,kind,actor,data,digest) values(p_entity,p_command,p_document,p_kind,auth.uid(),payload,digest);
  return p_command;
end $$;

commit;

-- A separate gate per issuer. Enrollment and approved numbering never enable
-- finalization. Closing the gate preserves originals, balances and references.
create table trainer_billing.live_issuers(
  entity_id uuid primary key references trainer_billing.entities(id)
);
create trigger live_gate before insert or update or delete or truncate on trainer_billing.live_issuers
  for each statement execute function trainer_billing.change_gate();

-- A review creates no document, number or balance. Store only its digest,
-- the authenticated identity and the arguments needed to recompute it.
create table trainer_billing.issue_tickets(
  ticket uuid primary key,
  entity_id uuid not null references trainer_billing.entities(id),
  account_id uuid not null,
  document_id uuid not null,
  original_id uuid,
  reason text,
  revision integer not null check(revision>0),
  snapshot_digest bytea not null check(octet_length(snapshot_digest)=32),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  completed_at timestamptz,
  check((original_id is null and reason is null) or
        (original_id is not null and reason is not null and length(reason) between 1 and 500))
);
create index uncompleted_reviews on trainer_billing.issue_tickets(account_id,expires_at)
  where completed_at is null;
create unique index completed_once on trainer_billing.issue_tickets(entity_id,document_id)
  where completed_at is not null;

-- A full credit has its own immutable document and its own number. Retain the
-- reservation on the original. No client can create or edit a credit draft.
alter table trainer_billing.documents drop constraint documents_kind_check,
  add constraint documents_kind_check check(kind in ('invoice','credit'));
create policy credit_private on trainer_billing.documents as restrictive for all to trainer_billing_writer
  using(kind='invoice') with check(kind='invoice');
create table trainer_billing.credit_links(
  entity_id uuid not null,
  original_id uuid not null,
  credit_id uuid not null,
  primary key(entity_id,original_id),
  unique(entity_id,credit_id),
  check(original_id<>credit_id),
  foreign key(entity_id,original_id) references trainer_billing.issued_records(entity_id,document_id),
  foreign key(entity_id,credit_id) references trainer_billing.issued_records(entity_id,document_id)
);
alter table trainer_billing.live_issuers enable row level security;
alter table trainer_billing.issue_tickets enable row level security;
alter table trainer_billing.credit_links enable row level security;
revoke all on trainer_billing.live_issuers,trainer_billing.issue_tickets,trainer_billing.credit_links
  from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.freeze_credit() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'BILLING_ARCHIVE_LOCKED';
end $$;
create trigger keep_credit before update or delete on trainer_billing.credit_links
  for each row execute function trainer_billing.freeze_credit();
create trigger no_credit_truncate before truncate on trainer_billing.credit_links
  for each statement execute function trainer_billing.freeze_credit();

-- Serialize with activation, account suspension, all draft writes, payments
-- and archival. The service never needs to impersonate an authenticated user.
create function trainer_billing.issue_gate(p_entity uuid,p_account uuid,p_session boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare trainer uuid;
begin
  perform pg_advisory_xact_lock_shared(1946517362,1);
  if p_account is null or not trainer_billing.series_owner(p_entity,p_account)
     or (p_session and not exists(select from trainer_billing.access_grants() a
          where a.account_id=p_account and a.entity_id=p_entity and a.permission='owner'))
    then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if not exists(select from trainer_billing.live_issuers where entity_id=p_entity)
    then raise exception 'BILLING_ISSUE_DISABLED'; end if;
  select s.trainer_id into trainer from trainer_billing.pilot_seats s
    join public.trainers t on t.id=s.trainer_id and s.user_id=t.user_id
    where s.user_id=p_account and s.enabled for share of t;
  if not found then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing:'||trainer::text,0));
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||p_entity::text,0));
  return trainer;
end $$;

-- Read only assignments still belonging to this trainer. A digest covers
-- changes between the modal, rendering and finalization without exposing
-- the upstream mission record. Lock the selected assignments while posting.
create function trainer_billing.issue_sources(d trainer_billing.documents,p_trainer uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare
  link jsonb;
  mission uuid;
  projection jsonb;
  inputs jsonb:='[]';
begin
  for link in select value from jsonb_array_elements(d.content->'missions') order by value->>'id' loop
    mission:=(link->>'id')::uuid;
    if link->>'allocation' is distinct from 'final' or not exists(
      select from trainer_billing.draft_sources r where r.entity_id=d.entity_id and r.document_id=d.id
        and r.source_user=d.created_by and r.trainer_id=p_trainer and r.origin=link->>'origin'
        and r.mission_id=mission and r.allocation='final'
    ) or exists(select from trainer_billing.draft_sources r where r.trainer_id=p_trainer
      and r.origin=link->>'origin' and r.mission_id=mission and r.allocation='partial')
      then raise exception 'BILLING_MISSION_UNAVAILABLE'; end if;
    if link->>'origin'='personal' then
      select jsonb_build_array(p.id,p.formation,p.title,p.client_name,p.fee_unit,p.fee,p.dates,p.city,p.postal_code)
        into projection from public.trainer_personal_missions p
        where p.id=mission and p.trainer_id=p_trainer and p.owner_user_id=d.created_by
          and p.status='confirmed' for share of p;
    else
      select jsonb_build_array(m.id,m.organization_id,o.name,m.formation,m.intitule,m.cout_formateur,m.client,
        m.ville,m.code_postal,(select jsonb_agg(days.date order by days.date) from
          (select md.date from public.mission_dates md where md.mission_id=m.id for share of md) days))
        into projection from public.missions m
        join public.mission_formateurs mf on mf.mission_id=m.id
        join public.organizations o on o.id=m.organization_id
        where m.id=mission and mf.formateur_id=p_trainer and mf.statut='affecte'
          and m.statut<>'annulee' for share of m,mf,o;
    end if;
    if projection is null then raise exception 'BILLING_MISSION_UNAVAILABLE'; end if;
    inputs:=inputs||jsonb_build_array(projection);
  end loop;
  return encode(sha256(convert_to(inputs::text,'UTF8')),'hex');
end $$;

-- All values shown for confirmation are resolved again at commit.
-- A format and checksum check is not an entitlement to represent a business.
create function trainer_billing.issuer_identifiers(siren text,vat text) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
begin
  if coalesce(siren,'') !~ '^[0-9]{9}$' or siren='000000000' then return false; end if;
  if (select sum(n/10+n%10)%10 from (
      select substr(siren,i,1)::integer * case when i%2=0 then 2 else 1 end as n
      from generate_series(1,9) i
    ) digits)<>0 then return false; end if;
  return coalesce(vat,'')='' or vat ~ ('^FR[A-Z0-9]{2}'||siren||'$');
end $$;
revoke all on function trainer_billing.issuer_identifiers(text,text)
  from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.invoice_payload(q trainer_billing.issue_tickets,p_trainer uuid,p_day date)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  d trainer_billing.documents%rowtype;
  e trainer_billing.entities%rowtype;
  c trainer_billing.customers%rowtype;
  body jsonb;
  seller jsonb;
  buyer jsonb;
  totals jsonb;
  notices jsonb;
  first_day date;
  last_day date;
  deadline date;
  taxable boolean;
  training boolean;
begin
  select * into d from trainer_billing.documents where entity_id=q.entity_id and id=q.document_id
    and kind='invoice' and created_by=q.account_id and revision=q.revision and discarded_at is null for update;
  if not found or trainer_billing.is_issued(q.entity_id,q.document_id)
    then raise exception 'BILLING_REVISION_CONFLICT'; end if;
  select * into e from trainer_billing.entities where id=q.entity_id for share;
  select * into c from trainer_billing.customers where entity_id=q.entity_id and id=d.customer_id for share;
  if not found then raise exception 'BILLING_CUSTOMER_UNAVAILABLE'; end if;
  body:=d.content;
  seller:=e.settings;
  buyer:=c.data;
  if body?'buyer_revision' and body->'buyer_revision' is distinct from to_jsonb(c.revision)
    then raise exception 'BILLING_BUYER_CHANGED'; end if;
  if d.gross is null or d.gross<=0 or d.net is null or d.net<=0
    then raise exception 'BILLING_INVALID_TAX_OR_AMOUNT'; end if;
  totals:=trainer_billing.priced_lines(body->'lines');
  if totals->'net' is distinct from to_jsonb(d.net) or totals->'gross' is distinct from to_jsonb(d.gross)
    then raise exception 'BILLING_REVISION_CONFLICT'; end if;
  begin
    if totals->'lines'->0 ? 'service_dates' then
      select min(least(v::date,(l->>'period_start')::date)),max(v::date) into first_day,last_day
        from jsonb_array_elements(totals->'lines') l
        cross join lateral jsonb_array_elements_text(l->'service_dates') v;
    else
      if coalesce(body->>'service_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         or coalesce(body->>'service_start','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
        then raise exception 'BILLING_DATES_REQUIRED'; end if;
      last_day:=(body->>'service_date')::date;
      first_day:=coalesce(nullif(body->>'service_start','')::date,last_day);
    end if;
    if body->'due_auto'='true' then
      deadline:=p_day+coalesce((buyer->>'terms_days')::integer,(seller->>'terms_days')::integer);
    elsif body->>'due_date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      deadline:=(body->>'due_date')::date;
    end if;
    if deadline is null or deadline<p_day or last_day is null or first_day>last_day or last_day>p_day
      then raise exception 'BILLING_DATES_REQUIRED'; end if;
  exception when data_exception then
    raise exception 'BILLING_DATES_REQUIRED';
  end;
  select bool_or(l->>'regime'='standard'),bool_or(l->>'regime'='training_exempt') into taxable,training
    from jsonb_array_elements(totals->'lines') l;
  if totals->>'category' is distinct from 'service' or buyer->>'country' is distinct from 'FR'
     or buyer->>'category' is distinct from 'business' or buyer->'fiscal_verified' is distinct from 'true'::jsonb
     or seller->'french_services' is distinct from 'true'::jsonb
     or body->'special_validation'='true' or coalesce(body->>'service_framework','ordinary') not in ('ordinary','subcontract','joint')
    then raise exception 'BILLING_ISSUE_SCOPE'; end if;
  select jsonb_object_agg(k,coalesce(nullif(btrim(body->>k),''),nullif(btrim(buyer->>k),''),
       nullif(btrim(seller->>k),''))) into notices
    from unnest(array['recovery_notice','penalty_notice','discount_notice']) k;
  notices:=notices||jsonb_build_object('terms',coalesce(nullif(btrim(body->>'terms'),''),
       nullif(btrim(buyer->>'payment_terms'),''),nullif(btrim(seller->>'default_terms'),'')));
  if exists(select from jsonb_each_text(notices) n where coalesce(n.value,'') !~ U&'[^[:space:]\00A0\202F]')
     or exists(select from unnest(array[e.legal_name,e.address,
         coalesce(nullif(btrim(body->>'buyer_name'),''),buyer->>'legal_name'),
         coalesce(nullif(btrim(body->>'buyer_address'),''),buyer->>'address')]) field
         where coalesce(field,'') !~ U&'[^[:space:]\00A0\202F]')
     or not trainer_billing.issuer_identifiers(e.siren,seller->>'vat_number')
     or not trainer_billing.issuer_identifiers(buyer->>'siren',buyer->>'vat_number')
     or coalesce(seller#>>'{print_identity,status}','')=''
     or (body->'requires_nda'='true' and coalesce(seller#>>'{print_identity,nda}','')='')
     or (body->'requires_order'='true' and coalesce(btrim(body->>'reference'),'')='')
     or (training and seller->'training_certificate' is distinct from 'true'::jsonb)
     or (taxable and coalesce(btrim(seller->>'vat_number'),'')='')
     or buyer->>'siren'=e.siren
     or coalesce(seller->>'routing_address','') !~ ('^'||e.siren||'(_[A-Za-z0-9_]{1,100})?$')
     or coalesce(buyer->>'routing_address','') !~ ('^'||(buyer->>'siren')||'(_[A-Za-z0-9_]{1,100})?$')
     or lower(right(seller->>'routing_address',8))='_replyto' or lower(right(buyer->>'routing_address',8))='_replyto'
    then raise exception 'BILLING_MISSING_MENTIONS'; end if;
  return notices||jsonb_build_object(
    'kind','invoice','customer_id',d.customer_id,'buyer_revision',c.revision,'seller_revision',e.revision,
    'content',body,'amounts',totals,'service_date',last_day,'service_start',nullif(first_day,last_day),
    'due_date',deadline,'reference',body->>'reference','notes',body->>'notes','notices',seller->>'notices',
    'service_framework',coalesce(body->>'service_framework','ordinary'),'electronic_framework','ordinary',
    'missions',coalesce(body->'missions','[]'),'source_digest',trainer_billing.issue_sources(d,p_trainer),
    'seller',jsonb_build_object('siren',e.siren,'name',e.legal_name,'address',e.address,
      'print_identity',seller->'print_identity','vat_number',seller->>'vat_number',
      'routing_address',seller->>'routing_address'),
    'buyer',jsonb_build_object('siren',buyer->>'siren','country',buyer->>'country','category',buyer->>'category',
      'name',coalesce(nullif(btrim(body->>'buyer_name'),''),buyer->>'legal_name'),
      'address',coalesce(nullif(btrim(body->>'buyer_address'),''),buyer->>'address'),
      'office',nullif(btrim(body->>'buyer_office'),''),
      'email',coalesce(nullif(btrim(body->>'billing_email'),''),buyer->>'billing_email'),
      'vat_number',buyer->>'vat_number','routing_address',buyer->>'routing_address'),
    'fiscal',jsonb_build_object('reform_group',seller->>'reform_group','tax_basis',seller->>'tax_basis',
      'french_services',seller->'french_services','training_certificate',seller->'training_certificate',
      'fiscal_verified',buyer->'fiscal_verified','foreign_french_vat',buyer->'foreign_french_vat',
      'email_consent',buyer->'email_consent'='true' and
        (nullif(btrim(body->>'billing_email'),'') is null or body->>'billing_email'=buyer->>'billing_email')));
end $$;

-- Never reconstruct an original using today's customer or price settings.
create function trainer_billing.credit_payload(q trainer_billing.issue_tickets,p_day date)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  frozen jsonb;
  body jsonb;
begin
  select convert_from(a.snapshot,'UTF8')::jsonb into frozen
    from trainer_billing.issued_records a join trainer_billing.documents d
      on d.entity_id=a.entity_id and d.id=a.document_id
    where a.entity_id=q.entity_id and a.document_id=q.original_id and d.kind='invoice' and d.gross>0;
  if not found or frozen->>'kind' is distinct from 'invoice' or frozen->'simulation' is distinct from 'false'::jsonb
     or exists(select from trainer_billing.credit_links where entity_id=q.entity_id and original_id=q.original_id)
     or (select coalesce(sum(case when reverses is null then amount else -amount end),0)
         from trainer_billing.settlements where entity_id=q.entity_id and document_id=q.original_id)<>0
    then raise exception 'BILLING_CREDIT_UNAVAILABLE'; end if;
  body:=(frozen->'content')||jsonb_build_object('missions','[]'::jsonb,'notes',q.reason,
    'due_date',p_day,'due_auto',false);
  return (frozen-'source_digest')||jsonb_build_object('kind','credit','original_id',q.original_id,
    'original_number',frozen->>'number','original_date',frozen->>'issued_on','credit_reason',q.reason,
    'notes',null,'due_date',p_day,'missions','[]'::jsonb,'content',body);
end $$;

-- Run the identical pricing, identity, date and sequence checks in all
-- three phases. The timestamp reviewed by the user is stable down to ms.
create function trainer_billing.check_manual_delivery(s jsonb,issue_day date)
returns void language plpgsql immutable security invoker set search_path='' as $$
begin
  -- The manual delivery path must close for credits as well as invoices.
  if exists(select from jsonb_array_elements(s#>'{amounts,lines}') item
            where item->>'regime' in ('standard','franchise'))
     and (coalesce(s#>>'{fiscal,reform_group}','') not in ('sme_micro','large_eti')
       or issue_day>=case s#>>'{fiscal,reform_group}' when 'sme_micro' then date '2027-09-01'
                                                  else date '2026-09-01' end)
    then raise exception 'BILLING_PLATFORM_REQUIRED'; end if;
end $$;
revoke all on function trainer_billing.check_manual_delivery(jsonb,date)
  from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.issue_snapshot(q trainer_billing.issue_tickets,p_trainer uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  opening trainer_billing.series_plans%rowtype;
  serial bigint;
  prior_day date;
  issue_day date:=(q.created_at at time zone 'Europe/Paris')::date;
  next_number text;
  s jsonb;
begin
  if q.expires_at<=clock_timestamp() or (clock_timestamp() at time zone 'Europe/Paris')::date<>issue_day
    then raise exception 'BILLING_REVIEW_EXPIRED'; end if;
  select * into opening from trainer_billing.series_plans
    where entity_id=q.entity_id and approved_at is not null and submitted_by=q.account_id;
  if not found then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  select a.sequence_value,a.issued_on into serial,prior_day from trainer_billing.issued_records a
    where a.entity_id=q.entity_id order by a.sequence_value desc limit 1;
  if not found then
    serial:=opening.last_value;
    prior_day:=(opening.plan->>'last_issue_date')::date;
  end if;
  if serial>=999999999999999 or prior_day>issue_day then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  next_number:=trainer_billing.series_number(opening.plan->>'prefix',serial+1,(opening.plan->>'min_digits')::integer);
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

create function trainer_billing.completed_issue(q trainer_billing.issue_tickets)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',a.document_id,'number',a.number,'kind',d.kind)
  from trainer_billing.issued_records a join trainer_billing.documents d
    on d.entity_id=a.entity_id and d.id=a.document_id
  where a.entity_id=q.entity_id and a.document_id=q.document_id and a.snapshot_sha256=q.snapshot_digest
$$;

-- Authenticated entry point. Caller identity comes exclusively from the
-- session. No client-supplied snapshot, document bytes, number or totals.
create function trainer_billing.review_issue(p_action text,p_args jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid:=trainer_billing.uid();
  trainer uuid;
  q trainer_billing.issue_tickets%rowtype;
  s jsonb;
begin
  if actor is null then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>4096
    then raise exception 'BILLING_INVALID_ACTION'; end if;
  if p_action='review' then
    q.account_id:=actor;
    q.entity_id:=(p_args->>'p_entity')::uuid;
    if p_args?'p_original' then
      if p_args-array['p_entity','p_original','p_reason']<>'{}' or p_args->>'p_original' is null
         or jsonb_typeof(p_args->'p_reason') is distinct from 'string'
         or length(btrim(p_args->>'p_reason',E' \r\n\t')) not between 1 and 500
         or translate(p_args->>'p_reason',E'\r\n\t','') ~ '[[:cntrl:]]'
        then raise exception 'BILLING_INVALID_ACTION'; end if;
      q.reason:=btrim(p_args->>'p_reason',E' \r\n\t');
      q.original_id:=(p_args->>'p_original')::uuid;
      q.document_id:=gen_random_uuid();
      q.revision:=1;
    else
      if p_args-array['p_entity','p_document','p_revision']<>'{}' or p_args->>'p_document' is null
         or jsonb_typeof(p_args->'p_revision') is distinct from 'number'
         or p_args->>'p_revision' !~ '^[1-9][0-9]{0,9}$'
        then raise exception 'BILLING_INVALID_ACTION'; end if;
      q.document_id:=(p_args->>'p_document')::uuid;
      q.revision:=(p_args->>'p_revision')::integer;
    end if;
    delete from trainer_billing.issue_tickets
      where account_id=actor and completed_at is null and expires_at<=statement_timestamp();
    trainer:=trainer_billing.issue_gate(q.entity_id,actor,true);
    q.ticket:=gen_random_uuid();
    q.created_at:=clock_timestamp();
    q.expires_at:=q.created_at+interval '5 minutes';
    s:=trainer_billing.issue_snapshot(q,trainer);
    -- Reject unsupported electronic fields before requesting confirmation.
    perform trainer_billing.ubl(s);
    q.snapshot_digest:=sha256(convert_to(s::text,'UTF8'));
    insert into trainer_billing.issue_tickets(ticket,entity_id,account_id,document_id,original_id,reason,
        revision,snapshot_digest,created_at,expires_at)
      values(q.ticket,q.entity_id,q.account_id,q.document_id,q.original_id,q.reason,
        q.revision,q.snapshot_digest,q.created_at,q.expires_at);
    return jsonb_build_object('ticket',q.ticket,'snapshot',s,'expires_at',q.expires_at);
  elsif p_action='render' and p_args-'p_ticket'='{}' then
    select * into q from trainer_billing.issue_tickets
      where ticket=(p_args->>'p_ticket')::uuid and account_id=actor for update;
    if not found then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
    trainer:=trainer_billing.issue_gate(q.entity_id,actor,true);
    if q.completed_at is not null then
      return jsonb_build_object('completed',trainer_billing.completed_issue(q),'account_id',actor);
    end if;
    s:=trainer_billing.issue_snapshot(q,trainer);
    return jsonb_build_object('ticket',q.ticket,'snapshot',s,'expires_at',q.expires_at,'account_id',actor);
  end if;
  raise exception 'BILLING_INVALID_ACTION';
exception when data_exception then
  raise exception 'BILLING_INVALID_ACTION';
end $$;

-- Only the trusted renderer can present a PDF. Re-read all dependencies
-- after acquiring the locks, and commit all originals in one transaction.
create function trainer_billing.finish_issue(p_ticket uuid,p_account uuid,p_pdf text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  q trainer_billing.issue_tickets%rowtype;
  trainer uuid;
  s jsonb;
  rendered bytea;
  electronic bytea;
begin
  select * into q from trainer_billing.issue_tickets
    where ticket=p_ticket and account_id=p_account for update;
  if not found then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  trainer:=trainer_billing.issue_gate(q.entity_id,p_account,false);
  if q.completed_at is not null then return trainer_billing.completed_issue(q); end if;
  s:=trainer_billing.issue_snapshot(q,trainer);
  begin
    if coalesce(octet_length(p_pdf),0) not between 12 and 12000000 then raise exception 'BILLING_INVALID_PDF'; end if;
    rendered:=decode(p_pdf,'base64');
    if octet_length(rendered)>8388608 or substring(rendered from 1 for 5)<>convert_to('%PDF-','UTF8')
       or encode(substring(rendered from greatest(1,octet_length(rendered)-127)),'hex') !~ '2525454f46(09|20|0a|0d)*$'
      then raise exception 'BILLING_INVALID_PDF'; end if;
  exception when data_exception then
    raise exception 'BILLING_INVALID_PDF';
  end;
  electronic:=convert_to(trainer_billing.ubl(s),'UTF8');
  if clock_timestamp()>=q.expires_at or (clock_timestamp() at time zone 'Europe/Paris')::date<>(s->>'issued_on')::date
    then raise exception 'BILLING_REVIEW_EXPIRED'; end if;
  if not trainer_billing.series_owner(q.entity_id,q.account_id)
    then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if q.original_id is not null then
    insert into trainer_billing.documents(entity_id,id,customer_id,created_by,kind,content,net,gross,revision)
      values(q.entity_id,q.document_id,(s->>'customer_id')::uuid,q.account_id,'credit',s->'content',
        (s#>>'{amounts,net}')::numeric,(s#>>'{amounts,gross}')::numeric,q.revision);
  end if;
  insert into trainer_billing.issued_records(entity_id,document_id,revision,sequence_value,number,
    issued_on,snapshot,pdf,ubl) values(q.entity_id,q.document_id,q.revision,(s->>'sequence_value')::bigint,
    s->>'number',(s->>'issued_on')::date,convert_to(s::text,'UTF8'),rendered,electronic);
  if q.original_id is not null then
    insert into trainer_billing.credit_links(entity_id,original_id,credit_id)
      values(q.entity_id,q.original_id,q.document_id);
  end if;
  update trainer_billing.issue_tickets set completed_at=clock_timestamp() where ticket=q.ticket;
  return jsonb_build_object('id',q.document_id,'number',s->>'number','kind',s->>'kind');
exception when data_exception then
  raise exception 'BILLING_INVALID_ACTION';
end $$;

revoke all on function trainer_billing.freeze_credit(),trainer_billing.issue_gate(uuid,uuid,boolean),
  trainer_billing.issue_sources(trainer_billing.documents,uuid),
  trainer_billing.invoice_payload(trainer_billing.issue_tickets,uuid,date),
  trainer_billing.credit_payload(trainer_billing.issue_tickets,date),
  trainer_billing.issue_snapshot(trainer_billing.issue_tickets,uuid),
  trainer_billing.completed_issue(trainer_billing.issue_tickets),
  trainer_billing.review_issue(text,jsonb),trainer_billing.finish_issue(uuid,uuid,text)
  from public,anon,authenticated,service_role,trainer_billing_writer;
grant execute on function trainer_billing.review_issue(text,jsonb) to authenticated;
grant execute on function trainer_billing.finish_issue(uuid,uuid,text) to service_role;
create function public.trainer_billing_issue(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.review_issue(p_action,p_args);
create function public.trainer_billing_finalize(p_ticket uuid,p_account uuid,p_pdf text)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.finish_issue(p_ticket,p_account,p_pdf);
revoke all on function public.trainer_billing_issue(text,jsonb),public.trainer_billing_finalize(uuid,uuid,text)
  from public,anon,authenticated,service_role,trainer_billing_writer;
grant execute on function public.trainer_billing_issue(text,jsonb) to authenticated;
grant execute on function public.trainer_billing_finalize(uuid,uuid,text) to service_role;

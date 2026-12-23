-- A declaration by the issuer, never a provider acknowledgement.
create table trainer_billing.handoffs (
  entity_id uuid not null,
  document_id uuid not null,
  id uuid not null,
  recorded_by uuid not null,
  provider text not null check(length(provider) between 1 and 120),
  reference text not null check(length(reference) between 1 and 200),
  submitted_on date not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(entity_id,document_id),
  unique(entity_id,id),
  foreign key(entity_id,document_id) references trainer_billing.issued_records(entity_id,document_id)
);
create table trainer_billing.followup_commands (
  entity_id uuid not null,
  command_id uuid not null,
  actor uuid not null,
  document_id uuid not null,
  digest bytea not null check(octet_length(digest)=32),
  primary key(entity_id,command_id),
  foreign key(entity_id,document_id) references trainer_billing.issued_records(entity_id,document_id)
);
alter table trainer_billing.handoffs enable row level security;
alter table trainer_billing.followup_commands enable row level security;
revoke all on trainer_billing.handoffs,trainer_billing.followup_commands
  from public,anon,authenticated,service_role,trainer_billing_writer;
create function trainer_billing.keep_handoff() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  raise exception 'BILLING_HANDOFF_LOCKED';
end $$;
revoke all on function trainer_billing.keep_handoff() from public,anon,authenticated,service_role,trainer_billing_writer;
create trigger keep_handoff before update or delete or truncate on trainer_billing.handoffs
  for each statement execute function trainer_billing.keep_handoff();

create function trainer_billing.is_live(p_entity uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from trainer_billing.live_issuers l where l.entity_id=p_entity)
$$;
revoke all on function trainer_billing.is_live(uuid) from public,anon,authenticated,service_role;
grant execute on function trainer_billing.is_live(uuid) to trainer_billing_writer;

create function trainer_billing.followup(p_action text,p_args jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare
  actor_id uuid:=trainer_billing.uid();
  company uuid;
  doc uuid;
  cmd uuid;
  extras jsonb;
  payload_hash bytea;
  prior trainer_billing.followup_commands%rowtype;
  rec trainer_billing.settlements%rowtype;
  issued date;
  label text;
  buyer text;
  category text;
  total numeric;
  paid numeric;
  credited boolean;
  booked date;
  receipts jsonb;
  handoff jsonb;
  invalid text:=case when p_action='handoff' then 'BILLING_INVALID_HANDOFF' else 'BILLING_INVALID_SETTLEMENT' end;
begin
  if actor_id is null or jsonb_typeof(p_args) is distinct from 'object' or octet_length(p_args::text)>4096
    or coalesce(p_action,'') not in ('pay','reverse','handoff','detail','download')
    then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  company:=(p_args->>'p_entity')::uuid;
  doc:=(p_args->>'p_document')::uuid;
  extras:=p_args-array['p_entity','p_document'];
  perform pg_advisory_xact_lock_shared(1946517362,1);
  if not exists(select from trainer_billing.access_grants() g
       where g.entity_id=company and g.permission='owner' and g.account_id=actor_id)
    then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_action not in ('detail','download') then
    perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||company::text,0));
    if not trainer_billing.is_live(company) then raise exception 'BILLING_ISSUE_DISABLED'; end if;
  end if;
  select a.number,a.issued_on,d.gross,convert_from(a.snapshot,'UTF8')::jsonb#>>'{buyer,name}',
      coalesce(convert_from(a.snapshot,'UTF8')::jsonb->>'kind','invoice'),
      exists(select from trainer_billing.credit_links c where c.entity_id=company and c.original_id=doc)
    into label,issued,total,buyer,category,credited
    from trainer_billing.issued_records a join trainer_billing.documents d
      on d.entity_id=a.entity_id and d.id=a.document_id
    where a.entity_id=company and a.document_id=doc
      and convert_from(a.snapshot,'UTF8')::jsonb->'simulation'='false'::jsonb;
  if not found then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_action='download' then
    if extras-'p_format'<>'{}' or coalesce(extras->>'p_format','') not in ('pdf','ubl')
      then raise exception 'BILLING_INVALID_ACTION'; end if;
    return (select jsonb_build_object('number',label,
      'content',replace(encode(case when extras->>'p_format'='pdf' then a.pdf else a.ubl end,'base64'),chr(10),''),
      'sha256',encode(case when extras->>'p_format'='pdf' then a.pdf_sha256 else a.ubl_sha256 end,'hex'))
      from trainer_billing.issued_records a where a.entity_id=company and a.document_id=doc);
  elsif p_action='detail' then
    if extras<>'{}' then raise exception 'BILLING_INVALID_ACTION'; end if;
  else
    cmd:=(extras->>'p_command')::uuid;
    if cmd is null then raise exception using message=invalid; end if;
    extras:=extras-'p_command';
    payload_hash:=sha256(convert_to(jsonb_build_array(p_action,extras)::text,'UTF8'));
    select * into prior from trainer_billing.followup_commands where entity_id=company and command_id=cmd;
    if found then
      if prior.actor<>actor_id or prior.document_id<>doc or prior.digest<>payload_hash
        then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
    else
      if p_action in ('pay','handoff') then
        if coalesce(extras->>'p_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then raise exception using message=invalid; end if;
        booked:=(extras->>'p_date')::date;
        if booked<issued or booked>(statement_timestamp() at time zone 'Europe/Paris')::date
          then raise exception using message=invalid; end if;
      end if;
      if p_action='handoff' then
        if extras-array['p_date','p_provider','p_reference']<>'{}'
          or jsonb_typeof(extras->'p_provider') is distinct from 'string'
          or jsonb_typeof(extras->'p_reference') is distinct from 'string'
          or length(btrim(extras->>'p_provider')) not between 1 and 120
          or length(btrim(extras->>'p_reference')) not between 1 and 200
          or ((extras->>'p_provider')||(extras->>'p_reference')) ~ '[[:cntrl:]]'
          or exists(select from trainer_billing.handoffs where entity_id=company and document_id=doc)
          then raise exception 'BILLING_INVALID_HANDOFF'; end if;
        insert into trainer_billing.handoffs(entity_id,document_id,id,recorded_by,provider,reference,submitted_on)
          values(company,doc,cmd,actor_id,btrim(extras->>'p_provider'),btrim(extras->>'p_reference'),booked);
      elsif p_action='pay' then
        if extras-array['p_date','p_amount','p_method']<>'{}'
          or jsonb_typeof(extras->'p_amount') is distinct from 'number'
          or coalesce(extras->>'p_method','') not in ('transfer','cheque','cash','card','other')
          then raise exception 'BILLING_INVALID_SETTLEMENT'; end if;
        insert into trainer_billing.settlements(entity_id,document_id,id,recorded_by,received_on,method,amount)
          values(company,doc,cmd,actor_id,booked,extras->>'p_method',(extras->>'p_amount')::numeric);
      else
        select * into rec from trainer_billing.settlements where entity_id=company and document_id=doc
          and id=(extras->>'p_receipt')::uuid and reverses is null;
        if not found or extras-'p_receipt'<>'{}' then raise exception 'BILLING_INVALID_SETTLEMENT'; end if;
        insert into trainer_billing.settlements(entity_id,document_id,id,recorded_by,received_on,method,amount,reverses)
          values(company,doc,cmd,actor_id,rec.received_on,rec.method,rec.amount,rec.id);
      end if;
      insert into trainer_billing.followup_commands(entity_id,command_id,actor,document_id,digest)
        values(company,cmd,actor_id,doc,payload_hash);
    end if;
  end if;
  select coalesce(sum(r.amount) filter(where rev.id is null),0),
    coalesce(jsonb_agg(jsonb_build_object('id',r.id,'received_on',r.received_on,'amount',r.amount,
      'method',r.method,'reversed',rev.id is not null) order by r.recorded_at,r.id),'[]'::jsonb)
    into paid,receipts from trainer_billing.settlements r
    left join trainer_billing.settlements rev on rev.entity_id=r.entity_id
      and rev.document_id=r.document_id and rev.reverses=r.id
    where r.entity_id=company and r.document_id=doc and r.reverses is null;
  select jsonb_build_object('provider',h.provider,'reference',h.reference,'submitted_on',h.submitted_on)
    into handoff from trainer_billing.handoffs h where h.entity_id=company and h.document_id=doc;
  return jsonb_build_object('id',doc,'number',label,'kind',category,'customer',buyer,'gross',total,
    'paid',paid,'remaining',case when credited or category='credit' then 0 else total-paid end,
    'issued_on',issued,'credited',credited,'receipts',receipts,'handoff',handoff);
exception when data_exception or check_violation then
  raise exception using message=invalid;
end $$;
revoke all on function trainer_billing.followup(text,jsonb) from public,anon,authenticated,service_role,trainer_billing_writer;
grant execute on function trainer_billing.followup(text,jsonb) to authenticated;
create function public.trainer_billing_followup(p_action text,p_args jsonb)
returns jsonb language sql volatile security invoker set search_path=''
return trainer_billing.followup(p_action,p_args);
revoke all on function public.trainer_billing_followup(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.trainer_billing_followup(text,jsonb) to authenticated;

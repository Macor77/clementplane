-- Private append-only evidence of a receipt or correction. No grants to the
-- web app. Never notify a provider or infer that a transfer has cleared.
create table trainer_billing.settlements (
  entity_id uuid not null,
  document_id uuid not null,
  id uuid not null,
  recorded_by uuid not null,
  received_on date not null,
  method text not null check(method in ('transfer','cheque','cash','card','other')),
  amount numeric not null check(amount>0 and amount<1000000000000000 and amount=round(amount,2)),
  reverses uuid,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(entity_id,document_id,id),
  unique(entity_id,id),
  unique(entity_id,document_id,reverses),
  foreign key(entity_id,document_id) references trainer_billing.issued_records(entity_id,document_id),
  foreign key(entity_id,document_id,reverses) references trainer_billing.settlements(entity_id,document_id,id)
);
alter table trainer_billing.settlements enable row level security;
revoke all on trainer_billing.settlements from public,anon,authenticated,service_role,trainer_billing_writer;

create function trainer_billing.guard_settlement() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  issued date;
  gross numeric;
  paid numeric;
  original trainer_billing.settlements%rowtype;
begin
  if tg_op<>'INSERT' then raise exception 'BILLING_SETTLEMENT_LOCKED'; end if;
  perform pg_advisory_xact_lock_shared(1946517362,1);
  perform pg_advisory_xact_lock(hashtextextended('trainer_billing_entity:'||new.entity_id::text,0));
  select a.issued_on,d.gross into issued,gross
    from trainer_billing.issued_records a join trainer_billing.documents d
      on d.entity_id=a.entity_id and d.id=a.document_id
    where a.entity_id=new.entity_id and a.document_id=new.document_id;
  if not found or exists(select from trainer_billing.credit_links c where c.entity_id=new.entity_id
          and new.document_id in (c.credit_id,c.original_id))
     or new.received_on<issued
     or new.received_on>(statement_timestamp() at time zone 'Europe/Paris')::date
     or not trainer_billing.series_owner(new.entity_id,new.recorded_by)
    then raise exception 'BILLING_INVALID_SETTLEMENT'; end if;
  new.recorded_at:=clock_timestamp();
  if new.reverses is not null then
    select * into original from trainer_billing.settlements
      where entity_id=new.entity_id and document_id=new.document_id and id=new.reverses;
    if not found or original.reverses is not null or original.amount<>new.amount
        or original.method<>new.method or original.received_on<>new.received_on
        or exists(select from trainer_billing.settlements
          where entity_id=new.entity_id and document_id=new.document_id and reverses=new.reverses)
      then raise exception 'BILLING_INVALID_SETTLEMENT'; end if;
  else
    select coalesce(sum(case when reverses is null then amount else -amount end),0) into paid
      from trainer_billing.settlements where entity_id=new.entity_id and document_id=new.document_id;
    if paid+new.amount>gross then raise exception 'BILLING_INVALID_SETTLEMENT'; end if;
  end if;
  return new;
end $$;
revoke all on function trainer_billing.guard_settlement() from public,anon,authenticated,service_role,trainer_billing_writer;
create trigger check_settlement before insert or update or delete on trainer_billing.settlements
  for each row execute function trainer_billing.guard_settlement();
create trigger keep_settlements before truncate on trainer_billing.settlements
  for each statement execute function trainer_billing.guard_settlement();

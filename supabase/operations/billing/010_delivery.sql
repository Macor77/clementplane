begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
create function billing.delivery_plan(s jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare
  f jsonb:=s->'fiscal'; b jsonb:=s->'buyer'; channel text:='review'; report text:='none'; payment text:='none';
  reason text:='qualification'; active boolean; training boolean; mixed boolean; taxed boolean;
begin
  select bool_and(value->>'regime'='training_exempt'),bool_or(value->>'regime'='training_exempt'),
    bool_or(value->>'regime'='standard') into training,mixed,taxed from jsonb_each(s->'amounts'->'vat_breakdown');
  active:=case f->>'reform_group' when 'large_eti' then (s->>'issued_on')::date>=date '2026-09-01'
    when 'sme_micro' then (s->>'issued_on')::date>=date '2027-09-01' end;
  if b->>'category'='public' and b->>'country'='FR' then channel:='chorus';reason:='public';
  elsif f->>'french_services'='true' and f->>'fiscal_verified'='true' and active is not null then
    if b->>'category'='public' then reason:='territoriality_review';
    elsif b->>'country'<>'FR' and f->>'foreign_french_vat' is distinct from 'true' then reason:='territoriality_review';report:='review';
    elsif training and f->>'training_certificate'='true' then channel:='direct';reason:='training_exempt';
    elsif mixed then reason:='exemption_review';
    elsif b->>'category'='business' and b->>'country'='FR' and nullif(b->>'siren','') is null then reason:='missing_siren';
    elsif not active then channel:='direct';reason:='before_mandate';
    elsif b->>'category'='business' and b->>'country'='FR' then channel:='platform';reason:='domestic_b2b';
    elsif b->>'category'='individual' and b->>'country'='FR' then channel:='direct';reason:='b2c';report:='b2c';
    elsif b->>'country'<>'FR' and b->>'category' in ('business','individual') then
      report:=case b->>'category' when 'business' then 'b2bint' else 'b2c' end;channel:='direct';reason:=report;
    end if;
    if active and taxed and channel in ('direct','platform') and not training then
      payment:=case f->>'tax_basis' when 'cash' then 'by_rate' when 'debits' then 'none' else 'review' end;
    end if;
  end if;
  if channel='platform' and (coalesce(b->>'routing_address','')='' or coalesce(s->'seller'->>'routing_address','')=''
    or not starts_with(b->>'routing_address',b->>'siren') or coalesce(s->>'recovery_notice','')=''
    or coalesce(s->>'penalty_notice','')='' or coalesce(s->>'discount_notice','')=''
    or coalesce(s->>'service_framework','ordinary') not in ('ordinary','subcontract','joint')) then channel:='review';reason:='routing_or_terms'; end if;
  if channel='direct' then
    if f->>'email_consent'='true' and coalesce(b->>'email','') ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      channel:='email';
    else channel:='manual'; end if;
  end if;
  if channel='review' and reason in ('qualification','exemption_review','territoriality_review','missing_siren') then
    report:='review';payment:='review';
  end if;
  return jsonb_build_object('channel',channel,'reason',reason,'transactions',report,'payments',payment);
end $$;

create table billing.dispatches (
 entity_id uuid not null, document_id uuid not null, id uuid not null, actor uuid not null, at timestamptz not null default clock_timestamp(),
 plan jsonb not null, state text not null check(state='simulated'), xml_bytes bytea,
 sha256 bytea generated always as(sha256(xml_bytes)) stored,
 primary key(entity_id,document_id),unique(entity_id,id),foreign key(entity_id,document_id) references billing.documents(entity_id,id)
);
alter table billing.dispatches enable row level security;
create policy read_delivery on billing.dispatches for select to authenticated,billing_writer using(billing.permitted(entity_id,false));
create policy write_delivery on billing.dispatches for insert to billing_writer with check(billing.permitted(entity_id,true) and actor=auth.uid());
create trigger preserve_delivery before update or delete on billing.dispatches for each row execute function billing.guard_history();
revoke all on billing.dispatches from public,anon,authenticated,service_role;
grant select,insert on billing.dispatches to billing_writer;
grant select on billing.dispatches to authenticated;

create function billing_api.delivery(p_entity uuid,p_document uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('plan',billing.delivery_plan(d.snapshot),'state',t.state,'at',t.at,
   'xml',convert_from(t.xml_bytes,'UTF8'),'sha256',encode(t.sha256,'hex')) from billing.documents d
   left join billing.dispatches t on t.entity_id=d.entity_id and t.document_id=d.id
   where d.entity_id=p_entity and d.id=p_document and d.status='issued'
$$;
create function billing.prepare_delivery(p_entity uuid,p_document uuid,p_command uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare d billing.documents%rowtype; plan jsonb; xml_bytes bytea;
begin
 if not billing.permitted(p_entity,true) or p_command is null then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
 select * into strict d from billing.documents where entity_id=p_entity and id=p_document and status='issued' for update;
 plan:=billing.delivery_plan(d.snapshot);
 if plan->>'channel' not in ('email','platform') then raise exception 'BILLING_ROUTE_REQUIRES_REVIEW'; end if;
 if plan->>'channel'='platform' then xml_bytes:=convert_to(billing.ubl(d.snapshot),'UTF8'); end if;
 insert into billing.dispatches(entity_id,document_id,id,actor,plan,state,xml_bytes)
 values(p_entity,p_document,p_command,auth.uid(),plan,'simulated',xml_bytes) on conflict(entity_id,document_id) do nothing;
 return billing_api.delivery(p_entity,p_document);
end $$;
create function billing_api.prepare_delivery(p_entity uuid,p_document uuid,p_command uuid) returns jsonb language sql security invoker set search_path='' as $$
 select billing.prepare_delivery(p_entity,p_document,p_command)
$$;
grant create on schema billing to billing_writer;
alter function billing.prepare_delivery(uuid,uuid,uuid) owner to billing_writer;
revoke create on schema billing from billing_writer;
revoke all on function billing.delivery_plan(jsonb),billing.prepare_delivery(uuid,uuid,uuid),billing_api.delivery(uuid,uuid),
 billing_api.prepare_delivery(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing.delivery_plan(jsonb),billing_api.delivery(uuid,uuid) to authenticated,billing_writer;
grant execute on function billing.prepare_delivery(uuid,uuid,uuid),billing_api.prepare_delivery(uuid,uuid,uuid) to authenticated;
commit;

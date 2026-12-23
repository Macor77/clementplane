begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;
create table billing.applied_deposits (
  entity_id uuid not null, deposit_id uuid not null, document_id uuid not null,
  primary key(entity_id,deposit_id),
  foreign key(entity_id,deposit_id) references billing.documents(entity_id,id),
  foreign key(entity_id,document_id) references billing.documents(entity_id,id)
);
alter table billing.applied_deposits enable row level security;
create policy read_deposits on billing.applied_deposits for select to authenticated,billing_writer using(billing.permitted(entity_id,false));
create policy append_deposits on billing.applied_deposits for insert to billing_writer with check(billing.permitted(entity_id,true));
create trigger preserve_applied before update or delete on billing.applied_deposits for each row execute function billing.guard_history();
revoke all on billing.applied_deposits from public,anon,authenticated,service_role;
grant select on billing.applied_deposits to authenticated,billing_writer;
grant insert on billing.applied_deposits to billing_writer;
create unique index billing_one_replacement on billing.documents(entity_id,original_id) where kind='correction' and status='issued';
create index billing_issued_credits on billing.documents(entity_id,original_id) where kind='credit' and status='issued';
create function billing.adjust_totals(d billing.documents,total jsonb,p_post boolean default true) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare ref billing_api.balances%rowtype; acc jsonb:='[]'; dep record; ids jsonb:=coalesce(d.content->'deposits','[]');
  band record; bands jsonb:=total->'vat_breakdown'; base numeric; band_tax numeric; rate_pct numeric;
  net numeric:=(total->>'net')::numeric; tax numeric:=(total->>'tax')::numeric;
begin
  if jsonb_typeof(ids) is distinct from 'array' or jsonb_array_length(ids)>50 then raise exception 'BILLING_INVALID_DEPOSITS'; end if;
  if d.original_id is not null then
    -- Serialize partial credits and replacements against the same issued
    -- original. Read the balances only after acquiring its lock.
    perform 1 from billing.documents where entity_id=d.entity_id and id=d.original_id for update;
    select * into ref from billing_api.balances where entity_id=d.entity_id and id=d.original_id and customer_id=d.customer_id;
    if not found then raise exception 'BILLING_ORIGINAL_UNAVAILABLE'; end if;
    if d.kind='credit' and ((total->>'gross')::numeric<=0 or (total->>'gross')::numeric>ref.gross-ref.applied or exists(
      select from billing.applied_deposits where entity_id=d.entity_id and deposit_id=d.original_id))
      then raise exception 'BILLING_CREDIT_LIMIT'; end if;
    if d.kind='correction' and ref.applied<>ref.gross then raise exception 'BILLING_CREDIT_ORIGINAL_FIRST'; end if;
    if d.kind='correction' and exists(
      select from billing.documents c where c.entity_id=d.entity_id and c.original_id=d.original_id
        and c.kind='correction' and c.status='issued')
      then raise exception 'BILLING_CORRECTION_EXISTS'; end if;
    -- Use frozen amounts after deposits, independently of payments. Each
    -- issued credit has its own rounding. Never recompute VAT on the sum
    -- of several credits or move a cent between regimes to balance them.
    for band in
      with credits as (
        select v.key,v.value from billing.documents c
          cross join lateral jsonb_each(c.snapshot#>'{amounts,vat_breakdown}') v
          where c.entity_id=d.entity_id and c.original_id=d.original_id
            and c.kind='credit' and c.status='issued'
        union all
        select v.key,v.value from jsonb_each(bands) v where d.kind='credit'
      )
      select key,sum((value->>'net')::numeric) used_net,sum((value->>'tax')::numeric) used_tax
        from credits group by key order by key
    loop
      base:=(ref.vat_breakdown->band.key->>'net')::numeric-band.used_net;
      band_tax:=(ref.vat_breakdown->band.key->>'tax')::numeric-band.used_tax;
      rate_pct:=(ref.vat_breakdown->band.key->>'rate')::numeric;
      if base is null or band_tax is null or base<0 then raise exception 'BILLING_CREDIT_TAX_LIMIT'; end if;
      if band_tax<0 then raise exception 'BILLING_CREDIT_TAX_LIMIT'; end if;
      -- Keep the rest creditable, possibly in several pieces. At 20%,
      -- each cent of VAT needs at least 3 cents of base (half a cent
      -- rounds up). Above 50%, apply the converse bound to base minus
      -- VAT, where a tie rounds down. Do not require a single last credit.
      if (rate_pct>0 and rate_pct<50 and base<band_tax*ceil(50/rate_pct))
        or (rate_pct>=50 and rate_pct<100 and base<(base-band_tax)*(floor(50/(100-rate_pct))+1))
        or (base=0 and band_tax<>0)
        then raise exception 'BILLING_CREDIT_ROUNDING'; end if;
    end loop;
  end if;
  if (select count(*)<>count(distinct value) from jsonb_array_elements_text(ids)) then raise exception 'BILLING_INVALID_DEPOSITS'; end if;
  for dep in select value::uuid id from jsonb_array_elements_text(ids) order by value loop
    if d.kind not in ('invoice','correction') then raise exception 'BILLING_INVALID_DEPOSITS'; end if;
    perform 1 from billing.documents where entity_id=d.entity_id and id=dep.id for update;
    select * into ref from billing_api.balances where entity_id=d.entity_id and id=dep.id and kind='deposit'
      and customer_id=d.customer_id and remaining=0 and applied=0;
    if not found then raise exception 'BILLING_DEPOSIT_UNAVAILABLE'; end if;
    if exists(select from billing.applied_deposits where entity_id=d.entity_id and deposit_id=dep.id) then raise exception 'BILLING_DEPOSIT_UNAVAILABLE'; end if;
    if p_post then insert into billing.applied_deposits values(d.entity_id,dep.id,d.id); end if;
    for band in select b.* from billing.documents original cross join lateral jsonb_each(original.snapshot->'amounts'->'vat_breakdown') b
      where original.entity_id=d.entity_id and original.id=dep.id loop
      base:=coalesce((bands->band.key->>'net')::numeric,0)-(band.value->>'net')::numeric;
      if base<0 or not (bands ? band.key) then raise exception 'BILLING_DEPOSIT_EXCEEDS_TOTAL'; end if;
      band_tax:=round(base*(band.value->>'rate')::numeric/100,2);
      bands:=jsonb_set(bands,array[band.key],band.value||jsonb_build_object('net',base,'tax',band_tax));
    end loop;
    select net-(snapshot->'amounts'->>'net')::numeric,tax-(snapshot->'amounts'->>'tax')::numeric,
      acc||jsonb_build_array(jsonb_build_object('id',id,'number',number,'issued_on',snapshot->'issued_on','amounts',snapshot->'amounts'))
      into net,tax,acc from billing.documents where entity_id=d.entity_id and id=dep.id;
  end loop;
  if net<0 or tax<0 then raise exception 'BILLING_DEPOSIT_EXCEEDS_TOTAL'; end if;
  select sum((value->>'net')::numeric),sum((value->>'tax')::numeric) into net,tax from jsonb_each(bands);
  return total || jsonb_build_object('net',net,'tax',tax,'gross',net+tax,'deposits',acc,'vat_breakdown',bands);
end $$;
revoke all on function billing.adjust_totals(billing.documents,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function billing.adjust_totals(billing.documents,jsonb,boolean) to billing_writer;
create view billing_api.available_deposits with (security_invoker=true) as
select b.* from billing_api.balances b where b.kind='deposit' and b.remaining=0 and b.applied=0
 and not exists(select from billing.applied_deposits a where a.entity_id=b.entity_id and a.deposit_id=b.id);
revoke all on billing_api.available_deposits from public,anon,authenticated,service_role;
grant select on billing_api.available_deposits to authenticated;
create function billing.preview_document(p_entity uuid,p_customer uuid,p_kind text,p_original uuid,p_content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d billing.documents%rowtype;
begin
  if not billing.permitted(p_entity,false) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  d.entity_id:=p_entity;d.customer_id:=p_customer;d.kind:=p_kind;d.original_id:=p_original;d.content:=p_content;
  return billing.adjust_totals(d,billing.priced_lines(p_content->'lines'),false);
end $$;
grant create on schema billing to billing_writer;
alter function billing.preview_document(uuid,uuid,text,uuid,jsonb) owner to billing_writer;
revoke create on schema billing from billing_writer;
create function billing_api.preview_document(p_entity uuid,p_customer uuid,p_kind text,p_original uuid,p_content jsonb) returns jsonb
language sql security invoker set search_path='' as $$select billing.preview_document(p_entity,p_customer,p_kind,p_original,p_content)$$;
revoke all on function billing.preview_document(uuid,uuid,text,uuid,jsonb),billing_api.preview_document(uuid,uuid,text,uuid,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function billing.preview_document(uuid,uuid,text,uuid,jsonb),billing_api.preview_document(uuid,uuid,text,uuid,jsonb) to authenticated;
commit;

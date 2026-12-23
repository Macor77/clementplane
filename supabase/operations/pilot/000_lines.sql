-- First part of the durable pilot. Install all package.py parts together in
-- a single reviewed transaction. Never install a fixture on this target.
-- Fail on any existing installation or conflicting application names.
do $preflight$
begin
  if to_regnamespace('trainer_billing') is not null
     or to_regprocedure('public.current_trainer_profile_id()') is null
     or to_regprocedure('auth.uid()') is null
     or to_regprocedure('auth.jwt()') is null
     or exists (select from pg_roles where rolname='trainer_billing_writer')
     or exists (select from pg_proc where pronamespace='public'::regnamespace
                and proname in ('trainer_billing','trainer_billing_access','trainer_billing_enrollment',
                             'trainer_billing_series','trainer_billing_organization',
                             'trainer_billing_issue','trainer_billing_followup','trainer_billing_finalize')) then
    raise exception 'PILOT_INSTALLATION_CONFLICT';
  end if;
end $preflight$;

create schema trainer_billing;
revoke all on schema trainer_billing from public, anon, authenticated, service_role;
-- Reuse only the pure decimal calculation and line validation. No fixture
-- triggers, sandbox keys, external services or numbering sequences.
create function trainer_billing.priced_lines(p_lines jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
  item jsonb; lines jsonb := '[]'; quantity numeric; price numeric; discount numeric;
  rate numeric; net numeric; tax numeric; total_net numeric := 0; total_tax numeric := 0;
  bands jsonb := '{}'; band text; previous_net numeric; band_net numeric; band_tax numeric;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'BILLING_LINES_REQUIRED';
  end if;
  if exists(select from jsonb_array_elements(p_lines) l where l ? 'service_dates')
     and exists(select from jsonb_array_elements(p_lines) l where not (l ? 'service_dates')) then
    raise exception 'BILLING_LINE_DATES';
  end if;
  for item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(item) <> 'object' or not (item ?& array['label','unit','quantity','unit_price','regime','vat_rate'])
      or item - array['label','unit','quantity','unit_price','regime','vat_rate','discount_pct','nature','service_dates','period_start','final_client','city','postal_prefix','line_note'] <> '{}'
      or coalesce(item->>'nature','service') not in ('goods','service')
      or (item->>'nature'='goods' and item->>'regime'='training_exempt')
      or jsonb_typeof(item->'label') <> 'string' or jsonb_typeof(item->'unit') <> 'string'
      or coalesce(item->>'label','') !~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
      or coalesce(length(btrim(item->>'label')),0) not between 1 and 1000
      or coalesce(length(btrim(item->>'unit')),0) not between 1 and 30 then
      raise exception 'BILLING_INVALID_LINE';
    end if;
    if item ?| array['service_dates','period_start','city','final_client','postal_prefix'] then
      if jsonb_typeof(item->'service_dates') is distinct from 'array' then raise exception 'BILLING_LINE_DATES'; end if;
      if jsonb_array_length(item->'service_dates') not between 1 and 366
        or exists(select from jsonb_array_elements(item->'service_dates') v
          where jsonb_typeof(v)<>'string' or (v#>>'{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        then raise exception 'BILLING_LINE_DATES'; end if;
      begin
        select jsonb_set(item,'{service_dates}',jsonb_agg(distinct dt order by dt)) into item
        from (select v::date dt from jsonb_array_elements_text(item->'service_dates') v) days;
        if item ? 'period_start' and (jsonb_array_length(item->'service_dates')<>1
          or jsonb_typeof(item->'period_start')<>'string' or item->>'period_start' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          or (item->>'period_start')::date>(item->'service_dates'->>0)::date) then raise exception 'BILLING_LINE_DATES'; end if;
      exception when invalid_datetime_format or datetime_field_overflow then raise exception 'BILLING_LINE_DATES'; end;
      if exists(select from jsonb_each(item) f where key in ('final_client','city','postal_prefix')
        and (jsonb_typeof(value)<>'string' or length(value#>>'{}')>200 or value#>>'{}' ~ '[[:cntrl:]]'))
        or coalesce(item->>'postal_prefix','') !~ '^([0-9]{2})?$' then raise exception 'BILLING_LINE_LOCATION'; end if;
    end if;
    if item ? 'line_note' and (
      jsonb_typeof(item->'line_note') is distinct from 'string'
      or length(item->>'line_note')>500
      or translate(item->>'line_note',E'\r\n\t','') collate "C" ~ U&'[[:cntrl:]\007F-\009F\FFFE\FFFF]') then
      raise exception 'BILLING_INVALID_LINE_NOTE';
    end if;
    if item ? 'line_note' and item->>'line_note' !~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]' then
      item:=item-'line_note';
    end if;
    quantity := (item->>'quantity')::numeric;
    price := (item->>'unit_price')::numeric;
    discount := coalesce((item->>'discount_pct')::numeric,0);
    rate := (item->>'vat_rate')::numeric;
    if quantity is null or quantity not between 0.0001 and 1000000 or scale(quantity)>4
      or price is null or price not between 0 and 99999999 or scale(price)>4
      or discount not between 0 and 100 or scale(discount)>2
      or rate is null or rate not between 0 and 100 or scale(rate)>2
      or coalesce(item->>'regime','') not in ('standard','franchise','training_exempt')
      or ((item->>'regime'='standard') <> (rate>0)) then
      raise exception 'BILLING_INVALID_TAX_OR_AMOUNT';
    end if;
    net := round(quantity*price*(100-discount)/100,2);
    band := (item->>'regime')||'/'||trim_scale(rate)::text;
    previous_net := coalesce((bands->band->>'net')::numeric,0);
    band_net := previous_net+net;
    band_tax := round(band_net*rate/100,2);
    tax := band_tax-round(previous_net*rate/100,2);
    bands := jsonb_set(bands,array[band],jsonb_build_object('regime',item->>'regime','rate',rate,'net',band_net,'tax',band_tax));
    total_net := total_net+net;
    total_tax := total_tax+tax;
    lines := lines || jsonb_build_array(item || jsonb_build_object('net',net,'tax',tax));
  end loop;
  return jsonb_build_object('category',(select case when bool_and(coalesce(v->>'nature','service')='goods') then 'goods'
    when bool_or(v->>'nature'='goods') then 'mixed' else 'service' end from jsonb_array_elements(lines) v),'lines',lines,'net',total_net,'tax',total_tax,'gross',total_net+total_tax,'currency','EUR','vat_breakdown',bands);
end $$;
revoke all on function trainer_billing.priced_lines(jsonb) from public,anon,authenticated,service_role;

-- Resolve these names at definition time as the installer. Existing rights
-- on auth are left untouched. Functions remain invoker scoped.
create function trainer_billing.uid() returns uuid language sql stable security invoker
  set search_path='' return auth.uid();
create function trainer_billing.jwt() returns jsonb language sql stable security invoker
  set search_path='' return auth.jwt();
revoke all on function trainer_billing.uid(),trainer_billing.jwt() from public,anon,authenticated,service_role;

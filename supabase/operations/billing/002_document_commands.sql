-- Sandbox-only document lifecycle. See 001_foundation.sql for its installation guard.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Installation réservée à la base de recette facturation';
  end if;
end $$;

create function billing.priced_lines(p_lines jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
  item jsonb; lines jsonb := '[]'; quantity numeric; price numeric; discount numeric;
  rate numeric; net numeric; tax numeric; total_net numeric := 0; total_tax numeric := 0;
  bands jsonb := '{}'; band text; previous_net numeric; band_net numeric; band_tax numeric;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'BILLING_LINES_REQUIRED';
  end if;
  for item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(item) <> 'object' or not (item ?& array['label','unit','quantity','unit_price','regime','vat_rate'])
      or item - array['label','unit','quantity','unit_price','regime','vat_rate','discount_pct'] <> '{}'
      or jsonb_typeof(item->'label') <> 'string' or jsonb_typeof(item->'unit') <> 'string'
      or coalesce(length(btrim(item->>'label')),0) not between 1 and 1000
      or coalesce(length(btrim(item->>'unit')),0) not between 1 and 30 then
      raise exception 'BILLING_INVALID_LINE';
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
  return jsonb_build_object('lines',lines,'net',total_net,'tax',total_tax,'gross',total_net+total_tax,'currency','EUR','vat_breakdown',bands);
end $$;

-- Authenticate and lock before looking up an idempotency key. A repeat with different
-- input is a conflict, including when a key is reused for another operation.
create function billing.replay(p_entity uuid,p_command uuid,p_digest bytea) returns jsonb
language plpgsql set search_path='' as $$
declare e billing.events%rowtype;
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if p_command is null then raise exception 'BILLING_COMMAND_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_entity::text||p_command::text,0));
  select * into e from billing.events where entity_id=p_entity and command_id=p_command;
  if not found then return null; end if;
  if e.input_digest <> p_digest or e.actor_id <> auth.uid() then raise exception 'BILLING_COMMAND_CONFLICT'; end if;
  return e.result;
end $$;

create function billing.save_draft(p_entity uuid,p_document uuid,p_command uuid,p_revision integer,
  p_customer uuid,p_kind text,p_original uuid,p_content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  d billing.documents%rowtype; response jsonb;
  digest bytea := sha256(convert_to(jsonb_build_array('save',p_document,p_revision,p_customer,p_kind,p_original,p_content)::text,'UTF8'));
begin
  response := billing.replay(p_entity,p_command,digest);
  if response is not null then return response; end if;
  if p_document is null or p_revision is null or p_revision < 0
    or jsonb_typeof(p_content) is distinct from 'object' or octet_length(p_content::text)>262144
    or p_content - array['lines','terms','reference','notes','due_date','service_date','missions','deposits','buyer_name','buyer_address','billing_email','recovery_notice','penalty_notice','discount_notice','service_framework'] <> '{}' then
    raise exception 'BILLING_INVALID_DRAFT';
  end if;
  if not exists (select from billing.customers where entity_id=p_entity and id=p_customer) then
    raise exception 'BILLING_CUSTOMER_UNAVAILABLE';
  end if;
  if p_original is not null and not exists (
    select from billing.documents where entity_id=p_entity and id=p_original and status='issued'
      and customer_id=p_customer and kind in ('invoice','deposit','correction')
  ) then raise exception 'BILLING_ORIGINAL_UNAVAILABLE'; end if;
  perform billing.validate_sources(p_entity,coalesce(p_content->'missions','[]'),false,p_document,p_kind);
  if p_revision=0 then
    insert into billing.documents(entity_id,id,customer_id,kind,original_id,revision,content)
      values(p_entity,p_document,p_customer,p_kind,p_original,1,p_content)
      on conflict (entity_id,id) do nothing returning * into d;
  else
    update billing.documents set customer_id=p_customer,kind=p_kind,original_id=p_original,
      revision=revision+1,content=p_content
      where entity_id=p_entity and id=p_document and revision=p_revision and status='draft'
      returning * into d;
  end if;
  if d.id is null then raise exception 'BILLING_REVISION_CONFLICT'; end if;
  response := jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status);
  insert into billing.events(entity_id,command_id,document_id,action,actor_id,input_digest,result)
    values(p_entity,p_command,p_document,'draft_saved',auth.uid(),digest,response);
  return response;
end $$;

create function billing.issue_simulation(p_entity uuid,p_document uuid,p_command uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  d billing.documents%rowtype; seller billing.entities%rowtype; buyer billing.customers%rowtype;
  counter billing.series%rowtype; stamp timestamptz; issued_on date; total jsonb;
  reference text; original_number text; original_date date; frozen jsonb; response jsonb;
  digest bytea := sha256(convert_to(jsonb_build_array('issue',p_document,p_revision)::text,'UTF8'));
begin
  response := billing.replay(p_entity,p_command,digest);
  if response is not null then return response; end if;
  select * into d from billing.documents where entity_id=p_entity and id=p_document for update;
  if not found or d.status<>'draft' or d.revision is distinct from p_revision then
    raise exception 'BILLING_REVISION_CONFLICT';
  end if;
  total := billing.priced_lines(d.content->'lines');
  total := billing.adjust_totals(d,total);
  perform billing.validate_sources(p_entity,coalesce(d.content->'missions','[]'),true,p_document,d.kind);
  select * into strict seller from billing.entities where id=p_entity;
  select * into strict buyer from billing.customers where entity_id=p_entity and id=d.customer_id;
  if d.original_id is not null then
    select number,(snapshot->>'issued_on')::date into strict original_number,original_date from billing.documents where entity_id=p_entity and id=d.original_id and status='issued';
  end if;
  select * into counter from billing.series where entity_id=p_entity for update;
  if not found then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  stamp := clock_timestamp();
  issued_on := (stamp at time zone 'Europe/Paris')::date;
  if issued_on < counter.last_issue_date then raise exception 'BILLING_SERIES_CHRONOLOGY'; end if;
  if not coalesce(isfinite((d.content->>'due_date')::date) and isfinite((d.content->>'service_date')::date),false)
    or (d.content->>'due_date')::date is null or (d.content->>'due_date')::date < issued_on
    or (d.content->>'service_date')::date is null then raise exception 'BILLING_DATES_REQUIRED'; end if;
  reference := counter.prefix || (counter.last_value+1)::text;
  frozen := jsonb_build_object('version',1,'simulation',true,'kind',d.kind,'number',reference,
    'issued_on',issued_on,'issued_at',stamp,'original_number',original_number,'original_date',original_date,
    'seller',jsonb_build_object('name',seller.legal_name,'siren',seller.siren,'address',seller.address,'vat_number',seller.vat_number,'routing_address',seller.routing_address),
    'buyer',jsonb_build_object('name',coalesce(nullif(btrim(d.content->>'buyer_name'),''),buyer.legal_name),'address',coalesce(nullif(btrim(d.content->>'buyer_address'),''),buyer.address),'email',coalesce(nullif(btrim(d.content->>'billing_email'),''),buyer.billing_email),'siren',buyer.siren,'vat_number',buyer.vat_number,'country',buyer.country,'category',buyer.category,'routing_address',buyer.routing_address),
    'recovery_notice',coalesce(nullif(btrim(d.content->>'recovery_notice'),''),seller.recovery_notice),
    'penalty_notice',coalesce(nullif(btrim(d.content->>'penalty_notice'),''),seller.penalty_notice),
    'discount_notice',coalesce(nullif(btrim(d.content->>'discount_notice'),''),seller.discount_notice),
    'service_framework',coalesce(nullif(d.content->>'service_framework',''),'ordinary'),
    'fiscal',jsonb_build_object('reform_group',seller.reform_group,'french_services',seller.french_services,'tax_basis',seller.tax_basis,
      'training_certificate',seller.training_certificate,'fiscal_verified',buyer.fiscal_verified,'foreign_french_vat',buyer.foreign_french_vat,
      'email_consent',buyer.email_consent and (nullif(btrim(d.content->>'billing_email'),'') is null or d.content->>'billing_email'=buyer.billing_email)),
    'terms',coalesce(nullif(btrim(d.content->>'terms'),''),buyer.payment_terms,seller.default_terms),
    'reference',d.content->>'reference','notes',d.content->>'notes','service_date',(d.content->>'service_date')::date,
    'due_date',(d.content->>'due_date')::date,'amounts',total,'notices',seller.notices,'missions',coalesce(d.content->'missions','[]'));
  if billing.delivery_plan(frozen)->>'reason'='routing_or_terms' then raise exception 'BILLING_UBL_LEGAL_FIELDS'; end if;
  if billing.delivery_plan(frozen)->>'channel'='platform' then perform billing.ubl(frozen); end if;
  update billing.series set last_value=last_value+1,last_issue_date=issued_on where entity_id=p_entity;
  update billing.documents set status='issued',number=reference,issued_at=stamp,snapshot=frozen,revision=revision+1
    where entity_id=p_entity and id=p_document;
  insert into billing.archives(entity_id,document_id,format,content)
    values(p_entity,p_document,'snapshot-json-v1',convert_to(frozen::text,'UTF8'));
  response := jsonb_build_object('id',p_document,'number',reference,'status','issued','revision',p_revision+1);
  insert into billing.events(entity_id,command_id,document_id,action,actor_id,input_digest,result)
    values(p_entity,p_command,p_document,'issued_simulation',auth.uid(),digest,response);
  return response;
end $$;

-- Only the restricted, non-owner role executes the two mutations. No BYPASSRLS,
-- no DELETE, no member administration and no privilege to read other tenants.
grant create on schema billing to billing_writer;
alter function billing.save_draft(uuid,uuid,uuid,integer,uuid,text,uuid,jsonb) owner to billing_writer;
alter function billing.issue_simulation(uuid,uuid,uuid,integer) owner to billing_writer;
revoke create on schema billing from billing_writer;
revoke all on all functions in schema billing from public,anon,authenticated,service_role;
grant execute on function billing.permitted(uuid,boolean) to authenticated,billing_writer;
grant execute on function billing.replay(uuid,uuid,bytea),billing.priced_lines(jsonb) to billing_writer;
grant execute on function billing.save_draft(uuid,uuid,uuid,integer,uuid,text,uuid,jsonb),
  billing.issue_simulation(uuid,uuid,uuid,integer) to authenticated;
commit;

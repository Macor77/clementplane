-- Only for disposable billing environments.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then raise exception 'Fixture required'; end if;
end $$;

-- Incomplete drafts stay private to their issuer. Issued documents retain their strict references.
alter table billing.documents alter column customer_id drop not null;
alter table billing.documents drop constraint documents_check1,
  add constraint documents_original_kind check (
    (original_id is null or kind in ('credit','correction')) and
    (status='draft' or ((kind in ('credit','correction'))=(original_id is not null)))),
  add constraint issued_customer_present check(status='draft' or customer_id is not null);
create or replace view billing_api.invoice_list with (security_invoker=true) as
 select d.entity_id,d.id,d.customer_id,c.legal_name as customer_name,d.kind,d.status,
  d.number,d.issued_at,d.revision,d.snapshot->'amounts'->'gross' as gross
 from billing.documents d left join billing.customers c on (c.entity_id,c.id)=(d.entity_id,d.customer_id)
 where d.discarded_at is null;

-- The public directory example is for reading and drafting only. Its address
-- can remain on a draft or on the customer after the SIREN has been edited.
create function billing.directory_example_only(c billing.customers,content jsonb)
returns boolean language sql immutable security invoker set search_path='' as $$
  select c.siren='853322915' or billing.valid_recipient_address('853322915',c.routing_address)
    or coalesce(content#>>'{recipient_route,siren}','')='853322915'
$$;
revoke all on function billing.directory_example_only(billing.customers,jsonb) from public,anon,authenticated,service_role;
grant execute on function billing.directory_example_only(billing.customers,jsonb) to authenticated,billing_writer;

-- Both the review and the final transaction evaluate the same current party records.
create function billing.mention_gaps(e billing.entities,c billing.customers,content jsonb,net numeric,issue_day date)
returns jsonb language sql stable set search_path='' as $$
  with operations as (
    select bool_or(l->>'regime'='standard') as taxed,bool_or(l->>'regime'='training_exempt') as training,
      bool_or(l->>'regime' in ('standard','franchise')) as in_scope from jsonb_array_elements(content->'lines') l
  ), context as (
    select *,billing.fixture_recipient_address(e,c,content) as endpoint,
      exists(select 1 from billing.fixture_recipient_entries r
        where r.entity_id=e.id and r.siren=c.siren) as has_directory,
      c.category='business' and c.country='FR' and c.fiscal_verified and e.french_services and in_scope and
      case e.reform_group when 'large_eti' then issue_day>=date '2026-09-01'
        when 'sme_micro' then issue_day>=date '2027-09-01' else false end as domestic_mandate
    from operations
  )
  select coalesce(jsonb_agg(g.code order by g.n),'[]') from context cross join lateral
    unnest(array[
      case when coalesce(e.print_identity->>'status','')='' then 'issuer_status' end,
      case when e.print_identity->>'status'='ei' and btrim(coalesce(e.print_identity->>'civil_name',''))='' then 'issuer_civil' end,
      case when e.print_identity->>'status'='company' and btrim(coalesce(e.print_identity->>'form',''))='' then 'issuer_form' end,
      case when e.print_identity->>'status'='company' and btrim(coalesce(e.print_identity->>'capital',''))='' then 'issuer_capital' end,
      case when content->'requires_nda'='true' and exists(select from jsonb_array_elements(content->'lines') l where coalesce(l->>'nature','service')='service')
        and (btrim(coalesce(e.print_identity->>'nda',''))='' or btrim(coalesce(e.print_identity->>'region',''))='') then 'issuer_nda' end,
      case when taxed and c.country='FR' and abs(net)>150 and btrim(coalesce(e.vat_number,''))='' then 'issuer_vat' end,
      case when training and not e.training_certificate then 'issuer_certificate' end,
      case when domestic_mandate and coalesce(c.siren,'') !~ '^[0-9]{9}$' then 'buyer_siren' end,
      case when domestic_mandate and not training and btrim(coalesce(e.routing_address,''))='' then 'issuer_endpoint' end,
      case when content ? 'recipient_route' and endpoint is null then 'buyer_service'
           when domestic_mandate and not training and
             (btrim(coalesce(endpoint,''))='' or not coalesce(billing.fixture_route_match(e,c),starts_with(endpoint,c.siren)))
             then case when has_directory and billing.fixture_route_match(e,c) is null then 'buyer_service' else 'buyer_endpoint' end
      end,
      case when c.category='business' and btrim(coalesce(nullif(btrim(content->>'penalty_notice'),''),c.penalty_notice,e.penalty_notice,''))='' then 'penalty' end,
      case when c.category='business' and btrim(coalesce(nullif(btrim(content->>'discount_notice'),''),c.discount_notice,e.discount_notice,''))='' then 'discount' end,
      case when c.category='business' and btrim(coalesce(nullif(btrim(content->>'recovery_notice'),''),c.recovery_notice,e.recovery_notice,''))='' then 'recovery' end,
      case when btrim(coalesce(nullif(btrim(content->>'terms'),''),c.payment_terms,e.default_terms,''))='' then 'terms' end,
      case when content->'requires_order'='true' and btrim(coalesce(content->>'reference',''))='' then 'order_reference' end
    ]) with ordinality as g(code,n) where g.code is not null;
$$;
revoke all on function billing.mention_gaps(billing.entities,billing.customers,jsonb,numeric,date) from public,anon,authenticated,service_role;
grant execute on function billing.mention_gaps(billing.entities,billing.customers,jsonb,numeric,date) to billing_writer,authenticated;

create function billing_api.review_invoice(p_entity uuid,p_customer uuid,p_kind text,p_original uuid,p_content jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare e billing.entities; c billing.customers; net numeric; total jsonb;
begin
  if not billing.permitted(p_entity,true) then raise insufficient_privilege using message='BILLING_ACCESS_DENIED'; end if;
  if jsonb_typeof(p_content) is distinct from 'object' or jsonb_typeof(p_content->'lines') is distinct from 'array'
    or octet_length(p_content::text)>262144 then raise exception 'BILLING_INVALID_DRAFT'; end if;
  select * into strict e from billing.entities where id=p_entity;
  if p_customer is not null then
    select * into c from billing.customers where entity_id=p_entity and id=p_customer;
    if not found then raise exception 'BILLING_CUSTOMER_UNAVAILABLE'; end if;
    if billing.directory_example_only(c,p_content) then raise exception 'BILLING_DIRECTORY_EXAMPLE_ONLY'; end if;
    if p_content ? 'buyer_revision' and p_content->'buyer_revision' is distinct from to_jsonb(c.revision) then
      raise exception 'BILLING_BUYER_CHANGED';
    end if;
  end if;
  if p_original is not null and not exists(select from billing.documents where entity_id=p_entity and id=p_original and
    status='issued' and customer_id=p_customer) then raise exception 'BILLING_ORIGINAL_UNAVAILABLE'; end if;
  begin
    total:=billing.priced_lines(p_content->'lines');
    if (p_original is not null and p_kind in ('credit','correction')) or jsonb_array_length(coalesce(p_content->'deposits','[]'))>0 then
      total:=billing.preview_document(p_entity,p_customer,p_kind,p_original,p_content);
    end if;
    net:=(total->>'net')::numeric;
  exception when raise_exception then
    if sqlerrm not in ('BILLING_INVALID_LINE','BILLING_LINES_REQUIRED','BILLING_LINE_DATES','BILLING_LINE_LOCATION','BILLING_INVALID_TAX_OR_AMOUNT') then raise; end if;
  when invalid_text_representation or numeric_value_out_of_range then null;
  end;
  return billing.mention_gaps(e,c,p_content,net,(statement_timestamp() at time zone 'Europe/Paris')::date);
end $$;
revoke all on function billing_api.review_invoice(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function billing_api.review_invoice(uuid,uuid,text,uuid,jsonb) to authenticated;

create or replace function billing.save_draft(p_entity uuid,p_document uuid,p_command uuid,p_revision integer,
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
    or p_content - array['lines','terms','reference','notes','due_date','service_date','missions','deposits','buyer_name','buyer_address','buyer_office','ship_to','billing_email','recovery_notice','penalty_notice','discount_notice','service_framework','framework_label','framework_profile','special_validation','service_start','due_auto','requires_order','requires_nda','recipient_route','buyer_revision'] <> '{}' then
    raise exception 'BILLING_INVALID_DRAFT';
  end if;
  if exists(select from jsonb_each(p_content) f where key in ('requires_order','requires_nda') and jsonb_typeof(value)<>'boolean') then raise exception 'BILLING_INVALID_DRAFT'; end if;
  -- Old drafts remain readable. The editor stamps the revision seen by the
  -- trainer, even when the only address was inherited from the customer.
  if p_content ? 'buyer_revision' and (p_customer is null or jsonb_typeof(p_content->'buyer_revision')<>'number'
      or p_content->>'buyer_revision' !~ '^[1-9][0-9]{0,9}$') then raise exception 'BILLING_INVALID_DRAFT'; end if;
  if p_content ? 'recipient_route' then
    if jsonb_typeof(p_content->'recipient_route')<>'object' or p_customer is null
       or (p_content#>>'{recipient_route,customer_id}') is distinct from p_customer::text
       or coalesce(p_content#>>'{recipient_route,siren}','') !~ '^(00000[0-9]{4}|853322915)$'
       or billing.valid_recipient_address(p_content#>>'{recipient_route,siren}',p_content#>>'{recipient_route,address}') is not true
       or (p_content->'recipient_route') is distinct from jsonb_build_object(
         'customer_id',p_customer,'siren',p_content#>>'{recipient_route,siren}','address',p_content#>>'{recipient_route,address}')
       then raise exception 'BILLING_INVALID_DRAFT'; end if;
    if p_content#>>'{recipient_route,siren}'='853322915' then
      -- Do not grant the exception to a different customer, taxpayer or sandbox pair.
      perform 1 from billing.customers c
        where c.entity_id=p_entity and c.id=p_customer and c.siren='853322915'
          and c.category='business' and c.country='FR'
          and not exists(select from billing.sandbox_routes r
            where r.entity_id=c.entity_id and r.customer_id=c.id)
        for share of c;
      if not found then raise exception 'BILLING_INVALID_DRAFT'; end if;
    elsif exists(select from billing.customers c
      where c.entity_id=p_entity and c.id=p_customer and c.siren='853322915') then
      raise exception 'BILLING_INVALID_DRAFT';
    end if;
  end if;
  if p_content ? 'buyer_office' and (jsonb_typeof(p_content->'buyer_office')<>'string' or length(p_content->>'buyer_office')>500)
    then raise exception 'BILLING_PRINT_ADDRESS'; end if;
  if p_content ? 'ship_to' then
    if jsonb_typeof(p_content->'ship_to')<>'object' or (p_content->'ship_to')-array['street','postal','city','country']<>'{}' then
      raise exception 'BILLING_PRINT_ADDRESS'; end if;
    if exists(select from jsonb_each(p_content->'ship_to') f where jsonb_typeof(value)<>'string'
      or length(value#>>'{}')>250 or (value#>>'{}') ~ '[[:cntrl:]]') then raise exception 'BILLING_PRINT_ADDRESS'; end if;
  end if;
  if p_customer is not null and not exists (select from billing.customers where entity_id=p_entity and id=p_customer) then
    raise exception 'BILLING_CUSTOMER_UNAVAILABLE';
  end if;
  if p_original is not null and not exists (
    select from billing.documents where entity_id=p_entity and id=p_original and status='issued'
      and customer_id=p_customer and kind in ('invoice','deposit','correction')
  ) then raise exception 'BILLING_ORIGINAL_UNAVAILABLE'; end if;
  perform billing.validate_sources(p_entity,coalesce(p_content->'missions','[]'),false,p_document,p_kind,p_content->'lines');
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

create or replace function billing.issue_simulation(p_entity uuid,p_document uuid,p_command uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  d billing.documents%rowtype; seller billing.entities%rowtype; buyer billing.customers%rowtype;
  missing jsonb; endpoint text; from_directory boolean;
  counter billing.series%rowtype; stamp timestamptz; issued_on date; due_on date; start_on date; total jsonb;
  reference text; original_number text; original_date date; frozen jsonb; response jsonb;
  digest bytea := sha256(convert_to(jsonb_build_array('issue',p_document,p_revision)::text,'UTF8'));
begin
  response := billing.replay(p_entity,p_command,digest);
  if response is not null then return response; end if;
  select * into d from billing.documents where entity_id=p_entity and id=p_document for update;
  if not found or d.status<>'draft' or d.revision is distinct from p_revision then
    raise exception 'BILLING_REVISION_CONFLICT';
  end if;
  if d.customer_id is null then raise exception 'BILLING_CUSTOMER_UNAVAILABLE'; end if;
  select * into strict buyer from billing.customers where entity_id=p_entity and id=d.customer_id for share;
  if billing.directory_example_only(buyer,d.content) then raise exception 'BILLING_DIRECTORY_EXAMPLE_ONLY'; end if;
  if d.kind in ('credit','correction') and d.original_id is null then raise exception 'BILLING_ORIGINAL_UNAVAILABLE'; end if;
  perform billing.validate_sources(p_entity,coalesce(d.content->'missions','[]'),true,p_document,d.kind,d.content->'lines');
  total := billing.priced_lines(d.content->'lines');
  if total->'lines'->0 ? 'service_dates' then
    -- Derive the electronic document period from the validated line dates, including discontinuous sessions.
    select d.content || jsonb_build_object('service_date',max(v),'service_start',
      case when min(least(v,coalesce(l->>'period_start',v)))<>max(v) then min(least(v,coalesce(l->>'period_start',v))) end)
      into d.content from jsonb_array_elements(total->'lines') l cross join lateral jsonb_array_elements_text(l->'service_dates') v;
  end if;
  total := billing.adjust_totals(d,total);
  select * into strict seller from billing.entities where id=p_entity;
  if d.content ? 'buyer_revision' and d.content->'buyer_revision' is distinct from to_jsonb(buyer.revision) then
    raise exception 'BILLING_BUYER_CHANGED';
  end if;
  if d.original_id is not null then
    select number,(snapshot->>'issued_on')::date into strict original_number,original_date from billing.documents where entity_id=p_entity and id=d.original_id and status='issued';
  end if;
  select * into counter from billing.series where entity_id=p_entity for update;
  if not found then raise exception 'BILLING_SERIES_REQUIRED'; end if;
  stamp := clock_timestamp();
  issued_on := (stamp at time zone 'Europe/Paris')::date;
  if issued_on < counter.last_issue_date then raise exception 'BILLING_SERIES_CHRONOLOGY'; end if;
  if counter.last_value>=999999999999999 then raise exception 'BILLING_SERIES_EXHAUSTED'; end if;
  if billing.external_series_conflict(p_entity,counter.prefix,counter.last_value,counter.min_digits) then
    raise exception 'BILLING_SERIES_EXTERNAL';
  end if;
  due_on := case when d.content->'due_auto'='true'::jsonb then issued_on+coalesce(buyer.terms_days,seller.terms_days)
    else (d.content->>'due_date')::date end;
  start_on := nullif(d.content->>'service_start','')::date;
  if not coalesce(isfinite(due_on) and due_on >= issued_on and isfinite((d.content->>'service_date')::date),false)
    or (start_on is not null and (not isfinite(start_on) or start_on>(d.content->>'service_date')::date))
    then raise exception 'BILLING_DATES_REQUIRED'; end if;
  if coalesce(d.content->>'service_framework','ordinary') not in ('ordinary','subcontract','joint','other')
    or (d.content->>'service_framework'='other' and nullif(btrim(d.content->>'framework_label'),'') is null)
    then raise exception 'BILLING_FRAMEWORK_REQUIRED'; end if;
  if coalesce(d.content->>'framework_profile','') not in ('','ordinary','subcontract','joint') then
    raise exception 'BILLING_FRAMEWORK_REVIEW'; end if;
  reference := billing.series_number(counter.prefix,counter.last_value+1,counter.min_digits);
  if total->>'category' in ('mixed','goods') and d.content ? 'ship_to'
    and (not ((d.content->'ship_to') ?& array['street','city','postal','country'])
      or d.content->'ship_to'->>'country' !~ '^[A-Z]{2}$'
      or exists(select from jsonb_each_text(d.content->'ship_to') where btrim(value)='')) then
    raise exception 'BILLING_PRINT_ADDRESS'; end if;
  -- Keep the source of a single inherited address too. If the last entry
  -- disappears, the issued document must not fall back to a manual address.
  select a.address,exists(select from billing.fixture_recipient_entries r
    where r.entity_id=p_entity and r.siren=buyer.siren and r.address=a.address and r.active)
    into endpoint,from_directory
    from billing.fixture_recipient_address(seller,buyer,d.content) as a(address);
  frozen := jsonb_build_object('version',2,'print_layout',2,'simulation',true,'kind',d.kind,'number',reference,
    'issued_on',issued_on,'issued_at',stamp,'original_number',original_number,'original_date',original_date,
    'seller',jsonb_build_object('name',seller.legal_name,'print_identity',seller.print_identity,'siren',seller.siren,'address',seller.address,'vat_number',seller.vat_number,'routing_address',seller.routing_address),
    'ship_to',case when total->>'category' in ('goods','mixed') then d.content->'ship_to' end,
    'buyer',jsonb_build_object('office',nullif(btrim(d.content->>'buyer_office'),''),'name',coalesce(nullif(btrim(d.content->>'buyer_name'),''),buyer.legal_name),'address',coalesce(nullif(btrim(d.content->>'buyer_address'),''),buyer.address),'email',coalesce(nullif(btrim(d.content->>'billing_email'),''),buyer.billing_email),'siren',buyer.siren,'vat_number',buyer.vat_number,'country',buyer.country,'category',buyer.category,'routing_address',endpoint),
    'recovery_notice',case when buyer.category='individual' then null else coalesce(nullif(btrim(d.content->>'recovery_notice'),''),buyer.recovery_notice,seller.recovery_notice) end,
    'penalty_notice',coalesce(nullif(btrim(d.content->>'penalty_notice'),''),buyer.penalty_notice,seller.penalty_notice),
    'discount_notice',coalesce(nullif(btrim(d.content->>'discount_notice'),''),buyer.discount_notice,seller.discount_notice),
    'service_framework',coalesce(nullif(d.content->>'service_framework',''),'ordinary'),
    'framework_label',case when d.content->>'service_framework'='other' then btrim(d.content->>'framework_label') end,
    'electronic_framework',case when d.content->>'service_framework'='other' then nullif(d.content->>'framework_profile','')
      when d.content->'special_validation'='true'::jsonb then d.content->>'service_framework' else 'ordinary' end,
    'service_start',start_on,'fiscal',jsonb_build_object('reform_group',seller.reform_group,'french_services',seller.french_services,'tax_basis',seller.tax_basis,
      'training_certificate',seller.training_certificate,'fiscal_verified',buyer.fiscal_verified,'foreign_french_vat',buyer.foreign_french_vat,
      'has_invoice_contacts',exists(select from jsonb_array_elements(buyer.contacts) contact where contact->>'invoice_mail'='true'),
      'email_consent',buyer.email_consent and (nullif(btrim(d.content->>'billing_email'),'') is null or d.content->>'billing_email'=buyer.billing_email)),
    'terms',coalesce(nullif(btrim(d.content->>'terms'),''),buyer.payment_terms,seller.default_terms),
    'reference',d.content->>'reference','notes',d.content->>'notes','service_date',(d.content->>'service_date')::date,
    'due_date',due_on,'amounts',total,'notices',seller.notices,'missions',coalesce(d.content->'missions','[]'));
  if exists(select from billing.pdf_issuers where entity_id=p_entity) then
    perform billing.check_pdf_print(frozen);
    frozen:=frozen||jsonb_build_object('pdf_archive',1);
  end if;
  if billing.fixture_route_match(seller,buyer) then
    frozen:=frozen||jsonb_build_object('sandbox_route_verified',true);
  elsif buyer.category='business' and buyer.country='FR' and from_directory then
    frozen:=frozen||jsonb_build_object('recipient_directory_verified',true);
  end if;
  missing:=billing.mention_gaps(seller,buyer,d.content,(total->>'net')::numeric,issued_on);
  if jsonb_array_length(missing)>0 then raise exception 'BILLING_MISSING_MENTIONS' using detail=missing::text; end if;
  if billing.delivery_plan(frozen)->>'reason'='framework_review' then raise exception 'BILLING_FRAMEWORK_REVIEW'; end if;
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
commit;

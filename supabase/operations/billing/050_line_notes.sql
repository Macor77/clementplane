-- Optional customer-facing line note on the disposable billing fixture only.
-- Replace the previous definitions from 027, 033, 032_pdf and 031 in place.
-- Keep all OIDs, owners, grants and existing archived bytes. Do not patch snapshots.
begin;
do $$ begin
  if current_setting('clementplane.billing_fixture',true) is distinct from 'on' then
    raise exception 'Fixture required';
  end if;
  -- Fail closed on a partial installation. CREATE must never supply default ACLs.
  perform 'billing.priced_lines(jsonb)'::regprocedure,
    'billing.save_draft(uuid,uuid,uuid,integer,uuid,text,uuid,jsonb)'::regprocedure,
    'billing.check_pdf_print(jsonb)'::regprocedure,'billing.ubl(jsonb)'::regprocedure;
end $$;

create or replace function billing.priced_lines(p_lines jsonb) returns jsonb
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
  -- Keep incomplete lines editable. Check the note independently of pricing.
  if jsonb_typeof(p_content->'lines')='array' then
    if exists(select from jsonb_array_elements(p_content->'lines') item where item ? 'line_note' and (
      jsonb_typeof(item->'line_note') is distinct from 'string'
      or length(item->>'line_note')>500
      or translate(item->>'line_note',E'\r\n\t','') collate "C" ~ U&'[[:cntrl:]\007F-\009F\FFFE\FFFF]'))
      then raise exception 'BILLING_INVALID_LINE_NOTE'; end if;
  end if;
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

create or replace function billing.check_pdf_print(s jsonb) returns void
language plpgsql immutable security invoker set search_path='' as $$
begin
  if not billing.pdf_text_supported(concat_ws(' ',s#>>'{seller,name}',s#>>'{seller,address}',
      s#>>'{seller,vat_number}',((s#>'{seller,print_identity}')-'logo')::text,
      s#>>'{buyer,name}',s#>>'{buyer,address}',s#>>'{buyer,office}',s#>>'{buyer,vat_number}',
      s#>>'{buyer,country}',s->>'ship_to')) then
    raise exception 'BILLING_PDF_PARTY_TEXT';
  end if;
  if exists(select from jsonb_array_elements(s#>'{amounts,lines}') l
      where not billing.pdf_text_supported(concat_ws(' ',l->>'label',l->>'line_note',l->>'unit',l->>'final_client',l->>'city'))) then
    raise exception 'BILLING_PDF_LINE_TEXT';
  end if;
  if not billing.pdf_text_supported(concat_ws(' ',s->>'reference',s->>'terms',s->>'discount_notice',
      s->>'penalty_notice',s->>'recovery_notice',s->>'notices',s->>'notes',
      case when s->>'service_framework'='other' then s->>'framework_label' end)) then
    raise exception 'BILLING_PDF_NOTE_TEXT';
  end if;
end $$;

create or replace function billing.ubl(s jsonb) returns text language plpgsql immutable set search_path='' as $$
declare
  a jsonb:=s->'amounts'; credit boolean:=s->>'kind'='credit'; line jsonb; band jsonb; deposit jsonb;
  header xml; lines xml; subtotals xml; adjustments xml; part xml; totals xml;
  qty xml; price numeric; ext numeric:=0; allowance numeric:=0; idx integer:=0; u text;
  root text:=case when credit then 'CreditNote' else 'Invoice' end; refs xml;
begin
  if s->>'simulation' is distinct from 'true' or s->>'number' is null or a->>'currency' is distinct from 'EUR'
    then raise exception 'BILLING_UBL_REQUIRES_ISSUED_FIXTURE'; end if;
  if coalesce(s->>'recovery_notice','')='' or coalesce(s->>'penalty_notice','')='' or coalesce(s->>'discount_notice','')=''
   or coalesce(s->'buyer'->>'routing_address','')='' or coalesce(s->'seller'->>'routing_address','')='' then raise exception 'BILLING_UBL_LEGAL_FIELDS'; end if;
  if (select count(*) from jsonb_each(a->'vat_breakdown') where value->>'regime'<>'standard')>1 then
    raise exception 'BILLING_UBL_REVIEW_EXEMPTIONS'; end if;
  if nullif(s->>'original_number','') is not null then
    refs:=xmlelement(name "cac:BillingReference",xmlelement(name "cac:InvoiceDocumentReference",xmlelement(name "cbc:ID",s->>'original_number'),xmlelement(name "cbc:IssueDate",s->>'original_date')));
  end if;
  for deposit in select value from jsonb_array_elements(a->'deposits') loop
    refs:=xmlconcat(refs,xmlelement(name "cac:BillingReference",xmlelement(name "cac:InvoiceDocumentReference",xmlelement(name "cbc:ID",deposit->>'number'),xmlelement(name "cbc:IssueDate",deposit->>'issued_on'))));
    for band in select value from jsonb_each(deposit->'amounts'->'vat_breakdown') order by key loop
      allowance:=allowance+(band->>'net')::numeric;
      adjustments:=xmlconcat(adjustments,xmlelement(name "cac:AllowanceCharge",xmlelement(name "cbc:ChargeIndicator",false),
        xmlelement(name "cbc:AllowanceChargeReason",'Acompte '||(deposit->>'number')),
        xmlelement(name "cbc:Amount",xmlattributes('EUR' as "currencyID"),band->>'net'),
        xmlelement(name "cac:TaxCategory",billing.ubl_category(band->>'regime',(band->>'rate')::numeric,false))));
    end loop;
  end loop;
  header:=xmlconcat(xmlelement(name "cbc:CustomizationID",'urn:cen.eu:en16931:2017'),
    xmlelement(name "cbc:ProfileID",(case a->>'category' when 'goods' then 'B' when 'mixed' then 'M' else 'S' end)||
      (case when jsonb_array_length(coalesce(a->'deposits','[]'))>0 then '4'
       when coalesce(s->>'electronic_framework',s->>'service_framework')='subcontract' then '5'
       when coalesce(s->>'electronic_framework',s->>'service_framework')='joint' then '6' else '1' end)),
    xmlelement(name "cbc:ID",s->>'number'),
    xmlelement(name "cbc:IssueDate",s->>'issued_on'),
    case when not credit then xmlelement(name "cbc:DueDate",s->>'due_date') end,
    case when credit then xmlelement(name "cbc:CreditNoteTypeCode",'381') else xmlelement(name "cbc:InvoiceTypeCode",
      case s->>'kind' when 'deposit' then '386' when 'correction' then '384' else '380' end) end,
    xmlelement(name "cbc:Note",concat_ws(E'\n','#PMT#'||(s->>'recovery_notice'),'#PMD#'||(s->>'penalty_notice'),'#AAB#'||(s->>'discount_notice'),
      '#AAI#Simulation Clementplane',nullif(s->>'notices',''),nullif(s->>'notes',''),nullif(s->>'framework_label',''))),
    xmlelement(name "cbc:DocumentCurrencyCode",'EUR'),
    case when nullif(s->>'reference','') is not null then xmlelement(name "cbc:BuyerReference",s->>'reference') end,
    case when nullif(s->>'service_start','') is not null then xmlelement(name "cac:InvoicePeriod",
      xmlelement(name "cbc:StartDate",s->>'service_start'),xmlelement(name "cbc:EndDate",s->>'service_date')) end,refs,
    xmlelement(name "cac:AccountingSupplierParty",billing.ubl_party(case when s->'seller'->'print_identity'->>'status'='ei' then
      (s->'seller')||jsonb_build_object('name',(s->'seller'->'print_identity'->>'civil_name')||' EI') else s->'seller' end,'FR')),
    xmlelement(name "cac:AccountingCustomerParty",billing.ubl_party(s->'buyer',s->'buyer'->>'country')),
    xmlelement(name "cac:Delivery",xmlelement(name "cbc:ActualDeliveryDate",s->>'service_date'),
      case when jsonb_typeof(s->'ship_to')='object' then xmlelement(name "cac:DeliveryLocation",
        xmlelement(name "cac:Address",xmlelement(name "cbc:StreetName",s->'ship_to'->>'street'),
          xmlelement(name "cbc:CityName",s->'ship_to'->>'city'),xmlelement(name "cbc:PostalZone",s->'ship_to'->>'postal'),
          xmlelement(name "cac:Country",xmlelement(name "cbc:IdentificationCode",s->'ship_to'->>'country')))) end),
    case when a->>'transfer_iban' is not null then xmlelement(name "cac:PaymentMeans",
      xmlelement(name "cbc:PaymentMeansCode",'30'),xmlelement(name "cac:PayeeFinancialAccount",
       xmlelement(name "cbc:ID",a->>'transfer_iban'))) end,
    xmlelement(name "cac:PaymentTerms",xmlelement(name "cbc:Note",s->>'terms')),adjustments);
  for line in select value from jsonb_array_elements(a->'lines') loop
    idx:=idx+1; ext:=ext+(line->>'net')::numeric;
    u:=case lower(btrim(line->>'unit')) when 'heure' then 'HUR' when 'heures' then 'HUR' when 'h' then 'HUR' when 'hour' then 'HUR'
      when 'pièce' then 'C62' when 'pièces' then 'C62' when 'kg' then 'KGM' when 'litre' then 'LTR' when 'jour' then 'DAY' when 'jours' then 'DAY' when 'day' then 'DAY' when 'km' then 'KMT' when 'forfait' then 'C62'
      when 'prestation' then 'C62' when 'unité' then 'C62' when 'session' then 'C62' when 'forfaitaire' then 'C62' else null end;
    if u is null then raise exception 'BILLING_UBL_UNKNOWN_UNIT'; end if;
    price:=(line->>'unit_price')::numeric*(100-coalesce((line->>'discount_pct')::numeric,0))/100;
    qty:=case when credit then xmlelement(name "cbc:CreditedQuantity",xmlattributes(u as "unitCode"),line->>'quantity')
      else xmlelement(name "cbc:InvoicedQuantity",xmlattributes(u as "unitCode"),line->>'quantity') end;
    part:=xmlconcat(xmlelement(name "cbc:ID",idx),
      case when line->>'line_note' ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]' then xmlelement(name "cbc:Note",line->>'line_note') end,
      qty,xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),line->>'net'),
      case when line ? 'service_dates' then xmlelement(name "cac:InvoicePeriod",
        xmlelement(name "cbc:StartDate",coalesce(line->>'period_start',line->'service_dates'->>0)),
        xmlelement(name "cbc:EndDate",line->'service_dates'->>-1)) end,
      xmlelement(name "cac:Item",
        case when jsonb_array_length(line->'service_dates')>1 or nullif(line->>'final_client','') is not null
          or nullif(line->>'city','') is not null or nullif(line->>'postal_prefix','') is not null then xmlelement(name "cbc:Description",concat_ws(' · ',
          case when not(line ? 'period_start') and jsonb_array_length(line->'service_dates')>1 then
            (select string_agg(dt,', ' order by dt) from jsonb_array_elements_text(line->'service_dates') dt) end,
          nullif(line->>'final_client',''),nullif(concat_ws(' ',nullif(line->>'city',''),
            case when nullif(line->>'postal_prefix','') is not null then '('||(line->>'postal_prefix')||')' end),''))) end,
        xmlelement(name "cbc:Name",line->>'label'),
        case when a->>'category'='mixed' and line->>'nature'='goods' then xmlelement(name "cac:CommodityClassification",
          xmlelement(name "cbc:ItemClassificationCode",xmlattributes('ZZZ' as "listID"),'G')) end,
        xmlelement(name "cac:ClassifiedTaxCategory",billing.ubl_category(line->>'regime',(line->>'vat_rate')::numeric,false))),
      xmlelement(name "cac:Price",xmlelement(name "cbc:PriceAmount",xmlattributes('EUR' as "currencyID"),trim_scale(price))));
    lines:=xmlconcat(lines,case when credit then xmlelement(name "cac:CreditNoteLine",part) else xmlelement(name "cac:InvoiceLine",part) end);
  end loop;
  for band in select value from jsonb_each(a->'vat_breakdown') order by key loop
    subtotals:=xmlconcat(subtotals,xmlelement(name "cac:TaxSubtotal",
      xmlelement(name "cbc:TaxableAmount",xmlattributes('EUR' as "currencyID"),band->>'net'),
      xmlelement(name "cbc:TaxAmount",xmlattributes('EUR' as "currencyID"),band->>'tax'),
      xmlelement(name "cac:TaxCategory",billing.ubl_category(band->>'regime',(band->>'rate')::numeric,true))));
  end loop;
  totals:=xmlconcat(xmlelement(name "cac:TaxTotal",xmlelement(name "cbc:TaxAmount",xmlattributes('EUR' as "currencyID"),a->>'tax'),subtotals),
    xmlelement(name "cac:LegalMonetaryTotal",
      xmlelement(name "cbc:LineExtensionAmount",xmlattributes('EUR' as "currencyID"),round(ext,2)),
      xmlelement(name "cbc:TaxExclusiveAmount",xmlattributes('EUR' as "currencyID"),a->>'net'),
      xmlelement(name "cbc:TaxInclusiveAmount",xmlattributes('EUR' as "currencyID"),a->>'gross'),
      case when allowance>0 then xmlelement(name "cbc:AllowanceTotalAmount",xmlattributes('EUR' as "currencyID"),round(allowance,2)) end,
      xmlelement(name "cbc:PayableAmount",xmlattributes('EUR' as "currencyID"),a->>'gross')));
  return '<'||root||' xmlns="urn:oasis:names:specification:ubl:schema:xsd:'||root||'-2" '||
    'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" '||
    'xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">'||
    xmlconcat(header,totals,lines)::text||'</'||root||'>';
end $$;

commit;

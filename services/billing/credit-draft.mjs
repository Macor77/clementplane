// The shortcut only handles fully outstanding invoices. The manual editor and
// the server's locked checks still apply to adjustments and final issuance.
function day(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(value+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
const numeric=value=>typeof value==='number'?Number.isFinite(value):typeof value==='string'&&/^\d+(\.\d+)?$/.test(value);
const text=value=>typeof value==='string'&&value.trim()!=='';

function copyLine(line) {
  const dates=line?.service_dates;
  if(!Array.isArray(dates)||!dates.length||!dates.every(day)||
    (line.period_start!==undefined&&(!day(line.period_start)||dates.length!==1||line.period_start>dates[0]))||
    !text(line.label)||!text(line.unit)||!numeric(line.quantity)||line.quantity<=0||
    !numeric(line.unit_price)||line.unit_price<0||!numeric(line.vat_rate)||line.vat_rate<0||
    !['standard','franchise','training_exempt'].includes(line.regime)||(line.regime==='standard')!==(line.vat_rate>0)||
    !['goods','service'].includes(line.nature??'service')||
    (line.discount_pct!==undefined&&(!numeric(line.discount_pct)||line.discount_pct<0||line.discount_pct>100)))return null;
  // Never reuse computed line totals, identifiers or payment information.
  const copy={service_dates:[...dates]};
  for(const field of ['nature','label','quantity','unit','unit_price','discount_pct','regime','vat_rate',
    'period_start','final_client','city','postal_prefix']){
    if(line[field]!==undefined)copy[field]=line[field];
  }
  return copy;
}

export function creditDraft(entity,record,data) {
  const snapshot=record?.snapshot,amounts=snapshot?.amounts;
  if(!entity||data.settings?.id!==entity||record?.entity_id!==entity||record.status!=='issued'||
    !['invoice','correction'].includes(record.kind)||record.kind!==snapshot?.kind||
    !text(record.number)||snapshot.number!==record.number||snapshot.seller?.siren!==data.settings.siren||
    snapshot.service_framework!=='ordinary'||snapshot.electronic_framework!=='ordinary'||
    !Array.isArray(amounts?.deposits)||amounts.deposits.length||amounts.currency!=='EUR'||
    !numeric(amounts.gross)||amounts.gross<=0||!Array.isArray(amounts.lines)||!amounts.lines.length)return null;

  const sameDocument=row=>row.id===record.id&&row.entity_id===entity&&row.customer_id===record.customer_id&&
    row.number===record.number&&row.kind===record.kind;
  const balance=data.balances.find(sameDocument);
  if(!balance||!data.documents.some(d=>sameDocument(d)&&d.status==='issued')||
    !numeric(balance.paid)||Number(balance.paid)!==0||!numeric(balance.applied)||Number(balance.applied)!==0||
    Number(balance.gross)!==Number(amounts.gross)||Number(balance.remaining)!==Number(amounts.gross)||
    data.history.some(h=>h.entity_id===entity&&h.document_id===record.id&&['payment','reverse'].includes(h.kind)))return null;

  const customer=data.customers.find(c=>c.id===record.customer_id&&c.entity_id===entity);
  const buyer=snapshot.buyer;
  if(!customer||!text(buyer?.name)||!text(buyer.address)||buyer.siren!==customer.siren||
     buyer.country!==customer.country||buyer.category!==customer.category)return null;
  const lines=amounts.lines.map(copyLine);
  if(lines.includes(null))return null;
  const content={lines,reference:snapshot.reference||'',requires_order:record.content?.requires_order===true,
    requires_nda:record.content?.requires_nda===true};
  if(buyer.name!==customer.legal_name)content.buyer_name=buyer.name;
  if(buyer.address!==customer.address)content.buyer_address=buyer.address;
  if(buyer.office)content.buyer_office=buyer.office;
  if(snapshot.ship_to){
    const {street,city,postal,country}=snapshot.ship_to;
    content.ship_to={street,city,postal,country};
  }
  return {original_id:record.id,customer_id:customer.id,content};
}

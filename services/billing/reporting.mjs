/** Build a draft of one B2C reporting day. Corrections and undecided allocations require review. */
function cents(value) {
  if(typeof value==='number'&&!Number.isSafeInteger(Math.round(value*100)))throw new Error('BILLING_REPORT_PRECISION');
  const match=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if(!match)throw new Error('BILLING_REPORT_AMOUNT');
  return BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0'));
}
function decimal(n) { return (n/100n)+'.'+(n%100n).toString().padStart(2,'0'); }
function add(map,rate,base,tax=0n) {
  const previous=map.get(rate)||[0n,0n];
  map.set(rate,[previous[0]+base,previous[1]+tax]);
}
export function prepareReportingDay(rows,entity,date) {
  if(!entity||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('BILLING_REPORT_SCOPE');
  const taxes=new Map(),goods=new Map(),paid=new Map(),review=[],domestic=[],international=[],seen=new Set();
  // A matched reversal cancels only its own receipt. Keep the correction for review.
  const reversed=new Set();
  const payments=new Map(rows.filter(r=>r.kind==='payment'&&!r.correction).map(r=>[r.source_id,r]));
  for(const r of rows){
    if(r.reversal_of==null)continue;
    const source=payments.get(r.reversal_of);
    if(!r.correction||r.kind!=='payment'||!source||!source.document_id||source.document_id!==r.document_id||
       source.scope!==r.scope||reversed.has(r.reversal_of)||cents(source.amount)!==cents(r.amount))
      throw new Error('BILLING_REPORT_REVERSAL');
    reversed.add(r.reversal_of);
  }
  for(const row of rows) {
    if(row.entity_id!==entity||row.actual_date!==date)throw new Error('BILLING_REPORT_SCOPE');
    const key=row.kind+'/'+row.source_id;
    if(seen.has(key))throw new Error('BILLING_REPORT_DUPLICATE');
    seen.add(key);
    if(row.kind==='payment'&&reversed.has(row.source_id))continue;
    if(row.correction||row.scope==='review'||(row.kind==='payment'&&!row.allocation)){
      review.push(row.source_id);continue;
    }
    if(row.kind==='transaction'){
      if(row.scope==='b2bint'){international.push({invoice:row.number,date:row.issue_date,breakdown:row.breakdown});continue;}
      if(row.scope!=='b2c')throw new Error('BILLING_REPORT_SCOPE');
      if(Object.values(row.breakdown).some(b=>b.regime!=='standard')){review.push(row.source_id);continue;}
      if(row.category==='mixed'){
        for(const line of row.lines)add(line.nature==='goods'?goods:taxes,String(line.vat_rate),cents(line.net),cents(line.tax));
        continue;
      }
      for(const band of Object.values(row.breakdown))add(row.category==='goods'?goods:taxes,String(band.rate),cents(band.net),cents(band.tax));
    }else if(row.kind==='payment'){
      const subtotals=Object.entries(row.allocation).map(([k,v])=>({tax_percent:String(row.breakdown[k].rate),amount:decimal(cents(v)),currency_code:'EUR'}));
      if(subtotals.reduce((n,x)=>n+cents(x.amount),0n)!==cents(row.amount))throw new Error('BILLING_REPORT_ALLOCATION');
      if(row.scope==='b2c'){for(const b of subtotals)add(paid,b.tax_percent,cents(b.amount));}
      else if(row.scope==='b2bint')international.push({role_code:'SE',invoice_number:row.number,issue_date:row.issue_date,payment_date:date,subtotals});
      else if(row.scope==='domestic')domestic.push({invoice:row.number,date,subtotals});
      else throw new Error('BILLING_REPORT_SCOPE');
    }else throw new Error('BILLING_REPORT_KIND');
  }
  function daily(entries,category){
    const lines=[...entries].sort(([a],[b])=>Number(a)-Number(b));
    return lines.length?{role_code:'SE',date,currency:'EUR',category_code:category,
      tax_exclusive_amount:decimal(lines.reduce((n,[,[v]])=>n+v,0n)),tax_total:decimal(lines.reduce((n,[,[,v]])=>n+v,0n)),
      tax_subtotals:lines.map(([tax_percent,[base,tax]])=>({tax_percent,taxable_amount:decimal(base),tax_total:decimal(tax)}))}:null;
  }
  const transactions=[daily(taxes,'TPS1'),daily(goods,'TLB1')].filter(Boolean);
  const transaction=transactions.length===1?transactions[0]:null;
  const payment=paid.size?{date,subtotals:[...paid].map(([tax_percent,[v]])=>({tax_percent,amount:decimal(v),currency_code:'EUR'}))}:null;
  return {date,transaction,transactions,payment,domestic,international,review,ready:review.length===0};
}

// Issued documents and cash movements are immutable. Rebuild only affected days,
// including the original receipt date for a reversal, independently of UI filters.
export async function refreshReporting(entity,{documents,history},read,previous,active=()=>true) {
  const versions=new Map(),receipts=new Map(),reversals=new Map();
  function addDay(day){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new Error('BILLING_REPORT_SCOPE');
    versions.set(day,(versions.get(day)||0)+1);
  }
  for(const d of documents){
    if(d.entity_id===entity&&d.status==='issued')addDay(d.issued_on);
  }
  for(const h of history){
    if(h.entity_id===entity&&h.kind==='payment'){
      receipts.set(h.id,h.data.date);
      addDay(h.data.date);
    }
  }
  for(const h of history){
    if(h.entity_id===entity&&h.kind==='reverse'){
      addDay(receipts.get(h.data.payment_id));
      reversals.set(h.id,h.data.payment_id);
    }
  }
  const days=new Map(),changed=[];
  for(const [date,version] of versions){
    const cached=previous?.entity===entity&&previous.days.get(date);
    if(cached?.version===version)days.set(date,cached);
    else changed.push(date);
  }
  for(let offset=0;offset<changed.length;offset+=40){
    if(!active())return null;
    const batch=changed.slice(offset,offset+40);
    const grouped=new Map(batch.map(day=>[day,[]]));
    for(const row of await read(entity,batch)){
      if(row.entity_id!==entity||!grouped.has(row.actual_date))throw new Error('BILLING_REPORT_SCOPE');
      grouped.get(row.actual_date).push(row);
    }
    for(const [date,entries] of grouped){
      const report=prepareReportingDay(entries.map(row=>row.kind==='payment'&&row.correction
        ? {...row,reversal_of:reversals.get(row.source_id)} : row),entity,date);
      const review=new Set(report.review),checks=new Map();
      for(const row of entries){
        if(review.has(row.source_id)){
          const reason=row.correction?'correction':row.kind==='payment'&&!row.allocation?'allocation':'scope';
          checks.set(row.document_id,reason);
        }
      }
      days.set(date,{version:versions.get(date),report,checks});
    }
  }
  const checks=new Map();
  for(const day of days.values())for(const [id,reason] of day.checks)checks.set(id,reason);
  return {entity,days,checks};
}

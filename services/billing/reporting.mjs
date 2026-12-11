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
  for(const row of rows) {
    if(row.entity_id!==entity||row.actual_date!==date)throw new Error('BILLING_REPORT_SCOPE');
    const key=row.kind+'/'+row.source_id;
    if(seen.has(key))throw new Error('BILLING_REPORT_DUPLICATE');
    seen.add(key);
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

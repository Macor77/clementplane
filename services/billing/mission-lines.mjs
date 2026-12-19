// The one-based number is stored on the internal mission link, never on a printable line.
export function invoiceLine(regime,mission) {
  return {service_dates:mission?.service_dates?.length?mission.service_dates:[''],
    final_client:mission?.final_client||'',city:mission?.city||'',postal_prefix:mission?.postal_prefix||'',
    nature:'service',label:mission?.title||'',unit:mission?.unit||'prestation',quantity:'1',unit_price:String(mission?.price??''),
    discount_pct:'0',regime,vat_rate:regime==='standard'?'20':'0'};
}

export function appendSessions(draft,selected,regime,kind) {
  const links=draft.missions||[];
  const empty=invoiceLine(regime);
  // A date, discount or other manual input is meaningful even without a label or price.
  const blank=!links.length&&draft.lines.length===1&&Object.keys(draft.lines[0]).length===Object.keys(empty).length&&
    Object.entries(empty).every(([key,v])=>JSON.stringify(draft.lines[0][key])===JSON.stringify(v));
  const kept=blank?[]:draft.lines;
  return {...draft,
    lines:[...kept,...selected.map(m=>invoiceLine(regime,m))],
    missions:[...links,...selected.map((m,i)=>({id:m.mission_id,origin:m.origin,
      allocation:kind==='deposit'?'partial':'final',line_number:kept.length+i+1}))]};
}

export function removeInvoiceLine(draft,index) {
  const number=index+1;
  return {...draft,lines:draft.lines.filter((_,i)=>i!==index),
    missions:(draft.missions||[]).filter(m=>m.line_number!==number)
      .map(m=>m.line_number>number?{...m,line_number:m.line_number-1}:m)};
}

export function linksReady(draft) {
  const numbers=(draft.missions||[]).map(m=>m.line_number);
  return new Set(numbers).size===numbers.length&&numbers.every(n=>Number.isInteger(n)&&n>=1&&n<=draft.lines.length);
}

const cents = value => Math.round(Number(value) * 100);
const fold = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const byName = new Intl.Collator('fr', {sensitivity:'base',numeric:true});

export const invoiceViews = [
  ['all','Toutes'], ['open','À encaisser'], ['late','En retard'],
  ['case','Litiges et impayés'], ['paid','Soldées'], ['draft','Brouillons'],
];

export function invoiceState(b, day) {
  if (!b) return {label:'À vérifier',tone:'neutral'};
  if (Number(b.remaining)<0) return {label:'Trop-perçu',tone:'warning'};
  if (Number(b.remaining)===0) return {label:'Soldée',tone:'paid'};
  if (b.due_date && b.due_date<day) return {label:'En retard',tone:'late'};
  if (Number(b.paid)>0) return {label:'Paiement partiel',tone:'partial'};
  return {label:'À encaisser',tone:'open'};
}

// The receipt date can differ from the date on which the trainer entered it.
function paymentDates(history) {
  const reversed=new Set(history.filter(h=>h.kind==='reverse').map(h=>h.entity_id+'/'+h.data.payment_id));
  const result=new Map();
  for(const event of history) {
    if(event.kind!=='payment'||reversed.has(event.entity_id+'/'+event.id))continue;
    const key=event.entity_id+'/'+event.document_id;
    const entry=result.get(key)||{count:0,latest:''};
    entry.count++;
    if(event.data.date>entry.latest)entry.latest=event.data.date;
    result.set(key,entry);
  }
  return result;
}

export const invoicePeriods=[
  ['all','Toutes les périodes'], ['month','Ce mois-ci'], ['lastMonth','Mois dernier'],
  ['quarter','Ce trimestre'], ['lastQuarter','Trimestre dernier'],
  ['year','Cette année'], ['lastYear','Année dernière'], ['custom','Personnalisée'],
];

// day is already a Paris civil date. UTC is used only for calendar arithmetic.
export function issuePeriod({period='all',from,to},day) {
  if(period==='all')return null;
  if(period==='custom'){
    if(!from||!to)return {error:'Renseigne les deux dates de la période.'};
    if(from>to)return {error:'La date de fin doit être égale ou postérieure à la date de début.'};
    return {from,to};
  }
  const [year,month]=day.split('-').map(Number);
  const size=({month:1,lastMonth:1,quarter:3,lastQuarter:3,year:12,lastYear:12})[period];
  const start=Math.floor((month-1)/size)*size-(period.startsWith('last')?size:0);
  const date=(offset,n)=>new Date(Date.UTC(year,start+offset,n)).toISOString().slice(0,10);
  return {from:date(0,1),to:date(size,0)};
}

// The server balance already accounts for credits, deposits and payment reversals.
export function invoiceOverview({documents,balances,history=[]},day,period=null) {
  const payments=paymentDates(history);
  const index=new Map(balances.map(b=>[b.id,b]));
  const totals={billed:0,paid:0,open:0,late:0,disputed:0};
  const counts=Object.fromEntries(invoiceViews.map(([key])=>[key,0]));
  const selected=period?documents.filter(d=>d.status==='issued'&&d.issued_on>=period.from&&d.issued_on<=period.to):documents;
  const rows=selected.map(d=>{
    const draft=d.status==='draft',credit=d.kind==='credit'&&!draft;
    const match=index.get(d.id);
    const b=!draft&&!credit&&match?.entity_id===d.entity_id?match:null;
    const state=draft?{label:'Brouillon',tone:'neutral'}:credit?{label:'Avoir',tone:'neutral'}:invoiceState(b,day);
    const views=['all'];
    if(draft)views.push('draft');
    if(b){
      const remaining=Math.max(0,cents(b.remaining));
      totals.billed+=cents(b.gross)-cents(b.applied);
      totals.paid+=cents(b.paid);
      totals.open+=remaining;
      if(remaining>0)views.push('open');
      if(state.tone==='paid')views.push('paid');
      if(state.tone==='late'){views.push('late');totals.late+=remaining;}
      // A case can still be open after payment. Never infer payment from case status.
      if(b.suspended){views.push('case');totals.disputed+=remaining;}
    }
    for(const view of views)counts[view]++;
    const payment=b?.paid>0?payments.get(d.entity_id+'/'+d.id):null;
    return {d,b,payment,draft,credit,state,views,search:fold([d.customer_name,d.number,d.reference].join(' '))};
  });
  return {rows,counts,totals:Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,v/100]))};
}

export const initialList={view:'all',search:'',sort:'recent',period:'all',from:'',to:''};
export function selectInvoices(rows,{view,search,sort}) {
  const terms=fold(search).split(/\s+/);
  return rows.filter(r=>r.views.includes(view)&&terms.every(t=>r.search.includes(t))).sort((a,b)=>{
    const recent=Date.parse(b.d.issued_at)-Date.parse(a.d.issued_at);
    if(sort==='client')return byName.compare(a.d.customer_name||'',b.d.customer_name||'')||recent||0;
    if(sort==='balance'){
      const delta=Number(b.b?.remaining??-Infinity)-Number(a.b?.remaining??-Infinity);
      if(delta)return delta;
    }
    if(sort==='due'){
      const due=(a.b?.remaining>0?a.b.due_date:'9999').localeCompare(b.b?.remaining>0?b.b.due_date:'9999');
      if(due)return due;
    }
    if(a.draft!==b.draft)return a.draft?-1:1;
    return recent||byName.compare(b.d.number||'',a.d.number||'');
  });
}

// Preview only. PostgreSQL checks the displayed balance under the document
// lock and validates the selected entry before recording a movement.
function amountCents(value){
  const m=/^(-?)([0-9]{1,14})(?:\.([0-9]{1,2}))?$/.exec(String(value));
  if(!m)return null;
  const n=Number(m[2])*100+Number((m[3]??'').padEnd(2,'0'));
  return Number.isSafeInteger(n)?(m[1]?-n:n):null;
}
export function paymentProjection(balance,action,value){
  if(action!=='payment'&&action!=='reverse')return null;
  const paid=amountCents(balance.paid),remaining=amountCents(balance.remaining),amount=amountCents(value);
  if(paid===null||remaining===null||amount===null||amount<=0||amount>(action==='payment'?remaining:paid))return null;
  const change=action==='payment'?amount:-amount;
  if(!Number.isSafeInteger(paid+change)||!Number.isSafeInteger(remaining-change))return null;
  return {paid:(paid+change)/100,remaining:(remaining-change)/100};
}

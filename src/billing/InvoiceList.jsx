import {useMemo,useState} from 'react';
import {today} from './client';
import BillingHelp from './BillingHelp';
import IssuedList from './IssuedList';
import {money,kinds,displayDate} from '../../services/billing/display.mjs';
import {initialList,invoiceOverview,invoiceViews,invoicePeriods,issuePeriod,selectInvoices} from '../../services/billing/invoice-list.mjs';
import './invoice-list.css';

function DocumentIcon(){
  return <svg className="inv-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 12h6M9 16h4"/>
  </svg>;
}

export function InvoiceState({state}){
  return <span className={'inv-status inv-'+state.tone}>{state.label}</span>;
}

// Draft search and edit controls never apply to the read-only issued list.
export function DraftList({data,open,write,openIssued}){
  const [search,setSearch]=useState('');
  const fold=value=>value.trim().normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('fr');
  const query=fold(search);
  const names=new Map(data.customers.map(c=>[c.id,c.legal_name]));
  const drafts=data.documents.filter(d=>d.status==='draft'&&d.kind==='invoice').map(d=>({
    id:d.id,customer:names.get(d.customer_id)||d.customer_name||'Client à choisir',
    reference:d.reference||'',title:d.first_line||'',gross:d.gross,date:d.updated_at?.slice(0,10),
  }));
  const visible=drafts.filter(d=>fold([d.customer,d.reference,d.title].join(' ')).includes(query));
  return <><section className="inv-list" aria-label="Brouillons de facture">
    <div className="inv-heading"><h1>Factures</h1>
      {write&&<button type="button" className="bill-primary" onClick={()=>open('new')}><span aria-hidden="true">＋</span> Nouvelle facture</button>}
    </div>
    {!drafts.length?<div className="inv-empty"><strong>Aucun brouillon enregistré.</strong>
      {write&&<p>Crée une facture à partir de tes missions ou saisis tes prestations directement.</p>}
    </div>:<>
      <div className="bill-row">
        <h2>Mes brouillons ({drafts.length})</h2>
        <label className="bill-field"><input type="search" aria-label="Rechercher un brouillon" placeholder="Client, référence, prestation"
          value={search} onChange={event=>setSearch(event.target.value)}/></label>
      </div>
      {!visible.length&&<p role="status">Aucun brouillon ne correspond à ta recherche.</p>}
      {visible.map(({id,customer,reference,title,gross,date})=><article key={id} className="bill-card bill-row">
        <div style={{flex:'1 1 16rem',minWidth:0,overflowWrap:'anywhere'}}><strong>{customer}</strong>
          {title&&<small>{title}</small>}
          {reference&&<small>Référence · {reference}</small>}
          {date&&<small>Dernière modification le {displayDate(date)}</small>}
        </div>
        {gross!=null&&<strong>{money(gross)} TTC</strong>}
        <button type="button" aria-label={[write?'Reprendre':'Voir',customer,reference||title].filter(Boolean).join(' · ')}
          onClick={()=>open(id)}>{write?'Reprendre':'Voir'}</button>
      </article>)}
    </>}
  </section>
  <IssuedList rows={data.issued} entity={data.settings?.id} open={openIssued}/></>;
}

function PeriodFilter({filters,patch,day}){
  function select(period){
    if(period==='custom'&&!filters.from&&!filters.to){
      const current=issuePeriod(filters,day);
      patch({period,from:current?.from||day.slice(0,8)+'01',to:current?.to||day});
    }else patch({period});
  }
  return <div className="inv-period">
    <label>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>
      </svg>
      Émission
      <select aria-label="Période d’émission" value={filters.period} onChange={e=>select(e.target.value)}>
        {invoicePeriods.map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <BillingHelp label="Période d’émission">
      Le tableau et les totaux portent sur les factures émises pendant cette période. Les paiements et les avoirs liés sont pris en compte même s’ils sont plus récents. Pour retrouver les brouillons, choisis « Toutes les périodes ».
    </BillingHelp>
  </div>;
}

function Summary({totals}){
  return <dl className="inv-totals" aria-label="Totaux des factures de la période">
    {[['Facturé TTC',totals.billed],['Encaissé',totals.paid],['Reste à encaisser',totals.open],
      ['Dont en retard',totals.late],['En litige ou impayé',totals.disputed]].map(([label,amount])=>
      <div key={label} className={amount===0?'inv-zero':undefined}><dt>{label}</dt><dd>{money(amount)}</dd></div>)}
  </dl>;
}

function InvoiceRow({row,open,write}){
  const {d,b,payment,draft,credit,state}=row;
  const amount=n=>n==null?'—':money(credit?-Number(n):n);
  const title=d.number||'Brouillon',customer=d.customer_name||'Client à choisir';
  const action=b?'Suivi':draft&&write?'Reprendre':'Voir';
  return <tr>
    <td className="inv-id">
      <button type="button" onClick={()=>open(d.id)} aria-label={'Ouvrir '+title+' · '+customer}>
        <DocumentIcon/><span>{title}{d.kind!=='invoice'&&!credit&&<small>{kinds[d.kind]}</small>}</span>
      </button>
    </td>
    <td className="inv-date">{displayDate(d.issued_on)}</td>
    <td className="inv-client">{customer}{d.reference&&<small>{d.reference}</small>}</td>
    <td className="inv-amount inv-net">{amount(d.net)}</td>
    <td className="inv-amount inv-total"><span>TTC</span>{amount(d.gross)}</td>
    <td className="inv-amount inv-paid-amount"><span>Encaissé</span>{amount(b?.paid)}
      {payment&&<small>{payment.count>1?payment.count+' paiements':displayDate(payment.latest)}</small>}
      {Number(b?.applied)>0&&<small>Avoir {money(b.applied)}</small>}
    </td>
    <td className="inv-amount inv-due"><span>Reste TTC</span>{amount(b?.remaining)}</td>
    <td className="inv-progress">
      <InvoiceState state={state}/>
      {b?.suspended&&<small className="inv-suspended">Relances suspendues</small>}
      {b?.remaining>0&&<small>Éch. {displayDate(b.due_date)}</small>}
    </td>
    <td className="inv-action">
      <button type="button" aria-label={action+' · '+title+' · '+customer} onClick={()=>open(d.id,{follow:!!b})}>
        {action}<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m6 4 4 4-4 4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
    </td>
  </tr>;
}

export default function InvoiceList({data,filters,setFilters,open,write}){
  const day=today();
  const {period,from,to}=filters;
  const range=useMemo(()=>issuePeriod({period,from,to},day),[period,from,to,day]);
  const {rows,totals,counts}=useMemo(()=>invoiceOverview(data,day,range),[data,day,range]);
  const visible=useMemo(()=>selectInvoices(rows,filters),[rows,filters]);
  const patch=changes=>setFilters(previous=>({...previous,...changes}));
  return <section className="inv-list" aria-label="Liste des factures">
    <div className="inv-heading"><h1>Factures</h1>
      <PeriodFilter {...{filters,patch,day}}/>
      {write&&<button type="button" className="bill-primary" onClick={()=>open('new')}><span aria-hidden="true">＋</span> Nouvelle facture</button>}
    </div>
    {period==='custom'&&<div className="inv-range">
      <label>Du<input type="date" aria-label="Début de période" value={from} max="9999-12-31" onChange={e=>patch({from:e.target.value})}/></label>
      <label>Au<input type="date" aria-label="Fin de période" value={to} max="9999-12-31" onChange={e=>patch({to:e.target.value})}/></label>
    </div>}
    {range?.error?<p role="alert" className="inv-range-error">{range.error}</p>:
    !data.documents.length?<p className="inv-empty">Aucune facture pour cet émetteur.</p>:<>
      <Summary totals={totals}/>
      <div className="inv-register">
        <div className="inv-filters" role="group" aria-label="Filtrer les factures">
          {invoiceViews.map(([view,label])=><button type="button" key={view} aria-pressed={filters.view===view}
            onClick={()=>patch({view})}>{label} <span>{counts[view]}</span></button>)}
        </div>
        <div className="inv-controls">
          <label>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>
            <input type="search" aria-label="Rechercher une facture" placeholder="N°, client ou référence" value={filters.search} onChange={e=>patch({search:e.target.value})}/>
          </label>
          <select className="inv-mobile-filter" aria-label="État des factures" value={filters.view} onChange={e=>patch({view:e.target.value})}>
            {invoiceViews.map(([view,label])=><option key={view} value={view}>{view==='case'?'Litiges / impayés':label} ({counts[view]})</option>)}
          </select>
          <select aria-label="Trier les factures" value={filters.sort} onChange={e=>patch({sort:e.target.value})}>
            <option value="recent">Plus récentes</option><option value="due">Échéance proche</option>
            <option value="balance">Reste décroissant</option><option value="client">Client de A à Z</option>
          </select>
        </div>
        <span className="inv-sr" role="status">{visible.length} résultat{visible.length!==1?'s':''}</span>
        {!visible.length?<div className="inv-empty">
          {range&&filters.view==='draft'?'Les brouillons n’ont pas encore de date d’émission.':
            !rows.length?'Aucune facture émise sur cette période.':'Aucune facture ne correspond à ces critères.'}
          {range&&(!rows.length||filters.view==='draft')?
            <button type="button" onClick={()=>patch({period:'all'})}>Voir toutes les périodes</button>:
            <button type="button" onClick={()=>setFilters(initialList)}>Réinitialiser les filtres</button>}
        </div>:
        <table className="inv-table" aria-label="Factures et règlements">
          <thead><tr>{['N° de facture','Émission','Client','HT','TTC','Encaissé','Reste TTC','État','Action'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{visible.map(row=><InvoiceRow key={row.d.id} {...{row,open,write}}/>)}</tbody>
        </table>}
      </div>
    </>}
  </section>;
}

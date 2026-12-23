import {displayDate,money} from '../../services/billing/display.mjs';
import {durablePilot} from './config';
import './issued-list.css';

// Both server projections are scoped to one issuer. Use only their immutable
// invoice identity and calculated balances, never current customer details.
export default function IssuedList({rows,entity,recent=false,open}){
  if(!durablePilot||!entity||!Array.isArray(rows)||!rows.length)return null;
  if(!rows.every(row=>row?.id&&row.entity_id===entity&&
      typeof row.number==='string'&&(row.customer==null||typeof row.customer==='string')&&typeof row.issued_on==='string'&&
      [row.gross,row.paid,row.remaining].every(Number.isFinite)))return null;
  const visible=recent?rows.slice(0,5):rows;
  const canOpen=row=>open&&!recent&&row.originals===true&&['invoice','credit'].includes(row.kind);
  return <section className="bill-issued" aria-label="Factures émises">
    <h2>Factures émises</h2>
    {!visible.some(canOpen)&&<p>{recent&&visible.length===5?'Les 5 plus récentes · ':''}Lecture seule</p>}
    {visible.map(row=><article key={row.id}>
      <div>
        <strong>{row.number}</strong>
        {row.kind==='credit'?<span>Avoir intégral</span>:row.credited&&<span>Facture annulée par un avoir</span>}
        <span>{row.customer?.trim()||'Client non renseigné'}</span>
        <time dateTime={row.issued_on}>{displayDate(row.issued_on)}</time>
      </div>
      <dl>
        <div><dt>Total TTC</dt><dd>{money(row.gross)}</dd></div>
        {row.kind!=='credit'&&!row.credited&&<>
          <div><dt>Encaissé</dt><dd>{money(row.paid)}</dd></div>
          <div><dt>Reste à encaisser</dt><dd>{money(row.remaining)}</dd></div>
        </>}
      </dl>
      {canOpen(row)&&
        <button type="button" onClick={()=>open(row.id)}>Ouvrir {row.number}</button>}
    </article>)}
  </section>;
}

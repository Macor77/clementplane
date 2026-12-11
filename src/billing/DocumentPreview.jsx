import { useState } from 'react';
import { displayDate, interventionDetails, operationLabel, servicePeriod, frameworkLabel, kinds, money, regimes } from '../../services/billing/display.mjs';

async function downloadPdf(snapshot){
  const {renderInvoicePdf}=await import('../../services/billing/pdf.mjs');
  const title=(snapshot.number||'brouillon').replace(/[^a-z0-9_-]/gi,'-');
  const blob=new Blob([await renderInvoicePdf(snapshot)],{type:'application/pdf'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url;a.download='Simulation-'+title+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export default function DocumentPreview({snapshot,onClose}) {
  const [message,setMessage]=useState('');
  return <section className="bill-preview" aria-label="Aperçu de la facture">
    <div className="bill-tools"><button onClick={onClose}>Fermer l’aperçu</button>
      <button onClick={()=>downloadPdf(snapshot).catch(()=>setMessage('Utilise « Imprimer / enregistrer en PDF » pour préserver tous les caractères de ce document.'))}>Télécharger le PDF</button>
      <button onClick={()=>window.print()}>Imprimer / enregistrer en PDF</button></div>
    {message&&<p role="status">{message}</p>}
    <article className="bill-paper">
      <header><small>Simulation Clementplane · Sans transmission</small><h2>{kinds[snapshot.kind]} {snapshot.number||'en brouillon'}</h2>
        <p>{operationLabel(snapshot)}{!snapshot.amounts.lines.some(l=>l.service_dates)&&' · '+servicePeriod(snapshot)} · Échéance {displayDate(snapshot.due_date)}</p>
        {frameworkLabel(snapshot)&&<p>{frameworkLabel(snapshot)}</p>}
        {snapshot.issued_on&&<p>Émise le {displayDate(snapshot.issued_on)}</p>}</header>
      <div className="bill-addresses">{[['Émetteur',snapshot.seller],['Client',snapshot.buyer]].map(([label,party])=><section key={label}>
        <small>{label}</small><strong>{party.name}</strong><p>{party.address}</p>
        <small>{[party.siren&&'SIREN '+party.siren,party.vat_number,party.country].filter(Boolean).join(' · ')}</small></section>)}</div>
      {snapshot.original_number&&<p>Pièce d’origine · {snapshot.original_number}</p>}{snapshot.reference&&<p>Référence · {snapshot.reference}</p>}
      <div className="bill-lines">{snapshot.amounts.lines.map((l,i)=><div key={i}><strong>{l.label}</strong><b>{money(l.net)} HT</b>
        {interventionDetails(l).map((text,index)=><small key={index}>{text}</small>)}
        <small>{snapshot.amounts.category==='mixed'&&(l.nature==='goods'?'Produit · ':'Service · ')}{l.quantity} {l.unit} × {money(l.unit_price)}{Number(l.discount_pct)>0&&' · Remise '+l.discount_pct+' %'} · {regimes[l.regime]} {l.vat_rate} %</small></div>)}</div>
      {snapshot.amounts.deposits?.map(d=><p key={d.id}>Acompte déduit · {d.number} · {money(d.amounts.gross)}</p>)}
      <dl className="bill-totals"><dt>Total HT</dt><dd>{money(snapshot.amounts.net)}</dd>
        {Object.values(snapshot.amounts.vat_breakdown||{}).map(b=><div key={b.regime+b.rate}>
          <dt>TVA {b.rate} % <small>Base {money(b.net)}</small></dt><dd>{money(b.tax)}</dd></div>)}
        <dt className="bill-grand">Total TTC</dt><dd className="bill-grand">{money(snapshot.amounts.gross)}</dd></dl>
      <footer>{snapshot.amounts.transfer_iban&&<section><h3>Paiement par virement</h3><p>IBAN · {snapshot.amounts.transfer_iban.match(/.{1,4}/g).join(' ')}</p></section>}{[snapshot.terms,snapshot.recovery_notice,snapshot.penalty_notice,snapshot.discount_notice,snapshot.notices,snapshot.notes]
        .filter(Boolean).map((text,i)=><p key={i}>{text}</p>)}</footer></article>
  </section>;
}

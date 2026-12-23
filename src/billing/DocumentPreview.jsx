import { useEffect, useState } from 'react';
import {rpc} from './client';
import {readPdfCopy} from '../../services/billing/read-pdf.mjs';
import {InvoiceLogo} from './InvoiceIdentity';
import {issuerName,identityLines,taxNotices} from '../../services/billing/invoice-identity.mjs';
import { displayDate, interventionDetails, operationLabel, servicePeriod, frameworkLabel, kinds, money, regimes } from '../../services/billing/display.mjs';

async function pdfObjectUrl(snapshot){
  const {renderInvoicePdf}=await import('../../services/billing/pdf.mjs');
  return URL.createObjectURL(new Blob([await renderInvoicePdf(snapshot)],{type:'application/pdf'}));
}

export default function DocumentPreview({snapshot,onClose,entity,documentId}) {
  const archived=Object.hasOwn(snapshot,'pdf_archive');
  const [attempt,retry]=useState(0);
  const [message,setMessage]=useState(''),[pdf,setPdf]=useState(''),[showPdf,setShowPdf]=useState(false);
  const modern=snapshot.print_layout===2||!snapshot.number;
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    let url,timer,reads=0;
    setPdf('');setShowPdf(false);setMessage('');
    async function prepare(){
      try{
        if(archived){
          if(snapshot.pdf_archive!==1)throw Error();
          const bytes=await readPdfCopy({entity,documentId,number:snapshot.number},rpc,signal);
          if(signal.aborted)return;
          if(!bytes){
            if(++reads>=7)throw Error();
            timer=setTimeout(prepare,Math.min(200*2**reads,2000));
            return;
          }
          url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        }else url=await pdfObjectUrl(snapshot);
        if(signal.aborted)URL.revokeObjectURL(url);
        else setPdf(url);
      }catch{
        if(!signal.aborted)setMessage(archived?'Le PDF archivé est indisponible. Réessaie dans un instant. Si le problème persiste, contacte l’assistance.':
          'Le PDF n’a pas pu être préparé. Tu peux imprimer la version affichée.');
      }
    }
    prepare();
    return ()=>{controller.abort();clearTimeout(timer);if(url)URL.revokeObjectURL(url);};
  },[snapshot,archived,entity,documentId,attempt]);
  return <section className="bill-preview" aria-label="Aperçu de la facture">
    <div className="bill-tools">{onClose&&<button onClick={onClose}>Fermer l’aperçu</button>}
      <button disabled={!pdf} aria-pressed={showPdf} onClick={()=>setShowPdf(!showPdf)}>{showPdf?'Revenir au détail':'Voir le PDF au format A4'}</button>
      <button disabled={!pdf} onClick={()=>{const a=document.createElement('a');a.href=pdf;a.download='Simulation-'+(snapshot.number||'brouillon').replace(/[^a-z0-9_-]/gi,'-')+'.pdf';a.click();}}>Télécharger le PDF</button>
      <button onClick={()=>window.print()}>{archived?'Imprimer le détail':'Imprimer / enregistrer en PDF'}</button></div>
    {archived&&!message&&<small role="status">{pdf?'PDF archivé · Copie vérifiée':'Préparation du PDF archivé…'}</small>}
    {archived&&message&&<button type="button" onClick={()=>retry(i=>i+1)}>Réessayer le PDF</button>}
    {!archived&&snapshot.number&&pdf&&<small>PDF reconstitué à partir de la pièce enregistrée.</small>}
    {message&&<p role="status">{message}</p>}
    {modern&&!snapshot.number&&!snapshot.seller.print_identity?.status&&<p className="bill-print-note">
      Complète le statut de ton entreprise dans « Facture et logo » pour que son identité juridique figure sur la facture.</p>}
    {showPdf&&pdf&&<section className="bill-a4-view"><a href={pdf} target="_blank" rel="noreferrer">Ouvrir le PDF dans un nouvel onglet</a>
      <iframe title="Facture PDF au format A4" src={pdf}/></section>}
    <article className={'bill-paper'+(showPdf?' bill-paper-detail-hidden':'')}>
      <header>{modern&&<InvoiceLogo logo={snapshot.seller.print_identity?.logo}/>}<small>Simulation Clementplane · Sans transmission</small><h2>{kinds[snapshot.kind]} {snapshot.number?'n° '+snapshot.number:'en brouillon'}</h2>
        {!snapshot.number&&<p className="bill-draft-notice">Le numéro définitif sera attribué à l’émission.</p>}
        <p>{operationLabel(snapshot)}{!snapshot.amounts.lines.some(l=>l.service_dates)&&' · '+servicePeriod(snapshot)} · Échéance {displayDate(snapshot.due_date)}</p>
        {frameworkLabel(snapshot)&&<p>{frameworkLabel(snapshot)}</p>}
        {snapshot.issued_on&&<p>{snapshot.kind==='credit'?'Émis':'Émise'} le {displayDate(snapshot.issued_on)}</p>}</header>
      <div className="bill-addresses">{[['Émetteur',snapshot.seller],['Client',snapshot.buyer]].map(([label,party])=><section key={label}>
        <small>{label}</small><strong>{modern&&label==='Émetteur'?issuerName(snapshot):party.name}</strong><p>{party.address}</p>
        {modern&&label==='Émetteur'&&identityLines(snapshot).map((text,i)=><small key={i}>{text}</small>)}
        {modern&&label==='Client'&&party.office&&party.office!==party.address&&<small>Siège · {party.office}</small>}
        <small>{[party.siren&&'SIREN '+party.siren,party.vat_number,party.country].filter(Boolean).join(' · ')}</small></section>)}</div>
      {modern&&snapshot.ship_to&&<p><strong>Adresse de livraison</strong><br/>{[snapshot.ship_to.street,[snapshot.ship_to.postal,snapshot.ship_to.city].filter(Boolean).join(' '),snapshot.ship_to.country].filter(Boolean).join(', ')}</p>}
      {snapshot.original_number&&<p>Pièce d’origine · {snapshot.original_number}{snapshot.original_date?' du '+displayDate(snapshot.original_date):''}</p>}{snapshot.reference&&<p>Référence · {snapshot.reference}</p>}
      <div className="bill-lines">{snapshot.amounts.lines.map((l,i)=><div key={i}><strong>{l.label}</strong><b>{money(l.net)} HT</b>
        {l.line_note?.trim()&&<small className="bill-line-note">{l.line_note.trim()}</small>}
        {interventionDetails(l).map((text,index)=><small key={index}>{text}</small>)}
        <small>{snapshot.amounts.category==='mixed'&&(l.nature==='goods'?'Produit · ':'Service · ')}{l.quantity} {l.unit} × {new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:4}).format(l.unit_price)}{Number(l.discount_pct)>0&&' · Remise '+l.discount_pct+' %'} · {regimes[l.regime]} {l.vat_rate} %</small></div>)}</div>
      {snapshot.amounts.deposits?.map(d=><p key={d.id}>Acompte déduit · {d.number} · {money(d.amounts.gross)}</p>)}
      <dl className="bill-totals"><dt>Total HT</dt><dd>{money(snapshot.amounts.net)}</dd>
        {Object.values(snapshot.amounts.vat_breakdown||{}).map(b=><div key={b.regime+b.rate}>
          <dt>TVA {b.rate} % <small>Base {money(b.net)}</small></dt><dd>{money(b.tax)}</dd></div>)}
        <dt className="bill-grand">Total TTC</dt><dd className="bill-grand">{money(snapshot.amounts.gross)}</dd></dl>
      <footer>{snapshot.amounts.transfer_iban&&<section><h3>Paiement par virement</h3><p>IBAN · {snapshot.amounts.transfer_iban.match(/.{1,4}/g).join(' ')}</p></section>}{[snapshot.terms,snapshot.recovery_notice,snapshot.penalty_notice,snapshot.discount_notice,...(modern?taxNotices(snapshot):[]),snapshot.notices,snapshot.notes]
        .filter(Boolean).map((text,i)=><p key={i}>{text}</p>)}</footer></article>
  </section>;
}

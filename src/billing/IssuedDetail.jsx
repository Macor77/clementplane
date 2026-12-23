import {useEffect,useRef,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {displayDate,money} from '../../services/billing/display.mjs';
import {formSaved,methods,today} from './client';
import {downloadArchive,followup} from './liveClient';
import {Field} from './forms';
import LiveReview from './LiveReview';
import {useOperation} from './useOperation';
import {useBillingSignal} from './useBillingSignal';

export default function IssuedDetail({entity,row,home,reload,afterIssue,live=false}){
  const screen=useBillingSignal(useLocation()),op=useOperation();
  const [detail,setDetail]=useState(null);
  const [amount,setAmount]=useState(''),[method,setMethod]=useState('transfer'),[date,setDate]=useState(today());
  const [receipt,setReceipt]=useState(null);
  const [provider,setProvider]=useState(''),[reference,setReference]=useState(''),[submitted,setSubmitted]=useState(today());
  const commands=useRef(new Map());
  useEffect(()=>{
    if(detail!==null)return;
    const controller=new AbortController(),{signal}=controller;
    followup(entity,row,'detail',{},signal)
      .then(data=>{if(!signal.aborted)setDetail(data);})
      .catch(()=>{if(!signal.aborted)setDetail(false);});
    return ()=>controller.abort();
  },[entity,row,detail]);

  function record(action,params,form){
    if(!live)return;
    op.run(async()=>{
      const signal=screen();
      const key=JSON.stringify([action,params]);
      if(!commands.current.has(key))commands.current.set(key,crypto.randomUUID());
      const command=commands.current.get(key);
      const result=await followup(entity,row,action,{...params,p_command:command},signal);
      if(action==='pay'&&!result.receipts.some(r=>r.id===command&&!r.reversed&&r.amount===params.p_amount&&
           r.received_on===params.p_date&&r.method===params.p_method&&!detail.receipts.some(old=>old.id===r.id))||
         action==='reverse'&&!result.receipts.some(r=>r.id===params.p_receipt&&r.reversed)||
         action==='handoff'&&(result.handoff?.reference!==params.p_reference||
           result.handoff?.provider!==params.p_provider||result.handoff?.submitted_on!==params.p_date))
        throw Error('Modification non confirmée. Recharge la pièce pour vérifier son historique.');
      commands.current.delete(key);
      if(form)formSaved(form);
      setReceipt(null);
      if(action==='pay')setAmount('');
      setDetail(result);
      try{await reload();}catch{throw Error('Modification enregistrée. Recharge la liste pour retrouver le solde à jour.');}
    },action==='pay'?'Règlement enregistré.':action==='reverse'?'Écriture de règlement annulée.':'Référence du dépôt enregistrée.');
  }
  const back=<button type="button" disabled={op.busy} onClick={home}>Retour aux factures</button>;
  if(detail===false)return <article className="bill-card">
    <p role="alert">Pièce indisponible. Vérifie ton accès.</p>
    <div className="bill-tools">{back}<button type="button" disabled={op.busy} onClick={()=>op.run(async()=>{
      setDetail(await followup(entity,row,'detail',{},screen()));
    })}>Réessayer</button></div>
    {op.feedback}
  </article>;
  if(!detail)return <p role="status">Lecture de la pièce…</p>;
  const invoice=detail.kind==='invoice',collectible=invoice&&!detail.credited;
  const day={type:'date',required:true,min:detail.issued_on,max:today()};
  return <section aria-label="Suivi de la pièce">
    <div className="bill-tools">{back}</div>
    {!live&&<p className="bill-help">Lecture seule · L’émission est désactivée. Tu peux consulter l’historique et télécharger les originaux.</p>}
    <article className="bill-card">
      <h2>{invoice?'Facture':'Avoir'} {detail.number}</h2>
      <p>{detail.customer} · {displayDate(detail.issued_on)}</p>
      <div className="bill-grid">
        <strong>Total TTC · {money(detail.gross)}</strong>
        {collectible&&<><span>Encaissé · {money(detail.paid)}</span>
          <strong>Reste à encaisser · {money(detail.remaining)}</strong></>}
        {detail.credited&&<strong>Facture annulée par un avoir</strong>}
      </div>
      <div className="bill-tools">{['pdf','ubl'].map(format=><button type="button" key={format}
        disabled={op.busy} onClick={()=>op.run(()=>downloadArchive(entity,row,format,screen()))}>
        {format==='pdf'?'Télécharger le PDF':'Télécharger le XML'}
      </button>)}</div>
      <p className="bill-help">Le téléchargement ne transmet pas la pièce au client.</p>
    </article>
    {op.feedback}
    {invoice&&<section className="bill-card">
      <h3>Règlements</h3>
      {detail.receipts.map(r=><div key={r.id} className="bill-tools">
        <span>{displayDate(r.received_on)} · {methods[r.method]} · {money(r.amount)}</span>
        {r.reversed?<strong>Écriture annulée</strong>:live&&collectible&&(receipt===r.id?<>
          <span>Cette correction conserve l’historique. Elle ne rembourse pas le client.</span>
          <button type="button" disabled={op.busy} onClick={()=>setReceipt(null)}>Conserver</button>
          <button type="button" className="bill-danger" disabled={op.busy}
            onClick={()=>record('reverse',{p_receipt:r.id})}>Confirmer l’annulation</button></>:
          <button type="button" disabled={op.busy} onClick={()=>setReceipt(r.id)}>Annuler ce règlement</button>)}
      </div>)}
      {!live&&!detail.receipts.length&&<p>Aucun règlement enregistré.</p>}
      {live&&collectible&&detail.remaining>0&&<form onSubmit={event=>{
        event.preventDefault();
        if(!op.busy&&Number(amount)>0&&Number(amount)<=detail.remaining)
          record('pay',{p_method:method,p_amount:Number(amount),p_date:date},event.currentTarget);
      }}>
        <p>Enregistre uniquement une somme déjà reçue.</p>
        <fieldset className="bill-fields bill-grid" disabled={op.busy}>
          <Field label="Montant reçu (€)" type="number" step="0.01" min="0.01" max={detail.remaining} required
            value={amount} onChange={setAmount}/>
          <Field label="Date du règlement" {...day} value={date} onChange={setDate}/>
          <Field label="Mode de règlement" options={Object.entries(methods)} value={method} onChange={setMethod}/>
        </fieldset>
        <div className="bill-tools"><button className="bill-primary" disabled={op.busy}>Enregistrer le règlement</button></div>
      </form>}
    </section>}
    <section className="bill-card">
      <h3>Dépôt sur une plateforme</h3>
      {detail.handoff?<><strong>Dépôt déclaré · {detail.handoff.provider}</strong>
        <p>{detail.handoff.reference} · {displayDate(detail.handoff.submitted_on)}</p>
        <small>Vérifie la réception sur ta plateforme.</small></>:!live?<p>Aucun dépôt déclaré.</p>:
      <form onSubmit={event=>{
        event.preventDefault();
        if(!op.busy&&provider.trim()&&reference.trim())
          record('handoff',{p_provider:provider.trim(),p_reference:reference.trim(),p_date:submitted},event.currentTarget);
      }}>
        <p>Après le dépôt sur ta plateforme, reporte sa référence ici. Cette saisie ne déclenche aucun envoi et ne confirme pas la réception.</p>
        <fieldset className="bill-fields bill-grid" disabled={op.busy}>
          <Field label="Plateforme utilisée" value={provider} onChange={setProvider} required maxLength={120}/>
          <Field label="Référence du dépôt" value={reference} onChange={setReference} required maxLength={200}/>
          <Field label="Date du dépôt" {...day} value={submitted} onChange={setSubmitted}/>
        </fieldset>
        <div className="bill-tools"><button disabled={op.busy||!provider.trim()||!reference.trim()}>Enregistrer le dépôt</button></div>
      </form>}
    </section>
    {live&&collectible&&detail.paid===0&&detail.remaining>0&&
      <LiveReview entity={entity} original={detail} afterIssue={afterIssue} disabled={op.busy}/>}
  </section>;
}

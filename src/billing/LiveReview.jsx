import {useCallback,useId,useLayoutEffect,useRef,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {displayDate,money} from '../../services/billing/display.mjs';
import {formSaved} from './client';
import {reviewIssue,finalize} from './liveClient';
import {useBillingSignal} from './useBillingSignal';
import {useOperation} from './useOperation';
import {Field} from './forms';
import './issue-review.css';

function Confirmation({review,close,confirm,busy}){
  const modal=useRef(null),title=useId(),notice=useId();
  const {snapshot:s,expires_at}=review;
  const credit=s.kind==='credit';
  useLayoutEffect(()=>{
    const dialog=modal.current;
    dialog.showModal();
    const hide=()=>{if(document.visibilityState!=='visible')close();};
    const timer=setTimeout(close,Math.max(0,Date.parse(expires_at)-Date.now()));
    window.addEventListener('offline',close);
    window.addEventListener('pagehide',close);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener('offline',close);
      window.removeEventListener('pagehide',close);
      document.removeEventListener('visibilitychange',hide);
      dialog.close();
    };
  },[close,expires_at]);
  return <dialog ref={modal} className="bill-issue-dialog" aria-labelledby={title} aria-describedby={notice}
    onCancel={event=>{event.preventDefault();if(!busy)close();}}>
    <div className="bill-issue-body">
      <div className="bill-issue-heading"><h2 id={title}>{credit?'Confirmer l’avoir ?':'Confirmer l’émission ?'}</h2></div>
      <div className="bill-issue-summary">
        <div className="bill-issue-client">
          <span>Émetteur · {s.seller.name}</span>
          <strong>{s.buyer.name}</strong>
          <span>SIREN {s.buyer.siren}</span>
          <span>{s.buyer.address}</span>
          <span>Adresse de réception · {s.buyer.routing_address}</span>
        </div>
        <dl>
          <div><dt>Numéro prévu</dt><dd>{s.number}</dd></div>
          <div><dt>Émission</dt><dd>{displayDate(s.issued_on)}</dd></div>
          {credit?<div><dt>Facture à annuler</dt><dd>{s.original_number}</dd></div>:
            <div><dt>Échéance</dt><dd>{displayDate(s.due_date)}</dd></div>}
          {Number.isFinite(s.amounts.net)&&<div><dt>Total HT</dt><dd>{money(s.amounts.net)}</dd></div>}
          {Number.isFinite(s.amounts.tax)&&<div><dt>TVA</dt><dd>{money(s.amounts.tax)}</dd></div>}
          <div className="bill-issue-total"><dt>{credit?'Avoir TTC':'Total TTC'}</dt><dd>{money(s.amounts.gross)}</dd></div>
        </dl>
      </div>
      {credit&&<p>Motif · {s.credit_reason}</p>}
      {Array.isArray(s.amounts.lines)&&<details>
        <summary>Vérifier les prestations ({s.amounts.lines.length})</summary>
        <ol>{s.amounts.lines.map((line,i)=><li key={i}>{line.label} · {line.quantity} {line.unit}</li>)}</ol>
      </details>}
      <p>Cette confirmation est définitive. La pièce numérotée est conservée et ne pourra plus être modifiée.</p>
      <p id={notice}>Tu devras la transmettre séparément. Aucun envoi automatique au client ou à une plateforme.</p>
    </div>
    <div className="bill-issue-actions">
      <button type="button" disabled={busy} onClick={close}>Revenir sans émettre</button>
      <button type="button" className="bill-primary" disabled={busy} onClick={confirm}>{busy?'Émission en cours…':credit?'Confirmer l’avoir':'Confirmer l’émission'}</button>
    </div>
  </dialog>;
}

export default function LiveReview({entity,invoice,revision,original,beforeReview,afterIssue,disabled=false}){
  const screen=useBillingSignal(useLocation()),op=useOperation(),form=useRef(null);
  const [reason,setReason]=useState(''),[review,setReview]=useState(null),[locked,setLocked]=useState(false);
  const close=useCallback(()=>setReview(null),[]);
  const credit=!!original;
  function prepare(event){
    event.preventDefault();
    if(op.busy||locked||disabled||review)return;
    op.run(async()=>{
      if(beforeReview&&!beforeReview())return;
      const request=credit?{p_original:original.id,p_reason:reason.trim()}:{p_document:invoice,p_revision:revision};
      const result=await reviewIssue({p_entity:entity,...request},screen());
      if(credit&&result.snapshot.original_number!==original.number)throw Error('Vérifie la facture d’origine.');
      setReview(result);
    });
  }
  function confirm(){
    if(op.busy||locked||disabled||!review)return;
    op.run(async()=>{
      const signal=screen();
      if(!(Date.parse(review.expires_at)>Date.now())){close();throw Error('Vérification expirée. Relance le contrôle.');}
      // An interrupted response may follow a committed issue. Never retry
      // the write automatically or let the same screen issue it again.
      setLocked(true);
      let result;
      try{
        try{result=await finalize(review,signal);}
        catch{throw Error('Émission non confirmée. Vérifie la liste de tes factures avant toute nouvelle tentative.');}
        formSaved(form.current);
        try{await afterIssue(result);}
        catch{throw Error('Pièce '+result.number+' émise. Recharge la liste pour la retrouver.');}
      }finally{close();}
    });
  }
  return <form ref={form} onSubmit={prepare} className={credit?'bill-card':undefined} autoComplete="off">
    {credit&&<>
      <h3>Avoir intégral</h3>
      <p>L’avoir annulera la totalité de la facture {original.number}. Les deux pièces resteront dans ton historique.</p>
      <Field label="Motif de l’avoir" multiline required value={reason} maxLength={500}
        disabled={disabled||locked||op.busy} onChange={setReason}/>
    </>}
    <div className="bill-tools">
      <button className="bill-primary" disabled={disabled||locked||op.busy||!!review||(credit&&!reason.trim())}>
        {credit?'Vérifier l’avoir intégral':'Vérifier avant émission'}
      </button>
      {op.busy&&<span role="status">{locked?'Émission en cours…':'Vérification en cours…'}</span>}
    </div>
    {op.feedback}
    {review&&!disabled&&<Confirmation review={review} busy={locked} close={close} confirm={confirm}/>}
  </form>;
}

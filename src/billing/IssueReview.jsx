import {useId,useLayoutEffect,useRef} from 'react';
import {displayDate,kinds,money} from '../../services/billing/display.mjs';
import './issue-review.css';

function IssueConfirmation({client,printedName,endpoint,recipientLabel,series,kind,due,gross,busy,onConfirm,onClose}){
  const modal=useRef(null),submitted=useRef(false);
  const title=useId(),notice=useId();
  useLayoutEffect(()=>{
    const dialog=modal.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  useLayoutEffect(()=>{
    // Returning after a session or connectivity change requires a fresh review.
    const dismiss=()=>{if(!submitted.current)onClose();};
    const visibility=()=>{if(document.visibilityState!=='visible')dismiss();};
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',dismiss);
    window.addEventListener('pagehide',dismiss);
    return ()=>{
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',dismiss);
      window.removeEventListener('pagehide',dismiss);
    };
  },[onClose]);
  function confirm(){
    if(busy||submitted.current)return;
    submitted.current=true;
    // Keep the editor's feedback and retry path visible even if saving fails.
    onClose();
    onConfirm();
  }
  return <dialog className="bill-issue-dialog" ref={modal} aria-labelledby={title} aria-describedby={notice}
    onCancel={event=>{event.preventDefault();onClose();}}>
    <div className="bill-issue-body">
      <div className="bill-issue-heading">
        <div>
          <span className="bill-issue-step">Simulation · 2 sur 2</span>
          <h2 id={title}>Confirmer l’émission ?</h2>
        </div>
        <button type="button" className="bill-issue-close" aria-label="Fermer et revenir à l’édition" onClick={onClose}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <div className="bill-issue-summary">
        <div className="bill-issue-client">
          <span>Client facturé</span>
          <strong>{client.legal_name}</strong>
          {client.siren&&<span>SIREN {client.siren}</span>}
          {printedName&&printedName!==client.legal_name&&<span>Nom sur la facture · {printedName}</span>}
          {endpoint&&<span>Adresse de réception · <b>{recipientLabel||endpoint}</b></span>}
        </div>
        <dl>
          <div><dt>{kinds[kind]||'Facture'} · numéro prévu</dt><dd>{series.next}</dd></div>
          {due&&kind!=='credit'&&<div><dt>Échéance</dt><dd>{displayDate(due)}</dd></div>}
          {gross!=null&&<div className="bill-issue-total"><dt>Total TTC</dt><dd>{money(gross)}</dd></div>}
        </dl>
      </div>
      <p>En confirmant, tu attribues un numéro définitif à cette pièce et tu ne peux plus la modifier. Le numéro prévu peut changer si une autre pièce est émise entre-temps.</p>
      <p id={notice}>Aucun envoi au client pendant cette simulation.</p>
    </div>
    <div className="bill-issue-actions">
      <button type="button" onClick={onClose}>Continuer l’édition</button>
      <button type="button" className="bill-primary" disabled={busy} onClick={confirm}>Confirmer l’émission fictive</button>
    </div>
  </dialog>;
}

export default function IssueReview({panel,issues,stale,owner,busy,onFix,onCheck,onClose,...confirmation}) {
  const {series,client}=confirmation;
  if(!stale&&!issues.length&&series?.next&&!series.problem&&client){
    return <IssueConfirmation {...confirmation} busy={busy} onClose={onClose}/>;
  }
  const problem=series?.problem||'La facture n’a pas pu être vérifiée. Relance le contrôle avant de confirmer.';
  return <section className="bill-review" aria-label="Vérification avant émission" ref={panel} tabIndex={-1}>
    <h3>{stale?'La facture a été modifiée':issues.length?'À compléter avant l’émission':
      series?.problem?'Numérotation à vérifier':'Vérification à reprendre'}</h3>
    {stale?<button type="button" disabled={busy} onClick={onCheck}>Vérifier à nouveau</button>:issues.length?
      <><p>Tu peux enregistrer ce brouillon et le reprendre plus tard.</p><ul>{issues.map((item,i)=><li key={i}>
        <div><small>{item.where}</small><strong>{item.title}</strong></div>
        {item.party==='issuer'&&!owner?<span>À compléter par le propriétaire de l’entreprise</span>:
          <button type="button" disabled={busy} aria-label={'Corriger · '+item.where+' · '+item.title} onClick={()=>onFix(item)}>Corriger</button>}
      </li>)}</ul></>:
      <><p role="alert">{problem}</p><p>Tu peux enregistrer ton brouillon et le reprendre plus tard.</p>
        <div className="bill-tools"><button type="button" onClick={onClose}>Continuer l’édition</button>
          <button type="button" disabled={busy} onClick={onCheck}>Vérifier à nouveau</button></div></>}
  </section>;
}

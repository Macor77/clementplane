import {useEffect,useState} from 'react';
import {eligibleRecipient,fixtureChoices} from '../../services/billing/recipient-directory.mjs';
import {rpc} from './client';

// A lookup is bound to the current issuer, buyer and SIREN. Never expose a
// previous result while a different recipient is loading.
export default function RecipientDirectory({entity,customer,choice,onChoose,onSingle,busy}){
  const invoice=!!onChoose;
  if(!eligibleRecipient(customer)){
    if(!invoice||!choice)return null;
    return <div className="bill-directory"><p>Le client a changé. Vérifie le destinataire de cette facture.</p>
      <button type="button" data-field="recipient_route" onClick={()=>onChoose(undefined)}>Retirer l’ancienne adresse</button></div>;
  }
  return <Lookup key={[entity,customer.id,customer.siren].join('/')} {...{entity,customer,choice,onChoose,onSingle,busy}}/>;
}

function Lookup({entity,customer,choice,onChoose,onSingle,busy}){
  const [result,setResult]=useState(null),[attempt,retry]=useState(0);
  const {siren,id}=customer;
  const invoice=!!onChoose;
  useEffect(()=>{
    const controller=new AbortController();
    let expiry;
    const timer=setTimeout(async()=>{
      expiry=setTimeout(()=>{controller.abort();setResult({failed:true});},8000);
      try{
        const reply=await rpc('fixture_recipient_directory',{p_entity:entity,p_siren:siren},controller.signal);
        if(controller.signal.aborted)return;
        const next=fixtureChoices(entity,siren,reply);
        if(onSingle&&next.addresses.length===1)onSingle(siren,next.addresses[0]);
        setResult(next);
      }catch{
        if(!controller.signal.aborted)setResult({failed:true});
      }finally{clearTimeout(expiry);}
    },invoice?0:300);
    return ()=>{clearTimeout(timer);clearTimeout(expiry);controller.abort();};
  },[entity,siren,invoice,attempt,onSingle]);
  if(!result)return <small className="bill-help" role="status">Recherche dans l’annuaire fictif…</small>;
  if(!result.failed&&!result.known&&!choice)return null;
  const addresses=result.addresses||[];
  const valid=choice?.siren===siren&&choice.customer_id===id&&addresses.includes(choice.address);
  const single=addresses.length===1;
  const matches=single&&customer.routing_address===addresses[0];
  const retryButton=<button type="button" disabled={busy} data-field="recipient_route" onClick={()=>{
    setResult(null);retry(n=>n+1);
  }}>Relire l’annuaire fictif</button>;
  return <section className="bill-directory" aria-label="Adresse de réception du client">
    <strong>{invoice?'Service destinataire de cette facture':'Adresse de réception du client'}</strong>
    <small>Annuaire fictif · SIREN {siren}</small>
    {result.failed?<p role="alert">Recherche interrompue. Vérifie l’adresse avant l’émission. {invoice?'Tu peux conserver le brouillon.':'Tu peux compléter la fiche plus tard.'}</p>:
      !addresses.length?<p role="status">Aucune adresse active trouvée. Vérifie le SIREN et demande l’adresse au client.</p>:
      !invoice?<><p role="status">{single?
        (matches?'Adresse trouvée · '+addresses[0]:'Une adresse est proposée · '+addresses[0]+'. Vérifie la saisie dans la rubrique Transmission des factures.'):
        'Plusieurs services sont disponibles. Choisis le bon destinataire sur chaque facture.'}</p>
        {!single&&<small>La fiche du client peut rester sans adresse de facturation électronique.</small>}</>:
      single&&matches&&!choice?<p role="status">Adresse de la fiche retrouvée · {addresses[0]}</p>:
      <><label className="bill-field"><span>{single?'Vérifie l’adresse proposée':'Choisis le service indiqué par le client'}</span>
        <select aria-label="Service destinataire" data-field="recipient_route" value={valid?choice.address:''}
          onChange={e=>onChoose(e.target.value?{customer_id:id,siren,address:e.target.value}:undefined)}>
          <option value="">Choisir une adresse</option>
          {addresses.map(address=><option key={address} value={address}>{address}</option>)}
        </select></label>
        <small>Le choix reste propre à cette facture. La fiche du client reste inchangée.</small></>}
    {choice&&!valid&&!result.failed&&<><p role="alert">L’ancienne adresse doit être vérifiée.</p>
      <button type="button" data-field="recipient_route" onClick={()=>onChoose(undefined)}>Retirer l’ancienne adresse</button></>}
    {(result.failed||!addresses.length||invoice)&&retryButton}
  </section>;
}

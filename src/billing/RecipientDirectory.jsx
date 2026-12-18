import ExampleDirectory from './ExampleDirectory';
import {useRecipientLookup} from './useRecipientLookup';

function CustomerLookup(props){
  const lookup=useRecipientLookup(props.entity,props.customer,props.onSingle);
  if(lookup.example)return <ExampleDirectory {...props} lookup={lookup}/>;
  return lookup.eligible?<Lookup {...props} lookup={lookup}/>:null;
}

export default function RecipientDirectory(props){
  const {lookup,choice,onChoose}=props;
  if(!onChoose)return <CustomerLookup {...props}/>;
  if(lookup.example)return <ExampleDirectory {...props}/>;
  if(!lookup.eligible){
    if(!choice)return null;
    return <div className="bill-directory"><p>Le client a changé. Vérifie le destinataire de cette facture.</p>
      <button type="button" data-field="recipient_route" onClick={()=>onChoose(undefined)}>Retirer l’ancienne adresse</button></div>;
  }
  return <Lookup {...props}/>;
}

function Lookup({customer,choice,onChoose,busy,lookup,onRetry}){
  const {siren,id}=customer;
  const {result,retry}=lookup;
  const invoice=!!onChoose;
  if(!result)return <small className="bill-help" role="status">Recherche dans l’annuaire fictif…</small>;
  if(!result.failed&&!result.known&&!choice)return null;
  const addresses=result.addresses||[];
  const valid=choice?.siren===siren&&choice.customer_id===id&&addresses.includes(choice.address);
  const single=addresses.length===1;
  const matches=single&&customer.routing_address===addresses[0];
  const retryButton=<button type="button" disabled={busy} data-field="recipient_route" onClick={()=>{
    onRetry?.();retry();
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

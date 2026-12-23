import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {rpc,today} from './client';
import {useOperation} from './useOperation';

async function read(entity,documentId,action='status',day=null,reference=null){
  const item=await rpc('fixture_handoff',{p_entity:entity,p_document:documentId,p_action:action,p_day:day,p_reference:reference});
  if(item?.simulation!==true||!['available','automatic','reserved','declared'].includes(item.phase)||
    (item.phase==='reserved'&&!item.xml)||(item.phase==='declared'&&(!item.reference||!item.day))){
    throw Error('Recharge la pièce pour vérifier son mode de transmission.');
  }
  return item;
}

export default function ManualHandoff({entity,documentId,write,busy,children}){
  const [info,setInfo]=useState(null),[error,setError]=useState(''),[choice,setChoice]=useState(false);
  const [day,setDay]=useState(today()),[reference,setReference]=useState('');
  const op=useOperation();
  useEffect(()=>{
    let active=true;
    read(entity,documentId).then(item=>{if(active)setInfo(item);}).catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[entity,documentId]);
  const blocked=busy||op.busy;
  // A lost response can follow a committed write. Offer only a status read
  // until we know which route won, even if the request looked unsuccessful.
  function submit(action){
    if(blocked||error||!write)return;
    const confirming=action==='confirm';
    op.run(async()=>{
      try{
        const result=await read(entity,documentId,action,confirming?day:null,confirming?reference.trim():null);
        if(confirming?(result.phase!=='declared'||result.reference!==reference.trim()||result.day!==day):
            !['reserved','declared'].includes(result.phase)){
          throw Error('État inattendu');
        }
        setInfo(result);setChoice(false);
      }catch(error){
        setInfo(null);setChoice(false);
        if(error.billingCode==='BILLING_RECIPIENT_INACTIVE'){
          setError(error.message);
          return;
        }
        setError('Réponse non confirmée. Relis le dépôt avant de poursuivre. Ne redépose pas la facture.');
      }
    });
  }
  const refresh=<button type="button" disabled={blocked} onClick={()=>op.run(async()=>{
    setInfo(await read(entity,documentId));setError('');setChoice(false);
  })}>Relire le dépôt</button>;
  if(error)return <><p role="alert">{error}</p>{refresh}{op.feedback}</>;
  if(!info)return <p role="status">Vérification du dépôt…</p>;
  if(info.phase==='automatic')return <p role="status">Transmission déjà préparée. Recharge la facture pour consulter le suivi.</p>;
  if(info.phase==='declared')return <div className="bill-receipt" role="status">
    <strong>Dépôt manuel déclaré</strong>
    <p>Le {info.day.split('-').reverse().join('/')} · Référence {info.reference}</p>
    <p>Déclaration fictive du formateur. Vérifie le statut auprès de ta plateforme. La réception et le paiement restent à confirmer.</p>
  </div>;
  function download(){
    const a=document.createElement('a');
    const url=URL.createObjectURL(new Blob([info.xml],{type:'application/xml'}));
    a.href=url;a.download='Simulation-manuelle-'+documentId+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="bill-manual" aria-label="Choix de transmission">
    <strong>À transmettre</strong>
    {info.phase==='reserved'?<>
      <p>Cette pièce est réservée au dépôt manuel. Télécharge le fichier de test, sans le déposer sur une plateforme réelle. Le téléchargement ne confirme aucun envoi.</p>
      <button type="button" onClick={download}>Télécharger le XML UBL de test</button>
      {write&&<details><summary>Marquer comme transmise sur une autre plateforme</summary>
        <p>Pour cet essai, utilise une date et une référence fictives. Vérifie-les avant de confirmer. Une fois enregistré, le dépôt ne peut plus être modifié ici.</p>
        <label className="bill-field">Date du dépôt<input type="date" min={info.issued} max={today()} disabled={blocked} value={day} onChange={e=>setDay(e.target.value)}/></label>
        <label className="bill-field">Référence du dépôt<input maxLength={80} disabled={blocked} value={reference} placeholder="Ex. TEST-123" onChange={e=>setReference(e.target.value)}/></label>
        <button type="button" className="bill-primary" disabled={blocked||!reference.trim()||!day||day<info.issued||day>today()}
          onClick={()=>submit('confirm')}>Confirmer le dépôt fictif</button>
      </details>}
    </>:write&&<>
      {choice?<div>
        <p>Vérifie que ta plateforme accepte les factures de vente en XML UBL. Préparer ce fichier réserve cette pièce au dépôt manuel et bloque l’envoi via SUPER PDP pour éviter un doublon.</p>
        <div className="bill-tools">
          <button type="button" disabled={blocked} onClick={()=>submit('reserve')}>Préparer le XML pour ma plateforme</button>
          <button type="button" disabled={blocked} onClick={()=>setChoice(false)}>Annuler</button>
        </div>
      </div>:<div className="bill-tools">
        {info.linked?children:<Link to={'/formateur/facturation/parametres?emetteur='+entity+'#transmission'}>Voir le rattachement facultatif</Link>}
        <button type="button" disabled={blocked} onClick={()=>setChoice(true)}>Gérer ce dépôt moi-même</button>
      </div>}
    </>}
    {refresh}{op.feedback}
  </section>;
}

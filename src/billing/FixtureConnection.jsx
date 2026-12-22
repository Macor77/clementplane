import {useEffect,useRef,useState} from 'react';
import {rpc} from './client';
import {Link,useLocation} from 'react-router-dom';
import BillingHelp from './BillingHelp';
import OwnerVerification from './OwnerVerification';
import {superPdpHelp,superPdpSubtitle,newCustomerHelp} from './superPdpHelp';

const states = {
  unlinked:['Non reliée','Vérifie ton entreprise avant de lancer la simulation.'],
  cancelled:['Annulée','Tu as annulé la demande. Tu peux reprendre quand tu veux.'],
  pending:['À confirmer','Dans le parcours prévu, tu choisiras ton entreprise et donneras ton accord chez SUPER PDP. Ici, tu peux simuler ta réponse.'],
  mismatch:['Entreprise différente','Le SIREN choisi ne correspond pas à cette entreprise. Aucun rattachement effectué.'],
  expired:['Demande expirée','La demande a dépassé cinq minutes ou a été ouverte dans une autre session. Recommence depuis cette page.'],
  linked:['Reliée en simulation','L’entreprise choisie correspond au SIREN affiché. Les envois restent désactivés.'],
  revoked:['Déconnectée','Le lien fictif a été retiré. Tes factures et ton historique restent disponibles.'],
};

async function read(entity,siren,action,version){
  const result=await rpc('fixture_connection',{p_entity:entity,p_action:action,p_version:version});
  if(result?.entity!==entity||result.siren!==siren||result.simulation!==true||
     result.transmission!==false||!Object.hasOwn(states,result.phase)||
     (result.phase==='unlinked'?result.version!==null:!result.version)){
    throw Error('Rattachement non vérifié. Actualise le statut avant de poursuivre.');
  }
  return result;
}

// This UI cannot send an OAuth code, obtain tokens or grant transmission.
export default function FixtureConnection({entity,company}){
  const [verify,setVerify]=useState(false);
  const [record,setRecord]=useState(null), [error,setError]=useState('');
  const [busy,setBusy]=useState(false),[removing,setRemoving]=useState(false);
  const pending=useRef(false);
  const siren=company.siren;
  const {hash}=useLocation();
  const choice=useRef(null);
  useEffect(()=>{
    if(hash==='#transmission'){
      choice.current?.focus({preventScroll:true});
      choice.current?.scrollIntoView({block:'start'});
    }
  },[hash]);
  useEffect(()=>{
    let active=true;
    read(entity,siren,'status',null).then(data=>{if(active)setRecord(data);})
      .catch(e=>{if(active){setVerify(e.billingCode==='BILLING_OWNER_MFA_REQUIRED');setError(e.message);}});
    return ()=>{active=false;};
  },[entity,siren]);
  async function run(action){
    if(pending.current)return;
    pending.current=true;
    setBusy(true);setError('');setVerify(false);setRemoving(false);
    try{setRecord(await read(entity,siren,action,record?.version??null));}
    catch(e){setRecord(null);setVerify(e.billingCode==='BILLING_OWNER_MFA_REQUIRED');setError(e.message);}
    finally{pending.current=false;setBusy(false);}
  }
  const phase=record?.phase;
  function button(action,label,primary=false){
    return <button type="button" className={primary?'bill-primary':''} disabled={busy}
      onClick={()=>run(action)}>{label}</button>;
  }
  return <>
    <section className="bill-card bill-choice" id="transmission" ref={choice} tabIndex={-1} aria-labelledby="bill-choice-title">
      <h3 id="bill-choice-title">Comment transmettre mes factures ?</h3>
      <p>Tu peux facturer avec Clementplane sans relier SUPER PDP. Tu gardes ta plateforme de réception.</p>
      <Link to="/formateur/decouvrir#facturation-electronique" state={{billingCompany:entity}} className="bill-faq-link">
        En savoir plus sur la facturation électronique
      </Link>
      <div className="bill-grid">
        <div><strong>Avec SUPER PDP</strong><p>Simule le rattachement pour essayer la transmission depuis Clementplane.</p>
          <button type="button" onClick={()=>document.getElementById('bill-link-panel')?.focus()}>Voir le rattachement</button></div>
        <div><strong>Avec ma plateforme</strong><p>Vérifie qu’elle accepte tes factures de vente en XML UBL. Ouvre la facture puis choisis « Gérer ce dépôt moi-même ».</p>
          <Link to={'/formateur/facturation?emetteur='+entity}>Gérer moi-même mes transmissions</Link></div>
      </div>
    </section>
    <section className="bill-card bill-connection" id="bill-link-panel" tabIndex={-1} aria-label="Rattachement à SUPER PDP" aria-busy={busy}>
    <div className="bill-block-title">
      <div className="bill-link-title">
        <h3>Relier mon entreprise à SUPER PDP</h3>
        <small>{superPdpSubtitle}</small>
      </div>
      <BillingHelp label="Relier mon entreprise à SUPER PDP">
        {superPdpHelp.map(([title,detail])=><span className="bill-link-step" key={title}>
          <strong>{title}</strong> {detail}
        </span>)}
      </BillingHelp>
      <span className="bill-simulation">Simulation locale</span>
    </div>
    <p><strong>{company.legal_name}</strong> · SIREN {siren}</p>
    <p>Émission uniquement. Ton service de réception reste inchangé. Aucun accès à un compte réel et aucune clé à saisir.</p>
    {verify?<OwnerVerification onVerified={()=>run('status')}/>:error?<p role="alert" className="bill-error">{error}</p>:
      <div role="status">{phase?<p><strong>{states[phase][0]}</strong><br/>{states[phase][1]}</p>:
        <p>Vérification en cours…</p>}</div>}
    {phase==='linked'&&<p className="bill-help">{newCustomerHelp}</p>}
    {removing&&<p>Retirer le rattachement fictif de cette entreprise ? Tes pièces seront conservées.</p>}
    <div className="bill-tools">
      {verify?null:error?button('status','Relire le statut'):
        phase==='pending'?<>
          {button('accept','Simuler mon accord',true)}
          {button('cancel','Annuler la demande')}
          {button('other_company','Tester un autre SIREN')}
        </>:phase==='linked'?removing?<>
          {button('disconnect','Confirmer le retrait',true)}
          <button type="button" disabled={busy} onClick={()=>setRemoving(false)}>Garder le lien</button>
        </>:<button type="button" disabled={busy} onClick={()=>setRemoving(true)}>Retirer le lien fictif</button>:
        phase&&button('start','Simuler le rattachement',true)}
    </div>
  </section></>;
}

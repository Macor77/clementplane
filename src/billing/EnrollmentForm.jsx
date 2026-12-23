import {useId,useLayoutEffect,useRef,useState} from 'react';
import {Navigate,useLocation,useNavigate} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {Field} from './forms';
import {formSaved} from './client';
import {readEnrollment} from './usePilotAccess';
import {checkBillingAction,useBillingSignal} from './useBillingSignal';
import {useOperation} from './useOperation';
import './enrollment.css';

const reasons={
  address:'Vérifie l’adresse de ton entreprise, notamment le nom de la rue, le code postal et la ville.',
  siren:'Corrige les 9 chiffres du SIREN en te référant au justificatif d’immatriculation de ton entreprise.',
  legal_name:'Corrige la dénomination pour qu’elle corresponde au nom officiel de ton entreprise.',
  authority:'Nous n’avons pas pu vérifier que tu peux facturer au nom de cette entreprise.',
  duplicate:'Le rattachement demandé nécessite une vérification complémentaire avec notre équipe.',
  ineligible:'Ta demande ne remplit pas les conditions d’accès au pilote de facturation.',
};

function ReviewTime(){
  return <>L’équipe Clementplane vérifie ta demande. Le délai indicatif est de <strong>1 à 2 jours ouvrés</strong> après chaque envoi.</>;
}

function Receipt({email,onDismiss}){
  const modal=useRef(null),title=useId(),description=useId();
  const navigate=useNavigate();
  useLayoutEffect(()=>{
    const dialog=modal.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  function review(){
    modal.current.close();
    onDismiss();
  }
  return <dialog className="bill-setup-modal" ref={modal} aria-labelledby={title} aria-describedby={description}
    onCancel={event=>{event.preventDefault();review();}}>
    <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48">
      <circle cx="24" cy="24" r="24" fill="#dcf5ec"/>
      <path d="M13 24l7 7 15-15" stroke="#14644c" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
    <h2 id={title}>Demande enregistrée</h2>
    <div id={description}>
      <p><ReviewTime/></p>
      <p>Tu peux fermer cette page. Retrouve la réponse dans <strong>Factures</strong>.
        {email&&' Nous te préviendrons aussi par e-mail.'}</p>
    </div>
    <button type="button" className="bill-primary" onClick={()=>navigate('/formateur/planning')}>Retour à mon agenda</button>
    <button type="button" onClick={review}>Revoir ma demande</button>
  </dialog>;
}

function validSiren(value){
  if(!/^\d{9}$/.test(value)||value==='000000000')return false;
  const sum=[...value].reduce((total,digit,index)=>{
    const n=Number(digit)*(index%2?2:1);
    return total+(n>9?n-9:n);
  },0);
  return sum%10===0;
}

export default function EnrollmentForm({enrollment,onSubmitted}){
  const location=useLocation(),notice=useRef(null);
  const [receipt,setReceipt]=useState(null);
  const {state,revision,reason_code,review_note,notifications_enabled}=enrollment;
  const home='/formateur/facturation';
  if(location.pathname!==home||location.search||location.hash)return <Navigate replace to={home}/>;
  function saved(value){
    onSubmitted(value);
    setReceipt({revision:value.revision});
  }
  function dismiss(){
    setReceipt(null);
    notice.current?.focus();
    notice.current?.scrollIntoView({block:'start'});
  }
  return <section className="billing" style={{maxWidth:620}}>
    <header>
      <h1>Identifier mon entreprise</h1>
      {state==='invited'&&<p>Indique l’entreprise qui émettra tes factures. Nous vérifierons que tu peux facturer en son nom avant d’ouvrir ton accès.</p>}
    </header>
    {state==='pending'&&<div className="bill-setup-note" ref={notice} tabIndex={-1} role="status">
      <strong>En attente de validation</strong>
      <p><ReviewTime/></p>
      <p>Ta demande est enregistrée. Tu peux encore la corriger. Aucune facture ne peut être émise pour le moment.</p>
    </div>}
    {state==='correction'&&<div role="alert" className="bill-setup-note bill-setup-fix">
      <strong>Correction demandée</strong>
      <div id="setup-reason">
        <p>{reasons[reason_code]}</p>
        {review_note&&<p className="bill-setup-message">{review_note}</p>}
      </div>
      <p>Modifie le champ indiqué puis renvoie ta demande pour une nouvelle vérification.</p>
    </div>}
    {state==='refused'?<div role="alert" className="bill-setup-note bill-setup-refused">
      <strong>Accès refusé</strong>
      <p>{reasons[reason_code]}</p>
      <p>Pour demander un réexamen, écris à <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>.</p>
    </div>:
      <Declaration key={[state,revision,reason_code].join('/')} enrollment={enrollment} onSaved={saved}/>}
    {state==='pending'&&receipt&&receipt.revision===revision&&
      <Receipt email={notifications_enabled} onDismiss={dismiss}/>}
  </section>;
}

// Keep edits through periodic access checks, but reset them on a new decision or revision.
function Declaration({enrollment,onSaved}){
  const location=useLocation(),screenSignal=useBillingSignal(location);
  const [draft,setDraft]=useState(null);
  const op=useOperation();
  const {state,reason_code,revision}=enrollment;
  const correction=state==='correction';
  const values=draft??enrollment;
  const change=key=>value=>setDraft({...values,[key]:value});
  const normalized={
    siren:(values.siren??'').replace(/\s/g,''),
    legal_name:values.legal_name?.trim(),address:values.address?.trim(),
  };
  const changed=key=>normalized[key]!==enrollment[key];
  const canSend=state==='invited'||(correction?changed(reason_code):Object.keys(normalized).some(changed));
  const feedback=(key,help)=>correction&&key===reason_code?
    {'aria-invalid':!changed(key),'aria-describedby':['setup-reason',help].filter(Boolean).join(' ')}:
    {'aria-describedby':help};

  function submit(event){
    event.preventDefault();
    if(!canSend)return;
    const form=event.currentTarget;
    op.run(async()=>{
      const {account_id,trainer_id}=enrollment;
      const {siren,legal_name,address}=normalized;
      if(!validSiren(siren))throw Error('Vérifie les 9 chiffres du SIREN de ton entreprise.');
      if(!legal_name||!address)throw Error('Indique le nom officiel et l’adresse complète de ton entreprise.');
      const signal=screenSignal();
      const controller=new AbortController();
      const stop=()=>controller.abort();
      const timeout=setTimeout(stop,12000);
      signal.addEventListener('abort',stop,{once:true});
      let saved;
      try{
        const response=await supabase.rpc('trainer_billing_enrollment',{
          p_action:'submit',p_args:{account_id,trainer_id,...normalized,...(revision?{revision}:{})},
        }).abortSignal(controller.signal);
        saved=readEnrollment(response,account_id,trainer_id);
      }catch{ /* Do not show raw server details or infer whether a SIREN exists. */ }
      finally{
        clearTimeout(timeout);
        signal.removeEventListener('abort',stop);
      }
      checkBillingAction(signal);
      if(saved?.state!=='pending'||saved.siren!==siren||saved.legal_name!==legal_name||saved.address!==address)
        throw Error('Enregistrement non confirmé. Rouvre Factures et vérifie ta demande avant de réessayer.');
      onSaved(saved);
      setDraft(null);
      formSaved(form);
    });
  }

  return <form className="bill-card bill-setup-form" autoComplete="off" onSubmit={submit}>
      <fieldset className="bill-fields" disabled={op.busy}>
        <Field label="SIREN" value={values.siren} onChange={change('siren')} required
          inputMode="numeric" maxLength={18} {...feedback('siren','siren-help')}/>
        <small id="siren-help">Les 9 premiers chiffres de ton SIRET.</small>
        <Field label="Dénomination" value={values.legal_name} onChange={change('legal_name')} required
          maxLength={250} {...feedback('legal_name','name-help')}/>
        <small id="name-help">Indique le nom officiel de ton entreprise. En entreprise individuelle, renseigne ton prénom et ton nom.</small>
        <Field label="Adresse" value={values.address} onChange={change('address')} multiline required
          maxLength={500} placeholder="Rue, code postal, ville et pays" {...feedback('address')}/>
      </fieldset>
      {op.feedback}
      <div className="bill-tools">
        <button type="submit" className="bill-primary" disabled={op.busy||!canSend}>
          {op.busy?'Enregistrement…':correction?'Renvoyer ma demande':state==='pending'?'Mettre à jour ma demande':'Enregistrer ma demande'}
        </button>
      </div>
      <small>Utilise uniquement tes coordonnées professionnelles. Pour toute question, contacte <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>.</small>
    </form>;
}

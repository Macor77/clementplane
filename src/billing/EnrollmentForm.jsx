import {useId,useLayoutEffect,useRef,useState} from 'react';
import {Navigate,useLocation,useNavigate} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {Field} from './forms';
import {formSaved} from './client';
import {readActivation,readEnrollment} from './usePilotAccess';
import {useCompanyLookup,validSiren} from './useCompanyLookup';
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

function ReviewMessage({email}){
  return <>
    <p>L’équipe Clementplane vérifie les informations de ton entreprise. Tu n’as rien à faire pour le moment.</p>
    <p>{email?'Tu recevras la réponse par e-mail. Tu pourras aussi la consulter dans ':'Tu pourras consulter la réponse dans '}<strong>Factures</strong>.</p>
  </>;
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
      <ReviewMessage email={email}/>
    </div>
    <button type="button" className="bill-primary" onClick={()=>navigate('/formateur/planning')}>Retour à mon agenda</button>
    <button type="button" onClick={review}>Revoir ma demande</button>
  </dialog>;
}

// INSEE, catégories juridiques de niveau III. Do not infer the number of
// shareholders from the current SAS or SARL codes.
const categories={
  '1000':'Entrepreneur individuel',
  '5202':'Société en nom collectif (SNC)',
  '5499':'Société à responsabilité limitée (SARL)',
  '5599':'SA à conseil d’administration',
  '5710':'Société par actions simplifiée (SAS)',
  '9220':'Association déclarée',
};
function legalForm(code){
  if(!code)return 'Non renseignée';
  if(!/^\d{4}$/.test(code))return code;
  return categories[code]??'Code INSEE '+code;
}

function LookupResult({result,edited}){
  if(!result)return null;
  switch(result.status){
    case 'scheduled':return null;
    case 'searching':return <p role="status">Recherche en cours…</p>;
    case 'invalid':return <p role="alert" className="bill-error">Vérifie les 9 chiffres du SIREN de ton entreprise.</p>;
    case 'closed':return <div role="alert" className="bill-setup-note bill-setup-refused">
      <strong>Entreprise cessée</strong>
      <p>Cette entreprise a cessé son activité. Vérifie le SIREN ou contacte-nous si ces informations sont inexactes.</p>
    </div>;
    case 'changed':return <p role="alert" className="bill-error">Cette recherche a expiré ou ta demande a changé. Relance la recherche avant de confirmer.</p>;
    case 'manual':return <p role="status">Le registre ne fournit pas toutes les informations nécessaires. Indique tes coordonnées pour que notre équipe les vérifie.</p>;
    case 'unavailable':return <p role="status">Le registre est indisponible. Réessaie ou complète les champs pour demander une vérification par notre équipe.</p>;
    case 'active':return <div className="bill-setup-match" role="status">
      <strong>Entreprise en activité</strong>
      <dl>
        <dt>SIRET du siège</dt><dd>{result.siret}</dd>
        <dt>Code APE</dt><dd>{result.ape||'Non renseigné'}</dd>
        <dt>Forme juridique</dt><dd>{legalForm(result.legal_category)}</dd>
      </dl>
      {edited?<p>L’équipe devra vérifier les coordonnées que tu as modifiées.</p>:
        <p>Vérifie les coordonnées ci-dessous avant de confirmer ton entreprise.</p>}
    </div>;
    default:return null;
  }
}

export default function EnrollmentForm({enrollment,onSubmitted}){
  const location=useLocation(),notice=useRef(null);
  const [receipt,setReceipt]=useState(null);
  const {state,revision,reason_code,review_note,notifications_enabled}=enrollment;
  const home='/formateur/facturation';
  if(location.pathname!==home||location.search||location.hash)return <Navigate replace to={home}/>;
  function saved(value){
    onSubmitted(value);
    if(value.state==='pending')setReceipt({revision:value.revision});
  }
  function dismiss(){
    setReceipt(null);
    notice.current?.focus();
    notice.current?.scrollIntoView({block:'start'});
  }
  return <section className="billing" style={{maxWidth:620}}>
    <header>
      <h1>Identifier mon entreprise</h1>
      {state==='invited'&&<p>{enrollment.lookup_enabled?
        'Saisis ton SIREN. Si ton habilitation est vérifiée et que les données concordent, tu peux préparer tes brouillons dès la confirmation.':
        'Indique l’entreprise qui émettra tes factures. Nous vérifierons que tu peux facturer en son nom avant d’ouvrir ton accès.'}</p>}
    </header>
    {state==='pending'&&<div className="bill-setup-note" ref={notice} tabIndex={-1} role="status">
      <strong>Demande en cours de vérification</strong>
      <ReviewMessage email={notifications_enabled}/>
      <p>Tu as repéré une erreur ? Tu peux la corriger ci-dessous.</p>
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
      <Declaration key={[enrollment.account_id,enrollment.trainer_id,state,revision,reason_code,enrollment.lookup_enabled].join('/')} enrollment={enrollment} onSaved={saved}/>}
    {state==='pending'&&receipt&&receipt.revision===revision&&
      <Receipt email={notifications_enabled} onDismiss={dismiss}/>}
  </section>;
}

// Keep edits through periodic access checks, but reset them on a new decision or revision.
function Declaration({enrollment,onSaved}){
  const location=useLocation(),screenSignal=useBillingSignal(location);
  const [draft,setDraft]=useState(null);
  const op=useOperation();
  const [submitted,setSubmitted]=useState(false);
  const {state,reason_code,revision,lookup_enabled}=enrollment;
  const {result,reset,search}=useCompanyLookup(enrollment,screenSignal,setDraft);
  const correction=state==='correction';
  const values=draft??enrollment;
  const normalized={
    siren:(values.siren??'').replace(/\s/g,''),
    legal_name:values.legal_name?.trim(),address:values.address?.trim(),
  };
  const changed=key=>normalized[key]!==enrollment[key];
  const fresh=state==='invited'||changed('siren');
  const active=result?.status==='active';
  const looking=result?.status==='searching';
  const blocked=['closed','changed','invalid'].includes(result?.status);
  const details=!lookup_enabled||(!blocked&&(!fresh||active||['unavailable','manual'].includes(result?.status)));
  const edited=active&&(normalized.legal_name!==result.legal_name||normalized.address!==result.address);
  const canSend=details&&!looking&&(state==='invited'||(correction?changed(reason_code):
    active||Object.keys(normalized).some(changed)));
  const retriable=['changed','unavailable','manual'].includes(result?.status);
  const lookupLabel=retriable?'Relancer la recherche':state==='invited'?'Rechercher mon entreprise':'Retrouver les données du registre';
  const submitLabel=correction?'Renvoyer ma demande':active&&!edited?'Confirmer mon entreprise':
    state==='pending'?'Mettre à jour ma demande':'Enregistrer ma demande';
  function find(){
    setSubmitted(false);
    search(normalized.siren);
  }
  function changeSiren(value){
    setSubmitted(false);
    const siren=value.replace(/\s/g,'');
    if(!lookup_enabled||siren===normalized.siren){
      setDraft({...values,siren:value});
      return;
    }
    // Never carry one company's details, lookup reference or response into another.
    setDraft(siren===enrollment.siren?{...enrollment,siren:value}:{siren:value,legal_name:'',address:''});
    if(state==='invited'&&validSiren(siren))search(siren,350);
    else reset(siren.length>=9&&!validSiren(siren)?'invalid':null);
  }
  const change=key=>value=>{
    setSubmitted(false);
    setDraft({...values,[key]:value});
  };
  const feedback=(key,help)=>correction&&key===reason_code?
    {'aria-invalid':!changed(key),'aria-describedby':['setup-reason',help].filter(Boolean).join(' ')}:
    {'aria-describedby':help};

  function submit(event){
    event.preventDefault();
    if(op.busy||looking)return;
    if(lookup_enabled&&!details){find();return;}
    if(!canSend)return;
    setSubmitted(true);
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
      let saved,problem;
      try{
        const response=await supabase.rpc('trainer_billing_enrollment',{
          p_action:'submit',p_args:{account_id,trainer_id,...normalized,...(revision?{revision}:{}),
            ...(result?.lookup_id?{lookup_id:result.lookup_id}:{})},
        }).abortSignal(controller.signal);
        problem=response.error?.message;
        saved=readActivation(response,account_id,trainer_id)??readEnrollment(response,account_id,trainer_id);
      }catch{ /* Do not show raw server details or infer whether a SIREN exists. */ }
      finally{
        clearTimeout(timeout);
        signal.removeEventListener('abort',stop);
      }
      checkBillingAction(signal);
      if(lookup_enabled&&['BILLING_COMPANY_CLOSED','BILLING_LOOKUP_CHANGED'].includes(problem)){
        reset(problem==='BILLING_COMPANY_CLOSED'?'closed':'changed');
        return;
      }
      if(saved?.state!=='activated'&&(saved?.state!=='pending'||saved.siren!==siren||
         saved.legal_name!==legal_name||saved.address!==address))
        throw Error('Enregistrement non confirmé. Rouvre Factures et vérifie ta demande avant de réessayer.');
      reset();
      onSaved(saved);
      setDraft(null);
      formSaved(form);
    });
  }

  return <form className="bill-card bill-setup-form" autoComplete="off" onSubmit={submit}>
      <fieldset className="bill-fields" disabled={op.busy}>
        <Field label="SIREN" value={values.siren} onChange={changeSiren} required
          inputMode="numeric" maxLength={18} {...feedback('siren','siren-help')}
          onKeyDown={event=>{
            if(lookup_enabled&&event.key==='Enter'){
              event.preventDefault();
              if(!looking&&!active)find();
            }
          }}/>
        <small id="siren-help">Les 9 premiers chiffres de ton SIRET.
          {lookup_enabled&&' Seul le SIREN est transmis à l’Annuaire des entreprises.'}</small>
        {lookup_enabled&&<>
          {!active&&result?.status!=='closed'&&<button type="button" className="bill-setup-search"
            disabled={looking||!normalized.siren} onClick={find}>{lookupLabel}</button>}
          <LookupResult result={result} edited={edited}/>
        </>}
        {details&&<>
          <Field label="Dénomination" value={values.legal_name} onChange={change('legal_name')} required
            disabled={looking} maxLength={250} {...feedback('legal_name','name-help')}/>
          <small id="name-help" hidden={active}>Indique le nom officiel de ton entreprise. En entreprise individuelle, renseigne ton prénom et ton nom.</small>
          <Field label="Adresse" value={values.address} onChange={change('address')} multiline required
            disabled={looking} maxLength={500} placeholder="Rue, code postal, ville et pays" {...feedback('address')}/>
        </>}
      </fieldset>
      {submitted&&op.feedback}
      {details&&<div className="bill-tools">
        <button type="submit" className="bill-primary" disabled={op.busy||!canSend}>
          {op.busy?'Enregistrement…':submitLabel}
        </button>
      </div>}
      <small>Utilise uniquement tes coordonnées professionnelles. Pour toute question, contacte <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>.</small>
    </form>;
}

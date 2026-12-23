import {useEffect,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {formSaved,issuerLabel,today} from './client';
import {Field} from './forms';
import {checkBillingAction,useBillingSignal} from './useBillingSignal';
import {useOperation} from './useOperation';
import {displayDate} from '../../services/billing/display.mjs';

// Check the owner's declared next reference, never allocate or suggest one.
function checkPlan(plan){
  const {mode,prefix,min_digits:width,last_reference:last,last_issue_date:date}=plan;
  if(!['first','resume'].includes(mode)||typeof prefix!=='string'||!/^[A-Za-z0-9/-]{0,23}[A-Za-z/-]$/.test(prefix))
    throw Error('Vérifie le préfixe. Il doit se terminer par une lettre, un tiret ou une barre oblique.');
  if(!Number.isInteger(width)||width<1||width>15)throw Error('Choisis un nombre de chiffres entre 1 et 15.');
  let counter=0;
  if(mode==='resume'){
    const tail=typeof last==='string'&&last.startsWith(prefix)?last.slice(prefix.length):'';
    counter=Number(tail);
    if(!/^\d{1,15}$/.test(tail)||counter<1||counter>999999999999998||tail!==String(counter).padStart(width,'0'))
      throw Error('Le dernier numéro doit reprendre le préfixe et le nombre de chiffres indiqués.');
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today()||!Number.isFinite(Date.parse(date))||
       new Date(date).toISOString().slice(0,10)!==date)
      throw Error('Vérifie la date de dernière émission.');
  }
  if(plan.expected_next!==prefix+String(counter+1).padStart(width,'0'))
    throw Error('Le prochain numéro attendu ne correspond pas à la série indiquée. Vérifie ta numérotation.');
  if(plan.issuer_confirmed!==true||plan.reconciled!==(mode==='resume')||plan.previous_stopped!==(mode==='resume')||
     (mode==='first'&&(last!==null||date!==null)))throw Error('Vérifie les confirmations avant de soumettre la demande.');
}

async function series(action,args,signal){
  const failure=Error('Vérification indisponible. Recharge la page pour contrôler la demande avant de réessayer.');
  let reply;
  try{
    reply=await supabase.rpc('trainer_billing_series',{p_action:action,p_args:args}).abortSignal(signal);
  }catch{throw failure;}
  signal.throwIfAborted();
  const {data,error,status}=reply;
  if(error?.message==='BILLING_SERIES_MFA_REQUIRED')
    throw Object.assign(Error('Confirme ton identité pour soumettre la numérotation.'),{billingCode:error.message});
  if(error?.message==='BILLING_SERIES_LOCKED')throw Error('Cette série a déjà été validée. Recharge la page pour la consulter.');
  if(error?.message==='BILLING_INVALID_SERIES')throw Error('Vérifie la numérotation et les confirmations de reprise.');
  if(error||status!==200||data?.p_entity!==args.p_entity)throw failure;
  if(action==='status'&&data.state==='empty')return data;
  if(!['pending','approved'].includes(data.state))throw failure;
  checkPlan(data);
  if(action==='submit'&&(data.state!=='pending'||Object.keys(args).some(k=>data[k]!==args[k])))throw failure;
  return data;
}

const confirmations={issuer_confirmed:false,reconciled:false,previous_stopped:false};

function Declaration({record,onSaved}){
  const screen=useBillingSignal(useLocation());
  const op=useOperation('Relis la demande puis clique sur « Soumettre la numérotation ».');
  const [values,set]=useState(()=>({...record,...confirmations}));
  const resume=values.mode==='resume';
  const field=(key,label,options={})=><Field label={label} value={values[key]} required {...options}
    onChange={value=>set({...values,...confirmations,[key]:value})}/>;
  const check=(key,label)=><label className="bill-check">
    <input type="checkbox" required checked={values[key]} onChange={e=>set({...values,[key]:e.target.checked})}/>{label}
  </label>;
  function submit(event){
    event.preventDefault();
    const form=event.currentTarget;
    op.run(async()=>{
      const signal=screen();
      const plan={p_entity:record.p_entity,mode:values.mode,prefix:values.prefix?.trim(),min_digits:Number(values.min_digits),
        expected_next:values.expected_next?.trim(),issuer_confirmed:values.issuer_confirmed,
        last_reference:resume?values.last_reference?.trim():null,last_issue_date:resume?values.last_issue_date:null,
        reconciled:resume&&values.reconciled,previous_stopped:resume&&values.previous_stopped};
      checkPlan(plan);
      const saved=await series('submit',plan,signal);
      checkBillingAction(signal);
      formSaved(form);
      set({...saved,...confirmations});
      onSaved(saved);
    });
  }
  return <>
    {record.state==='pending'&&<p role="status">Numérotation en attente de validation</p>}
    <form autoComplete="off" onSubmit={submit}>
      <fieldset className="bill-fields" disabled={op.busy}>
        {field('mode','Situation',{options:[['','Choisir'],['first','Première série de mon entreprise'],['resume','Reprise d’une série existante']]})}
        {values.mode&&<>
          <div className="bill-settings-grid">
            {field('prefix','Préfixe',{maxLength:24})}
            {field('min_digits','Nombre minimum de chiffres',{type:'number',min:1,max:15,step:1})}
            <small className="bill-help">Par exemple, dans DEMO-0008, le préfixe est DEMO- et le compteur comporte au moins 4 chiffres.</small>
            {resume&&field('last_reference','Dernier numéro utilisé',{maxLength:39})}
            {resume&&field('last_issue_date','Date de la dernière émission',{type:'date',max:today()})}
            {field('expected_next','Prochain numéro attendu',{maxLength:39})}
          </div>
          {resume&&check('reconciled','J’ai vérifié la dernière pièce de cette série.')}
          {resume&&check('previous_stopped','Cette série n’est plus utilisée dans l’ancien outil.')}
          {check('issuer_confirmed','Je confirme l’entreprise et la numérotation indiquées.')}
        </>}
      </fieldset>
      {op.feedback}
      {values.mode&&<div className="bill-tools"><button className="bill-primary" disabled={op.busy}>Soumettre la numérotation</button></div>}
    </form>
    {op.verification}
  </>;
}

export default function SeriesSetup({entity,company,live}){
  const [attempt,setAttempt]=useState(0),[record,setRecord]=useState(null);
  useEffect(()=>{
    if(!attempt)return;
    const controller=new AbortController(),{signal}=controller;
    series('status',{p_entity:entity},signal)
      .then(data=>{if(!signal.aborted)setRecord(data);})
      .catch(()=>{if(!signal.aborted)setRecord(false);});
    return ()=>controller.abort();
  },[entity,attempt]);
  return <details className="bill-card" onToggle={event=>{
    if(event.currentTarget.open&&!attempt)setAttempt(1);
  }}>
    <summary>Préparer la numérotation</summary>
    <p><strong>{issuerLabel(company)}</strong></p>
    <p>Tu peux consulter ton espace et préparer tes brouillons sans remplir ce formulaire.
      Ne soumets la demande qu’après avoir convenu du passage avec Clementplane.</p>
    {!live&&<p>Ce pilote ne permet pas encore d’émettre des factures. Aucun numéro n’est réservé.
      Si tu découvres simplement le service, garde ton mode de facturation habituel.</p>}
    {record===null?<p role="status">Vérification en cours…</p>:record===false?
      <><p role="alert">Numérotation indisponible.</p>
        <button type="button" onClick={()=>{setRecord(null);setAttempt(n=>n+1);}}>Vérifier à nouveau</button></>:
      record.state==='approved'?<section className="bill-series">
        <h3>Numérotation validée</h3>
        <dl>{record.last_reference&&<div><dt>Dernière pièce</dt><dd>{record.last_reference} du {displayDate(record.last_issue_date)}</dd></div>}
          <div><dt>Premier numéro prévu lors de la reprise</dt><dd>{record.expected_next}</dd></div></dl>
      </section>:<Declaration record={record} onSaved={setRecord}/>}
  </details>;
}

import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {formSaved,issuerLabel,today} from './client';
import {Field} from './forms';
import {checkBillingAction,useBillingSignal} from './useBillingSignal';
import {useOperation} from './useOperation';
import {displayDate} from '../../services/billing/display.mjs';
import './series-setup.css';

const prefixPattern=/^[A-Za-z0-9/-]{0,23}[A-Za-z/-]$/;
const format=(prefix,value,width)=>prefix+String(value).padStart(width,'0');
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='0001-01-01'&&
  value<=today()&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

// Preserve the complete numeric suffix, including leading zeroes. A prefix that
// ends in digits is ambiguous. Never guess a separator or truncate a pasted ID.
function opening({mode,prefix,min_digits:width,last_reference:last}){
  if(mode==='first'){
    if(typeof prefix!=='string'||(prefix!==''&&!prefixPattern.test(prefix))||!Number.isInteger(width)||width<1||width>15)return null;
    return {prefix,min_digits:width,expected_next:format(prefix,1,width)};
  }
  const parts=mode==='resume'&&typeof last==='string'&&/^((?:[A-Za-z0-9/-]{0,23}[A-Za-z/-])?)([0-9]{1,15})$/.exec(last);
  if(!parts||Number(parts[2])<1||Number(parts[2])>999999999999998)return null;
  return {prefix:parts[1],min_digits:parts[2].length,expected_next:format(parts[1],Number(parts[2])+1,parts[2].length)};
}

function validPlan(plan){
  const resume=plan.mode==='resume';
  const next=opening(plan);
  if(!next||plan.issuer_confirmed!==true||plan.reconciled!==resume||plan.previous_stopped!==resume||
      plan.prefix!==next.prefix||plan.expected_next!==next.expected_next)return false;
  if(!resume)return plan.last_reference===null&&plan.last_issue_date===null;
  // A legacy opening may have outgrown its original minimum width.
  const width=plan.min_digits;
  return validDate(plan.last_issue_date)&&Number.isInteger(width)&&width>=1&&width<=next.min_digits&&
    format(plan.prefix,Number(plan.last_reference.slice(plan.prefix.length)),width)===plan.last_reference;
}

const errors={
  BILLING_SETTINGS_INCOMPLETE:'Complète et enregistre tes paramètres de facturation avant de poursuivre.',
  BILLING_PLATFORM_REQUIRED:'L’émission nécessite une plateforme de facturation électronique qui n’est pas encore prise en charge.',
  BILLING_SERIES_UNAVAILABLE:'L’activation est indisponible pour cette entreprise.',
  BILLING_SERIES_CHANGED:'La numérotation a changé depuis ta dernière consultation.',
  BILLING_SERIES_LOCKED:'Une numérotation a déjà été validée pour cette entreprise.',
  BILLING_INVALID_SERIES:'Les informations de numérotation sont à vérifier.',
};

async function series(action,args,signal){
  signal.throwIfAborted();
  const controller=new AbortController();
  const stop=()=>controller.abort();
  const timeout=setTimeout(stop,12000);
  signal.addEventListener('abort',stop,{once:true});
  let response;
  try{
    response=await supabase.rpc('trainer_billing_series',{p_action:action,p_args:args}).abortSignal(controller.signal);
  }catch{throw Error('Activation non confirmée.');}
  finally{clearTimeout(timeout);signal.removeEventListener('abort',stop);}
  controller.signal.throwIfAborted();
  const {data,error,status}=response;
  if(error?.message==='BILLING_SERIES_MFA_REQUIRED')
    throw Object.assign(Error('Confirme ton identité pour activer la facturation.'),{billingCode:error.message});
  if(error||status!==200||data?.p_entity!==args.p_entity)throw Error(Object.hasOwn(errors,error?.message)?errors[error.message]:'Activation non confirmée.');
  if(action==='status'&&data.state==='empty')return data;
  if(!['pending','approved'].includes(data.state)||!validPlan(data))throw Error('Activation non confirmée.');
  if(action==='activate'&&(data.state!=='approved'||data.live!==true||
     Object.keys(args).some(key=>key!=='revision'&&key!=='settings_revision'&&data[key]!==args[key])))throw Error('Activation non confirmée.');
  return data;
}

function Confirmation({plan,company,onModify,onSaved,onCheck}){
  const screen=useBillingSignal(useLocation());
  const op=useOperation('Relis le récapitulatif puis clique sur « Activer la facturation ».');
  const [confirmed,confirm]=useState(false),[scope,accept]=useState(false),[uncertain,block]=useState('');
  const heading=useRef(null);
  useLayoutEffect(()=>{heading.current.focus();},[]);
  const resume=plan.mode==='resume';
  function activate(){
    if(!confirmed||!scope||uncertain||op.verification)return;
    op.run(async()=>{
      const signal=screen();
      try{
        const saved=await series('activate',{...plan,issuer_confirmed:true,reconciled:resume,previous_stopped:resume},signal);
        checkBillingAction(signal);
        onSaved(saved);
      }catch(error){
        if(error?.billingCode==='BILLING_SERIES_MFA_REQUIRED')throw error;
        // A lost response can follow a successful commit. Read the server state
        // before any further attempt, including after an interruption.
        block(Object.values(errors).includes(error?.message)?error.message:'Activation non confirmée.');
      }
    });
  }
  return <section className="bill-series-confirm">
    <h3 ref={heading} tabIndex={-1}>Vérifie ta numérotation</h3>
    <p>{issuerLabel(company)}</p>
    <dl className="bill-series-opening">
      {resume&&<div><dt>Dernière pièce émise le {displayDate(plan.last_issue_date)}</dt><dd>{plan.last_reference}</dd></div>}
      <div><dt>Premier numéro à l’ouverture</dt><dd>{plan.expected_next}</dd></div>
    </dl>
    <p>Une fois activée, la numérotation est définitive. Cette étape n’émet aucune facture.</p>
    {uncertain?<><p role="alert" className="bill-error">{uncertain} Vérifie l’état de la série avant de poursuivre.</p>
      <button type="button" onClick={onCheck}>Vérifier l’état</button></>:<>
      <label className="bill-check">
        <input type="checkbox" checked={confirmed} disabled={op.busy} onChange={event=>confirm(event.target.checked)}/>
        {resume?'Je confirme que cette référence est la dernière émise et que je n’utiliserai cette série que dans Clementplane.':
          'Je confirme que mon entreprise n’a encore émis aucune facture.'}
      </label>
      <div className="bill-series-scope">
        <p>Tu peux facturer des prestations déjà réalisées pour des entreprises françaises. Les factures et les avoirs partagent une seule série.</p>
        <p>Tu transmets les pièces toi-même. Le dépôt électronique automatique, les acomptes et les avoirs partiels ne sont pas disponibles.</p>
        <label className="bill-check">
          <input type="checkbox" checked={scope} disabled={op.busy} onChange={event=>accept(event.target.checked)}/>
          Ce périmètre couvre mes besoins de facturation.
        </label>
      </div>
      {op.feedback}
      <div className="bill-tools">
        <button type="button" disabled={op.busy} onClick={onModify}>Modifier</button>
        <button type="button" className="bill-primary" disabled={op.busy||!confirmed||!scope||!!op.verification} onClick={activate}>
          {op.busy?'Activation…':'Activer la facturation'}
        </button>
      </div>
      {op.verification}
    </>}
  </section>;
}

function Declaration({record,company,onSaved,onCheck}){
  const [values,set]=useState(()=>({prefix:'FA-',min_digits:4,...record}));
  const [review,setReview]=useState(null),[submitted,submit]=useState(false);
  const form=useRef(null),group=useId(),hint=useId();
  const resume=values.mode==='resume';
  const last=resume?values.last_reference?.trim():null;
  const date=resume?values.last_issue_date:null;
  const next=opening({mode:values.mode,prefix:values.prefix?.trim(),min_digits:Number(values.min_digits),last_reference:last});
  const field=(key,label,options={})=><Field label={label} value={values[key]} required {...options}
    onChange={value=>set({...values,[key]:value})}/>;
  function choose(mode){
    submit(false);
    set({...values,mode});
  }
  function prepare(event){
    event.preventDefault();
    submit(true);
    if(!next||(resume&&!validDate(date)))return;
    setReview({p_entity:record.p_entity,revision:record.revision,settings_revision:record.settings_revision,
      mode:values.mode,...next,last_reference:last,last_issue_date:date});
  }
  return <>
    <form ref={form} autoComplete="off" hidden={!!review} onSubmit={prepare}>
      <p><strong>{issuerLabel(company)}</strong></p>
      <fieldset className="bill-fields">
        <legend>Comment souhaites-tu commencer ?</legend>
        <div className="bill-series-options">
          <label><input type="radio" name={group} required checked={values.mode==='first'} onChange={()=>choose('first')}/>Première facture de mon entreprise</label>
          <label><input type="radio" name={group} required checked={resume} onChange={()=>choose('resume')}/>Reprendre ma numérotation</label>
        </div>
        {values.mode&&<>
          <div className="bill-settings-grid">
            {resume?<>{field('last_reference','Dernier numéro utilisé',{placeholder:'FA-0042',autoCapitalize:'none',spellCheck:false,'aria-describedby':hint})}
              {field('last_issue_date','Date de la dernière émission',{type:'date',max:today()})}</>:
              <>{field('prefix','Préfixe',{required:false,placeholder:'Facultatif',autoCapitalize:'none',spellCheck:false,'aria-describedby':hint})}
                {field('min_digits','Nombre de chiffres',{type:'number',min:1,max:15,step:1})}</>}
          </div>
          <p id={hint} className="bill-help">{resume?'Recopie le dernier numéro de la série, zéros compris, même si la dernière pièce est un avoir.':
            'La série commence à 1. Laisse le préfixe vide pour des numéros uniquement en chiffres.'}</p>
          {resume&&<p className="bill-help">L’historique n’est pas importé. Ne recrée pas de facture déjà émise.</p>}
          {!next&&submitted&&<p role="alert" className="bill-error">{resume?
            'Vérifie le dernier numéro. La série doit se terminer par un compteur de 1 à 15 chiffres, comme dans FA-0042 ou 0042.':
            'Indique un préfixe de 1 à 24 caractères avec des lettres, chiffres, tirets ou « / ». Il ne peut pas finir par un chiffre.'}</p>}
          {submitted&&resume&&!validDate(date)&&<p role="alert" className="bill-error">Vérifie la date de la dernière émission.</p>}
          <div role="status">{next&&<dl className="bill-series-opening"><div><dt>Premier numéro sur Clementplane</dt><dd>{next.expected_next}</dd></div></dl>}</div>
          <p className="bill-help">Les factures et les avoirs se suivent dans la même série. Un brouillon ne réserve aucun numéro.</p>
          <button type="submit" className="bill-primary">Vérifier ma numérotation</button>
        </>}
      </fieldset>
    </form>
    {review&&<Confirmation plan={review} company={company} onModify={()=>{setReview(null);form.current.closest('details').scrollIntoView();}}
      onSaved={saved=>{formSaved(form.current);onSaved(saved);}} onCheck={onCheck}/>}
  </>;
}

function canActivate(record){
  if(record.can_activate!==true||!Number.isSafeInteger(record.settings_revision)||record.settings_revision<0||
      !Array.isArray(record.setup_issues)||!record.setup_issues.every(key=>typeof key==='string'&&Object.hasOwn(issueLabels,key)))return false;
  return record.state==='empty'?record.revision===null:record.state==='pending'&&
    typeof record.revision==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(record.revision);
}

const issueLabels={
  identity:'Vérifie le nom, l’adresse et le statut juridique de ton entreprise.',
  routing:'Renseigne ton adresse de facturation électronique.',
  tax:'Vérifie la catégorie de ton entreprise et les informations sur la TVA.',
  payment:'Complète le délai, les conditions de règlement et les mentions sur les retards et l’escompte.',
  scope:'Vérifie que tes prestations de services sont réalisées en France.',
  platform:errors.BILLING_PLATFORM_REQUIRED,
};

function Prerequisites({issues,dirty}){
  return <section className="bill-series" role="status">
    <h3>Avant de choisir ta numérotation</h3>
    {dirty?<p>Enregistre d’abord les modifications de tes paramètres ci-dessus.</p>:<>
      {issues.some(key=>key!=='platform')&&<p>Complète puis enregistre tes paramètres de facturation ci-dessus.</p>}
      <ul>{issues.map(key=><li key={key}>{issueLabels[key]}</li>)}</ul>
    </>}
    <p>Tu peux déjà préparer des brouillons.</p>
  </section>;
}

export default function SeriesSetup({entity,company,live,reload,settingsDirty=false}){
  const location=useLocation();
  const panel=useRef(null);
  const [attempt,setAttempt]=useState(0),[record,setRecord]=useState(null);
  const [refreshError,setRefreshError]=useState(false);
  useEffect(()=>{
    if(new URLSearchParams(location.search).get('numerotation')==='1'){
      panel.current.open=true;
      panel.current.scrollIntoView({block:'start'});
    }
  },[location]);
  useEffect(()=>{
    if(!attempt)return;
    const controller=new AbortController(),{signal}=controller;
    series('status',{p_entity:entity},signal)
      .then(data=>{if(!signal.aborted)setRecord(data);})
      .catch(()=>{if(!signal.aborted)setRecord(false);});
    return ()=>controller.abort();
  },[entity,attempt]);
  async function refresh(){
    setRefreshError(false);
    try{await reload();}catch{setRefreshError(true);}
  }
  function check(){
    setRecord(null);
    setAttempt(n=>n+1);
    refresh();
  }
  return <details ref={panel} className="bill-card bill-opening" onToggle={event=>{
    if(event.currentTarget.open&&!attempt)setAttempt(1);
  }}>
    <summary>Préparer la numérotation</summary>
    {record===null?<p role="status">Vérification en cours…</p>:record===false?
      <><p role="alert">Numérotation indisponible.</p>
        <button type="button" onClick={check}>Vérifier à nouveau</button></>:
      record.state==='approved'?<section className="bill-series" role="status">
        <h3>Numérotation validée</h3>
        <p>{issuerLabel(company)}</p>
        <dl>{record.last_reference&&<div><dt>Dernière pièce avant la reprise</dt><dd>{record.last_reference} du {displayDate(record.last_issue_date)}</dd></div>}
          <div><dt>Premier numéro sur Clementplane</dt><dd>{record.expected_next}</dd></div></dl>
        {live?<p>La facturation est active. Chaque pièce reçoit son numéro définitif lorsque tu confirmes son émission.</p>:
          !refreshError&&<p>{record.live===true?'Actualisation de la facturation…':'L’émission est désactivée pour cette entreprise. Tes brouillons restent disponibles.'}</p>}
      </section>:canActivate(record)&&!live?
        settingsDirty?<Prerequisites dirty/>:
        company.revision!=null&&company.revision!==record.settings_revision?
          <><p role="alert">Tes paramètres ont changé. Actualise-les avant de choisir ta numérotation.</p>
            {!refreshError&&<button type="button" onClick={check}>Vérifier à nouveau</button>}</>:
        record.setup_issues.length?<Prerequisites issues={record.setup_issues}/>:
        <Declaration record={record} company={company} onCheck={check} onSaved={saved=>{setRecord(saved);refresh();}}/>:
        <p role="status">L’activation de la numérotation est indisponible pour cette entreprise. Tu peux préparer tes brouillons.</p>}
    {refreshError&&record!==false&&<p role="alert">Données non actualisées. <button type="button" onClick={check}>Vérifier à nouveau</button></p>}
  </details>;
}

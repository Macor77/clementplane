import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {useLocation} from 'react-router-dom';
import {supabase} from '../lib/supabaseClient';
import {formSaved,issuerLabel,today} from './client';
import {Field} from './forms';
import {checkBillingAction,useBillingSignal} from './useBillingSignal';
import {useOperation} from './useOperation';
import {displayDate} from '../../services/billing/display.mjs';
import {openingNumber,prepareSeries,validPlan} from '../../services/billing/series-format.mjs';
import './series-setup.css';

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
  if(!['pending','approved'].includes(data.state)||!validPlan(data,today()))throw Error('Activation non confirmée.');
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
    if(plan.period&&plan.opening_day!==today()){
      onModify(true);
      return;
    }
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
    <NumberPreview plan={plan} review/>
    <CalendarRule plan={plan}/>
    {!resume&&!plan.period&&<FixedYearHint prefix={plan.prefix}/>}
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
        <button type="button" disabled={op.busy} onClick={()=>onModify(false)}>Modifier</button>
        <button type="button" className="bill-primary" disabled={op.busy||!confirmed||!scope||!!op.verification} onClick={activate}>
          {op.busy?'Activation…':'Activer la facturation'}
        </button>
      </div>
      {op.verification}
    </>}
  </section>;
}

function FixedYearHint({prefix}){
  if(!/[0-9]{4}[-/](?:[0-9]{2}[-/])?$/.test(prefix))return null;
  return <p className="bill-help bill-year-warning" role="status">Avec ce préfixe, l’année restera fixe. Pour l’actualiser automatiquement, choisis « Année et compteur » et retire l’année du préfixe.</p>;
}

function CalendarRule({plan}){
  if(!plan.period)return null;
  return <p className="bill-help">{plan.period==='month'?'L’année et le mois suivent':'L’année suit'} la date d’émission.
    {' '}{plan.reset_year?'Chaque 1ᵉʳ janvier, le compteur repart à '+String(1).padStart(plan.min_digits,'0')+'.':
      'Le compteur continue d’une année à l’autre.'}</p>;
}

function NumberPreview({plan,review=false}){
  const day=plan.opening_day;
  const year=day&&Number(day.slice(0,4))+1;
  const january=day&&openingNumber(plan,year+'-01-01');
  return <>
    <dl className="bill-series-opening">
      {review&&plan.last_reference&&<div><dt>Dernière pièce émise le {displayDate(plan.last_issue_date)}</dt><dd>{plan.last_reference}</dd></div>}
      <div><dt>{day?'Si tu émets le '+displayDate(day):'Premier numéro sur Clementplane'}</dt><dd>{plan.expected_next}</dd></div>
      {january&&<div><dt>Si tu attends janvier {year}</dt><dd>{january}</dd></div>}
    </dl>
    {january&&<p className="bill-help">Les deux exemples supposent qu’aucune autre pièce n’est émise entre-temps.</p>}
  </>;
}

const formats=[['fixed','Compteur sans date'],['year','Année et compteur'],['month','Année, mois et compteur']];
const separators=[['-','Tiret ( - )'],['/','Barre oblique ( / )']];
const widths=Array.from({length:15},(_,index)=>[String(index+1),index===0?'1 · Sans zéro ajouté':String(1).padStart(index+1,'0')]);

function Declaration({record,company,onSaved,onCheck}){
  const [values,set]=useState(()=>({
    prefix:'FA-',min_digits:4,period:'fixed',separator:'-',...record,
    restart_width:record.reset_year?record.min_digits:undefined,
  }));
  const [review,setReview]=useState(null),[submitted,submit]=useState(false),[newDay,setNewDay]=useState(false);
  const form=useRef(null),group=useId(),hint=useId(),counter=useId();
  const resume=values.mode==='resume',day=today();
  const {plan,period,error,minDigits,continuation}=values.mode?prepareSeries(values,day):{};
  function change(key,value){
    submit(false);
    const clear=['mode','last_reference','period'].includes(key);
    set({...values,[key]:value,...(clear?{reset_year:undefined,restart_width:undefined}:{})});
  }
  const field=(key,label,options={})=><Field label={label} value={values[key]} required {...options}
    onChange={value=>change(key,value)}/>;
  function prepare(event){
    event.preventDefault();
    submit(true);
    if(!plan)return;
    setNewDay(false);
    setReview({p_entity:record.p_entity,revision:record.revision,settings_revision:record.settings_revision,...plan});
  }
  return <>
    <form ref={form} autoComplete="off" hidden={!!review} onSubmit={prepare}>
      <p><strong>{issuerLabel(company)}</strong></p>
      <fieldset className="bill-fields">
        <legend>Comment souhaites-tu commencer ?</legend>
        <div className="bill-series-options">
          <label><input type="radio" name={group} required checked={values.mode==='first'} onChange={()=>change('mode','first')}/>Première facture de mon entreprise</label>
          <label><input type="radio" name={group} required checked={resume} onChange={()=>change('mode','resume')}/>Reprendre ma numérotation</label>
        </div>
      </fieldset>
      {values.mode&&<>
        <div className="bill-settings-grid">
          {resume?<>{field('last_reference','Dernier numéro utilisé',{placeholder:'FA-0042',autoCapitalize:'none',spellCheck:false,'aria-describedby':hint})}
            {field('last_issue_date','Date de la dernière émission',{type:'date',max:day,min:'0001-01-01'})}</>:
            <>{field('period','Format de la série',{options:formats})}
              {field('prefix','Préfixe',{required:false,placeholder:'Facultatif',autoCapitalize:'none',spellCheck:false,'aria-describedby':hint})}
              {values.period!=='fixed'&&field('separator','Séparateur',{options:separators})}
              {field('min_digits','Nombre de chiffres',{type:'number',min:1,max:15,step:1})}</>}
        </div>
        <p id={hint} className="bill-help">{resume?'Recopie le dernier numéro de la série, zéros compris, même si la dernière pièce est un avoir.':
          values.period==='fixed'?'Le préfixe reste fixe. Laisse-le vide pour des numéros uniquement en chiffres.':
            'Indique uniquement le texte avant l’année. Le nombre de chiffres est un minimum pour le compteur.'}</p>
        {!resume&&values.period==='fixed'&&<FixedYearHint prefix={values.prefix.trim()}/>}
        {resume&&<p className="bill-help">L’historique n’est pas importé. Ne recrée pas de facture déjà émise.</p>}
        {period&&<fieldset className="bill-fields bill-series-rule">
          <legend>Que fait le compteur au 1ᵉʳ janvier ?</legend>
          <p className="bill-help">{period==='month'?'L’année et le mois suivent la date d’émission. Le compteur continue d’un mois à l’autre.':
            'L’année suit la date d’émission.'}</p>
          <div className="bill-series-options">
            <label><input type="radio" name={counter} required checked={values.reset_year===true} onChange={()=>change('reset_year',true)}/>Repartir à 1</label>
            <label><input type="radio" name={counter} required checked={values.reset_year===false} onChange={()=>change('reset_year',false)}/>{continuation?'Continuer à '+continuation:'Garder un compteur continu'}</label>
          </div>
          {resume&&values.reset_year===true&&field('restart_width','Premier numéro de l’année',{options:widths,value:String(minDigits)})}
        </fieldset>}
        {error&&(submitted||resume&&values.last_reference&&values.last_issue_date)&&<p role="alert" className="bill-error">{error}</p>}
        {newDay&&<p role="alert" className="bill-help bill-year-warning">La date a changé. Vérifie le nouvel aperçu avant de confirmer.</p>}
        <div role="status">{plan&&<NumberPreview plan={plan}/>}</div>
        <p className="bill-help">Les factures et les avoirs se suivent dans la même série. Un brouillon ne réserve aucun numéro.</p>
        <button type="submit" className="bill-primary">Vérifier ma numérotation</button>
      </>}
    </form>
    {review&&<Confirmation plan={review} company={company} onModify={changed=>{setNewDay(changed);setReview(null);form.current.closest('details').scrollIntoView();}}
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
          <div><dt>{record.period?'Estimation à l’activation du '+displayDate(record.opening_day):'Premier numéro sur Clementplane'}</dt>
            <dd>{record.expected_next}</dd></div></dl>
        <CalendarRule plan={record}/>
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

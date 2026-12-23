import { useLayoutEffect, useRef, useState } from 'react';
import { Field } from './forms';
import { durablePilot } from './config';
import { useOperation } from './useOperation';
import { formSaved, kinds, money, readSeries, regimes, rpc, today } from './client';
import {checkBillingAction,useBillingSignal} from './useBillingSignal';
import { PartyForm } from './Parties';
import BillingHelp from './BillingHelp';
import {isExample,addressLabel} from '../../services/billing/directory-view.mjs';
import {useRecipientLookup} from './useRecipientLookup';
import RecipientDirectory from './RecipientDirectory';
import {appendSessions, invoiceLine, linksReady, removeInvoiceLine} from '../../services/billing/mission-lines.mjs';
import LinkedSessions from './LinkedSessions';
import MissionPicker from './MissionPicker';
import {suggestedCustomer} from '../../services/billing/mission-customer.mjs';
import LineIntervention from './LineIntervention';
import IssueReview from './IssueReview';
import LiveReview from './LiveReview';
import {datesForNewLine,dateOptions} from '../../services/billing/line-dates.mjs';
import './editor-review.css';
import {focusBillingField,legalItem,lineItems} from './invoiceReviewFields';
import DocumentPreview from './DocumentPreview';

function initialDraft(existing,setting,source,customer,missions) {
  if(existing){
    const saved={...existing.content};
    // The next review must use the current customer, even for an old draft.
    delete saved.buyer_revision;
    for(const key of ['terms','recovery_notice','penalty_notice','discount_notice']){
      if(!saved[key])delete saved[key];
    }
    saved.lines=(saved.lines||[]).map((line,i)=>{
      if(line.service_dates)return line;
      const link=saved.missions?.find(m=>m.line_number===i+1);
      const mission=link&&missions.find(m=>m.origin===link.origin&&m.mission_id===link.id);
      const legacyDates={service_dates:[saved.service_date||''],period_start:saved.service_start||undefined};
      const useOriginal=saved.lines.length===1||!saved.service_start;
      const dates=mission?.service_dates?.length&&(!useOriginal||
        (saved.service_date===mission.last_day&&(saved.service_start||saved.service_date)===mission.day))
        ?{service_dates:mission.service_dates}:useOriginal?legacyDates:{service_dates:['']};
      return {...line,...dates,final_client:mission?.final_client||'',city:mission?.city||'',postal_prefix:mission?.postal_prefix||''};
    });
    return saved;
  }
  const empty={
    lines:[invoiceLine(setting.tax_regime)],reference:'',notes:'',due_auto:true,
    due_date:today(customer?.terms_days??setting.terms_days),service_framework:'ordinary',
    special_validation:false,
    missions:[],deposits:[],
  };
  return source?appendSessions(empty,[source],setting.tax_regime,'invoice'):empty;
}
function billingParty(row) {
  return {name:row.legal_name,address:row.address,siren:row.siren,vat_number:row.vat_number,country:row.country};
}
export default function InvoiceEditor({entity,data,document:existing,credit,source,command,reload,openDocument,back,write,saved,owner,afterIssue}) {
  const directory=durablePilot?[]:data.directory;
  const preferred=credit?data.customers.find(c=>c.id===credit.customer_id):
    source?suggestedCustomer([source],data.customers,directory):null;
  const [id]=useState(()=>existing?.id||crypto.randomUUID());
  const reviewSignal=useBillingSignal(id);
  const [revision,setRevision]=useState(existing?.revision||0);
  const [customer,setCustomer]=useState(existing?.customer_id||preferred?.id||'');
  const [kind,setKind]=useState(existing?.kind||(credit?'credit':'invoice'));
  const [original,setOriginal]=useState(existing?.original_id||credit?.original_id||'');
  const setting=data.settings;
  const [editing,setDraft]=useState(()=>({...initialDraft(existing,setting,source,preferred,data.missions),...credit?.content}));
  // A temporary change of document type must not silently unlink the sessions.
  // Credits and replacements refer to the original document, never to its missions.
  const usesSessions=kind==='invoice'||kind==='deposit';
  const draft=usesSessions?editing:{...editing,missions:[]};
  const [creatingClient,setCreatingClient]=useState(false),[choosingClient,setChoosingClient]=useState(false);
  const [checked,setChecked]=useState([]),[pendingWarning,setPendingWarning]=useState(false);
  const selectionBar=useRef(null);
  const [keys,setKeys]=useState(()=>draft.lines.map(()=>crypto.randomUUID()));
  const [copiedDates,setCopiedDates]=useState({});
  const dateSources=dateOptions(draft.lines);
  const [contact,setContact]=useState(null),[removing,setRemoving]=useState(false),[preview,setPreview]=useState(null),[review,setReview]=useState(null),[repair,setRepair]=useState(null);
  const panel=useRef(null);
  const form=useRef(null), lastSave=useRef(null),op=useOperation();
  const [cancel,setCancel]=useState(false);
  const [initial,setInitial]=useState(()=>JSON.stringify([customer,kind,original,draft]));
  function leave(){formSaved(form.current);back();}
  function cancelEdit(){
    if(JSON.stringify([customer,kind,original,draft])===initial){leave();return;}
    setCancel(true);
  }
  const client=data.customers.find(c=>c.id===customer);
  const lookup=useRecipientLookup(entity,!durablePilot&&write&&!choosingClient?client:null);
  const route=draft.recipient_route;
  const verifying=lookup.eligible&&(!lookup.result||lookup.result.failed)&&!!(route||client.routing_address);
  const example=isExample(client)||isExample(route);
  const unresolved=!linksReady(draft);
  const reviewBlocked=choosingClient||verifying||example||unresolved;
  const confirmedEndpoint=lookup.result?.addresses?.length===1&&lookup.result.addresses[0]===client?.routing_address
    ?client.routing_address:null;
  const content={...draft,buyer_revision:client?.revision};
  const validation=draft.framework_profile??(draft.special_validation?draft.service_framework:draft.service_framework==='other'?'':'ordinary');
  const days=client?.terms_days??setting.terms_days;
  const due=draft.due_auto?today(days):draft.due_date;
  const defaults={terms:client?.payment_terms||setting.default_terms};
  const clauses=[['recovery_notice','Indemnité de recouvrement'],['penalty_notice','Pénalités de retard'],['discount_notice','Conditions d’escompte']];
  for(const [key] of clauses)defaults[key]=client?.[key]||setting[key];
  const effective=key=>draft[key]?.trim()||defaults[key];
  function selectClient(row){
    setCustomer(row?.id||'');setOriginal('');
    setDraft(d=>({...d,recipient_route:undefined,buyer_name:undefined,buyer_address:undefined,buyer_office:undefined,ship_to:undefined,billing_email:undefined,deposits:[],due_date:d.due_auto?today(row?.terms_days??setting.terms_days):d.due_date}));
  }
  function checkLineDates(){
    draft.lines.forEach((line,i)=>{
      if(!line.service_dates.length||line.service_dates.some(day=>!day)||
        (line.period_start!==undefined&&(!line.period_start||line.period_start>line.service_dates[0])))
        throw new Error('Ligne '+(i+1)+' · Complète la date ou la période de cette intervention.');
    });
  }
  const linked=draft.missions||[];
  const eligible=data.missions.filter(m=>!['external','final'].includes(m.billing_state)&&!linked.some(x=>x.origin===m.origin&&x.id===m.mission_id));
  const linkedMissions=data.missions.filter(m=>linked.some(link=>link.origin===m.origin&&link.id===m.mission_id));
  const payerName=linkedMissions.find(m=>m.customer_name)?.customer_name||'';
  const picked=eligible.filter(m=>checked.includes(m.origin+'/'+m.mission_id));
  function pendingSessions(){
    if(!usesSessions||!picked.length)return false;
    setPendingWarning(true);selectionBar.current?.focus();return true;
  }
  function chooseCustomer(value){
    const contact=directory.find(c=>'contact/'+c.contact_id===value);
    if(value==='create'||contact){
      setContact(contact||null);setCreatingClient(true);return;
    }
    const row=data.customers.find(c=>c.id===value);
    if(row&&row.id!==customer)selectClient(row);
    setChoosingClient(false);
    if(!linked.length&&!row)selectClient(null);
  }
  const originals=data.documents.filter(d=>d.customer_id===customer&&d.status==='issued'&&d.kind!=='credit');
  const change=(key,value)=>setDraft(d=>({...d,[key]:value}));
  function lineChange(index,patch){setDraft(d=>({...d,lines:d.lines.map((l,i)=>i===index?{...l,...patch}:l)}));}
  function addLine(){
    const key=crypto.randomUUID();
    const dates=datesForNewLine(draft.lines);
    const line={...invoiceLine(setting.tax_regime),...dates};
    if(dates)setCopiedDates(old=>({...old,[key]:true}));
    setKeys(k=>[...k,key]);
    setDraft(d=>({...d,lines:[...d.lines,line]}));
    requestAnimationFrame(()=>{
      const latest=form.current?.querySelector('fieldset.bill-line:last-of-type');
      latest?.scrollIntoView({block:'start'});
      latest?.querySelector('[aria-label="Désignation"]')?.focus({preventScroll:true});
    });
  }
  function removeLine(index){
    setDraft(d=>removeInvoiceLine(d,index));
    setKeys(old=>old.filter((_,i)=>i!==index));
    setReview(null);
  }
  function addSessions(selected){
    const next=appendSessions(draft,selected,setting.tax_regime,kind);
    const kept=next.lines.length-selected.length;
    const addedKeys=selected.map(()=>crypto.randomUUID());
    setKeys(old=>[...old.slice(0,kept),...addedKeys]);
    // The first attached sessions establish the payer. Later additions retain the chosen recipient.
    if(!choosingClient&&(!linked.length||!customer)){
      const suggested=suggestedCustomer([...linkedMissions,...selected],data.customers,directory);
      if((suggested?.id||'')!==customer)selectClient(suggested);
    }
    setChecked([]);setPendingWarning(false);
    setDraft(d=>({...d,missions:next.missions,lines:next.lines}));
  }
  async function save(){
    const fingerprint=JSON.stringify([customer,kind,original,content]);
    if(lastSave.current?.fingerprint===fingerprint)return lastSave.current.result;
    const result=await command('save_draft',{p_entity:entity,p_document:id,p_revision:revision,p_customer:customer||null,
      p_kind:kind,p_original:['credit','correction'].includes(kind)?original||null:null,p_content:content});
    if(!usesSessions&&editing.missions?.length)setDraft(draft);
    lastSave.current={fingerprint,result};setInitial(JSON.stringify([customer,kind,original,draft]));setRevision(result.revision);formSaved(form.current);return result;
  }
  const editorY=useRef(null);
  useLayoutEffect(()=>{
    if(preview){
      window.scrollTo(0,0);
    }else if(editorY.current!==null){
      window.scrollTo(0,editorY.current);
      editorY.current=null;
    }
  },[preview]);
  async function showPreview(){
    checkLineDates();
    if(!client)throw new Error('Choisis le client avant de préparer l’aperçu.');
    const amounts=await rpc('preview_document',{p_entity:entity,p_customer:customer,p_kind:kind,p_original:original||null,p_content:draft});
    editorY.current=window.scrollY;
    setPreview({...draft,due_date:due,kind,print_layout:2,ship_to:amounts.category==='service'?undefined:draft.ship_to,fiscal:{tax_basis:setting.tax_basis},seller:{...billingParty(setting),print_identity:setting.print_identity},buyer:{...billingParty(client),office:draft.buyer_office,name:draft.buyer_name||client.legal_name,address:draft.buyer_address||client.address,email:draft.billing_email||client.billing_email},amounts,
      recovery_notice:client.category==='individual'?null:effective('recovery_notice'),penalty_notice:effective('penalty_notice'),
      discount_notice:effective('discount_notice'),original_number:originals.find(d=>d.id===original)?.number,notices:setting.notices,
      terms:effective('terms')});
  }
  const signature=JSON.stringify([customer,kind,original,draft,setting.revision,client?.revision,due]);
  async function recheckRecipient(){
    setReview(null);
    lookup.retry();
    await reload();
    throw new Error('La fiche client a changé. Vérifie le destinataire puis relance le contrôle. Ton brouillon reste modifiable.');
  }
  async function checkForIssue(){
    if(reviewBlocked)return;
    const signal=reviewSignal();
    setReview(null);
    const items=lineItems(draft,{customer,kind,original,due,today:today()});
    let codes;
    try{
      codes=await rpc('review_invoice',{p_entity:entity,p_customer:customer||null,p_kind:kind,
        p_original:original||null,p_content:content},signal);
    }catch(error){
      if(error.billingCode==='BILLING_BUYER_CHANGED')return recheckRecipient();
      throw error;
    }
    const issues=[...items,...codes.map(legalItem)];
    const series=issues.length?null:await readSeries(entity,signal);
    // Use the same taxable bases, rounding and deposits as the document preview.
    const gross=series?.next?(await rpc('preview_document',{p_entity:entity,p_customer:customer,p_kind:kind,
      p_original:original||null,p_content:content},signal)).gross:null;
    checkBillingAction(signal);
    setReview({signature,items:issues,series,gross});
    requestAnimationFrame(()=>panel.current?.focus());
  }
  async function issue(){
    if(reviewBlocked||pendingSessions()||!review?.series?.next||review.signature!==signature||review.items.length)return;
    const saved=await save();
    try {await command('issue_simulation',{p_entity:entity,p_document:id,p_revision:saved.revision});}
    catch(error){
      if(error.billingCode==='BILLING_BUYER_CHANGED')return recheckRecipient();
      if(error.billingCode?.startsWith('BILLING_SERIES_')||error.billingCode?.startsWith('BILLING_PDF_'))setReview(null);
      if(error.billingCode!=='BILLING_MISSING_MENTIONS')throw error;
      setReview(null);lookup.retry();await reload();
      throw error;
    }
    await reload();openDocument(id);
  }
  function correct(item){
    if(item.party){setRepair(item);return;}
    focusBillingField(form.current,item);
  }
  if(repair)return <PartyForm row={repair.party==='issuer'?setting:client} settings={repair.party==='issuer'}
    entity={entity} command={command} defaults={setting} reload={reload} correction={repair}
    done={()=>{setRepair(null);requestAnimationFrame(()=>panel.current?.focus());}}/>;
  if(creatingClient)return <PartyForm entity={entity} command={command} defaults={setting} reload={reload}
    contact={contact} initialName={contact?.organization_name||(!customer?payerName:'')} done={row=>{if(row?.id){selectClient(row);setChoosingClient(false);}setCreatingClient(false);}}/>;
  if(!durablePilot&&preview)return <DocumentPreview snapshot={preview} onClose={()=>setPreview(null)}/>;
  const changed=durablePilot&&JSON.stringify([customer,kind,original,draft])!==initial;
  const live=durablePilot&&data.live===true&&owner&&kind==='invoice';
  return <><form ref={form} noValidate onSubmit={e=>{
    e.preventDefault();
    if(!write||choosingClient||unresolved||pendingSessions())return;
    op.run(async()=>{
      const result=await save();
      await reload();
      if(!existing)openDocument(result.id,{saved:true});
    },durablePilot?'':'Brouillon enregistré.');
  }}>
    <div className="bill-tools bill-edit-heading"><h2>{revision?'Brouillon':kind==='credit'?'Nouvel avoir':'Nouvelle facture'}</h2>
      {durablePilot?<small>{write?'Enregistre ton brouillon pour le retrouver dans Factures.':'Consultation uniquement'}</small>:
        <small>Le numéro définitif sera attribué à l’émission.</small>}</div>
    {credit&&kind==='credit'&&credit.original_id===original&&!revision&&<p className="bill-help">
      Les lignes de la facture {originals.find(d=>d.id===original)?.number} sont reprises en totalité.
      Vérifie les montants et le destinataire. La facture d’origine reste inchangée.
    </p>}
    {!durablePilot&&saved&&revision===existing?.revision&&<p role="status">Brouillon enregistré.</p>}
    <fieldset disabled={!write||op.busy} className="bill-fields">
    {usesSessions&&<section className="bill-compose-assist" aria-label="Missions à facturer"><div className="bill-block-title"><h3>Missions à facturer</h3>
      <BillingHelp label="Missions à facturer">Sélectionne les sessions d’un même client, puis ajoute-les. Les lignes et les dates sont préremplies. Pour une vente libre, passe directement au contenu de la facture.</BillingHelp></div>
      <p className="bill-help">Aide à la saisie · Les filtres restent dans Clementplane.</p>
      <LinkedSessions draft={draft} missions={data.missions} kind={kind} legacy={existing?.content?.missions}
        unresolved={unresolved} onChange={links=>change('missions',links)} onRemove={removeLine}/>
      <MissionPicker missions={eligible} linked={linkedMissions} picked={picked} checked={checked} onCheck={ids=>{setChecked(ids);setPendingWarning(false);}}
        onAdd={addSessions} selectionBar={selectionBar} pendingWarning={pendingWarning}/>
    </section>}
    <section className="bill-compose-paper"><h3>Contenu de la facture</h3><p className="bill-help">{durablePilot?
      'Choisis un client ou crée sa fiche ici. Tu peux reprendre ce brouillon plus tard.':
      'Les coordonnées, les lignes, les dates et les mentions figurent sur le document du client.'}</p>
    <div className="bill-grid">
      {linked.length>0&&client&&!choosingClient?<section className="bill-customer" aria-label="Client à facturer">
        <span>Client à facturer</span><strong>{client.legal_name}</strong>
        <button type="button" onClick={()=>{setReview(null);setChoosingClient(true);}}>Choisir un autre client</button>
      </section>:<div>
        <Field label="Client" autoFocus={choosingClient} value={choosingClient?'':customer} required={choosingClient||!client} options={[[ '', 'Choisir un client'],...data.customers.map(c=>[c.id,c.legal_name]),...directory.filter(c=>!c.customer_id).map(c=>['contact/'+c.contact_id,c.organization_name+' · Mes contacts']),['create','＋ Créer un nouveau client']]} onChange={chooseCustomer}/>
        {linked.length>0&&!client&&payerName&&<small>Donneur d’ordre des missions · {payerName}. Choisis ou complète sa fiche de facturation.</small>}
        {choosingClient&&client&&<button type="button" onClick={()=>setChoosingClient(false)}>Conserver {client.legal_name}</button>}
      </div>}
      {!durablePilot&&<Field label="Type de pièce" value={kind} options={Object.entries(kinds)} onChange={v=>{
        setKind(v);setOriginal('');setChecked([]);setPendingWarning(false);setDraft(d=>({...d,deposits:[],missions:v==='deposit'?(d.missions||[]).map(x=>({...x,allocation:'partial'})):d.missions}));}}/>}
      {['credit','correction'].includes(kind)&&<Field label="Pièce d’origine" value={original} required onChange={setOriginal}
        options={[['','Choisir une pièce émise'],...originals.map(d=>[d.id,d.number])]}/>}
      <div className="bill-due"><Field label="Échéance" type="date" value={due} onChange={v=>setDraft(d=>({...d,due_auto:false,due_date:v}))}/>
        {draft.due_auto?<><small className="bill-term-source">{durablePilot?
          days===0?'Aujourd’hui (0 jour)':days+(days===1?' jour':' jours')+' à partir d’aujourd’hui':
          days===0?'Jour de l’émission (0 jour)':days+(days===1?' jour':' jours')+' après émission'} · {client?.terms_days!=null?'fiche client':'tes paramètres'}</small>
          {client?.terms_days!=null&&days!==setting.terms_days&&<small>Ce délai remplace celui de tes paramètres ({setting.terms_days} j).</small>}</>:
          <><small className="bill-term-source">Date modifiée pour cette facture</small>
            <button type="button" onClick={()=>change('due_auto',true)}>Reprendre le délai prévu ({days} j)</button></>}
        {client&&effective('terms')&&<small>Sur la facture · {effective('terms')}</small>}</div>
    </div>
    {!usesSessions&&editing.missions?.length>0&&<p role="status">Les lignes sont conservées. En enregistrant cette pièce, tu retireras les liens avec les missions. Elles resteront disponibles pour une autre facture.</p>}
    {!durablePilot&&client&&!choosingClient&&<RecipientDirectory entity={entity} customer={client} choice={route} lookup={lookup} onRetry={()=>setReview(null)}
      onChoose={value=>change('recipient_route',value)} busy={op.busy}/>}
    <details className="bill-card"><summary>Coordonnées propres à cette facture</summary>
      <Field label="Destinataire" placeholder={client?.legal_name} value={draft.buyer_name} onChange={v=>change('buyer_name',v)}/>
      <Field label="Adresse sur la pièce" multiline placeholder={client?.address} value={draft.buyer_address} onChange={v=>change('buyer_address',v)}/>
      <Field label="Adresse légale du client si différente" multiline maxLength={500} value={draft.buyer_office} onChange={v=>change('buyer_office',v)}/>
      {draft.lines.some(l=>l.nature==='goods')&&<>
        <label className="bill-check"><input type="checkbox" checked={!!draft.ship_to} onChange={e=>change('ship_to',e.target.checked?{street:'',postal:'',city:'',country:'FR'}:undefined)}/>Livraison à une autre adresse</label>
        {draft.ship_to&&<div className="bill-settings-grid">{[['street','Rue de livraison'],['postal','Code postal de livraison'],['city','Ville de livraison'],['country','Pays de livraison (code ISO)']].map(([key,label])=>
          <Field key={key} label={label} maxLength={key==='country'?2:250} value={draft.ship_to[key]}
            onChange={v=>setDraft(d=>({...d,ship_to:{...d.ship_to,[key]:key==='country'?v.toUpperCase():v}}))}/>)}</div>}
      </>}
      {draft.billing_email&&<p>Adresse e-mail spécifique enregistrée sur ce brouillon : {draft.billing_email}</p>}
    </details>
    <details className="bill-card"><summary>Conditions de règlement et mentions</summary>
      <p>Les valeurs du client ou de tes paramètres sont reprises automatiquement. Tu peux les adapter à cette facture.</p>
      {[['terms','Conditions de règlement'],...clauses].filter(([key])=>key!=='recovery_notice'||client?.category!=='individual').map(([key,label])=><div key={key}>
        <Field label={label} multiline value={draft[key]??defaults[key]} onChange={v=>change(key,v)}
          onBlur={()=>{if(draft[key]!=null&&!draft[key].trim())change(key,undefined);}}/>
        {draft[key]?.trim()&&<button type="button" onClick={()=>change(key,undefined)}>Reprendre la valeur par défaut · {label}</button>}
      </div>)}
    </details>
    <section><h3>Lignes de facture</h3>
      {existing?.status==='draft'&&existing.content?.lines?.some(l=>!l.service_dates)&&<p className="bill-help">Ce brouillon utilisait une date commune. Vérifie les dates reprises sur chaque ligne.</p>}{draft.lines.map((l,i)=><fieldset key={keys[i]} className="bill-line"><legend>Ligne {i+1}</legend>
      <Field label="Nature de la ligne" value={l.nature||'service'} options={[[ 'service','Prestation de services'],['goods','Vente de produit']]}
        onChange={v=>{
        const clearDates=copiedDates[keys[i]]&&v!==l.nature;
        if(clearDates)setCopiedDates(old=>({...old,[keys[i]]:false}));
        lineChange(i,{...(clearDates?{period_start:undefined,service_dates:['']}:{}),nature:v,unit:v==='goods'?'pièce':(l.unit==='pièce'?'prestation':l.unit),
          ...(v==='goods'&&l.regime==='training_exempt'?{regime:'standard',vat_rate:'20'}:{})});}}/>
      <Field label="Désignation" maxLength={1000} value={l.label} onChange={v=>lineChange(i,{label:v})}/>
      {copiedDates[keys[i]]&&<p className="bill-copied" role="status">Dates reprises à l’ajout de la ligne. Tu peux les modifier ici.</p>}
      {!linked.some(m=>m.line_number===i+1)&&l.service_dates.length===1&&!l.service_dates[0]&&l.period_start===undefined&&
        dateSources.some(s=>s.index!==i&&s.nature===(l.nature||'service'))&&
        <div className="bill-date-choice"><Field label="Reprendre les dates d’une autre ligne" value=""
          options={[[ '', 'Choisir une ligne ou saisir les dates ci-dessous'],...dateSources.filter(s=>s.index!==i&&s.nature===(l.nature||'service')).map(s=>[String(s.index),s.label])]}
          onChange={v=>{
            const source=dateSources.find(s=>v!==''&&String(s.index)===v);
            if(source){lineChange(i,source.dates);setCopiedDates(old=>({...old,[keys[i]]:true}));}
          }}/></div>}
      <LineIntervention line={l} onChange={patch=>{
        if('service_dates' in patch||'period_start' in patch)setCopiedDates(old=>({...old,[keys[i]]:false}));
        lineChange(i,patch);
      }}/>
      <div className="bill-grid">{[['quantity','Quantité'],['unit','Unité'],['unit_price','Prix unitaire HT (€)'],['discount_pct','Remise (%)']].map(([key,label])=>
        <Field key={key} label={label} value={l[key]} type={key==='unit'?'text':'number'} step="any" min={key==='unit'?undefined:0} onChange={v=>lineChange(i,{[key]:v})}/>)}
        <Field label="Régime TVA" value={l.regime} options={Object.entries(regimes).filter(([r])=>l.nature!=='goods'||r!=='training_exempt')} onChange={v=>lineChange(i,{regime:v,vat_rate:v==='standard'?'20':'0'})}/>
        <Field label="TVA (%)" value={l.vat_rate} type="number" step=".01" disabled={l.regime!=='standard'} onChange={v=>lineChange(i,{vat_rate:v})}/>
      </div>
      <div className="line-note"><Field label="Précision visible sur la facture (facultatif)" multiline rows={2}
        placeholder="Ex. Aller-retour de 40 km, péages compris" maxLength={500}
        value={l.line_note} onChange={v=>lineChange(i,{line_note:v||undefined})}/>
        {l.line_note&&<small>{durablePilot?'Précision de ligne':'Visible par le client'} · {l.line_note.length}/500</small>}
      </div>
      <button className="bill-remove-line" type="button" onClick={()=>removeLine(i)}>
        {linked.some(m=>m.line_number===i+1)?'Retirer ligne et session':'Supprimer la ligne'}
      </button></fieldset>)}
      <button type="button" onClick={()=>addLine()}>Ajouter une ligne ou des frais</button></section>
    {!durablePilot&&['invoice','correction'].includes(kind)&&data.deposits.filter(d=>d.customer_id===customer).map(d=><label key={d.id} className="bill-check">
      <input type="checkbox" checked={(draft.deposits||[]).includes(d.id)} onChange={e=>change('deposits',e.target.checked?[...(draft.deposits||[]),d.id]:(draft.deposits||[]).filter(i=>i!==d.id))}/>
      Déduire l’acompte {d.number} · {money(d.gross)}</label>)}
    <div className="bill-block-title">{durablePilot?<h3>Bon de commande et mentions</h3>:<>
      <h3>Précisions imprimées</h3><BillingHelp label="Précisions imprimées">Si ton client a établi un bon de commande, reporte son numéro ici. La mention libre est facultative et s’imprime en bas du document.</BillingHelp>
    </>}</div>
    <label className="bill-check"><input type="checkbox" checked={!!draft.requires_order}
      onChange={e=>change('requires_order',e.target.checked)}/>Le client a établi un bon de commande</label>
    {draft.lines.some(l=>l.nature!=='goods')&&<label className="bill-check"><input type="checkbox" checked={!!draft.requires_nda}
      onChange={e=>change('requires_nda',e.target.checked)}/>Cette facture doit porter ma déclaration d’activité de formation</label>}
    <div className="bill-grid"><Field label="Référence client ou bon de commande" placeholder="Ex. BC-2026-014" value={draft.reference} onChange={v=>change('reference',v)}/>
      <Field label={durablePilot?'Mention en bas de facture':'Mention à imprimer en bas de facture'} placeholder="Ex. Formation réalisée sur le site de Lyon" multiline value={draft.notes} onChange={v=>change('notes',v)}/></div>
    </section>
    {!durablePilot&&<details className="bill-card bill-routing"><summary>Cas particulier · validation par un tiers</summary>
      <p className="bill-help">Si l’OF te commande la formation et te règle, il reçoit ta facture directement. Modifie ce réglage uniquement si ton contrat désigne un autre intervenant pour valider la demande de paiement.</p>
      <Field label="Circuit de validation" value={validation}
        options={[...(!validation?[['','Choisir le circuit prévu par le contrat']]:[]),['ordinary','Envoi au client'],['subcontract','Validation par le titulaire du marché'],['joint','Validation par le mandataire du groupement']]}
        onChange={v=>setDraft(d=>({...d,framework_profile:v,special_validation:v!=='ordinary',service_framework:d.framework_label?'other':v}))}/>
      {draft.framework_label&&<p>Libellé conservé sur ce brouillon · {draft.framework_label}</p>}
    </details>}</fieldset>{op.feedback}
    {durablePilot&&write&&!op.busy&&(changed?<p role="status">Modifications non enregistrées.</p>:
      (saved||revision>existing?.revision)&&<p role="status">Brouillon enregistré.</p>)}
    {unresolved&&<p className="bill-error">Vérifie les liens dans « Missions à facturer » avant d’enregistrer{!durablePilot&&' ou d’émettre'}.</p>}
    {choosingClient?<p className="bill-help" role="status">Choisis le nouveau client ou conserve {client?.legal_name} pour continuer.</p>:
      durablePilot?null:example?<p className="bill-help" role="status">Exemple public · Tu peux enregistrer un brouillon. L’émission est désactivée.</p>:
      verifying&&<p className="bill-help" role="status">{lookup.result?.failed?'Relis l’annuaire avant l’émission. Tu peux enregistrer le brouillon.':'Vérification du destinataire en cours…'}</p>}
    <div className="bill-tools bill-confirm-actions"><button type="button" disabled={op.busy} onClick={cancelEdit}>{durablePilot&&!changed?'Retour aux factures':'Annuler'}</button>
      {!durablePilot&&<button type="button" disabled={op.busy||choosingClient} onClick={()=>{if(!pendingSessions())op.run(showPreview);}}>Prévisualiser</button>}
      {write&&<button className={durablePilot?'bill-primary':undefined} type="submit" disabled={op.busy||choosingClient||unresolved}>Enregistrer le brouillon</button>}
      {write&&!durablePilot&&<button className="bill-primary" type="button" disabled={op.busy||reviewBlocked} onClick={()=>{if(!pendingSessions())op.run(checkForIssue);}}>Vérifier avant émission</button>}
    </div>
    {write&&existing?.status==='draft'&&<div className="bill-tools">{removing?<><span>{durablePilot?
      'Retirer ce brouillon de la liste ? Ses missions seront libérées. Le brouillon restera conservé avec sa date de retrait.':
      'Supprimer ce brouillon ?'}</span>
      <button type="button" className="bill-danger" disabled={op.busy} onClick={()=>op.run(async()=>{
        await command('discard_draft',{p_entity:entity,p_document:id,p_revision:revision});await reload();back();
      })}>{durablePilot?'Confirmer le retrait':'Confirmer la suppression'}</button><button type="button" onClick={()=>setRemoving(false)}>Conserver le brouillon</button></>:
      <button type="button" className="bill-danger" onClick={()=>setRemoving(true)}>{durablePilot?'Retirer le brouillon':'Supprimer le brouillon'}</button>}</div>}
    {cancel&&<section className="bill-card" role="group" aria-label="Annuler les modifications"><p>Quitter et abandonner les modifications non enregistrées ?</p>
      <button type="button" onClick={()=>setCancel(false)}>Continuer la saisie</button><button type="button" onClick={leave}>Quitter sans enregistrer</button></section>}
    {!durablePilot&&review&&!reviewBlocked&&<IssueReview panel={panel} series={review.series}
      kind={kind} due={due} gross={review.gross} recipientLabel={addressLabel(route?.address||confirmedEndpoint)}
      client={client} printedName={draft.buyer_name?.trim()} endpoint={route?.address||confirmedEndpoint} issues={review.items} stale={review.signature!==signature}
      owner={owner} busy={op.busy} onFix={correct} onCheck={()=>{if(!pendingSessions())op.run(checkForIssue);}}
      onClose={()=>setReview(null)} onConfirm={()=>op.run(issue)}/>}
  </form>
  {live&&(!revision||changed?<small>Enregistre le brouillon pour le vérifier avant émission.</small>:
    !op.busy&&!cancel&&!removing&&!choosingClient&&!unresolved&&
      <LiveReview key={revision} entity={entity} invoice={id} revision={revision}
        beforeReview={()=>{
          if(pendingSessions())return false;
          if(!client)throw Error('Choisis le client puis enregistre ton brouillon.');
          checkLineDates();
          return true;
        }}
        afterIssue={result=>{formSaved(form.current);return afterIssue(result);}}/>)}
  </>;
}

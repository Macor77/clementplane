import { useCallback,useEffect,useId,useRef,useState } from 'react';
import {focusBillingField} from './invoiceReviewFields';
import InvoiceIdentity from './InvoiceIdentity';
import {useLocation} from 'react-router-dom';
import { durablePilot } from './config';
import BankSettings from './BankSettings';
import SeriesSetup from './SeriesSetup';
import FixtureConnection from './FixtureConnection';
import {newCustomerHelp} from './superPdpHelp';
import {isExample} from '../../services/billing/directory-view.mjs';
import {recipientHint} from '../../services/billing/recipient-hint.mjs';
import CustomerContacts from './CustomerContacts';
import RecipientDirectory from './RecipientDirectory';
import {initialPaymentFields,missingPaymentFields} from './paymentDefaults';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { formSaved,regimes,readSeries } from './client';
import {displayDate} from '../../services/billing/display.mjs';

function SeriesDetails({entity}){
  const [series,setSeries]=useState(null),[attempt,retry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    readSeries(entity,controller.signal).then(result=>{
      if(!controller.signal.aborted)setSeries(result);
    }).catch(()=>{/* The settings panel was closed. */});
    return ()=>controller.abort();
  },[entity,attempt]);
  return <section className="bill-series" aria-label="Numérotation des factures">
    <h4>Numérotation des factures</h4>
    {!series?<p role="status">Vérification en cours…</p>:series.problem?
      <><p role="status">{series.problem}</p>
        <button type="button" onClick={()=>{setSeries(null);retry(n=>n+1);}}>Vérifier à nouveau</button></>:
      <><dl>
        <div><dt>Dernier numéro utilisé</dt><dd>{series.last?
          <>{series.last} <small>du {displayDate(series.date)}</small></>:'Aucun'}</dd></div>
        <div><dt>Prochain numéro prévu</dt><dd>{series.next}</dd></div>
      </dl><p>Les factures et les avoirs se suivent dans la même série. Un brouillon ne réserve aucun numéro.</p></>}
  </section>;
}

function RecipientStatus({customer,editing=false}){
  if(isExample(customer))return <small className="bill-recipient">Exemple public · Consultation et brouillons uniquement.</small>;
  const hint=recipientHint(customer);
  if(!hint)return null;
  if(!editing)return <small className="bill-recipient" data-attention={hint.attention||undefined}>{hint.label}</small>;
  return <div className="bill-help">
    <strong>Où ira la facture ?</strong>
    <p>{newCustomerHelp}</p>
    <p className="bill-recipient" data-attention={hint.attention||undefined} role="status">{hint.detail}</p>
    <small>En simulation, l’annuaire réel n’est pas consulté. Tu peux enregistrer la fiche et la compléter plus tard.</small>
  </div>;
}

function delayLabel(days){
  if(days===''||days==null||!Number.isInteger(Number(days))||Number(days)<0||Number(days)>120)return 'Délai à renseigner';
  return Number(days)===0?(durablePilot?'Règlement immédiat (0 jour)':'Échéance le jour de l’émission (0 jour)'):
    'Échéance à '+Number(days)+(Number(days)===1?' jour':' jours');
}

function normalizeIdentifier(key,value){
  if(!durablePilot)return value;
  if(key==='siren')return value.replace(/\s/g,'');
  if(key==='vat_number')return value.replace(/\s/g,'').toUpperCase();
  if(key==='routing_address')return value.trim().replace(/^(?:[0-9]\s*){9}/,digits=>digits.replace(/\s/g,''));
  return value;
}

function endpointProblem({siren,routing_address:address}){
  if(!durablePilot||!address)return '';
  if(!/^\d{9}$/.test(siren))return 'Renseigne les 9 chiffres du SIREN pour vérifier cette adresse.';
  if(!address.startsWith(siren))return 'L’adresse de facturation électronique doit commencer par le SIREN indiqué, sans préfixe.';
  if(!/^\d{9}(?:_[A-Za-z0-9_]{1,100})?$/.test(address)||/_replyto$/i.test(address))
    return 'Vérifie le code du service. Après le SIREN, seuls un tiret bas et un code de réception sont acceptés.';
  return '';
}

export function PartyForm({row,settings,entity,command,reload,done,defaults,initialName,contact,correction,onDirty}) {
  const [values,set]=useState(()=>({
    ...(settings?{print_identity:row?.print_identity||{}}:{contacts:row?.contacts||[]}),
    id:row?.id||crypto.randomUUID(),revision:row?.revision||0,name:row?.legal_name||contact?.organization_name||initialName||'',address:row?.address||'',
    email:row?.billing_email??contact?.email??'',siren:normalizeIdentifier('siren',row?.siren||''),
    vat_number:normalizeIdentifier('vat_number',row?.vat_number||''),country:row?.country||'FR',
    routing_address:normalizeIdentifier('routing_address',row?.routing_address||''),
    reform_group:row?.reform_group||'unknown',tax_basis:row?.tax_basis||'unknown',french_services:!!row?.french_services,
    training_certificate:!!row?.training_certificate,foreign_french_vat:!!row?.foreign_french_vat,fiscal_verified:!!row?.fiscal_verified,email_consent:!!row?.email_consent,
    category:row?.category||'business',regime:row?.tax_regime||'standard',notices:row?.notices||'',
    ...initialPaymentFields(row,settings),
  }));
  const location=useLocation();
  const delayHint=useId(),termsHint=useId(),routingHint=useId();
  const routingError=endpointProblem(values);
  const [tab,setTab]=useState(correction?.tab||(!durablePilot&&settings&&location.hash==='#transmission'?'delivery':'identity')),[uploading,setUploading]=useState(false),op=useOperation(settings&&'Vérifie tes paramètres puis clique sur « Enregistrer ».');
  const form=useRef(null);
  const changes=useRef(0);
  function edited(){
    changes.current+=1;
    onDirty?.(true);
  }
  const addressEdited=useRef(false);
  const fillSingle=useCallback((siren,address)=>{
    if(addressEdited.current)return;
    set(old=>old.siren===siren&&old.country==='FR'&&old.category==='business'&&!old.routing_address
      ?{...old,routing_address:address}:old);
  },[]);
  useEffect(()=>{if(correction)focusBillingField(form.current,correction);},[correction]);
  function changeField(key,input){
    const value=normalizeIdentifier(key,input);
    if(values[key]!==value)edited();
    const differentBuyer=!settings&&['siren','category','country'].includes(key)&&values[key]!==value;
    if(differentBuyer)addressEdited.current=false;
    if(key==='routing_address')addressEdited.current=true;
    set(previous=>({...previous,[key]:value,...(key==='email'?{email_consent:false}:{}),
      ...(differentBuyer?{routing_address:'',fiscal_verified:false}:{})}));
  }
  const field=(key,label,props={})=><Field data-field={key} label={label} value={values[key]}
    onChange={v=>changeField(key,v)} {...props}/>;
  const check=(key,label)=><label className="bill-check"><input data-field={key} type="checkbox" checked={values[key]}
    onChange={e=>{edited();const checked=e.target.checked;set(previous=>({...previous,[key]:checked}));}}/>{label}</label>;
  const panels=[['identity','Identité'],['document',durablePilot?'Mentions':'Facture et logo'],['tax','TVA'],['payment','Règlement']];
  if(!durablePilot)panels.push(['delivery','Transmission']);
  function section(id,title,contents) {
    return <section data-settings-panel={id} hidden={settings&&tab!==id} className="bill-setting-section">
      <h3>{title}</h3><div className="bill-settings-grid">{contents}</div></section>;
  }
  const customDelay=!settings&&values.days!=='';
  const customTerms=!settings&&!!values.terms.trim();
  const delaySummary=delayLabel(customDelay||settings?values.days:defaults?.terms_days);
  const canComplete=settings&&Object.keys(missingPaymentFields(values)).length>0;
  function completePaymentFields(){
    edited();
    set(previous=>({...previous,...missingPaymentFields(previous)}));
  }
  const terms=<>
    <div>
      {field('days','Délai de règlement (jours)',{type:'number',min:0,max:120,required:settings,'aria-describedby':delayHint,
        placeholder:settings?undefined:'Par défaut · '+defaults?.terms_days+' j'})}
      <small id={delayHint}>{settings?'Le délai court à partir de l’émission. Indique 0 pour un règlement immédiat. Le délai de la fiche client reste prioritaire.':
        <>Laisse vide pour suivre tes paramètres ({defaults?.terms_days} j). {durablePilot?'Indique 0 pour un règlement immédiat.':'Un délai de 0 jour fixe l’échéance au jour de l’émission.'}</>}</small>
    </div>
    <div>
      {field('terms',settings?'Conditions de règlement par défaut':'Conditions propres au client',{multiline:true,rows:settings?4:3,required:settings,
        'aria-describedby':termsHint,placeholder:defaults?.default_terms})}
      <small id={termsHint}>{durablePilot?'Ce texte est repris dans tes brouillons.':'Ce texte figure sur le PDF.'} Modifier le délai ne le réécrit pas.{!settings&&!customTerms?' Le texte de tes paramètres sera repris.':''}</small>
    </div>
    {!settings&&(customDelay||customTerms)&&<div className="bill-help">
      <button type="button" disabled={op.busy} onClick={()=>set(v=>({...v,days:'',terms:''}))}>
        Reprendre mon délai et mon texte par défaut
      </button>
    </div>}
    {(settings||values.category!=='individual')&&field('recovery_notice','Indemnité de recouvrement',{multiline:true,rows:settings?4:3,placeholder:defaults?.recovery_notice})}
    {field('penalty_notice','Pénalités de retard',{multiline:true,rows:settings?5:3,placeholder:defaults?.penalty_notice})}
    {field('discount_notice','Conditions d’escompte',{multiline:true,placeholder:defaults?.discount_notice})}
  </>;
  const timing=field('tax_basis','Quand déclares-tu la TVA sur tes services taxables ?', {options:[
    ['unknown','À vérifier avec mon comptable'],['cash','À réception du paiement (encaissements)'],['debits','À la facturation (option pour les débits)']]});
  return <><form ref={form} className="bill-card" noValidate onSubmit={e=>{e.preventDefault();const node=e.currentTarget;
    const invalid=Array.from(node.elements).find(el=>el.willValidate&&!el.validity.valid);
    if(invalid){if(settings)setTab(invalid.closest('[data-settings-panel]')?.dataset.settingsPanel||'identity');
      requestAnimationFrame(()=>invalid.reportValidity());return;}
    if(routingError){
      if(settings)setTab('identity');
      requestAnimationFrame(()=>node.querySelector('[data-field="routing_address"]')?.focus());
      return;
    }
    op.run(async()=>{
      const version=changes.current;
      const payload=!settings&&!customTerms?{...values,terms:''}:values;
      if(!durablePilot&&contact)await command('save_contact_customer',{p_entity:entity,p_contact:contact.contact_id,p_data:payload});
      else await command('record_action',{p_entity:entity,p_document:null,p_kind:settings?'settings':'customer',p_data:payload});
      formSaved(node);if(settings)set(previous=>({...previous,revision:(Number(values.revision)+1)}));await reload();
      if(version===changes.current)onDirty?.(false);
      done({id:values.id,terms_days:values.days===''?null:Number(values.days)});
    },'Informations enregistrées.');}}>
    <h2>{settings?'Paramètres de facturation':row?'Modifier le client':'Nouveau client'}</h2>
    {correction&&<p className="bill-help">Après l’enregistrement, tu retrouveras ta facture en cours de saisie.</p>}
    {settings&&<div className="bill-sections" role="group" aria-label="Rubriques des paramètres">{panels.map(([id,label])=>
      <button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>}
    {settings&&values.revision===0&&<p className="bill-help">
      L’onglet <strong>Règlement</strong> est prérempli pour tes clients professionnels. Vérifie que le délai et les mentions correspondent à tes conditions de vente avant d’enregistrer.
    </p>}
    {section('identity',settings?'Entreprise émettrice':'Coordonnées de facturation',<>
      {field('name','Dénomination ou nom professionnel',{required:true})}
      {field('siren','SIREN',{pattern:'[0-9]{9}',readOnly:settings,inputMode:'numeric'})}
      {field('address','Adresse de facturation',{required:true,multiline:true})}
      {!settings&&field('email','E-mail de facturation',{type:'email',required:true})}
      {!settings&&field('country','Pays (code ISO)',{pattern:'[A-Z]{2}',required:true})}
      {!settings&&field('category','Type de client',{options:[['business','Entreprise'],['public','Secteur public'],['individual','Particulier']]})}
      {field('vat_number','Numéro de TVA intracommunautaire')}
      {durablePilot&&<>
        {field('routing_address','Adresse de facturation électronique',{
          'aria-invalid':!!routingError,'aria-describedby':routingHint,
        })}
        <p id={routingHint} className={routingError?'bill-help bill-error':'bill-help'} aria-live="polite">
          {routingError||<>{settings?'Indique l’adresse de ton entreprise.':'Renseigne l’adresse indiquée par ton client pour son service de facturation.'} Elle commence par le SIREN, éventuellement suivi d’un tiret bas et du code du service. Ce champ ne déclenche aucun envoi.</>}
        </p>
        {settings?<>{field('reform_group','Catégorie de l’entreprise',{options:[['unknown','À vérifier'],['sme_micro','Microentreprise ou PME'],['large_eti','ETI ou grande entreprise']]})}
          {check('french_services','Prestations de services en France')}</>:
          check('fiscal_verified','Informations fiscales du client vérifiées')}
      </>}
      {!settings&&row&&(row.siren!==values.siren||row.country!==values.country||row.category!==values.category)&&
        <p className="bill-help">L’identité ou le type du client a changé. Vérifie de nouveau son adresse électronique et sa situation fiscale avant d’enregistrer.</p>}
      {!durablePilot&&!settings&&<RecipientDirectory entity={entity} customer={values} onSingle={fillSingle} busy={op.busy}/>}
      {!durablePilot&&settings&&!correction&&tab==='identity'&&<SeriesDetails key={entity} entity={entity}/>}
    </>)}
    {settings&&section('document',durablePilot?'Mentions de l’entreprise':'Identité imprimée sur les factures',<InvoiceIdentity value={values.print_identity}
      onProcessing={setUploading} onChange={patch=>{edited();set(previous=>({...previous,print_identity:{...previous.print_identity,...patch}}));}}/> )}
    {!settings&&<CustomerContacts contacts={values.contacts} onChange={contacts=>set(v=>({...v,contacts}))}/>}
    {settings&&section('tax','Situation au regard de la TVA',<>
      {field('regime','Régime de TVA proposé',{options:Object.entries(regimes)})}
      {values.regime==='standard'?timing:<p className="bill-help"><strong>TVA non collectée sur les opérations concernées.</strong> {values.regime==='franchise'?'Tu as choisi la franchise en base.':'L’exonération concerne les formations éligibles. Un produit vendu séparément conserve son propre régime.'}</p>}
      {values.regime!=='standard'&&<details><summary>Si je facture aussi des services taxables</summary>{timing}</details>}
      {values.regime==='training_exempt'&&check('training_certificate','Je dispose de l’attestation d’exonération pour la formation professionnelle')}
      {values.regime!=='training_exempt'&&<details><summary>Formations professionnelles exonérées</summary>{check('training_certificate','Je dispose de l’attestation d’exonération pour la formation professionnelle')}</details>}
    </>)}
    {settings?section('payment','Conditions de règlement par défaut',<>
      {terms}
      {canComplete&&<div className="bill-help">
        <button type="button" disabled={op.busy} onClick={completePaymentFields}>Compléter les champs vides</button>
        <p>Seuls les champs de règlement vides seront complétés. Tu pourras modifier chaque proposition.</p>
      </div>}
      {field('notices','Autres mentions légales',{multiline:true})}
    </>):
      <details className="bill-card"><summary>Règlement et mentions propres à ce client
        <small aria-live="polite">{delaySummary} · {customDelay?'Délai du client':'Mes paramètres'}</small></summary>
      <p>Chaque champ vide reprend la valeur de tes paramètres.</p><div className="bill-settings-grid">{terms}</div></details>}
    {!durablePilot&&(settings?section('delivery','Facturation électronique',<>
      {field('routing_address','Adresse de facturation électronique')}
      {field('reform_group','Catégorie de l’entreprise',{options:[['unknown','À vérifier'],['sme_micro','PME ou microentreprise'],['large_eti','Grande entreprise ou ETI']]})}
      {check('french_services','Mon activité est établie en France métropolitaine et ces opérations relèvent de la TVA française')}
    </>):<details className="bill-card"><summary>Transmission des factures</summary><div className="bill-settings-grid">
      <RecipientStatus customer={values} editing/>
      {field('routing_address','Adresse de facturation électronique')}
      {check('fiscal_verified','J’ai vérifié la situation fiscale de ce client pour ces opérations')}
      {values.country!=='FR'&&check('foreign_french_vat','Service international relevant de la TVA française, hors autoliquidation et régime particulier')}
      {check('email_consent','Le client accepte les factures PDF à cette adresse e-mail')}
      <p className="bill-help">Facultatif pour enregistrer la fiche. Cette préférence sert uniquement lorsqu’un envoi direct par e-mail est autorisé.</p>
    </div></details>)}
    {op.feedback}<div className="bill-tools"><button className="bill-primary" disabled={op.busy||uploading}>Enregistrer</button>
    {(!settings||correction)&&<button type="button" onClick={()=>done()}>{correction?'Revenir à la facture':'Annuler'}</button>}</div>
  </form>{op.verification}{!durablePilot&&settings&&tab==='delivery'&&<FixtureConnection key={entity} entity={entity} company={row}/>}{!durablePilot&&settings&&tab==='payment'&&<BankSettings entity={entity} command={command}/>}</>;
}

export default function Parties({data,entity,command,reload,settings=false,owner,write=true,contactId,customerId}) {
  const [settingsDirty,setSettingsDirty]=useState(false);
  const [editing,setEditing]=useState(null),[linkedChoice,setLinkedChoice]=useState('');
  const context=editing??(contactId?'contact/'+contactId:customerId||'');
  if(settings)return owner?<><PartyForm row={data.settings} onDirty={setSettingsDirty} settings entity={entity} command={command} reload={reload} done={()=>{}}/>
    {durablePilot&&<SeriesSetup key={entity+'/'+data.settings.revision} entity={entity} reload={reload} settingsDirty={settingsDirty} company={data.settings} live={data.live===true}/>}</>:
    <section className="bill-card"><h3>{data.settings.legal_name}</h3><p>{data.settings.address}</p></section>;
  const contact=!durablePilot&&context.startsWith('contact/')?data.directory.find(c=>c.contact_id===context.slice(8)):null;
  if(context.startsWith('contact/')&&!contact)return <p>Ce contact est indisponible pour cet émetteur.</p>;
  const row=data.customers.find(c=>c.id===(contact?.customer_id||linkedChoice||context));
  if(durablePilot&&context&&context!=='new'&&!row)return <section className="bill-card">
    <p role="alert">Fiche client introuvable.</p><button type="button" onClick={()=>setEditing('')}>Voir mes clients</button></section>;
  const free=data.customers.filter(c=>!c.directory_contact_id);
  if(context&&write)return <>{contact&&!contact.customer_id&&free.length>0&&<Field label="Associer une fiche de facturation existante"
    value={linkedChoice} onChange={setLinkedChoice} options={[[ '', 'Créer sa fiche de facturation'],...free.map(c=>[c.id,c.legal_name])]}/>}
    <PartyForm key={context+(row?.id||'')} row={row} contact={contact} defaults={data.settings} entity={entity} command={command} reload={reload}
      done={()=>{setEditing('');setLinkedChoice('');}}/></>;
  return <><h2>Clients et contacts</h2>{write&&<button className="bill-primary" onClick={()=>setEditing('new')}>Nouveau client</button>}
    {durablePilot&&!data.customers.length&&<p className="bill-help">Ajoute un client ici ou depuis un nouveau brouillon. Sa fiche sera disponible pour les prochaines prestations.</p>}
    {!durablePilot&&data.directory.filter(c=>!c.customer_id).map(c=><article className="bill-card bill-row" key={c.contact_id}><div><strong>{c.organization_name}</strong><p>{c.email}</p></div>
      {write&&<button onClick={()=>setEditing('contact/'+c.contact_id)}>Compléter la facturation</button>}</article>)}
    {data.customers.map(c=><article className="bill-card bill-row" key={c.id}><div><strong>{c.legal_name}</strong><p>{c.billing_email||c.address}</p>
      <small>{delayLabel(c.terms_days??data.settings.terms_days)} · {c.terms_days!=null?'Délai du client':'Mes paramètres'}</small>
      {!durablePilot&&<RecipientStatus customer={c}/>}</div>
      {write&&<button onClick={()=>setEditing(c.id)}>Modifier</button>}</article>)}</>;
}

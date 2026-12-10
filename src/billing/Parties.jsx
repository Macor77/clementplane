import { useState } from 'react';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { formSaved,regimes } from './client';

export function PartyForm({row,settings,entity,command,reload,done,defaults,initialName}) {
  const [values,set]=useState(()=>({
    id:row?.id||crypto.randomUUID(),revision:row?.revision||0,name:row?.legal_name||initialName||'',address:row?.address||'',
    email:row?.billing_email||'',siren:row?.siren||'',vat_number:row?.vat_number||'',country:row?.country||'FR',
    routing_address:row?.routing_address||'',recovery_notice:row?.recovery_notice||'',penalty_notice:row?.penalty_notice||'',discount_notice:row?.discount_notice||'',
    reform_group:row?.reform_group||'unknown',tax_basis:row?.tax_basis||'unknown',french_services:!!row?.french_services,
    training_certificate:!!row?.training_certificate,foreign_french_vat:!!row?.foreign_french_vat,fiscal_verified:!!row?.fiscal_verified,email_consent:!!row?.email_consent,
    category:row?.category||'business',terms:(settings?row?.default_terms:row?.payment_terms)||'',
    days:row?.terms_days??'',regime:row?.tax_regime||'standard',notices:row?.notices||'',
  }));
  const op=useOperation();
  const field=(key,label,props={})=><Field label={label} value={values[key]} onChange={v=>set(s=>({...s,[key]:v}))} {...props}/>;
  const check=(key,label)=><label className="bill-check"><input type="checkbox" checked={values[key]}
    onChange={e=>set(s=>({...s,[key]:e.target.checked}))}/>{label}</label>;
  return <form className="bill-card" onSubmit={e=>{e.preventDefault();const node=e.currentTarget;op.run(async()=>{
    await command('record_action',{p_entity:entity,p_document:null,p_kind:settings?'settings':'customer',p_data:values});
    formSaved(node);await reload();done({id:values.id,terms_days:values.days===''?null:Number(values.days)});
  },'Informations enregistrées.');}}>
    <h3>{settings?'Entreprise émettrice':row?'Modifier le client':'Nouveau client'}</h3>
    <div className="bill-grid">{field('name','Dénomination ou nom professionnel',{required:true})}
      {field('address','Adresse de facturation',{required:true,multiline:true})}
      {field('siren','SIREN',{pattern:'[0-9]{9}',readOnly:settings})}
      {field('vat_number','Numéro de TVA intracommunautaire')}
      {field('routing_address','Adresse de facturation électronique vérifiée (schéma 0225)')}
      {settings?<>{field('regime','Régime de TVA proposé',{options:Object.entries(regimes)})}
        {field('reform_group','Catégorie de l’entreprise pour la réforme',{options:[['unknown','À qualifier'],['sme_micro','PME ou microentreprise'],['large_eti','Grande entreprise ou ETI']]})}
        {field('tax_basis','Exigibilité de la TVA sur les services',{options:[['unknown','À qualifier'],['cash','Sur les encaissements'],['debits','Option sur les débits']]})}
        {check('french_services','Établissement en France métropolitaine, prestations de services ordinaires du périmètre de recette')}
        {check('training_certificate','Attestation d’exonération de formation professionnelle vérifiée')}
        {field('notices','Mentions légales, pénalités et indemnité de recouvrement',{multiline:true})}</>:
        <>{field('email','E-mail de facturation',{type:'email'})}{field('country','Pays (code ISO)',{pattern:'[A-Z]{2}',required:true})}
          {check('fiscal_verified','Qualité du client et établissement fiscal vérifiés pour ces prestations')}
          {values.country!=='FR'&&check('foreign_french_vat','Service international qualifié comme soumis à la TVA française sans autoliquidation, hors régime particulier')}
          {check('email_consent','Accord du client pour recevoir ses factures à cette adresse e-mail')}
          {field('category','Type de client',{options:[['business','Entreprise'],['public','Secteur public'],['individual','Particulier']]})}</>}
    </div>
    <details className="bill-card" open={settings||undefined}><summary>{settings?'Règlement et mentions par défaut':'Règlement et mentions propres à ce client'}</summary>
      {!settings&&<p>Les champs laissés vides reprennent les paramètres de l’entreprise.</p>}
      <div className="bill-grid">
        {field('days','Délai de règlement (jours)',{type:'number',min:0,max:120,required:settings,placeholder:defaults?.terms_days})}
        {field('terms',settings?'Conditions de règlement par défaut':'Conditions propres au client',{multiline:true,required:settings,placeholder:defaults?.default_terms})}
        {(settings||values.category!=='individual')&&field('recovery_notice','Indemnité de recouvrement',{multiline:true,placeholder:defaults?.recovery_notice})}
        {field('penalty_notice','Pénalités de retard',{multiline:true,placeholder:defaults?.penalty_notice})}
        {field('discount_notice','Conditions d’escompte',{multiline:true,placeholder:defaults?.discount_notice})}
      </div>
    </details>
    {op.feedback}<div className="bill-tools"><button className="bill-primary" disabled={op.busy}>Enregistrer</button>
    {!settings&&<button type="button" onClick={()=>done()}>Annuler</button>}</div>
  </form>;
}

export default function Parties({data,entity,command,reload,settings=false,owner,write=true}) {
  const [editing,setEditing]=useState(null);
  if(settings) return owner?<PartyForm key={data.settings.revision} row={data.settings} settings entity={entity} command={command} reload={reload} done={()=>{}}/>:
    <section className="bill-card"><h3>{data.settings.legal_name}</h3><p>{data.settings.address}</p><p>{data.settings.default_terms}</p></section>;
  if(editing)return <PartyForm key={editing} row={data.customers.find(x=>x.id===editing)} defaults={data.settings} entity={entity} command={command} reload={reload} done={()=>setEditing(null)}/>;
  return <>{write&&<button className="bill-primary" onClick={()=>setEditing('new')}>Nouveau client</button>}
    {data.customers.map(c=><article className="bill-card bill-row" key={c.id}><div><strong>{c.legal_name}</strong><p>{c.billing_email||c.address}</p></div>
      {write&&<button onClick={()=>setEditing(c.id)}>Modifier</button>}</article>)}</>;
}

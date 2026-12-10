import { useState } from 'react';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { formSaved,regimes } from './client';

function PartyForm({row,settings,entity,command,reload,done}) {
  const [values,set]=useState(()=>({
    id:row?.id||crypto.randomUUID(),revision:row?.revision||0,name:row?.legal_name||'',address:row?.address||'',
    email:row?.billing_email||'',siren:row?.siren||'',vat_number:row?.vat_number||'',country:row?.country||'FR',
    category:row?.category||'business',terms:(settings?row?.default_terms:row?.payment_terms)||'',
    days:row?.terms_days??'',regime:row?.tax_regime||'standard',notices:row?.notices||'',
  }));
  const op=useOperation();
  const field=(key,label,props={})=><Field label={label} value={values[key]} onChange={v=>set(s=>({...s,[key]:v}))} {...props}/>;
  return <form className="bill-card" onSubmit={e=>{e.preventDefault();const node=e.currentTarget;op.run(async()=>{
    await command('record_action',{p_entity:entity,p_document:null,p_kind:settings?'settings':'customer',p_data:values});
    formSaved(node);await reload();done();
  },'Informations enregistrées.');}}>
    <h3>{settings?'Entreprise émettrice':row?'Modifier le client':'Nouveau client'}</h3>
    <div className="bill-grid">{field('name','Dénomination ou nom professionnel',{required:true})}
      {field('address','Adresse de facturation',{required:true,multiline:true})}
      {field('siren','SIREN',{pattern:'[0-9]{9}',readOnly:settings})}
      {field('vat_number','Numéro de TVA intracommunautaire')}
      {settings?<>{field('regime','Régime de TVA proposé',{options:Object.entries(regimes)})}
        {field('notices','Mentions légales, pénalités et indemnité de recouvrement',{multiline:true})}</>:
        <>{field('email','E-mail de facturation',{type:'email'})}{field('country','Pays (code ISO)',{pattern:'[A-Z]{2}',required:true})}
          {field('category','Type de client',{options:[['business','Entreprise'],['public','Secteur public'],['individual','Particulier']]})}</>}
      {field('terms',settings?'Conditions de règlement par défaut':'Conditions propres au client',{multiline:true,required:settings})}
      {field('days','Délai de règlement (jours)',{type:'number',min:0,max:120,required:settings})}</div>
    {op.feedback}<div className="bill-tools"><button className="bill-primary" disabled={op.busy}>Enregistrer</button>
    {!settings&&<button type="button" onClick={done}>Annuler</button>}</div>
  </form>;
}

export default function Parties({data,entity,command,reload,settings=false,owner,write=true}) {
  const [editing,setEditing]=useState(null);
  if(settings) return owner?<PartyForm key={data.settings.revision} row={data.settings} settings entity={entity} command={command} reload={reload} done={()=>{}}/>:
    <section className="bill-card"><h3>{data.settings.legal_name}</h3><p>{data.settings.address}</p><p>{data.settings.default_terms}</p></section>;
  if(editing)return <PartyForm key={editing} row={data.customers.find(x=>x.id===editing)} entity={entity} command={command} reload={reload} done={()=>setEditing(null)}/>;
  return <>{write&&<button className="bill-primary" onClick={()=>setEditing('new')}>Nouveau client</button>}
    {data.customers.map(c=><article className="bill-card bill-row" key={c.id}><div><strong>{c.legal_name}</strong><p>{c.billing_email||c.address}</p></div>
      {write&&<button onClick={()=>setEditing(c.id)}>Modifier</button>}</article>)}</>;
}

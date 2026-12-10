import { useRef, useState } from 'react';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { formSaved, kinds, money, regimes, rpc, today } from './client';
import Delivery from './Delivery';
import DocumentPreview from './DocumentPreview';

function newLine(regime,mission) {
  return {label:mission?.title||'',unit:mission?.unit||'prestation',quantity:'1',unit_price:String(mission?.price??''),
    discount_pct:'0',regime,vat_rate:regime==='standard'?'20':'0'};
}
function billingParty(row) {
  return {name:row.legal_name,address:row.address,siren:row.siren,vat_number:row.vat_number,country:row.country};
}
export default function InvoiceEditor({entity,data,document:existing,source,command,reload,openDocument,back,write}) {
  const preferred=source&&data.customers.find(c=>c.legal_name.toLocaleLowerCase('fr')===source.customer_name?.toLocaleLowerCase('fr'));
  const [id]=useState(()=>existing?.id||crypto.randomUUID());
  const [revision,setRevision]=useState(existing?.revision||0);
  const [customer,setCustomer]=useState(existing?.customer_id||preferred?.id||'');
  const [kind,setKind]=useState(existing?.kind||'invoice'),[original,setOriginal]=useState(existing?.original_id||'');
  const setting=data.settings;
  const [draft,setDraft]=useState(()=>existing?.content||{
    lines:[newLine(setting.tax_regime,source)],terms:'',reference:'',notes:'',due_date:today(preferred?.terms_days??setting.terms_days),
    service_framework:source?.origin==='organization'?'subcontract':'ordinary',service_date:source?.day||today(),missions:source?[{origin:source.origin,id:source.mission_id,allocation:'final'}]:[],deposits:[],
  });
  const [keys,setKeys]=useState(()=>draft.lines.map(()=>crypto.randomUUID()));
  const [pick,setPick]=useState(''),[preview,setPreview]=useState(null),[confirm,setConfirm]=useState(false);
  const form=useRef(null), lastSave=useRef(null),op=useOperation();
  const client=data.customers.find(c=>c.id===customer);
  const linked=draft.missions||[];
  const eligible=data.missions.filter(m=>!['external','final'].includes(m.billing_state)&&!linked.some(x=>x.origin===m.origin&&x.id===m.mission_id));
  const originals=data.documents.filter(d=>d.customer_id===customer&&d.status==='issued'&&d.kind!=='credit');
  const change=(key,value)=>setDraft(d=>({...d,[key]:value}));
  function lineChange(index,patch){setDraft(d=>({...d,lines:d.lines.map((l,i)=>i===index?{...l,...patch}:l)}));}
  function addLine(mission){setKeys(k=>[...k,crypto.randomUUID()]);setDraft(d=>({...d,lines:[...d.lines,newLine(setting.tax_regime,mission)]}));}
  async function save(){
    const fingerprint=JSON.stringify([customer,kind,original,draft]);
    if(lastSave.current?.fingerprint===fingerprint)return lastSave.current.result;
    const result=await command('save_draft',{p_entity:entity,p_document:id,p_revision:revision,p_customer:customer||null,
      p_kind:kind,p_original:['credit','correction'].includes(kind)?original||null:null,p_content:draft});
    lastSave.current={fingerprint,result};setRevision(result.revision);formSaved(form.current);return result;
  }
  async function showPreview(){
    if(!client)throw new Error('Choisis le client avant de préparer l’aperçu.');
    const amounts=await rpc('preview_document',{p_entity:entity,p_customer:customer,p_kind:kind,p_original:original||null,p_content:draft});
    setPreview({...draft,kind,seller:billingParty(setting),buyer:{...billingParty(client),name:draft.buyer_name||client.legal_name,address:draft.buyer_address||client.address,email:draft.billing_email||client.billing_email},amounts,
      recovery_notice:draft.recovery_notice||setting.recovery_notice,penalty_notice:draft.penalty_notice||setting.penalty_notice,
      discount_notice:draft.discount_notice||setting.discount_notice,original_number:originals.find(d=>d.id===original)?.number,notices:setting.notices,
      terms:draft.terms||client.payment_terms||setting.default_terms});
  }
  if(preview)return <DocumentPreview snapshot={preview} onClose={()=>setPreview(null)}/>;
  if(existing?.status==='issued')return <><DocumentPreview snapshot={existing.snapshot} onClose={back}/>
    <Delivery entity={entity} documentId={existing.id} command={command} write={write}/></>;
  return <form ref={form} onSubmit={e=>{e.preventDefault();op.run(async()=>{await save();await reload();},'Brouillon enregistré.');}}>
    <div className="bill-tools"><button type="button" onClick={back}>← Factures</button><h2>{revision?'Brouillon':'Nouvelle facture'}</h2></div>
    <fieldset disabled={!write||op.busy} className="bill-fields"><div className="bill-grid">
      <Field label="Client" value={customer} required options={[[ '', 'Choisir un client'],...data.customers.map(c=>[c.id,c.legal_name])]}
        onChange={v=>{setCustomer(v);setOriginal('');setDraft(d=>({...d,deposits:[],due_date:today(data.customers.find(c=>c.id===v)?.terms_days??setting.terms_days)}));}}/>
      <Field label="Type de pièce" value={kind} options={Object.entries(kinds)} onChange={v=>{
        setKind(v);setOriginal('');setDraft(d=>({...d,deposits:[],missions:['credit','correction'].includes(v)?[]:(d.missions||[]).map(x=>({...x,allocation:v==='deposit'?'partial':x.allocation}))}));}}/>
      {['credit','correction'].includes(kind)&&<Field label="Pièce d’origine" value={original} required onChange={setOriginal}
        options={[['','Choisir une pièce émise'],...originals.map(d=>[d.id,d.number])]}/>}
      <Field label="Date de prestation" type="date" value={draft.service_date} onChange={v=>change('service_date',v)}/>
      <Field label="Échéance" type="date" value={draft.due_date} onChange={v=>change('due_date',v)}/>
    </div>
    <details className="bill-card"><summary>Coordonnées propres à cette facture</summary>
      <Field label="Destinataire" placeholder={client?.legal_name} value={draft.buyer_name} onChange={v=>change('buyer_name',v)}/>
      <Field label="Adresse sur la pièce" multiline placeholder={client?.address} value={draft.buyer_address} onChange={v=>change('buyer_address',v)}/>
      <Field label="E-mail destinataire" type="email" placeholder={client?.billing_email} value={draft.billing_email} onChange={v=>change('billing_email',v)}/>
      <Field label="Cadre de prestation" value={draft.service_framework||'ordinary'} onChange={v=>change('service_framework',v)}
        options={[[ 'ordinary','Prestation de services'],['subcontract','Sous-traitance'],['joint','Cotraitance']]}/>
      {[['recovery_notice','Indemnité de recouvrement'],['penalty_notice','Pénalités de retard'],['discount_notice','Conditions d’escompte']].map(([key,label])=>
        <Field key={key} label={label} value={draft[key]} placeholder={setting[key]} onChange={v=>change(key,v)}/>)}
    </details>
    <section><h3>Lignes de facture</h3>{draft.lines.map((l,i)=><fieldset key={keys[i]} className="bill-line"><legend>Ligne {i+1}</legend>
      <Field label="Désignation" value={l.label} onChange={v=>lineChange(i,{label:v})}/>
      <div className="bill-grid">{[['quantity','Quantité'],['unit','Unité'],['unit_price','Prix unitaire HT (€)'],['discount_pct','Remise (%)']].map(([key,label])=>
        <Field key={key} label={label} value={l[key]} type={key==='unit'?'text':'number'} step="any" min={key==='unit'?undefined:0} onChange={v=>lineChange(i,{[key]:v})}/>)}
        <Field label="Régime TVA" value={l.regime} options={Object.entries(regimes)} onChange={v=>lineChange(i,{regime:v,vat_rate:v==='standard'?'20':'0'})}/>
        <Field label="TVA (%)" value={l.vat_rate} type="number" step=".01" disabled={l.regime!=='standard'} onChange={v=>lineChange(i,{vat_rate:v})}/>
      </div><button type="button" onClick={()=>{change('lines',draft.lines.filter((_,n)=>n!==i));setKeys(k=>k.filter((_,n)=>n!==i));}}>Supprimer la ligne</button></fieldset>)}
      <button type="button" onClick={()=>addLine()}>Ajouter une ligne ou des frais</button></section>
    {['invoice','deposit'].includes(kind)&&<section className="bill-card"><h3>Missions facturées</h3>
      {linked.map((x,i)=><div className="bill-row" key={x.origin+x.id}><Field label={data.missions.find(m=>m.mission_id===x.id&&m.origin===x.origin)?.title||'Mission liée'}
        value={x.allocation} options={kind==='deposit'?[['partial','Acompte']]:[['partial','Facturation partielle'],['final','Facturation finale']]}
        onChange={v=>change('missions',linked.map((it,n)=>n===i?{...it,allocation:v}:it))}/><button type="button" onClick={()=>change('missions',linked.filter((_,n)=>n!==i))}>Délier</button></div>)}
      <div className="bill-tools"><Field label="Ajouter une mission" value={pick} options={[['','Choisir une mission'],...eligible.map(m=>[m.origin+'/'+m.mission_id,m.title+' · '+m.customer_name])]} onChange={setPick}/>
        <button type="button" disabled={!pick} onClick={()=>{const m=eligible.find(m=>m.origin+'/'+m.mission_id===pick);if(!m)return;
          change('missions',[...linked,{id:m.mission_id,origin:m.origin,allocation:kind==='deposit'?'partial':'final'}]);addLine(m);setPick('');}}>Ajouter à la facture</button></div>
    </section>}
    {['invoice','correction'].includes(kind)&&data.deposits.filter(d=>d.customer_id===customer).map(d=><label key={d.id} className="bill-check">
      <input type="checkbox" checked={(draft.deposits||[]).includes(d.id)} onChange={e=>change('deposits',e.target.checked?[...(draft.deposits||[]),d.id]:(draft.deposits||[]).filter(i=>i!==d.id))}/>
      Déduire l’acompte {d.number} · {money(d.gross)}</label>)}
    <div className="bill-grid"><Field label="Référence" value={draft.reference} onChange={v=>change('reference',v)}/>
      <Field label="Conditions de règlement" multiline placeholder={client?.payment_terms||setting.default_terms} value={draft.terms} onChange={v=>change('terms',v)}/>
      <Field label="Mentions complémentaires" multiline value={draft.notes} onChange={v=>change('notes',v)}/></div>
    </fieldset>{op.feedback}<div className="bill-tools"><button type="button" disabled={op.busy} onClick={()=>op.run(showPreview)}>Prévisualiser</button>
    {write&&<><button type="submit" disabled={op.busy}>Enregistrer le brouillon</button>
      <button className="bill-primary" type="button" disabled={op.busy} onClick={()=>setConfirm(true)}>Émettre en simulation</button></>}</div>
    {confirm&&<section className="bill-card"><p>Attribuer un numéro et figer cette pièce de test ?</p><div className="bill-tools">
      <button type="button" onClick={()=>setConfirm(false)}>Continuer l’édition</button>
      <button type="button" disabled={op.busy} onClick={()=>op.run(async()=>{const saved=await save();
        await command('issue_simulation',{p_entity:entity,p_document:id,p_revision:saved.revision});await reload();openDocument(id);
      })}>Confirmer l’émission fictive</button></div></section>}
  </form>;
}

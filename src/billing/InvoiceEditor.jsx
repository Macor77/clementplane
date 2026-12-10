import { useRef, useState } from 'react';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { formSaved, kinds, money, regimes, rpc, today } from './client';
import { PartyForm } from './Parties';
import Delivery from './Delivery';
import DocumentPreview from './DocumentPreview';

function newLine(regime,mission) {
  return {label:mission?.title||'',unit:mission?.unit||'prestation',quantity:'1',unit_price:String(mission?.price??''),
    discount_pct:'0',regime,vat_rate:regime==='standard'?'20':'0'};
}
function initialDraft(existing,setting,source,customer) {
  if(existing){
    const saved={...existing.content};
    for(const key of ['terms','recovery_notice','penalty_notice','discount_notice']){
      if(!saved[key])delete saved[key];
    }
    return saved;
  }
  return {
    lines:[newLine(setting.tax_regime,source)],reference:'',notes:'',due_auto:true,
    due_date:today(customer?.terms_days??setting.terms_days),service_framework:source?.origin==='organization'?'subcontract':'ordinary',
    special_validation:false,service_date:source?.last_day||source?.day||today(),
    service_start:source?.last_day&&source.day!==source.last_day?source.day:undefined,
    missions:source?[{origin:source.origin,id:source.mission_id,allocation:'final'}]:[],deposits:[],
  };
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
  const [draft,setDraft]=useState(()=>initialDraft(existing,setting,source,preferred));
  const [creatingClient,setCreatingClient]=useState(false);
  const [datesEdited,setDatesEdited]=useState(!!existing);
  const [period,setPeriod]=useState(!!draft.service_start);
  const [keys,setKeys]=useState(()=>draft.lines.map(()=>crypto.randomUUID()));
  const [pick,setPick]=useState(''),[preview,setPreview]=useState(null),[confirm,setConfirm]=useState(false);
  const form=useRef(null), lastSave=useRef(null),op=useOperation();
  const client=data.customers.find(c=>c.id===customer);
  const days=client?.terms_days??setting.terms_days;
  const due=draft.due_auto?today(days):draft.due_date;
  const defaults={terms:client?.payment_terms||setting.default_terms};
  const clauses=[['recovery_notice','Indemnité de recouvrement'],['penalty_notice','Pénalités de retard'],['discount_notice','Conditions d’escompte']];
  for(const [key] of clauses)defaults[key]=client?.[key]||setting[key];
  const effective=key=>draft[key]?.trim()||defaults[key];
  function selectClient(row){
    setCustomer(row?.id||'');setOriginal('');
    setDraft(d=>({...d,buyer_name:undefined,buyer_address:undefined,billing_email:undefined,deposits:[],due_date:d.due_auto?today(row?.terms_days??setting.terms_days):d.due_date}));
  }
  function checkPeriod(){
    if(period&&(!draft.service_start||!draft.service_date||draft.service_start>draft.service_date))
      throw new Error('Choisis une date de fin égale ou postérieure à la date de début.');
  }
  const linked=draft.missions||[];
  const eligible=data.missions.filter(m=>!['external','final'].includes(m.billing_state)&&!linked.some(x=>x.origin===m.origin&&x.id===m.mission_id));
  const originals=data.documents.filter(d=>d.customer_id===customer&&d.status==='issued'&&d.kind!=='credit');
  const change=(key,value)=>setDraft(d=>({...d,[key]:value}));
  function lineChange(index,patch){setDraft(d=>({...d,lines:d.lines.map((l,i)=>i===index?{...l,...patch}:l)}));}
  function addLine(mission){setKeys(k=>[...k,crypto.randomUUID()]);setDraft(d=>({...d,lines:[...d.lines,newLine(setting.tax_regime,mission)]}));}
  async function save(){
    checkPeriod();
    const fingerprint=JSON.stringify([customer,kind,original,draft]);
    if(lastSave.current?.fingerprint===fingerprint)return lastSave.current.result;
    const result=await command('save_draft',{p_entity:entity,p_document:id,p_revision:revision,p_customer:customer||null,
      p_kind:kind,p_original:['credit','correction'].includes(kind)?original||null:null,p_content:draft});
    lastSave.current={fingerprint,result};setRevision(result.revision);formSaved(form.current);return result;
  }
  async function showPreview(){
    checkPeriod();
    if(!client)throw new Error('Choisis le client avant de préparer l’aperçu.');
    const amounts=await rpc('preview_document',{p_entity:entity,p_customer:customer,p_kind:kind,p_original:original||null,p_content:draft});
    setPreview({...draft,due_date:due,kind,seller:billingParty(setting),buyer:{...billingParty(client),name:draft.buyer_name||client.legal_name,address:draft.buyer_address||client.address,email:draft.billing_email||client.billing_email},amounts,
      recovery_notice:client.category==='individual'?null:effective('recovery_notice'),penalty_notice:effective('penalty_notice'),
      discount_notice:effective('discount_notice'),original_number:originals.find(d=>d.id===original)?.number,notices:setting.notices,
      terms:effective('terms')});
  }
  if(creatingClient)return <PartyForm entity={entity} command={command} defaults={setting} reload={reload}
    initialName={!preferred?source?.customer_name:''} done={row=>{if(row?.id)selectClient(row);setCreatingClient(false);}}/>;
  if(preview)return <DocumentPreview snapshot={preview} onClose={()=>setPreview(null)}/>;
  if(existing?.status==='issued')return <><DocumentPreview snapshot={existing.snapshot} onClose={back}/>
    <Delivery entity={entity} documentId={existing.id} command={command} write={write}/></>;
  return <form ref={form} onSubmit={e=>{e.preventDefault();op.run(async()=>{await save();await reload();},'Brouillon enregistré.');}}>
    <div className="bill-tools"><button type="button" onClick={back}>← Factures</button><h2>{revision?'Brouillon':'Nouvelle facture'}</h2></div>
    <fieldset disabled={!write||op.busy} className="bill-fields"><div className="bill-grid">
      <Field label="Client" value={customer} required options={[[ '', 'Choisir un client'],...data.customers.map(c=>[c.id,c.legal_name]),['create','＋ Créer un nouveau client']]}
        onChange={v=>{if(v==='create')setCreatingClient(true);else selectClient(data.customers.find(c=>c.id===v));}}/>
      <Field label="Type de pièce" value={kind} options={Object.entries(kinds)} onChange={v=>{
        setKind(v);setOriginal('');setDraft(d=>({...d,deposits:[],missions:['credit','correction'].includes(v)?[]:(d.missions||[]).map(x=>({...x,allocation:v==='deposit'?'partial':x.allocation}))}));}}/>
      {['credit','correction'].includes(kind)&&<Field label="Pièce d’origine" value={original} required onChange={setOriginal}
        options={[['','Choisir une pièce émise'],...originals.map(d=>[d.id,d.number])]}/>}
      <div><label className="bill-check"><input type="checkbox" checked={period} onChange={e=>{
        setDatesEdited(true);setPeriod(e.target.checked);change('service_start',e.target.checked?draft.service_date:undefined);
      }}/>Prestation sur plusieurs jours</label>
        {period&&<Field label="Début de prestation" type="date" value={draft.service_start} max={draft.service_date} onChange={v=>{setDatesEdited(true);change('service_start',v);}}/>}
        <Field label={period?'Fin de prestation':'Date de prestation'} type="date" value={draft.service_date} min={period?draft.service_start:undefined} onChange={v=>{setDatesEdited(true);change('service_date',v);}}/>
      </div>
      <div><Field label="Échéance" type="date" value={due} onChange={v=>setDraft(d=>({...d,due_auto:false,due_date:v}))}/>
        {draft.due_auto?<small>{days} jour(s) après émission · {client?.terms_days!=null?'délai du client':'paramètres du formateur'}</small>:
          <button type="button" onClick={()=>change('due_auto',true)}>Reprendre le délai prévu ({days} j)</button>}</div>
    </div>
    <details className="bill-card"><summary>Coordonnées propres à cette facture</summary>
      <Field label="Destinataire" placeholder={client?.legal_name} value={draft.buyer_name} onChange={v=>change('buyer_name',v)}/>
      <Field label="Adresse sur la pièce" multiline placeholder={client?.address} value={draft.buyer_address} onChange={v=>change('buyer_address',v)}/>
      <Field label="E-mail destinataire" type="email" placeholder={client?.billing_email} value={draft.billing_email} onChange={v=>change('billing_email',v)}/>
      <Field label="Cadre de prestation" value={draft.service_framework||'ordinary'} onChange={v=>setDraft(d=>({...d,service_framework:v,special_validation:false,framework_profile:undefined}))}
        options={[[ 'ordinary','Prestation de services'],['subcontract','Sous-traitance'],['joint','Cotraitance'],['other','Autre (à préciser)']]}/>
      {draft.service_framework==='other'&&<><Field label="Précision sur la prestation" value={draft.framework_label} maxLength={250} onChange={v=>change('framework_label',v)}/>
        <Field label="Circuit si facturation électronique" value={draft.framework_profile||''} options={[
          ['','À préciser'],['ordinary','Facture de services adressée au client'],['subcontract','Sous-traitance avec validation spécifique'],['joint','Cotraitance avec validation spécifique']
        ]} onChange={v=>change('framework_profile',v)}/></>}
      {['subcontract','joint'].includes(draft.service_framework)&&<label className="bill-check"><input type="checkbox" checked={!!draft.special_validation}
        onChange={e=>change('special_validation',e.target.checked)}/>Le contrat prévoit un circuit de validation spécifique par un tiers</label>}
    </details>
    <details className="bill-card"><summary>Conditions de règlement et mentions</summary>
      <p>Les valeurs du client ou de tes paramètres sont reprises automatiquement. Tu peux les adapter à cette facture.</p>
      {[['terms','Conditions de règlement'],...clauses].filter(([key])=>key!=='recovery_notice'||client?.category!=='individual').map(([key,label])=><div key={key}>
        <Field label={label} multiline value={draft[key]??defaults[key]} onChange={v=>change(key,v)}
          onBlur={()=>{if(draft[key]!=null&&!draft[key].trim())change(key,undefined);}}/>
        {draft[key]?.trim()&&<button type="button" onClick={()=>change(key,undefined)}>Reprendre la valeur par défaut · {label}</button>}
      </div>)}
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
          if(!datesEdited&&m.day){
            const starts=[m.day],ends=[m.last_day||m.day];
            for(const bound of linked){
              const mission=data.missions.find(item=>item.origin===bound.origin&&item.mission_id===bound.id);
              if(mission?.day){starts.push(mission.day);ends.push(mission.last_day||mission.day);}
            }
            const first=starts.sort()[0],last=ends.sort().at(-1);
            change('service_date',last);change('service_start',first!==last?first:undefined);setPeriod(first!==last);
          }
          change('missions',[...linked,{id:m.mission_id,origin:m.origin,allocation:kind==='deposit'?'partial':'final'}]);addLine(m);setPick('');}}>Ajouter à la facture</button></div>
    </section>}
    {['invoice','correction'].includes(kind)&&data.deposits.filter(d=>d.customer_id===customer).map(d=><label key={d.id} className="bill-check">
      <input type="checkbox" checked={(draft.deposits||[]).includes(d.id)} onChange={e=>change('deposits',e.target.checked?[...(draft.deposits||[]),d.id]:(draft.deposits||[]).filter(i=>i!==d.id))}/>
      Déduire l’acompte {d.number} · {money(d.gross)}</label>)}
    <div className="bill-grid"><Field label="Référence" value={draft.reference} onChange={v=>change('reference',v)}/>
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

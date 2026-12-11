import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation,useNavigate } from 'react-router-dom';
import { commandClient,kinds,money,rows,rpc,today,workspace } from './client';
import { Field } from './forms';
import { useOperation } from './useOperation';
import InvoiceEditor from './InvoiceEditor';
import Parties from './Parties';
import BankSettings from './BankSettings';
import Reporting from './Reporting';
import Receivables from './Receivables';
import './billing.css';

function Workspace({entity,permission}) {
  const {pathname,search,state}=useLocation(),navigate=useNavigate();
  const tab=pathname.split('/')[3]||'factures',query=new URLSearchParams(search),piece=query.get('piece');
  const [data,setData]=useState(null),[error,setError]=useState(''),[record,setRecord]=useState(null),[epoch,setEpoch]=useState(0);
  const [external,setExternal]=useState(''),[reference,setReference]=useState('');
  const op=useOperation(),command=useMemo(()=>commandClient(),[]);
  const reload=useCallback(async()=>{const value=await workspace(entity);setData(value);},[entity]);
  useEffect(()=>{let active=true;workspace(entity).then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[entity]);
  useEffect(()=>{
    let active=true;setRecord(null);setError('');
    if(piece&&piece!=='new')rpc('document',{p_entity:entity,p_document:piece}).then(d=>{if(active){if(d)setRecord(d);else setError('Pièce introuvable.');}}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[piece,entity,epoch]);
  const home=()=>navigate('/formateur/facturation');
  function openDocument(id,saved=false){setEpoch(n=>n+1);navigate('/formateur/facturation?piece='+id+'&emetteur='+entity,{replace:saved,state:{saved}});}
  if(error)return <p role="alert">{error} <button onClick={()=>{setError('');setEpoch(n=>n+1);op.run(reload);}}>Réessayer</button>{op.feedback}</p>;
  if(!data)return <p role="status">Chargement de la facturation…</p>;
  const write=permission!=='reader';
  if(tab==='clients')return <Parties key={search} contactId={query.get('contact')} customerId={query.get('client')} {...{entity,data,command,reload,write}}/>;
  if(tab==='parametres')return <><Parties settings owner={permission==='owner'} {...{entity,data,command,reload}}/>
    {permission==='owner'&&<BankSettings entity={entity} command={command}/>}
    {permission==='owner'&&<button onClick={()=>op.run(async()=>{
      const bundle=await rpc('export_entity',{p_entity:entity});const link=document.createElement('a');
      const url=URL.createObjectURL(new Blob([JSON.stringify(bundle)],{type:'application/json'}));link.href=url;link.download='Facturation-recette.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    })}>Exporter les données de l’entreprise</button>}{op.feedback}</>;
  if(tab==='paiements')return <><Receivables {...{entity,data,write,command,reload}}/><Reporting entity={entity}/></>;
  const sourceId=query.get('mission'),source=data.missions.find(m=>m.mission_id===sourceId&&m.origin===query.get('origine'));
  if(piece&&piece!=='new'&&!record)return <p role="status">Chargement de la pièce…</p>;
  if(piece&&sourceId&&(!source||['external','final'].includes(source.billing_state)))return <p>Mission indisponible ou déjà facturée. <button onClick={home}>Voir les factures</button></p>;
  if(piece)return <InvoiceEditor saved={state?.saved} key={piece+':'+(record?.status||'')} document={record} {...{entity,data,source,command,reload,openDocument,write}} back={home}/>;
  const billed=data.balances.reduce((n,r)=>n+Math.round((r.gross-r.applied)*100),0)/100;
  const sum=f=>data.balances.reduce((n,r)=>n+Math.round(f(r)*100),0)/100;
  return <>{permission==='owner'&&(!data.settings.recovery_notice||!data.settings.penalty_notice||!data.settings.discount_notice)&&
    <section className="bill-card"><h3>Préparer mes conditions de facturation</h3><p>Renseigne ton délai de paiement et tes mentions pour les reprendre sur chaque facture.</p>
      <button onClick={()=>navigate('/formateur/facturation/parametres')}>Régler mes conditions par défaut</button></section>}
    <div className="bill-metrics">{[['Facturé TTC',billed],['Encaissé',sum(r=>r.paid)],['Échu',sum(r=>r.due_date<today()?Math.max(0,r.remaining):0)],['En litige',sum(r=>r.suspended?Math.max(0,r.remaining):0)]].map(([k,v])=><div key={k}><small>{k}</small><strong>{money(v)}</strong></div>)}</div>
    <div className="bill-tools"><h2>Factures</h2>{write&&<button className="bill-primary" onClick={()=>openDocument('new')}>Nouvelle facture</button>}</div>
    {!data.documents.length&&<p>Aucune facture pour cet émetteur.</p>}
    {data.documents.map(d=><button key={d.id} className="bill-card bill-row bill-open" onClick={()=>openDocument(d.id)}>
      <span><strong>{d.number||'Brouillon'}</strong> · {d.customer_name}<small>{kinds[d.kind]}</small></span>
      <span>{d.gross==null?'Modifier le brouillon':money(d.gross)}</span></button>)}
    {write&&data.missions.length>0&&<details className="bill-card"><summary>Prestations facturées dans un autre logiciel</summary>
      <Field label="Mission" value={external} options={[['','Choisir une mission'],...data.missions.filter(m=>!['final','external'].includes(m.billing_state)).map(m=>[m.origin+'/'+m.mission_id,m.title+' · '+m.customer_name])]} onChange={setExternal}/>
      <Field label="Référence de la facture externe" value={reference} onChange={setReference}/>
      <button disabled={!external||!reference.trim()||op.busy} onClick={()=>op.run(async()=>{const [origin,id]=external.split('/');
        await command('mark_external',{p_entity:entity,p_origin:origin,p_mission:id,p_reference:reference.trim()});await reload();setExternal('');setReference('');
      },'Facturation externe enregistrée.')}>Marquer comme facturée</button>
      {data.missions.filter(m=>m.billing_state==='external').map(m=><p key={m.origin+m.mission_id}>{m.title} · Facturée ailleurs</p>)}</details>}{op.feedback}
  </>;
}

export default function BillingPage(){
  const [entities,setEntities]=useState([]),[entity,select]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const navigate=useNavigate();
  const {search}=useLocation();
  const preferred=new URLSearchParams(search).get('emetteur');
  useEffect(()=>{let active=true;rows('my_entities').then(d=>{if(active){setEntities(d);select(current=>d.find(e=>e.id===preferred)?.id||d.find(e=>e.id===current)?.id||d[0]?.id||'');}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[preferred]);
  return <div className="billing"><header><h1>Facturation</h1><p>Recette fictive · Envois désactivés</p></header>
    {error&&<p role="alert">{error}</p>}{loading?<p role="status">Chargement…</p>:!entity&&!error?<p>Aucune entreprise émettrice habilitée pour ce compte.</p>:null}
    {entities.length>1&&<Field label="Entreprise émettrice" options={entities.map(e=>[e.id,e.legal_name])} value={entity} onChange={v=>{select(v);navigate('/formateur/facturation');}}/>}
    {entity&&<Workspace key={entity} entity={entity} permission={entities.find(e=>e.id===entity).permission}/>}
  </div>;
}

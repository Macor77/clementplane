import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate,useLocation,useNavigate } from 'react-router-dom';
import { commandClient,rows,rpc,workspace } from './client';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { checkBillingAction,useBillingSignal } from './useBillingSignal';
import InvoiceEditor from './InvoiceEditor';
import Parties from './Parties';
import useReporting from './Reporting';
import Receivables from './Receivables';
import './billing.css';
import InvoiceList from './InvoiceList';
import {initialList} from '../../services/billing/invoice-list.mjs';
import DocumentPreview from './DocumentPreview';
import Delivery from './Delivery';

function Workspace({entity,permission}) {
  const location=useLocation(),navigate=useNavigate();
  const {pathname,search,state}=location;
  const screenSignal=useBillingSignal(location);
  const tab=pathname.split('/')[3]||'factures',query=new URLSearchParams(search),piece=query.get('piece');
  const [data,setData]=useState(null),[error,setError]=useState(''),[record,setRecord]=useState(null),[epoch,setEpoch]=useState(0);
  const reporting=useReporting(entity,data);
  const [filters,setFilters]=useState(initialList);
  const [external,setExternal]=useState(''),[reference,setReference]=useState('');
  const op=useOperation(),submit=useMemo(()=>commandClient(),[]);
  const command=useCallback((name,args)=>submit(name,args,screenSignal()),[submit,screenSignal]);
  const reload=useCallback(async()=>{
    const signal=screenSignal();
    const value=await workspace(entity,signal);
    checkBillingAction(signal);
    setData(value);
  },[entity,screenSignal]);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    workspace(entity,signal).then(d=>{if(!signal.aborted)setData(d);})
      .catch(e=>{if(!signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[entity]);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    setRecord(null);setError('');
    if(piece&&piece!=='new')rpc('document',{p_entity:entity,p_document:piece},signal).then(d=>{
      if(signal.aborted)return;
      if(d)setRecord(d);else setError('Pièce introuvable.');
    }).catch(e=>{if(!signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[piece,entity,epoch]);
  const home=()=>{screenSignal();navigate('/formateur/facturation');};
  function locationFor(id,follow=false){
    return '/formateur/facturation?piece='+id+'&emetteur='+entity+(follow?'&suivi=1':'');
  }
  function openDocument(id,{saved=false,follow=false}={}){
    screenSignal();
    setEpoch(n=>n+1);
    navigate(locationFor(id,follow),{replace:saved,state:{saved}});
  }
  if(error)return <p role="alert">{error} <button onClick={()=>{setError('');setEpoch(n=>n+1);op.run(reload);}}>Réessayer</button>{op.feedback}</p>;
  if(!data)return <p role="status">Chargement de la facturation…</p>;
  const write=permission!=='reader';
  if(tab==='clients')return <Parties key={search} contactId={query.get('contact')} customerId={query.get('client')} {...{entity,data,command,reload,write}}/>;
  if(tab==='parametres')return <><Parties settings owner={permission==='owner'} {...{entity,data,command,reload}}/>
    {permission==='owner'&&<button onClick={()=>op.run(async()=>{
      const signal=screenSignal();
      const bundle=await rpc('export_entity',{p_entity:entity},signal);
      checkBillingAction(signal);
      const link=document.createElement('a');
      const url=URL.createObjectURL(new Blob([JSON.stringify(bundle)],{type:'application/json'}));link.href=url;link.download='Facturation-recette.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    })}>Exporter les données de l’entreprise</button>}{op.feedback}</>;
  if(tab==='paiements')return <Navigate replace to={'/formateur/facturation'+search}/>;
  const sourceId=query.get('mission'),source=data.missions.find(m=>m.mission_id===sourceId&&m.origin===query.get('origine'));
  if(piece&&piece!=='new'&&record?.id!==piece)return <p role="status">Chargement de la pièce…</p>;
  if(piece&&sourceId&&(!source||['external','final'].includes(source.billing_state)))return <p>Mission indisponible ou déjà facturée. <button onClick={home}>Voir les factures</button></p>;
  if(piece&&piece!=='new'&&record.status==='issued'){
    const balance=data.balances.find(b=>b.id===piece);
    const follow=balance&&query.get('suivi')==='1';
    const client=data.customers.find(c=>c.id===record.customer_id);
    return <section className="inv-detail" key={piece}>
      <div className="inv-navigation">
        <button type="button" onClick={home}>← Retour aux factures</button>
        {balance&&<button type="button" onClick={()=>navigate(locationFor(piece,!follow),{replace:true})}>
          {follow?'Voir la facture et le PDF':'Suivi des paiements et relances'}
        </button>}
      </div>
      {follow?<Receivables b={balance} buyer={record.snapshot.buyer.name} {...{entity,data,write,command,reload}}/>:<>
        <DocumentPreview snapshot={record.snapshot}/>
        <Delivery check={reporting?.failed?'unavailable':reporting?.checks.get(piece)} entity={entity} documentId={piece} client={client} invoiceEmail={record.snapshot.buyer.email} invoiceEndpoint={record.snapshot.buyer.routing_address} command={command} write={write}/>
      </>}
    </section>;
  }
  if(piece)return <InvoiceEditor owner={permission==='owner'} saved={state?.saved} key={piece+':'+(record?.status||'')} document={record} {...{entity,data,source,command,reload,openDocument,write}} back={home}/>;
  return <>{permission==='owner'&&(!data.settings.recovery_notice||!data.settings.penalty_notice||!data.settings.discount_notice)&&
    <section className="bill-card"><h3>Préparer mes conditions de facturation</h3><p>Renseigne ton délai de paiement et tes mentions pour les reprendre sur chaque facture.</p>
      <button onClick={()=>navigate('/formateur/facturation/parametres')}>Régler mes conditions par défaut</button></section>}
    <InvoiceList {...{data,filters,setFilters,write}} open={openDocument}/>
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
  const {search,pathname}=useLocation();
  const isList=!new URLSearchParams(search).has('piece')&&!['clients','parametres'].includes(pathname.split('/')[3]);
  const preferred=new URLSearchParams(search).get('emetteur');
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    rows('my_entities',null,'id',signal).then(d=>{
      if(signal.aborted)return;
      setEntities(d);
      select(current=>d.find(e=>e.id===preferred)?.id||d.find(e=>e.id===current)?.id||d[0]?.id||'');
    }).catch(e=>{if(!signal.aborted)setError(e.message);})
      .finally(()=>{if(!signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[preferred]);
  return <div className="billing">{isList?<p className="inv-demo">Recette fictive · Envois désactivés</p>:
    <header className="inv-page-header"><h1>Facturation</h1><p>Recette fictive · Envois désactivés</p></header>}
    {error&&<p role="alert">{error}</p>}{loading?<p role="status">Chargement…</p>:!entity&&!error?<p>Aucune entreprise émettrice habilitée pour ce compte.</p>:null}
    {entities.length>1&&<Field label="Entreprise émettrice" options={entities.map(e=>[e.id,e.legal_name])} value={entity} onChange={v=>{select(v);navigate('/formateur/facturation');}}/>}
    {entity&&<Workspace key={entity} entity={entity} permission={entities.find(e=>e.id===entity).permission}/>}
  </div>;
}

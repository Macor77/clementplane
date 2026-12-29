import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link,Navigate,useLocation,useNavigate } from 'react-router-dom';
import { commandClient,rows,rpc,workspace } from './client';
import { durablePilot } from './config';
import { Field } from './forms';
import { useOperation } from './useOperation';
import { checkBillingAction,useBillingSignal } from './useBillingSignal';
import InvoiceEditor from './InvoiceEditor';
import Parties from './Parties';
import useReporting from './Reporting';
import Receivables from './Receivables';
import './billing.css';
import InvoiceList, { DraftList } from './InvoiceList';
import {initialList} from '../../services/billing/invoice-list.mjs';
import {creditDraft} from '../../services/billing/credit-draft.mjs';
import DocumentPreview from './DocumentPreview';
import Delivery from './Delivery';
import OwnerExport from './OwnerExport';
import IssuerPicker from './IssuerPicker';
import EnrollmentForm from './EnrollmentForm';
import IssuedDetail from './IssuedDetail';

function PrivateHeader({live,isList,settingsPath}){
  return <header className="inv-page-header">
    {!isList&&<h1>Facturation</h1>}
    {live?<p><strong>Pilote privé · Émission réelle</strong> · Utilise uniquement Clementplane pour cette série. Après confirmation, transmets la pièce toi-même. Aucun envoi automatique.</p>:
      <p><strong>Pilote privé · Brouillons</strong> · Tes saisies sont conservées après enregistrement. Aucun document n’est envoyé.</p>}
    {!live&&isList&&settingsPath&&<p><Link to={settingsPath}>Configurer ma facturation</Link> · Entreprise, règlement et numérotation</p>}
    <details className="bill-help">
      <summary>Que devient mon brouillon ?</summary>
      <p>Il reste rattaché à ton entreprise, même si ton accès au pilote est suspendu.
        {live?' Un numéro définitif lui sera attribué uniquement à l’émission.':
          ' Aucun numéro n’est attribué à un brouillon.'}</p>
      <p>Utilise uniquement les coordonnées professionnelles utiles à la facturation.
        Évite les données sur les stagiaires, les informations médicales et les coordonnées bancaires dans les champs libres.</p>
      <p>Pour une demande d’accès, de correction ou d’effacement, écris à <a href="mailto:contact@clementplane.fr">contact@clementplane.fr</a>.</p>
    </details>
  </header>;
}

function Workspace({entity,permission,multiple}) {
  const location=useLocation(),navigate=useNavigate();
  const {pathname,search,state}=location;
  const screenSignal=useBillingSignal(location);
  const tab=pathname.split('/')[3]||'factures',query=new URLSearchParams(search),piece=query.get('piece');
  const [data,setData]=useState(null),[error,setError]=useState(''),[record,setRecord]=useState(null),[epoch,setEpoch]=useState(0);
  const [attempt,retry]=useState(0);
  const reporting=useReporting(entity,durablePilot?null:data);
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
  },[entity,attempt]);
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    setRecord(null);setError('');
    if(piece&&piece!=='new')rpc('document',{p_entity:entity,p_document:piece},signal).then(d=>{
      if(signal.aborted)return;
      if(d)setRecord(d);else setError('Pièce introuvable.');
    }).catch(e=>{if(!signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[piece,entity,epoch,attempt]);
  const companyQuery=multiple?'?emetteur='+entity:'';
  const home=()=>{screenSignal();navigate('/formateur/facturation'+companyQuery);};
  function locationFor(id,follow=false){
    return '/formateur/facturation?piece='+id+'&emetteur='+entity+(follow?'&suivi=1':'');
  }
  function openDocument(id,{saved=false,follow=false}={}){
    screenSignal();
    setEpoch(n=>n+1);
    navigate(locationFor(id,follow),{replace:saved,state:{saved}});
  }
  if(error)return <p role="alert">{error} <button type="button" onClick={()=>{
    setError('');setData(null);setRecord(null);retry(n=>n+1);
  }}>Réessayer</button></p>;
  if(!data)return <p role="status">Chargement de la facturation…</p>;
  const write=permission!=='reader';
  const owner=durablePilot&&permission==='owner';
  const live=owner&&data.live===true;
  const issued=query.get('emission');
  async function afterIssue(){
    const signal=screenSignal();
    await reload();
    checkBillingAction(signal);
    navigate('/formateur/facturation'+companyQuery,{replace:true});
  }
  function openIssued(id){
    screenSignal();
    navigate('/formateur/facturation?'+new URLSearchParams({emetteur:entity,emission:id}));
  }
  return <>
    {durablePilot&&<PrivateHeader live={live} settingsPath={owner&&'/formateur/facturation/parametres'+companyQuery} isList={!piece&&!issued&&tab==='factures'}/>}
    {renderWorkspace()}
  </>;
  function renderWorkspace(){
  if(durablePilot&&query.has('emission')){
    const row=owner&&query.getAll('emission').length===1&&query.get('emetteur')===entity&&!query.has('piece')&&
      data.issued?.find(item=>item.id===issued&&item.entity_id===entity&&item.originals===true&&['invoice','credit'].includes(item.kind));
    if(!row)return <section className="bill-card"><p role="alert">Pièce indisponible pour cette entreprise.</p>
      <button type="button" onClick={home}>Retour aux factures</button></section>;
    return <IssuedDetail key={row.id+'/'+live} {...{entity,row,home,reload,afterIssue,live}}/>;
  }
  if(tab==='clients')return <Parties key={search} contactId={durablePilot?null:query.get('contact')} customerId={query.get('client')} {...{entity,data,command,reload,write}}/>;
  if(tab==='parametres')return <><Parties settings owner={permission==='owner'} {...{entity,data,command,reload}}/>
    {!durablePilot&&permission==='owner'&&<OwnerExport entity={entity} screenSignal={screenSignal}/>}</>;
  if(tab==='paiements')return <Navigate replace to={'/formateur/facturation'+search}/>;
  const sourceId=query.get('mission'),source=data.missions.find(m=>m.mission_id===sourceId&&m.origin===query.get('origine'));
  if(piece&&piece!=='new'&&record?.id!==piece)return <p role="status">Chargement de la pièce…</p>;
  if(durablePilot&&(query.has('avoir')||query.has('suivi')||query.getAll('piece').length>1||
      (piece==='new'&&!write)||(piece&&piece!=='new'&&(record.status!=='draft'||record.kind!=='invoice')))){
    return <section className="bill-card"><p role="alert">Ce lien ne correspond à aucun brouillon disponible.</p>
      <button type="button" onClick={home}>Voir mes brouillons</button></section>;
  }
  const credit=!durablePilot&&write&&record?.id===piece?creditDraft(entity,record,data):null;
  if(query.has('avoir')){
    if(!credit||query.get('avoir')!=='1'||query.getAll('avoir').length!==1||
       query.getAll('piece').length!==1||query.get('emetteur')!==entity||query.has('mission')||query.has('suivi')){
      return <section className="bill-card"><p role="alert">La préparation de l’avoir est indisponible. Vérifie la facture et son solde.</p>
        <button type="button" onClick={home}>Voir les factures</button></section>;
    }
    return <InvoiceEditor key={'avoir:'+piece} owner={permission==='owner'} credit={credit}
      {...{entity,data,command,reload,openDocument,write}} back={()=>navigate(locationFor(piece),{replace:true})}/>;
  }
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
        {!follow&&credit&&<button type="button" disabled={op.busy} onClick={()=>op.run(async()=>{
          await reload();
          navigate(locationFor(piece)+'&avoir=1');
        })}>Préparer un avoir</button>}
      </div>
      {op.feedback}
      {follow?<Receivables b={balance} buyer={record.snapshot.buyer.name} {...{entity,data,write,command,reload}}/>:<>
        <DocumentPreview snapshot={record.snapshot} entity={entity} documentId={piece}/>
        <Delivery check={reporting?.failed?'unavailable':reporting?.checks.get(piece)} entity={entity} documentId={piece} client={client} invoiceEmail={record.snapshot.buyer.email} invoiceEndpoint={record.snapshot.buyer.routing_address} command={command} write={write}/>
      </>}
    </section>;
  }
  if(piece)return <InvoiceEditor owner={permission==='owner'} saved={state?.saved} key={piece==='new'?'new:'+(sourceId||''):piece+':'+record.status} document={piece==='new'?null:record} {...{entity,data,source,command,reload,openDocument,write,afterIssue}} back={home}/>;
  if(durablePilot)return <DraftList data={data} write={write} open={openDocument} openIssued={owner?openIssued:null}/>;
  return <>{permission==='owner'&&(!data.settings.recovery_notice||!data.settings.penalty_notice||!data.settings.discount_notice)&&
    <section className="bill-card"><h3>Préparer mes conditions de facturation</h3><p>Renseigne ton délai de paiement et tes mentions pour les reprendre sur chaque facture.</p>
      <button onClick={()=>navigate('/formateur/facturation/parametres'+companyQuery)}>Régler mes conditions par défaut</button></section>}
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
}

export default function BillingPage({enrollment,onSubmitted}){
  if(durablePilot&&enrollment)return <EnrollmentForm enrollment={enrollment} onSubmitted={onSubmitted}/>;
  return <AuthorizedBilling/>;
}

function AuthorizedBilling(){
  const [entities,setEntities]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const navigate=useNavigate();
  const {search,pathname,hash}=useLocation();
  const query=new URLSearchParams(search);
  const isList=!query.has('piece')&&!['clients','parametres'].includes(pathname.split('/')[3]);
  // Resolve the URL synchronously. An old link must never render a document
  // in the workspace of a different company, even for one frame.
  const requested=query.getAll('emetteur'),multiple=entities.length>1;
  const current=requested.length===1?entities.find(e=>e.id===requested[0]):
    !requested.length&&!multiple?entities[0]:undefined;
  const invalid=!loading&&!error&&requested.length>0&&!current;
  function choose(id){
    // Keep an incoming contact/mission when making the initial choice.
    // Switching companies leaves the previous document and its identifiers.
    const next=current?new URLSearchParams():new URLSearchParams(search);
    next.set('emetteur',id);
    const path=current&&query.has('piece')?'/formateur/facturation':pathname;
    navigate({pathname:path,search:next.toString(),hash:current?'':hash});
  }
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller;
    rows('my_entities',null,'id',signal).then(d=>{
      if(signal.aborted)return;
      setEntities(d);
    }).catch(e=>{if(!signal.aborted)setError(e.message);})
      .finally(()=>{if(!signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[]);
  return <div className="billing">{durablePilot?null:isList?<p className="inv-demo">Recette fictive · Envois désactivés</p>:
    <header className="inv-page-header"><h1>Facturation</h1><p>Recette fictive · Envois désactivés</p></header>}
    {error?<p role="alert">{error}</p>:loading?<p role="status">Chargement…</p>:invalid?
      <section className="bill-card"><p role="alert">Entreprise indisponible. Vérifie le lien ou tes droits d’accès.</p>
        <button type="button" onClick={()=>navigate('/formateur/facturation',{replace:true})}>Retour à la facturation</button></section>:
      !entities.length?<p>Aucune entreprise émettrice habilitée pour ce compte.</p>:<>
        {multiple&&<IssuerPicker companies={entities} value={current?.id} onChange={choose}/>}
        {current&&<Workspace key={current.id} entity={current.id} permission={current.permission} multiple={multiple}/>}
      </>}
  </div>;
}

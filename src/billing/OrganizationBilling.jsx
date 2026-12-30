import {useEffect,useState} from 'react';
import {flushSync} from 'react-dom';
import {Link,useLocation} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import {supabase} from '../lib/supabaseClient';
import {sessionIdentity} from '../utils/trainerNavigation';
import {pilotDeadline} from './pilotSession';
import IssuedList from './IssuedList';
import './organization-billing.css';

const money=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});

// Personal view, mounted only on the current organization's Agenda planning page.
// A second membership (or an identical SIREN) alone never grants access.
export default function OrganizationBilling(){
  const {session,currentOrganization,trainerProfile,organizationRole}=useAuth();
  const {pathname}=useLocation();
  const account=session?.user?.id,trainer=trainerProfile?.id,org=currentOrganization?.id;
  const end=pilotDeadline(session);
  if(!account||!trainer||!org||organizationRole!=='owner'||pathname!=='/agenda'||Date.now()>=end)return null;
  return <Summary key={[account,trainer,org,sessionIdentity(session),end].join('/')} {...{account,trainer,org,end}}/>;
}

function Summary({account,trainer,org,end}){
  const [expanded,setExpanded]=useState(false);
  const [info,setInfo]=useState(null);
  useEffect(()=>{
    let current=null,alive=true,suspended=false;
    function clear(){
      current?.abort();
      current=null;
      setInfo(null);
    }
    function refresh(){
      if(!alive||suspended||document.visibilityState!=='visible'||navigator.onLine===false||Date.now()>=end){
        clear();return;
      }
      current?.abort();
      const request=new AbortController();
      current=request;
      const timer=setTimeout(()=>{if(current===request)clear();},6000);
      async function load(){
        let result=null;
        try{
          const {data,error,status}=await supabase.rpc('trainer_billing_organization',{
            p_org:org,p_open:expanded,
          }).abortSignal(request.signal);
          if(status===200&&!error&&data?.account_id===account&&data.trainer_id===trainer&&
            data.organization_id===org&&data.entity_id&&data.legal_name&&
            (expanded?Array.isArray(data.drafts)&&Array.isArray(data.issued):
              data.drafts===null&&data.issued==null))result=data;
        }catch{ /* A failed check clears the panel. */ }
        clearTimeout(timer);
        if(!alive||current!==request)return;
        current=null;
        setInfo(Date.now()<end&&navigator.onLine!==false&&document.visibilityState==='visible'?result:null);
      }
      load();
    }
    // Drop both lists synchronously before the browser takes a page snapshot.
    function hide(){suspended=true;flushSync(clear);}
    function show(){suspended=false;refresh();}
    function visibility(){
      if(document.visibilityState==='visible')refresh();
      else flushSync(clear);
    }
    refresh();
    const poll=setInterval(refresh,30000);
    const expiry=setTimeout(clear,Math.max(0,end-Date.now()));
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',hide);
    window.addEventListener('offline',clear);
    window.addEventListener('pageshow',show);
    window.addEventListener('online',refresh);
    window.addEventListener('focus',refresh);
    return ()=>{
      alive=false;
      current?.abort();
      clearTimeout(expiry);
      clearInterval(poll);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('offline',clear);
      window.removeEventListener('pageshow',show);
      window.removeEventListener('online',refresh);
      window.removeEventListener('focus',refresh);
    };
  },[account,trainer,org,end,expanded]);
  if(!info)return null;
  const home='/formateur/facturation?emetteur='+encodeURIComponent(info.entity_id);
  return <section className="of-own-billing" aria-label="Ma facturation">
    <button type="button" aria-expanded={expanded} onClick={()=>{
      if(expanded)setInfo({...info,drafts:null,issued:null});
      setExpanded(!expanded);
    }}>Mes factures · {info.legal_name} <span aria-hidden="true">{expanded?'−':'+'}</span></button>
    {expanded&&<div>
      <p>Mes derniers brouillons · Vue personnelle en lecture seule</p>
      {!info.drafts?<p role="status">Chargement…</p>:info.drafts.length===0?
        <p>Aucun brouillon enregistré.</p>:
        <ul>{info.drafts.map(row=><li key={row.id}>
          <Link to={home+'&piece='+encodeURIComponent(row.id)}>{row.customer||'Client à préciser'}</Link>
          <strong>{Number.isFinite(row.gross)?money.format(row.gross)+' TTC':'À compléter'}</strong>
        </li>)}</ul>}
      <Link to={home}>Retrouver mes brouillons dans l’espace formateur</Link>
      <IssuedList rows={info.issued} entity={info.entity_id} recent/>
    </div>}
  </section>;
}

import {createContext, useContext, useEffect, useState} from 'react';
import {flushSync} from 'react-dom';
import {supabase} from '../lib/supabaseClient';
import {billingEnabled,durablePilot} from './config';
import {pilotDeadline} from './pilotSession';

// No browser flag or saved roster. A different scope remounts just the
// financial views, including after a change of role or company.
export const PilotScope = createContext(null);
export const usePilotScope = () => useContext(PilotScope);

// Keep only the authorized issuer, never a document or customer from another tab.
export function issuerQuery(scope,search){
  if(!scope)return '';
  const ids=new URLSearchParams(search).getAll('emetteur');
  if(ids.length!==1)return '';
  const grants=JSON.parse(scope);
  return grants.length>1&&grants.some(([id])=>id===ids[0])?'?emetteur='+encodeURIComponent(ids[0]):'';
}

function readScope(rows,accountId,trainerId){
  if(!Array.isArray(rows)||!rows.length)return null;
  const ids=new Set();
  for(const row of rows){
    if(row?.account_id!==accountId||row.trainer_id!==trainerId||
       typeof row.entity_id!=='string'||!row.entity_id||ids.has(row.entity_id)||
       !['owner','editor','reader'].includes(row.permission))return null;
    ids.add(row.entity_id);
  }
  return JSON.stringify(rows.map(row=>[row.entity_id,row.permission]));
}

// undefined while checking a direct link, null for a denied or failed check.
// TrainerWorkspace is keyed by account, trainer and sign-in session.
export function usePilotAccess(session,trainerId,pathname){
  const accountId=session?.user?.id,expiresAt=billingEnabled?pilotDeadline(session):0;
  const [paused,setPaused]=useState(false);
  const [scope,setScope]=useState(undefined);
  const billingRoute=/^\/formateur\/facturation(?:\/|$)/.test(pathname);
  const eligible=!!(billingEnabled&&accountId&&trainerId&&expiresAt);
  useEffect(()=>{
    if(!eligible)return;
    let active=true,suspended=false,current=null;
    const valid=()=>active&&!suspended&&navigator.onLine!==false&&Date.now()<expiresAt;
    function cancel(){
      if(!current)return;
      clearTimeout(current.timer);
      current.controller.abort();
      current=null;
    }
    function deny(){
      cancel();
      setScope(null);
      setPaused(false);
    }
    async function refresh(){
      if(!valid()){if(active&&!suspended)deny();return;}
      cancel();
      if(document.visibilityState!=='visible'){setPaused(true);return;}
      const request={controller:new AbortController()};
      current=request;
      request.timer=setTimeout(()=>{if(current===request)deny();},6000);
      let next=null;
      try{
        const access=durablePilot?supabase.rpc('trainer_billing_access',{}):
          supabase.schema('billing_api').from('pilot_access')
            .select('account_id,trainer_id,entity_id,permission').order('entity_id');
        const {status,error,data}=await access.abortSignal(request.controller.signal);
        if(status===200&&!error)next=readScope(data,accountId,trainerId);
      }catch{ /* A failed check cannot grant or extend access. */ }
      if(!active||current!==request)return;
      clearTimeout(request.timer);
      current=null;
      if(!valid()){deny();return;}
      if(document.visibilityState!=='visible'){setPaused(true);return;}
      setScope(next);
      setPaused(false);
    }
    function visible(){
      if(document.visibilityState==='visible')refresh();
    }
    function visibility(){
      if(document.visibilityState==='visible'){refresh();return;}
      // Keep unsaved input only in the mounted form. Hide it before the
      // next frame and require a new grant before making it interactive.
      cancel();
      flushSync(()=>setPaused(true));
    }
    function hide(){
      suspended=true;
      cancel();
      // Remove the page and its loaded data before a back/forward cache snapshot.
      flushSync(()=>setScope(undefined));
    }
    function show(event){
      if(event.persisted||suspended){suspended=false;refresh();}
    }
    refresh();
    const poll=setInterval(visible,30000);
    const expiry=setTimeout(deny,Math.max(0,expiresAt-Date.now()));
    window.addEventListener('offline',deny);
    window.addEventListener('online',refresh);
    window.addEventListener('focus',visible);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      active=false;
      cancel();
      clearTimeout(expiry);
      clearInterval(poll);
      window.removeEventListener('offline',deny);
      window.removeEventListener('online',refresh);
      window.removeEventListener('focus',visible);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',show);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[eligible,accountId,trainerId,expiresAt,billingRoute]);
  const current=eligible&&Date.now()<expiresAt;
  return {scope:current?scope:null,paused:current&&paused};
}

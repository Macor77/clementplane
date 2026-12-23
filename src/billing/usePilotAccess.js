import {createContext, useContext, useEffect, useRef, useState} from 'react';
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

const validUUID=id=>typeof id==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

// A submit may return a new owner grant. A lookup or a poll of a pending
// declaration cannot open the workspace, even if it includes an entity ID.
export function readActivation({status,error,data},accountId,trainerId){
  if(status!==200||error||data?.state!=='activated'||data.permission!=='owner'||
     !validUUID(data.entity_id)||!readScope([data],accountId,trainerId))return null;
  return {state:'activated',permission:'owner',account_id:accountId,trainer_id:trainerId,entity_id:data.entity_id};
}

// An invitation never goes into PilotScope. Like grants it must belong to
// the mounted identity, even when another tab has switched accounts.
export function readEnrollment({status,error,data},accountId,trainerId){
  if(status!==200||error||data?.account_id!==accountId||data?.trainer_id!==trainerId)return null;
  const identity={account_id:accountId,trainer_id:trainerId,notifications_enabled:data.notifications_enabled===true,
    lookup_enabled:data.lookup_enabled===true};
  if(data.state==='invited')return {...identity,state:'invited'};
  const {state,siren,legal_name,address,reason_code,revision,review_note}=data;
  if(!['pending','correction','refused'].includes(state)||typeof siren!=='string'||!/^\d{9}$/.test(siren)||
     typeof legal_name!=='string'||!legal_name.trim()||typeof address!=='string'||!address.trim())return null;
  if(revision!=null&&!validUUID(revision))return null;
  if(state==='correction'&&(!revision||!['address','siren','legal_name'].includes(reason_code)))return null;
  if(state==='refused'&&(!revision||!['authority','duplicate','ineligible'].includes(reason_code)))return null;
  const note=state==='correction'&&typeof review_note==='string'&&[...review_note].length<=280?review_note.trim():'';
  return {...identity,state,siren,legal_name,address,revision,reason_code:state==='pending'?null:reason_code,review_note:note};
}

// undefined while checking a direct link, null for a denied or failed check.
// TrainerWorkspace is keyed by account, trainer and sign-in session.
export function usePilotAccess(session,trainerId,pathname){
  const accountId=session?.user?.id,expiresAt=billingEnabled?pilotDeadline(session):0;
  const [paused,setPaused]=useState(false);
  const [scope,setScope]=useState(undefined);
  const [enrollment,setEnrollment]=useState(null);
  const cancelPoll=useRef(null);
  function onSubmitted(value){
    if(!enrollment||paused||!durablePilot||Date.now()>=expiresAt||
       value.account_id!==accountId||value.trainer_id!==trainerId)return;
    const grant=value.state==='activated'&&value.permission==='owner'&&validUUID(value.entity_id)
      ?readScope([value],accountId,trainerId):null;
    if(!grant&&value.state!=='pending')return;
    // A poll started before the commit, including its timeout, cannot
    // displace the new grant or revert the request to its prior revision.
    cancelPoll.current?.();
    setScope(grant);
    setEnrollment(grant?null:value);
  }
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
    cancelPoll.current=cancel;
    function deny(){
      cancel();
      setScope(null);
      setEnrollment(null);
      setPaused(false);
    }
    async function refresh(){
      if(!valid()){if(active&&!suspended)deny();return;}
      cancel();
      if(document.visibilityState!=='visible'){setPaused(true);return;}
      const request={controller:new AbortController()};
      current=request;
      request.timer=setTimeout(()=>{if(current===request)deny();},6000);
      let next=null,invitation=null;
      try{
        const access=durablePilot?supabase.rpc('trainer_billing_access',{}):
          supabase.schema('billing_api').from('pilot_access')
            .select('account_id,trainer_id,entity_id,permission').order('entity_id');
        const {status,error,data}=await access.abortSignal(request.controller.signal);
        if(status===200&&!error){
          next=readScope(data,accountId,trainerId);
          if(durablePilot&&Array.isArray(data)&&data.length===0&&valid()&&current===request){
            const result=await supabase.rpc('trainer_billing_enrollment',{p_action:'status',p_args:{}})
              .abortSignal(request.controller.signal);
            invitation=readEnrollment(result,accountId,trainerId);
          }
        }
      }catch{ /* A failed check cannot grant or extend access. */ }
      if(!active||current!==request)return;
      clearTimeout(request.timer);
      current=null;
      if(!valid()){deny();return;}
      if(document.visibilityState!=='visible'){setPaused(true);return;}
      setScope(next);
      setEnrollment(invitation);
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
      flushSync(()=>{setScope(undefined);setEnrollment(null);});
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
      cancelPoll.current=null;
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
  return {scope:current?scope:null,paused:current&&paused,
    enrollment:current&&scope===null?enrollment:null,onSubmitted};
}

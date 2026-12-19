import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {supabase} from '../lib/supabaseClient';
import {billingEnabled} from './config';
import {pilotDeadline} from './pilotSession';

// No browser flag or saved roster. A different scope remounts just the
// financial views, including after a change of role or company.
export const PilotScope = createContext(null);
export const usePilotScope = () => useContext(PilotScope);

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
  const [locked,setLocked]=useState(false),[revealing,setRevealing]=useState(false);
  const controls=useRef(null),blurred=useRef(false);
  const billingRoute=/^\/formateur\/facturation(?:\/|$)/.test(pathname);
  const eligible=!!(billingEnabled&&accountId&&trainerId&&expiresAt);
  useEffect(()=>{
    if(!eligible)return;
    let active=true,suspended=false,current=null,printing=false;
    if(!billingRoute)blurred.current=false;
    const background=()=>document.visibilityState!=='visible'||blurred.current;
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
      setRevealing(false);
      setPaused(false);
    }
    async function refresh(unlock=false){
      // A poll or focus event must never release the voluntary mask.
      if(current?.unlock&&!unlock)return;
      if(!valid()){if(active&&!suspended)deny();return;}
      cancel();
      if(background()){setPaused(true);return;}
      setRevealing(unlock);
      const request={controller:new AbortController(),unlock};
      current=request;
      request.timer=setTimeout(()=>{if(current===request)deny();},6000);
      let next=null;
      try{
        const {status,error,data}=await supabase.schema('billing_api').from('pilot_access')
          .select('account_id,trainer_id,entity_id,permission').order('entity_id')
          .abortSignal(request.controller.signal);
        if(status===200&&!error)next=readScope(data,accountId,trainerId);
      }catch{ /* A failed check cannot grant or extend access. */ }
      if(!active||current!==request)return;
      clearTimeout(request.timer);
      current=null;
      if(!valid()){deny();return;}
      setRevealing(false);
      if(background()){setPaused(true);return;}
      if(next&&request.unlock)setLocked(false);
      setScope(next);
      setPaused(false);
    }
    function visible(){
      if(!background())refresh();
    }
    function focus(){
      blurred.current=false;
      visible();
    }
    function cover(manual=false){
      cancel();
      window.dispatchEvent(new Event('cp-billing-masked'));
      flushSync(()=>{
        setRevealing(false);
        if(manual)setLocked(true);
        else setPaused(true);
      });
    }
    function blur(event){
      // No capture: moving between form controls must not cover the page.
      // An embedded preview can receive focus without leaving the app.
      if(!billingRoute||event.target!==window||printing||
         !(navigator.maxTouchPoints>0||window.matchMedia('(pointer: coarse)').matches)||
         document.activeElement?.matches('iframe,object,embed'))return;
      blurred.current=true;
      cover();
    }
    function visibility(){
      if(document.visibilityState!=='visible'){cover();return;}
      if(document.hasFocus())blurred.current=false;
      visible();
    }
    const beforePrint=()=>{printing=true;};
    const afterPrint=()=>{printing=false;};
    controls.current={
      mask:()=>cover(true),
      reveal:()=>{if(!background())refresh(true);},
    };
    function hide(){
      suspended=true;
      cancel();
      // Remove the page and its loaded data before a back/forward cache snapshot.
      flushSync(()=>{setRevealing(false);setScope(undefined);});
    }
    function show(event){
      if(event.persisted||suspended){suspended=false;visibility();}
    }
    refresh();
    const poll=setInterval(visible,30000);
    const expiry=setTimeout(deny,Math.max(0,expiresAt-Date.now()));
    window.addEventListener('offline',deny);
    window.addEventListener('online',visible);
    window.addEventListener('focus',focus);
    window.addEventListener('blur',blur);
    window.addEventListener('beforeprint',beforePrint);
    window.addEventListener('afterprint',afterPrint);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      active=false;
      cancel();
      clearTimeout(expiry);
      clearInterval(poll);
      window.removeEventListener('offline',deny);
      controls.current=null;
      window.removeEventListener('online',visible);
      window.removeEventListener('focus',focus);
      window.removeEventListener('blur',blur);
      window.removeEventListener('beforeprint',beforePrint);
      window.removeEventListener('afterprint',afterPrint);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',show);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[eligible,accountId,trainerId,expiresAt,billingRoute]);
  const current=eligible&&Date.now()<expiresAt;
  return {scope:current?scope:null,paused:current&&paused,
    privacy:{locked,revealing,mask:()=>controls.current?.mask(),reveal:()=>controls.current?.reveal()}};
}

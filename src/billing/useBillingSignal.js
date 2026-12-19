import {useCallback,useLayoutEffect,useMemo,useRef} from 'react';

const paused=()=>new DOMException('Action interrompue. Vérifie le résultat avant de réessayer.','AbortError');

export function checkBillingAction(signal){
  signal?.throwIfAborted();
  if(document.visibilityState!=='visible'||navigator.onLine===false||
     document.querySelector('[data-pilot-paused]'))throw paused();
}

// Each mounted screen owns its interactive reads and follow-up work after writes.
// The initial page load is independent, so it can also run in a background tab.
// Create the controller on commit, including after StrictMode's cleanup.
export function useBillingSignal(screen){
  const instance=useMemo(()=>({screen}),[screen]);
  const live=useRef(null);
  useLayoutEffect(()=>{
    const current={instance,controller:new AbortController()};
    live.current=current;
    const pause=()=>current.controller.abort(paused());
    const visibility=()=>{if(document.visibilityState!=='visible')pause();};
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',pause);
    window.addEventListener('cp-billing-masked',pause);
    window.addEventListener('offline',pause);
    return ()=>{
      live.current=null;
      pause();
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',pause);
      window.removeEventListener('cp-billing-masked',pause);
      window.removeEventListener('offline',pause);
    };
  },[instance]);
  return useCallback(()=>{
    const current=live.current;
    if(current?.instance!==instance)throw paused();
    checkBillingAction();
    // Old promises keep their aborted signal even after a successful resume.
    if(current.controller.signal.aborted)current.controller=new AbortController();
    return current.controller.signal;
  },[instance]);
}

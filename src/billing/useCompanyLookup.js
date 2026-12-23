import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import {checkBillingAction} from './useBillingSignal';

export function validSiren(value){
  if(!/^\d{9}$/.test(value)||value==='000000000')return false;
  const sum=[...value].reduce((total,digit,index)=>{
    const n=Number(digit)*(index%2?2:1);
    return total+(n>9?n-9:n);
  },0);
  return sum%10===0;
}

function readCompany({data,error},siren){
  if(error||data?.siren!==siren||typeof data.lookup_id!=='string'||
     !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(data.lookup_id))return null;
  const {status,lookup_id,legal_name,address,siret,ape,legal_category}=data;
  if(['closed','manual','unavailable'].includes(status))return {status,lookup_id};
  if(status!=='active'||typeof legal_name!=='string'||!legal_name.trim()||legal_name.length>250||
      typeof address!=='string'||!address.trim()||address.length>500||
      typeof siret!=='string'||!/^\d{14}$/.test(siret)||!siret.startsWith(siren)||
      typeof ape!=='string'||ape.length>20||typeof legal_category!=='string'||legal_category.length>200)return null;
  return {status,lookup_id,legal_name,address,siret,ape,legal_category};
}

// The server owns the lookup result. The browser sends the opaque reference
// back with the declaration, never an assertion about the company's status.
export function useCompanyLookup({account_id,trainer_id},screenSignal,setDraft){
  const [result,setResult]=useState(null);
  const pending=useRef(null);
  const stop=useCallback(()=>{
    const request=pending.current;
    pending.current=null;
    if(!request)return;
    clearTimeout(request.timer);
    request.controller.abort();
  },[]);
  useLayoutEffect(()=>stop,[stop,screenSignal]);

  function reset(status){
    stop();
    setResult(status?{status}:null);
  }

  function search(siren,delay=0){
    if(!validSiren(siren)){reset('invalid');return;}
    reset(delay?'scheduled':'searching');
    const request={controller:new AbortController()};
    pending.current=request;
    request.timer=setTimeout(async()=>{
      if(pending.current!==request)return;
      setResult({status:'searching'});
      let signal;
      const fallback=()=>{if(pending.current===request)reset('unavailable');};
      try{
        signal=screenSignal();
        signal.addEventListener('abort',fallback,{once:true});
        // End the loading state even if the SDK stalls before issuing a fetch.
        request.timer=setTimeout(fallback,7200);
        const response=await supabase.functions.invoke('billing-company',{
          body:{account_id,trainer_id,siren},signal:request.controller.signal,
        });
        if(pending.current!==request)return;
        checkBillingAction(signal);
        const company=readCompany(response,siren);
        if(!company){fallback();return;}
        clearTimeout(request.timer);
        pending.current=null;
        setResult(company);
        if(company.status==='active'){
          setDraft({siren,legal_name:company.legal_name,address:company.address});
        }
      }catch{fallback();}
      finally{signal?.removeEventListener('abort',fallback);}
    },delay);
  }
  return {result,reset,search};
}

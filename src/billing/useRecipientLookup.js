import {useEffect,useMemo,useState} from 'react';
import {eligibleRecipient,fixtureChoices} from '../../services/billing/recipient-directory.mjs';
import {rpc} from './client';

// A lookup belongs to one opening of this customer. Returning from B to A
// must not restore A's previous answer, even during the first render.
export function useRecipientLookup(entity,customer,onSingle){
  const [completion,finish]=useState(null),[attempt,retry]=useState(0);
  const eligible=eligibleRecipient(customer),invoice=!onSingle;
  const {id,siren,revision}=customer||{};
  const key=useMemo(()=>({entity,id,siren,revision,eligible,attempt}),[entity,id,siren,revision,eligible,attempt]);
  useEffect(()=>{
    if(!eligible)return;
    const controller=new AbortController();
    let expiry;
    const timer=setTimeout(async()=>{
      expiry=setTimeout(()=>{controller.abort();finish({key,result:{failed:true}});},8000);
      try{
        const reply=await rpc('fixture_recipient_directory',{p_entity:entity,p_siren:siren},controller.signal);
        if(controller.signal.aborted)return;
        const next=fixtureChoices(entity,siren,reply);
        if(onSingle&&next.addresses.length===1)onSingle(siren,next.addresses[0]);
        finish({key,result:next});
      }catch{
        if(!controller.signal.aborted)finish({key,result:{failed:true}});
      }finally{clearTimeout(expiry);}
    },invoice?0:300);
    return ()=>{clearTimeout(timer);clearTimeout(expiry);controller.abort();};
  },[key,eligible,entity,siren,invoice,onSingle]);
  const result=completion?.key===key?completion.result:null;
  return {eligible,result,retry:()=>retry(n=>n+1)};
}

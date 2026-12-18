import {useEffect,useMemo,useState} from 'react';
import {eligibleRecipient,fixtureChoices} from '../../services/billing/recipient-directory.mjs';
import {isExample} from '../../services/billing/directory-view.mjs';
import {directoryMode,readExample} from './publicDirectory';
import {rpc} from './client';

// A lookup belongs to one opening of this customer. Returning from B to A
// must not restore A's previous answer, even during the first render.
export function useRecipientLookup(entity,customer,onSingle){
  const [completion,finish]=useState(null),[attempt,retry]=useState(0);
  const [requested,request]=useState(null);
  const {id,siren,revision}=customer||{};
  const example=isExample(customer);
  const eligible=eligibleRecipient(customer),invoice=!onSingle;
  const mode=example&&customer.category==='business'&&customer.country==='FR'&&id&&revision>0?directoryMode:null;
  const key=useMemo(()=>({entity,id,siren,revision,eligible,mode,attempt}),[entity,id,siren,revision,eligible,mode,attempt]);
  const lookup=eligible?key:mode&&requested?.key===key?requested:null;
  useEffect(()=>{
    if(!lookup)return;
    const controller=new AbortController();
    let expiry;
    const timer=setTimeout(async()=>{
      expiry=setTimeout(()=>{controller.abort();finish({lookup,result:{failed:true}});},mode?12500:8000);
      try{
        const next=mode?await readExample({entity,customer:id,revision},controller.signal):
          fixtureChoices(entity,siren,await rpc('fixture_recipient_directory',{p_entity:entity,p_siren:siren},controller.signal));
        if(controller.signal.aborted)return;
        if(!mode&&onSingle&&next.addresses.length===1)onSingle(siren,next.addresses[0]);
        finish({lookup,result:next});
      }catch(error){
        if(!controller.signal.aborted)finish({lookup,result:{failed:true,reason:error.message}});
      }finally{clearTimeout(expiry);}
    },invoice||mode?0:300);
    return ()=>{clearTimeout(timer);clearTimeout(expiry);controller.abort();};
  },[lookup,mode,entity,id,revision,siren,invoice,onSingle]);
  const result=lookup&&completion?.lookup===lookup?completion.result:null;
  return {eligible,example,mode,result,pending:!!lookup&&!result,
    retry:()=>mode?request({key}):retry(n=>n+1)};
}

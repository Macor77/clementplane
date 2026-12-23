// Server-only adapter. Supply the private billing schema with the caller's
// authenticated session. The caller never supplies a SIREN, URL or bearer to
// the provider. The test operator must separately allow each source of data.
import {createRecipientReader} from './providers/superpdp-directory.mjs';
import {directoryExampleNumber} from './directory-view.mjs';
import {fixtureSiren,recipientAddress} from './recipient-directory.mjs';

const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const denied=()=>Error('BILLING_DIRECTORY_SCOPE');

export function createRecipientService({billing,permit,request}){
  if(typeof billing?.rpc!=='function'||typeof permit!=='function'||typeof request!=='function')
    throw Error('BILLING_DIRECTORY_CONFIG');
  return async function lookup({entity,customer=null,document=null,signal}){
    if(!uuid(entity)||(customer===null)===(document===null)||!uuid(customer??document))throw denied();
    const params=Object.freeze({p_entity:entity,p_customer:customer,p_document:document});
    const deadline=AbortSignal.timeout(10000);
    const stop=signal?AbortSignal.any([signal,deadline]):deadline;
    async function resolve(){
      stop.throwIfAborted();
      try{
        const {data,error}=await billing.rpc('recipient_scope',params).abortSignal(stop);
        if(error||data?.entity!==entity||!uuid(data.actor)||!uuid(data.session)||
           !Number.isSafeInteger(data.revision)||data.revision<1||(data.customer??null)!==customer||
           (data.document??null)!==document||typeof data.siren!=='string'||!/^\d{9}$/.test(data.siren)||
           (document?!recipientAddress(data.siren,data.endpoint):data.endpoint!=null))throw denied();
        const scope=Object.freeze({actor:data.actor,session:data.session,entity,customer,document,
          revision:data.revision,siren:data.siren,endpoint:data.endpoint??null});
        if(await permit(scope)!==true)throw denied();
        return scope;
      }catch{throw denied();}
    }
    const before=await resolve();
    let first=true;
    const authorize=async()=>{
      if(first){first=false;return true;}
      const after=await resolve();
      return Object.keys(before).every(key=>before[key]===after[key]);
    };
    const read=createRecipientReader({authorize,request});
    const {addresses}=await read({...before,signal:stop});
    if(document){
      // Never return a substitute service for an already numbered invoice.
      const active=addresses.some(value=>value.toLowerCase()===before.endpoint.toLowerCase());
      return {entity,document,revision:before.revision,active};
    }
    return {entity,customer,revision:before.revision,siren:before.siren,addresses,
      state:!addresses.length?'missing':addresses.length===1?'single':'choose'};
  };
}

// A production rollout would need its own access policy. Here the only live
// lookup the rehearsal can make is the public example published by SUPER PDP.
export const publicExample=directoryExampleNumber;
export function createPublicDirectoryTrial({billing,entity,customer}){
  if(!uuid(entity)||!uuid(customer))throw denied();
  return createRecipientService({billing,request:globalThis.fetch,
    permit:scope=>scope.entity===entity&&scope.customer===customer&&scope.document===null&&
      scope.siren===publicExample&&!fixtureSiren(scope.siren)});
}

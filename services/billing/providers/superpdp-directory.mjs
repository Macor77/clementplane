// Server adapter for GET /v1.beta/french_directory/entries (1.45.0.beta).
// Inject both the trusted access check and transport. No credentials in the
// browser, no default network access, no calls to the registration endpoints.
import {activeAddresses} from '../recipient-directory.mjs';

export function createRecipientReader({authorize,request}){
  if(typeof authorize!=='function'||typeof request!=='function')throw Error('BILLING_DIRECTORY_CONFIG');
  return async function lookup({actor,session,entity,siren,signal}){
    if(typeof siren!=='string'||!/^\d{9}$/.test(siren)||
       [actor,session,entity].some(x=>typeof x!=='string'||!x.trim()))throw Error('BILLING_DIRECTORY_SCOPE');
    const context=Object.freeze({actor,session,entity,siren});
    const timeout=AbortSignal.timeout(8000);
    const stop=signal?AbortSignal.any([signal,timeout]):timeout;
    async function check(){
      stop.throwIfAborted();
      let allowed=false;
      try{allowed=await authorize(context);}catch{/* deny by default */}
      if(allowed!==true)throw Error('BILLING_DIRECTORY_SCOPE');
      stop.throwIfAborted();
    }
    await check();
    let addresses;
    try{
      const url='https://api.superpdp.tech/v1.beta/french_directory/entries?number='+siren;
      const response=await request(url,{
        method:'GET',headers:{Accept:'application/json'},cache:'no-store',redirect:'error',
        credentials:'omit',referrerPolicy:'no-referrer',signal:stop,
      });
      if(response.status===429)throw Error('BILLING_DIRECTORY_LIMIT');
      if(response.status!==200||response.redirected||(response.url&&response.url!==url)||
          response.headers.has('content-range')||
          !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw Error();
      const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
      let text='',size=0;
      try{
        for(;;){
          stop.throwIfAborted();
          const {value,done}=await reader.read();
          if(done)break;
          size+=value.byteLength;
          if(size>1048576)throw Error();
          text+=decoder.decode(value,{stream:true});
        }
        text+=decoder.decode();
      }finally{await reader.cancel().catch(()=>{});}
      addresses=activeAddresses(siren,JSON.parse(text));
    }catch(error){
      if(!stop.aborted&&error?.message==='BILLING_DIRECTORY_LIMIT')throw Error('BILLING_DIRECTORY_LIMIT');
      throw Error(stop.aborted?'BILLING_DIRECTORY_INTERRUPTED':'BILLING_DIRECTORY_UNAVAILABLE');
    }
    // A withdrawn pilot seat or a changed session invalidates an in-flight reply.
    await check();
    return {entity,siren,addresses};
  };
}

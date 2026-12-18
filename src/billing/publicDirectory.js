import {supabase} from '../lib/supabaseClient';
import {billingEnabled} from './config';
import {checkedDirectoryReply} from '../../services/billing/directory-view.mjs';

const mode=import.meta.env.VITE_BILLING_DIRECTORY_MODE;
export const directoryMode=billingEnabled&&globalThis.location?.origin==='http://127.0.0.1:4279'&&
  ['public','recorded'].includes(mode)?mode:null;

async function sessionToken(){
  const {data,error}=await supabase.auth.getSession();
  if(error||!data?.session?.access_token)throw Error('scope');
  return data.session.access_token;
}

// The browser never supplies a number or a provider credential. Only the
// local test relay receives the current local PostgREST authorization.
export async function readExample({entity,customer,revision},signal){
  if(!directoryMode)throw Error('scope');
  const token=await sessionToken();
  signal.throwIfAborted();
  const response=await fetch('/__billing/recipient-directory',{
    method:'POST',mode:'same-origin',cache:'no-store',credentials:'omit',
    redirect:'error',referrerPolicy:'origin',signal,
    headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({entity,customer,revision}),
  });
  if(response.status===401||response.status===403)throw Error('scope');
  if(response.status===429)throw Error('limit');
  if(response.status!==200||response.redirected||response.headers.has('content-range')||
     !/^application\/json(?:;|$)/i.test(response.headers.get('content-type')||''))throw Error('read');
  const reply=await response.json();
  if(await sessionToken()!==token)throw Error('scope');
  return checkedDirectoryReply({entity,customer,revision,mode:directoryMode},reply);
}

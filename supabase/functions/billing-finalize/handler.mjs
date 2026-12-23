import {renderPrintInvoice} from '../../../services/billing/invoice-layout.mjs';

const uuid=value=>typeof value==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const kinds=['invoice','credit'];
function httpsOrigin(value){
  try{return new URL(value).origin===value&&value.startsWith('https://');}
  catch{return false;}
}
function encoded(bytes){
  if(!bytes.length||bytes.length>8388608)throw Error();
  let binary='';
  for(let offset=0;offset<bytes.length;offset+=8192){
    binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
  }
  return btoa(binary);
}
async function readTicket(req){
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||
      req.headers.has('content-encoding')||Number(req.headers.get('content-length'))>256||!req.body)return;
  const buffer=new Uint8Array(256);
  let length=0;
  const reader=req.body.getReader();
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(length+value.length>256){await reader.cancel();return;}
    buffer.set(value,length);
    length+=value.length;
  }
  const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,length)));
  if(input&&Object.keys(input).length===1&&uuid(input.ticket))return input.ticket;
}

// No caller-controlled account, PDF, number, financial data, endpoint or
// forwarding headers. Only the second fixed operation uses server credentials.
export function createFinalizer({origin,url,anonKey,serviceKey,fetchImpl=fetch}){
  return async request=>{
    const headers=new Headers({'cache-control':'private, no-store','vary':'Origin'});
    const reply=(status,body)=>Response.json(body,{status,headers});
    const fail=status=>reply(status,{error:'BILLING_ISSUE_UNCONFIRMED'});
    if(!httpsOrigin(origin)||!httpsOrigin(url)||!anonKey||!serviceKey||
       anonKey===serviceKey||request.headers.get('origin')!==origin)return fail(403);
    headers.set('access-control-allow-origin',origin);
    if(request.method==='OPTIONS'){
      headers.set('access-control-allow-methods','POST, OPTIONS');
      headers.set('access-control-allow-headers','authorization, apikey, content-type, x-client-info, x-supabase-api-version');
      return new Response(null,{status:204,headers});
    }
    if(request.method!=='POST')return fail(405);
    const auth=request.headers.get('authorization');
    if(!/^Bearer [\w.-]+$/i.test(auth)||auth.slice(7)===serviceKey)return fail(401);
    const ticket=await readTicket(request).catch(()=>null);
    if(!ticket)return fail(400);
    async function rpc(name,body,key,authorization){
      const res=await fetchImpl(url+'/rest/v1/rpc/'+name,{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{'content-type':'application/json',apikey:key,authorization},
        body:JSON.stringify(body),
      });
      if(!res.ok)throw Error();
      return res.json();
    }
    try{
      const data=await rpc('trainer_billing_issue',{p_action:'render',p_args:{p_ticket:ticket}},anonKey,auth);
      if(!uuid(data?.account_id))return fail(403);
      let result=data.completed;
      if(!result){
        const s=data.snapshot;
        if(data.ticket!==ticket||!(Date.parse(data.expires_at)>Date.now())||
           !uuid(s?.document_id)||!uuid(s.entity_id)||!kinds.includes(s.kind)||
           s.version!==2||s.print_layout!==2||s.simulation!==false||!s.number||!s.issued_on||
           !Number.isFinite(s.amounts?.gross)||!s.amounts?.lines?.length)return fail(409);
        const pdf=await renderPrintInvoice(s,{issued:true});
        result=await rpc('trainer_billing_finalize',
          {p_ticket:ticket,p_account:data.account_id,p_pdf:encoded(pdf)},serviceKey,'Bearer '+serviceKey);
        if(result?.id!==s.document_id||result?.number!==s.number||result?.kind!==s.kind)return fail(409);
      }
      if(!uuid(result.id)||!kinds.includes(result.kind)||typeof result.number!=='string'||!result.number)return fail(409);
      return reply(200,{id:result.id,kind:result.kind,number:result.number});
    }catch{
      // The write may have committed even after a timeout. No automatic retry.
      return fail(409);
    }
  };
}

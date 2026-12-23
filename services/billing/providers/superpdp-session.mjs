// Server-only read. An OAuth token alone does not establish a company link.
// Limit the projection to the two fields needed by the delegation flow.
const endpoint='https://api.superpdp.tech/v1.beta/oauth2_sessions/me';
const denied=()=>Error('BILLING_DELEGATION_SESSION');
export function sessionReader(request){
  if(typeof request!=='function')throw denied();
  return async access=>{
    if(typeof access!=='string'||access.length>8192||!/^[A-Za-z0-9._~+/-]+=*$/.test(access))throw denied();
    try{
      const response=await request(endpoint,{
        method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+access},
        cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
        signal:AbortSignal.timeout(8000),
      });
      if(response.status!==200||response.redirected||response.headers.has('content-range')||
        (response.url&&response.url!==endpoint)||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw denied();
      const parts=[];
      let size=0;
      for await(const part of response.body){
        size+=part.byteLength;
        if(size>16384)throw denied();
        parts.push(part);
      }
      const {client_id,company_verification_status}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));
      if(typeof client_id!=='string'||!client_id.trim()||
        !['verified','needs_review','failed'].includes(company_verification_status))throw denied();
      return {client_id,company_verification_status};
    }catch{throw denied();}
  };
}

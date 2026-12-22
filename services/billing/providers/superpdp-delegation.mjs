/** Server-only rehearsal of one editor application serving several owners.
 * An injected fake OAuth client is mandatory. No fetch, no environment keys,
 * no persistence, no real redirect and no authority to deposit a document.
 */
import {createHash,randomBytes} from 'node:crypto';

const clientId='fixture-clementplane';
const redirectUri='https://clementplane.invalid/fixture/return';
const nonce=()=>randomBytes(32).toString('base64url');
const safe=s=>typeof s==='string'&&s.length>0&&s.length<=512&&!/[\s\x00-\x1f]/.test(s);
const error=name=>new Error('BILLING_DELEGATION_'+name);
const binding=({actor,entity})=>JSON.stringify([actor,entity]);

export function rehearseDelegation({oauth,eligible,now=Date.now}){
  if(typeof eligible!=='function'||!['exchange','session','company','refresh','revoke'].every(k=>typeof oauth?.[k]==='function'))
    throw error('CONFIGURATION');
  const pending=new Map(),connections=new Map(),busy=new Set();
  async function allowed(ctx){
    if(!ctx||![ctx.actor,ctx.entity,ctx.session].every(safe)||!Number.isSafeInteger(ctx.companyId)||ctx.companyId<1)
      throw error('SCOPE');
    let ok=false;
    try{ok=await eligible(ctx);}catch{/* fail closed */}
    if(ok!==true)throw error('SCOPE');
  }
  async function exclusive(ctx,work){
    const key=binding(ctx);
    if(busy.has(key))throw error('BUSY');
    busy.add(key);
    try{return await work(key);}finally{busy.delete(key);}
  }
  async function discard(refresh){
    if(!safe(refresh))return false;
    try{return (await oauth.revoke({token_type_hint:'refresh_token',token:refresh}))===true;}
    catch{return false;}
  }
  async function verified(ctx,tokens,previous){
    try{
      if(!safe(tokens?.access_token)||!safe(tokens.refresh_token)||tokens.refresh_token===previous||
         tokens.access_token===tokens.refresh_token||tokens.token_type?.toLowerCase()!=='bearer'||
         !Number.isSafeInteger(tokens.expires_in)||tokens.expires_in<=0)throw error('TOKENS');
      const session=await oauth.session(tokens.access_token);
      if(session?.client_id!==clientId)throw error('CLIENT');
      await allowed(ctx);
      if(session.company_verification_status==='needs_review'){
        // Keep only the rotating token and the expected ID. No company or
        // invoice reads until the provider confirms the relationship.
        return {refresh:tokens.refresh_token,companyId:ctx.companyId,phase:'pending_verification'};
      }
      if(session.company_verification_status!=='verified')throw error('COMPANY');
      const company=await oauth.company(tokens.access_token);
      if(company?.env!=='sandbox'||company.id!==ctx.companyId)throw error('COMPANY');
      await allowed(ctx);
      return {refresh:tokens.refresh_token,companyId:company.id,phase:'linked'};
    }catch{
      const revoked=await discard(tokens?.refresh_token);
      throw error(revoked?'NOT_VERIFIED':'REVIEW');
    }
  }
  async function start(context){
    const ctx=Object.freeze({...context});
    await allowed(ctx);
    return exclusive(ctx,key=>{
      if(connections.has(key))throw error('ALREADY_LINKED');
      for(const [id,p] of pending)if(p.key===key||p.expires<=now())pending.delete(id);
      const state=nonce(),verifier=nonce();
      pending.set(state,{key,ctx,verifier,expires:now()+300000});
      // Parameters only. Never return the verifier or embed a user identifier.
      return {response_type:'code',client_id:clientId,redirect_uri:redirectUri,state,
        code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url'),
        superpdp_send_and_receive:'send'};
    });
  }
  async function finish(context,callback){
    const ctx=Object.freeze({...context});
    const {state,code,error:refusal}=callback??{};
    const p=pending.get(state);
    if(!p||p.key!==binding(ctx)||p.ctx.session!==ctx.session||p.ctx.companyId!==ctx.companyId)
      throw error('RETURN');
    pending.delete(state); // consume synchronously before any asynchronous work
    if(p.expires<=now())throw error('EXPIRED');
    if(refusal==='access_denied'&&code===undefined)return {phase:'cancelled'};
    if(refusal!==undefined||!safe(code))throw error('RETURN');
    return exclusive(ctx,async key=>{
      await allowed(ctx);
      let tokens;
      try{tokens=await oauth.exchange({client_id:clientId,redirect_uri:redirectUri,
        grant_type:'authorization_code',code,code_verifier:p.verifier});}
      catch{throw error('REVIEW');}
      const connection=await verified(ctx,tokens);
      connections.set(key,connection);
      return {phase:connection.phase,transmission:false};
    });
  }
  async function manage(context,action){
    const ctx=Object.freeze({...context});
    await allowed(ctx);
    return exclusive(ctx,async key=>{
      const current=connections.get(key);
      if(!current||current.companyId!==ctx.companyId)throw error('NOT_LINKED');
      if(action==='disconnect'){
        // Retire locally before attempting remote revocation.
        connections.delete(key);
        return {phase:await discard(current.refresh)?'revoked':'review'};
      }
      if(action!=='refresh')throw error('ACTION');
      connections.delete(key);
      let next;
      try{next=await oauth.refresh({client_id:clientId,grant_type:'refresh_token',refresh_token:current.refresh});}
      catch{throw error('REVIEW');} // a lost reply must never replay a rotating token
      const connection=await verified(ctx,next,current.refresh);
      connections.set(key,connection);
      return {phase:connection.phase,transmission:false};
    });
  }
  return Object.freeze({start,finish,manage});
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sessionReader} from '../../services/billing/providers/superpdp-session.mjs';
import {rehearseDelegation} from '../../services/billing/providers/superpdp-delegation.mjs';

const a={actor:'camille',entity:'atelier',companyId:7,session:'session-A'};
const b={actor:'lou',entity:'formations',companyId:9,session:'session-B'};
const linked={phase:'linked',transmission:false};
function fixture(){
  let time=0;
  const grants=new Map(),revoked=[],exchanges=[],renewals=[];
  const tokens=(id,n)=>({access_token:'access-'+id+'-'+n,refresh_token:'refresh-'+id+'-'+n,expires_in:1800,token_type:'Bearer'});
  const oauth={
    exchange:async params=>{
      exchanges.push(params);
      const proof=grants.get(params.code);
      if(!proof||proof.challenge!==createHash('sha256').update(params.code_verifier).digest('base64url'))
        throw Error('private-fixture');
      grants.delete(params.code);
      return tokens(proof.id,1);
    },
    session:sessionReader(async()=>Response.json({client_id:'fixture-clementplane',company_verification_status:'verified'})),
    company:async access=>({env:'sandbox',id:Number(access.split('-')[1])}),
    refresh:async ({refresh_token:token})=>{
      renewals.push(token);
      const [,id,n]=token.split('-');
      return tokens(id,Number(n)+1);
    },
    revoke:async request=>{revoked.push(request);return true;}
  };
  const enabled=new Set([a.actor,b.actor]);
  const flow=rehearseDelegation({oauth,eligible:ctx=>enabled.has(ctx.actor),now:()=>time});
  async function begin(ctx=a,id=ctx.companyId){
    const params=await flow.start(ctx);
    const code='trial-'+params.state;
    grants.set(code,{challenge:params.code_challenge,id});
    return {params,callback:{state:params.state,code}};
  }
  return {begin,flow,oauth,revoked,exchanges,renewals,enabled,expire:()=>{time+=300000;}};
}

test('deux entreprises, une application, réponses dans l’ordre inverse, aucun secret rendu',async()=>{
  const {flow,begin,revoked,exchanges}=fixture();
  const x=await begin(a),y=await begin(b);
  assert.equal(x.params.client_id,y.params.client_id);
  assert.notEqual(x.params.state,y.params.state);
  assert.notEqual(x.params.code_challenge,y.params.code_challenge);
  assert.equal(x.params.superpdp_send_and_receive,'send');
  assert.equal(x.params.code_challenge_method,'S256');
  assert.doesNotMatch(JSON.stringify(x.params),/secret|verifier|login_hint|scope|camille|atelier|directory_entry/);
  assert.deepEqual(await flow.finish(b,y.callback),linked);
  assert.deepEqual(await flow.finish(a,x.callback),linked);
  assert.equal(exchanges[1].redirect_uri,x.params.redirect_uri);
  assert.equal(exchanges[1].grant_type,'authorization_code');
  await assert.rejects(flow.start(a),/ALREADY_LINKED/);
  assert.deepEqual(await flow.manage(a,'disconnect'),{phase:'revoked'});
  assert.deepEqual(revoked,[{token_type_hint:'refresh_token',token:'refresh-7-1'}]);
  await assert.rejects(flow.manage(a,'refresh'),/NOT_LINKED/);
  assert.deepEqual(await flow.manage(b,'refresh'),linked);
});
test('retour à usage unique et lié à la session, au propriétaire et à son entreprise',async()=>{
  const {begin,flow,exchanges}=fixture();
  const {callback}=await begin();
  for(const ctx of [b,{...a,actor:b.actor},{...a,entity:b.entity},{...a,session:b.session},{...a,companyId:9}])
    await assert.rejects(flow.finish(ctx,callback),/RETURN/);
  const two=await Promise.allSettled([flow.finish(a,callback),flow.finish(a,callback)]);
  assert.deepEqual(two.map(r=>r.status),['fulfilled','rejected']);
  assert.equal(exchanges.length,1);
});
test('annulation, remplacement et expiration ne demandent aucun jeton',async()=>{
  const {begin,expire,flow,exchanges}=fixture();
  const old=await begin(),current=await begin();
  await assert.rejects(flow.finish(a,old.callback),/RETURN/);
  assert.deepEqual(await flow.finish(a,{state:current.params.state,error:'access_denied'}),{phase:'cancelled'});
  await assert.rejects(flow.finish(a,current.callback),/RETURN/);
  const due=await begin();expire();
  await assert.rejects(flow.finish(a,due.callback),/EXPIRED/);
  assert.equal(exchanges.length,0);
});
test('autre société, production et retrait du pilote pendant le retour ne créent aucun lien',async()=>{
  for(const mode of ['company','live','disabled']){
    const {flow,begin,oauth,enabled,revoked}=fixture();
    const {callback}=await begin(a,mode==='company'?9:7);
    if(mode==='live')oauth.company=async()=>({env:'production',id:7});
    if(mode==='disabled')oauth.company=async()=>{enabled.clear();return {env:'sandbox',id:7};};
    await assert.rejects(flow.finish(a,callback),/NOT_VERIFIED/);
    assert.equal(revoked.length,1);
    enabled.add(a.actor);
    await assert.rejects(flow.manage(a,'refresh'),/NOT_LINKED/);
  }
});
test('rotation sérialisée et retrait du dernier jeton uniquement',async()=>{
  const {begin,flow,renewals,revoked}=fixture();
  await flow.finish(a,(await begin()).callback);
  const pair=await Promise.allSettled([flow.manage(a,'refresh'),flow.manage(a,'refresh')]);
  assert.equal(pair.filter(x=>x.status==='fulfilled').length,1);
  assert.deepEqual(renewals,['refresh-7-1']);
  await flow.manage(a,'refresh');
  assert.deepEqual(renewals,['refresh-7-1','refresh-7-2']);
  await flow.manage(a,'disconnect');
  assert.equal(revoked[0].token,'refresh-7-3');
});
test('réponse perdue ou rotation absente, pas de réutilisation et erreur sans contenu sensible',async()=>{
  for(const mode of ['lost','unchanged','revoke']){
    const {begin,flow,oauth}=fixture();
    await flow.finish(a,(await begin()).callback);
    if(mode==='revoke'){
      oauth.revoke=async()=>{throw Error('private-fixture');};
      assert.deepEqual(await flow.manage(a,'disconnect'),{phase:'review'});
    }else{
      oauth.refresh=async()=>{if(mode==='lost')throw Error('private-fixture');
        return {token_type:'Bearer',expires_in:1800,access_token:'access-7-2',refresh_token:'refresh-7-1'};};
      await assert.rejects(flow.manage(a,'refresh'),/^Error: BILLING_DELEGATION_(REVIEW|NOT_VERIFIED)$/);
    }
    await assert.rejects(flow.manage(a,'refresh'),/NOT_LINKED/);
  }
});

test('Une autorisation en cours de vérification reste sans accès, puis le prestataire valide l’entreprise',async()=>{
  const {flow,begin,oauth,exchanges,renewals}=fixture();
  const read=oauth.company;
  let companies=0;
  oauth.company=async token=>{companies++;return read(token);};
  oauth.session=async()=>({client_id:'fixture-clementplane',company_verification_status:'needs_review'});
  const waiting={phase:'pending_verification',transmission:false};
  assert.deepEqual(await flow.finish(a,(await begin()).callback),waiting);
  assert.equal(companies,0);
  await assert.rejects(flow.start(a),/ALREADY_LINKED/);
  assert.deepEqual(await flow.manage(a,'refresh'),waiting);
  assert.equal(companies,0);
  oauth.session=async()=>({client_id:'fixture-clementplane',company_verification_status:'verified'});
  assert.deepEqual(await flow.manage(a,'refresh'),linked);
  assert.equal(exchanges.length,1);
  assert.equal(companies,1);
  assert.deepEqual(renewals,['refresh-7-1','refresh-7-2']);
});
test('Refus, application différente, perte du droit et statut inconnu bloquent avant la lecture de société',async()=>{
  for(const mode of ['failed','other','unavailable','disabled','unknown',null]){
    const {flow,begin,oauth,revoked,enabled}=fixture();
    const {callback}=await begin();
    let called=false;
    oauth.company=async()=>{called=true;return {env:'sandbox',id:7};};
    oauth.session=async()=>{
      if(mode==='unavailable')throw Error('private-fixture');
      if(mode==='disabled')enabled.clear();
      return {client_id:mode==='other'?'other':'fixture-clementplane',
        company_verification_status:['other','disabled'].includes(mode)?'verified':mode};
    };
    await assert.rejects(flow.finish(a,callback),{message:'BILLING_DELEGATION_NOT_VERIFIED'});
    assert.equal(called,false);
    assert.equal(revoked.length,1);
    enabled.add(a.actor);
    await assert.rejects(flow.manage(a,'refresh'),/NOT_LINKED/);
  }
});
test('Lecture de session limitée à la bonne URL et aux champs utiles, erreur sans jeton ni identité',async()=>{
  const data={client_id:'fixture-clementplane',company_verification_status:'verified'};
  const read=sessionReader(async(url,init)=>{
    assert.equal(url,'https://api.superpdp.tech/v1.beta/oauth2_sessions/me');
    assert.equal(init.method,'GET');
    assert.equal(init.headers.Authorization,'Bearer test-token');
    assert.equal(init.redirect,'error');
    assert.equal(init.credentials,'omit');
    return Response.json({...data,user_name:'Fictif',extra:'do not expose'});
  });
  assert.deepEqual(await read('test-token'),data);
  for(const request of [()=>Response.json(data,{status:206}),
    ()=>Response.json(data,{headers:{'Content-Range':'0-0/2'}}),
    ()=>Response.json({...data,extra:'a'.repeat(16384)}),
    ()=>new Response('private-fixture',{status:403}),
    ()=>Response.json({...data,company_verification_status:'unconfirmed'}),
    ()=>{throw Error('test-token');}]){
    await assert.rejects(sessionReader(request)('test-token'),{message:'BILLING_DELEGATION_SESSION'});
  }
});

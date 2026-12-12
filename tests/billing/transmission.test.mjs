import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createSuperPdpSandboxProvider} from '../../services/billing/providers/superpdp-sandbox.mjs';
import {prepareInvoiceMail,transmissionLabel} from '../../services/billing/providers/brevo-fixture.mjs';

const xml='<Invoice><Note>Simulation Clementplane</Note></Invoice>';
const expectedHash=createHash('sha256').update(xml).digest('hex');
function rehearsal(reply,env='sandbox') {
  const posts=[];let claimed=false;
  const provider=createSuperPdpSandboxProvider({expectedCompanyId:12,getAccessToken:async()=>'fictif',request:async(url,options)=>{
    if(options.method==='GET')return {ok:true,json:async()=>({id:12,env})};
    posts.push({url:new URL(url),options});return reply();
  }});
  const args={xml,expectedHash,externalId:randomUUID(),claimOnce:async()=>{if(claimed)return false;claimed=true;return true;}};
  return {posts,submit:(changes={})=>provider.submitInvoice({...args,...changes})};
}
test('POST XML sandbox conforme au contrat, une tentative concurrente, réception technique',async()=>{
  const f=rehearsal(()=>({ok:true,status:200,json:async()=>({id:3,company_id:12,direction:'out'})}));
  const results=await Promise.all([f.submit(),f.submit()]);
  assert.deepEqual(results.map(x=>x.state).sort(),['reconciliation_required','submitted']);
  const [p]=f.posts;assert.equal(f.posts.length,1);assert.equal(p.url.pathname,'/v1.beta/invoices');
  assert.equal(p.url.searchParams.get('processing_rule'),'B2B');assert.equal(p.options.headers['Content-Type'],'application/xml');
  assert.equal(p.options.body,xml);
});
test('timeout, erreur serveur et identifiant inattendu imposent un rapprochement sans nouvel envoi',async()=>{
  for(const reply of [()=>{throw Error('timeout');},()=>({ok:false,status:500}),()=>({ok:true,json:async()=>({id:3,direction:'in',company_id:12})})]){
    const f=rehearsal(reply);assert.equal((await f.submit()).state,'reconciliation_required');
    await f.submit();assert.equal(f.posts.length,1);
  }
  assert.equal((await rehearsal(()=>({ok:false,status:400})).submit()).state,'rejected');
});
test('aucun POST après changement d’environnement ou d’empreinte',async()=>{
  const f=rehearsal(()=>assert.fail(),'production');await assert.rejects(f.submit(),/SANDBOX_IDENTITY/);
  await assert.rejects(f.submit({expectedHash:'x'}),/ARCHIVE_MISMATCH/);assert.equal(f.posts.length,0);
});
test('circuit e-mail autorisé avec PDF fictif et événements techniques distincts',()=>{
  const fixture={snapshot:{simulation:true,number:'T/1',buyer:{name:'Client',email:'client@example.invalid'},seller:{name:'Atelier'},fiscal:{email_consent:true}},
    plan:{channel:'email'},pdfBase64:'JVBERi0xLjQ=',sender:{email:'test@example.invalid'}};
  assert.equal(prepareInvoiceMail(fixture).attachment[0].name,'Facture-T-1.pdf');
  const envelope=prepareInvoiceMail({...fixture,plan:{channel:'email',mail_to:'a@example.invalid',mail_cc:['b@example.invalid',' A@EXAMPLE.INVALID ',' B@example.invalid']}});
  assert.deepEqual(envelope.to,[{email:'a@example.invalid'}]);assert.deepEqual(envelope.cc,[{email:'b@example.invalid'}]);
  assert.throws(()=>prepareInvoiceMail({...fixture,plan:{channel:'platform'}}),/UNAVAILABLE/);
  assert.match(transmissionLabel('brevo-fixture','opened'),/non probant/);
  assert.match(transmissionLabel('brevo-fixture','delivered'),/serveur/);
});

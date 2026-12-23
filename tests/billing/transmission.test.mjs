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
    if(options.method==='GET')return Response.json({id:12,env});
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
test('seule une réservation explicitement confirmée autorise le dépôt',async()=>{
  for(const reserved of ['false',1,{reserved:false},null,undefined]){
    const f=rehearsal(()=>Response.json({id:3,company_id:12,direction:'out'}));
    assert.equal((await f.submit({claimOnce:async()=>reserved})).state,'reconciliation_required');
    assert.equal(f.posts.length,0);
  }
});
test('un accusé partiel ou redirigé exige un rapprochement sans nouvel envoi',async()=>{
  for(const options of [{status:206},{headers:{'Content-Range':'bytes 0-48/99'}},{redirected:true}]){
    const f=rehearsal(()=>{
      const receipt=Response.json({id:3,company_id:12,direction:'out'},options);
      if(options.redirected)Object.defineProperty(receipt,'redirected',{value:true});
      return receipt;
    });
    assert.equal((await f.submit()).state,'reconciliation_required');
    assert.equal((await f.submit()).state,'reconciliation_required');
    assert.equal(f.posts.length,1);
  }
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

function lostReceipt(listPages, original = xml, source = xml) {
  const reference = randomUUID();
  const calls = [];
  let claimed = false;
  const provider = createSuperPdpSandboxProvider({
    expectedCompanyId: 12, getAccessToken: async () => 'fictif',
    request: async (target, options) => {
      const url = new URL(target);
      calls.push({url, method: options.method});
      if (url.pathname.endsWith('/companies/me')) return Response.json({id:12, env:'sandbox'});
      if (options.method === 'POST') throw Error('Réponse perdue');
      if (url.pathname.endsWith('/invoices')) {
        const after = Number(url.searchParams.get('starting_after_id'));
        const page = listPages(after, reference);
        return Response.json(page);
      }
      if (url.pathname.endsWith('/invoices/42') && url.searchParams.get('format') === 'original') {
        if (original instanceof Response) return original;
        return new Response(original, {headers:{'Content-Type':'application/xml'}});
      }
      throw Error('Requête imprévue');
    }
  });
  const submit = () => provider.submitInvoice({xml:source, expectedHash:createHash('sha256').update(source).digest('hex'), externalId:reference, claimOnce:async () => {
    const first = !claimed;
    claimed = true;
    return first;
  }});
  return {calls, submit};
}
const outgoing = (id, external_id) => ({id, external_id, direction:'out', company_id:12});
const pageOf = (data, has_after = false, has_before = false) => ({data, count:data.length + Number(has_after || has_before), has_after, has_before});

test('après une réponse perdue, retrouve le dépôt sur la deuxième page et compare l’original archivé', async () => {
  const f = lostReceipt((after, ref) => after === 0
    ? pageOf([outgoing(4, 'autre')], true)
    : pageOf([outgoing(42, ref)], false, true));
  assert.deepEqual(await f.submit(), {state:'reconciliation_required'});
  const writes = f.calls.length;
  assert.deepEqual(await f.submit(), {state:'submitted', providerDocumentId:42});
  assert.deepEqual(f.calls.slice(writes).map(c => [c.method, c.url.pathname, c.url.search]), [
    ['GET','/v1.beta/companies/me',''],
    ['GET','/v1.beta/invoices','?direction=out&order=asc&limit=1000'],
    ['GET','/v1.beta/invoices','?direction=out&order=asc&limit=1000&starting_after_id=4'],
    ['GET','/v1.beta/invoices/42','?format=original'],
  ]);
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
});

test('une absence, un doublon, une autre entreprise ou des octets différents laissent le dépôt à vérifier', async () => {
  const cases = [
    {reason:'reference_not_found', list:() => pageOf([])},
    {reason:'duplicate_reference', list:(after, ref) => after === 0
      ? pageOf([outgoing(42, ref)], true) : pageOf([outgoing(43, ref)], false, true)},
    {reason:'original_mismatch', list:(_, ref) => pageOf([outgoing(42, ref)]), original:xml+'\n'},
    {reason:'invalid_page', list:(_, ref) => pageOf([{...outgoing(42, ref), company_id:13}])},
    {reason:'invalid_page', list:(_, ref) => pageOf([{...outgoing(42, ref), direction:'in'}])},
    {reason:'invalid_page', list:(_, ref) => pageOf([outgoing(42, ref)], true)},
    {reason:'invalid_page', list:(_, ref) => pageOf([outgoing(42, ref)], false, true)},
    {reason:'lookup_unavailable', list:after => {
      if (after) throw Error('Panne pendant la lecture');
      return pageOf([outgoing(3,'autre')], true);
    }},
  ];
  for (const {reason, list, original} of cases) {
    const f = lostReceipt(list, original);
    await f.submit();
    assert.deepEqual(await f.submit(), {state:'reconciliation_required', reason}, reason);
    assert.equal(f.calls.filter(c => c.method === 'POST').length, 1);
    assert.equal(f.calls.filter(c => c.url.searchParams.has('format')).length, reason === 'original_mismatch' ? 1 : 0);
  }
});

const prologue = '<?xml version="1.0" encoding="UTF-8"?>';
const ubl = type => '<'+type+' xmlns="urn:oasis:names:specification:ubl:schema:xsd:'+type+'-2" '+
  'xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">'+
  '<cbc:Note>Simulation Clementplane · Échéance 300.00 €</cbc:Note></'+type+'>';
const single = (_, ref) => pageOf([outgoing(42, ref)]);

async function recover(source, file, status = 200) {
  const bytes = Buffer.from(file);
  const chunks = new ReadableStream({start(controller) {
    for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  }});
  const f = lostReceipt(single, new Response(chunks, {status}), source);
  assert.equal((await f.submit()).state, 'reconciliation_required');
  const result = await f.submit();
  assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
  return result;
}

test('reprise UBL après perte de réponse, avec les deux en-têtes observés et des fragments d’un octet', async()=>{
  for (const type of ['Invoice','CreditNote']) {
    const source=ubl(type);
    for(const prefix of ['',prologue,prologue+'\n']) {
      assert.deepEqual(await recover(source,prefix+source),{state:'submitted',providerDocumentId:42});
    }
  }
});

test('la déclaration XML ne masque ni changement de contenu ni lecture partielle',async()=>{
  const source=ubl('Invoice');
  for(const file of [
    prologue+'\n'+source.replace('300.00','300.01'),prologue+source.replace('É','E'),
    prologue+'\r\n'+source,prologue+prologue+source,prologue+' '+source,
    prologue.replace('UTF-8','UTF-16')+source,prologue+source+'\n',
    prologue+'<!--test-->'+source,prologue+'<!DOCTYPE Invoice>'+source,
    '\uFEFF'+source,source.slice(0,-1),prologue+ubl('CreditNote'),
  ]) {
    assert.equal((await recover(source,file)).state,'reconciliation_required');
  }
  assert.equal((await recover(source,source,206)).state,'reconciliation_required');
  assert.equal((await recover(xml,prologue+xml)).state,'reconciliation_required');
  assert.equal((await recover(prologue+source,prologue+prologue+source)).state,'reconciliation_required');
});

test('une page incohérente ne peut pas faire disparaître une seconde référence',async()=>{
  for (const list of [
    (_,ref)=>({...single(0,ref),count:2}),
    (_,ref)=>({...single(0,ref),count:0}),
    (after,ref)=>after?pageOf([outgoing(42,ref)]):pageOf([outgoing(17,'autre')],true),
  ]) {
    const f=lostReceipt(list);
    await f.submit();
    assert.equal((await f.submit()).reason,'invalid_page');
    assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
    assert.ok(!f.calls.some(c=>c.url.searchParams.has('format')));
  }
});

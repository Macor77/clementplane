import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccessNotifier} from '../../supabase/functions/_shared/billing-access-notify.js';

const secret='fake-worker-secret';
const sender={name:'Clementplane',email:'contact@clementplane.fr'};
const link='https://app.clementplane.fr/formateur/facturation';
const base={
  id:'00000000-0000-4000-8000-000000000001',
  token:'00000000-0000-4000-8000-000000000002',
  outcome:'approved',reason_code:null,recipient:'alice@example.invalid',
};
const tick=(key=secret,method='POST')=>new Request('https://worker.invalid/',{
  method,headers:key?{'X-Calendar-Worker-Secret':key}:{},
  body:method==='POST'?JSON.stringify({recipient:'wrong@example.invalid',outcome:'refused'}):undefined,
});

function fixture(jobs,options={}){
  const events=[],payloads=[],finished=[];
  const queue=jobs.slice();
  const db={
    rpc(name,{p_action,p_args}){
      assert.equal(name,'trainer_billing_notice');
      events.push(p_action);
      return {async abortSignal(signal){
        assert.ok(signal instanceof AbortSignal);
        if(p_action==='take'){
          assert.deepEqual(p_args,{});
          return options.take??{data:queue.shift()??null};
        }
        assert.equal(p_action,'finish');
        finished.push(p_args);
        return options.finish??{data:true};
      }};
    },
  };
  const run=createAccessNotifier({
    db,secret,brevoKey:'mock-brevo',
    async fetchImpl(url,init){
      events.push('send');
      assert.equal(url,'https://api.brevo.com/v3/smtp/email');
      assert.equal(init.method,'POST');
      assert.equal(init.redirect,'error');
      assert.equal(init.headers['api-key'],'mock-brevo');
      assert.equal(init.headers.authorization,undefined);
      assert.ok(init.signal instanceof AbortSignal);
      payloads.push(JSON.parse(init.body));
      return options.provider?options.provider():Response.json({messageId:'mock-id'},{status:201});
    },
    ...options.config,
  });
  return {run,events,payloads,finished};
}

test('Only the cron POST can claim work, without CORS, secrets or recipient disclosure',async()=>{
  for(const [request,config,expected] of [
    [tick(''),{},401],[tick('fake-worker-secreT'),{},401],[tick('short'),{},401],
    [tick(secret,'GET'),{},405],[tick(secret,'OPTIONS'),{},405],
    [tick(),{secret:''},401],[tick(),{secret:undefined},401],
    [tick(),{db:null},503],[tick(),{brevoKey:''},503],
  ]){
    const {events,run}=fixture([base],{config});
    const result=await run(request);
    assert.equal(result.status,expected);
    assert.equal(result.headers.get('access-control-allow-origin'),null);
    assert.equal(result.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(await result.json(),{success:false});
    assert.deepEqual(events,[]);
  }
});

test('Idle worker never sends, regardless of body',async()=>{
  const {events,run}=fixture([]);
  assert.deepEqual(await (await run(tick())).json(),{success:true,processed:0});
  assert.deepEqual(events,['take']);
});

test('Validated access, three corrections and three refusals have safe text and HTML',async()=>{
  for(const [outcome,reason_code,expected] of [
    ['approved',null,/brouillons/],['approved','self_series',/Préparer la numérotation/],['correction','address',/adresse/],
    ['correction','legal_name',/dénomination/],['correction','siren',/SIREN/],
    ['refused','authority',/facturer au nom/],['refused','duplicate',/rattachement/],
    ['refused','ineligible',/conditions/],
  ]){
    const {run,events,payloads,finished}=fixture([{...base,outcome,reason_code,note:'<secret-note>'}]);
    assert.deepEqual(await (await run(tick())).json(),{success:true,processed:1});
    assert.deepEqual(events,['take','send','finish','take']);
    assert.deepEqual(finished,[{id:base.id,token:base.token,result:'sent'}]);
    const [mail]=payloads;
    assert.deepEqual(mail.to,[{email:base.recipient}]);
    assert.deepEqual(mail.sender,sender);
    assert.deepEqual(mail.replyTo,sender);
    assert.match(mail.subject,outcome==='refused'?/refusée/:outcome==='correction'?/correction/:
      reason_code==='self_series'?/Active ta facturation/:/espace de facturation/);
    for(const content of [mail.htmlContent,mail.textContent]){
      assert.match(content,expected);
      assert.equal(content.split(link).length,2);
      assert.ok(content.includes(sender.email));
      assert.doesNotMatch(content,/jours? ouvrés?|1\s*à\s*2 jours|validation distincte|attend ton examen|Supabase|liste privée|Bonjour à l’équipe/i);
      for(const field of [base.token,base.id,base.recipient,'secret-note','wrong@example.invalid']){
        assert.ok(!content.includes(field));
      }
      if(outcome==='correction'){
        assert.match(content,/Renvoyer ma demande/);
        assert.match(content,/Tu conserves la même demande/);
      }else if(outcome==='approved'){
        assert.match(content,/conditions de paiement/);
        assert.match(content,/Ton accès est validé/);
        assert.doesNotMatch(content,/outil habituel|logiciel habituel|vérifierons ensemble|validation distincte/i);
        if(reason_code==='self_series'){
          assert.ok(content.includes(link+'/parametres'));
          assert.match(content,/dernier numéro utilisé et sa date/);
          assert.match(content,/Première facture de mon entreprise/);
          assert.match(content,/Clementplane calcule le prochain numéro/);
          assert.match(content,/Dès l’activation, utilise uniquement Clementplane/);
        }else{
          assert.match(content,/clients/);
          assert.doesNotMatch(content,/active ta facturation|numérotation|uniquement Clementplane/i);
        }
      }else{
        assert.match(content,/réexamen/);
        assert.doesNotMatch(content,/autre entreprise|déjà enregistrée/);
      }
    }
  }
});

test('Review is a fixed internal alert with no link or identifying details',async()=>{
  const {run,payloads,finished}=fixture([{...base,recipient:sender.email,outcome:'review'}]);
  await run(tick());
  const [mail]=payloads;
  assert.equal(finished[0].result,'sent');
  assert.deepEqual(mail.to,[{email:sender.email}]);
  assert.match(mail.subject,/Équipe Clementplane.*Un formateur demande l’accès à la facturation/);
  assert.equal(mail.replyTo,undefined);
  for(const content of [mail.textContent,mail.htmlContent]){
    assert.match(content,/Bonjour à l’équipe Clementplane/);
    assert.match(content,/vérification par l’équipe Clementplane/);
    assert.match(content,/droit du formateur à facturer en son nom/);
    assert.match(content,/ouvrir l’accès, demander une correction ou expliquer le motif du refus/);
    assert.doesNotMatch(content,/ton examen|jours? ouvrés?|tes brouillons/i);
    assert.doesNotMatch(content,/https?:|@|href|00000000/);
  }
});

test('Unrecognized decisions, unsafe addresses or mismatched jobs never reach Brevo',async()=>{
  for(const bad of [
    {outcome:'review'},{outcome:'correction'},{outcome:'refused'},{outcome:'pending'},
    {reason_code:'address'},{outcome:'correction',reason_code:'constructor'},
    {outcome:'refused',reason_code:['authority']},{outcome:'refused',reason_code:'<b>private</b>'},
    {recipient:''},{recipient:'a@example.invalid\r\nBcc: other@example.invalid'},
    {recipient:'a@example.invalid,b@example.invalid'},{recipient:null},
  ]){
    const {run,events,finished}=fixture([{...base,...bad}]);
    await run(tick());
    assert.deepEqual(events,['take','finish','take']);
    assert.equal(finished[0].result,'failed');
  }
});

test('Only explicit 429 retries. Ambiguous submissions are retained for review',async()=>{
  for(const [provider,expected] of [
    [()=>new Response(null,{status:429}),'retry'],
    [()=>new Response(null,{status:403}),'failed'],
    [()=>new Response(null,{status:503}),'uncertain'],
    [()=>new Response(null,{status:204}),'uncertain'],
    [()=>new Response('not json'),'uncertain'],
    [()=>Response.json({}),'uncertain'],
    [()=>Response.json({messageId:'  '}),'uncertain'],
    [()=>{throw new Error('simulated timeout');},'uncertain'],
  ]){
    const {run,events,finished}=fixture([base],{provider});
    await run(tick());
    assert.deepEqual(finished,[{id:base.id,token:base.token,result:expected}]);
    assert.deepEqual(events,expected==='retry'?['take','send','finish']:['take','send','finish','take']);
  }
});

test('Failed claim / lost lease returns only a generic failure and never resends',async()=>{
  for(const options of [
    {take:{error:'private data'}},{take:{data:{id:base.id}}},{finish:{error:'private data'}},{finish:{data:false}},
  ]){
    const {run,events}=fixture([base,base],options);
    const response=await run(tick());
    assert.equal(response.status,500);
    assert.deepEqual(await response.json(),{success:false});
    assert.deepEqual(events,options.take?['take']:['take','send','finish']);
  }
});

test('A single tick consumes a bounded number of notices',async()=>{
  const jobs=Array.from({length:6},(_,i)=>({...base,id:base.id.slice(0,-1)+i}));
  const {run,finished}=fixture(jobs);
  assert.deepEqual(await (await run(tick())).json(),{success:true,processed:5});
  assert.deepEqual(finished.map(job=>job.id),jobs.slice(0,5).map(job=>job.id));
});

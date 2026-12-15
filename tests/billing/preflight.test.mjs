import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {checkSandboxPair} from '../../services/billing/providers/superpdp-check.mjs';

const seller={clientId:'seller',clientSecret:'simulée-vendeur',companyId:12};
const buyer={clientId:'buyer',clientSecret:'simulée-acheteur',companyId:17};

function rehearsal(change={}) {
  const calls=[];
  const request=async (url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    calls.push([options.method,url]);
    if(url==='https://api.superpdp.tech/oauth2/token'){
      const form=new URLSearchParams(options.body);
      const party=form.get('client_id')===seller.clientId?seller:buyer;
      assert.equal(options.method,'POST');
      assert.equal(form.get('grant_type'),'client_credentials');
      assert.equal(form.get('client_secret'),party.clientSecret);
      if(change.fail)throw new Error(party.clientSecret);
      return Response.json({access_token:'opaque-'+party.clientId,token_type:'Bearer',...change.token});
    }
    assert.equal(url,'https://api.superpdp.tech/v1.beta/companies/me');
    assert.equal(options.method,'GET');
    const party=options.headers.Authorization==='Bearer opaque-seller'?seller:buyer;
    return Response.json({env:'sandbox',id:party.companyId,formal_name:'confidentiel',...change.company});
  };
  return {calls,run:(s=seller,b=buyer)=>checkSandboxPair({seller:s,buyer:b,request})};
}

test('deux accès fictifs distincts, sans lecture des factures ni retour de secrets',async()=>{
  const f=rehearsal();
  assert.deepEqual(await f.run(),{environment:'sandbox',sellerId:12,buyerId:17});
  assert.deepEqual(f.calls.map(c=>c[0]),['POST','GET','POST','GET']);
  assert.ok(f.calls.every(([,target])=>!target.includes('invoice')));
});

test('refus avant connexion des configurations ambiguës ou incomplètes',async()=>{
  const f=rehearsal();
  for(const buyerChange of [{clientId:'seller'},{clientSecret:''},{companyId:12},{companyId:-1}]){
    await assert.rejects(f.run(seller,{...buyer,...buyerChange}),/CONFIGURATION/);
  }
  assert.equal(f.calls.length,0);
});

test('arrêt dès une société de production, une mauvaise affectation ou deux sociétés identiques',async()=>{
  for(const company of [{env:'production'},{env:null},{id:17},{id:0}]){
    const f=rehearsal({company});
    await assert.rejects(f.run(),/IDENTITY/);
    assert.equal(f.calls.length,2);
  }
  const f=rehearsal({company:{id:12}});
  await assert.rejects(f.run(seller,{...buyer,companyId:undefined}),/IDENTITY/);
});

test('les erreurs de transport et les jetons mal formés restent confidentiels',async()=>{
  for(const change of [{fail:true},{token:{access_token:'bad\nheader'}},{token:{token_type:'other'}}]){
    const f=rehearsal(change);
    await assert.rejects(f.run(),{message:'SUPERPDP_SELLER_AUTH'});
    assert.equal(f.calls.length,1);
  }
});

test('aucune opération réseau par défaut, même en présence de variables',()=>{
  const result=spawnSync(process.execPath,['services/billing/providers/superpdp-check.mjs'],{
    encoding:'utf8',env:{SUPERPDP_SELLER_CLIENT_SECRET:'fixture-secret'},timeout:3000,
  });
  assert.equal(result.status,2);
  assert.match(result.stderr,/--check-sandbox/);
  assert.doesNotMatch(result.stderr,/fixture-secret/);
});

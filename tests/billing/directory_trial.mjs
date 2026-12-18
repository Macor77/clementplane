import assert from 'node:assert/strict';
import {PostgrestClient} from '@supabase/postgrest-js';
import {createRecipientService,createPublicDirectoryTrial,publicExample} from '../../services/billing/recipient-service.mjs';

// Minimal fields of the 18 December public response. The default CI never
// calls the provider. No postal data, local tokens or real invoice data here.
export const sampleEntries=()=>({data:[publicExample,publicExample+'_85332291500010'].map(value=>({
  company:{number:publicExample},identifier:'0225:'+value,is_active:true,
}))});

export async function directoryTrial({gateway,token,entity,customer,document,live=false}){
  assert.equal(gateway.hostname,'127.0.0.1');
  assert.equal(gateway.protocol,'http:');
  const billing=new PostgrestClient(gateway.origin,{schema:'billing_api',
    headers:{Authorization:'Bearer '+token},
    fetch:(input,init)=>fetch(input,{...init,redirect:'error',cache:'no-store'}),
  });
  const reader=live?createPublicDirectoryTrial({billing,entity,customer}):createRecipientService({
    billing,permit:scope=>scope.siren===publicExample&&scope.entity===entity&&scope.customer===customer,
    request:async(url,init)=>{
      assert.equal(url,'https://api.superpdp.tech/v1.beta/french_directory/entries?number='+publicExample);
      assert.equal(init.method,'GET');assert.deepEqual(init.headers,{Accept:'application/json'});
      return Response.json(sampleEntries());
    },
  });
  const result=await reader({entity,customer});
  if(live){
    // Public entries can change. Do not silently substitute the recorded sample.
    assert.ok(result.addresses.length>0);
    console.log('PASS lecture publique SUPER PDP · '+result.addresses.length+' adresse(s) active(s), aucun dépôt.');
  }else{
    assert.equal(result.state,'choose');
    assert.deepEqual(result.addresses,[publicExample,publicExample+'_85332291500010']);
    console.log('PASS annuaire · profil contrôlé par PostgREST, réponse publique rejouée, deux choix sans présélection.');
  }
  // The actual invoice exercise always uses a separate, synthetic directory.
  const check=createRecipientService({billing,
    permit:scope=>scope.entity===entity&&scope.document===document&&scope.siren==='000000010',
    request:async(url,init)=>{
      assert.equal(url,'https://api.superpdp.tech/v1.beta/french_directory/entries?number=000000010');
      assert.deepEqual(init.headers,{Accept:'application/json'});
      const {data,error}=await billing.rpc('fixture_recipient_directory',{p_entity:entity,p_siren:'000000010'});
      if(error)throw Error('Local directory unavailable');
      return Response.json(data);
    }});
  return async()=> (await check({entity,document})).active;
}

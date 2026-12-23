// The same handler as the Edge Function. Only substitute the two transports
// on the isolated test network, never the invoice, the ticket or the PDF.
import {createFinalizer} from '../../supabase/functions/billing-finalize/handler.mjs';
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
const lines=createInterface({input:process.stdin,terminal:false})[Symbol.asyncIterator]();
const receive=async()=>JSON.parse((await lines.next()).value);
const send=object=>process.stdout.write(JSON.stringify(object)+'\n');
const {origin,body,authorization}=await receive();
const url='https://ledger.example.invalid';
const run=createFinalizer({origin,url,anonKey:'local',serviceKey:'restricted',async fetchImpl(path,opts){
  assert.equal(opts.redirect,'error');
  const rpc=path.split('/').pop();
  assert.ok(['trainer_billing_issue','trainer_billing_finalize'].includes(rpc));
  assert.equal(path,url+'/rest/v1/rpc/'+rpc);
  const review=rpc==='trainer_billing_issue';
  assert.equal(opts.headers.apikey,review?'local':'restricted');
  assert.equal(opts.headers.authorization,review?authorization:'Bearer restricted');
  send({rpc,data:JSON.parse(opts.body)});
  return Response.json(await receive());
}});
const result=await run(new Request(origin+'/functions/v1/billing-finalize',{
  method:'POST',headers:{origin,authorization,'content-type':'application/json'},body,
}));
send({status:result.status,result:await result.json()});

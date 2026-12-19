import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pilotDeadline} from '../../src/billing/pilotSession.js';

const make=(details={},until=2000)=>{
  const body={session_id:'s',sub:'a',exp:1700,...details};
  return {access_token:'header.'+Buffer.from(JSON.stringify(body)).toString('base64url')+'.signed',
    expires_at:until,user:{id:'a'}};
};
test('Session du pilote · l’échéance locale ne prolonge jamais celle du jeton',()=>{
  assert.equal(pilotDeadline(make()),1700000);
  assert.equal(pilotDeadline(make({},1600)),1600000);
  assert.equal(pilotDeadline(make({exp:2100},2000)),2000000);
});
test('Session du pilote · session absente, incohérente ou erronée refusée',()=>{
  for(const s of [undefined,{},make({session_id:''}),make({sub:'b'}),make({exp:-1}),make({exp:'2000'}),
    make({exp:Infinity}),make({},null),make({exp:0}),{...make(),access_token:'header.corrompu.'}])
    assert.equal(pilotDeadline(s),0);
});

import { describe, it, expect } from 'vitest';
import { createAccessNotifier } from '../../supabase/functions/_shared/billing-access-notify.js';

const id='00000000-0000-4000-8000-000000000001';
function fixture({deny=false,storageError=false,networkError=false}={}) {
  const calls=[];
  let taken=false;
  const db={
    from(table) { expect(table).toBe('email_logs'); return {async upsert(row){ calls.push(['log',row]);return {error:storageError?{}:null}; }}; },
    rpc(name,args) {
      calls.push([name,args]);
      if(name==='trainer_billing_notice')return {async abortSignal(){
        if(args.p_action==='finish')return {data:true};
        if(taken)return {data:null}; taken=true;
        return {data:{id,token:'lease',outcome:'approved',reason_code:null,recipient:'trainer@example.invalid'}};
      }};
      if(name==='reserve_email_delivery')return Promise.resolve({data:{allowed:!deny,reason:'recipient_suppressed'}});
      if(name==='finish_email_delivery')return Promise.resolve({data:true});
      throw Error(name);
    },
  };
  const run=createAccessNotifier({db,secret:'fixture',brevoKey:'fixture',deliveryGuardsEnabled:true,
    fetchImpl:async(_url,init)=>{calls.push(['provider',JSON.parse(init.body)]);if(networkError)throw Error('timeout');return Response.json({messageId:'fixture-provider-id'});},
  });
  const request=new Request('https://worker.invalid',{method:'POST',headers:{'X-Calendar-Worker-Secret':'fixture'}});
  return {calls,run:()=>run(request)};
}
describe('billing access notices use the essential delivery controls',()=>{
  it('creates a stable log and reserves before calling the provider',async()=>{
    const f=fixture();expect((await f.run()).status).toBe(200);
    const names=f.calls.map(c=>c[0]);expect(names.indexOf('reserve_email_delivery')).toBeLessThan(names.indexOf('provider'));
    expect(f.calls.find(c=>c[0]==='reserve_email_delivery')[1]).toMatchObject({p_log_id:id,p_stream:'essential'});
    expect(f.calls.find(c=>c[0]==='provider')[1].headers['X-Mailin-custom']).toBe(`formaplane_log_id:${id}`);
    expect(f.calls.filter(c=>c[0]==='trainer_billing_notice').at(-2)[1].p_args.result).toBe('sent');
  });
  it('never sends when the address is suppressed or logging fails',async()=>{
    for(const options of [{deny:true},{storageError:true}]){const f=fixture(options);await f.run();expect(f.calls.some(c=>c[0]==='provider')).toBe(false);}
  });
  it('a network timeout remains uncertain and is never retried during the tick',async()=>{
    const f=fixture({networkError:true});await f.run();expect(f.calls.filter(c=>c[0]==='provider')).toHaveLength(1);
    expect(f.calls.find(c=>c[0]==='finish_email_delivery')[1].p_outcome).toBe('uncertain');
    expect(f.calls.find(c=>c[0]==='trainer_billing_notice'&&c[1].p_action==='finish')[1].p_args.result).toBe('uncertain');
  });
});

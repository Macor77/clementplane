/** Server-only fixture driver. The caller injects a fresh local PostgreSQL client
 * and a test transport. No credentials, default transport, automatic startup or browser entry point.
 */
import {setTimeout as delay} from 'node:timers/promises';
import {createSuperPdpSandboxProvider,createSuperPdpSandboxReader} from './providers/superpdp-sandbox.mjs';

function localClient(openClient){
  if(typeof openClient!=='function')throw Error('BILLING_SANDBOX_CONFIGURATION');
  const db=openClient();
  if(db.host!=='127.0.0.1'||db.user!=='fixture_owner'||db.database!=='postgres'){
    throw Error('BILLING_LOCAL_FIXTURE_REQUIRED');
  }
  return db;
}

export async function runSandboxDispatch({entity,document,openClient,getAccessToken,request,allowDeposit=false,expectedCompanyId}){
  if(typeof allowDeposit!=='boolean')throw Error('BILLING_SANDBOX_CONFIGURATION');
  const db=localClient(openClient);
  await db.connect();
  try{
    // One fresh connection, no surrounding transaction. Each write is committed
    // before contacting the transport again, even if the operator stops the run.
    const call=async(sql,...args)=>{
      const result=await db.query(sql,[entity,document,...args]);
      return result.rows[0].value;
    };
    const task=await call('select billing.sandbox_dispatch_context($1,$2) as value');
    if(!task||(expectedCompanyId!==undefined&&expectedCompanyId!==task.companyId))throw Error('BILLING_SANDBOX_BINDING');
    if(task.state==='rejected'||(task.state==='not_requested'&&!allowDeposit))return {state:task.state};
    const {companyId,externalId,expectedHash,xml}=task;
    const options={expectedCompanyId:companyId,getAccessToken,request};
    const reader=createSuperPdpSandboxReader(options);
    let providerDocumentId=task.providerDocumentId;
    if(task.state!=='submitted'){
      const claimOnce=async()=>{
        if(!allowDeposit||task.state!=='not_requested')return false;
        return await call('select billing.claim_sandbox_attempt($1,$2,$3,$4,$5) as value',
          companyId,expectedHash,externalId)===true;
      };
      const receipt=await createSuperPdpSandboxProvider(options).submitInvoice({xml,externalId,expectedHash,claimOnce,requireReference:true});
      if(receipt.state==='reconciliation_required')return receipt;
      providerDocumentId=receipt.providerDocumentId??null;
      const acknowledged=await call('select billing.save_sandbox_receipt($1,$2,$3,$4,$5,$6,$7) as value',
        companyId,externalId,expectedHash,receipt.state,providerDocumentId);
      if(acknowledged!==true)throw Error('BILLING_SANDBOX_RECEIPT_CONFLICT');
      if(receipt.state==='rejected')return {state:'rejected'};
    }
    // Invalidate the last successful read before any network call for events.
    // A restart reads the committed cursor and supersedes the older run.
    const sync=await call('select billing.begin_sandbox_sync($1,$2,$3,$4,$5) as value',
      companyId,externalId,providerDocumentId);
    if(!sync?.runId||!Number.isSafeInteger(sync.afterId)||sync.afterId<0)throw Error('BILLING_SANDBOX_SYNC');
    const progress=await reader.syncDocumentEvents({
      providerDocumentId,externalId,afterId:sync.afterId,
      savePage:async page=>Number(await call('select billing.save_sandbox_page($1,$2,$3) as value',
        {...page,runId:sync.runId})),
    });
    if(!progress.hasMore && await call('select billing.finish_sandbox_sync($1,$2,$3,$4) as value',
        sync.runId,progress.afterId)!==true)throw Error('BILLING_SANDBOX_INCOMPLETE');
    return {state:'submitted',...progress};
  }finally{
    await db.end();
  }
}

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

// A refresh can only reconcile an existing attempt or read its history. No
// pending draft or unreserved dispatch is ever selected, even after a restart.
export async function refreshSandboxBatch({entity,companyId,openClient,request,getAccessToken,
  cursor=null,limit=10,signal}){
  if(!uuid.test(entity)||!Number.isSafeInteger(companyId)||companyId<1||
     (cursor!==null&&!uuid.test(cursor))||!Number.isInteger(limit)||limit<1||limit>50||
     typeof request!=='function'||typeof getAccessToken!=='function')throw Error('BILLING_SANDBOX_CONFIGURATION');
  signal?.throwIfAborted();
  const db=localClient(openClient);
  await db.connect();
  let rows;
  try{
    ({rows}=await db.query(`select a.document_id from billing.sandbox_attempts a
      join billing.sandbox_companies c using(entity_id,company_id)
      left join billing.sandbox_links l using(entity_id,document_id,company_id)
      where a.entity_id=$1 and a.company_id=$2 and l.outcome is distinct from 'rejected'
        and ($3::uuid is null or a.document_id>$3::uuid)
      order by a.document_id limit $4`,[entity,companyId,cursor,limit+1]));
  }finally{await db.end();}
  const read=(target,options)=>{
    signal?.throwIfAborted();
    const url=new URL(target);
    if(url.origin!=='https://api.superpdp.tech'||url.username||url.password||
       !/^\/v1\.beta\/(companies\/me|invoices(?:\/[1-9]\d*)?|invoice_events)$/.test(url.pathname)||
       options.method!=='GET'||options.body!==undefined||options.redirect!=='error')throw Error('BILLING_READ_SCOPE');
    return request(target,signal?{...options,signal:AbortSignal.any([options.signal,signal])}:options);
  };
  const result={complete:0,pending:0,failed:0,next:rows.length>limit?rows[limit-1].document_id:null};
  for(const {document_id:document} of rows.slice(0,limit)){
    signal?.throwIfAborted();
    try{
      const item=await runSandboxDispatch({entity,document,openClient,expectedCompanyId:companyId,
        getAccessToken:()=>getAccessToken({entity,companyId}),request:read,allowDeposit:false});
      if(item.state==='submitted'&&!item.hasMore)result.complete++;
      else result.pending++;
    }catch{
      // A failure is retried on the next sweep. Do not copy raw HTTP errors
      // or let the first unavailable document starve the rest of the batch.
      signal?.throwIfAborted();
      result.failed++;
    }
  }
  return result;
}

// Explicit server-side subscription. One bounded batch per tick, never two
// concurrent sweeps. Breaking the iterator or aborting stops the subscription.
export async function* watchSandbox({signal,intervalMs=60000,...options}){
  if(!(signal instanceof AbortSignal)||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>3600000)
    throw Error('BILLING_SANDBOX_CONFIGURATION');
  let cursor=null;
  while(!signal.aborted){
    let summary;
    try{summary=await refreshSandboxBatch({...options,cursor,signal});}
    catch(error){if(signal.aborted)return;throw error;}
    if(signal.aborted)return;
    cursor=summary.next;
    yield summary;
    if(signal.aborted)return;
    try{await delay(intervalMs,undefined,{signal});}catch(error){if(!signal.aborted)throw error;}
  }
}

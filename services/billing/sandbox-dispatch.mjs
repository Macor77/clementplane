/** Server-only fixture driver. The caller injects a fresh local PostgreSQL client
 * and a test transport. No credentials, default transport, timer or browser entry point.
 */
import {createSuperPdpSandboxProvider} from './providers/superpdp-sandbox.mjs';

export async function runSandboxDispatch({entity,document,openClient,getAccessToken,request,allowDeposit=false}){
  if(typeof openClient!=='function'||typeof allowDeposit!=='boolean')throw Error('BILLING_SANDBOX_CONFIGURATION');
  const db=openClient();
  if(db.host!=='127.0.0.1'||db.user!=='fixture_owner'||db.database!=='postgres'){
    throw Error('BILLING_LOCAL_FIXTURE_REQUIRED');
  }
  await db.connect();
  try{
    // One fresh connection, no surrounding transaction. Each write is committed
    // before contacting the transport again, even if the operator stops the run.
    const call=async(sql,...args)=>{
      const result=await db.query(sql,[entity,document,...args]);
      return result.rows[0].value;
    };
    const task=await call('select billing.sandbox_dispatch_context($1,$2) as value');
    if(!task)throw Error('BILLING_SANDBOX_BINDING');
    if(task.state==='rejected'||(task.state==='not_requested'&&!allowDeposit))return {state:task.state};
    const {companyId,externalId,expectedHash,xml}=task;
    const provider=createSuperPdpSandboxProvider({expectedCompanyId:companyId,getAccessToken,request});
    let providerDocumentId=task.providerDocumentId;
    if(task.state!=='submitted'){
      const claimOnce=async()=>{
        if(!allowDeposit||task.state!=='not_requested')return false;
        return await call('select billing.claim_sandbox_attempt($1,$2,$3,$4,$5) as value',
          companyId,expectedHash,externalId)===true;
      };
      const receipt=await provider.submitInvoice({xml,externalId,expectedHash,claimOnce,requireReference:true});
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
    const progress=await provider.syncDocumentEvents({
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

/** Operator-only sandbox checks. Never persist or print a token. */
import {pathToFileURL} from 'node:url';

const origin='https://api.superpdp.tech';
const positive=id=>Number.isSafeInteger(id)&&id>0;
const present=value=>typeof value==='string' && value.trim()!=='' && !/[\r\n\0]/.test(value);
const valid=party=>present(party?.clientId)&&present(party?.clientSecret)&&
  (party.companyId===undefined||positive(party.companyId));

async function identify(party,role,request){
  const options=()=>({redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  // Never propagate provider payloads, HTTP headers or exceptions to the operator.
  let token;
  try {
    const response=await request(origin+'/oauth2/token',{
      ...options(),method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
      body:new URLSearchParams({grant_type:'client_credentials',
        client_id:party.clientId,client_secret:party.clientSecret}).toString(),
    });
    if(response.status!==200||response.redirected||response.headers?.has('content-range'))throw Error();
    const data=await response.json();
    if(typeof data.access_token!=='string'||!/^[A-Za-z0-9._~+/-]+=*$/.test(data.access_token)
      || (data.token_type!=null&&String(data.token_type).toLowerCase()!=='bearer'))throw Error();
    token=data.access_token;
  }catch{throw Error('SUPERPDP_'+role+'_AUTH');}
  try {
    const response=await request(origin+'/v1.beta/companies/me',{
      ...options(),method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+token},
    });
    if(response.status!==200||response.redirected||response.headers?.has('content-range'))throw Error();
    const company=await response.json();
    if(company.env!=='sandbox'||!positive(company.id)||
       (party.companyId!==undefined&&company.id!==party.companyId))throw Error();
    // A short-lived, read-only view. The consumer never receives the bearer token.
    const get=async path=>{
      if(typeof path!=='string' || !/^(?:directory_entries|invoices\/[1-9]\d*(?:\?format=original)?|invoice_events\?invoice_id=[1-9]\d*&limit=100(?:&starting_after_id=[1-9]\d*)?)$/.test(path)){
        throw Error('SUPERPDP_READ_SCOPE');
      }
      let status;
      try {
        const raw=path.endsWith('?format=original');
        const result=await request(origin+'/v1.beta/'+path,{
          ...options(),method:'GET',headers:{Accept:raw?'application/xml':'application/json',Authorization:'Bearer '+token},
        });
        status=result.status;
        if(status!==200||result.redirected||result.headers?.has('content-range'))throw Error();
        return raw?result:await result.json();
      }catch{
        const failure=Error('SUPERPDP_READ');
        if(path==='directory_entries'&&Number.isInteger(status)&&status>=100&&status<=599)
          failure.status=status;
        throw failure;
      }
    };
    return {reader:{id:company.id,get},token,name:company.formal_name};
  }catch{throw Error('SUPERPDP_'+role+'_IDENTITY');}
}

async function authenticate({seller,buyer,request}){
  if(typeof request!=='function'||!valid(seller)||!valid(buyer)||seller.clientId===buyer.clientId||
     (seller.companyId!==undefined&&seller.companyId===buyer.companyId))throw Error('SUPERPDP_CONFIGURATION');
  const out=await identify(seller,'SELLER',request);
  const incoming=await identify(buyer,'BUYER',request);
  if(out.reader.id===incoming.reader.id)throw Error('SUPERPDP_DUPLICATE_IDENTITY');
  return {out,in:incoming};
}

export async function openSandboxReaders(options){
  if(!positive(options.seller?.companyId)||!positive(options.buyer?.companyId))throw Error('SUPERPDP_CONFIGURATION');
  const pair=await authenticate(options);
  return {out:pair.out.reader,in:pair.in.reader};
}

export async function checkSandboxPair(options){
  const pair=await authenticate(options);
  return {environment:'sandbox',sellerId:pair.out.reader.id,buyerId:pair.in.reader.id};
}

// Keep the receipt-only tool independent of the optional local dispatch module.
async function trialSession(options) {
  if(!positive(options.seller?.companyId)||!positive(options.buyer?.companyId))throw Error('SUPERPDP_CONFIGURATION');
  const pair=await authenticate(options);
  if(pair.out.name?.trim().toLowerCase()!=='burger queen' ||
     pair.in.name?.trim().toLowerCase()!=='tricatel')throw Error('SUPERPDP_TRIAL_PARTIES');
  const {createSuperPdpSandboxProvider}=await import('./superpdp-sandbox.mjs');
  const provider=side=>createSuperPdpSandboxProvider({
    expectedCompanyId:side.reader.id,getAccessToken:async()=>side.token,request:options.request,
  });
  const emitter=provider(pair.out), receiver=provider(pair.in);
  return {
    out:pair.out.reader,in:pair.in.reader,
    locate:async records=>({
      out:await emitter.locatePair('out',records,options.readNumbered),
      in:await receiver.locatePair('in',records,options.readNumbered),
    }),
    submit:emitter.submitInvoice,
    readEvents:emitter.readDocumentEvents,
    postPayment:payload=>options.request(origin+'/v1.beta/invoice_events',{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer '+pair.out.token},
      body:JSON.stringify(payload),
    }),
  };
}

export async function connectTrial(options){
  const {out,in:incoming,locate,submit}=await trialSession(options);
  return {out,in:incoming,locate,submit};
}

export async function runPaymentPilot({seller,buyer,request,mode='LIRE',resumeInvoice,claimOnce,progress=()=>{},wait}){
  const bound=resumeInvoice===undefined?null:{out:resumeInvoice?.out,in:resumeInvoice?.in};
  if(!['LIRE','CONTROLER','TESTER','REPRENDRE','REJET'].includes(mode)||
      (['TESTER','REPRENDRE','REJET'].includes(mode)&&typeof claimOnce!=='function')||
      (mode==='REPRENDRE'&&!bound)||
      (bound&&(!positive(bound.out)||!positive(bound.in)||bound.out===bound.in||['TESTER','CONTROLER'].includes(mode))))
    throw Error('SUPERPDP_CONFIGURATION');
  const {executePilot,verifiedRejectedNumber}=await import('./superpdp-pilot.mjs');
  const sleep=wait??(ms=>new Promise(resolve=>setTimeout(resolve,ms)));
  let retries=8;
  const readNumbered=async read=>{
    for(const ms of [0,1000,2000,4000,8000]){
      if(ms){if(!retries--)break;await sleep(ms);}
      const doc=await read();
      const number=doc.en_invoice?.number;
      if(typeof number==='string'&&number.trim())return doc;
      if(number==null||typeof number==='string'){
        const recovered=await verifiedRejectedNumber(session,doc);
        // Local lookup projection only. Never edit the original or the API object.
        if(recovered)return {...doc,en_invoice:{...doc.en_invoice,number:recovered}};
      }
    }
    throw Error('SUPERPDP_MISSING_NUMBER');
  };
  const session=await trialSession({seller,buyer,request,readNumbered});
  return executePilot({session,request,mode,resumeInvoice:bound,claimOnce,progress,wait,postPayment:session.postPayment});
}

function config(role){
  const prefix='SUPERPDP_'+role+'_';
  const id=process.env[prefix+'COMPANY_ID'];
  return {
    clientId:process.env[prefix+'CLIENT_ID'],clientSecret:process.env[prefix+'CLIENT_SECRET'],
    companyId:id===undefined?undefined:(/^[1-9]\d*$/.test(id)?Number(id):NaN),
  };
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv.length!==3||process.argv[2]!=='--check-sandbox'){
    console.error('Contrôle inactif. Option requise --check-sandbox. Aucun secret en argument.');
    process.exitCode=2;
  }else{
    try{
      const result=await checkSandboxPair({seller:config('SELLER'),buyer:config('BUYER'),request:fetch});
      console.log(JSON.stringify(result));
    }catch(error){
      console.error(/^SUPERPDP_[A-Z_]+$/.test(error.message)?error.message:'SUPERPDP_CHECK_FAILED');
      process.exitCode=1;
    }
  }
}

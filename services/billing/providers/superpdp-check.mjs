/** Operator-only identity check. No invoice route, token storage or automatic execution. */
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
    if(response.status!==200)throw Error();
    const data=await response.json();
    if(typeof data.access_token!=='string'||!/^[A-Za-z0-9._~+/-]+=*$/.test(data.access_token)
      || (data.token_type!=null&&String(data.token_type).toLowerCase()!=='bearer'))throw Error();
    token=data.access_token;
  }catch{throw Error('SUPERPDP_'+role+'_AUTH');}
  try {
    const response=await request(origin+'/v1.beta/companies/me',{
      ...options(),method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+token},
    });
    if(response.status!==200)throw Error();
    const company=await response.json();
    if(company.env!=='sandbox'||!positive(company.id)||
       (party.companyId!==undefined&&company.id!==party.companyId))throw Error();
    return company.id;
  }catch{throw Error('SUPERPDP_'+role+'_IDENTITY');}
}

export async function checkSandboxPair({seller,buyer,request}){
  if(typeof request!=='function'||!valid(seller)||!valid(buyer)||seller.clientId===buyer.clientId||
     (seller.companyId!==undefined&&seller.companyId===buyer.companyId))throw Error('SUPERPDP_CONFIGURATION');
  const sellerId=await identify(seller,'SELLER',request);
  const buyerId=await identify(buyer,'BUYER',request);
  if(sellerId===buyerId)throw Error('SUPERPDP_DUPLICATE_IDENTITY');
  return {environment:'sandbox',sellerId,buyerId};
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

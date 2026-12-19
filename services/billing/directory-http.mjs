// Private same-origin POST in the disposable preview. A browser supplies its
// local session and record IDs only. The provider receives only a public GET.
import {createRecipientService,publicExample} from './recipient-service.mjs';

export const directoryPath='/__billing/recipient-directory';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const error=name=>new Error('BILLING_DIRECTORY_'+name);

export function directoryMiddleware({entity,customer,sessionClient,mode,replay,port}){
  if(!uuid(entity)||!uuid(customer)||typeof sessionClient!=='function'||
    !Number.isInteger(port)||port<1||port>65535||
    !(mode==='public'||(mode==='recorded'&&typeof replay==='function')))throw error('CONFIG');
  const host='127.0.0.1:'+port;
  const origin='http://'+host;
  let active=false,earliest=0;
  return async function lookup(req,res,next){
    if(req.url?.split('?')[0]!==directoryPath)return next();
    const respond=(status,value={})=>{
      if(res.destroyed||res.writableEnded)return;
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
      res.end(JSON.stringify(value));
    };
    const h=req.headers;
    if(req.url!==directoryPath||req.method!=='POST'||h.host!==host||h.origin!==origin||
       req.socket.remoteAddress!=='127.0.0.1'||req.socket.localPort!==port||
       (h['sec-fetch-site']&&h['sec-fetch-site']!=='same-origin')||
       h['content-type']!=='application/json'||h.cookie)return respond(403);
    if(!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(h.authorization??'')||
       h.authorization.length>8192)return respond(401);
    if(!/^[1-9]\d{0,2}$/.test(h['content-length']??'')||Number(h['content-length'])>512)return respond(413);
    let args;
    try{
      const parts=[];
      for await(const part of req)parts.push(part);
      args=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(Object.keys(args).sort().join(',')!=='customer,entity,revision'||args.entity!==entity||
         args.customer!==customer||!Number.isSafeInteger(args.revision)||args.revision<1)return respond(403);
    }catch{return respond(400);}
    if(active||Date.now()<earliest)return respond(429);
    active=true;
    const controller=new AbortController();
    const stop=()=>controller.abort();
    res.once('close',stop);
    try{
      if(res.destroyed)return;
      const lookup=createRecipientService({
        billing:sessionClient(h.authorization),
        permit:scope=>scope.entity===entity&&scope.customer===customer&&scope.document===null&&
          scope.revision===args.revision&&scope.siren===publicExample,
        request:mode==='recorded'?replay:async(url,init)=>{
          earliest=Date.now()+1000;
          return globalThis.fetch(url,init);
        },
      });
      const result=await lookup({entity,customer,signal:controller.signal});
      return respond(200,{...result,source:mode});
    }catch(err){
      if(err?.message==='BILLING_DIRECTORY_SCOPE')return respond(403);
      if(err?.message==='BILLING_DIRECTORY_LIMIT'){
        earliest=Date.now()+60000;return respond(429);
      }
      return respond(503);
    }finally{
      res.off('close',stop);
      active=false;
    }
  };
}

// An ephemeral, local DevTools page. Never print protocol messages or page contents.
import {setTimeout as delay} from 'node:timers/promises';
const local='http://127.0.0.1:4279';
const endpoint='http://127.0.0.1:9237';

async function openPage(chrome){
  let observed='socket indisponible';
  for(let i=0;i<100;i++){
    try{
      const data=await fetch(endpoint+'/json/list',{signal:AbortSignal.timeout(1500)});
      const list=await data.json();
      observed='onglets '+list.length;
      const tabs=list.filter(p=>p.type==='page'||p.type==='webview');
      const page=list.find(p=>p.type!=='service_worker'&&p.url===local+'/connexion')||
        (chrome&&tabs.length===1&&/^(?:about:blank|chrome(?:-native)?:\/\/newtab\/?|)$/.test(tabs[0].url)?tabs[0]:null);
      if(page){
        observed='page trouvée sans accès au moteur';
        const path=page.webSocketDebuggerUrl?new URL(page.webSocketDebuggerUrl).pathname:'/devtools/page/'+page.id;
        if(/^\/devtools\/page\/[a-zA-Z0-9._-]+$/.test(path)){
          return new WebSocket('ws://127.0.0.1:9237'+path);
        }
      }
    }catch{ /* The WebView is still starting. */ }
    await delay(350);
  }
  throw new Error('Page locale Android introuvable · '+observed);
}

function watch(){
  if(window!==window.top||location.origin!=='http://127.0.0.1:4279')return;
  let previous=false;
  const inspect=()=>{
    const visible=!!document.querySelector('.billing,.bill-paper,a[href^="/formateur/facturation"]')||
      /QA-0001|PRIVATE_FIXTURE_ONLY/.test(document.body?.textContent||'');
    if(visible&&!previous)window.__cpObserved('private');
    previous=visible;
  };
  new MutationObserver(inspect).observe(document,{subtree:true,childList:true,characterData:true});
  window.addEventListener('pageshow',inspect);
  inspect();
}

export async function connect(chrome=false,protectInitially=false){
  const ws=await openPage(chrome);
  const waiting=new Map();
  let seq=0,restricted=protectInitially,leak=false,unexpected=false,external=false,dialogs=0;
  const counts={access:0,invoices:0,logins:0,logouts:0,visits:0,html:0,scripts:0,errors:0,workerDocument:false};
  await new Promise((ok,fail)=>{
    ws.onopen=ok;
    ws.onerror=()=>fail(new Error('Connexion au navigateur Android impossible'));
  });
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;
    const timeout=setTimeout(()=>{waiting.delete(id);reject(new Error('Délai dépassé · '+method));},15000);
    waiting.set(id,result=>{
      clearTimeout(timeout);
      if(result?.error){
        const transient=/context.*destroyed|Cannot find context|Inspected target navigated/i.test(result.error.message);
        return reject(new Error(transient?'Navigation':('Commande indisponible · '+method)));
      }
      resolve(result?.result);
    });
    ws.send(JSON.stringify({id,method,params}));
  });
  ws.onmessage=({data})=>{
    const {id,method,params,result,error}=JSON.parse(data);
    if(id){
      waiting.get(id)?.({result,error});
      waiting.delete(id);return;
    }
    if(method==='Runtime.bindingCalled'&&params.name==='__cpObserved'&&restricted)leak=true;
    if(method==='Runtime.exceptionThrown')counts.errors++;
    if(method==='Page.navigatedWithinDocument'||method==='Page.frameNavigated'){
      const url=params.frame?.url??params.url;
      if(url?.startsWith(local+'/formateur/facturation?')&&new URL(url).searchParams.has('piece'))counts.visits++;
    }
    if(method==='Page.javascriptDialogOpening'){
      const discard=params.type==='confirm'&&params.message.includes('perdre la saisie');
      if(discard)dialogs++;else unexpected=true;
      void call('Page.handleJavaScriptDialog',{accept:discard}).catch(()=>{unexpected=true;});
    }
    if(method==='Network.requestWillBeSent'){
      const {url,headers}=params.request;
      if(!/^https?:/.test(url))return;
      const target=new URL(url);
      if(target.origin!==local){external=true;return;}
      if(restricted&&target.pathname!=='/rest/v1/pilot_access'&&(
        target.pathname.startsWith('/__billing/')||Object.entries(headers).some(([k,v])=>
          /^(accept|content)-profile$/i.test(k)&&v==='billing_api')))leak=true;
    }
    if(method==='Network.responseReceived'){
      const r=params.response;
      if(r.url===local+'/connexion'&&params.type==='Document'){
        counts.html=r.status;
        counts.workerDocument=r.status===200&&r.fromServiceWorker===true;
      }
      if(params.type==='Script'&&r.url.startsWith(local+'/assets/')&&r.status===200)counts.scripts++;
      if(!/^https?:/.test(r.url)||r.status<200||r.status>=300)return;
      const url=new URL(r.url);
      if(url.origin!==local)return;
      if(url.pathname==='/rest/v1/pilot_access')counts.access++;
      if(url.pathname==='/rest/v1/invoice_list')counts.invoices++;
      if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password')counts.logins++;
      if(url.pathname==='/auth/v1/logout')counts.logouts++;
    }
  };
  const evaluate=async(fn,arg)=>{
    const expression='('+fn.toString()+')('+JSON.stringify(arg)+')';
    for(let i=0;i<8;i++){
      try{
        const answer=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
        if(answer.exceptionDetails)throw new Error('Évaluation de l’interface Android impossible');
        return answer.result.value;
      }catch(error){
        if(error.message!=='Navigation')throw error;
        await delay(180);
      }
    }
    throw new Error('Contexte non rétabli après navigation');
  };
  await call('Page.enable');
  await call('Network.enable');
  await call('Runtime.enable');
  await call('Runtime.addBinding',{name:'__cpObserved'});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+watch.toString()+')()'});
  await evaluate(watch);
  const verify=()=>{
    if(leak)throw new Error('Un accès financier est réapparu hors pilote');
    if(external)throw new Error('Requête extérieure au serveur de test');
    if(unexpected)throw new Error('Dialogue inattendu dans la page');
  };
  return {evaluate,call,counts,close:()=>ws.close(),verify,dialogs:()=>dialogs,
    protect:async on=>{await evaluate(()=>true); verify(); restricted=on;}};
}

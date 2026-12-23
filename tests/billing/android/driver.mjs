import {sessionMatches} from '../session_store.mjs';
// Android system actions apply only to the clean CI emulator. No physical device selection.
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {journey} from './journey.mjs';
import {connect} from './cdp.mjs';
import {monitorDownloads} from './downloads.mjs';

const serial='emulator-5554';
const chrome=process.argv[2]==='chrome';
const app=chrome?'com.android.chrome':'fr.clementplane.recette';
const browser=chrome?'Chrome':'WebView';
const log=text=>console.error('PASS Android '+browser+' · '+text);
const ensure=(value,label)=>{if(!value)throw new Error(label);};
function adb(...args){
  try{
    return execFileSync('adb',['-s',serial,...args],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}).trim();
  }catch{throw new Error('Commande Android interrompue · '+args[0]);}
}
const shell=(...args)=>adb('shell',...args);
function foreground(){
  const line=shell('dumpsys','window','windows').split('\n').find(line=>/mCurrentFocus=/.test(line))||
    shell('dumpsys','activity','activities').split('\n').find(line=>/topResumedActivity=|mResumedActivity[:=]/.test(line))||'';
  return line.match(/\b[\w.]+\/[\w.$]+/)?.[0]||'indéterminé';
}
function sockets(){
  try{return shell('cat','/proc/net/unix').match(/@chrome_devtools_remote(?:_\d+)?\b/g)?.map(s=>s.slice(1))||[];}
  catch{return [];}
}
const key=async code=>{shell('input','keyevent','KEYCODE_'+code);await delay(400);};
const resume=async()=>{
  if(chrome)shell('am','start','-W','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER',
    '-n','com.android.chrome/com.google.android.apps.chrome.Main');
  else shell('am','start','-W','-n',app+'/.MainActivity');
  await delay(350);
};
const network=on=>on?adb('reverse','tcp:4279','tcp:4279'):adb('reverse','--remove','tcp:4279');
function control(action){
  return new Promise((ok,fail)=>{
    const timer=setTimeout(()=>fail(new Error('Accès pilote sans réponse')),15000);
    process.stdin.once('data',reply=>{
      clearTimeout(timer);
      if(reply.toString()!==action+'\n')fail(new Error('Commande pilote refusée'));
      else ok();
    });
    process.stdout.write(action+'\n');
  });
}
// Endpoint is intentionally rejected by the server. An HTTP response proves connectivity.
const probe=evaluate=>evaluate(async()=>{
  try{return (await fetch('/__lab/probe',{cache:'no-store',signal:AbortSignal.timeout(3500)})).status;}
  catch{return 0;}
});

// Launch the installed browser, never a packaged copy of Clementplane.
async function withBrowser(cold,exercise){
  await key('WAKEUP');
  shell('wm','dismiss-keyguard');
  if(chrome){
    // On Android the initial tab can be a native new-tab surface, and may
    // have no renderer. Create a local target before driving its navigation.
    shell('am','start','-W','-a','android.intent.action.VIEW','-d','http://127.0.0.1:4279/connexion',
      '-n','com.android.chrome/com.google.android.apps.chrome.Main');
    await delay(1200);
    if(cold)for(let i=0;i<30&&!sockets().length;i++)await delay(400);
    console.error('État Android · Chrome',foreground(),'points de connexion',sockets().length);
  }else await resume();
  const pid=shell('pidof',app);
  ensure(/^\d+$/.test(pid),'Activité Android absente');
  adb('forward','tcp:9237','localabstract:'+(chrome?(sockets()[0]||'chrome_devtools_remote'):'webview_devtools_remote_'+pid));
  const cdp=await connect(chrome,cold).catch(error=>{
    console.error('État Android · application',foreground(),'points de connexion',sockets().length);
    const logs=adb('logcat','-t','400','-v','brief','AndroidRuntime:E','chromium:E','ActivityTaskManager:W','*:S');
    console.error('État Android · erreurs système',logs.match(/\b(?:[\w.]+(?:Exception|Error)|FATAL|ANR)\b/g)?.slice(-5)||[]);
    throw error;
  });
  const {evaluate,counts}=cdp;
  try{
    if(chrome){
      // Navigate from inside the tab with a fresh request and no external referrer.
      await cdp.call('Page.bringToFront');
      const start=await cdp.call('Page.navigate',{url:'http://127.0.0.1:4279/connexion',transitionType:'typed'});
      if(start.errorText)throw new Error('Échec de navigation · '+start.errorText.replace(/[^a-zA-Z0-9]/g,' '));
    }
    for(let i=0;i<90&&!await evaluate(()=>!!document.querySelector('form.auth-form'));i++)await delay(220);
    const state=await evaluate(()=>[location.origin==='http://127.0.0.1:4279',
      !document.hidden,document.hasFocus(),!!document.querySelector('form.auth-form'),
      document.body?.textContent.includes('Essai local · Données fictives')]);
    console.error('État Android · origine, visibilité, focus, connexion, bandeau',...state,
      'HTTP, scripts, erreurs',counts.html,counts.scripts,counts.errors);
    ensure(state[0]&&state[3]&&state[4],'Formulaire local indisponible');
    const info=await evaluate(()=>[navigator.userAgent,innerWidth,navigator.maxTouchPoints]);
    ensure(/Android 1[0-9]/.test(info[0])&&/; wv\)/.test(info[0])!==chrome&&
      info[1]>280&&info[1]<=600&&info[2]>0,'Écran mobile Android attendu');
    if(!cold)log('Moteur '+info[0].match(/Chrome\/(\d+)/)?.[1]+', largeur '+info[1]+' px et entrée tactile');
    await exercise(cdp,pid);
    cdp.verify();
  }finally{
    cdp.close();
    adb('forward','--remove','tcp:9237');
    shell('am','force-stop',app);
  }
}

async function run(){
  ensure(process.env.CP_ANDROID_LAB==='temporary'&&shell('getprop','ro.kernel.qemu')==='1'&&
    shell('getprop','ro.build.version.sdk')===(chrome?'36':'35'),'Émulateur temporaire requis');
  network(true);
  const downloads=chrome?monitorDownloads(shell):null;
  let previous;
  await withBrowser(false,async(cdp,pid)=>{
    const {evaluate,protect,counts}=cdp;
    const tap=async selector=>{
      const position=await evaluate(s=>{
        const box=document.querySelector(s).getBoundingClientRect();
        return {x:box.left+box.width/2,y:box.top+box.height/2};
      },selector);
      await cdp.call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[position]});
      await delay(80);
      await cdp.call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await delay(350);
    };
    const back=async()=>{
      await delay(650);
      const state=()=>evaluate(()=>[
        document.hidden,document.hasFocus(),navigation.currentEntry.index,
        ['planning','propositions','parametres'].find(p=>location.pathname==='/formateur/'+p)||'autre',
      ]);
      const start=await state();
      console.error('Retour · départ',foreground(),start[2],start[3]);
      for(let i=0;i<2;i++){
        await key('BACK');
        await delay(1250);
        const [hidden,focused,index,view]=await state();
        console.error('Retour · visibilité, focus, index, rubrique',!hidden,focused,index,view);
        if(!chrome)console.error('Retour · réception',adb('logcat','-d','-s','CpLab:I').match(/Back index \d+/g)||[]);
        if(hidden||index!==start[2]||view!==start[3])return !hidden&&index<start[2]&&view==='planning';
      }
      return false;
    };
    const reconnect=async()=>{
      ensure(await probe(evaluate)===403,'Adresse de contrôle indisponible');
      network(false);
      ensure(await probe(evaluate)===0,'La coupure du relais n’est pas observée');
      network(true);
      ensure(await probe(evaluate)===403,'Le relais ne répond plus');
      cdp.verify();
      log('Rupture puis rétablissement du lien avec le serveur local');
    };
    const {returned,invoice}=await journey({
      evaluate,control,resume,log,protect,counts,reconnect,downloads,
      home:()=>key('HOME'),back,tap,sleep:()=>key('SLEEP'),
      wake:async()=>{await key('WAKEUP');shell('wm','dismiss-keyguard');await delay(500);},
    });
    ensure(counts.logins>=2&&counts.logouts>=2&&counts.invoices>=1&&counts.access>=2,
      'Réponses des services d’authentification ou de facturation manquantes');
    cdp.verify();
    ensure(returned,'Agenda absent après Retour Android');
    const declared=await evaluate(async()=>{
      const link=document.querySelector('link[rel="manifest"]')?.href;
      if(link!==location.origin+'/manifest.webmanifest')return false;
      const manifest=await (await fetch(link)).json();
      return manifest.start_url==='/connexion'&&manifest.scope==='/'&&manifest.display==='standalone'&&
        manifest.short_name==='CP Essai'&&manifest.name==='Clementplane · Essai local';
    });
    ensure(declared,'Point de départ de l’application incorrect');
    previous={pid,invoice,time:await evaluate(()=>performance.timeOrigin)};
  });
  if(downloads){
    downloads.clear();
    log('Fichier toujours identique après déconnexion et arrêt de Chrome, puis supprimé du téléphone virtuel');
  }
  network(false);
  await withBrowser(true,async({evaluate,counts},pid)=>{
    ensure(pid!==previous.pid,'Processus du navigateur non renouvelé');
    ensure(await probe(evaluate)===0,'Relais encore actif au redémarrage');
    const state=await evaluate(before=>{
      const nav=performance.getEntriesByType('navigation')[0];
      return {
        newPage:performance.timeOrigin!==before&&location.pathname==='/connexion',
        worker:navigator.serviceWorker.controller?.scriptURL===location.origin+'/sw.js',
        timed:nav?.workerStart>0,
        clean:!document.querySelector('.billing,.bill-paper,a[href^="/formateur/facturation"]')&&
          !/QA-0001|PRIVATE_FIXTURE_ONLY/.test(document.body.textContent),
      };
    },previous.time);
    state.signedOut=await evaluate(sessionMatches,null);
    // At browser startup a worker can handle navigation before the page's
    // timing origin. In that case use Chrome's direct response attribution.
    console.error('État Android · nouvel écran, contrôle, chronométrage, réponse du cache, déconnexion, confidentialité',
      state.newPage,state.worker,state.timed,counts.workerDocument,state.signedOut,state.clean);
    ensure(state.newPage&&state.signedOut&&state.clean,'Reprise hors ligne incorrecte');
    ensure(state.worker&&(counts.workerDocument||state.timed),'Service worker non confirmé au démarrage');
    ensure(counts.logins===0&&counts.invoices===0,'Lecture financière au redémarrage');
    network(true);
    ensure(await probe(evaluate)===403,'Serveur non retrouvé après le redémarrage');
    log('Démarrage à froid sans serveur, connexion disponible depuis le cache sans session ni facture');
    const before=await evaluate(()=>performance.timeOrigin);
    await evaluate(url=>{location.assign(url);},previous.invoice);
    const redirected=old=>performance.timeOrigin!==old&&location.pathname==='/connexion'&&
      !!document.querySelector('form.auth-form')&&!document.querySelector('.billing,.bill-paper');
    for(let i=0;i<60&&!await evaluate(redirected,before);i++)await delay(200);
    ensure(await evaluate(redirected,before)&&await evaluate(sessionMatches,null)&&
      counts.logins===0&&counts.invoices===0,'Ancien lien non protégé après redémarrage');
    log('Retour du réseau et lien de facture toujours refusé après redémarrage');
  });
}

try{await run();}
catch(error){
  // Never emit CDP events, request bodies, DOM, stack traces or credentials.
  const text=error?.message||'incident';
  console.error('ÉCHEC Android '+browser+' · '+(/^[\p{L}\d /·’'(),.–€-]{1,140}$/u.test(text)?text:'Incident du pilote'));
  process.exitCode=1;
}finally{process.stdin.pause();}

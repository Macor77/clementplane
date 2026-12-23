// Android system actions apply only to the clean CI emulator. No physical device selection.
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {journey} from './journey.mjs';
import {connect} from './cdp.mjs';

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
async function run(){
  ensure(process.env.CP_ANDROID_LAB==='temporary'&&shell('getprop','ro.kernel.qemu')==='1'&&
    shell('getprop','ro.build.version.sdk')==='35','Émulateur temporaire requis');
  network(true);
  await key('WAKEUP');
  shell('wm','dismiss-keyguard');
  if(chrome){
    const launch=()=>shell('am','start','-W','-a','android.intent.action.VIEW','-d','http://127.0.0.1:4279/connexion',
      '-n','com.android.chrome/com.google.android.apps.chrome.Main');
    let status=launch();
    for(let i=0;i<24&&!sockets().length;i++){
      if(i===12){
        console.error('État Android · premier démarrage',foreground(),status.includes('Status: ok'));
        shell('am','force-stop',app);
        shell('am','clear-debug-app');
        status=launch();
      }
      await delay(500);
    }
    console.error('État Android · Chrome',foreground(),status.includes('Status: ok'),'points de connexion',sockets().length);
  }
  else await resume();
  const pid=shell('pidof',app);
  ensure(/^\d+$/.test(pid),'Activité Android absente');
  adb('forward','tcp:9237','localabstract:'+(chrome?(sockets()[0]||'chrome_devtools_remote'):'webview_devtools_remote_'+pid));
  const cdp=await connect(chrome).catch(error=>{
    console.error('État Android · application',foreground(),'points de connexion',sockets().length);
    const logs=adb('logcat','-t','400','-v','brief','AndroidRuntime:E','chromium:E','ActivityTaskManager:W','*:S');
    console.error('État Android · erreurs système',logs.match(/\b(?:[\w.]+(?:Exception|Error)|FATAL|ANR)\b/g)?.slice(-5)||[]);
    throw error;
  });
  const {evaluate,protect,counts}=cdp;
  try{
    for(let i=0;i<60&&!await evaluate(()=>!!document.querySelector('form.auth-form'));i++)await delay(220);
    const info=await evaluate(()=>[navigator.userAgent,innerWidth,navigator.maxTouchPoints]);
    ensure(/Android 1[0-9]/.test(info[0])&&/; wv\)/.test(info[0])!==chrome&&
      info[1]>280&&info[1]<=600&&info[2]>0,'Écran mobile Android attendu');
    log('Moteur '+info[0].match(/Chrome\/(\d+)/)?.[1]+', largeur '+info[1]+' px et entrée tactile');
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
    const {returned}=await journey({
      evaluate,control,resume,log,protect,counts,
      home:()=>key('HOME'),back,tap,sleep:()=>key('SLEEP'),
      wake:async()=>{await key('WAKEUP');shell('wm','dismiss-keyguard');await delay(500);},
    });
    ensure(counts.logins>=2&&counts.logouts>=2&&counts.invoices>=1&&counts.access>=2,
      'Réponses des services d’authentification ou de facturation manquantes');
    cdp.verify();
    // Endpoint is intentionally rejected by the server. An HTTP response proves connectivity.
    const probe=()=>evaluate(async()=>{
      try{return (await fetch('/__lab/probe',{cache:'no-store',signal:AbortSignal.timeout(3500)})).status;}
      catch{return 0;}
    });
    ensure(await probe()===403,'Adresse de contrôle indisponible');
    network(false);
    ensure(await probe()===0,'La coupure du relais n’est pas observée');
    network(true);
    ensure(await probe()===403,'Le relais ne répond plus');
    cdp.verify();
    log('Rupture puis rétablissement du lien avec le serveur local');
    ensure(returned,'Agenda absent après Retour Android');
  }finally{
    cdp.close();
    adb('forward','--remove','tcp:9237');
    shell('am','force-stop',app);
  }
}

try{await run();}
catch(error){
  // Never emit CDP events, request bodies, DOM, stack traces or credentials.
  const text=error?.message||'incident';
  console.error('ÉCHEC Android '+browser+' · '+(/^[\p{L}\d /·’'(),.–€-]{1,140}$/u.test(text)?text:'Incident du pilote'));
  process.exitCode=1;
}finally{process.stdin.pause();}

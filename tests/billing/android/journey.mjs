import {sessionMatches} from '../session_store.mjs';
// The Android Activity drives Home, power and Back. The JS driver uses only the
// rendered UI, except for observing cache/session state and following an old link.
import {setTimeout as delay} from 'node:timers/promises';
import {exportJourney} from './export.mjs';

const origin='http://127.0.0.1:4279';
const mobile='nav[aria-label="Navigation mobile formateur"] a';
const tabs='nav[aria-label="Rubriques Facturation"] a';
const days='input[aria-label="Délai de règlement (jours)"]';
const content='.billing,.bill-paper,a[href^="/formateur/facturation"]';
const ensure=(ok,label)=>{if(!ok)throw new Error(label);};

export async function journey({evaluate,control,home,resume,back,sleep,wake,protect,log,counts,tap,reconnect,downloads}){
  const wait=async(label,fn,arg)=>{
    const limit=Date.now()+30000;
    do{
      if(await evaluate(fn,arg))return;
      await delay(180);
    }while(Date.now()<limit);
    throw new Error(label);
  };
  const click=(label,selector='button')=>wait('Commande introuvable · '+label,([name,query])=>{
    const button=[...document.querySelectorAll(query)].find(el=>!el.disabled&&el.getClientRects().length&&
      (el.getAttribute('aria-label')||el.textContent).trim().startsWith(name));
    if(!button)return false;
    button.scrollIntoView({block:'center',behavior:'instant'});
    button.click();
    return true;
  },[label,selector]);
  const checkSession=async actor=>{
    await wait('Session inattendue',sessionMatches,actor?actor.toLowerCase()+'-test@example.invalid':null);
  };
  const cachesClean=async()=>{
    ensure(await evaluate(async()=>{
      let installed=false;
      for(const name of await caches.keys()){
        for(const item of await (await caches.open(name)).keys()){
          const u=new URL(item.url);
          if(u.pathname==='/index.html')installed=true;
          if(u.origin!==location.origin||/^\/(?:rest\/v1|auth\/v1|formateur\/facturation|__billing|__lab)(?:\/|$)/.test(u.pathname)||
             /^\/assets\/(?:BillingPage|InvoiceFaq|invoice-layout|pdf)-[^/]+\.(?:css|js)$/.test(u.pathname))return false;
        }
      }
      return installed;
    }),'Cache absent ou privé');
  };
  const login=()=>wait('Connexion indisponible',base=>location.origin===base&&location.pathname==='/connexion'&&
    document.body?.textContent.includes('Essai local · Données fictives')&&
    ['Alex','Sam'].every(name=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Essayer avec '+name)),origin);
  const agenda=()=>wait('Agenda inaccessible',selector=>!document.hidden&&location.pathname==='/formateur/planning'&&
    document.querySelector(selector)?.getClientRects().length,mobile);
  const noAccess=async()=>{
    ensure(await evaluate(selector=>!document.querySelector(selector)&&
      !/QA-0001|PRIVATE_FIXTURE_ONLY/.test(document.body.textContent),content),'Accès financier hors pilote');
  };
  const signIn=async name=>{
    await click('Essayer avec '+name);
    await agenda();
    await checkSession(name);
    await wait('Menu du profil',([selector,path])=>[...document.querySelectorAll(selector)]
      .some(link=>link.textContent.trim()==='Factures'&&link.getAttribute('href')===path),
      [mobile,name==='Alex'?'/formateur/facturation':'/formateur/factures']);
    await evaluate(()=>[...document.querySelectorAll('.tn-tour-offer button')].find(b=>b.textContent.trim()==='Passer')?.click());
  };
  const signOut=async()=>{
    await click('Profil',mobile);
    await click('Paramètres','nav[aria-label="Rubriques Mon profil"] a');
    await click('Se déconnecter');
    await login();
    await checkSession(null);
    await noAccess();
  };
  const paper=()=>wait('Facture ou total TTC incorrect',()=>{
    const el=document.querySelector('.bill-paper');
    return !document.hidden&&el?.getClientRects().length&&el.textContent.includes('QA-0001')&&
      !el.textContent.includes('PRIVATE_FIXTURE_ONLY')&&el.querySelector('dd.bill-grand')?.textContent.replace(/\s/g,'')==='480,00€';
  });
  const navigate=async url=>{
    ensure(new URL(url).origin===origin,'Navigation non locale');
    const before=await evaluate(()=>performance.timeOrigin);
    await evaluate(next=>{location.assign(next);},url);
    await wait('Nouvelle navigation absente',old=>performance.timeOrigin!==old&&document.readyState==='complete',before);
  };

  await login();
  await wait('Service worker inactif',async()=> (await navigator.serviceWorker?.getRegistration())?.active?.state==='activated');
  await navigate(origin+'/connexion');
  await login();
  ensure(await evaluate(()=>navigator.serviceWorker.controller?.scriptURL===location.origin+'/sw.js'&&
    performance.getEntriesByType('navigation')[0]?.workerStart>0),'Navigation sans service worker');
  await cachesClean();
  log('Service worker actif, connexion de test et caches vérifiés');
  await signIn('Alex');
  await click('Factures',mobile);
  await click('Suivi · QA-0001');
  await click('Voir la facture et le PDF');
  await paper();
  const invoice=await evaluate(()=>location.href);
  ensure(new URL(invoice).searchParams.has('piece')&&new URL(invoice).searchParams.has('emetteur'),'Lien de facture incomplet');
  await cachesClean();
  log('Alex consulte QA-0001 à 480 € TTC');

  await click('Paramètres de facturation',tabs);
  await click('Règlement','.bill-sections button');
  await wait('Délai absent',selector=>document.querySelector(selector)?.getClientRects().length,days);
  const original=await evaluate(selector=>document.querySelector(selector).value,days);
  const pending=original==='37'?'38':'37';
  await evaluate(([selector,value])=>{
    const el=document.querySelector(selector);
    el.scrollIntoView({block:'center',behavior:'instant'});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  },[days,pending]);
  const retained=()=>wait('Saisie non retrouvée',([selector,value])=>{
    const el=document.querySelector(selector);
    return !document.hidden&&el?.getClientRects().length&&el.value===value;
  },[days,pending]);
  await retained();
  const hidden=()=>wait('Page non suspendue par Android',()=>document.hidden&&
    !!document.querySelector('[data-pilot-paused][inert]'));
  await home();
  await hidden();
  await resume();
  await retained();
  log('Accueil Android, passage en arrière-plan et reprise du délai non enregistré');

  await click('Factures',tabs);
  await click('Ouvrir QA-0001');
  await paper();
  await sleep();
  await hidden();
  await control('s');
  await evaluate(()=>{
    const monitor={shown:false};
    const inspect=()=>{
      if(!document.hidden&&document.querySelector('.bill-paper')?.getClientRects().length)monitor.shown=true;
    };
    monitor.observer=new MutationObserver(inspect);
    monitor.observer.observe(document,{subtree:true,attributes:true,childList:true});
    document.addEventListener('visibilitychange',inspect,{once:true});
    window.__cpResumeMonitor=monitor;
  });
  await wake();
  await agenda();
  await noAccess();
  ensure(await evaluate(()=>{
    const monitor=window.__cpResumeMonitor;
    if(!monitor)return false;
    monitor.observer.disconnect();
    delete window.__cpResumeMonitor;
    return !monitor.shown;
  }),'Pièce réaffichée ou écran recréé après suspension');
  log('Écran éteint, retrait du droit et réveil sur l’agenda sans réaffichage');
  await control('r');
  await navigate(invoice);
  await paper();
  await checkSession('Alex');
  log('Droit rétabli, même facture retrouvée');

  await signOut();
  await protect(true);
  await signIn('Sam');
  await noAccess();
  log('Session d’Alex fermée, Sam connecté avec le lien vers l’annonce');
  // Test the exact saved entry even when Android skips intermediate SPA
  // entries without a user gesture. Test the hardware Back action separately.
  const indices=await evaluate(url=>{
    const current=window.navigation.currentEntry.index;
    const previous=window.navigation.entries().filter(item=>item.index<current&&item.url===url).at(-1);
    return [current,previous?.index??-1];
  },invoice);
  const [current,target]=indices;
  ensure(target>=0&&current>target&&current-target<=8,'Historique de la facture absent');
  const attempts=counts.visits;
  await evaluate(distance=>history.go(distance),target-current);
  await wait('Ancienne entrée non atteinte',expected=>window.navigation.currentEntry.index===expected,target);
  await agenda();
  ensure(counts.visits>attempts,'Ancienne facture non demandée par la navigation');
  await checkSession('Sam');
  await noAccess();
  log('Ancienne facture refusée à Sam dans l’historique de navigation');
  await navigate(invoice);
  await agenda();
  await checkSession('Sam');
  await noAccess();
  await cachesClean();
  log('Lien direct de la facture refusé à Sam et cache sans pièce privée');
  // Populate Android history through trusted touches on actual bottom-menu links.
  // Script-directed navigation may be skipped by the browser's physical Back key.
  for(const path of ['propositions','planning','factures']){
    const selector=mobile+'[href="/formateur/'+path+'"]';
    await wait('Lien du menu indisponible',s=>{
      const el=document.querySelector(s),box=el?.getBoundingClientRect();
      return box?.width>0&&box?.height>0&&el.contains(document.elementFromPoint(
        box.left+box.width/2,box.top+box.height/2));
    },selector);
    await tap(selector);
    await wait('Changement de rubrique non observé',p=>location.pathname==='/formateur/'+p,path);
    await noAccess();
  }
  await wait('Annonce indisponible',()=>[...document.querySelectorAll('h1')]
    .some(el=>el.getClientRects().length&&el.textContent.trim()==='Factures')&&
    document.body.innerText.includes('Fonctionnalité en cours de développement')&&
    [...document.querySelectorAll('a[href="/formateur/planning"]')]
      .some(el=>el.getClientRects().length&&el.textContent.trim()==='Retour à mon agenda'));
  await noAccess();
  const returned=await back();
  if(returned)await agenda();
  await checkSession('Sam');
  await noAccess();
  if(returned)log('Touche Retour du système Android, agenda de Sam sans donnée financière');
  else console.error('Retour · destination attendue absente, contrôle de l’export séparé');
  await signOut();
  await reconnect();
  // Request the link without a session. Only the authenticated owner should
  // be able to resume reading the document after the connection comes back.
  await navigate(invoice);
  await login();
  await checkSession(null);
  await noAccess();
  const prior=counts.invoices;
  await protect(false);
  await click('Essayer avec Alex');
  await paper();
  await checkSession('Alex');
  ensure(counts.invoices>prior&&await evaluate(url=>location.href===url,invoice),'Pièce non relue par le titulaire');
  log('Après la coupure, lien protégé hors session et facture retrouvée après connexion');
  await navigate(origin+'/formateur/facturation/parametres');
  await click('Règlement','.bill-sections button');
  await exportJourney({evaluate,wait,click,log,invoice:new URL(invoice),downloads});
  await cachesClean();
  await signOut();
  log('Sessions fermées et caches contrôlés après export');
  return {returned,invoice};
}

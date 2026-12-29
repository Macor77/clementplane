import {sessionMatches} from './session_store.mjs';
// Run from the repository root against an already-running disposable lab.
// Neither the app's responses nor its browser sessions are stubbed here.
import {createRequire} from 'node:module';
import {decodeSeed,fixtureCode} from './fixture_totp.mjs';
import {resolve} from 'node:path';
const {chromium,expect}=createRequire(resolve('package.json'))('@playwright/test');
const ui=expect.configure({timeout:15000});
const hidden='.billing,.bill-paper,a[href^="/formateur/facturation"]';
const demo=/^Essayer avec (?:Alex|Sam)$/;
const privateText=/QA-0001|PRIVATE_FIXTURE_ONLY|preuve-recette\.png/;
const here='/formateur/planning';
const durable=process.argv[2]==='private-https'&&['enroll','enroll_correct','enroll_refused','enroll_fast','drafts','blocked','retained','company','issue','credit','readonly'].includes(process.argv[3]);
const endpoint=durable?'/rest/v1/rpc/trainer_billing_access':'/rest/v1/pilot_access';
let browser,stage='configuration',problem='échec de vérification',lastStatus='';
function check(pass,reason){
  if(!pass){problem=reason;throw new Error('test');}
}
function start(step){
  stage=step;
  problem='écran attendu absent ou requête interrompue';
  lastStatus='';
}
const mobile=process.argv[2]!=='desktop';
const privateSite=process.argv[2]==='private-https';
const dual=privateSite&&['dual','suspended','company','issue','credit','readonly'].includes(process.argv[3]);
const admitted=process.argv[3]==='dual';
const mode=privateSite?'HTTPS local':mobile?'mobile':'ordinateur';
function pass(label){console.log('PASS '+mode+' · '+label);}

async function checkExport(download,invoice){
  try{
    check(download.suggestedFilename()==='Facturation-recette.json','nom du fichier inattendu');
    const stream=await download.createReadStream();
    const parts=[];
    for await(const part of stream)parts.push(part);
    const bundle=JSON.parse(Buffer.concat(parts).toString('utf8'));
    const doc=bundle.documents?.[0];
    check(bundle.format==='clementplane-billing-fixture-v1'&&bundle.entity?.id===invoice.searchParams.get('emetteur')&&
      bundle.documents.length===1&&doc?.id===invoice.searchParams.get('piece')&&doc.status==='issued'&&
      doc.snapshot?.number==='QA-0001'&&doc.snapshot?.amounts?.gross===480&&
      bundle.archives?.length===1&&bundle.archives[0].document_id===doc.id,
      'la pièce exportée diffère de celle consultée');
  }finally{
    await download.delete();
  }
}
async function checkIntake(page,base){
  const {readFile,writeFile}=await import('node:fs/promises');
  const {existsSync}=await import('node:fs');
  const original=await readFile(resolve(process.env.HOME,'original.png'));
  const marker=await readFile(resolve(process.env.HOME,'marker.png'));
  const card=page.locator('section.bill-card').filter({has:page.getByRole('heading',{name:'Justificatifs',exact:true})});
  const input=card.locator('input[type=file]');
  const attach=card.getByRole('button',{name:'Joindre le justificatif'});
  const downloads=card.getByRole('button',{name:/^Télécharger /});
  const send=async expected=>{
    const [reply]=await Promise.all([
      page.waitForResponse(r=>r.url()===base+'/rest/v1/rpc/store_evidence'&&r.request().method()==='POST'),
      attach.click(),
    ]);
    check(reply.status()===expected,'réponse inattendue du dépôt');
    return reply.request().postDataJSON().p_command;
  };
  start('justificatif pendant la panne du validateur');
  await input.setInputFiles({name:'preuve-recette.png',mimeType:'image/png',buffer:original});
  const command=await send(503);
  await ui(card.getByRole('alert')).toHaveText(/indisponible.*Aucun justificatif enregistré.*Réessaie/);
  await ui(input).toHaveValue(/preuve-recette\.png$/);
  await ui(attach).toBeEnabled();
  await ui(downloads).toHaveCount(0);
  pass('analyse indisponible, sélection conservée et aucun justificatif proposé');
  start('redémarrage du validateur isolé');
  await writeFile('/tmp/cp-observed-outage','',{flag:'wx'});
  await ui.poll(()=>existsSync('/tmp/cp-validator-ready'),{timeout:35000}).toBe(true);
  start('nouvel essai du même justificatif');
  check(command&&await send(200)===command,'identifiant de commande modifié');
  await ui(card.getByRole('status')).toHaveText('Justificatif enregistré.');
  await ui(input).toHaveValue('');
  await ui(attach).toBeDisabled();
  await ui(downloads).toHaveCount(1);
  start('relecture de la pièce originale');
  const [file]=await Promise.all([page.waitForEvent('download'),downloads.click()]);
  try{
    check(file.suggestedFilename()==='preuve-recette.png'&&original.equals(await readFile(await file.path())),
      'fichier téléchargé différent de l’original');
  }finally{await file.delete();}
  pass('même sélection et même commande, un justificatif téléchargé à l’identique');
  start('refus du témoin de détection');
  await input.setInputFiles({name:'temoin.png',mimeType:'image/png',buffer:marker});
  await send(422);
  await ui(card.getByRole('alert')).toHaveText(/a refusé ce fichier/);
  await ui(downloads).toHaveCount(1);
  await ui(downloads).toHaveText('Télécharger preuve-recette.png');
  pass('témoin refusé, seul le premier justificatif est proposé');
}
async function exercise(){
  const base=process.env.CP_LAB_ORIGIN;
  const origin=new URL(base);
  check(origin.origin===base&&origin.hostname==='127.0.0.1'&&origin.port&&
    origin.protocol===(privateSite?'https:':'http:'),'origine locale attendue');
  const viaRelay=process.argv[2]==='relay';
  const accounts=viaRelay?['alex','sam'].map(name=>({email:name+'-test@example.invalid'})):
    JSON.parse(process.env.CP_LAB_ACCOUNTS);
  delete process.env.CP_LAB_ACCOUNTS;
  check(Array.isArray(accounts)&&accounts.length===2&&accounts.every(
    a=>typeof a.email==='string'&&/^[^\s@]+@example\.invalid$/i.test(a.email)&&
       (viaRelay||typeof a.password==='string'&&a.password.length>0))&&accounts[0].email!==accounts[1].email,
       'deux identifiants fictifs distincts attendus');
  const args=['--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'];
  if(privateSite){
    const pin=process.env.CP_TEST_SPKI;
    check(/^[A-Za-z0-9+/]{43}=$/.test(pin),'certificat éphémère absent');
    args.push('--ignore-certificate-errors-spki-list='+pin);
  }
  browser=await chromium.launch({
    executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,
    args,
  });
  const context=await browser.newContext({
    serviceWorkers:'allow',isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1440,height:940},locale:'fr-FR',
    acceptDownloads:true,
  });
  let forbid=false,leak=false,unexpected=0,jsErrors=0,external=0,checks=0,list=0;
  // Observe even a short-lived redisplay after signing out. No browser storage writes.
  await context.exposeBinding('__labFinanceVisible',()=>{if(forbid)leak=true;});
  await context.addInitScript(({hidden})=>{
    if(window!==window.top)return;
    let previous=false;
    const inspect=()=>{
      const visible=Boolean(document.querySelector(hidden))||/QA-0001|PRIVATE_FIXTURE_ONLY|preuve-recette\.png/.test(document.body?.textContent||'');
      if(visible&&!previous)void window.__labFinanceVisible();
      previous=visible;
    };
    new MutationObserver(inspect).observe(document,{subtree:true,childList:true,characterData:true});
    window.addEventListener('pageshow',inspect);
  },{hidden});
  context.on('request',req=>{
    const url=new URL(req.url());
    if(!/^https?:$/.test(url.protocol))return;
    if(url.origin!==base){
      external++;
      return;
    }
    const headers=req.headers();
    const financial=headers['accept-profile']==='billing_api'||headers['content-profile']==='billing_api'||
      url.pathname.startsWith('/rest/v1/rpc/trainer_billing')||url.pathname==='/functions/v1/billing-finalize';
    // An empty seat list triggers one invitation status check before showing the announcement.
    const enrollment=durable&&url.pathname==='/rest/v1/rpc/trainer_billing_enrollment'&&
      req.method()==='POST'&&JSON.stringify(req.postDataJSON())==='{"p_action":"status","p_args":{}}';
    if(forbid&&((financial&&url.pathname!==endpoint&&!enrollment)||url.pathname.startsWith('/__billing/')))unexpected++;
  });
  context.on('response',res=>{
    const url=new URL(res.url());
    if(url.origin!==base)return;
    if(privateSite&&res.headers()['cache-control']!=='private, no-store')unexpected++;
    if(!res.ok()&&res.status()>=400){
      const label=url.pathname==='/functions/v1/billing-finalize'?'finalize':url.pathname.match(/^\/(?:auth|rest)\/v1\/(?:rpc\/)?([a-z0-9_]+)$/)?.[1];
      if(label)lastStatus=(lastStatus+' ('+label+' HTTP '+res.status()+')').slice(-200);
    }
    if(res.status()===200&&url.pathname===endpoint)checks++;
    if(res.status()===200&&url.pathname==='/rest/v1/invoice_list')list++;
  });
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',()=>jsErrors++);
  if(privateSite&&!(await page.evaluate(()=>navigator.onLine))){
    // Docker has only loopback. Simulate an online device, not the network responses.
    // The container remains disconnected and Chromium must still reach the HTTPS server.
    const cdp=await context.newCDPSession(page);
    await cdp.send('Network.emulateNetworkConditions',{
      offline:false,latency:1,downloadThroughput:-1,uploadThroughput:-1,
    });
    console.log('HTTPS local · état en ligne simulé sur réseau isolé');
  }
  const menu=page.getByRole('navigation',{name:mobile?'Navigation mobile formateur':'Navigation espace formateur'});
  const login=page.locator('form.auth-form');
  const noLeak=async()=>{
    await ui(page.locator(hidden)).toHaveCount(0);
    await ui(page.locator('body')).not.toContainText(privateText);
    check(!leak,'une donnée ou un accès financier est réapparu');
    check(!unexpected,'appel financier hors pilote');
  };
  const cleanCaches=async()=>{
    if(privateSite){
      check(await page.evaluate(async()=>!(await caches.keys()).length&&
        !(await navigator.serviceWorker.getRegistrations()).length),'cache ou installation inattendue');
      return;
    }
    const result=await page.evaluate(async()=>{
      let installed=false,privateEntry=false;
      for(const name of await caches.keys()){
        for(const item of await (await caches.open(name)).keys()){
          const u=new URL(item.url);
          if(u.pathname==='/index.html')installed=true;
          if(u.origin!==location.origin||/^\/(?:rest\/v1|auth\/v1|formateur\/facturation|__billing|__lab)(?:\/|$)/.test(u.pathname)||
            /^\/assets\/(?:BillingPage|InvoiceFaq|invoice-layout|pdf)-[^/]+\.(?:css|js)$/.test(u.pathname))privateEntry=true;
        }
      }
      return {installed,privateEntry};
    });
    check(result.installed&&!result.privateEntry,'cache de la PWA inattendu');
  };
  const checkSession=async email=>{
    const ok=await page.evaluate(durable?target=>{
      const session=JSON.parse(localStorage.getItem('sb-127-auth-token')||'null');
      return target===null?!session:!!session?.access_token&&session.user.email===target;
    }:sessionMatches,email);
    check(ok,'état de session inattendu');
  };
  const signIn=async index=>{
    const account=accounts[index];
    await ui(login).toBeVisible();
    const form=privateSite||(index===0&&!viaRelay);
    if(form){
      await login.locator('input[type=email]').fill(account.email);
      await login.locator('input[autocomplete=current-password]').fill(account.password);
    }
    const previous=checks;
    const [result]=await Promise.all([
      page.waitForResponse(r=>r.url().startsWith(base+'/auth/v1/token?')&&
        new URL(r.url()).searchParams.get('grant_type')==='password'&&r.request().method()==='POST'),
      form?login.getByRole('button',{name:'Se connecter',exact:true}).click():
        page.getByRole('button',{name:'Essayer avec '+(index===0?'Alex':'Sam'),exact:true}).click(),
    ]);
    check(result.ok()&&result.request().postDataJSON().email===account.email,'connexion du compte attendu refusée');
    if(dual){
      stage='choix du profil formateur';
      await ui(page).toHaveURL(base+'/choisir-espace');
      await page.getByRole('button',{name:'Espace formateur',exact:true}).click();
    }
    if(privateSite)stage='ouverture de l’agenda';
    await ui(page).toHaveURL(base+here);
    if(privateSite)stage='navigation mobile';
    await ui(menu).toBeVisible();
    if(privateSite)stage='lecture des droits';
    await ui.poll(()=>checks).toBeGreaterThan(previous);
    await checkSession(account.email);
    await ui(page.getByRole('button',{name:demo})).toHaveCount(0);
    const skip=page.locator('.tn-tour-offer').getByRole('button',{name:'Passer',exact:true});
    if(await skip.isVisible())await skip.click();
  };
  const billingLink=menu.getByRole('link',{name:mobile?'Factures':'Facturation',exact:true});
  const openBilling=async()=>{
    // Both destinations have the same menu label. Wait for the grant or invitation.
    await ui(billingLink).toHaveAttribute('href','/formateur/facturation');
    await billingLink.click();
  };
  const checkAnnouncement=async()=>{
    await ui(billingLink).toHaveAttribute('href','/formateur/factures');
    await billingLink.click();
    await ui(page).toHaveURL(base+'/formateur/factures');
    await ui(page.getByRole('heading',{name:'Factures',level:1,exact:true})).toBeVisible();
    await ui(page.getByText(/Fonctionnalité en cours de développement/)).toBeVisible();
    await ui(page.getByRole('button',{name:'Nouvelle facture'})).toHaveCount(0);
    await noLeak();
    await page.getByRole('link',{name:'Retour à mon agenda',exact:true}).click();
    await ui(page).toHaveURL(base+here);
    await noLeak();
  };
  const settings=async()=>{
    await menu.getByRole('link',{name:mobile?'Profil':'Mon profil',exact:true}).click();
    await page.getByRole('navigation',{name:'Rubriques Mon profil'}).getByRole('link',{name:'Paramètres',exact:true}).click();
  };
  const signOut=async()=>{
    await settings();
    const [result]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).origin===base&&new URL(r.url()).pathname==='/auth/v1/logout'&&r.request().method()==='POST'),
      (mobile?page:page.locator('.app-sidebar')).getByRole('button',{name:'Se déconnecter',exact:true}).click(),
    ]);
    check(result.ok(),'déconnexion refusée par le serveur');
    await ui(page).toHaveURL(base+'/connexion');
    await ui(login).toBeVisible();
    await checkSession(null);
    await noLeak();
    forbid=true;
  };
  start('ouverture de la connexion');
  await page.goto(base+'/connexion');
  await ui(login).toBeVisible();
  if(privateSite){
    check(await page.evaluate(()=>window.isSecureContext&&location.protocol==='https:'),'contexte HTTPS absent');
    check(await page.evaluate(()=>navigator.onLine),'navigateur hors connexion');
    await ui(page.getByRole('button',{name:demo})).toHaveCount(0);
    await ui(page.locator('a,link[rel=manifest]')).toHaveCount(0);
    await cleanCaches();
    pass('connexion sans raccourci de démonstration ni installation');
  }else{
    start('installation du service worker');
    await ui.poll(()=>page.evaluate(async()=>(await navigator.serviceWorker.getRegistration())?.active?.state),
      {timeout:30000}).toBe('activated');
    start('configuration de CP Essai');
    const manifestUrl=await page.locator('link[rel=manifest]').evaluate(el=>el.href);
    check(manifestUrl===base+'/manifest.webmanifest','manifeste local absent');
    const manifest=await page.evaluate(async url=>(await fetch(url)).json(),manifestUrl);
    check(manifest.name==='Clementplane · Essai local'&&manifest.short_name==='CP Essai'&&
      manifest.scope==='/'&&manifest.display==='standalone'&&manifest.start_url==='/connexion',
      'nom, périmètre ou lancement incorrect');
    for(const [size,purpose] of [[192,'any'],[512,'any'],[512,'maskable']]){
      const icon=manifest.icons.find(i=>i.type==='image/png'&&i.sizes===size+'x'+size&&i.purpose===purpose);
      check(icon&&new URL(icon.src,base).origin===base,'icône locale absente');
      const loaded=await page.evaluate(async ({src,size})=>{
        const image=new Image();
        image.src=src;
        await image.decode();
        return image.naturalWidth===size&&image.naturalHeight===size;
      },{src:icon.src,size});
      check(loaded,'dimensions incorrectes de l’icône');
    }
    const shell=await page.goto(base+manifest.start_url);
    check(shell?.fromServiceWorker(),'le service worker ne sert pas la navigation');
    await ui(login).toBeVisible();
    await ui(page.getByText('Essai local · Données fictives',{exact:true})).toBeVisible();
    check(await page.evaluate(()=>window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true}))),
      'invitation native annulée par le banc de test');
    check(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL)===base+'/sw.js','worker hors de contrôle');
    await cleanCaches();
    pass('CP Essai, icônes et lancement par le service worker vérifiés, cache sans données privées');
  }

  if(durable){
    const action=process.argv[3];
    const button=name=>page.getByRole('button',{name,exact:true});
    const field=name=>page.getByLabel(name,{exact:true});
    const open=async()=>{
      await openBilling();
      await ui(page.getByText('Pilote privé · Brouillons',{exact:true})).toBeVisible();
      await ui(button('Nouvelle facture')).toBeVisible();
      await ui(page.getByRole('button',{name:/émettre|envoyer|simulation|annuaire fictif/i})).toHaveCount(0);
    };
    start('pilote durable · ouverture avec la session habituelle');
    forbid=action==='blocked';
    await signIn(0);
    if(action==='readonly'){
      start('suivi · consultation après suspension de l’émission');
      await openBilling();
      await button('Ouvrir FA-10001').click();
      await ui(button('Télécharger le XML')).toBeVisible();
      await ui(button('Enregistrer le règlement')).toHaveCount(0);
      await ui(button('Vérifier l’avoir intégral')).toHaveCount(0);
      await ui(page.getByText('Écriture annulée',{exact:true})).toBeVisible();
      await ui(page.getByText(/DEPOT-TEST-1/)).toBeVisible();
      const [file]=await Promise.all([page.waitForEvent('download'),button('Télécharger le PDF').click()]);
      check(file.suggestedFilename().includes('FA-10001')&&!await file.failure(),'lecture du PDF impossible');
      await file.delete();
      await signOut();
      pass('accès aux originaux pendant la suspension des émissions');
    }else if(action==='issue'||action==='credit'){
      const credit=action==='credit';
      const number=credit?'FA-10002':'FA-10001';
      start('émission · sélection de la pièce');
      await openBilling();
      if(credit){
        await button('Ouvrir FA-10001').click();
        await field('Motif de l’avoir').fill('Annulation de la prestation');
      }else{
        await page.getByRole('button',{name:/Reprendre · Pratique facturation/}).click();
        await ui(field('Désignation')).toHaveValue('Pratique facturation');
      }
      start('émission · relecture et retour sans consommation de numéro');
      const review=button(credit?'Vérifier l’avoir intégral':'Vérifier avant émission');
      const modal=page.getByRole('dialog',{name:credit?'Confirmer l’avoir ?':'Confirmer l’émission ?'});
      await review.click();
      await ui(modal).toContainText(number);
      await ui(modal).toContainText(/120,00\s*€/);
      await button('Revenir sans émettre').click();
      await ui(modal).toHaveCount(0);
      await review.click();
      await ui(modal).toContainText(number);
      start('émission · confirmation de '+number);
      await button(credit?'Confirmer l’avoir':'Confirmer l’émission').click();
      await ui(button('Ouvrir '+number)).toBeVisible();
      if(credit)await ui(page.getByText('Facture annulée par un avoir',{exact:true})).toBeVisible();
      await button('Ouvrir '+number).click();
      for(const type of ['PDF','XML']){
        start('original · téléchargement '+type);
        const [file]=await Promise.all([page.waitForEvent('download'),button('Télécharger le '+type).click()]);
        const stream=await file.createReadStream(),parts=[];
        for await(const part of stream)parts.push(part);
        const contents=Buffer.concat(parts);
        check(file.suggestedFilename().includes(number)&&contents.length>500,'original absent');
        if(type==='PDF')check(contents.subarray(0,5).toString()==='%PDF-','format PDF');
        else check(contents.includes(number)&&!contents.includes('Simulation Clementplane'),'format UBL');
        await file.delete();
      }
      if(!credit){
        start('suivi · règlement intégral');
        await field('Montant reçu (€)').fill('120');
        await field('Mode de règlement').selectOption('transfer');
        await button('Enregistrer le règlement').click();
        await ui(button('Annuler ce règlement')).toBeVisible();
        await ui(button('Vérifier l’avoir intégral')).toHaveCount(0);
        start('suivi · annulation du règlement');
        await button('Annuler ce règlement').click();
        await button('Confirmer l’annulation').click();
        await ui(page.getByText('Écriture annulée',{exact:true})).toBeVisible();
        start('suivi · référence du dépôt manuel');
        await field('Plateforme utilisée').fill('Plateforme de recette');
        await field('Référence du dépôt').fill('DEPOT-TEST-1');
        await button('Enregistrer le dépôt').click();
        await ui(page.getByText('Dépôt déclaré · Plateforme de recette',{exact:true})).toBeVisible();
      }else{
        await ui(button('Enregistrer le règlement')).toHaveCount(0);
        await ui(button('Vérifier l’avoir intégral')).toHaveCount(0);
      }
      await signOut();
      pass('confirmation, originaux, historique · '+number);
    }else if(action==='company'){
      const verifyHistory=async()=>{
        const history=page.getByRole('region',{name:'Factures émises',exact:true});
        await ui(history.getByText('FA-10000',{exact:true})).toBeVisible();
        await ui(history.locator('dd')).toHaveText([/672,00\s*€/u,/200,00\s*€/u,/472,00\s*€/u]);
        await ui(history.getByRole('button')).toHaveCount(0);
      };
      start('double profil · historique du formateur');
      await open();
      await verifyHistory();
      start('double profil · numérotation validée');
      await page.getByRole('link',{name:'Paramètres de facturation',exact:true}).click();
      await page.getByText('Préparer la numérotation',{exact:true}).click();
      await ui(page.getByRole('heading',{name:'Numérotation validée'})).toBeVisible();
      await ui(page.getByText('FA-10000',{exact:true})).toBeVisible();
      start('double profil · suivi personnel depuis l’organisme');
      await settings();
      await button('Changer d’espace').filter({visible:true}).click();
      await ui(page).toHaveURL(base+'/choisir-espace');
      await page.getByRole('button',{name:/^Espace organisme/}).click();
      await ui(page).toHaveURL(base+'/');
      const panel=page.getByRole('region',{name:'Ma facturation'});
      await ui(panel).not.toContainText('Atelier fictif du canal');
      await panel.getByRole('button',{name:/Mes factures/}).click();
      const original=panel.getByRole('link',{name:'Atelier fictif du canal',exact:true});
      await ui(original).toBeVisible();
      await verifyHistory();
      await ui(panel.getByRole('button',{name:/émettre|modifier|supprimer/i})).toHaveCount(0);
      start('double profil · retour au même brouillon');
      await original.click();
      await ui(field('Désignation')).toHaveValue('Formation de contrôle');
      await signOut();
      pass('deux espaces, même brouillon, une seule numérotation et accès OF personnel');
    }else if(action==='enroll_fast'){
      start('pilote · confirmation immédiate sur compte déjà vérifié');
      await openBilling();
      await ui(field('Adresse')).toHaveValue('Rue du test');
      const started=Date.now();
      await button('Retrouver les données du registre').click();
      await ui(page.getByText('Entreprise en activité',{exact:true})).toBeVisible();
      await ui(field('Adresse')).toHaveValue('1 place du Test, 75001 Paris');
      await ui(page.getByText('85.59A',{exact:true})).toBeVisible();
      await ui(page.getByText('00000001800010',{exact:true})).toBeVisible();
      await button('Confirmer mon entreprise').click();
      await ui(button('Nouvelle facture')).toBeVisible();
      const elapsed=Date.now()-started;
      check(elapsed<10000,'attente du prochain contrôle périodique');
      await ui(page.getByText('Pilote privé · Brouillons',{exact:true})).toBeVisible();
      await ui(page.getByRole('dialog')).toHaveCount(0);
      await page.reload();
      await ui(button('Nouvelle facture')).toBeVisible();
      start('pilote · conditions proposées avant le premier enregistrement');
      await page.getByRole('link',{name:'Configurer ma facturation',exact:true}).click();
      await button('Règlement').click();
      await ui(field('Délai de règlement (jours)')).toHaveValue('30');
      await ui(field('Conditions de règlement par défaut')).toHaveValue(/virement.*échéance/);
      await ui(field('Indemnité de recouvrement')).toHaveValue(/40 €/);
      await ui(field('Pénalités de retard')).toHaveValue(/trois fois le taux/);
      await ui(field('Conditions d’escompte')).toHaveValue(/Aucun escompte/);
      await ui(field('Autres mentions légales')).toHaveValue('');
      await signOut();
      pass('annuaire local et ouverture des brouillons après confirmation en '+elapsed+' ms');
    }else if(['enroll','enroll_correct','enroll_refused'].includes(action)){
      start('pilote · déclaration sans droit sur les factures · '+action);
      await openBilling();
      await ui(page.getByRole('heading',{name:'Identifier mon entreprise'})).toBeVisible();
      await ui(button('Nouvelle facture')).toHaveCount(0);
      const dialog=page.getByRole('dialog',{name:'Demande enregistrée',exact:true});
      const receipt=async()=>{
        await ui(dialog).toBeVisible();
        await ui(dialog).toContainText('L’équipe Clementplane vérifie les informations de ton entreprise');
        await ui(dialog).toContainText('Tu n’as rien à faire pour le moment');
        await ui(dialog).toContainText('Tu recevras la réponse par e-mail');
        await ui(dialog).toContainText('Factures');
        check(!/jours? ouvrés?|1\s*à\s*2 jours|après chaque envoi|ton examen/i.test(await dialog.innerText()),
          'délai arbitraire ou consigne interne dans la confirmation');
        check(await dialog.evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)&&
          el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().bottom<=window.innerHeight),
          'confirmation mobile hors écran ou inactive');
      };
      await ui(dialog).toHaveCount(0);
      if(action==='enroll'){
        await field('SIREN').fill('000 000 019');
        await field('Dénomination').fill('Entreprise fictive 1');
        await field('Adresse').fill('Rue à corriger');
        await button('Enregistrer ma demande').click();
        await ui(page.getByText(/Vérifie les 9 chiffres/)).toBeVisible();
        await ui(dialog).toHaveCount(0);
        await field('SIREN').fill('000 000 018');
        await button('Enregistrer ma demande').click();
        await receipt();
        await button('Revoir ma demande').click();
        await ui(page.getByText('Demande en cours de vérification',{exact:true})).toBeVisible();
        start('pilote · correction de la demande et rechargement');
        await field('Adresse').fill('Avenue du test');
        await button('Mettre à jour ma demande').click();
        await receipt();
        await page.keyboard.press('Escape');
        await ui(dialog).toHaveCount(0);
        await ui(button('Mettre à jour ma demande')).toBeDisabled();
        await ui(field('Adresse')).toBeEnabled();
        await page.reload();
        await ui(field('SIREN')).toHaveValue('000000018');
        await ui(field('Adresse')).toHaveValue('Avenue du test');
      }else if(action==='enroll_correct'){
        await ui(page.getByText('Correction demandée',{exact:true})).toBeVisible();
        await ui(page.getByText('Vérifie le nom de la rue.',{exact:true})).toBeVisible();
        await ui(field('Adresse')).toHaveAccessibleDescription(/Vérifie l’adresse/);
        await ui(field('Adresse')).toHaveAttribute('aria-invalid','true');
        await ui(field('Adresse')).toHaveValue('Avenue du test');
        await field('Adresse').fill('  Avenue du test ');
        await ui(button('Renvoyer ma demande')).toBeDisabled();
        await field('Adresse').fill('Rue du test');
        await button('Renvoyer ma demande').click();
        await receipt();
        await button('Retour à mon agenda').click();
        await ui(page).toHaveURL(base+here);
        await openBilling();
        await ui(page.getByText('Demande en cours de vérification',{exact:true})).toBeVisible();
        await ui(page.getByText('Vérifie le nom de la rue.',{exact:true})).toHaveCount(0);
        await ui(field('Adresse')).toHaveValue('Rue du test');
      }else{
        const notice=page.getByRole('alert').filter({hasText:'Accès refusé'});
        await ui(notice).toContainText('vérifier que tu peux facturer');
        await ui(notice.getByRole('link')).toHaveAttribute('href','mailto:contact@clementplane.fr');
        await ui(page.locator('.billing form')).toHaveCount(0);
      }
      await ui(dialog).toHaveCount(0);
      await ui(button('Nouvelle facture')).toHaveCount(0);
      await ui(page.getByRole('link',{name:'Clients',exact:true})).toHaveCount(0);
      await signOut();
      pass('suivi de la demande réservé à l’invité et factures fermées · '+action);
    }else if(action==='blocked'){
      await checkAnnouncement();
      const previous=checks;
      await page.goto(base+'/formateur/facturation');
      await ui.poll(()=>checks).toBeGreaterThan(previous);
      await ui(page).toHaveURL(base+here);
      await noLeak();
      await signOut();
      pass('pilote suspendu, lien refusé et agenda accessible');
    }else{
      start('pilote durable · liste de brouillons');
      await open();
      if(action==='drafts'){
        start('pilote durable · ajout d’un client');
        await button('Nouvelle facture').click();
        await field('Client').selectOption('create');
        await field('Dénomination ou nom professionnel').fill('Atelier fictif du canal');
        await field('Adresse de facturation').fill('1 rue de la Recette');
        await field('E-mail de facturation').fill('compta@example.invalid');
        await button('Enregistrer').click();
        await ui(field('Client').locator('option:checked')).toHaveText('Atelier fictif du canal');
        start('pilote durable · sauvegarde dans la base');
        await field('Désignation').fill('Formation de contrôle');
        await field('Date de prestation').fill('2026-12-22');
        await field('Quantité').fill('2');
        await field('Prix unitaire HT (€)').fill('280');
        await ui(page.getByRole('button',{name:/émettre|simulation/i})).toHaveCount(0);
        await button('Enregistrer le brouillon').click();
        await ui(page.getByText('Brouillon enregistré.',{exact:true})).toBeVisible();
        await page.reload();
        await ui(field('Désignation')).toHaveValue('Formation de contrôle');
        await checkSession(accounts[0].email);
        pass('client et brouillon enregistrés, session et ligne conservées après rechargement');
      }else{
        start('pilote durable · reprise avec un nouveau navigateur');
        await page.getByRole('button',{name:/Reprendre · Atelier fictif du canal/}).click();
        await ui(field('Désignation')).toHaveValue('Formation de contrôle');
        await ui(field('Quantité')).toHaveValue('2');
        await ui(field('Prix unitaire HT (€)')).toHaveValue('280');
        pass('brouillon initial retrouvé après suspension et réouverture');
      }
      const previousURL=page.url();
      start('pilote durable · passage au deuxième titulaire');
      await signOut();
      forbid=false;
      await signIn(1);
      await open();
      await ui(page.locator('body')).not.toContainText('Atelier fictif du canal');
      await ui(page.getByRole('button',{name:/Reprendre ·/})).toHaveCount(0);
      const before=checks;
      await page.goto(previousURL);
      await ui.poll(()=>checks).toBeGreaterThan(before);
      await ui(page.locator('body')).not.toContainText('Atelier fictif du canal');
      await ui(field('Désignation')).toHaveCount(0);
      await signOut();
      pass('mêmes outils pour le second titulaire, brouillon du premier inaccessible');
    }
    await cleanCaches();
    check(!external&&!unexpected&&!jsErrors,'appel externe ou erreur pendant le pilote durable');
    return;
  }
  if(dual){
    start('compte formateur et organisme');
    forbid=!admitted;
    await signIn(1);
    if(admitted){
      start('accès personnel du second titulaire');
      await openBilling();
      await ui(page.locator('.billing h1')).toHaveText('Factures');
      await ui(page.getByRole('button',{name:'Nouvelle facture',exact:true})).toBeVisible();
      await ui(page.locator('.billing .inv-empty')).toHaveText('Aucune facture pour cet émetteur.');
      await ui(page.locator('body')).not.toContainText(privateText);
      check(list>0,'liste des pièces non vérifiée');
      pass('second titulaire, interface Factures disponible sans aucune pièce du premier');
    }else{
      await noLeak();
      await checkAnnouncement();
      pass('suspension du second titulaire, agenda disponible sans accès financier');
    }
    start('bascule vers l’organisme');
    await settings();
    await page.getByRole('button',{name:'Changer d’espace',exact:true}).filter({visible:true}).click();
    await ui(page).toHaveURL(base+'/choisir-espace');
    await noLeak();
    forbid=true;
    const before=checks;
    await page.getByRole('button',{name:/^Espace organisme/}).click();
    await ui(page).toHaveURL(base+'/');
    await ui(page.locator('nav[aria-label="Navigation principale"]')).toHaveCount(1);
    await ui(page.locator('.app-sidebar')).toContainText('ESPACE ORGANISME DE FORMATION');
    await noLeak();
    check(before===checks&&external===0&&jsErrors===0,'appel pilote en espace OF ou erreur de page');
    pass('espace organisme sans accès financier et sans requête de droits formateur');
    start('retour au profil personnel');
    await page.goto(base+'/choisir-espace');
    forbid=!admitted;
    await page.getByRole('button',{name:'Espace formateur',exact:true}).click();
    await ui(page).toHaveURL(base+here);
    await ui.poll(()=>checks).toBeGreaterThan(before);
    await ui(billingLink).toHaveAttribute('href',admitted?'/formateur/facturation':'/formateur/factures');
    await signOut();
    await cleanCaches();
    check(external===0&&jsErrors===0,'erreur de page ou demande externe');
    pass('retour au profil formateur et déconnexion après choix d’espace');
    return;
  }
  start('connexion du pilote');
  await signIn(0);
  start('lecture de QA-0001');
  await openBilling();
  await page.getByRole('button',{name:/Suivi · QA-0001/}).click();
  if(privateSite&&process.argv[3]==='intake'){
    await checkIntake(page,base);
    start('retour à la facture après analyse');
  }
  await page.getByRole('button',{name:'Voir la facture et le PDF'}).click();
  const paper=page.locator('.bill-paper');
  await ui(paper).toContainText('QA-0001');
  if(privateSite)await ui(paper.locator('dd.bill-grand')).toHaveText(/480,00\s*€/);
  await ui(paper).not.toContainText('PRIVATE_FIXTURE_ONLY');
  const invoiceURL=page.url(),parsed=new URL(invoiceURL);
  check(list>0&&parsed.origin===base&&parsed.pathname==='/formateur/facturation'&&
    parsed.searchParams.has('piece')&&parsed.searchParams.has('emetteur'),'lien ou données de la facture absents');
  await cleanCaches();
  pass('connexion du pilote, consultation de QA-0001 et cache sans pièce financière');

  start('déconnexion du pilote');
  await signOut();
  pass('déconnexion confirmée, session retirée');
  start('connexion du deuxième compte');
  await signIn(1);
  await noLeak();
  pass('compte non pilote connecté sans accès à la facturation');

  start('navigation Retour vers la facture précédente');
  const steps=await page.evaluate(url=>{
    const entries=window.navigation.entries();
    const previous=entries.filter(item=>item.index<window.navigation.currentEntry.index&&item.url===url).at(-1);
    return previous?window.navigation.currentEntry.index-previous.index:0;
  },invoiceURL);
  check(steps>=1&&steps<=8,'entrée de facture absente ou historique inattendu');
  for(let i=0;i<steps;i++){
    const before=checks;
    await page.goBack({waitUntil:'commit'});
    if(i===steps-1){
      await ui.poll(()=>checks).toBeGreaterThan(before);
      await ui(page).toHaveURL(base+here);
    }
    await ui(menu).toBeVisible();
    await noLeak();
  }
  await checkSession(accounts[1].email);
  pass('retour réel vers la pièce refusé et redirection vers l’agenda');

  start('ouverture du lien direct par Sam');
  const previous=checks;
  const direct=await page.goto(invoiceURL);
  check(direct?.ok()&&!direct.fromServiceWorker(),'navigation privée en échec ou servie par le cache');
  await ui.poll(()=>checks).toBeGreaterThan(previous);
  await ui(page).toHaveURL(base+here);
  await ui(menu).toBeVisible();
  await checkSession(accounts[1].email);
  await noLeak();
  await cleanCaches();
  pass('lien direct de la facture refusé, aucun appel de lecture financière');
  start('consultation de l’annonce par Sam');
  await checkAnnouncement();
  pass('annonce seule et retour à l’agenda sans accès financier');
  start('fermeture de la session de Sam');
  await signOut();
  await cleanCaches();
  pass('les deux sessions sont fermées');
  if(privateSite){
    await page.goto(invoiceURL);
    await ui(page).toHaveURL(base+'/connexion');
    await ui(login).toBeVisible();
    await checkSession(null);
    await noLeak();
    await cleanCaches();
    check(jsErrors===0&&external===0&&unexpected===0,'erreur de page, requête externe ou en-têtes incorrects');
    pass('lien privé sans session refusé, aucune requête externe, réponses non stockables');
    return;
  }

  // A deliberately opened private link still carries its own destination.
  // Never reuse the previous session or read the document before sign-in.
  start('lien explicite ouvert déconnecté');
  const priorLists=list;
  await page.goto(invoiceURL);
  await ui(page).toHaveURL(base+'/connexion');
  await ui(login).toBeVisible();
  await checkSession(null);
  await noLeak();
  check(list===priorLists,'lecture de la liste sans session');
  start('retour du titulaire vers la pièce explicitement demandée');
  forbid=false;
  await page.getByRole('button',{name:'Essayer avec Alex',exact:true}).click();
  await ui(page).toHaveURL(invoiceURL);
  await ui(paper).toContainText('QA-0001');
  await checkSession(accounts[0].email);
  check(list>priorLists,'liste non rechargée après authentification');
  await signOut();
  await cleanCaches();
  check(jsErrors===0&&external===0,'erreur de page ou demande vers une origine non autorisée');
  pass('lien demandé avant connexion conservé pour le titulaire, session refermée sans erreur');

  start('refus de l’export avec le seul mot de passe');
  forbid=false;
  await signIn(0);
  await page.goto(base+'/formateur/facturation/parametres');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Règlement').click();
  const days=page.getByLabel('Délai de règlement (jours)');
  const pending=(await days.inputValue())==='37'?'38':'37';
  await days.fill(pending);
  const exportButton=button('Exporter les données de l’entreprise');
  const pathOf=req=>req.url().split('?')[0];
  const response=path=>page.waitForResponse(r=>pathOf(r)===base+path&&r.request().method()==='POST');
  const begin='/rest/v1/rpc/export_begin';
  let downloads=0,pages=0,begun=0,enrollments=0;
  page.on('download',()=>downloads++);
  page.on('request',req=>{
    if(pathOf(req)===base+begin)begun++;
    if(pathOf(req)===base+'/rest/v1/rpc/export_page')pages++;
    if(pathOf(req)===base+'/auth/v1/factors'&&req.method()==='POST')enrollments++;
  });
  const [denied]=await Promise.all([response(begin),exportButton.click()]);
  check(denied.status()===403&&(await denied.json()).message==='BILLING_OWNER_MFA_REQUIRED'&&
    downloads===0&&pages===0,'export non bloqué au premier facteur');
  pass('export refusé par le serveur sans second facteur');

  start('enrôlement du second facteur local');
  const [enrollment]=await Promise.all([
    response('/auth/v1/factors'),button('Vérifier mon identité').click(),
  ]);
  check(enrollment.ok(),'enrôlement refusé');
  const qr=page.getByRole('img',{name:'QR code d’inscription du compte d’essai'});
  const copyKey=button('Copier ma clé de configuration');
  const toggleQr=button('Utiliser un QR code sur un autre appareil');
  const toggleKey=button('Je suis sur le même téléphone');
  const checkQr=async()=>{
    if(mobile){
      await ui(copyKey).toBeVisible();
      await ui(qr).toHaveCount(0);
      await toggleQr.click();
    }
    await ui(qr).toBeVisible();
    await ui.poll(()=>qr.evaluate(img=>img.complete&&img.naturalWidth>0&&img.naturalHeight>0)).toBe(true);
  };
  const guide=page.locator('.bill-setup-guide');
  await ui(guide.locator('a')).toHaveCount(2);
  await ui(guide.getByText('Télécharger sur Android')).toHaveAttribute('href',/^https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.google\.android\.apps\.authenticator2&hl=fr$/);
  await ui(guide.getByText('Télécharger sur iPhone')).toHaveAttribute('href','https://apps.apple.com/fr/app/google-authenticator/id388497605');
  await button('J’ai déjà une application d’authentification').click();
  await checkQr();
  await toggleKey.click();
  await ui(qr).toHaveCount(0);
  await ui(copyKey).toBeVisible();
  await ui(guide.locator('code')).toBeHidden();
  // Never write even a fixture seed to the machine's clipboard.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async()=>{throw new Error('Désactivé pour la recette');},
  }}));
  await copyKey.click();
  await ui(guide.getByRole('status')).toContainText('Copie automatique indisponible');
  await ui(guide.locator('code')).toBeVisible();
  await page.evaluate(()=>{delete navigator.clipboard;});
  pass('choix initial adapté à l’écran, QR chargé, copie manuelle en cas de refus');
  start('suspension et reprise de la vérification');
  const codeField=page.getByLabel('Code à six chiffres');
  await codeField.fill('12');
  await button('Plus tard').click();
  await ui(qr).toHaveCount(0);
  await ui(codeField).toHaveCount(0);
  await button('Reprendre la vérification').click();
  await checkQr();
  await ui(codeField).toHaveValue('');
  check(enrollments===1&&begun===1&&downloads===0&&pages===0,'nouvelle demande pendant la reprise');
  pass('vérification suspendue puis reprise sans nouvelle inscription ni conservation du code');
  const factor=await enrollment.json();
  const seed=decodeSeed(factor.totp?.secret);
  const validate=button('Valider le code');
  const submit=async code=>{
    await codeField.fill(code);
    const [result]=await Promise.all([
      response('/auth/v1/factors/'+factor.id+'/verify'),validate.click(),
    ]);
    return result;
  };
  try{
    start('refus du code volontairement erroné');
    // Exclude the clock tolerance on both sides of the current time step.
    const valid=new Set([-2,-1,0,1,2].map(shift=>fixtureCode(seed,shift)));
    const wrong=['102435','212345','368901','428941','567810','697831'].find(code=>!valid.has(code));
    const rejected=await submit(wrong);
    check([400,401,403,422].includes(rejected.status())&&downloads===0&&pages===0,'code erroné accepté');
    await ui(page.getByText(/^Code non validé\./)).toBeVisible();
    await ui(codeField).toHaveValue('');
    pass('code incorrect refusé sans téléchargement');
    start('validation du second facteur');
    const verified=await submit(fixtureCode(seed));
    check(verified.ok(),'second facteur non validé');
  }finally{
    seed.fill(0);
  }
  await ui(codeField).toHaveCount(0);
  await ui(qr).toHaveCount(0);
  await ui(page.getByText(/^Identité vérifiée\./)).toBeVisible();
  await ui(days).toBeVisible();
  await ui(days).toHaveValue(pending);
  await ui(exportButton).toBeEnabled();
  check(downloads===0&&pages===0&&begun===1,'export lancé sans nouvelle demande');
  pass('identité vérifiée, délai non enregistré conservé et attente d’une nouvelle demande');
  start('export après double authentification');
  const [allowed,file]=await Promise.all([
    response(begin),page.waitForEvent('download'),exportButton.click(),
  ]);
  await checkExport(file,parsed);
  check(allowed.ok()&&begun===2&&pages>=2&&downloads===1,'export incomplet ou dupliqué');
  await cleanCaches();
  start('abandon du délai provisoire et déconnexion d’Alex');
  let discarded=false;
  page.once('dialog',async dialog=>{
    discarded=dialog.type()==='confirm'&&dialog.message().includes('perdre la saisie');
    if(discarded)await dialog.accept();
    else await dialog.dismiss();
  });
  await signOut();
  check(discarded,'aucune confirmation avant abandon de la saisie');
  check(jsErrors===0&&external===0,'erreur de page ou demande externe');
  pass('second facteur validé, export unique de QA-0001 relu puis supprimé et session fermée');
}

try {
  await exercise();
} catch {
  // Avoid Playwright logs, form values, URLs, screenshots or tokens in CI.
  console.error('ÉCHEC '+mode+' · '+stage+' · '+problem+lastStatus);
  process.exitCode=1;
} finally {
  await browser?.close();
}

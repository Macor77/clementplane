import {seedSession} from './seed_session.mjs';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';
import { transferFixtures } from '../../services/billing/portable.mjs';
import {testCreditDraft} from './credit_trial.mjs';
import {testGroupedSessions} from './grouped_sessions.mjs';
import {testSessions} from './session_trial.mjs';
import {testIssuers} from './issuer_trial.mjs';
import {testPhone} from './phone/trial.mjs';
import {testInstalled} from './installed_trial.mjs';
import { testDemo } from './pilot_demo.mjs';
import { PDFDocument } from 'pdf-lib';
import { directoryTrial } from './directory_trial.mjs';
import { testDirectoryScreens } from './directory_screens.mjs';

async function capture(page,file){
  const folder=process.env.BILLING_TRIAL_SCREENSHOTS;
  if(folder){await mkdir(folder,{recursive:true});await page.screenshot({path:join(folder,file)});}
}

const e=process.env, gateway=new URL(e.BILLING_TRIAL_GATEWAY);
assert.equal(gateway.hostname,'127.0.0.1');
const evidenceGateway=new URL(e.BILLING_TRIAL_EVIDENCE);
assert.ok(evidenceGateway.port);
assert.equal(e.BILLING_TRIAL_EVIDENCE,`http://127.0.0.1:${evidenceGateway.port}/rpc/store_evidence`);
const base='http://127.0.0.1:4279', api='http://127.0.0.1:55321';
const server=spawn('node',['tests/billing/preview_directory.mjs'],{stdio:['ignore','ignore','inherit'],env:{
  // Only the explicit public sample may need the operator's HTTPS gateway.
  // Never send the local PostgREST session through a proxy.
  ...(e.BILLING_TEST_PUBLIC_DIRECTORY==='1'?{
    NODE_EXTRA_CA_CERTS:e.NODE_EXTRA_CA_CERTS,NODE_USE_ENV_PROXY:e.NODE_USE_ENV_PROXY,
    HTTPS_PROXY:e.HTTPS_PROXY,NO_PROXY:'127.0.0.1,localhost,::1',
  }:{}),
  PATH:e.PATH,VITE_BILLING_FIXTURE:e.VITE_BILLING_FIXTURE,BILLING_TEST_PUBLIC_DIRECTORY:e.BILLING_TEST_PUBLIC_DIRECTORY,
  BILLING_TRIAL_ENTITY:e.BILLING_TRIAL_ENTITY,BILLING_TRIAL_EXAMPLE:e.BILLING_TRIAL_EXAMPLE,
  BILLING_TRIAL_GATEWAY:e.BILLING_TRIAL_GATEWAY,BILLING_TRIAL_SITE:e.BILLING_TRIAL_SITE,
}});
let browser,debugPage;
try {
  for(let i=0;i<80;i++){if(server.exitCode!==null)throw new Error('Port de recette occupé');if(await fetch(base).then(r=>r.ok).catch(()=>false))break;await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({executablePath:e.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const page=await context.newPage(), user={id:e.BILLING_TRIAL_OWNER,email:'test@example.invalid',aud:'authenticated',role:'authenticated'};
  debugPage=page;
  await seedSession(context,base,{access_token:e.BILLING_TRIAL_TOKEN,refresh_token:'fixture',expires_in:600,
    expires_at:Math.floor(Date.now()/1000)+600,token_type:'bearer',user});
  page.on('dialog',d=>d.accept());
  page.on('pageerror',error=>console.error('Erreur de rendu',error.name,error.message.slice(0,250)));
  const mission={id:e.BILLING_TRIAL_MISSION,trainer_id:e.BILLING_TRIAL_TRAINER,title:'Mission fictive',formation:'Atelier mobile',client_name:'Client fictif',
    location:'Rue test',dates:[{date:'2026-12-10'}],fee:200,fee_unit:'day',status:'confirmed',created_at:'2026-12-10',updated_at:'2026-12-10'};
  const reportReads=[];
  const financialReads=[];
  const billingPages=[];
  let loseFixtureReply=false,acceptedFixtures=0;
  let loseHandoffReply='';
  const handoffWrites=[];
  let reservedXml,blockedExternal=0;
  let directoryUnavailable=false;
  const directoryReads=[];
  const exportPages=[];
  let evidenceFailure=null;
  let gateMode='normal';
  let seriesMode='normal';
  let multiIssuer=false;
  let simulatedHistory,historyComplete,paymentCheck;
  const deliveryRoutes=[];
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===base&&/\/BillingPage-[^/]+\.js$/.test(u.pathname))billingPages.push(u.pathname);
    if(u.origin===base||u.protocol==='blob:')return route.continue();
    if(u.origin!==api){blockedExternal++;return route.abort();}
    const headers=req.headers();
    if(headers['accept-profile']==='billing_api'||headers['content-profile']==='billing_api'){
      const path=u.pathname.replace(/^\/rest\/v1/,'');
      if(path==='/pilot_access'){
        if(gateMode==='unavailable')return route.fulfill({status:503,json:{message:'Recette indisponible'}});
        if(gateMode==='wrongProfile')return route.fulfill({json:[{account_id:user.id,trainer_id:'autre',
          entity_id:'autre',permission:'owner'}]});
      }else financialReads.push(path);
      if(path==='/rpc/export_page'){
        const {p_items,p_export,p_entity}=req.postDataJSON();
        assert.equal(p_entity,e.BILLING_TRIAL_ENTITY);
        assert.ok(p_items.length<=32&&p_items.reduce((n,x)=>n+x.length,0)<=524288);
        exportPages.push({ticket:p_export,count:p_items.length});
      }
      if(path==='/rpc/series_preview'){
        assert.deepEqual(req.postDataJSON(),{p_entity:multiIssuer?e.BILLING_TRIAL_SECOND:e.BILLING_TRIAL_ENTITY});
        if(seriesMode==='offline')return route.fulfill({status:503,json:{message:'Interruption de test'}});
        if(seriesMode==='foreign')return route.fulfill({json:{entity_id:'autre',status:'ready',
          last_number:null,last_date:null,next_number:'INTRUS-100'}});
        if(seriesMode==='missing')return route.fulfill({json:{entity_id:e.BILLING_TRIAL_ENTITY,
          status:'missing',last_number:null,last_date:null,next_number:null}});
      }
      if(path==='/rpc/fixture_recipient_directory'){
        const request=req.postDataJSON();
        assert.deepEqual(Object.keys(request).sort(),['p_entity','p_siren']);
        directoryReads.push(request.p_siren);
        if(directoryUnavailable)return route.fulfill({status:503,json:{message:'Interruption de test'}});
      }
      if(path==='/rpc/store_evidence'&&evidenceFailure){
        const {status,message,release}=evidenceFailure;
        await release;
        return route.fulfill({status,json:{code:'P0001',message,hint:null,details:null}});
      }
      const response=await route.fetch(path==='/rpc/store_evidence'
        ?{url:evidenceGateway.href,maxRedirects:0}
        :{url:gateway.origin+path+u.search});
      if(path==='/rpc/fixture_handoff'){
        const {p_action}=req.postDataJSON();
        if(p_action!=='status')handoffWrites.push(p_action);
        if(p_action===loseHandoffReply&&response.ok()){
          loseHandoffReply='';
          if(p_action==='reserve')reservedXml=(await response.json()).xml;
          return route.fulfill({status:503,json:{message:'Retour fictif perdu après enregistrement'}});
        }
      }
      if(path==='/rpc/fixture_connection'){
        const request=req.postDataJSON();
        assert.deepEqual(Object.keys(request).sort(),['p_action','p_entity','p_version']);
        if(request.p_action==='accept'&&response.ok()){
          acceptedFixtures++;
          if(loseFixtureReply){
            loseFixtureReply=false;
            return route.fulfill({status:503,json:{message:'Réponse perdue en recette'}});
          }
        }
      }
      if(response.status()>=400)console.error('Réponse de la passerelle locale',path,response.status());
      if(path==='/report_contributions')reportReads.push(response.status());
      if(simulatedHistory){
        deliveryRoutes.push(path);
        if(path==='/rpc/delivery' && response.ok()){
          const stored=await response.json();
          return route.fulfill({response,json:{...stored,sandbox:'submitted',history_complete:historyComplete,
            payment_check:paymentCheck,events:simulatedHistory}});
        }
      }
      return route.fulfill({response});
    }
    let body=[];
    if(u.pathname.endsWith('/auth/v1/user'))body=user;
    if(u.pathname.endsWith('/profiles'))body={id:user.id,first_name:'Camille',last_name:'Test',role:'trainer'};
    if(u.pathname.endsWith('/trainers'))body={id:e.BILLING_TRIAL_TRAINER,prenom:'Camille',nom:'Test',statut:'actif'};
    if(u.pathname.endsWith('/is_platform_admin'))body=false;
    if(u.pathname.endsWith('/get_my_mission_proposals'))body=[{mission_id:e.BILLING_TRIAL_ASSIGNMENT,mission_title:'Atelier OF fictif',
      formation:'Atelier OF fictif',status:'affecte',dates:[],organization_name:'Client fictif',offered_fee:180}];
    if(u.pathname.endsWith('/trainer_personal_missions'))body=u.searchParams.has('id')?mission:[mission];
    if(u.pathname.includes('/functions/'))body={mode:'disabled',status:'disconnected'};
    return route.fulfill({json:body});
  });
  async function operator(line){
    const reply=once(process.stdin,'data',{signal:AbortSignal.timeout(15000)});
    process.stdin.resume();
    console.log(line);
    assert.equal(String((await reply)[0]).trim(),'COMMITTED');
    process.stdin.pause();
  }
  async function hiddenBilling(){
    await expect(page.locator('.trainer-app')).toBeVisible();
    await expect(page.locator('a[href^="/formateur/facturation"],.billing')).toHaveCount(0);
    await expect(page.locator('.trainer-app')).not.toContainText(/Facturer la prestation|Autres contacts de facturation/);
    await expect(page.locator('.tn-bottom a[href="/formateur/factures"]')).toHaveText('Factures');
    await expect(page.locator('.tn-menu a[href="/formateur/factures"]')).toHaveText('Facturation');
    await expect(page.locator('.tn-bottom a[href="/formateur/parametres"],.tn-menu a[href="/formateur/parametres"]')).toHaveCount(0);
  }
  async function checkAnnouncement(){
    const link=page.locator('a[href="/formateur/factures"]:visible');
    await link.click();
    await expect(page).toHaveURL(base+'/formateur/factures');
    await expect(link).toHaveAttribute('aria-current','page');
    await expect(page.getByRole('heading',{name:'Factures',level:1,exact:true})).toBeVisible();
    await expect(page.getByText(/Fonctionnalité en cours de développement/)).toBeVisible();
    await expect(page.getByRole('button',{name:'Nouvelle facture'})).toHaveCount(0);
    await hiddenBilling();
    await page.getByRole('link',{name:'Retour à mon agenda',exact:true}).click();
    await expect(page).toHaveURL(base+'/formateur/planning');
  }
  async function privatePage(path){
    const read=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/pilot_access'));
    await page.goto(base+path);
    await read;
    await hiddenBilling();
  }
  await operator('FIXTURE_PILOT_OFF');
  await privatePage('/formateur/facturation/parametres?piece=confidentiel');
  await expect(page).toHaveURL(base+'/formateur/planning');
  await checkAnnouncement();
  await privatePage('/formateur/factures/?emetteur=tiers&piece=confidentiel#ancienne');
  await expect(page).toHaveURL(base+'/formateur/factures');
  await expect(page.getByText('Fonctionnalité en cours de développement')).toBeVisible();
  await privatePage('/formateur/missions/personnelles/'+mission.id);
  await expect(page.getByRole('heading',{name:'Atelier mobile'})).toBeVisible();
  await hiddenBilling();
  await page.setViewportSize({width:1440,height:950});
  await privatePage('/formateur/missions/'+e.BILLING_TRIAL_ASSIGNMENT);
  await expect(page.locator('.trainer-app')).toContainText('Atelier OF fictif');
  await hiddenBilling();
  await privatePage('/formateur/mes-of');
  await expect(page.locator('.tn-menu a[href="/formateur/mes-of"]')).toHaveText('Mes OF');
  await expect(page.locator('.tn-menu a[href="/formateur/mes-of"]')).toBeVisible();
  await checkAnnouncement();
  await page.locator('.tn-menu a[href="/formateur/profil"]').click();
  await page.getByRole('navigation',{name:'Rubriques Mon profil'}).getByRole('link',{name:'Paramètres',exact:true}).click();
  await expect(page).toHaveURL(base+'/formateur/parametres');
  await hiddenBilling();
  await privatePage('/formateur/decouvrir#facturation-electronique');
  await expect(page.locator('#faq')).toBeVisible();
  await expect(page.locator('#facturation-electronique,.fe-guide')).toHaveCount(0);
  assert.deepEqual(financialReads,[]);
  await operator('FIXTURE_PILOT_ON');
  for(const mode of ['unavailable','wrongProfile']){
    gateMode=mode;
    await privatePage('/formateur/facturation/clients');
    await expect(page).toHaveURL(base+'/formateur/planning');
    assert.deepEqual(financialReads,[]);
  }
  gateMode='normal';
  assert.deepEqual(billingPages,[]);
  console.log('PASS pilote privé · annonce sur mobile et ordinateur, paramètres dans le profil, aucun module ni appel financier hors sélection, accès direct refusé, panne et mauvais profil.');
  await page.setViewportSize({width:390,height:844});
  // A bookmark from before admission now goes to the authorized workspace.
  await page.goto(base+'/formateur/factures?piece=confidentiel#ancienne');
  await expect(page).toHaveURL(base+'/formateur/facturation');
  await expect(page.locator('.billing')).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Rubriques Facturation'}).getByRole('link',{name:'Clients'})).toBeVisible();
  await expect(page.locator('.tn-invoices-notice')).toHaveCount(0);
  await page.goto(base+'/formateur/facturation/parametres');
  const menu=page.getByRole('navigation',{name:'Navigation mobile formateur'});
  await expect(menu.getByRole('link',{name:'Factures',exact:true})).toBeVisible();
  await expect(menu.getByRole('link')).toHaveCount(5);
  assert.deepEqual((await menu.getByRole('link').allTextContents()).map(t=>t.replace(/\d/g,'').trim()),['Agenda','Missions','Mes OF','Profil','Factures']);
  const transmission=page.getByRole('button',{name:'Transmission',exact:true});
  const seriesBox=page.getByRole('region',{name:'Numérotation des factures'});
  await expect(seriesBox).toContainText('Aucun');
  await expect(seriesBox).toContainText('TEST-1');
  await expect(seriesBox.locator('input,select')).toHaveCount(0);
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await seriesBox.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'numérotation '+width);
  }
  await page.setViewportSize({width:390,height:844});
  const connection=page.getByRole('region',{name:'Rattachement à SUPER PDP'});
  const choose=label=>connection.getByRole('button',{name:label,exact:true}).click();
  await transmission.click();
  await expect(connection).toContainText('Non reliée');
  await expect(connection.locator('.bill-link-title small')).toHaveText('(Plateforme agréée de facturation électronique)');
  const helpButton=connection.getByRole('button',{name:'Aide · Relier mon entreprise à SUPER PDP'});
  const helpContent=connection.locator('.bill-explainer p');
  const callsBeforeHelp=financialReads.filter(path=>path==='/rpc/fixture_connection').length;
  await expect(helpContent).toBeHidden();
  await helpButton.press('Enter');
  await expect(helpButton).toHaveAttribute('aria-expanded','true');
  await expect(helpContent).toBeVisible();
  await expect(helpContent).toContainText('Une page SUPER PDP s’ouvrira');
  await expect(helpContent).toContainText('automatiquement dans Clementplane');
  await expect(helpContent).toContainText('Tu gardes ton service de réception actuel');
  await expect(helpContent).toContainText('Ajouter un client ne l’inscrit pas chez SUPER PDP');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await connection.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'aide '+width);
  }
  await page.setViewportSize({width:390,height:844});
  await helpButton.click();
  await expect(helpContent).toBeHidden();
  await expect(helpButton).toHaveAttribute('aria-expanded','false');
  assert.equal(financialReads.filter(path=>path==='/rpc/fixture_connection').length,callsBeforeHelp);
  await expect(connection).toContainText('Non reliée');
  console.log('PASS aide SUPER PDP · clavier et clic, quatre largeurs, aucun appel de rattachement.');
  const faq=page.locator('#facturation-electronique');
  await page.getByRole('link',{name:'En savoir plus sur la facturation électronique'}).click();
  await expect(page).toHaveURL(base+'/formateur/decouvrir#facturation-electronique');
  await expect(faq.locator('.fe-guide')).toBeVisible();
  await expect(faq.locator('.fe-guide')).toContainText('1er septembre 2027');
  await faq.locator('.fe-quiz summary').first().press('Enter');
  await expect(faq.locator('.fe-quiz').first().locator('p')).toBeVisible();
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await faq.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'FAQ '+width);
  }
  await page.setViewportSize({width:390,height:844});
  await faq.getByRole('link',{name:/Retour au choix/}).first().click();
  await expect(connection).toContainText('Non reliée');
  await page.goto(base+'/formateur/parametres');
  await page.getByRole('link',{name:'FAQ',exact:true}).click();
  await expect(page).toHaveURL(base+'/formateur/decouvrir#faq');
  const searchFaq=page.getByRole('searchbox',{name:'Rechercher dans la FAQ'});
  await searchFaq.fill('plateforme agreee');
  await expect(faq).toBeVisible();
  await searchFaq.fill('aucunequestionidentique');
  await expect(faq).toHaveCount(0);
  await searchFaq.fill('UBL');
  await faq.locator(':scope > summary').click();
  await expect(faq.locator('.fe-guide')).toBeVisible();
  await page.goto(base+'/formateur/facturation/parametres#transmission');
  await expect(connection).toContainText('Non reliée');
  console.log('PASS FAQ pilote · accès direct et paramètres, recherche, quiz, retour et protection hors sélection.');
  await choose('Simuler le rattachement');
  await choose('Annuler la demande');
  await expect(connection).toContainText('Annulée');
  await choose('Simuler le rattachement');
  await choose('Tester un autre SIREN');
  await expect(connection).toContainText('Entreprise différente');
  await choose('Simuler le rattachement');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await connection.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'rattachement '+width);
  }
  await page.setViewportSize({width:390,height:844});
  loseFixtureReply=true;
  await choose('Simuler mon accord');
  await expect(connection.getByRole('alert')).toBeVisible();
  await choose('Relire le statut');
  await expect(connection).toContainText('Reliée en simulation');
  assert.equal(acceptedFixtures,1);
  await page.reload();
  await transmission.click();
  await expect(connection).toContainText('Reliée en simulation');
  await choose('Retirer le lien fictif');
  await choose('Garder le lien');
  await choose('Retirer le lien fictif');
  await choose('Confirmer le retrait');
  await expect(connection).toContainText('Déconnectée');
  await choose('Simuler le rattachement');
  await choose('Simuler mon accord');
  await expect(connection).toContainText('Reliée en simulation');
  assert.equal(acceptedFixtures,2);
  console.log('PASS rattachement fictif · annulation, autre SIREN, accord, réponse perdue, relecture, retrait et nouvel accord sur quatre largeurs.');
  await page.getByRole('button',{name:'Règlement',exact:true}).click();
  assert.ok(billingPages.length>0,'Écran financier chargé à la demande après autorisation');
  await page.getByRole('button',{name:'Utiliser le compte exemple'}).click();
  await page.getByRole('button',{name:'Enregistrer le compte fictif'}).click();
  await expect(page.getByText('Compte enregistré ···· 0001')).toBeVisible();
  const afterLink=financialReads.length;
  await page.goto(base+'/formateur/facturation/clients');
  await page.getByRole('button',{name:'Nouveau client',exact:true}).click();
  await page.getByLabel('Dénomination ou nom professionnel',{exact:true}).fill('Atelier fictif du Canal');
  await page.getByLabel('Adresse de facturation',{exact:true}).fill('12 rue fictive, 75000 Paris');
  await page.getByLabel('E-mail de facturation',{exact:true}).fill('canal@example.invalid');
  await page.locator('.billing summary').filter({hasText:'Transmission des factures'}).click();
  const advice=page.locator('form .bill-recipient');
  await expect(advice).toContainText('neuf chiffres');
  const buyerNumber=page.getByLabel('SIREN',{exact:true});
  const endpoint=page.getByLabel('Adresse de facturation électronique',{exact:true});
  const targetRegion=page.getByRole('region',{name:'Adresse de réception du client'});
  directoryUnavailable=true;
  await buyerNumber.fill('000000011');
  await expect(targetRegion).toContainText('Recherche interrompue');
  directoryUnavailable=false;
  await targetRegion.getByRole('button',{name:'Relire l’annuaire fictif'}).click();
  await expect(targetRegion).toContainText('Aucune adresse active');
  await expect(advice).toContainText('Ne recopie pas son e-mail');
  await buyerNumber.fill('000000009');
  await expect(endpoint).toHaveValue('000000009');
  await expect(targetRegion).toContainText('Adresse trouvée');
  await buyerNumber.fill('000000010');
  await expect(endpoint).toHaveValue('');
  await expect(targetRegion).toContainText('plusieurs adresses de facturation électronique');
  await buyerNumber.fill('000000009');
  await endpoint.fill('canal@example.invalid');
  await expect(advice).toContainText('contact e-mail');
  await expect(targetRegion).toContainText('Vérifie la saisie');
  await expect(endpoint).toHaveValue('canal@example.invalid');
  await endpoint.fill('000000009');
  await expect(advice).toContainText('plusieurs services');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await advice.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'aide client '+width);
  }
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  const customerCard=page.locator('.billing article').filter({hasText:'Atelier fictif du Canal'});
  await expect(customerCard).toContainText('Adresse renseignée · annuaire réel non consulté');
  assert.equal(financialReads.slice(afterLink).some(path=>['/rpc/fixture_connection','/rpc/prepare_delivery','/rpc/prepare_recipients','/rpc/fixture_handoff'].includes(path)),false);
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/formateur/facturation/parametres');
  await transmission.click();
  await expect(connection).toContainText('Reliée en simulation');
  assert.equal(acceptedFixtures,2);
  console.log('PASS client après rattachement · fiche créée, lien du vendeur inchangé, aucun accord client ni dépôt, aide sur quatre largeurs.');
  await page.goto(base+'/formateur/facturation');
  await page.getByRole('button',{name:'Nouvelle facture'}).click();
  await page.getByRole('checkbox',{name:'Atelier mobile'}).check();
  const addSessions=page.getByRole('button',{name:'Ajouter les sessions sélectionnées (1)'});
  await expect(addSessions).toBeEnabled();
  const sessions=await page.locator('.bill-sessions').boundingBox();
  const add=await addSessions.boundingBox();
  const paper=await page.locator('.bill-compose-paper').boundingBox();
  assert.ok(sessions.y+sessions.height<=add.y && add.y+add.height<=paper.y);
  await addSessions.click();
  await expect(page.getByLabel('Désignation',{exact:true})).toHaveValue('Atelier mobile');
  await page.goto(base+'/formateur/missions/personnelles/'+mission.id);
  await page.getByRole('link',{name:'Facturer la prestation'}).click();
  await expect(page.getByLabel('Désignation',{exact:true})).toHaveValue('Atelier mobile');
  await expect(page.getByRole('region',{name:'Client à facturer'})).toContainText('Client fictif');
  await expect(page.getByLabel('Date de prestation',{exact:true})).toHaveValue('2026-12-10');
  await expect(page.getByLabel('Client final',{exact:true})).toHaveValue('Mission fictive');
  await page.getByLabel('Prix unitaire HT (€)').fill('250');
  const note=page.getByLabel('Précision visible sur la facture (facultatif)',{exact:true});
  await note.fill('Atelier du matin & mise en pratique');
  await testGroupedSessions(page,mission.id,e.BILLING_TRIAL_ASSIGNMENT);
  await expect(note).toHaveValue('Atelier du matin & mise en pratique');
  await page.getByRole('button',{name:'Prévisualiser'}).click();
  await expect(page.getByRole('article').filter({hasText:'250'})).toBeVisible();
  await expect(page.locator('.bill-draft-notice')).toContainText('numéro définitif');
  await expect(page.locator('.bill-line-note')).toHaveText('Atelier du matin & mise en pratique');
  await page.getByRole('button',{name:'Fermer l’aperçu'}).click();
  await page.getByLabel('Le client a établi un bon de commande').check();
  await page.getByRole('button',{name:'Vérifier avant émission'}).click();
  const review=page.getByRole('region',{name:'Vérification avant émission'});
  await expect(review).toContainText('À compléter avant l’émission');
  await review.getByRole('button',{name:/Corriger .*Numéro du bon de commande/}).click();
  const reference=page.getByLabel('Référence client ou bon de commande',{exact:true});
  await expect(reference).toBeFocused();
  await reference.fill('BC-RECETTE');
  await review.getByRole('button',{name:'Vérifier à nouveau'}).click();
  const confirmIssue=page.getByRole('button',{name:'Confirmer l’émission fictive'});
  const checkIssue=page.getByRole('button',{name:'Vérifier avant émission'});
  const saveDraft=page.getByRole('button',{name:'Enregistrer le brouillon'});
  const confirmation=page.getByRole('dialog',{name:'Confirmer l’émission ?'});
  const recipientSummary=confirmation.locator('.bill-issue-client');
  await expect(recipientSummary).toContainText('Client fictif');
  await expect(confirmation.locator('dl')).toContainText('TEST-1');
  await expect(confirmation).toContainText('300,00');
  await expect(confirmation).toContainText('Aucun envoi au client');
  const beforeSwitch=financialReads.filter(p=>p==='/rpc/issue_simulation').length;
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(reference).toHaveValue('BC-RECETTE');
  await checkIssue.click();
  await confirmation.getByRole('button',{name:'Continuer l’édition'}).click();
  await expect(confirmation).toHaveCount(0);
  await expect(reference).toHaveValue('BC-RECETTE');
  await page.getByRole('button',{name:'Choisir un autre client'}).click();
  await expect(review).toHaveCount(0);
  await expect(confirmIssue).toHaveCount(0);
  await expect(checkIssue).toBeDisabled();
  await expect(saveDraft).toBeDisabled();
  await expect(page.getByRole('button',{name:'Prévisualiser'})).toBeDisabled();
  await expect(page.getByLabel('Client',{exact:true})).toHaveValue('');
  await page.getByRole('button',{name:'Conserver Client fictif'}).click();
  await expect(confirmIssue).toHaveCount(0);
  seriesMode='missing';
  await checkIssue.click();
  await expect(review).toContainText('reste à configurer');
  await expect(confirmIssue).toHaveCount(0);
  await expect(saveDraft).toBeEnabled();
  const refreshSeries=review.getByRole('button',{name:'Vérifier à nouveau'});
  for(const failure of ['offline','foreign']){
    seriesMode=failure;
    const response=page.waitForResponse(r=>r.url().endsWith('/rpc/series_preview'));
    await refreshSeries.click();
    await response;
    await expect(review).toContainText('numérotation indisponible');
    await expect(review).not.toContainText('INTRUS-100');
    await expect(confirmIssue).toHaveCount(0);
    await expect(reference).toHaveValue('BC-RECETTE');
  }
  seriesMode='normal';
  await refreshSeries.click();
  await expect(confirmation.locator('dl')).toContainText('TEST-1');
  await expect(recipientSummary).toContainText('Client fictif');
  assert.equal(financialReads.filter(p=>p==='/rpc/issue_simulation').length,beforeSwitch);
  await confirmIssue.click();
  await expect(page.locator('.bill-paper')).toContainText('TEST-1');
  await expect(page.locator('.bill-lines')).toContainText('Chelles (77)');
  await expect(page.locator('.bill-paper h2')).toContainText('n° TEST-1');
  await expect(page.locator('.bill-line-note')).toHaveText('Atelier du matin & mise en pratique');
  await expect(page.locator('.bill-paper')).toContainText('FR49 0000 0000 0000 0000 0000 001');
  await expect(page.locator('.bill-paper')).not.toContainText('Missions à facturer');
  const readyPdf=page.getByText('PDF archivé · Copie vérifiée',{exact:true});
  await expect(readyPdf).toBeVisible({timeout:15000});
  await testCreditDraft(page);
  await expect(readyPdf).toBeVisible();
  await page.locator('.bill-paper').evaluate(el=>el.scrollIntoView({block:'start'}));
  await capture(page,'facture-mobile.png');
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Télécharger le PDF'}).click();
  const pdfBytes=await readFile(await (await download).path());const pdf=await PDFDocument.load(pdfBytes);assert.ok(pdf.getPageCount()>=1);
  await page.getByRole('button',{name:'Simuler la transmission'}).click();
  await expect(page.getByText('Transmission simulée · Aucun envoi')).toBeVisible();
  const deliveryReads=page.locator('.bill-delivery').getByRole('button',{name:'Actualiser le suivi'});
  await deliveryReads.click();
  await expect(page.getByText('Suivi actualisé.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Simuler la transmission'})).toHaveCount(0);
  const xmlDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Télécharger le XML UBL'}).click();
  const xmlBytes=await readFile(await (await xmlDownload).path());
  assert.match(xmlBytes.toString(),/<cbc:ID>TEST-1<\/cbc:ID>/);
  // Keep the real fixture response and inject only the sandbox provider's timeline.
  const trail=['api:uploaded','fr:200','fr:201','fr:203','fr:202'];
  const examples=[['','Mise à disposition'],['fr:213','Pièce rejetée après le dépôt'],
    ['fr:210','Refus du destinataire'],['fr:207','Historique à vérifier'],['fr:212','Encaissement à vérifier'],
    ['fr:212','Encaissements concordants',null,true,'matched','répartition de TVA'],
    ['fr:212','Écart d’encaissement',null,true,'mismatch','solde reste inchangé'],
    ['fr:212','Encaissement à vérifier',null,true,'ambiguous','identiques'],
    ['fr:212','Encaissement à vérifier',null,true,'missing','Aucun règlement local'],
    ['fr:212','Encaissement à vérifier',null,true,'correction','annulation'],
    ['fr:212','Suivi incomplet',null,false,'matched'],
    ['ppf:refused','Historique à vérifier','Dépôt du fichier fiscal de refus'],
    ['ppf:rejected','Historique à vérifier','Dépôt du fichier fiscal de rejet'],
    ['ppf:payment-received','Historique à vérifier','Dépôt du fichier fiscal d’encaissement'],
    ['ppf:payment-received-ack','Historique à vérifier','Accusé technique du fichier fiscal d’encaissement'],
    ['','Suivi incomplet',null,false],['fr:213','Pièce rejetée après le dépôt',null,false]];
  for(const [extra,title,label,complete=true,check,message] of examples){
    historyComplete=complete;
    paymentCheck=check;
    simulatedHistory=(extra?[...trail,extra]:trail).map((code,index)=>({
      provider:'superpdp-sandbox',code,at:'2026-12-15T07:56:2'+index+'Z',
    }));
    await deliveryReads.click();
    await expect(page.locator('.bill-receipt strong')).toHaveText(title);
    if(message)await expect(page.locator('.bill-receipt p')).toContainText(message);
    await expect(page.locator('.bill-events li')).toHaveCount(simulatedHistory.length);
    await expect(page.locator('.bill-events')).toContainText('Réception par la plateforme du client');
    if(label)await expect(page.locator('.bill-events')).toContainText(label);
    await expect(page.getByRole('button',{name:'Simuler la transmission'})).toHaveCount(0);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.locator('.bill-delivery').evaluate(el=>el.scrollWidth<=el.clientWidth+1),title+' '+width);
    }
    await page.setViewportSize({width:390,height:844});
  }
  // A stale summary alone must never validate an isolated payment.
  historyComplete=true;
  paymentCheck='matched';
  simulatedHistory=[{provider:'superpdp-sandbox',code:'fr:212',at:'2026-12-15T08:13:00Z'}];
  await deliveryReads.click();
  await expect(page.locator('.bill-receipt strong')).toHaveText('Encaissement à vérifier');
  await expect(page.locator('.bill-payment-gap,.bill-correction')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Simuler la transmission'})).toHaveCount(0);
  simulatedHistory=undefined;
  assert.equal(deliveryRoutes.filter(path=>path==='/rpc/delivery').length,examples.length+1);
  assert.ok(!deliveryRoutes.some(path=>path.includes('prepare_delivery')||path.includes('prepare_recipients')));
  console.log('PASS suivi fictif · '+examples.length+' historiques à 320, 390, 768 et 1440 px, un signal isolé à vérifier et '+(examples.length+1)+' actualisations sans dépôt.');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');
  await expect(page.getByRole('link',{name:'Paiements et relances',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:/Retour aux factures/}).click();
  const follow=page.getByRole('button',{name:/Suivi · TEST-1/});
  await expect(follow).toBeVisible();
  await expect(page.getByText('Données de transaction et d’encaissement')).toHaveCount(0);
  await expect(page.getByText('Préparer le relevé de test')).toHaveCount(0);
  await expect.poll(()=>reportReads.length).toBeGreaterThan(0);
  const period=page.getByLabel('Période d’émission',{exact:true});
  await period.selectOption('lastYear');
  await expect(follow).toHaveCount(0);
  await expect(page.locator('.inv-totals dd').first()).toHaveText(/^0,00\s*€$/);
  await period.selectOption('month');
  await expect(follow).toBeVisible();
  await expect(page.locator('.inv-totals dd').first()).toContainText('300,00');
  await page.getByLabel('Rechercher une facture').fill('BC-RECETTE');
  await page.getByLabel('État des factures').selectOption('open');
  await expect(page.locator('.inv-table .inv-due')).toContainText('300,00');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'liste mobile');
  await capture(page,'suivi-mobile.png');
  await follow.click();
  await page.getByRole('button',{name:'Enregistrer un paiement'}).click();
  await page.getByLabel('Montant (€)').fill('75');
  await expect(page.locator('.bill-payment-preview')).toContainText('Reste à payer 225,00');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.getByText(/Solde 225/)).toBeVisible();
  await page.getByRole('button',{name:/Retour aux factures/}).click();
  await expect(period).toHaveValue('month');
  await expect.poll(()=>reportReads.length).toBeGreaterThan(1);
  assert.ok(reportReads.every(code=>code===200||code===206));
  await expect(page.getByLabel('Rechercher une facture')).toHaveValue('BC-RECETTE');
  await expect(page.locator('.inv-table .inv-due')).toContainText('225,00');
  await expect(page.locator('.inv-table .inv-progress')).toContainText('Paiement partiel');
  await follow.click();
  await page.getByRole('button',{name:'Relancer le client'}).click();
  await expect(page.getByText('Aucune relance enregistrée pour cette facture.')).toBeVisible();
  await page.getByLabel('Destinataire',{exact:true}).fill('client@example.invalid');
  await page.getByLabel('Objet',{exact:true}).fill('Relance de recette personnalisée');
  await page.getByRole('button',{name:'Simuler l’envoi maintenant'}).click();
  await expect(page.getByText('Relance de recette personnalisée',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Relancer le client'}).click();
  await expect(page.locator('form').getByText('Dernière relance simulée')).toBeVisible();
  await expect(page.locator('form bdi')).toHaveText('client@example.invalid');
  await page.locator('form').getByRole('button',{name:'Annuler',exact:true}).click();
  await page.getByRole('button',{name:'Signaler un litige ou un impayé'}).click();
  await page.getByLabel('Nature',{exact:true}).selectOption('safeguard');
  await expect(page.getByLabel('Date du jugement')).toBeVisible();
  await page.getByRole('button',{name:'Confirmer le signalement'}).click();
  await expect(page.getByText('Les relances sont suspendues pour cette facture.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Relancer le client'})).toHaveCount(0);
  const evidenceSection=page.locator('section.bill-card').filter({has:page.getByRole('heading',{name:'Justificatifs',exact:true})});
  const evidenceInput=evidenceSection.locator('input[type=file]');
  const attachEvidence=evidenceSection.getByRole('button',{name:'Joindre le justificatif'});
  const evidenceAlert=evidenceSection.getByRole('alert');
  const evidenceStatus=evidenceSection.getByRole('status');
  const evidenceWrites=()=>financialReads.filter(path=>path==='/rpc/store_evidence').length;
  await evidenceInput.setInputFiles({name:'vide.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(0)});
  await attachEvidence.click();
  await expect(evidenceAlert).toContainText('non vide');
  assert.equal(evidenceWrites(),0);
  await evidenceInput.setInputFiles({name:'preuve-test.pdf',mimeType:'application/pdf',buffer:pdfBytes});
  await expect(evidenceAlert).toHaveCount(0);
  for(const [status,message,expected] of [
    [422,'BILLING_EVIDENCE_REFUSED',/a refusé ce fichier/],
    [400,'BILLING_INVALID_EVIDENCE',/nom du fichier.*1 Mo maximum/],
    [400,'BILLING_CASE_REQUIRED',/suivi du litige ou de l’impayé doit être ouvert/],
    [503,'BILLING_EVIDENCE_UNAVAILABLE',/indisponible.*Aucun justificatif enregistré.*Réessaie/],
  ]){
    let release;
    evidenceFailure={status,message,release:new Promise(done=>{release=done;})};
    try {
      await attachEvidence.click();
      await expect(evidenceStatus).toHaveText('Analyse du justificatif en cours…');
      await expect(evidenceInput).toBeDisabled();
      await expect(attachEvidence).toBeDisabled();
    } finally {release();}
    await expect(evidenceAlert).toHaveText(expected);
    await expect(evidenceStatus).toHaveCount(0);
    await expect(evidenceInput).toHaveValue(/preuve-test\.pdf$/);
    await expect(attachEvidence).toBeEnabled();
    await expect(evidenceSection.getByRole('button',{name:/Télécharger/})).toHaveCount(0);
  }
  evidenceFailure=null;
  // This retry reaches the real local gateway with the original selection.
  await attachEvidence.click();
  await expect(evidenceStatus).toHaveText('Justificatif enregistré.',{timeout:15000});
  await expect(evidenceInput).toHaveValue('');
  await expect(attachEvidence).toBeDisabled();
  await expect(evidenceAlert).toHaveCount(0);
  assert.equal(evidenceWrites(),5);
  const evidence=page.waitForEvent('download');await page.getByRole('button',{name:'Télécharger preuve-test.pdf'}).click();
  assert.ok(pdfBytes.equals(await readFile(await (await evidence).path())));
  await page.getByText('Les relances sont suspendues pour cette facture.').evaluate(el=>el.closest('section').scrollIntoView({block:'start'}));
  await capture(page,'creance-mobile.png');
  await page.getByRole('button',{name:'Ajouter une note interne'}).click();
  await expect(page.locator('form input[type=date]')).toHaveCount(0);
  await page.getByLabel('Note interne',{exact:true}).fill('Appel de suivi fictif');
  await page.getByRole('button',{name:'Enregistrer la note'}).click();
  await page.getByRole('button',{name:'Terminer le suivi'}).click();
  await expect(page.getByText(/Le solde restera de 225/)).toBeVisible();
  await page.getByLabel('Pourquoi termines-tu le suivi ?').fill('Accord conclu');
  await page.getByRole('button',{name:'Terminer et autoriser les relances'}).click();
  await expect(page.getByRole('button',{name:'Relancer le client'})).toBeVisible();
  await expect(page.getByText(/Solde 225/)).toBeVisible();
  await expect(page.getByText('Appel de suivi fictif',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Télécharger preuve-test.pdf'})).toBeVisible();
  await page.getByRole('button',{name:'Voir la facture et le PDF'}).click();
  await expect(page.locator('.bill-paper')).toContainText('TEST-1');
  await expect(page.getByRole('button',{name:'Préparer un avoir'})).toHaveCount(0);
  // No route replacement. A separate local operator records a return while
  // the trainer's invoice is open. The browser has only the owner's session.
  assert.equal(simulatedHistory,undefined);
  await expect(deliveryReads).toBeVisible();
  async function recordReturn(){
    await operator('FIXTURE_PAYMENT_RETURN');
  }
  await recordReturn();
  // Simulate a return online in a visible tab. No click and no provider access.
  const background=page.waitForResponse(r=>r.url().endsWith('/rpc/delivery'));
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  assert.equal((await (await background).json()).payment_check,'matched');
  await expect(page.locator('.bill-receipt strong')).toHaveText('Encaissements concordants');
  // Drop only the next fixture read and verify recovery on tab activation.
  await page.route('**/rpc/delivery',route=>route.abort(),{times:1});
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(/Suivi indisponible/)).toBeVisible();
  await expect(page.locator('.bill-receipt strong')).toHaveCount(0);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.bill-receipt strong')).toHaveText('Encaissements concordants');
  await expect(page.getByText(/Suivi indisponible/)).toHaveCount(0);
  for(let read=0;read<2;read++){
    const response=page.waitForResponse(r=>r.url().endsWith('/rpc/delivery'));
    await deliveryReads.click();
    const status=await (await response).json();
    assert.equal(status.payment_check,'matched');
    assert.equal(status.history_complete,true);
    assert.doesNotMatch(JSON.stringify(status),/payment_digest|paymentDigest|reported_data|provider_document_id|company_id|run_id/);
    await expect(page.locator('.bill-receipt strong')).toHaveText('Encaissements concordants');
    await expect(page.locator('.bill-events li')).toHaveCount(6);
    await expect(page.getByRole('button',{name:'Simuler la transmission'})).toHaveCount(0);
  }
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.locator('.bill-delivery').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'suivi '+width);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/formateur/facturation/paiements');
  await expect(follow).toBeVisible();
  await expect(page).toHaveURL(base+'/formateur/facturation');
  await expect(page.locator('.inv-table .inv-due')).toContainText('225,00');
  await page.goto(base+'/formateur/missions/'+e.BILLING_TRIAL_ASSIGNMENT);
  await page.getByRole('link',{name:'Facturer la prestation'}).click();
  await expect(page.getByLabel('Désignation',{exact:true})).toHaveValue('Atelier OF fictif');
  await expect(page.getByLabel('Prix unitaire HT (€)')).toHaveValue('180');
  await page.goto(base+'/formateur/facturation/parametres');
  await expect(seriesBox.locator('dd').first()).toContainText('TEST-1');
  await expect(seriesBox.locator('dd').last()).toHaveText('TEST-2');
  const bundleDownload=page.waitForEvent('download');await page.getByRole('button',{name:'Exporter les données de l’entreprise'}).click();
  const bundle=JSON.parse(await readFile(await (await bundleDownload).path(),'utf8'));
  assert.ok(exportPages.length>=2&&exportPages[0].count>0);
  assert.equal(exportPages.at(-1).count,0);
  assert.ok(exportPages.every(p=>p.ticket===bundle.exports.at(-1).id));
  assert.ok(!financialReads.includes('/rpc/export_entity'));
  assert.doesNotMatch(JSON.stringify(bundle),/session_digest|session_id/);
  console.log('PASS export par lots · dossier assemblé sous une seule référence et dernier contrôle avant téléchargement.');
  assert.deepEqual(bundle.missions.map(m=>[m.mission_id,m.allocation]),[[mission.id,'final']]);
  assert.equal(bundle.documents.filter(d=>d.status==='issued').length,1);assert.equal(bundle.evidence.length,1);
  const archived=new Map();
  await transferFixtures(bundle,bundle.entity.id,(entry,bytes)=>archived.set(entry.format,bytes));
  assert.ok(pdfBytes.equals(archived.get('pdf')));assert.match(archived.get('xml').toString(),/<cbc:ID>TEST-1/);
  assert.ok(xmlBytes.equals(archived.get('xml')));
  assert.equal(bundle.actions.filter(a=>a.kind==='payment').length,1);
  assert.equal(bundle.transmission_events.length,6);
  assert.doesNotMatch(JSON.stringify(bundle),/payment_digest|paymentDigest|reported_data/);
  console.log('PASS suivi PostgreSQL → PostgREST → Chromium · retour en ligne, coupure, reprise et deux relectures, six événements, un paiement de 75 €, solde 225 €, XML et PDF identiques.');
  assert.equal(bundle.dispatches.length,1);assert.equal(bundle.actions.filter(a=>a.kind==='reminder').length,1);
  await page.setViewportSize({width:1440,height:950});
  await page.goto(base+'/formateur/facturation');
  await expect(follow).toBeVisible();
  await expect(page.locator('.inv-table .inv-net')).toContainText('250,00');
  await capture(page,'suivi-desktop.png');
  await expect(page.getByRole('navigation',{name:'Navigation espace formateur',exact:true}).getByRole('link',{name:'Facturation'})).toBeVisible();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'desktop overflow');
  console.log('PASS mobile 390px → mission, brouillon, aperçu, émission, PDF lisible, XML UBL, encaissement partiel, relance personnalisée, sauvegarde, justificatif, mission OF et export. Desktop 1440px.');
  // The second payment has no corresponding remote signal at first.
  await follow.click();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Enregistrer un paiement'}).click();
  const amount=page.getByLabel('Montant (€)');
  await amount.fill('226');
  await expect(page.getByRole('button',{name:'Enregistrer',exact:true})).toBeDisabled();
  await amount.fill('45');
  await page.getByLabel('Référence facultative').fill('VIR-SECOND');
  await expect(page.locator('.bill-payment-preview')).toContainText('Encaissé 120,00');
  await expect(page.locator('.bill-payment-preview')).toContainText('Reste à payer 180,00');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.getByText(/Solde 180/)).toBeVisible();
  const viewInvoice=page.getByRole('button',{name:'Voir la facture et le PDF'});
  const viewHistory=page.getByRole('button',{name:'Suivi des paiements et relances'});
  await viewInvoice.click();
  await expect(page.locator('.bill-receipt strong')).toHaveText('Rapprochement partiel');
  await expect(page.locator('.bill-receipt p')).toContainText('45,00');
  await recordReturn();
  await deliveryReads.click();
  await expect(page.locator('.bill-receipt strong')).toHaveText('Encaissements concordants');
  await expect(page.locator('.bill-receipt p')).toContainText('2 règlements');
  await expect(page.locator('.bill-events li')).toHaveCount(7);
  await viewHistory.click();
  await expect(page.getByText(/Solde 180/)).toBeVisible();
  const undo=page.getByRole('button',{name:'Annuler un encaissement'});
  const selectPayment=page.getByLabel('Encaissement à annuler');
  const confirmUndo=page.getByRole('button',{name:'Confirmer l’annulation',exact:true});
  await undo.click();
  await expect(confirmUndo).toBeDisabled();
  await expect(selectPayment.locator('option')).toHaveCount(3);
  await expect(selectPayment.locator('option').nth(2)).toContainText('VIR-SECOND');
  await selectPayment.selectOption({index:2});
  await expect(page.locator('.bill-payment-preview')).toContainText('Reste à payer 225,00');
  await selectPayment.selectOption({index:1});
  await expect(page.locator('.bill-payment-preview')).toContainText('Reste à payer 255,00');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'annulation '+width);
  }
  await page.getByLabel('Motif de correction').fill('Erreur sur le premier versement');
  await confirmUndo.click();
  await expect(page.getByText(/Solde 255/)).toBeVisible();
  await expect(page.locator('.inv-history')).toContainText('Règlement n° 1 · Annulé');
  await expect(page.locator('.inv-history')).toContainText('Annulation du règlement n° 1');
  await expect(page.locator('.inv-history')).toContainText('Règlement n° 2 · Enregistré');
  await viewInvoice.click();
  await expect(page.locator('.bill-receipt strong')).toHaveText('Encaissement à vérifier');
  const gap=page.locator('.bill-payment-gap');
  await expect(gap.locator('dd')).toHaveText([/^120,00/,/^−75,00/,/^45,00/]);
  await expect(gap).toContainText('Ne redépose pas la facture');
  await expect(gap.locator('button,a')).toHaveCount(0);
  await expect(page.locator('.bill-receipt p')).toContainText('Clementplane n’a envoyé aucune correction');
  const correction=page.locator('.bill-correction');
  await expect(readyPdf).toBeVisible();
  const beforeDetails=financialReads.length;
  await correction.locator('summary').press('Enter');
  await expect(correction.locator('dd')).toHaveText([/\+75,00/,/\+45,00/,/−75,00/,/^45,00/]);
  await expect(correction.locator('dt').nth(2)).toContainText('versement n° 1');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await correction.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'correction '+width);
    assert.ok(await gap.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'écart '+width);
    if(width===390||width===1440){
      await gap.evaluate(el=>el.parentElement.scrollIntoView({block:'start'}));
      await capture(page,'ecart-'+width+'.png');
    }
  }
  assert.ok(!financialReads.slice(beforeDetails).some(name=>name.startsWith('/rpc/')&&name!=='/rpc/delivery'));
  console.log('PASS correction simulée · +75 €, +45 €, −75 €, net de 45 €, sans déclaration ni nouvelle écriture.');
  await expect(page.locator('.bill-events li')).toHaveCount(7);
  console.log('PASS versements · 75 € puis 45 €, retour partiel puis concordance, annulation ciblée, solde 255 €, quatre largeurs.');
  await viewHistory.click();
  await undo.click();
  await expect(selectPayment.locator('option')).toHaveCount(2);
  await selectPayment.selectOption({index:1});
  await expect(page.locator('.bill-payment-preview')).toContainText('Reste à payer 300,00');
  await page.getByLabel('Motif de correction').fill('Deuxième correction fictive');
  await confirmUndo.click();
  await expect(page.getByText(/Solde 300/)).toBeVisible();
  await expect(undo).toHaveCount(0);
  await viewInvoice.click();
  await expect(gap.locator('dd')).toHaveText([/^120,00/,/^−120,00/,/^0,00/]);
  await correction.locator('summary').click();
  await expect(correction.locator('dd').last()).toHaveText(/^0,00/);
  await expect(page.locator('.bill-events li')).toHaveCount(7);
  await page.getByRole('button',{name:/Retour aux factures/}).click();
  await page.getByRole('button',{name:'Nouvelle facture'}).click();
  await page.getByLabel('Client',{exact:true}).selectOption({label:'Client fictif'});
  await page.getByLabel('Type de pièce').selectOption('credit');
  await page.getByLabel('Pièce d’origine').selectOption({label:'TEST-1'});
  await page.getByLabel('Désignation',{exact:true}).fill('Avoir intégral atelier fictif');
  await page.getByLabel('Prix unitaire HT (€)').fill('250');
  await page.getByLabel('Date de prestation',{exact:true}).fill('2026-12-10');
  await page.getByRole('button',{name:'Vérifier avant émission'}).click();
  await expect(confirmation.locator('dl')).toContainText('TEST-2');
  await page.getByRole('button',{name:'Confirmer l’émission fictive'}).click({timeout:8000});
  await expect(page.locator('.bill-paper')).toContainText('TEST-2');
  await expect(page.getByRole('button',{name:'Préparer un avoir'})).toHaveCount(0);
  await expect(readyPdf).toBeVisible({timeout:15000});
  const creditFile=page.waitForEvent('download');
  await page.getByRole('button',{name:'Télécharger le PDF'}).click();
  const creditPdf=await readFile(await (await creditFile).path());
  assert.ok(!creditPdf.equals(pdfBytes));
  assert.ok((await PDFDocument.load(creditPdf)).getPageCount()>=1);
  console.log('PASS numérotation · premier numéro, absence de série, panne, autre entreprise, reprise et avoir suivant sans réservation.');
  await expect(page.locator('.bill-paper')).toContainText('TEST-1');
  await page.getByRole('button',{name:'Simuler la transmission'}).click();
  const creditDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Télécharger le XML UBL'}).click();
  const creditXml=await readFile(await (await creditDownload).path(),'utf8');
  assert.match(creditXml,/<CreditNote /);
  assert.match(creditXml,/<cac:InvoiceDocumentReference><cbc:ID>TEST-1<\/cbc:ID>/);
  assert.match(creditXml,/<cbc:TaxInclusiveAmount currencyID="EUR">300\.00<\/cbc:TaxInclusiveAmount>/);
  await page.goto(base+'/formateur/facturation');
  await follow.click();
  await expect(page.getByText(/Solde 0,00/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Relancer le client'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Enregistrer un paiement'})).toHaveCount(0);
  await page.goto(base+'/formateur/facturation/parametres');
  const corrected=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter les données de l’entreprise'}).click();
  const finalBundle=JSON.parse(await readFile(await (await corrected).path(),'utf8'));
  const byKind=kind=>finalBundle.documents.find(d=>d.kind===kind&&d.status==='issued');
  assert.equal(byKind('credit').original_id,byKind('invoice').id);
  const reversals=finalBundle.actions.filter(a=>a.kind==='reverse');
  const payments=finalBundle.actions.filter(a=>a.kind==='payment');
  assert.equal(payments.length,2);
  assert.equal(reversals.length,2);
  assert.deepEqual(reversals.map(a=>a.data.payment_id).sort(),payments.map(a=>a.id).sort());
  assert.ok(finalBundle.actions.every(a=>!Object.hasOwn(a.data,'expected_remaining')));
  assert.equal(finalBundle.actions.filter(a=>a.kind==='reminder').length,1);
  assert.equal(finalBundle.transmission_events.length,7);
  assert.equal(finalBundle.sandbox_attempts.length,1);
  assert.equal(finalBundle.recovery_index_version,3);
  assert.equal(finalBundle.pdf_copies.length,2);
  const stored=new Map(finalBundle.pdf_copies.map(p=>[p.document_id,Buffer.from(p.base64,'base64')]));
  assert.ok(stored.get(byKind('invoice').id).equals(pdfBytes));
  assert.ok(stored.get(byKind('credit').id).equals(creditPdf));
  assert.equal(finalBundle.recovery_index.counts.evidence,1);
  assert.equal(Object.keys(finalBundle.recovery_index.payments).length,4);
  for(const damage of [
    b=>{const [a,d]=b.dispatches;for(const k of ['xml_base64','sha256'])[a[k],d[k]]=[d[k],a[k]];},
    b=>{b.evidence[0].document_id=byKind('credit').id;},
    b=>{b.evidence[0].base64='ZmF1eA==';},
    b=>{b.actions.find(a=>a.kind==='payment').data.amount=1;},
    b=>{b.actions.find(a=>a.kind==='reverse').data.payment_id='inconnu';},
    b=>{b.documents.find(d=>d.kind==='credit').original_id=byKind('credit').id;},
    b=>{b.documents.find(d=>d.kind==='credit').original_id=null;},
    b=>{b.series.entity_id='autre';},
    b=>{delete b.recovery_index;},
    b=>{delete b.report_status;},
  ]){
    const altered=structuredClone(finalBundle);
    damage(altered);
    let copies=0;
    await assert.rejects(transferFixtures(altered,altered.entity.id,()=>{copies++;}));
    assert.equal(copies,0);
  }
  console.log('PASS inventaire · dix copies incohérentes refusées avant le premier fichier.');
  const copies=[];
  await transferFixtures(finalBundle,finalBundle.entity.id,(entry,bytes)=>{
    if(entry.format==='xml')copies.push(bytes.toString());
    if(entry.format==='pdf')assert.ok(stored.get(entry.documentId).equals(bytes));
  });
  assert.deepEqual(copies.sort(),[creditXml,xmlBytes.toString()].sort());
  console.log('PASS PDF archivés · facture et avoir identiques entre serveur, téléchargements, export paginé et restitution.');
  console.log('PASS correction · annulations de 75 € puis 45 €, retour à 300 €, avoir intégral relié, solde nul, relances bloquées, deux originaux exportés.');
  await page.goto(base+'/formateur/facturation');
  await expect(page.locator('.billing')).toContainText('TEST-1');
  await operator('FIXTURE_PILOT_OFF');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(base+'/formateur/planning');
  await hiddenBilling();
  await expect(page.locator('body')).not.toContainText('TEST-1');
  await operator('FIXTURE_PILOT_ON');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  const billingLink=page.locator('.tn-menu a[href="/formateur/facturation"]');
  await expect(billingLink).toBeVisible();
  await page.goto(base+'/formateur/facturation/parametres');
  await transmission.click();
  await expect(connection).toContainText('Non reliée');
  await page.getByRole('link',{name:'Gérer moi-même mes transmissions'}).click();
  await page.getByRole('button',{name:'Nouvelle facture'}).click();
  await page.getByLabel('Client',{exact:true}).selectOption({label:'Client fictif'});
  await page.getByLabel('Désignation',{exact:true}).fill('Atelier fictif en dépôt manuel');
  await page.getByLabel('Prix unitaire HT (€)').fill('250');
  await page.getByLabel('Date de prestation',{exact:true}).fill('2026-12-10');
  await page.getByRole('button',{name:'Vérifier avant émission'}).click();
  await page.getByRole('button',{name:'Confirmer l’émission fictive'}).click({timeout:8000});
  await expect(page.locator('.bill-paper')).toContainText('TEST-3');
  await expect(readyPdf).toBeVisible({timeout:15000});
  const manualSection=page.getByRole('region',{name:'Choix de transmission'});
  const autoCount=financialReads.filter(p=>p==='/rpc/prepare_delivery').length;
  await expect(manualSection).toContainText('À transmettre');
  await expect(page.getByRole('button',{name:'Simuler la transmission'})).toHaveCount(0);
  await manualSection.getByRole('button',{name:'Gérer ce dépôt moi-même'}).click();
  const reread=page.getByRole('button',{name:'Relire le dépôt'});
  const uncertain=page.getByText('Réponse non confirmée.',{exact:false});
  loseHandoffReply='reserve';
  await manualSection.getByRole('button',{name:'Préparer le XML pour ma plateforme'}).click();
  await expect(uncertain).toBeVisible();
  await expect(manualSection).toHaveCount(0);
  await reread.click();
  await expect(manualSection).toContainText('Cette pièce est réservée au dépôt manuel');
  assert.deepEqual(handoffWrites,['reserve']);
  const manualDownload=page.waitForEvent('download');
  await manualSection.getByRole('button',{name:'Télécharger le XML UBL de test'}).click();
  const manualSource=await readFile(await (await manualDownload).path());
  assert.match(manualSource.toString(),/<cbc:ID>TEST-3<\/cbc:ID>/);
  await manualSection.locator('summary').click();
  const confirmDeposit=manualSection.getByRole('button',{name:'Confirmer le dépôt fictif'});
  await expect(confirmDeposit).toBeDisabled();
  await manualSection.getByLabel('Référence du dépôt').fill('TEST-ABC');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await manualSection.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'dépôt manuel '+width);
  }
  loseHandoffReply='confirm';
  await confirmDeposit.click();
  await expect(uncertain).toBeVisible();
  await expect(confirmDeposit).toHaveCount(0);
  await reread.click();
  await expect(page.locator('.bill-delivery')).toContainText('Dépôt manuel déclaré');
  await page.reload();
  await expect(page.locator('.bill-delivery')).toContainText('TEST-ABC');
  assert.equal(financialReads.filter(p=>p==='/rpc/prepare_delivery').length,autoCount);
  assert.deepEqual(handoffWrites,['reserve','confirm']);
  console.log('PASS dépôt manuel · deux réponses perdues après écriture, deux relectures, une réservation et une déclaration sans double dépôt.');
  await page.goto(base+'/formateur/facturation/parametres');
  const ownerCopy=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exporter les données de l’entreprise'}).click();
  const manualBundle=JSON.parse(await readFile(await (await ownerCopy).path(),'utf8'));
  const documentId=manualBundle.documents.find(d=>d.number==='TEST-3').id;
  assert.equal(manualBundle.manual_handoffs.length,1);
  assert.equal(manualBundle.manual_handoffs[0].document_id,documentId);
  const handed=new Map();
  await transferFixtures(manualBundle,manualBundle.entity.id,(entry,bytes)=>{
    if(entry.documentId===documentId)handed.set(entry.format,bytes);
  });
  assert.deepEqual([...handed.keys()].sort(),['handoff.json','json','pdf','xml']);
  assert.ok(manualSource.equals(handed.get('xml')));
  const handoff=JSON.parse(handed.get('handoff.json'));
  assert.equal(handoff.reference,'TEST-ABC');
  assert.equal(handoff.day,manualBundle.manual_handoffs[0].day);
  assert.equal(handoff.phase,'declared');
  assert.equal(handoff.simulation,true);
  for(const damage of [
    b=>{b.manual_handoffs[0].reference='Autre';},
    b=>{b.manual_handoffs[0].day='2026-02-31';},
    b=>{b.manual_handoffs[0].xml_base64='ZmF1eA==';},
    b=>{b.manual_handoffs[0].document_id=b.dispatches[0].document;},
    b=>{b.manual_handoffs[0].entity_id='tiers';},
    b=>{b.manual_handoffs[0].phase='reserved';},
    b=>{b.manual_handoffs.push(b.manual_handoffs[0]);},
    b=>{delete b.manual_handoffs;},
    b=>{delete b.recovery_index_version;delete b.recovery_index;},
  ]){
    const altered=structuredClone(manualBundle);
    damage(altered);
    let writes=0;
    await assert.rejects(transferFixtures(altered,altered.entity.id,()=>{writes++;}));
    assert.equal(writes,0);
  }
  console.log('PASS continuité manuelle · XML identique, déclaration isolée, neuf copies invalides refusées avant écriture.');
  // A customer with two active services still needs a deliberate choice on the invoice.
  await page.goto(base+'/formateur/facturation/clients');
  await page.getByRole('button',{name:'Nouveau client',exact:true}).click();
  await page.getByLabel('Dénomination ou nom professionnel',{exact:true}).fill('Institut des Deux Services');
  await page.getByLabel('Adresse de facturation',{exact:true}).fill('12 rue fictive, 75000 Paris');
  await page.getByLabel('E-mail de facturation',{exact:true}).fill('services@example.invalid');
  const delayDetails=page.locator('.billing summary').filter({hasText:'Règlement et mentions propres à ce client'});
  await expect(delayDetails).toContainText('Mes paramètres');
  await delayDetails.click();
  const delayDays=page.getByLabel('Délai de règlement (jours)',{exact:true});
  const termsText=page.getByLabel('Conditions propres au client',{exact:true});
  await delayDays.fill('0');
  await termsText.fill('À réception');
  await expect(delayDetails).toContainText('0 jour');
  await page.getByRole('button',{name:'Reprendre mon délai et mon texte par défaut'}).click();
  await expect(delayDays).toHaveValue('');
  await expect(termsText).toHaveValue('');
  await expect(delayDetails).toContainText('Mes paramètres');
  await delayDays.fill('0');
  await termsText.fill('À réception');
  await delayDetails.click();
  await buyerNumber.fill('000000010');
  await expect(targetRegion).toContainText('plusieurs adresses de facturation électronique');
  await page.locator('.billing summary').filter({hasText:'Transmission des factures'}).click();
  await page.getByLabel('J’ai vérifié la situation fiscale de ce client pour ces opérations').check();
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.locator('.billing article').filter({hasText:'Institut des Deux Services'})).toBeVisible();
  await page.goto(base+'/formateur/facturation');
  await page.getByRole('button',{name:'Nouvelle facture'}).click();
  const selectClient=label=>page.getByLabel('Client',{exact:true}).selectOption({label});
  await selectClient('Institut des Deux Services');
  const delaySource=page.locator('.bill-due');
  await expect(delaySource).toContainText('Jour de l’émission (0 jour) · fiche client');
  await expect(delaySource).toContainText('Sur la facture · À réception');
  const dueField=delaySource.getByLabel('Échéance',{exact:true});
  const expectedDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
  await expect(dueField).toHaveValue(expectedDay);
  await dueField.fill('2030-01-31');
  await expect(delaySource).toContainText('Date modifiée pour cette facture');
  await delaySource.getByRole('button',{name:/Reprendre le délai prévu/}).click();
  await expect(dueField).toHaveValue(expectedDay);
  const service=page.getByLabel('Service destinataire',{exact:true});
  await expect(service).toHaveValue('');
  await expect(service.locator('option')).toHaveCount(3);
  await expect(service).not.toContainText('OLD');
  await expect(service).toContainText('Comptabilité · 000000010_COMPTA');
  const recipientHelpButton=targetRegion.getByRole('button',{name:'Aide · Service destinataire'});
  await expect(recipientHelpButton).toHaveAttribute('aria-expanded','false');
  await recipientHelpButton.click();
  await expect(targetRegion.getByText(/Si le bon de commande indique/)).toBeVisible();
  await expect(service).toHaveValue('');
  await service.selectOption('000000010_COMPTA');
  await recipientHelpButton.click();
  await expect(recipientHelpButton).toHaveAttribute('aria-expanded','false');
  await expect(service).toHaveValue('000000010_COMPTA');
  await selectClient('Atelier fictif du Canal');
  await expect(delaySource).toContainText('tes paramètres');
  await expect(dueField).not.toHaveValue(expectedDay);
  await expect(targetRegion).toContainText('Adresse de la fiche retrouvée');
  await selectClient('Institut des Deux Services');
  await expect(service).toHaveValue('');
  await expect(dueField).toHaveValue(expectedDay);
  console.log('PASS délai · héritage, zéro jour, date manuelle, rétablissement et changement de client.');
  await page.getByLabel('Désignation',{exact:true}).fill('Prestation fictive avec deux services');
  await page.getByLabel('Prix unitaire HT (€)').fill('250');
  await page.getByLabel('Date de prestation',{exact:true}).fill('2026-12-10');
  await page.getByRole('button',{name:'Vérifier avant émission'}).click();
  await review.getByRole('button',{name:/Corriger .*Service destinataire/}).click();
  await expect(service).toBeFocused();
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await targetRegion.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'annuaire '+width);
  }
  await service.selectOption('000000010_FORMATION');
  await page.getByRole('button',{name:'Enregistrer le brouillon'}).click();
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.reload();await expect(service).toHaveValue('000000010_FORMATION');
  await checkIssue.click();
  await expect(recipientSummary).toContainText('Institut des Deux Services');
  await expect(recipientSummary).toContainText('000000010_FORMATION');
  const issuedBeforeRetry=financialReads.filter(p=>p==='/rpc/issue_simulation').length;
  const retryDirectory=targetRegion.getByRole('button',{name:'Relire l’annuaire fictif'});
  await confirmation.getByRole('button',{name:'Fermer et revenir à l’édition'}).click();
  directoryUnavailable=true;
  await retryDirectory.click();
  await expect(targetRegion).toContainText('Recherche interrompue');
  await expect(saveDraft).toBeEnabled();
  await expect(checkIssue).toBeDisabled();
  await expect(confirmIssue).toHaveCount(0);
  directoryUnavailable=false;
  await retryDirectory.click();
  await expect(service).toHaveValue('000000010_FORMATION');
  await expect(confirmIssue).toHaveCount(0);
  await checkIssue.click();
  await expect(recipientSummary).toContainText('000000010_FORMATION');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await confirmation.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1),'destinataire '+width);
  }
  assert.equal(financialReads.filter(p=>p==='/rpc/issue_simulation').length,issuedBeforeRetry);
  console.log('PASS destinataire · changement de client et panne après vérification, nouvelle confirmation requise.');
  // The invoice stays open while a second tab edits the customer through
  // the same local gateway. Both tabs use the same isolated trainer identity.
  const secondTab=await context.newPage();
  secondTab.on('dialog',dialog=>dialog.accept());
  const correctedBuyer='Institut des Deux Services corrigé';
  try{
    await secondTab.goto(base+'/formateur/facturation/clients');
    const card=secondTab.locator('.billing article').filter({hasText:'Institut des Deux Services'});
    await card.getByRole('button',{name:'Modifier',exact:true}).click();
    await secondTab.getByLabel('Dénomination ou nom professionnel',{exact:true}).fill(correctedBuyer);
    await secondTab.getByRole('button',{name:'Enregistrer',exact:true}).click();
    await expect(card).toContainText(correctedBuyer);
  }finally{await secondTab.close();}
  await page.bringToFront();
  // Hiding the tab dismisses the modal in a foreground browser. A headless
  // window can keep both tabs visible. In either case revalidate the buyer.
  if(await confirmIssue.isVisible())await confirmIssue.click({timeout:8000});
  else await checkIssue.click();
  await expect(page.getByText('La fiche client a changé.',{exact:false})).toBeVisible();
  await expect(confirmIssue).toHaveCount(0);
  await expect(service).toHaveValue('000000010_FORMATION');
  await checkIssue.click();
  await expect(recipientSummary).toContainText(correctedBuyer);
  await expect(recipientSummary).toContainText('000000010_FORMATION');
  await confirmIssue.click({timeout:8000});
  await expect(page.locator('.bill-paper')).toContainText('TEST-4');
  await expect(readyPdf).toBeVisible({timeout:15000});
  await expect(page.locator('.bill-paper')).toContainText(correctedBuyer);
  console.log('PASS deux onglets · fiche client corrigée, premier essai bloqué, service conservé, un seul numéro attribué.');
  assert.ok(directoryReads.every(s=>/^00000[0-9]{4}$/.test(s)));
  assert.equal(financialReads.filter(p=>p==='/rpc/prepare_delivery').length,autoCount);
  console.log('PASS annuaire fictif · reprise, adresse unique, service inactif écarté, choix par facture, brouillon repris et émission sans dépôt.');
  await expect(page.locator('.bill-delivery')).toContainText('Adresse sur la facture · 000000010_FORMATION');
  const serviceDocument=new URL(page.url()).searchParams.get('piece');
  const verifyEndpoint=await directoryTrial({gateway,token:e.BILLING_TRIAL_TOKEN,
    entity:e.BILLING_TRIAL_ENTITY,document:serviceDocument});
  assert.equal(await verifyEndpoint(),true);
  await operator('FIXTURE_DIRECTORY_OFF');
  assert.equal(await verifyEndpoint(),false);
  await manualSection.getByRole('button',{name:'Gérer ce dépôt moi-même'}).click();
  await manualSection.getByRole('button',{name:'Préparer le XML pour ma plateforme'}).click();
  await expect(page.locator('.bill-delivery')).toContainText('Transmission bloquée');
  await expect(uncertain).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Télécharger le XML UBL de test'})).toHaveCount(0);
  await reread.click();
  await expect(manualSection).toContainText('À transmettre');
  await operator('FIXTURE_DIRECTORY_ON');
  assert.equal(await verifyEndpoint(),true);
  console.log('PASS service désactivé · dépôt bloqué, pas de remplacement par COMPTA, état relu et adresse rétablie.');
  // Follow the selected service through the committed reservation and the
  // downloaded file. A lost response must lead to a read, not another write.
  await expect(manualSection).toContainText('À transmettre');
  const beforeReservation=financialReads.length,externalBefore=blockedExternal;
  await manualSection.getByRole('button',{name:'Gérer ce dépôt moi-même'}).click();
  loseHandoffReply='reserve';
  await manualSection.getByRole('button',{name:'Préparer le XML pour ma plateforme'}).click();
  await expect(uncertain).toBeVisible();
  await expect(manualSection).toHaveCount(0);
  assert.equal(loseHandoffReply,'');
  await reread.click();
  await expect(manualSection).toContainText('Cette pièce est réservée au dépôt manuel');
  const serviceDownload=page.waitForEvent('download');
  await manualSection.getByRole('button',{name:'Télécharger le XML UBL de test'}).click();
  const serviceXml=await readFile(await (await serviceDownload).path(),'utf8');
  assert.equal(serviceXml,reservedXml);
  assert.doesNotMatch(serviceXml,/000000010_COMPTA/i);
  const buyerRoute=await page.evaluate(source=>{
    const root=new DOMParser().parseFromString(source,'application/xml').documentElement;
    const components='urn:oasis:names:specification:ubl:schema:xsd:Common';
    const children=(node,kind,tag)=>[...node.children].filter(el=>
      el.namespaceURI===components+kind+'Components-2'&&el.localName===tag);
    const buyers=children(root,'Aggregate','AccountingCustomerParty');
    const endpoints=buyers.flatMap(b=>children(b,'Aggregate','Party'))
      .flatMap(p=>children(p,'Basic','EndpointID'));
    return {numbers:children(root,'Basic','ID').map(id=>id.textContent),buyers:buyers.length,
      endpoints:endpoints.map(el=>[el.getAttribute('schemeID'),el.textContent])};
  },serviceXml);
  assert.deepEqual(buyerRoute,{numbers:['TEST-4'],buyers:1,endpoints:[['0225','000000010_FORMATION']]});
  assert.deepEqual(handoffWrites,['reserve','confirm','reserve','reserve']);
  const reservationCalls=financialReads.slice(beforeReservation);
  assert.equal(reservationCalls.filter(path=>path==='/rpc/fixture_handoff').length,2);
  assert.ok(!reservationCalls.some(path=>['/rpc/prepare_delivery','/rpc/prepare_recipients'].includes(path)));
  assert.equal(blockedExternal,externalBefore);
  console.log('PASS TEST-4 · XML UBL identique après coupure, destinataire Formation, une réservation et une relecture sans envoi.');
  await billingLink.click();
  await expect(page.locator('.billing')).toContainText('TEST-1');
  await testDirectoryScreens({page,base,entity:e.BILLING_TRIAL_ENTITY,customer:e.BILLING_TRIAL_EXAMPLE,
    financialReads,live:e.BILLING_TEST_PUBLIC_DIRECTORY==='1'});
  await page.goto(base+'/formateur/facturation');
  await expect(page.locator('.billing')).toContainText('TEST-1');
  await page.context().setOffline(true);
  await expect(page).toHaveURL(base+'/formateur/planning');
  await hiddenBilling();
  await page.context().setOffline(false);
  await expect(billingLink).toBeVisible();
  await billingLink.click();
  await expect(page.locator('.billing')).toContainText('TEST-1');
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await hiddenBilling();
  gateMode='unavailable';
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await expect(page).toHaveURL(base+'/formateur/planning');
  await hiddenBilling();
  console.log('PASS pilote privé · retrait en session, réactivation, déconnexion réseau, retour arrière simulé sans facture résiduelle.');
  await testDemo(browser);
  await testSessions({browser,base,api,gateway,operator,
    owner:{id:user.id,trainer:e.BILLING_TRIAL_TRAINER,token:e.BILLING_TRIAL_TOKEN,name:'Camille'},
    other:{id:e.BILLING_TRIAL_OTHER,trainer:e.BILLING_TRIAL_OTHER_TRAINER,token:e.BILLING_TRIAL_OTHER_TOKEN,name:'Lou'}});
  await testInstalled({browser,base,api});
  await testPhone(browser);
  await operator('FIXTURE_ISSUERS_ON');
  multiIssuer=true;gateMode='normal';
  await testIssuers({page,base,first:e.BILLING_TRIAL_ENTITY,second:e.BILLING_TRIAL_SECOND,
    assignment:e.BILLING_TRIAL_ASSIGNMENT,operator,financialReads});
}catch(error){
  // A missing root or a closed tab must never mask the original assertion.
  if(debugPage&&!debugPage.isClosed()){
    const summary=await debugPage.locator('body').innerText({timeout:1500}).catch(()=>'Page indisponible');
    console.error('Écran de recette fictive',summary.slice(-1600));
  }
  throw error;
}finally{
  await browser?.close();
  server.kill();
}

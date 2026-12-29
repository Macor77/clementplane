import {seedSession} from './seed_session.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {expect} from '@playwright/test';

const pilotAsset=/^\/assets\/(?:BillingPage|InvoiceFaq|invoice-layout|pdf)-[^/]+\.(?:css|js)$/;
const privatePath=/^\/(?:__billing|formateur\/facturation|rest\/v1|auth\/v1)(?:\/|$)/;
const financialNotice=/factur|relance|encaissement|impayé|TEST-\d/i;

// Trap calls before the page scripts run. Record API names only, never
// notification contents. No native permission request, subscription or badge.
async function observeNotices(context,unexpected){
  await context.exposeBinding('__unexpectedNotice',(_,name)=>unexpected.push(name));
  await context.addInitScript(()=>{
    const block=name=>()=>{
      void window.__unexpectedNotice(name);
      throw new DOMException('Fonction bloquée en recette.','NotAllowedError');
    };
    if(window.Notification){
      Notification.requestPermission=block('Notification.requestPermission');
      window.Notification=new Proxy(Notification,{construct:block('new Notification')});
    }
    if(window.PushManager)PushManager.prototype.subscribe=block('PushManager.subscribe');
    if(window.ServiceWorkerRegistration)
      ServiceWorkerRegistration.prototype.showNotification=block('registration.showNotification');
    if(navigator.setAppBadge)navigator.setAppBadge=block('navigator.setAppBadge');
    window.__noticeGuardReady=true;
  });
}

async function checkNotices(page){
  assert.equal(await page.evaluate(()=>window.__noticeGuardReady),true);
  await expect(page).not.toHaveTitle(financialNotice);
  // Only the static menu label is expected. No amount, count or reminder.
  const notices=page.locator('[role="alert"],[role="status"],[aria-live],.tn-bottom > :not([href="/formateur/factures"])');
  await expect(notices.filter({hasText:financialNotice})).toHaveCount(0);
  const announcement=page.locator('.tn-bottom a[href="/formateur/factures"]');
  if(await announcement.count())await expect(announcement).toHaveText('Factures');
  const count=await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).length;
  });
  assert.equal(count,0,'Aucune notification persistante pour le compte hors pilote');
}

// Run the built service worker in a new mobile browser profile. This is not
// an OS-level installation. No token from the authorised browser is reused.
export async function testInstalled({browser,base,api}){
  assert.equal(base,'http://127.0.0.1:4279');
  assert.equal(api,'http://127.0.0.1:55321');
  const context=await browser.newContext({
    serviceWorkers:'allow',isMobile:true,hasTouch:true,viewport:{width:390,height:844},locale:'fr-FR',
  });
  const user={id:randomUUID(),email:'hors-pilote@example.invalid',aud:'authenticated',role:'authenticated'};
  const trainer={id:randomUUID(),prenom:'Lou',nom:'Test',statut:'actif'};
  const encoded=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires=Math.floor(Date.now()/1000)+600;
  const token=[encoded({alg:'HS256',typ:'JWT'}),encoded({sub:user.id,session_id:randomUUID(),exp:expires}),'fixture'].join('.');
  const unexpected=[];
  let checks=0,offline=false;
  try{
    await observeNotices(context,unexpected);
    await seedSession(context,base,{access_token:token,refresh_token:'fixture',
      token_type:'bearer',expires_in:600,expires_at:expires,user});
    // Observe both ordinary requests and the worker's own installation fetches.
    context.on('request',req=>{
      const {origin,pathname}=new URL(req.url());
      if(origin===base&&(pilotAsset.test(pathname)||pathname.startsWith('/__billing/')))unexpected.push(pathname);
    });
    await context.route('**/*',async route=>{
      const req=route.request(),{origin,pathname}=new URL(req.url());
      if(offline)return route.abort('internetdisconnected');
      if(origin===base&&!pathname.startsWith('/__billing/'))return route.continue();
      if(origin!==api)return route.abort();
      const headers=req.headers();
      let json=[];
      if(headers['accept-profile']==='billing_api'||headers['content-profile']==='billing_api'){
        if(pathname==='/rest/v1/pilot_access')checks++;
        else unexpected.push(pathname);
      }else if(pathname.endsWith('/auth/v1/user'))json=user;
      else if(pathname.endsWith('/profiles'))json={id:user.id,first_name:'Lou',last_name:'Test',role:'trainer'};
      else if(pathname.endsWith('/trainers'))json=trainer;
      else if(pathname.endsWith('/is_platform_admin'))json=false;
      else if(pathname.includes('/functions/'))json={mode:'disabled',status:'disconnected'};
      return route.fulfill({json});
    });
    const page=await context.newPage();
    const privateURL=base+'/formateur/facturation/clients?piece=temoin';
    const hidden=async()=>{
      await expect(page).toHaveURL(base+'/formateur/planning');
      await expect(page.locator('.trainer-app')).toBeVisible();
      await expect(page.locator('.billing,a[href^="/formateur/facturation"]')).toHaveCount(0);
    };
    await page.goto(privateURL);
    await hidden();
    assert.ok(checks>0,'Le compte fictif doit être contrôlé avant le refus.');
    // Wait for installation to finish writing the entire precache before reloading.
    await expect.poll(()=>page.evaluate(async()=> (await navigator.serviceWorker.getRegistration())?.active?.state),
      {timeout:30000}).toBe('activated');
    await checkNotices(page);
    // Page scripts do not instrument the worker. Check its actual generated
    // entry point for notification handling and the installed app shortcuts.
    const worker=await context.request.get(base+'/sw.js',{maxRedirects:0});
    assert.equal(worker.status(),200);
    assert.doesNotMatch(await worker.text(),/\b(?:showNotification|pushManager|onpush|setAppBadge)\b|addEventListener\(\s*['"]push['"]/);
    const manifest=await context.request.get(base+'/manifest.webmanifest',{maxRedirects:0});
    assert.equal(manifest.status(),200);
    assert.doesNotMatch(JSON.stringify(await manifest.json()),financialNotice);
    const before=checks;
    const shell=await page.reload();
    assert.equal(shell.fromServiceWorker(),true,'Le véritable worker doit servir la navigation Agenda.');
    await hidden();
    await expect.poll(()=>checks).toBeGreaterThan(before);
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.scriptURL),base+'/sw.js');
    await checkNotices(page);
    await page.locator('.tn-bottom a[href="/formateur/factures"]').click();
    await expect(page).toHaveURL(base+'/formateur/factures');
    await expect(page.getByText(/Fonctionnalité en cours de développement/)).toBeVisible();
    await expect(page.locator('.billing,a[href^="/formateur/facturation"]')).toHaveCount(0);
    await page.getByRole('link',{name:'Retour à mon agenda',exact:true}).click();
    await hidden();

    async function checkCaches(){
      const entries=await page.evaluate(async()=>{
        const paths=[];
        for(const name of await caches.keys()){
          for(const req of await (await caches.open(name)).keys()){
            const url=new URL(req.url);
            paths.push(url.origin===location.origin?url.pathname:'external');
          }
        }
        return paths;
      });
      assert.ok(entries.includes('/index.html'),'Installation effective du cache applicatif');
      assert.ok(entries.some(p=>/^\/assets\/app-.*\.js$/.test(p)),'Code partagé présent');
      assert.deepEqual(entries.filter(p=>p==='external'||privatePath.test(p)||pilotAsset.test(p)),[]);
    }
    await checkCaches();
    offline=true;
    await context.setOffline(true);
    const reopened=await page.goto(base+'/formateur/planning?reouverture=1');
    assert.equal(reopened.fromServiceWorker(),true,'Agenda disponible hors ligne sous forme de coquille');
    await expect(page.locator('.pwa-notice--offline')).toBeVisible();
    await expect(page.locator('.billing,a[href^="/formateur/facturation"]')).toHaveCount(0);
    await checkNotices(page);
    // A cold navigation to a financial URL must not receive the cached SPA.
    for(const url of [base+'/formateur/facturation?piece=temoin',privateURL]){
      const other=await context.newPage();
      await assert.rejects(other.goto(url),/net::ERR_(?:INTERNET_DISCONNECTED|FAILED)/);
      await other.close();
    }
    await checkCaches();
    assert.deepEqual(unexpected,[]);
    console.log('PASS notifications · hors pilote, aucune demande de permission, souscription push, notification ou pastille sur les parcours testés.');
    console.log('PASS PWA · annonce hors pilote, aucun module financier préchargé, agenda hors ligne et liens privés refusés.');
  }finally{await context.close();}
}

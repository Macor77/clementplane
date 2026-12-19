import assert from 'node:assert/strict';
import {expect} from '@playwright/test';

// Two signed local sessions. Broadcast the SDK's cross-tab event and update
// its storage, without resetting the tab or reloading the application.
export async function testSessions({browser,base,api,gateway,owner,other,operator}){
  assert.equal(base,'http://127.0.0.1:4279');
  assert.equal(api,'http://127.0.0.1:55321');
  assert.equal(gateway.hostname,'127.0.0.1');
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    serviceWorkers:'block',acceptDownloads:true});
  const session=actor=>({access_token:actor.token,refresh_token:'fixture',expires_in:600,
    expires_at:JSON.parse(Buffer.from(actor.token.split('.')[1],'base64url')).exp,token_type:'bearer',
    user:{id:actor.id,email:'session@example.invalid',aud:'authenticated',role:'authenticated'}});
  const key='sb-127-auth-token';
  const page=await context.newPage();
  const problems=[],downloads=[],secondReads=[];
  page.on('download',()=>downloads.push('download'));
  page.on('pageerror',err=>problems.push(err.name));
  const module=page.locator('.billing');
  const marker='Brouillon privé après la veille';
  const input=page.getByLabel('Désignation',{exact:true});
  const rate=page.getByLabel('Prix unitaire HT (€)',{exact:true});
  const exportButton=page.getByRole('button',{name:'Exporter les données de l’entreprise'});
  let waitForGrant,waitForExport,waitForRenewal,secondChecks=0;
  function barrier(){
    let arrive,done;
    const pending=new Promise(resolve=>{arrive=resolve;});
    const resume=new Promise(resolve=>{done=resolve;});
    return {arrive,done,resume,started:()=>Promise.race([pending,new Promise((_,reject)=>{
      const timer=setTimeout(()=>reject(Error('Réponse locale attendue')),8000);
      timer.unref();pending.then(()=>clearTimeout(timer));
    })])};
  }
  async function visibility(value){
    await page.evaluate(value=>{
      if(value==='hidden')Object.defineProperty(document,'visibilityState',{configurable:true,value});
      else delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    },value);
  }
  async function checkPrivacyMask(){
    const hide=page.getByRole('button',{name:'Masquer',exact:true});
    const reveal=page.getByRole('button',{name:'Réafficher',exact:true});
    const hint=page.locator('.bill-privacy-hint');
    const focusWindow=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    const checkDraft=async()=>{
      await expect(rate).toBeVisible();
      await expect(rate).toHaveValue('280');
      await expect(input).toHaveValue(marker);
      await expect(hide).toBeVisible();
      await expect(hide).toHaveAccessibleDescription(/Avant de changer d’onglet ou d’appli/);
    };
    const masked=async()=>{
      await expect(page.locator('[data-pilot-paused]')).toHaveAttribute('inert','');
      await expect(hint).toHaveCount(0);
      await expect(rate).toBeHidden();
      await expect(input).toBeHidden();
    };
    async function checkResume(trigger){
      waitForGrant=barrier();
      await trigger();
      await waitForGrant.started();
      await masked();
      waitForGrant.done();waitForGrant=null;
      await checkDraft();
    }

    // A field blur is normal during editing and must not hide the form.
    await input.focus();
    await rate.focus();
    await expect(rate).toBeFocused();
    await rate.fill('280');
    await checkDraft();
    // Inspect the same event turn, before visibilitychange and without a
    // polling delay. The OS thumbnail itself is outside the browser's view.
    const instant=await rate.evaluate(field=>{
      window.dispatchEvent(new Event('blur'));
      return {page:document.visibilityState,retained:field.isConnected,
        visible:field.checkVisibility({opacityProperty:true,visibilityProperty:true})};
    });
    assert.deepEqual(instant,{page:'visible',retained:true,visible:false});
    await masked();
    await checkResume(focusWindow);

    const offset=await page.evaluate(()=>{window.scrollTo(0,1040);return window.scrollY;});
    assert.ok(offset>200,'Un formulaire assez long pour tester la reprise');
    await expect(hint).not.toBeInViewport();
    await expect(hide).toBeInViewport();
    await hide.click();
    await masked();
    await expect(page.getByRole('status').filter({hasText:'Facturation masquée'})).toBeVisible();
    await visibility('hidden');
    await visibility('visible');
    await focusWindow();
    await expect(reveal).toBeEnabled();
    await masked();
    await checkResume(()=>reveal.click());
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(offset);
    console.log('PASS confidentialité mobile · champs utilisables, perte de focus simulée avant la veille, masque manuel maintenu, saisie et position retrouvées après vérification.');
  }
  async function change(value,event='SIGNED_IN'){
    await page.evaluate(({key,value,event})=>{
      localStorage.setItem(key,JSON.stringify(value));
      const channel=new BroadcastChannel(key);
      channel.postMessage({event,session:value});
      channel.close();
    },{key,value,event});
  }
  const closed=async()=>{
    await expect(page).toHaveURL(base+'/formateur/planning');
    await expect(page.locator('.trainer-app')).toBeVisible();
    await expect(page.locator('.billing,a[href^="/formateur/facturation"]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/TEST-1|Atelier fictif|Brouillon privé/);
  };
  try{
    await context.addInitScript(({key,value})=>{
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(value));
      sessionStorage.setItem('timeforma_active_space','trainer');
    },{key,value:session(owner)});
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===base)return route.continue();
      if(url.origin!==api)return route.abort();
      const h=req.headers(),path=url.pathname.replace(/^\/rest\/v1/,'');
      const actor=h.authorization==='Bearer '+other.token?other:owner;
      if(h['accept-profile']==='billing_api'||h['content-profile']==='billing_api'){
        if(h.authorization!=='Bearer '+actor.token){problems.push('session');return route.abort();}
        const gate=path==='/pilot_access';
        if(actor===other){
          if(gate)secondChecks++;
          else secondReads.push(path);
        }
        // Hold only requests that started after the barrier was armed.
        const hold=gate?waitForGrant:path==='/rpc/export_entity'?waitForExport:null;
        const response=await route.fetch({url:gateway.origin+path+url.search});
        if(!response.ok())problems.push(path+' '+response.status());
        if(gate&&actor===other&&JSON.stringify(await response.json())!=='[]')problems.push('autre compte');
        if(hold){hold.arrive();await hold.resume;}
        return route.fulfill({response});
      }
      if(path==='/auth/v1/token'&&waitForRenewal&&url.searchParams.get('grant_type')==='refresh_token'){
        waitForRenewal.arrive();
        await waitForRenewal.resume;
        return route.fulfill({json:session(owner)});
      }
      let json=[];
      if(path.endsWith('/auth/v1/user'))json=session(actor).user;
      if(path==='/profiles')json={id:actor.id,first_name:actor.name,last_name:'Test',role:'trainer'};
      if(path==='/trainers')json={id:actor.trainer,prenom:actor.name,nom:'Test',statut:'actif'};
      if(path.endsWith('/is_platform_admin'))json=false;
      if(path.includes('/functions/'))json={mode:'disabled',status:'disconnected'};
      return route.fulfill({json});
    });
    await page.goto(base+'/formateur/facturation');
    await expect(module).toContainText('TEST-1');
    const hint=page.locator('.bill-privacy-hint');
    await expect(hint).toBeVisible();
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      assert.ok(await hint.evaluate(el=>{
        const text=document.createRange();text.selectNodeContents(el);
        const button=document.querySelector('.bill-privacy button').getBoundingClientRect();
        return button.right<=innerWidth+1&&[...text.getClientRects()].every(r=>r.right<=button.left||r.bottom<=button.top);
      }),'Aide au masquage et bouton distincts à '+width+' px');
    }
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'Nouvelle facture',exact:true}).click();
    await input.fill(marker);
    await visibility('hidden');
    await expect(module).toBeHidden();
    await expect(page.locator('[data-pilot-paused]')).toHaveAttribute('inert','');
    waitForGrant=barrier();
    await visibility('visible');
    await waitForGrant.started();
    await expect(page.getByText('Vérification de ton accès à la facturation…')).toBeVisible();
    await expect(input).toBeHidden();
    await expect(page.locator('a[href^="/formateur/facturation"]:visible')).toHaveCount(0);
    waitForGrant.done();waitForGrant=null;
    await expect(input).toBeVisible();
    await expect(input).toHaveValue(marker);
    console.log('PASS veille simulée · formulaire masqué pendant le contrôle, saisie retrouvée avec les mêmes droits.');
    await checkPrivacyMask();

    // A shortened local lifetime may deny an otherwise valid signed token.
    await visibility('hidden');
    waitForRenewal=barrier();
    await change({...session(owner),expires_at:Math.floor(Date.now()/1000)-1},'TOKEN_REFRESHED');
    await expect(module).toHaveCount(0);
    await visibility('visible');
    await waitForRenewal.started();
    await closed();
    waitForRenewal.done();waitForRenewal=null;
    await expect(page.locator('.tn-bottom a[href="/formateur/facturation"]')).toBeVisible();
    // If rights were withdrawn while masked, an explicit reveal still
    // needs a fresh grant. Keep the local seat revoked through the redirect.
    await page.goto(base+'/formateur/facturation');
    await expect(module).toContainText('TEST-1');
    await page.getByRole('button',{name:'Masquer',exact:true}).click();
    await expect(module).toBeHidden();
    await operator('FIXTURE_PILOT_OFF');
    await page.getByRole('button',{name:'Réafficher',exact:true}).click();
    await closed();
    await operator('FIXTURE_PILOT_ON');
    console.log('PASS réaffichage · aucune facture restituée après retrait du droit en recette.');
    // A real history entry must not re-open the old user's financial page.
    await page.goto(base+'/formateur/facturation');
    await expect(module).toContainText('TEST-1');
    await page.goto(base+'/formateur/facturation/parametres');
    await expect(exportButton).toBeVisible();
    waitForExport=barrier();
    const cancellation=()=>page.waitForEvent('requestfailed',{predicate:r=>r.url().endsWith('/rpc/export_entity'),timeout:8000});
    await exportButton.click();
    await waitForExport.started();
    const maskedExport=cancellation();
    await page.getByRole('button',{name:'Masquer',exact:true}).click();
    await maskedExport;
    waitForExport.done();waitForExport=null;
    await page.getByRole('button',{name:'Réafficher',exact:true}).click();
    await expect(exportButton).toBeVisible();
    assert.deepEqual(downloads,[]);
    waitForExport=barrier();
    await exportButton.click();
    await waitForExport.started();
    const cancelled=cancellation();
    await change(session(other));
    await Promise.all([closed(),cancelled]);
    await expect.poll(()=>secondChecks).toBeGreaterThan(0);
    waitForExport.done();waitForExport=null;
    const historyChecks=secondChecks;
    await page.goBack();
    await closed();
    await expect.poll(()=>secondChecks).toBeGreaterThan(historyChecks);
    const before=secondChecks;
    await page.goto(base+'/formateur/facturation/clients?piece=temoin');
    await closed();
    await expect.poll(()=>secondChecks).toBeGreaterThan(before);
  }finally{
    waitForGrant?.done();waitForExport?.done();waitForRenewal?.done();
    // A redirect to the agenda may still be reading the new account's
    // grant. Finish its route handler before disposing its APIResponse.
    try{await context.unrouteAll({behavior:'wait'});}
    finally{await context.close();}
  }
  assert.deepEqual(secondReads,[]);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(problems,[]);
  console.log('PASS sessions mobiles · expiration, renouvellement, export interrompu au changement de compte, historique et lien direct refusés au compte hors pilote sans lecture financière.');
}

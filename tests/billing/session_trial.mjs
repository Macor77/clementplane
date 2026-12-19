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
  const problems=[],downloads=[],secondReads=[],exportCalls=[];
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
  async function noManualStep(){
    await expect(page.locator('.bill-privacy,.bill-privacy-hint,.bill-covered')).toHaveCount(0);
    await expect(page.getByRole('button',{name:/^(Masquer|Réafficher)$/i})).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Facturation masquée|Avant de changer d’onglet ou d’appli/);
  }
  async function checkAutomaticResume(){
    const checkDraft=async()=>{
      await expect(rate).toBeVisible();
      await expect(rate).toHaveValue('280');
      await expect(input).toHaveValue(marker);
      await expect(page.locator('[data-pilot-paused]')).toHaveCount(0);
      await noManualStep();
    };
    // Moving between fields or losing window focus while still visible
    // must not interrupt editing or force an extra action.
    await input.focus();
    await rate.focus();
    await expect(rate).toBeFocused();
    await rate.fill('280');
    await checkDraft();
    const instant=await rate.evaluate(field=>{
      window.dispatchEvent(new Event('blur'));
      return {page:document.visibilityState,retained:field.isConnected,
        visible:field.checkVisibility({opacityProperty:true,visibilityProperty:true})};
    });
    assert.deepEqual(instant,{page:'visible',retained:true,visible:true});
    await checkDraft();

    const offset=await page.evaluate(()=>{window.scrollTo(0,1040);return window.scrollY;});
    assert.ok(offset>200,'Un formulaire assez long pour tester la reprise');
    await visibility('hidden');
    await expect(rate).toBeHidden();
    waitForGrant=barrier();
    await visibility('visible');
    await waitForGrant.started();
    await expect(page.locator('[data-pilot-paused]')).toHaveAttribute('inert','');
    await expect(rate).toBeHidden();
    await expect(input).toBeHidden();
    await noManualStep();
    waitForGrant.done();waitForGrant=null;
    await checkDraft();
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(offset);
    console.log('PASS reprise automatique · aucun bouton de masquage, fenêtre inactive sans interruption, saisie et position retrouvées après vérification.');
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
  async function interruptExport(interrupt){
    // Each intentional click starts a new export. Hold only its first
    // nonempty page and match the cancellation to that exact request.
    const hold=barrier();
    waitForExport=hold;
    try{
      await exportButton.click();
      await hold.started();
      const cancelled=page.waitForEvent('requestfailed',{predicate:req=>req===hold.request,timeout:8000});
      await Promise.all([cancelled,interrupt()]);
    }finally{
      hold.done();waitForExport=null;
    }
  }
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
        if(actor===other&&!gate)secondReads.push(path);
        // Hold only requests that started after the barrier was armed.
        let hold=gate?waitForGrant:null;
        if(path.startsWith('/rpc/export_')){
          const items=path==='/rpc/export_page'?req.postDataJSON()?.p_items:null;
          const nonempty=Array.isArray(items)&&items.length>0;
          // A second page, a final check with p_items=[] or a legacy
          // export after interruption must all fail the trace assertion.
          exportCalls.push(nonempty?'items':path);
          if(nonempty&&actor===owner&&waitForExport&&!waitForExport.request){
            hold=waitForExport;
            hold.request=req;
          }
        }
        const response=await route.fetch({url:gateway.origin+path+url.search});
        if(!response.ok())problems.push(path+' '+response.status());
        if(gate&&actor===other&&JSON.stringify(await response.json())!=='[]')problems.push('autre compte');
        if(hold){hold.arrive();await hold.resume;}
        await route.fulfill({response});
        // Only count a completed grant check, including the redirect to
        // the agenda. A request still in flight cannot validate access.
        if(actor===other&&gate)secondChecks++;
        return;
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
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      await expect(module).toBeVisible();
      await expect(page.getByRole('button',{name:'Nouvelle facture',exact:true})).toBeVisible();
      await noManualStep();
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
    await checkAutomaticResume();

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
    // Keep the seat revoked while returning from the background and
    // through the subsequent redirect to the agenda.
    await page.goto(base+'/formateur/facturation');
    await expect(module).toContainText('TEST-1');
    await visibility('hidden');
    await expect(module).toBeHidden();
    await operator('FIXTURE_PILOT_OFF');
    waitForGrant=barrier();
    await visibility('visible');
    await waitForGrant.started();
    await expect(module).toBeHidden();
    await noManualStep();
    waitForGrant.done();waitForGrant=null;
    await closed();
    await operator('FIXTURE_PILOT_ON');
    console.log('PASS réaffichage · aucune facture restituée après retrait du droit en arrière-plan.');
    // A real history entry must not re-open the old user's financial page.
    await page.goto(base+'/formateur/facturation');
    await expect(module).toContainText('TEST-1');
    await page.goto(base+'/formateur/facturation/parametres');
    await expect(exportButton).toBeVisible();
    const exportPanel=page.getByRole('region',{name:'Export de l’entreprise'});
    await interruptExport(async()=>{
      await expect(exportButton).toBeDisabled();
      await expect(exportPanel.getByRole('progressbar')).toBeVisible();
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:844});
        assert.ok(await exportPanel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'export '+width);
      }
      await page.setViewportSize({width:390,height:844});
      await exportPanel.getByRole('button',{name:'Annuler l’export'}).click();
    });
    await expect(exportPanel).toContainText('Export annulé.');
    await expect(exportButton).toBeEnabled();
    assert.deepEqual(exportCalls.splice(0),['/rpc/export_begin','items']);
    assert.deepEqual(downloads,[]);
    console.log('PASS annulation volontaire de l’export · quatre largeurs, aucun fichier partiel.');
    await interruptExport(()=>visibility('hidden'));
    await expect(exportButton).toBeHidden();
    await visibility('visible');
    await expect(exportButton).toBeVisible();
    await expect(exportButton).toBeEnabled();
    await noManualStep();
    assert.deepEqual(exportCalls,['/rpc/export_begin','items']);
    assert.deepEqual(downloads,[]);
    await interruptExport(async()=>{
      await change(session(other));
      await closed();
      await expect.poll(()=>secondChecks).toBeGreaterThan(0);
    });
    const historyChecks=secondChecks;
    await page.goBack();
    await closed();
    await expect.poll(()=>secondChecks).toBeGreaterThan(historyChecks);
    const before=secondChecks;
    await page.goto(base+'/formateur/facturation/clients?piece=temoin');
    await closed();
    await expect.poll(()=>secondChecks).toBeGreaterThan(before);
    // Let the final agenda navigation and its own access check finish.
    await page.waitForLoadState('networkidle',{timeout:8000});
  }finally{
    waitForGrant?.done();waitForRenewal?.done();
    // A redirect to the agenda may still be reading the new account's
    // grant. Finish its route handler before disposing its APIResponse.
    try{await context.unrouteAll({behavior:'wait'});}
    finally{await context.close();}
  }
  assert.deepEqual(secondReads,[]);
  assert.deepEqual(exportCalls,['/rpc/export_begin','items','/rpc/export_begin','items']);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(problems,[]);
  console.log('PASS export mobile · première page interrompue en veille puis au changement de compte, sans lot supplémentaire ni téléchargement.');
  console.log('PASS sessions mobiles · expiration, renouvellement, export interrompu au changement de compte, historique et lien direct refusés au compte hors pilote sans lecture financière.');
}

import {setTestSession} from '../seed_session.mjs';
import {sessionMatches} from '../session_store.mjs';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {preview} from 'vite';
const gateway=new URL(process.env.GATEWAY);
assert.equal(gateway.hostname,'127.0.0.1');
assert.equal(gateway.protocol,'http:');
const server=await preview({configFile:false,build:{outDir:process.env.SITE},
  preview:{host:'127.0.0.1',port:0,cors:false}});
const base='http://127.0.0.1:'+server.httpServer.address().port;
const api='http://127.0.0.1:55321';
let browser,page;
try {
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
  for(const width of [1440,390])for(const [index,actor] of JSON.parse(process.env.ACTORS).entries()){
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width,height:width===390?844:940}});
    const user={id:actor.id,email:'test@example.invalid',aud:'authenticated',role:'authenticated'};
    const errors=[];
    let loggedOut=false;
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin===base)return route.continue();
      if(u.hostname==='fonts.googleapis.com')return route.abort();
      if(u.origin!==api){errors.push('external');return route.abort();}
      if(u.pathname==='/auth/v1/user')return route.fulfill({json:user});
      if(u.pathname==='/auth/v1/logout'){loggedOut=true;return route.fulfill({status:204});}
      if(u.pathname.startsWith('/functions/'))return route.fulfill({json:{mode:'disabled',status:'disconnected'}});
      if(!u.pathname.startsWith('/rest/v1/')){errors.push(u.pathname);return route.abort();}
      const path=u.pathname.slice('/rest/v1'.length);
      const headers=req.headers();
      const scope=req.method()==='GET'?'accept-profile':'content-profile';
      headers[scope]??='public';
      const response=await route.fetch({url:gateway.origin+path+u.search,headers,maxRedirects:0});
      if(!response.ok())errors.push([response.status(),path]);
      return route.fulfill({response});
    });
    page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',err=>errors.push(err.name));
    await page.goto(base);
    await page.evaluate(setTestSession,{value:{access_token:actor.token,refresh_token:'fixture',expires_in:120,
      expires_at:Math.floor(Date.now()/1000)+120,token_type:'bearer',user}});
    await page.evaluate(()=>sessionStorage.setItem('timeforma_active_space','trainer'));
    assert.equal(await page.evaluate(sessionMatches,user.email),true);
    await page.goto(base+'/formateur/facturation/parametres');
    const series=page.getByRole('region',{name:'Numérotation des factures'});
    await expect(series).toContainText(index?'QA-0001':'QA-0002');
    await page.goto(base+'/formateur/facturation');
    await expect(page.locator('.billing')).toBeVisible();
    if(index){
      await expect(page.locator('.billing')).toContainText('Aucune facture pour cet émetteur.');
      await expect(page.locator('.billing')).not.toContainText(/QA-0001|Organisme fictif|Formation SST/);
    }else{
      await page.getByRole('button',{name:/Suivi · QA-0001/}).click();
      await page.getByRole('button',{name:'Voir la facture et le PDF'}).click();
      const paper=page.locator('.bill-paper');
      for(const text of ['QA-0001','Formation SST','Atelier incendie','480,00'])await expect(paper).toContainText(text);
      await expect(paper).not.toContainText('PRIVATE_FIXTURE_ONLY');
    }
    if(width===390){
      await page.getByRole('navigation',{name:'Navigation mobile formateur'}).getByRole('link',{name:'Profil'}).click();
      await page.getByRole('navigation',{name:'Rubriques Mon profil'}).getByRole('link',{name:'Paramètres'}).click();
    }
    await page.getByRole('button',{name:'Se déconnecter'}).first().click();
    await expect.poll(()=>loggedOut).toBe(true);
    await expect(page.locator('.billing')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Se connecter',exact:true})).toBeVisible();
    assert.equal(await page.evaluate(sessionMatches,null),true);
    await expect(page.locator('body')).not.toContainText(/QA-0001|Organisme fictif|Formation SST/);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS Chromium '+width+' · '+(index?'confrère isolé':'facture et deux prestations')+' et déconnexion.');
  }
} finally{
  await browser?.close();
  await server.close();
}

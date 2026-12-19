import {buildPhone} from './build.mjs';
import {expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

export async function testPhone(browser){
  const html=await buildPhone();
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844},
    locale:'fr-FR',serviceWorkers:'block'});
  const dir=await mkdtemp(join(tmpdir(),'cp-telephone-'));
  const file=join(dir,'Clementplane-Test-Mobile.html');
  const url=pathToFileURL(file).href,unexpected=[];
  try{
    await writeFile(file,html,{flag:'wx'});
    const page=await context.newPage();
    page.on('pageerror',err=>unexpected.push(err.name));
    page.on('download',()=>unexpected.push('download'));
    await context.route('**/*',r=>{
      if(r.request().url()===url)return r.continue();
      unexpected.push(r.request().resourceType());return r.abort();
    });
    const button=name=>page.getByRole('button',{name,exact:true});
    const rate=page.getByLabel('Tarif de la journée');
    const activate=value=>page.evaluate(value=>{
      if(value==='hidden')Object.defineProperty(document,'visibilityState',{configurable:true,value});
      else delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    },value);
    const sizes=async()=>{
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:844});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'débordement '+width);
      }
      await page.setViewportSize({width:390,height:844});
    };
    await page.goto(url);
    await expect(rate).toHaveValue('240');
    await sizes();
    await rate.selectOption('280');
    await activate('hidden');
    await expect(rate).toBeHidden();
    await expect(page.locator('[data-pilot-paused]')).toHaveAttribute('inert','');
    await activate('visible');
    await expect(page.getByText('Saisie masquée puis retrouvée.')).toBeVisible();
    await expect(rate).toHaveValue('280');
    await sizes();
    // An emulator cannot attest to the native task switcher image.
    await button('Impossible à voir').click();
    await button('Faire expirer la session').click();
    await expect(page.getByText('Brouillon fermé à l’expiration.')).toBeVisible({timeout:8000});
    await expect(page.locator('[data-draft]')).toHaveCount(0);
    await button('Continuer').click();
    await button('Tester le changement de compte').click();
    await expect(page.getByText('Export bloqué. Lou ne voit pas la facture.')).toBeVisible();
    await expect(page.locator('[data-draft]')).toHaveCount(0);
    await button('Voir le bilan').click();
    const text=page.getByLabel('Bilan à copier');
    await expect(text).toHaveValue(/Aperçu du téléphone — Non observé/);
    assert.equal((await text.inputValue()).match(/Vérifié/g)?.length,3);
    await expect(page.locator('textarea')).not.toHaveValue(/Camille|Lou|280/);
    await sizes();
    await button('Recommencer').click();
    await expect(rate).toHaveValue('240');
    for(let i=0;i<3;i++)await button('Passer cette étape').click();
    assert.equal((await text.inputValue()).match(/Non testé/g)?.length,3);
    await page.reload();
    await expect(rate).toHaveValue('240');
    await expect(text).toHaveCount(0);
    assert.deepEqual(unexpected,[]);
    console.log('PASS fichier téléphone · veille simulée, expiration, changement de compte, étapes ignorées et rechargement. Aucun envoi. SHA-256 '+createHash('sha256').update(html).digest('hex'));
  }finally{await context.close();await rm(dir,{recursive:true,force:true});}
}

// A browser can check its own DOM. The OS thumbnail is recorded only from the
// user's observation, even if blur happens before visibilitychange.
export async function testThumbnail(browser){
  const html=await buildPhone('thumbnail');
  const dir=await mkdtemp(join(tmpdir(),'cp-thumbnail-'));
  const file=join(dir,'Clementplane-Miniature-V2.html');
  const url=pathToFileURL(file).href,unexpected=[];
  const context=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:360,height:720},
    locale:'fr-FR',serviceWorkers:'block'});
  try{
    await writeFile(file,html,{flag:'wx'});
    const page=await context.newPage();
    await context.route('**/*',r=>{
      if(r.request().url()===url)return r.continue();
      unexpected.push(r.request().resourceType());return r.abort();
    });
    page.on('pageerror',e=>unexpected.push(e.name));
    page.on('download',()=>unexpected.push('download'));
    const button=name=>page.getByRole('button',{name,exact:true});
    const price=page.locator('[data-price]');
    const view=page.locator('pre');
    const event=type=>page.evaluate(type=>window.dispatchEvent(new Event(type)),type);
    const sizes=async()=>{
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:760});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'débordement '+width);
      }
    };
    await page.goto(url);
    await expect(price).toBeVisible();
    await sizes();
    await expect(button('Masquer')).toHaveCount(0);
    // A native preview within the document and printing should not look
    // like leaving the window. A later real visibilitychange still wins.
    await event('beforeprint');await event('blur');
    await expect(price).toBeVisible();
    await event('afterprint');
    await page.evaluate(()=>{
      const frame=document.createElement('iframe');
      frame.title='Aperçu de test';document.body.append(frame);frame.focus();
      window.dispatchEvent(new Event('blur'));
    });
    await expect(price).toBeVisible();
    await page.evaluate(()=>document.querySelector('iframe').remove());
    // Start the actual thumbnail exercise with a clean event history.
    await page.reload();
    await expect(price).toBeVisible();
    await event('blur');
    await expect(price).toBeHidden();
    // An online event must not lift the early mask.
    await event('online');
    await page.waitForTimeout(550);
    await expect(price).toBeHidden();
    await event('focus');
    await button('Tarif visible').click();
    await expect(price).toContainText('390');
    await button('Masquer').click();
    await expect(price).toBeHidden();
    assert.doesNotMatch(await page.locator('body').innerText(),/280|390|Formation SST/);
    await event('blur');await event('focus');
    await expect(button('Réafficher')).toBeEnabled();
    await expect(price).toBeHidden();
    await sizes();
    await button('Tarif masqué').click();
    await expect(view).toContainText('Automatique — Tarif visible');
    await expect(view).toContainText('Manuel — Tarif masqué');
    assert.equal(((await view.innerText()).match(/Fenêtre inactive · page masquée/g)||[]).length,2);
    await sizes();
    await button('Recommencer').click();
    await button('J’ai regardé la miniature').click();
    await button('Impossible à vérifier').click();
    await button('Masquer').click();
    await button('Réafficher').click();
    await expect(price).toBeVisible();
    await button('Masquer').click();
    await button('J’ai regardé la miniature').click();
    await button('Tarif visible').click();
    await expect(view).toContainText('Automatique — Impossible à vérifier');
    await expect(view).toContainText('Manuel — Tarif visible');
    await expect(view).toContainText('Aucun signal détecté');
    await expect(page.getByText(/La miniature montre encore/)).toBeVisible();
    assert.deepEqual(unexpected,[]);
    console.log('PASS miniature V2 · masquage avant arrière-plan, manuel persistant et réponses distinctes de la mesure de la page. SHA-256 '+createHash('sha256').update(html).digest('hex'));
  }finally{await context.close();await rm(dir,{recursive:true,force:true});}
}

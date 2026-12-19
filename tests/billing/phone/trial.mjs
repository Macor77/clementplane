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

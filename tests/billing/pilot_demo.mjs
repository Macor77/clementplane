/** Build a self-contained, fictitious walkthrough. It is never imported by the application. */
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {superPdpHelp} from '../../src/billing/superPdpHelp.js';

export async function buildDemo(){
  const logo=await readFile(new URL('../../public/brand/clementplane-logo-light.svg',import.meta.url));
  const html=await readFile(new URL('./pilot_demo.html',import.meta.url),'utf8');
  const article=await readFile(new URL('../../src/billing/einvoiceArticle.html',import.meta.url),'utf8');
  const css=await readFile(new URL('../../src/billing/einvoiceArticle.css',import.meta.url),'utf8');
  assert.doesNotMatch(article,/<(?:script|iframe|form|object|style|embed)|\son\w+=|javascript:/i);
  assert.equal(html.split('LOGOHERE').length,2);
  assert.equal(html.split('SUPER_PDP_HELP_DATA').length,2);
  return html.replace('LOGOHERE','data:image/svg+xml;base64,'+logo.toString('base64'))
    .replace('ARTICLE_CONTENT',()=>article).replace('/* ARTICLE_STYLE */',()=>css)
    .replace('SUPER_PDP_HELP_DATA',()=>JSON.stringify(superPdpHelp).replaceAll('<','\\u003c'));
}

export async function testDemo(browser){
  const html=await buildDemo();
  const context=await browser.newContext({locale:'fr-FR',offline:true,serviceWorkers:'block'});
  const page=await context.newPage();
  const problems=[];
  page.on('pageerror',err=>problems.push(err.name+' '+err.message));
  page.on('request',req=>problems.push('Requête imprévue '+req.resourceType()));
  page.setDefaultTimeout(3000);
  const go=key=>page.locator('[data-act="'+key+'"]').first().click();
  const body=async text=>{
    const rendered=(await page.locator('body').innerText()).replace(/[\u00a0\u202f]/g,' ');
    assert.ok(rendered.includes(text),text+' · '+rendered.slice(-450));
  };
  async function widths(name){
    for(const width of [320,390,768,1024,1440]){
      await page.setViewportSize({width,height:860});
      const fits=await page.evaluate(()=>{
        const modal=document.querySelector('dialog[open]');
        const nav=document.querySelector('#nav');
        return document.documentElement.scrollWidth<=innerWidth && nav.scrollWidth<=nav.clientWidth+1 &&
          (!modal||modal.scrollWidth<=modal.clientWidth+1);
      });
      assert.ok(fits,name+' · '+width+' px');
    }
    await page.setViewportSize({width:390,height:844});
  }
  async function checkHelp(){
    const button=page.getByRole('button',{name:'Aide · Relier mon entreprise à SUPER PDP'});
    const panel=page.locator('#connection-guide');
    assert.equal(await button.getAttribute('aria-expanded'),'false');
    await button.press('Enter');
    assert.equal(await button.getAttribute('aria-expanded'),'true');
    assert.ok(await panel.isVisible());
    await body('Une page SUPER PDP s’ouvrira');
    await body('automatiquement dans Clementplane');
    await body('aucune clé API à copier');
    await widths('aide au rattachement');
    await button.click();
    assert.ok(await panel.isHidden());
    assert.equal(await button.getAttribute('aria-expanded'),'false');
  }
  async function checkDirectory(pilot){
    await page.getByRole('button',{name:'Mes OF',exact:true}).click();
    await body('Mes contacts');
    await body('4 organismes');
    await widths('Mes OF');
    await page.fill('#org-query','introuvable');
    await body('Aucun résultat');
    await page.fill('#org-query','academie');
    assert.equal(await page.locator('.org-card:visible').count(),1);
    await go('contact:0');
    await body('Nina Dupont');
    await body('Formation SST');
    await widths('fiche OF');
    if(!pilot)assert.doesNotMatch(await page.locator('body').innerText(),/factur|SUPER PDP/i);
    await go('close');
    await page.fill('#org-query','Léa');
    assert.equal(await page.locator('.org-card:visible').count(),1);
    await body('Campus du Parc');
  }
  try{
    await page.setContent(html);
    assert.deepEqual(problems,[]);
    assert.ok(await page.locator('aside img').evaluate(img=>img.naturalWidth>0));
    await widths('accueil');await checkHelp();
    await go('learn');await body('Le trajet de la facture');await widths('FAQ');
    await page.locator('.fe-quiz summary').first().press('Enter');
    await body('Les plateformes agréées communiquent');
    await widths('FAQ dépliée');
    await go('connect');await body('Comment transmettre mes factures ?');
    await go('learn');await go('faq');await body('Questions fréquentes');
    await go('profile');await page.getByRole('dialog').getByRole('button',{name:'Paramètres',exact:true}).click();
    await go('faq');await go('learn');await body('Le cas de Camille');
    await go('connect');await go('manualList');await go('detail:0');
    await go('manual');await go('reserve');await go('markManual');
    await page.fill('#deposit-ref','TEST-123');await go('confirmManual');await body('Dépôt manuel déclaré');
    await checkDirectory(true);
    await go('billing');await go('connect');await widths('connexion');await checkHelp();
    await go('begin');await widths('accord');await go('wrong');await body('bloqué');
    await go('begin');await go('no');await body('annulée');await go('begin');await go('allow');
    await body('Reliée en simulation');await go('billing');await go('detail:0');await body('TEST-123');
    assert.equal(await page.locator('[data-act="deliver"]').count(),0);
    await go('billing');await go('new');await widths('brouillon');
    await go('confirmIssue');await body('300,00 €');await go('deliver');await body('Remise simulée');
    await go('pay');await page.fill('#money','300,01');assert.ok(await page.locator('#apply').isDisabled());
    await page.fill('#money','75');await body('225,00 €');await go('confirmPay');
    await go('pay');await body('180,00 €');await go('confirmPay');await body('180,00 €');await widths('paiement');
    await go('undo:0');await body('255,00 €');await go('confirmUndo:0');await body('255,00 €');
    await go('undo:1');await go('confirmUndo:1');await body('300,00 €');await go('credit');await go('confirmCredit');
    await body('Avoir intégral');await go('billing');await go('connect');await go('remove');await go('unlink');await body('retiré');
    await page.selectOption('#profile','1');await checkDirectory(true);await go('billing');await go('connect');await body('Non reliée');
    await go('begin');await go('allow');await go('billing');await go('detail:0');await go('reject');await body('216,01 €');
    await page.selectOption('#profile','2');await widths('hors pilote');
    assert.equal(await page.locator('[data-act="billing"]').count(),0);
    assert.equal(await page.locator('[data-act="help"]').count(),0);
    assert.equal(await page.locator('[data-act="learn"],.fe-guide').count(),0);
    await checkDirectory(false);
    assert.doesNotMatch(await page.locator('body').innerText(),/factur/i);
    await go('missions');assert.doesNotMatch(await page.locator('body').innerText(),/factur/i);
    await go('profile');await go('close');
    await page.selectOption('#profile','0');await go('connect');await body('Non reliée');
    await go('billing');await body('Avoir intégral');
    await go('reset');await go('restart');await body('réinitialisée');
    assert.deepEqual(problems,[]);
    console.log('PASS démo autonome · Mes OF sur trois profils, aide SUPER PDP, cinq largeurs, remise et rejet, paiements et annulations, avoir, aucun réseau. SHA-256 '+createHash('sha256').update(html).digest('hex'));
  }finally{await context.close();}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==3)throw Error('Indiquer un nouveau fichier HTML en sortie.');
  await writeFile(process.argv[2],await buildDemo(),{flag:'wx',mode:0o600});
}

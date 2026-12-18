/** Build a self-contained, fictitious walkthrough. It is never imported by the application. */
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {superPdpHelp,superPdpSubtitle,newCustomerHelp} from '../../src/billing/superPdpHelp.js';

export async function buildDemo(){
  const logo=await readFile(new URL('../../public/brand/clementplane-logo-light.svg',import.meta.url));
  const html=await readFile(new URL('./pilot_demo.html',import.meta.url),'utf8');
  const article=await readFile(new URL('../../src/billing/einvoiceArticle.html',import.meta.url),'utf8');
  const css=await readFile(new URL('../../src/billing/einvoiceArticle.css',import.meta.url),'utf8');
  assert.doesNotMatch(article,/<(?:script|iframe|form|object|style|embed)|\son\w+=|javascript:/i);
  assert.equal(html.split('LOGOHERE').length,2);
  assert.equal(html.split('SUPER_PDP_HELP_DATA').length,2);
  const source=path=>readFile(new URL(path,import.meta.url),'utf8');
  const inline=async(name,path,keys)=>{
    const code=(await source(path)).replace(/^export /gm,'');
    assert.doesNotMatch(code,/^import |<\/script/i);
    return `const ${name}=(()=>{\n${code}\nreturn {${keys}};})();`;
  };
  const tracking=[
    await inline('listTools','../../services/billing/invoice-list.mjs','invoicePeriods,invoiceViews,initialList,invoiceOverview,selectInvoices,issuePeriod'),
    await inline('directoryTools','../../services/billing/recipient-directory.mjs','activeAddresses'),
    await inline('movementTools','../../services/billing/providers/superpdp-movements.mjs','previewMovements'),
    await source('pilot_tracking.js'),
  ].join('\n');
  const trackingStyle=await source('pilot_tracking.css');
  return html.replace('LOGOHERE','data:image/svg+xml;base64,'+logo.toString('base64'))
    .replace('/* TRACKING_CODE */',()=>tracking).replace('/* TRACKING_CSS */',()=>trackingStyle)
    .replace('ARTICLE_CONTENT',()=>article).replace('/* ARTICLE_STYLE */',()=>css)
    .replace('SUPER_PDP_HELP_DATA',()=>JSON.stringify({superPdpHelp,superPdpSubtitle,newCustomerHelp}).replaceAll('<','\\u003c'));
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
    await body('Ajouter un client ne l’inscrit pas chez SUPER PDP');
    assert.equal(await page.locator('.pdp-subtitle').innerText(),'(Plateforme agréée de facturation électronique)');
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
  async function checkNewCustomer(){
    await go('billing');await go('new');await page.selectOption('#client','-1');
    await page.fill('#company','Atelier des Îles');await page.fill('#email','atelier@example.invalid');
    await body('Ton entreprise est déjà reliée');await body('Une adresse fictive trouvée');
    await page.selectOption('#scenario','missing');assert.ok(await page.locator('#apply').isDisabled());
    await go('saveDraft');await go('resume:0');await body('Aucune adresse de réception trouvée');
    await page.selectOption('#scenario','many');assert.ok(await page.locator('#apply').isDisabled());
    await page.selectOption('#service','Service formation');await widths('nouveau destinataire');
    await body('000000010_FORMATION');
    await page.click('#directory-test');await body('Recherche interrompue');
    assert.ok(await page.locator('#apply').isDisabled());
    await widths('coupure de l’annuaire');await page.click('#directory-test');
    assert.equal(await page.inputValue('#service'),'Service formation');
    await body('000000010_FORMATION');assert.ok(await page.locator('#apply').isEnabled());
    await page.fill('#company','Atelier des Îles bis');assert.ok(await page.locator('#apply').isDisabled());
    await page.selectOption('#service','Service formation');await go('confirmIssue');
    await body('À transmettre');await body('Atelier des Îles bis · Service formation');
    assert.ok(await page.locator('[data-act="deliver"]').isVisible());
    await go('billing');await go('new');await page.selectOption('#client',{label:'Atelier des Îles bis'});
    assert.equal(await page.inputValue('#email'),'atelier@example.invalid');
    assert.equal(await page.inputValue('#service'),'');
    assert.ok(await page.locator('#apply').isDisabled());
    await page.selectOption('#service','Service comptable');await page.click('#directory-test');
    assert.ok(await page.locator('#apply').isDisabled());
    await go('saveDraft');await go('resume:3');
    assert.equal(await page.inputValue('#service'),'Service comptable');
    await go('confirmIssue');await body('Atelier des Îles bis · Service comptable');await body('000000010_COMPTA');
    await go('billing');await go('detail:1');await body('Atelier des Îles bis · Service formation');await body('000000010_FORMATION');
    await go('billing');await go('connect');await body('Reliée en simulation');
    await page.selectOption('#profile','1');await go('new');
    assert.doesNotMatch(await page.locator('#client').innerText(),/Atelier des Îles/);
    await go('close');await go('reset');await go('restart');
  }
  async function checkPublicExample(){
    const example='SUPER PDP · exemple public';
    const company='853322915',site='853322915_85332291500010';
    const option=address=>page.locator('#public-addresses input[value="'+address+'"]');
    async function selectExample(){
      await page.selectOption('#client',{label:example});
      assert.equal(await page.locator('#client option').last().innerText(),example);
      assert.equal(await page.locator('#public-addresses input:checked').count(),0);
      assert.ok(await page.locator('#apply').isHidden());
      assert.ok(await page.locator('#apply').isDisabled());
      assert.ok(await page.locator('#email').isHidden());
      await body('Exemple enregistré le 18 décembre 2026');
      await body('SIRET 85332291500010');await body(site);
    }
    await go('new');await selectExample();
    await widths('exemple public hors ligne');
    await option(site).check();await widths('établissement sélectionné');
    // The disabled control is not the final guard.
    await page.evaluate(()=>window.saveInvoice(false));
    assert.ok(await option(site).isChecked());
    await go('saveDraft');await body('Établissement');
    await go('new');await selectExample();
    await option(company).check();await go('saveDraft');
    await go('resume:0');assert.ok(await option(site).isChecked());
    await page.selectOption('#client',{label:'Institut des Deux Services'});
    assert.ok(await page.locator('#public-addresses').isHidden());
    assert.equal(await page.inputValue('#service'),'');
    await page.selectOption('#service','Service formation');
    assert.ok(await page.locator('#apply').isVisible());
    assert.ok(await page.locator('#apply').isEnabled());
    await selectExample();await go('close');
    await go('resume:3');assert.ok(await option(company).isChecked());
    await go('close');await go('reset');await go('restart');
  }
  async function checkFrozenService(){
    await go('new');await page.selectOption('#client',{label:'Institut des Deux Services'});
    assert.equal(await page.inputValue('#service'),'');
    assert.ok(await page.locator('#apply').isDisabled());
    await page.selectOption('#service','Service formation');await go('confirmIssue');
    await body('000000010_FORMATION');await go('disableRoute');
    await body('Transmission bloquée');await body('La facture reste inchangée');
    await widths('adresse inactive après émission');
    for(const action of ['manual','deliver','reject']){
      assert.equal(await page.locator('[data-act="'+action+'"]').count(),0);
    }
    await go('billing');await go('new');await page.selectOption('#client',{label:'Institut des Deux Services'});
    assert.equal(await page.inputValue('#service'),'');
    // isDisabled() follows the enclosing label back to the enabled select.
    // Inspect its individual options and verify the keyboard skips the last.
    assert.deepEqual(await page.locator('#service').evaluate(select=>
      Array.from(select.options,option=>[option.value,option.matches(':disabled')])),
      [['',false],['Service comptable',false],['Service formation',true]]);
    await page.locator('#service').press('End');
    assert.equal(await page.inputValue('#service'),'Service comptable');await body('000000010_COMPTA');
    await go('confirmIssue');await body('Institut des Deux Services · Service comptable');
    await go('billing');await go('detail:1');await body('Transmission bloquée');
    await go('restoreRoute');await body('000000010_FORMATION');await go('deliver');await body('Remise simulée');
    assert.equal(await page.locator('[data-act="disableRoute"]').count(),0);
    await go('reset');await go('restart');
  }
  async function checkMissionDrafts(){
    const fillDraft=async(name,email,service,ref)=>{
      await page.selectOption('#client','-1');await page.fill('#company',name);
      await page.fill('#email',email);await page.selectOption('#scenario','many');
      await page.selectOption('#service',service);await page.fill('#reference',ref);
      await page.click('#directory-test');await body('Recherche interrompue');
      assert.ok(await page.locator('#apply').isDisabled());
      await go('saveDraft');
    };
    const verifyDraft=async(job,name,email,service,ref)=>{
      for(const [id,value] of Object.entries({choosejob:job,company:name,email,service,reference:ref})){
        assert.equal(await page.inputValue('#'+id),value);
      }
      assert.ok(await page.locator('#choosejob').isDisabled());
      assert.ok(await page.locator('#apply').isEnabled());
    };
    const sst=['Pins & Cie','pins@example.invalid','Service formation','BC-SST'];
    const dae=['Atelier du Lac','lac@example.invalid','Service comptable','BC-DAE'];
    await go('missions');await go('issue:3');await fillDraft(...dae);
    await go('missions');
    assert.ok(await page.locator('[data-act="issue:0"]').isVisible());
    assert.equal(await page.locator('[data-act^="resume:"]').count(),1);
    await go('billing');await go('new');
    assert.equal(await page.locator('#choosejob option').count(),1);
    assert.equal(await page.inputValue('#choosejob'),'0');
    await fillDraft(...sst);
    await widths('deux brouillons distincts');
    assert.equal(await page.locator('[data-act^="resume:"]').count(),2);
    assert.equal(await page.locator('[data-act="new"]').count(),0);
    await page.selectOption('#profile','1');
    assert.equal(await page.locator('[data-act^="resume:"]').count(),0);
    await page.selectOption('#profile','0');
    await go('resume:0');await verifyDraft('0',...sst);
    await page.selectOption('#client','1');assert.ok(await page.locator('#recipient').isHidden());
    assert.equal(await page.inputValue('#email'),'mehdi@lilas.example.invalid');
    await page.selectOption('#client','-1');await page.selectOption('#scenario','many');
    assert.equal(await page.inputValue('#service'),'');assert.ok(await page.locator('#apply').isDisabled());
    await go('close');await go('missions');await widths('brouillons par mission');
    await go('resume:3');await verifyDraft('3',...dae);await body('000000010_COMPTA');await go('close');
    await go('discard:3');await body('Supprimer ce brouillon ?');await go('close');
    await go('discard:0');await go('confirmDiscard:0');
    assert.ok(await page.locator('[data-act="issue:0"]').isVisible());
    await go('billing');await go('resume:3');await verifyDraft('3',...dae);await go('close');
    await go('issue:0');await fillDraft(...sst);
    await go('resume:3');await go('confirmIssue');await body('Atelier du Lac · Service comptable');
    await go('billing');assert.equal(await page.locator('[data-act^="resume:"]').count(),1);
    await go('resume:0');await verifyDraft('0',...sst);await body('000000010_FORMATION');
    await go('confirmIssue');await body('Pins & Cie · Service formation');
    await go('billing');assert.equal(await page.locator('[data-act^="resume:"]').count(),0);
    await go('reset');await go('restart');
  }
  async function checkTracking(){
    await body('1 236,00 €');await body('516,00 €');
    const period='[data-filter="period"]',search='[data-filter="search"]';
    await page.selectOption(period,'month');await body('1 020,00 €');
    await page.selectOption(period,'custom');await body('Renseigne les deux dates');
    await page.fill('[data-filter="from"]','2026-12-10');
    await page.fill('[data-filter="to"]','2026-12-09');await body('postérieure');
    await page.fill('[data-filter="to"]','2026-12-10');await widths('dates de suivi');
    assert.equal(await page.locator('.entry').count(),1);
    await body('DEMO-002');await go('clearFilters');
    await go('view:case');await body('Litige commercial');
    assert.equal(await page.locator('.entry').count(),1);
    await go('clearFilters');await page.fill(search,'lilas bc-240');
    assert.equal(await page.locator('.entry').count(),1);
    await go('follow:0');await body('Suivi de la facture');await go('remind');await widths('relance');
    await body('Aucun e-mail');await go('sendMock');await body('Dernière relance simulée');
    await go('openCase');await page.selectOption('#kind','Sauvegarde');await widths('procédure');
    await page.fill('#agent','Mandataire fictif');await page.fill('#claimed','300');
    await go('startCase');await body('Les relances sont suspendues');
    assert.equal(await page.locator('[data-act="remind"]').count(),0);
    await go('note');await page.fill('#note','<i>Appel du client</i>');await go('saveNote');
    await body('<i>Appel du client</i>');await go('proof');await widths('justificatif');
    await page.setInputFiles('#file',{name:'exemple.html',mimeType:'text/html',buffer:Buffer.from('test')});
    await go('saveProof');await body('Choisis un PDF');
    await page.setInputFiles('#file',{name:'exemple.png',mimeType:'image/png',buffer:await page.screenshot()});
    await go('saveProof');await body('exemple.png');await widths('historique');
    await go('endCase');await body('Le solde restera de 300,00 €');
    await page.fill('#note','Accord trouvé');await go('finish');await body('Accord trouvé');
    await body('Relancer le client');await go('billing');await go('clearFilters');
    await go('new');await page.selectOption('#client','-1');await page.fill('#company','Client de test');
    await page.fill('#email','test@example.invalid');await page.fill('#quantity','2');await page.selectOption('#vat','0');
    assert.ok(await page.locator('#choosejob').isDisabled());
    await go('saveDraft');await body('Client de test · 500,00 €');await go('resume:0');
    assert.equal(await page.inputValue('#company'),'Client de test');
    await go('close');await go('discard:0');await go('confirmDiscard:0');
    assert.equal(await page.locator('[data-act^="resume:"]').count(),0);
    await go('reset');await go('restart');
    assert.deepEqual(problems,[]);
  }
  try{
    await page.setContent(html);
    assert.deepEqual(problems,[]);
    assert.ok(await page.locator('aside img').evaluate(img=>img.naturalWidth>0));
    await widths('accueil');await checkHelp();await checkTracking();await checkMissionDrafts();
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
    await page.fill('#payment-day','2026-12-19');await page.fill('#money','75');
    await go('confirmPay');assert.ok(await page.locator('dialog').isVisible());
    await page.fill('#payment-day','2026-12-18');await page.fill('#payment-ref','FICTIF-1');await body('225,00 €');await go('confirmPay');
    await go('pay');await body('180,00 €');await go('confirmPay');await body('180,00 €');await widths('paiement');await body('FICTIF-1');await body('Net simulé · 120,00 €');
    await go('undo:0');await body('255,00 €');await go('confirmUndo:0');await body('−75,00 €');await body('Net simulé · 45,00 €');await body('255,00 €');
    await go('undo:1');await go('confirmUndo:1');await body('Net simulé · 0,00 €');await body('300,00 €');await go('credit');await go('confirmCredit');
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
    await checkPublicExample();
    await go('connect');await go('begin');await go('allow');await go('billing');await checkFrozenService();
    await go('connect');await go('begin');await go('allow');await checkNewCustomer();
    assert.deepEqual(problems,[]);
    console.log('PASS démo autonome · exemple public hors ligne limité aux brouillons, désactivation sans substitution et reprise après coupure, Mes OF, trois profils, cinq largeurs, filtres, brouillons par mission, relance, litige, justificatif, remise, rejet, mouvements et avoir, aucun réseau. SHA-256 '+createHash('sha256').update(html).digest('hex'));
  }finally{await context.close();}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(process.argv.length!==3)throw Error('Indiquer un nouveau fichier HTML en sortie.');
  await writeFile(process.argv[2],await buildDemo(),{flag:'wx',mode:0o600});
}

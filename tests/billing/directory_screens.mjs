import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {directoryPath} from '../../services/billing/directory-http.mjs';
import {directoryExampleNumber as number} from '../../services/billing/directory-view.mjs';

export async function testDirectoryScreens({page,base,entity,customer,financialReads,live}){
  const before=financialReads.length,initialViewport=page.viewportSize();
  const panel=page.getByRole('region',{name:'Annuaire de l’exemple public'});
  const search=panel.getByRole('button',{name:live?'Consulter l’annuaire en ligne':'Consulter les adresses de l’exemple'});
  const button=name=>page.getByRole('button',{name,exact:true});
  const issue=button('Vérifier avant émission'),save=button('Enregistrer le brouillon');
  const route=base+directoryPath;
  const reads=[];
  const onRequest=req=>{if(req.url()===route)reads.push(req)};
  page.on('request',onRequest);
  const check=async()=>{
    // Live and replay runs use distinct labels, with no silent fallback.
    await expect(search).toBeEnabled();
    await expect(panel).toContainText(live?'Lecture en ligne':'Exemple enregistré le 18 décembre 2026');
    const pending=page.waitForResponse(r=>r.url()===route);
    await search.click();
    const response=await pending;
    assert.equal(response.status(),200);
    assert.equal(response.headers()['cache-control'],'private, no-store');
    const payload=await response.json();
    assert.equal(payload.source,live?'public':'recorded');
    assert.equal(payload.customer,customer);
    assert.equal(payload.entity,entity);
    assert.equal(payload.siren,number);
    assert.ok(payload.addresses.length>0);
    assert.deepEqual(Object.keys(payload).sort(),['addresses','customer','entity','revision','siren','source','state']);
    assert.deepEqual(response.request().postDataJSON(),{entity,customer,revision:payload.revision});
    await expect(panel).toContainText('active');
    return payload.addresses;
  };
  async function widths(){
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1),
        'lecture annuaire '+width);
    }
    await page.setViewportSize({width:390,height:844});
  }
  await page.goto(base+'/formateur/facturation/clients');
  await page.locator('.billing article').filter({hasText:'SUPER PDP · exemple public'}).getByRole('button',{name:'Modifier'}).click();
  await expect(search).toBeVisible();
  assert.equal(reads.length,0);
  const addresses=await check();
  if(!live){
    assert.deepEqual(addresses,[number,number+'_85332291500010']);
    await expect(panel).toContainText('Entreprise · SIREN '+number);
    await expect(panel).toContainText('Établissement · SIRET 85332291500010');
  }
  await widths();
  await page.locator('.billing summary').filter({hasText:'Transmission des factures'}).click();
  await expect(page.getByLabel('Adresse de facturation électronique',{exact:true})).toHaveValue('');
  await button('Annuler').click();
  await page.goto(base+'/formateur/facturation');
  await button('Nouvelle facture').click();
  const client=page.getByLabel('Client',{exact:true});
  await client.selectOption(customer);
  await expect(issue).toBeDisabled();
  await expect(search).toBeVisible();
  assert.equal(reads.length,1);
  if(live)await new Promise(resolve=>setTimeout(resolve,1100));
  const options=await check();
  const chosen=options.at(-1);
  await expect(panel.getByRole('radio')).toHaveCount(options.length);
  await expect(panel.locator('input:checked')).toHaveCount(0);
  const selected=panel.locator('input[value="'+chosen+'"]');
  await selected.press('Space');
  await expect(selected).toBeChecked();
  await widths();
  await page.getByLabel('Désignation',{exact:true}).fill('Consultation du destinataire');
  await page.getByLabel('Prix unitaire HT (€)').fill('250');
  await page.getByLabel('Date de prestation',{exact:true}).fill('2026-12-10');
  await save.click();
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.reload();
  await expect(panel).toContainText('Adresse du brouillon à vérifier · '+chosen);
  await expect(issue).toBeDisabled();
  assert.equal(reads.length,2);
  if(!live){
    await page.route(route,r=>r.fulfill({status:503,json:{}}),{times:1});
    await search.click();
    await expect(panel.getByRole('alert')).toContainText('Lecture interrompue');
    await expect(panel).toContainText(chosen);
    await expect(save).toBeEnabled();
    await expect(issue).toBeDisabled();
    await expect(panel.getByRole('radio')).toHaveCount(0);
  }else await new Promise(resolve=>setTimeout(resolve,1100));
  await check();
  await expect(selected).toBeChecked();
  await expect(issue).toBeDisabled();
  await client.selectOption({label:'Client fictif'});
  await expect(panel).toHaveCount(0);
  await client.selectOption(customer);
  await expect(search).toBeVisible();
  await expect(panel).not.toContainText('Adresse du brouillon à vérifier');
  assert.equal(reads.length,live?3:4);
  assert.ok(!financialReads.slice(before).some(p=>['/rpc/issue_simulation','/rpc/prepare_delivery','/rpc/prepare_recipients','/rpc/fixture_handoff'].includes(p)));
  page.off('request',onRequest);
  await page.setViewportSize(initialViewport);
  console.log('PASS annuaire sur les écrans · '+(live?'lecture en ligne du témoin public':'réponse enregistrée et coupure simulée')+
    ', client et brouillon, aucun choix par défaut, relecture du même service, aucun envoi.');
}

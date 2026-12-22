import {expect} from '@playwright/test';
import assert from 'node:assert/strict';

// TEST-1 is still unpaid. Exercise the shortcut without creating a second
// fixture document, then continue with the normal payment and manual credit.
export async function testCreditDraft(page){
  const before=new URL(page.url());
  const writes=[];
  const listen=request=>{
    if(/\/rpc\/(save_draft|issue_simulation|prepare_delivery|record_action)$/.test(new URL(request.url()).pathname)){
      writes.push(new URL(request.url()).pathname);
    }
  };
  page.on('request',listen);
  try{
    await page.getByRole('button',{name:'Préparer un avoir',exact:true}).click();
    const heading=page.getByRole('heading',{name:'Nouvel avoir',exact:true});
    await expect(heading).toBeVisible();
    const url=new URL(page.url());
    assert.equal(url.searchParams.get('piece'),before.searchParams.get('piece'));
    assert.equal(url.searchParams.get('emetteur'),before.searchParams.get('emetteur'));
    assert.equal(url.searchParams.get('avoir'),'1');
    assert.doesNotMatch(url.search,/BC-RECETTE|TEST-1|Atelier/);
    await page.reload();
    await expect(heading).toBeVisible();
    await expect(page.getByLabel('Type de pièce')).toHaveValue('credit');
    await expect(page.getByLabel('Pièce d’origine')).toHaveValue(before.searchParams.get('piece'));
    await expect(page.getByLabel('Client',{exact:true}).locator('option:checked')).toHaveText('Client fictif');
    await expect(page.getByLabel('Désignation',{exact:true})).toHaveValue('Atelier mobile');
    await expect(page.getByLabel('Date de prestation',{exact:true})).toHaveValue('2026-12-10');
    await expect(page.getByLabel('Précision visible sur la facture (facultatif)')).toHaveValue('Atelier du matin & mise en pratique');
    await expect(page.getByLabel('Ville',{exact:true})).toHaveValue('Chelles');
    await expect(page.getByLabel('Référence client ou bon de commande',{exact:true})).toHaveValue('BC-RECETTE');
    await expect(page.getByLabel('Le client a établi un bon de commande')).toBeChecked();
    const price=page.getByLabel('Prix unitaire HT (€)');
    await expect(price).toHaveValue('250');
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'avoir '+width);
    }
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'Prévisualiser'}).click();
    await expect(page.locator('.bill-paper')).toContainText('Pièce d’origine · TEST-1');
    await expect(page.locator('.bill-paper .bill-grand').last()).toContainText('300,00');
    await page.getByRole('button',{name:'Fermer l’aperçu'}).click();
    await price.fill('125');
    await page.getByRole('button',{name:'Annuler',exact:true}).click();
    await page.getByRole('button',{name:'Quitter sans enregistrer'}).click();
    await expect(page).toHaveURL(before.href);
    await expect(page.locator('.bill-paper .bill-grand').last()).toContainText('300,00');
    await expect(page.locator('.bill-lines')).toContainText('250,00');
    assert.deepEqual(writes,[]);
    console.log('PASS avoir prérempli · rechargement, client, dates, commande, aperçu, modification, abandon sans écriture sur quatre largeurs.');
  }finally{page.off('request',listen);}
}

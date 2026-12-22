import {expect} from '@playwright/test';
import assert from 'node:assert/strict';

// Start with the personal mission. Add the OF assignment, give both lines the
// same label, then remove the second one after a round trip through the API.
export async function testGroupedSessions(page,personal,assignment) {
  const other=page.getByRole('checkbox',{name:'Atelier OF fictif'});
  const add=page.getByRole('button',{name:'Ajouter les sessions sélectionnées (1)'});
  const save=page.getByRole('button',{name:'Enregistrer le brouillon'});
  const lines=page.locator('fieldset.bill-line');
  const label=page.getByLabel('Désignation',{exact:true});
  const checkSave=async expected=>{
    const written=page.waitForResponse(r=>r.url().endsWith('/rpc/save_draft')&&r.request().method()==='POST');
    await save.click();
    const response=await written;
    assert.equal(response.ok(),true);
    const content=response.request().postDataJSON().p_content;
    assert.deepEqual(content.missions.map(m=>[m.id,m.line_number,m.allocation]),expected);
    assert.equal(content.lines.length,expected.length);
    await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'}).first()).toBeVisible();
  };
  await other.check();
  await add.click();
  await label.nth(1).fill('Atelier mobile');
  await lines.nth(1).getByLabel('Prix unitaire HT (€)').fill('220');
  await checkSave([[personal,1,'final'],[assignment,2,'final']]);
  await page.reload();
  await expect(lines).toHaveCount(2);
  await expect(label.nth(1)).toHaveValue('Atelier mobile');
  await expect(lines.nth(1).getByLabel('Prix unitaire HT (€)')).toHaveValue('220');
  const links=page.locator('.bill-linked-sessions');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.ok(await links.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'sessions groupées '+width);
  }
  await page.setViewportSize({width:390,height:844});
  const type=page.getByLabel('Type de pièce',{exact:true});
  await type.selectOption('credit');
  await expect(page.getByText(/tu retireras les liens/)).toBeVisible();
  await type.selectOption('invoice');
  await expect(links.locator('.bill-row')).toHaveCount(2);
  await lines.nth(1).getByRole('button',{name:'Retirer ligne et session'}).click();
  await expect(other).toBeVisible();
  await expect(lines).toHaveCount(1);
  await other.check();
  await add.click();
  await links.getByRole('button',{name:'Retirer avec la ligne 2'}).click();
  await expect(other).toBeVisible();
  await expect(lines).toHaveCount(1);
  await page.getByRole('button',{name:'Ajouter une ligne ou des frais'}).click();
  await label.nth(1).fill('Frais');
  const date=lines.nth(1).getByLabel('Date de prestation',{exact:true});
  await expect(date).toHaveValue('2026-12-10');
  await expect(lines.nth(1).locator('.line-note textarea')).toHaveValue('');
  await date.fill('2026-12-09');
  await expect(lines.first().getByLabel('Date de prestation',{exact:true})).toHaveValue('2026-12-10');
  await lines.nth(1).getByRole('button',{name:'Supprimer la ligne'}).click();
  await expect(links.locator('.bill-row')).toHaveCount(1);
  await expect(page.getByLabel('Prix unitaire HT (€)')).toHaveValue('250');
  await checkSave([[personal,1,'final']]);
  console.log('PASS missions groupées · libellés identiques, relecture, retrait depuis les deux sections et frais indépendants.');
}

import { test, expect } from '@playwright/test';
import { fixture } from '../support/activity-fixture';

async function prepare(page, { denied=false }={}) {
  await fixture(page, 'organization', true);
  await page.route('**/rest/v1/rpc/is_platform_admin',r => r.fulfill({ json:!denied }));
  let requests=[];
  let failSave=false;
  let failRead=false;
  const data={
    streams:['essential','billing','billing_reminders','news'].map(stream=>({stream,paused:stream!=='essential',hourly_limit:100,daily_limit:500,sent_1h:3,sent_24h:20,failed_24h:2,uncertain_24h:1,updated_at:'2026-12-30T12:00:00Z'})),
    alerts:[{kind:'uncertain',stream:'billing',count:1}],suppression_count:4,
    recent_events:[{id:'one',stream:'essential',event:'delivered',occurred_at:'2026-12-30T12:00:00Z'},{id:'two',stream:'billing',event:'uncertain',occurred_at:'2026-12-30T12:01:00Z'}],
  };
  await page.route('**/rest/v1/rpc/admin_email_delivery_overview',r => failRead ? r.fulfill({status:403,json:{message:'admin_required'}}) : r.fulfill({json:data}));
  await page.route('**/rest/v1/rpc/admin_set_email_delivery_control',r => {
    requests.push(r.request().postDataJSON());
    if(failSave)return r.fulfill({status:400,json:{message:'delivery_policy_conflict'}});
    const request=requests.at(-1), row=data.streams.find(row=>row.stream===request.p_stream);
    Object.assign(row,{paused:request.p_paused,hourly_limit:request.p_hourly_limit,daily_limit:request.p_daily_limit,updated_at:'2026-12-30T12:02:00Z'});
    return r.fulfill({json:row});
  });
  return {requests,failSave:()=>{failSave=true;},failRead:()=>{failRead=true;}};
}
for(const width of [390,1440]) test('surveillance et pause ciblée, confirmation avant enregistrement · '+width,async({page}, testInfo)=>{
  await page.setViewportSize({width,height:900});const api=await prepare(page);
  await page.goto('/admin/emails');
  await expect(page.getByRole('heading',{name:'Suivi des e-mails'})).toBeVisible();
  await expect(page.getByText('Remis au serveur destinataire')).toBeVisible();
  const essential=page.getByRole('region',{name:'Notifications essentielles'});
  const billing=page.getByRole('region',{name:'Relances de factures'});
  const invoices=page.getByRole('region',{name:'Factures',exact:true});
  const news=page.getByRole('region',{name:'Nouveautés',exact:true});
  await expect(essential.getByRole('checkbox')).toHaveCount(0);
  await expect(billing.getByRole('checkbox')).toBeChecked();
  await billing.getByRole('checkbox').uncheck();
  await billing.getByRole('button',{name:'Vérifier la modification'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(api.requests).toHaveLength(0);
  await page.getByRole('button',{name:'Annuler',exact:true}).click();
  expect(api.requests).toHaveLength(0);
  await billing.getByRole('button',{name:'Vérifier la modification'}).click();
  await page.getByRole('button',{name:'Confirmer',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Modification enregistrée'})).toBeVisible();
  await expect(billing.getByRole('checkbox')).not.toBeChecked();
  await expect(news.getByRole('checkbox')).toBeChecked();
  await expect(invoices.getByRole('checkbox')).toBeChecked();
  expect(api.requests).toEqual([{p_stream:'billing_reminders',p_paused:false,p_hourly_limit:100,p_daily_limit:500,p_expected_updated_at:'2026-12-30T12:00:00Z'}]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('delivery-admin.png'),fullPage:true});
});
test('conflit de réglages et surveillance indisponible : pas de faux succès ni de réessai automatique',async({page})=>{
  const api=await prepare(page);await page.goto('/admin/emails');api.failSave();
  const billing=page.getByRole('region',{name:'Relances de factures'});
  await billing.getByLabel('Par heure',{exact:true}).fill('50');
  await billing.getByRole('button',{name:'Vérifier la modification'}).click();
  await page.getByRole('button',{name:'Confirmer',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('autre session');
  await expect(page.getByText('Modification enregistrée')).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Relances de factures'})).toHaveCount(0);
  expect(api.requests).toHaveLength(1);
  api.failRead();await page.getByRole('button',{name:'Actualiser',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('administration');
  await expect(page.getByText('Aucun incident signalé')).toHaveCount(0);
});
test('un utilisateur sans droit admin ne charge pas la surveillance',async({page})=>{
  await prepare(page,{denied:true});let reads=0;
  page.on('request',r=>{if(r.url().includes('admin_email_delivery_overview'))reads++;});
  await page.goto('/admin/emails');
  await expect(page.getByRole('heading',{name:'Suivi des e-mails'})).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/admin\/emails$/);
  expect(reads).toBe(0);
});

async function prepareCommunications(page, { result = { sent: 1, failed: 0, uncertain: 0 }, deferredPreviews = false } = {}) {
  await fixture(page, 'organization', true);
  await page.route('**/rest/v1/rpc/is_platform_admin', route => route.fulfill({ json: true }));
  await page.route('**/rest/v1/rpc/admin_feature_news_history', route => route.fulfill({ json: [] }));
  const previews = [];
  const sends = [];
  await page.route('**/functions/v1/send-feature-announcement', async route => {
    const body = route.request().postDataJSON();
    if (body.action === 'preview') {
      previews.push({ route, body });
      if (deferredPreviews) return;
      return route.fulfill({ json: { ok: true, eligible: 46, unsubscribed_selected: 0 } });
    }
    sends.push(body);
    return route.fulfill({ json: { ok: true, eligible: 1, ...result } });
  });
  await page.goto('/admin/communications');
  await expect(page.getByRole('heading', { name: 'Nouveautés Clementplane' })).toBeVisible();
  return { previews, sends };
}

async function completePreview(page, preview, { eligible = 46, status = 200 } = {}) {
  const responsePromise = page.waitForResponse(response => response.request() === preview.route.request());
  await preview.route.fulfill({
    status,
    json: status === 200
      ? { ok: true, eligible, unsubscribed_selected: 0 }
      : { ok: false, error: 'preview_unavailable' },
  });
  await (await responsePromise).finished();
  // Let the response handler and React paint finish before checking that an old
  // response did not restore a previous count. This uses frames, not a time delay.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function fillAnnouncement(page) {
  await page.getByLabel('Objet', { exact: true }).fill('Recette nouveautés fictive');
  await page.getByLabel('Message', { exact: true }).fill('Message de test simulé, sans destinataire réel.');
}

for (const outcome of [
  {
    name: 'accepté', result: { sent: 1, failed: 0, uncertain: 0 },
    notice: 'E-mail test accepté par le prestataire. La livraison reste à vérifier dans le suivi des e-mails.',
  },
  {
    name: 'en échec', result: { sent: 0, failed: 1, uncertain: 0 },
    notice: 'Échec du test : aucun e-mail accepté par le prestataire. Consulte le suivi des e-mails.',
  },
  {
    name: 'incertain', result: { sent: 0, failed: 0, uncertain: 1 },
    notice: 'Résultat du test incertain. Vérifie le suivi des e-mails avant un nouvel essai.',
  },
]) {
  test(`Nouveautés : le test ${outcome.name} affiche le résultat confirmé, sans relance`, async ({ page }) => {
    const api = await prepareCommunications(page, { result: outcome.result });
    await fillAnnouncement(page);
    await page.getByRole('button', { name: 'M’envoyer un test', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(outcome.notice);
    await expect(page.getByText('E-mail test envoyé à ton adresse.', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'M’envoyer un test', exact: true })).toBeEnabled();
    expect(api.sends).toEqual([{
      action: 'test', subject: 'Recette nouveautés fictive',
      message: 'Message de test simulé, sans destinataire réel.', audiences: ['organization', 'trainer'],
    }]);
  });
}

test('Nouveautés : aucune population reste à zéro après les anciennes réponses', async ({ page }) => {
  const api = await prepareCommunications(page, { deferredPreviews: true });
  const count = page.locator('.admin-recipient-preview strong');
  const send = page.getByRole('button', { name: 'Envoyer aux utilisateurs', exact: true });
  await expect.poll(() => api.previews.length).toBe(1);
  await page.getByRole('checkbox', { name: 'Utilisateurs OF', exact: true }).uncheck();
  await expect.poll(() => api.previews.length).toBe(2);
  await page.getByRole('checkbox', { name: 'Utilisateurs formateurs', exact: true }).uncheck();
  await expect(count).toHaveText('0 destinataire(s) éligible(s)');
  await expect(send).toBeDisabled();
  await completePreview(page, api.previews[0], { eligible: 46 });
  await completePreview(page, api.previews[1], { eligible: 23 });
  await expect(count).toHaveText('0 destinataire(s) éligible(s)');
  await expect(send).toBeDisabled();
  expect(api.previews).toHaveLength(2);
  expect(api.sends).toHaveLength(0);
});

test('Nouveautés : des réponses inversées conservent le compteur de la sélection courante', async ({ page }) => {
  const api = await prepareCommunications(page, { deferredPreviews: true });
  const count = page.locator('.admin-recipient-preview strong');
  const send = page.getByRole('button', { name: 'Envoyer aux utilisateurs', exact: true });
  await expect.poll(() => api.previews.length).toBe(1);
  await page.getByRole('checkbox', { name: 'Utilisateurs formateurs', exact: true }).uncheck();
  await expect.poll(() => api.previews.length).toBe(2);
  expect(api.previews[1].body.audiences).toEqual(['organization']);
  await expect(send).toBeDisabled();
  await completePreview(page, api.previews[1], { eligible: 7 });
  await expect(count).toHaveText('7 destinataire(s) éligible(s)');
  await expect(send).toBeEnabled();
  await completePreview(page, api.previews[0], { eligible: 46 });
  await expect(count).toHaveText('7 destinataire(s) éligible(s)');
  await fillAnnouncement(page);
  const dialogPromise = page.waitForEvent('dialog');
  const clickPromise = send.click();
  const dialog = await dialogPromise;
  expect(dialog.message()).toBe('Envoyer cette nouveauté à 7 destinataire(s) ?');
  await dialog.dismiss();
  await clickPromise;
  expect(api.sends).toHaveLength(0);
});

test('Nouveautés : un calcul en échec ne conserve pas le compteur ni l’autorisation d’envoi', async ({ page }) => {
  const api = await prepareCommunications(page, { deferredPreviews: true });
  const send = page.getByRole('button', { name: 'Envoyer aux utilisateurs', exact: true });
  await expect.poll(() => api.previews.length).toBe(1);
  await completePreview(page, api.previews[0], { eligible: 46 });
  await expect(send).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Utilisateurs formateurs', exact: true }).uncheck();
  await expect.poll(() => api.previews.length).toBe(2);
  await expect(send).toBeDisabled();
  await expect(page.getByText('Calcul des destinataires…', { exact: true })).toBeVisible();
  await completePreview(page, api.previews[1], { status: 503 });
  await expect(page.getByRole('alert')).toHaveText('Impossible de calculer les destinataires. Modifie la sélection pour réessayer.');
  await expect(page.locator('.admin-recipient-preview strong')).not.toContainText('46');
  await expect(send).toBeDisabled();
  expect(api.sends).toHaveLength(0);
});

import { test, expect } from '@playwright/test';
async function setup(page) {
  const user = { id: '20000000-0000-0000-0000-000000000001', email: 'demo@example.invalid', aud: 'authenticated', role: 'authenticated' };
  const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+36000, role: 'authenticated' })).toString('base64url'), 'fake'].join('.');
  const session = { access_token: token, refresh_token: 'fake', expires_at: Math.floor(Date.now()/1000)+36000, expires_in: 36000, token_type: 'bearer', user };
  await page.addInitScript(session => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify(session));
    sessionStorage.setItem('timeforma_active_space', 'trainer');
    localStorage.setItem('clementplane_pwa_install_dismissed_at', String(Date.now()));
  }, session);
  const api = { failLoad: false, failSave: false, delayedSave: null, rows: [], unauthorized: false, refreshFails: false };
  await page.route('https://example.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = [], status = 200;
    if (path.endsWith('/auth/v1/token')) {
      if(api.refreshFails) {status=400;data={error_code:'refresh_token_not_found',msg:'Invalid Refresh Token'};}
      else {api.unauthorized=false;data=session;}
    } else if(path.endsWith('/auth/v1/user')) data=user;
    else if(path.endsWith('/profiles')) data={id:user.id,first_name:'Camille',last_name:'Démo'};
    else if(path.endsWith('/trainers')) data={id:'10000000-0000-0000-0000-000000000001',prenom:'Camille',nom:'Démo'};
    else if(path.endsWith('/is_platform_admin')) data=false;
    else if(path.endsWith('/get_my_trainer_availability')) {
      if(api.unauthorized) {status=401;data={code:'42501',message:'permission denied'};}
      else if(api.failLoad) return route.abort('internetdisconnected');
      else data=api.rows;
    } else if(path.endsWith('/set_my_trainer_availability')) {
      if(api.delayedSave) await api.delayedSave;
      if(api.failSave) return route.abort('internetdisconnected');
      const body=route.request().postDataJSON();
      data=[{day:body.p_day,status:body.p_status,updated_at:new Date().toISOString()}];api.rows=data;
    }
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  return api;
}
for(const width of [1440,390]) test(`availability recovery ${width}px (API simulated)`, async ({page}) => {
  await page.setViewportSize({width,height:900});
  const api=await setup(page);api.failLoad=true;
  await page.goto('/formateur/disponibilites');
  await expect(page.getByRole('alert')).toContainText('Connexion interrompue');
  await expect(page.getByRole('button',{name:'Disponible',exact:true})).toHaveCount(0);
  api.failLoad=false;
  await page.getByRole('button',{name:'Réessayer le chargement'}).click();
  if(width<600) await page.locator('.trainer-availability-mobile-day__summary').first().click();
  const available=page.getByRole('button',{name:'Disponible',exact:true}).filter({visible:true}).first();
  await expect(available).toBeVisible();
  let release;api.delayedSave=new Promise(resolve=>{release=resolve;});
  await available.click();await expect(page.getByRole('status')).toContainText('Enregistrement en cours');
  await expect(page.getByText(/Disponibilité du .* enregistrée/)).toHaveCount(0);
  release();await expect(page.getByRole('status')).toContainText('enregistrée');api.delayedSave=null;
  await page.reload();
  if(width<600) await page.locator('.trainer-availability-mobile-day__summary').first().click();
  api.failSave=true;
  await page.getByRole('button',{name:'Indisponible',exact:true}).filter({visible:true}).first().click();
  await expect(page.getByRole('alert')).toContainText('enregistrement non confirmé');
  await expect(page.getByText(/Disponibilité du .* enregistrée/)).toHaveCount(0);
  api.failSave=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`test-results/availability-recovery-${width}.png`,fullPage:true});
});
test('401 renews session without hanging the screen (API simulated)', async ({page}) => {
  const api=await setup(page);api.unauthorized=true;
  await page.goto('/formateur/disponibilites');
  await expect(page.getByRole('button',{name:'Disponible',exact:true}).first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

async function openSharePage(page, { empty = false } = {}) {
  const api = await setup(page);
  const contacts = empty ? [] : [
    'Atlas Formation',
    'Institut du développement et de la formation professionnelle continue du Littoral',
    'École des Pins',
  ].map((organization_name, index) => ({
    id: `of-${index}`, organization_name, email: `of-${index}@example.invalid`,
  }));
  const sends = [];
  await page.route('https://example.supabase.co/**', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/trainer_availability_contacts')) return route.fulfill({ json: contacts });
    if (pathname.endsWith('/get_my_availability_contact_last_share_status')) {
      return route.fulfill({ json: empty ? [] : [{
        contact_id: contacts[2].id, can_share: false,
        next_share_at: new Date(Date.now() + 7 * 86400000).toISOString(),
      }] });
    }
    return route.fallback();
  });
  await page.route('**/send-transactional-email', route => {
    if (route.request().method() === 'POST') sends.push(route.request().postDataJSON());
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/formateur/partage-disponibilites');
  const alternatives = page.locator('.share-alternatives');
  return {
    api, contacts, sends, alternatives,
    social: alternatives.locator('details.share-social'),
    pdf: alternatives.locator('details.share-pdf'),
    share: page.getByRole('button', { name: 'Partager mes disponibilités', exact: true }),
  };
}

for (const width of [390, 1440]) test.describe(`Partage des disponibilités · ${width}px`, () => {
  const mobile = width === 390;
  test.use({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile });

  test('ouvrir directement la saisie depuis le partage sans enregistrer ni envoyer', async ({ page }) => {
    const { api, sends } = await openSharePage(page);
    const link = page.getByRole('link', { name: 'Agenda → Mes disponibilités' });
    await expect(link).toBeInViewport();
    await expect(link).toHaveAttribute('href', '/formateur/disponibilites?mode=saisie');
    const months = page.getByRole('group', { name: 'Mois à partager' });
    await expect(months).toBeVisible();
    expect((await link.boundingBox()).y).toBeLessThan((await months.boundingBox()).y);

    if (mobile) await link.tap();
    else await link.press('Enter');
    await expect(page).toHaveURL(/\/formateur\/disponibilites\?mode=saisie$/);
    await expect(page.getByRole('link', { name: 'Saisir / Modifier', exact: true })).toHaveAttribute('aria-current', 'page');
    if (mobile) await page.locator('.trainer-availability-mobile-day__summary').first().tap();
    await expect(page.getByRole('button', { name: 'Disponible', exact: true }).first()).toBeEnabled();
    expect(api.rows).toHaveLength(0);
    expect(sends).toHaveLength(0);
  });

  test('choisir les OF sous les mois et retrouver ses choix sans envoi', async ({ page }) => {
    const { contacts, sends, share } = await openSharePage(page);
    const months = page.getByRole('group', { name: 'Mois à partager' });
    const recipients = page.locator('.share-recipients');
    const picker = recipients.locator('summary');
    const toggle = () => mobile ? picker.tap() : picker.press('Enter');
    await expect(picker).toContainText('Choisir mes OF');
    await expect(picker).toContainText('Aucun OF sélectionné');
    await expect(picker).toBeInViewport();
    await expect(recipients).toHaveJSProperty('open', false);
    await expect(share).toBeDisabled();
    const monthBox = await months.boundingBox();
    const pickerBox = await picker.boundingBox();
    expect(pickerBox.y).toBeGreaterThanOrEqual(monthBox.y + monthBox.height);
    expect(pickerBox.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: `test-results/share-of-${width}-closed.png` });

    const nextMonth = months.getByRole('checkbox').nth(1);
    await nextMonth.check();
    await toggle();
    const first = recipients.getByRole('checkbox', { name: contacts[0].organization_name });
    const second = recipients.getByRole('checkbox', { name: contacts[1].organization_name });
    await expect(recipients.getByRole('checkbox', { name: contacts[2].organization_name })).toBeDisabled();
    await first.check();
    await expect(picker).toContainText(contacts[0].organization_name);
    await expect(share).toBeEnabled();
    await page.screenshot({ path: `test-results/share-of-${width}-open.png` });
    await second.check();
    await toggle();
    await expect(recipients).toHaveJSProperty('open', false);
    await expect(picker).toContainText('Choisir mes OF');
    await expect(picker).toContainText('2 OF sélectionnés');
    await toggle();
    await expect(first).toBeChecked();
    await expect(second).toBeChecked();
    await expect(nextMonth).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(sends).toHaveLength(0);
  });

  test('confirmer uniquement l’envoi par e-mail', async ({ page }) => {
    const { contacts, sends, share, social, pdf, alternatives } = await openSharePage(page);
    const comment = page.locator('textarea').filter({ visible: true });
    const message = 'Disponible le matin.';
    const recipients = page.locator('.share-recipients');
    await recipients.locator('summary').click();
    await recipients.getByRole('checkbox', { name: contacts[0].organization_name }).check();
    await recipients.locator('summary').click();
    await comment.fill(message);
    await expect(share).toBeEnabled();
    await expect(alternatives).toContainText('Tu peux aussi partager tes disponibilités autrement');
    for (const menu of [social, pdf]) {
      await expect(menu.locator('summary')).toBeVisible();
      await expect(menu).toHaveJSProperty('open', false);
    }
    const [editorBox, shareBox, alternativesBox] = await Promise.all(
      [comment, share, alternatives].map(locator => locator.boundingBox()),
    );
    expect(shareBox.y).toBeGreaterThanOrEqual(editorBox.y + editorBox.height);
    expect(shareBox.height).toBeGreaterThanOrEqual(44);
    expect(alternativesBox.y).toBeGreaterThanOrEqual(shareBox.y + shareBox.height);
    await page.screenshot({ path: `test-results/share-mail-${width}.png`, fullPage: true });

    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: 'Confirmer l’envoi' });
    await share.click();
    await expect(dialog).toContainText(contacts[0].organization_name);
    await expect(confirm).toBeVisible();
    await page.screenshot({ path: `test-results/share-confirm-${width}.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await share.click();
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await expect(dialog).toBeHidden();
    await expect(comment).toHaveValue(message);
    expect(sends).toHaveLength(0);

    await share.click();
    await dialog.getByRole('checkbox', { name: /Recevoir une copie/ }).check();
    await confirm.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#share-email-next')).toContainText('C’est fait');
    expect(sends).toEqual([expect.objectContaining({
      type: 'trainer_availability_share', contactId: contacts[0].id, message, copyToSender: true,
      months: [expect.stringMatching(/^\d{4}-\d{2}$/)],
    })]);
  });

  test('préparer un PDF et une publication sans envoyer d’e-mail', async ({ page }) => {
    const { contacts, sends, share, social, pdf } = await openSharePage(page);
    await expect(share).toBeDisabled();
    const toggle = menu => mobile ? menu.locator('summary').tap() : menu.locator('summary').press('Enter');
    await toggle(social);
    await expect(pdf).toHaveJSProperty('open', false);
    const post = social.locator('textarea');
    await post.fill('Mes disponibilités pour le mois.');
    await page.screenshot({ path: `test-results/share-social-${width}.png`, fullPage: true });
    await toggle(social);
    await expect(post).toBeHidden();
    await toggle(pdf);
    const select = pdf.getByRole('combobox', { name: /PDF pour/i });
    await select.selectOption(contacts[2].id);
    await toggle(pdf);
    await toggle(social);
    await expect(post).toHaveValue('Mes disponibilités pour le mois.');
    const [image] = await Promise.all([
      page.waitForEvent('download'),
      social.getByRole('button', { name: 'Télécharger le visuel' }).click(),
    ]);
    expect(image.suggestedFilename()).toMatch(/\.png$/);
    expect(await image.failure()).toBeNull();
    await toggle(social);
    await toggle(pdf);
    await expect(select).toHaveValue(contacts[2].id);
    await page.screenshot({ path: `test-results/share-pdf-${width}.png`, fullPage: true });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      pdf.getByRole('button', { name: /Télécharger le PDF/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    expect(await download.failure()).toBeNull();
    await expect(share).toBeDisabled();
    expect(sends).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });

  test('préparer une publication sans OF dans le carnet', async ({ page }) => {
    const { sends, social } = await openSharePage(page, { empty: true });
    await expect(page.getByRole('link', { name: 'Agenda → Mes disponibilités' })).toBeVisible();
    await expect(social).toHaveJSProperty('open', false);
    await social.locator('summary').click();
    await expect(social.locator('textarea')).toBeEditable();
    await expect(social.getByRole('button', { name: /Télécharger le visuel/i })).toBeEnabled();
    expect(sends).toHaveLength(0);
  });
});

import { expect, test } from '@playwright/test';

const day = '2027-04-15';
const otherDay = '2027-04-16';

async function fakeAgenda(page) {
  const now = new Date('2027-04-14T12:00:00');
  const user = { id: '20000000-0000-0000-0000-000000000001', email: 'agenda@example.invalid', aud: 'authenticated', role: 'authenticated' };
  const expiresAt = Math.floor(now.getTime() / 1000) + 36000;
  const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: expiresAt, role: 'authenticated' })).toString('base64url'), 'fake'].join('.');
  await page.clock.setFixedTime(now);
  await page.addInitScript(({ user, token, expiresAt }) => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify({ access_token: token, refresh_token: 'fake', expires_at: expiresAt, expires_in: 36000, token_type: 'bearer', user }));
    sessionStorage.setItem('timeforma_active_space', 'trainer');
    localStorage.setItem('clementplane_pwa_install_dismissed_at', String(Date.now()));
  }, { user, token, expiresAt });

  const proposal = {
    mission_formateur_id: '10000000-0000-0000-0000-000000000001',
    mission_id: '30000000-0000-0000-0000-000000000001',
    organization_id: '40000000-0000-0000-0000-000000000001',
    organization_name: 'OF Démo',
    mission_title: 'Proposition de secours',
    status: 'proposition_envoyee', expires_at:'2099-12-31T12:00:00Z',
    dates: [{ date: day, heure_debut: '09:00:00', heure_fin: '12:00:00' }],
  };
  const saved = new Map([[day, 'dispo'], [otherDay, 'indispo']]);
  let writes = 0;
  let nextNoteResponse;
  const notes = [];
  await page.route('https://example.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = [];
    if (path.endsWith('/auth/v1/user')) data = user;
    else if (path.endsWith('/profiles')) data = { id: user.id, first_name: 'Camille', last_name: 'Démo' };
    else if (path.endsWith('/trainers')) data = { id: '50000000-0000-0000-0000-000000000001', prenom: 'Camille', nom: 'Démo', statut: 'actif' };
    else if (path.endsWith('/is_platform_admin')) data = false;
    else if (path.endsWith('/get_my_mission_proposals')) data = [proposal];
    else if (path.endsWith('/get_my_availability_notes')) data = notes;
    else if (path.endsWith('/create_my_availability_note')) {
      const { p_day: date, p_content: content } = route.request().postDataJSON();
      if (nextNoteResponse && !await nextNoteResponse) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'Simulated failure' }) });
      }
      data = [{ id: 'note-test', day: date, content }];
      notes.push(...data);
    } else if (path.endsWith('/get_my_trainer_availability')) {
      const { p_start_day: start, p_end_day: end } = route.request().postDataJSON();
      data = [...saved].filter(([date]) => date >= start && date <= end).map(([date, status]) => ({ day: date, status }));
    } else if (path.endsWith('/set_my_trainer_availability')) {
      const { p_day: date, p_status: status } = route.request().postDataJSON();
      saved.set(date, status);
      writes += 1;
      data = [{ day: date, status, updated_at: now.toISOString() }];
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
  });
  return { writes: () => writes, proposal, respondToNote: response => { nextNoteResponse = response; } };
}

for (const width of [320, 390, 1440]) {
  test(`agenda and availability at ${width}px (API simulated)`, async ({ page }, testInfo) => {
    const api = await fakeAgenda(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/formateur/planning');

    await expect(page.getByRole('button', { name: 'Mois', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const proposed = page.locator('.trainer-planning-mini').filter({ hasText: 'Proposition de secours' });
    await expect(proposed).toHaveAttribute('href', `/formateur/propositions?proposition=${api.proposal.mission_formateur_id}`);
    await page.screenshot({ path: testInfo.outputPath('planning-mensuel.png'), fullPage: true });
    await proposed.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('09:00 – 12:00');
    await expect(dialog.getByRole('link', { name: 'Ajouter une mission' })).toHaveAttribute('href', `/formateur/missions/nouvelle?jour=${day}`);
    await page.keyboard.press('Escape');
    await expect(proposed).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await page.getByRole('button', { name: 'Semaine', exact: true }).click();
    await expect(page.locator('.trainer-calendar-grid--week .trainer-planning-day')).toHaveCount(7);
    await page.getByRole('button', { name: 'Semaine suivante', exact: true }).click();
    await expect(proposed).toHaveCount(0);
    await page.getByRole('button', { name: 'Aujourd’hui', exact: true }).click();
    await expect(proposed).toBeVisible();

    await page.getByRole('button', { name: 'Liste', exact: true }).click();
    await expect(page.locator('.trainer-calendar-grid--list .trainer-planning-day')).toHaveCount(2);
    await page.locator('summary').filter({ hasText: /^Filtres$/ }).click();
    await page.getByRole('button', { name: 'Masquer des statuts', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Proposition à traiter' }).check();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Liste', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(proposed).toHaveCount(0);
    await expect(page.locator('.trainer-calendar-grid--list .trainer-planning-day')).toHaveCount(2);

    await page.getByRole('button', { name: /Ouvrir la journée du jeudi 15 avril/ }).click();
    await dialog.getByRole('link', { name: 'Consulter la disponibilité' }).click();
    await expect(page).toHaveURL(/mode=visualiser&jour=2027-04-15/);
    await expect(dialog).toContainText('Disponible');
    expect(api.writes()).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('disponibilites-consultation.png') });
    await dialog.getByRole('link', { name: 'Saisir / Modifier' }).click();
    await expect(page).toHaveURL(/mode=saisie&jour=2027-04-15/);

    const editor = width < 600
      ? page.locator('.trainer-availability-mobile-day--expanded')
      : page.getByTestId(`availability-day-${day}`);
    await editor.getByRole('button', { name: 'Indisponible', exact: true }).click();
    await expect(page.getByText(/Disponibilité du .* enregistrée/)).toBeVisible();
    expect(api.writes()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390) {
      await editor.getByRole('button', { name: 'Note', exact: true }).click();
      const draft = dialog.getByRole('textbox', { name: 'Ajouter une note' });
      await draft.fill('Note de test non enregistrée');
      page.once('dialog', async confirmation => {
        expect(confirmation.message()).toMatch(/perdre la saisie/);
        await confirmation.dismiss();
      });
      await page.goBack();
      await expect(draft).toHaveValue('Note de test non enregistrée');
      await expect(page).toHaveURL(/mode=saisie/);
      page.once('dialog', confirmation => confirmation.accept());
      await dialog.getByRole('button', { name: 'Fermer' }).click();
      await expect(dialog).toHaveCount(0);
    }
    await page.goBack();
    await expect(dialog).toContainText('Indisponible');
    expect(api.writes()).toBe(1);
  });
}

test('desktop availability notes keep the draft visible when saving fails', async ({ page }) => {
  const api = await fakeAgenda(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/formateur/disponibilites?mode=saisie&jour=${day}`);
  await page.getByTestId(`availability-day-${day}`).getByRole('button', { name: 'Note', exact: true }).click();

  const dialog = page.getByRole('dialog');
  const draft = dialog.getByRole('textbox', { name: 'Ajouter une note' });
  const save = dialog.getByRole('button', { name: 'Ajouter la note' });
  let finishSave;
  api.respondToNote(new Promise(resolve => { finishSave = resolve; }));
  await draft.fill('Brouillon à conserver');
  await save.click();
  await expect(draft).not.toBeEditable();
  await expect(dialog.getByRole('button', { name: 'Enregistrement…' })).toBeDisabled();

  finishSave(false);
  await expect(dialog.getByRole('alert')).toHaveText('Impossible d’enregistrer cette note.');
  await expect(draft).toHaveValue('Brouillon à conserver');
  await expect(draft).toBeEditable();
  api.respondToNote(Promise.resolve(true));
  await save.click();
  await expect(dialog.getByText('Brouillon à conserver', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(draft).toHaveValue('');
});

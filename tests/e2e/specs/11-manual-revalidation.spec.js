import { test, expect } from '@playwright/test';
const missionId = '50000000-0000-0000-0000-000000000001';

async function setup(page, { organization = true, previousStatus = 'affecte', channel = 'phone', failOnce = false } = {}) {
  const user = { id: '20000000-0000-0000-0000-000000000001', email: 'demo@example.invalid', aud: 'authenticated', role: 'authenticated' };
  const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+36000, role: 'authenticated' })).toString('base64url'), 'fake'].join('.');
  const session = { access_token: token, refresh_token: 'fake', expires_at: Math.floor(Date.now()/1000)+36000, expires_in: 36000, token_type: 'bearer', user };
  await page.addInitScript(session => {
    localStorage.setItem('sb-example-auth-token', JSON.stringify(session));
    sessionStorage.setItem('timeforma_active_space', 'trainer');
    localStorage.setItem('clementplane_pwa_install_dismissed_at', String(Date.now()));
  }, session);
  const relation = {id:'relation',formateur_id:'trainer',statut:previousStatus,trainer:{id:'trainer',prenom:'Alex',nom:'Démo'}};
  const response = {trainer_id:'trainer',mission_formateur_id:'relation',previous_status:previousStatus,response_status:'pending',trainer_name:'Alex Démo'};
  const relations = [relation];
  const responses = [response];
  if (previousStatus === 'accepte') {
    relations.unshift({id:'second',formateur_id:'other',statut:'accepte',trainer:{id:'other',prenom:'Sam',nom:'Démo'}});
    responses.unshift({...response,trainer_id:'other',mission_formateur_id:'second',trainer_name:'Sam Démo'});
  }
  const calls = [];
  let endTime = '17:00';
  let attempts = 0;
  await page.route('https://example.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = [], status = 200;
    if(path.endsWith('/auth/v1/user')) data=user;
    else if(path.endsWith('/profiles')) data={id:user.id,first_name:'Camille',last_name:'Démo'};
    else if(path.endsWith('/organization_members')) data=organization?[{id:'membership-demo',role:'owner',organization:{id:'30000000-0000-0000-0000-000000000001',name:'OF Démo'}}]:[];
    else if(path.endsWith('/trainers')) data=organization?null:{id:'10000000-0000-0000-0000-000000000001',prenom:'Camille',nom:'Démo'};
    else if(path.endsWith('/is_platform_admin')) data=false;
    else if(path.endsWith('/missions')) data={id:missionId,statut:relation.statut==='affecte'?'affectee':'a_pourvoir',formation:'SST',client:'Client Démo',code_postal:'69001',ville:'Lyon',mission_dates:[{date:'2030-01-15',heure_debut:'09:00',heure_fin:endTime}],mission_formateurs:relations};
    else if(path.endsWith('/request_mission_change')) {
      const body=route.request().postDataJSON();
      expect(body.p_proposed_dates).toEqual([{date:'2030-01-15',heure_debut:'09:00',heure_fin:'12:30'}]);
      endTime=body.p_proposed_dates[0].heure_fin;
      data='request';
      calls.push('changed');
    }
    else if(path.endsWith('/record_mission_change_contact')) {
      expect(route.request().postDataJSON()).toEqual({p_request_id:'request',p_channel:channel,p_note:channel==='other'?'En personne':null});
      data=2;
      calls.push('contact');
    }
    else if(path.endsWith('/mission_trainer_history')) data=[{
      id:'contact',trainer_id:'trainer',mission_formateur_id:'relation',action:'change_contact',
      actor_type:'organization',details:{channel},created_at:'2026-10-01T10:00:00Z',
    }];
    else if(path.endsWith('/mission_formateurs')) {
      if (route.request().method() === 'PATCH') {
        expect(route.request().postDataJSON().statut).toBe('selectionne');
        relation.statut = 'selectionne';
        response.response_status = 'cancelled';
        data = relation;
      } else if (route.request().method() === 'DELETE') {
        relations.splice(relations.indexOf(relation), 1);
        response.response_status = 'cancelled';
      } else data = relations.filter(row => row.statut === 'affecte');
    }
    else if(path.endsWith('/get_pending_mission_change_for_organization')) {
      data = responses.some(item => item.response_status === 'pending')
        ? [{request_id:'request',request_status:'pending',trainer_responses:responses}] : [];
    }
    else if(path.endsWith('/confirm_mission_change_for_organization')) {
      attempts++;
      expect(route.request().postDataJSON()).toEqual({p_request_id:'request',p_trainer_id:'trainer',p_channel:channel,p_note:'Accord reçu'});
      if(failOnce && attempts===1){status=500;data={message:'network failure'};}
      else {response.response_status='accepted';data='accepted';calls.push('confirmed');}
    }
    else if(path.endsWith('/assign_mission_trainer')) {
      expect(route.request().postDataJSON()).toEqual({p_mission_id:missionId,p_formateur_id:'trainer'});
      expect(response.response_status).toBe('accepted');
      relation.statut = 'affecte';
      relations[0].statut = 'mission_pourvue';
      responses[0].response_status = 'unavailable';
      data = [relation];
      calls.push('assigned');
    }
    else if(path.endsWith('/record_mission_assignment_contact')) {
      expect(route.request().postDataJSON()).toMatchObject({p_trainer_id:'trainer',p_action:'assignment',p_channel:'sms'});
      calls.push('sms');
    }
    else if(path.endsWith('/functions/v1/geocode')) data={results:[]};
    else if(path.includes('/functions/')) throw new Error('No outbound notification permitted');
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  return calls;
}


for (const width of [1440,390]) {
  test(`manual agreement after email, failure and retry ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await setup(page, {failOnce:true});
    await page.goto(`/missions/${missionId}`);
    await page.getByRole('button',{name:'Confirmer l’accord du formateur'}).click();
    const form=page.getByRole('form',{name:'Accord de Alex Démo'});
    await expect(form.getByRole('button',{name:'Enregistrer l’accord'})).toBeDisabled();
    await form.getByLabel('Moyen de réception').selectOption('phone');
    await form.getByLabel('Commentaire facultatif').fill('Accord reçu');
    await form.getByRole('checkbox').check();
    await form.getByRole('button',{name:'Enregistrer l’accord'}).click();
    await expect(form.getByRole('alert')).toContainText('Vérifiez votre connexion');
    await expect(form.getByLabel('Commentaire facultatif')).toHaveValue('Accord reçu');
    await page.screenshot({path:`test-results/manual-revalidation-${width}.png`,fullPage:true});
    await form.getByRole('button',{name:'Enregistrer l’accord'}).click();
    await expect(page.getByRole('button',{name:'Confirmer l’accord du formateur'})).toHaveCount(0);
    await expect(page.getByText('Formateur affecté',{exact:true}).first()).toBeVisible();
  });
}

for (const channel of ['sms', 'other']) {
  test(`accepted trainer can be assigned after explicit ${channel} agreement without email`, async ({page}) => {
    if(channel==='other') await page.setViewportSize({width:390,height:660});
    const calls = await setup(page, {previousStatus:'accepte', channel});
    await page.goto(`/missions/edit/${missionId}`);
    await page.locator('input[name=heure_fin]').fill('12:30');
    await page.getByRole('button',{name:'Enregistrer les modifications'}).click();
    const dialog = page.getByRole('dialog',{name:'Informer les formateurs concernés'});
    await dialog.getByRole('radio',{name:channel==='sms'?'J’ai envoyé un SMS':'Autre',exact:true}).check();
    const update = dialog.getByRole('button',{name:'Enregistrer la modification',exact:true});
    if(channel==='other') {
      await expect(update).toBeDisabled();
      await dialog.getByRole('textbox').fill('En personne');
    }
    await expect(dialog.getByText(/Confirmer l’accord du formateur/)).toBeVisible();
    await update.click();
    await expect(page.getByText(/09h00 → 12h30/).first()).toBeVisible();
    expect(calls).toEqual(['changed','contact']);
    const row = page.getByRole('article').filter({hasText:'Alex Démo'});
    await expect(row.getByRole('button', {name:'Affectation en attente'})).toBeDisabled();
    await row.getByRole('button',{name:/^Historique/}).click();
    await expect(page.getByText('Information du formateur sur les nouvelles conditions')).toBeVisible();
    await expect(page.getByText(channel === 'sms' ? 'Canal : SMS' : 'Canal : Autre')).toBeVisible();
    const link = row.getByRole('link', {name:'Confirmer un accord déjà reçu'});
    await link.click();
    await expect(page.getByRole('button', {name:'Confirmer l’accord du formateur'}).nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    const form = page.getByRole('form', {name:'Accord de Alex Démo'});
    await link.click();
    await expect(form.getByRole('combobox')).toBeFocused();
    await form.getByRole('combobox').selectOption(channel);
    await form.getByRole('checkbox').check();
    const save = form.getByRole('button', {name:'Enregistrer l’accord'});
    if (channel === 'other') await expect(save).toBeDisabled();
    await form.getByRole('textbox').fill('Accord reçu');
    await save.click();
    await expect(row.getByRole('button', {name:'Affecter', exact:true})).toBeEnabled();
    await expect(page.getByRole('article').filter({hasText:'Sam Démo'}).getByRole('button', {name:'Affectation en attente'})).toBeDisabled();
    expect(calls).toEqual(['changed','contact','confirmed']);
    await row.getByRole('button', {name:'Affecter', exact:true}).click();
    await page.getByRole('radio', {name:'J’ai envoyé un SMS'}).check();
    await page.getByRole('button', {name:'Confirmer l’affectation', exact:true}).click();
    await expect(row.getByRole('button', {name:'Désaffecter'})).toBeVisible();
    await expect(page.getByText('Modification des conditions en attente')).toHaveCount(0);
    expect(calls).toEqual(['changed','contact','confirmed','assigned','sms']);
  });
}

for (const action of ['Réinitialiser', 'Retirer']) {
  test(`${action} refreshes the pending change for only that trainer`, async ({page}) => {
    const calls = await setup(page, {previousStatus:'accepte'});
    await page.goto(`/missions/${missionId}`);
    await page.getByRole('article').filter({hasText:'Alex Démo'}).getByRole('button', {name:action}).click();
    await expect(page.getByText('Alex Démo : Demande clôturée')).toBeVisible();
    await expect(page.getByText('Sam Démo : Réponse attendue')).toBeVisible();
    await expect(page.getByRole('button', {name:'Confirmer l’accord du formateur'})).toHaveCount(1);
    expect(calls).toEqual([]);
  });
}

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fixture } from '../support/activity-fixture';

const { version } = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
const url = 'https://example.supabase.co/**';
const id = '00000000-0000-4000-8000-000000000022';
const date = n => new Date(Date.now() + n * 86400000).toISOString().slice(0,10);
function proposal(key) {
  return {mission_formateur_id:key, mission_id:key, status:'proposition_envoyee', formation:'Évacuation fictive',mission_title:'Évacuation fictive',
    organization_name:'Atelier fictif', expires_at:date(30)+'T20:00:00Z',dates:[{date:date(3),heure_debut:'09:00',heure_fin:'12:00'}]};
}
async function prepare(page, {empty=false}={}) {
  await fixture(page);
  let rows = empty ? [] : [proposal(id)];
  let miss = false;
  const counts = {proposals:0, revalidations:0, reports:0, dossier:0};
  await page.route(url, async route => {
    const {pathname} = new URL(route.request().url());
    const reply = data => route.fulfill({ json:data });
    if (pathname.endsWith('/get_my_mission_proposals')) { counts.proposals++; return reply(rows); }
    if (pathname.endsWith('/get_my_navigation_revalidations')) { counts.revalidations++; return reply([]); }
    if (pathname.endsWith('/trainer_activity_reports')) counts.reports++;
    if (pathname.endsWith('/trainer_personal_missions') && empty) return reply([]);
    if (pathname.endsWith('/respond_to_my_mission_proposal')) { rows=rows.map(row=>({...row,status:'refuse'}));return reply(true); }
    return route.fallback();
  });
  await page.route('https://dossier.example.invalid/v1/overview',route => {
    counts.dossier++;
    return miss ? route.fulfill({status:403,json:{detail:'Second facteur requis'}}) : route.fulfill({json:{
      documents:empty ? [] : [{id:'private-test',title:'Attestation fictive',kind:'rc',expiry_mode:'dated',expiry:date(-5)}],
      shares:[],partners:[],reminders:[],agreement:{accepted_at:null},
    }});
  });
  return {counts, replace: value=>{rows=value;}, deny:()=>{miss=true;}};
}
for (const width of [390,1440]) test('cinq rubriques et actions · ' + width, async ({page}) => {
  await page.setViewportSize({width,height:880}); const api=await prepare(page); await page.clock.install();
  await page.goto('/formateur/espace'); await expect(page).toHaveURL(/\/formateur\/planning$/);
  const nav = page.getByRole('navigation',{name:width===390?'Navigation mobile formateur':'Navigation espace formateur',exact:true});
  await expect(nav.getByRole('link')).toHaveCount(5);
  await expect(nav.locator('a[aria-current="page"]')).toContainText('Agenda');
  await expect(nav.getByRole('link',{name:/Missions/})).toContainText('2');
  await expect(nav.getByRole('link',{name:/[Pp]rofil/})).toContainText('1');
  const banner = page.getByRole('region',{name:'Propositions en attente'});
  await expect(banner).toContainText('1 proposition de mission');
  const summary=page.locator('.tn-actions');
  if (width === 390) {
    await expect(summary.getByRole('button')).toHaveAttribute('aria-expanded', 'false');
    await summary.getByRole('button').click();
  }
  await expect(summary).toContainText('Bilans à compléter');
  await expect(summary).toContainText('Documents à renouveler');
  await expect(summary).not.toContainText('Propositions reçues');
  await banner.getByRole('button').click();
  await expect(summary.getByRole('link',{name:/Propositions reçues/})).toBeVisible();
  await summary.getByRole('button',{name:/À traiter/}).click();
  await nav.getByRole('link',{name:/Missions/}).click();
  await expect(banner).toHaveCount(0);
  await page.getByRole('link',{name:/Bilans à compléter/}).click();
  await expect(page.getByRole('heading',{name:'1 bilan à compléter'})).toBeVisible();
  await nav.getByRole('link',{name:'Agenda'}).click();
  await expect(summary.getByRole('button')).toHaveAttribute('aria-expanded','false');
  expect(api.counts.proposals).toBe(1);
  api.replace([proposal('new')]);
  await page.clock.fastForward(61000);
  await expect(banner).toBeVisible({timeout:8000});
  await banner.getByRole('link').click();
  await page.getByRole('button',{name:'Voir la proposition'}).click();
  await page.getByRole('button',{name:'Refuser',exact:true}).click();
  await expect(banner).toHaveCount(0);
  await nav.getByRole('link',{name:'Agenda'}).click();
  const invoices = nav.getByRole('link').last();
  await expect(invoices).toHaveText(width === 390 ? 'Factures' : 'Facturation');
  await expect(invoices).toHaveAttribute('href','/formateur/factures');
  await invoices.click();
  await expect(invoices).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('heading',{name:'Fonctionnalité en cours de développement'})).toBeVisible();
  await expect(page.locator('.billing,.tn-tabs,.tn-fab,a[href^="/formateur/facturation"]')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link',{name:'Retour à mon agenda'}).click();
  await expect(page).toHaveURL(/\/formateur\/planning$/);
  await expect(nav.getByRole('link',{name:'Agenda'})).toHaveAttribute('aria-current','page');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('espace vide, parcours en cinq étapes et relecture depuis les paramètres', async ({page}) => {
  await prepare(page,{empty:true});await page.goto('/formateur/planning');
  await expect(page.getByRole('heading',{name:'Mon planning'})).toBeVisible();
  await expect(page.locator('.tn-banner,.tn-actions,.tn-count')).toHaveCount(0);
  await page.getByRole('button',{name:'Découvrir',exact:true}).click();
  const tour=page.getByRole('region',{name:'Parcours de découverte'});
  for(const [index,name] of ['Agenda','Missions','Mes OF','Mon profil','Facturation'].entries()){
    await expect(tour.getByRole('heading',{name,exact:true})).toBeVisible();
    if (name === 'Mon profil') await expect(tour).toContainText('Paramètres');
    await expect(tour).toContainText('Étape '+(index+1)+' sur 5');
    await tour.getByRole('button',{name:index===4?'Terminer':'Suivant'}).click();
  }
  await page.reload();await expect(page.locator('.tn-tour-offer')).toHaveCount(0);
  await page.getByRole('link',{name:/^(Mon profil|Profil)$/}).click();
  await page.getByRole('link',{name:'Paramètres',exact:true}).click();
  await expect(page.getByText(`Version V${version}`, { exact: true })).toBeVisible();
  await page.getByRole('button',{name:'Découvrir Clementplane'}).click();
  await expect(tour).toContainText('Étape 1 sur 5');
});
test('un compte OF ne charge aucun compteur privé de formateur', async ({page}) => {
  const api=await fixture(page,'organization',true);
  let reads=0;
  page.on('request',req=>{ if(/get_my_navigation_revalidations|dossier\.example\.invalid\/v1\/overview/.test(req.url()))reads++; });
  await page.goto('/listing');
  await expect(page.locator('.app-sidebar')).toBeVisible();
  await expect(page.locator('.tn-menu,.tn-bottom,.tn-banner')).toHaveCount(0);
  expect(reads).toBe(0);expect(api.privateReads()).toBe(0);
});

test('le tableau de bord administrateur conserve sa navigation propre', async ({page}) => {
  await fixture(page,'organization',true);
  await page.route('**/rest/v1/rpc/is_platform_admin',r => r.fulfill({json:true}));
  await page.route('**/rest/v1/rpc/admin_dashboard_stats',r => r.fulfill({json:{}}));
  await page.route('**/rest/v1/rpc/admin_pwa_stats',r => r.fulfill({json:{}}));
  await page.goto('/admin'); await expect(page.getByRole('heading',{name:'Dashboard Admin'})).toBeVisible();
  await expect(page.locator('.tn-menu,.tn-bottom,.tn-banner')).toHaveCount(0);
});

test('lien direct hors première page et commentaire de revalidation protégé jusqu’à confirmation', async ({page}) => {
  await fixture(page, 'organization');
  const target = '00000000-0000-4000-8000-000000000910';
  let pending = true;
  let detailReads = 0;
  let comment = '';
  await page.route(url, route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const reply = json => route.fulfill({ json });
    if (pathname.endsWith('/get_my_mission_proposals')) {
      if (searchParams.get('mission_id') !== 'eq.' + target) return reply([]);
      detailReads++;
      return reply([{ ...proposal(target), status:'affecte', mission_title:'Mission hors première page' }]);
    }
    if (pathname.endsWith('/get_my_pending_mission_change')) {
      return reply(pending ? [{ request_id:'revalidation-test', response_status:'pending', changes:[] }] : []);
    }
    if (pathname.endsWith('/respond_to_my_mission_change')) {
      comment = route.request().postDataJSON().p_comment;
      pending = false;
      return reply(true);
    }
    return route.fallback();
  });
  await page.goto('/formateur/missions/' + target);
  const input = page.getByPlaceholder('Une précision sur votre décision…');
  await input.fill('Horaires de recette confirmés');
  await expect(page.locator('html')).toHaveAttribute('data-trainer-draft', 'true');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('link',{name:'Agenda', exact:true}).click();
  await expect(input).toHaveValue('Horaires de recette confirmés');
  await page.getByRole('button',{name:'Accepter les nouvelles conditions'}).click();
  await expect(input).toHaveCount(0);
  expect(comment).toBe('Horaires de recette confirmés');
  await expect(page.locator('html')).not.toHaveAttribute('data-trainer-draft', 'true');
  expect(detailReads).toBe(2);
});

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

import { test, expect } from '@playwright/test';

// UI integration with a simulated API, never a substitute for SQL/RLS or connected staging acceptance.
async function fakeTrainerApi(page, fixtureDate) {
  let rows=[];let failNext=false;let sends=0;
  const user={id:'20000000-0000-0000-0000-000000000001',email:'alex@example.invalid',aud:'authenticated',role:'authenticated'};
  const expiresAt = Math.floor(fixtureDate.getTime() / 1000) + 36000;
  const token=[Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,exp:expiresAt,role:'authenticated'})).toString('base64url'),'test'].join('.');
  await page.addInitScript(({user,token,expiresAt})=>{localStorage.setItem('sb-example-auth-token',JSON.stringify({access_token:token,refresh_token:'fake',expires_at:expiresAt,expires_in:36000,token_type:'bearer',user}));sessionStorage.setItem('timeforma_active_space','trainer');localStorage.setItem('clementplane_pwa_install_dismissed_at',String(Date.now()));},{user,token,expiresAt});
  await page.route('https://example.supabase.co/**',async route=>{
    const req=route.request();const url=new URL(req.url());const path=url.pathname;
    let data=[];let status=200;
    if(path.endsWith('/functions/v1/google-calendar')) {
      // Status checks are read-only. A personal mission must never start OAuth or send mail.
      expect(req.postDataJSON().action).toBe('status');
      data={mode:'disabled',status:'disconnected'};
    }
    else if(path.includes('/functions/')) {sends++;data={success:true};}
    else if(path.endsWith('/auth/v1/user'))data=user;
    else if(path.endsWith('/profiles'))data={id:user.id,first_name:'Alex',last_name:'Démo'};
    else if(path.endsWith('/trainers'))data={id:'10000000-0000-0000-0000-000000000001',prenom:'Alex',nom:'Démo',statut:'actif'};
    else if(path.endsWith('/trainer_personal_missions')) {
      const id=url.searchParams.get('id')?.slice(3);
      if(req.method()==='POST'||req.method()==='PATCH') {
        if(failNext){failNext=false;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Test failure'})});}
        const input=req.postDataJSON();const now=new Date().toISOString();
        if(req.method()==='POST'){data={...input,status:'confirmed',revision:1,created_at:now,updated_at:now};rows.push(data);}
        else {const row=rows.find(r=>r.id===id);Object.assign(row,input,{revision:row.revision+1,updated_at:now,cancelled_at:input.status==='cancelled'?now:null});data=row;}
      } else data=id?rows.find(r=>r.id===id)||null:rows;
    }
    else if(path.endsWith('/get_my_trainer_commitments_with_mission'))data=rows.filter(r=>r.status==='confirmed').flatMap(r=>r.dates.map(d=>({day:d.date,status:'mission',mission_id:r.id,mission_formateur_id:null,mission_title:r.title,organization_name:'Mission personnelle'})));
    else if(path.endsWith('/is_platform_admin'))data=false;
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  });
  return {fail:()=>{failNext=true;},rows:()=>rows,sends:()=>sends};
}
for (const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
  test(`personal mission lifecycle ${viewport.width}px (API simulated)`,async({page})=>{
    await page.setViewportSize(viewport);
    // Keep the fixture's 20th/21st in the future even when CI runs after the 21st.
    const date=new Date();
    const fixtureDate = new Date(date.getFullYear(), date.getMonth(), 10, 12);
    await page.clock.setFixedTime(fixtureDate);
    const api = await fakeTrainerApi(page, fixtureDate);
    const day=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-20`;
    await page.goto('/formateur/missions');
    await page.getByRole('link',{name:'Ajouter une mission',exact:true}).click();
    await page.getByLabel('Client final *').fill('Entreprise cliente fictive');
    await page.getByLabel('Formation',{exact:true}).fill('SST — groupe du matin');
    await page.getByLabel('Date 1',{exact:true}).fill(day);
    await page.getByLabel('Début 1',{exact:true}).fill('09:00');await page.getByLabel('Fin 1',{exact:true}).fill('12:00');
    await page.getByRole('button',{name:'Ajouter une date'}).click();
    await page.getByLabel('Date 2',{exact:true}).fill(day.slice(0,8)+'21');
    await page.getByLabel('Donneur d’ordre').fill('Atelier Démo');
    await page.getByLabel('Nom du site').fill('Centre Démo');
    await page.getByLabel('Adresse').fill('10 rue de la Formation');
    await page.getByLabel('Code postal *').fill('93200');
    await page.getByLabel('Ville *').fill('Saint-Denis');
    await page.getByLabel('Notes privées').fill('Note confidentielle fictive');
    api.fail();await page.getByRole('button',{name:'Enregistrer la mission',exact:true}).click();
    await expect(page.getByRole('alert')).toContainText('Vos saisies sont conservées');
    await expect(page.getByLabel('Client final *')).toHaveValue('Entreprise cliente fictive');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:`test-results/personal-form-${viewport.width}.png`,fullPage:true});
    await page.getByRole('button',{name:'Enregistrer la mission',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Ajouter ce donneur d’ordre à Mes OF ?'})).toBeVisible();
    if(viewport.width<600){
      await page.getByRole('button',{name:'Oui, l’ajouter'}).click();
      await expect(page).toHaveURL(/\/formateur\/mes-of\?ajouter=1&nom=Atelier(?:%20|\+)D%C3%A9mo/);
      await page.goBack();
      await expect(page.getByRole('dialog',{name:'Ajouter ce donneur d’ordre à Mes OF ?'})).toBeVisible();
    }
    await page.getByRole('button',{name:'Non, merci'}).click();
    await expect(page.getByRole('heading',{name:'SST — groupe du matin',exact:true})).toBeVisible();
    await page.reload();await expect(page.getByText('Note confidentielle fictive',{exact:true})).toBeVisible();
    await page.getByRole('link',{name:'Modifier',exact:true}).click();
    await page.getByLabel('Formation',{exact:true}).fill('SST modifiée');
    await page.getByRole('button',{name:'Enregistrer les modifications'}).click();
    await expect(page.getByRole('heading',{name:'SST modifiée'})).toBeVisible();
    await page.goto('/formateur/espace');
    await page.getByRole('link',{name:'Ouvrir ma mission personnelle'}).click();
    await expect(page.getByRole('heading',{name:'SST modifiée'})).toBeVisible();
    await page.goto('/formateur/disponibilites');
    if(viewport.width<600) await page.getByRole('button',{name:/20 Mission confirmée/}).click();
    await page.getByRole('link',{name:'Voir la mission',exact:true}).first().click();
    await expect(page.getByRole('heading',{name:'SST modifiée'})).toBeVisible();
    await page.goto('/formateur/planning');
    await expect(page.locator('.trainer-planning-summary__item').filter({hasText:'confirmée'}).locator('strong')).toHaveText('1');
    await page.locator('.trainer-planning-day').filter({hasText:'SST modifiée'}).first().click();
    const daySummary=page.locator('.planning-day-summary').filter({hasText:'SST modifiée'});
    await expect(daySummary).toContainText('Client final');
    await expect(daySummary).toContainText('Entreprise cliente fictive');
    await expect(daySummary).toContainText('Donneur d’ordre');
    await expect(daySummary).toContainText('Atelier Démo');
    await expect(daySummary).toContainText('Centre Démo, 10 rue de la Formation, 93200 Saint-Denis');
    await expect(daySummary).not.toContainText('93200 Saint-Denis 93200 Saint-Denis');
    await page.getByRole('link',{name:'Voir la mission'}).click();
    await expect(page.getByRole('heading',{name:'SST modifiée'})).toBeVisible();
    await page.screenshot({path:`test-results/personal-detail-${viewport.width}.png`,fullPage:true});
    await page.getByRole('button',{name:'Annuler la mission',exact:true}).click();
    await page.getByRole('button',{name:'Confirmer l’annulation',exact:true}).click();
    await expect(page.getByText('Annulée',{exact:true})).toBeVisible();
    await page.goto('/formateur/planning');await expect(page.locator('.trainer-planning-summary__item').filter({hasText:'confirmée'}).locator('strong')).toHaveText('0');
    expect(api.rows()).toHaveLength(1);expect(api.sends()).toBe(0);
  });
}


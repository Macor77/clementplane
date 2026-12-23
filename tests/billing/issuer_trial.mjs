import assert from 'node:assert/strict';
import {expect} from '@playwright/test';

export async function testIssuers({page,base,first,second,assignment,operator,financialReads}){
  const billing=base+'/formateur/facturation',mission=base+'/formateur/missions/'+assignment;
  const issuer=page.getByRole('combobox',{name:'Entreprise émettrice',exact:true});
  const workspace=page.locator('.billing');
  const label=page.getByLabel('Désignation',{exact:true});
  const price=page.getByLabel('Prix unitaire HT (€)');
  const invoice=page.getByRole('link',{name:'Facturer la prestation',exact:true});
  const resume=page.getByRole('link',{name:'Reprendre le brouillon',exact:true});
  const viewport=page.viewportSize();
  const tabs=page.locator('.tn-tabs');
  const series=page.getByRole('region',{name:'Numérotation des factures'});
  const reads=[];
  // The two businesses have the same name. Check which IDs actually reach the gateway.
  function track(request){
    const url=new URL(request.url()),path=url.pathname.replace(/^\/rest\/v1/,'');
    if(path==='/settings'||path==='/invoice_list'){
      const id=url.searchParams.get(path==='/settings'?'id':'entity_id');
      reads.push([path,id?.replace(/^eq\./,'')]);
    }else if(request.method()==='POST'&&['/rpc/document','/rpc/save_draft'].includes(path)){
      reads.push([path,request.postDataJSON().p_entity]);
    }
  }
  function noWorkspaceSince(index){
    assert.deepEqual(financialReads.slice(index).filter(path=>
      ['/settings','/invoice_list','/rpc/document','/rpc/save_draft'].includes(path)),[]);
  }
  async function checkChoice(){
    await expect(issuer).toBeVisible();
    await expect(issuer).toHaveValue('');
    for(const [id,siren] of [[first,/000\s*000\s*000/],[second,/000\s*000\s*099/]]){
      const option=issuer.locator('option[value="'+id+'"]');
      await expect(option).toContainText('Atelier fictif');
      await expect(option).toContainText(siren);
    }
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      await expect(issuer).toBeVisible();
      assert.ok(await issuer.evaluate(el=>{
        const box=el.getBoundingClientRect();
        return box.left>=-1&&box.right<=window.innerWidth+1;
      }),'sélecteur de l’entreprise à '+width+' px');
    }
    await page.setViewportSize(viewport);
  }
  async function checkTab(suffix){
    await expect(page).toHaveURL(billing+suffix+'?emetteur='+second);
    await expect(issuer).toHaveValue(second);
  }
  page.on('request',track);
  try{
    const beforeChoice=financialReads.length;
    await page.goto(billing);
    await checkChoice();
    await expect(workspace).not.toContainText('TEST-1');
    noWorkspaceSince(beforeChoice);
    assert.deepEqual(reads,[]);

    await issuer.selectOption(second);
    await checkTab('');
    await expect(page.getByRole('button',{name:'Nouvelle facture'})).toBeVisible();
    await expect(workspace).not.toContainText('TEST-1');
    await tabs.getByRole('link',{name:'Clients',exact:true}).click();
    await checkTab('/clients');
    await expect(workspace).toContainText('Client fictif');
    await tabs.getByRole('link',{name:'Paramètres de facturation',exact:true}).click();
    await checkTab('/parametres');
    await expect(series).toContainText('ALT-0001');
    await page.reload();
    await checkTab('/parametres');
    await expect(series).toContainText('ALT-0001');

    await page.goto(mission);
    await checkChoice();
    await expect(invoice).toHaveCount(0);
    await issuer.selectOption(second);
    await invoice.click();
    await expect(issuer).toHaveValue(second);
    await expect(label).toHaveValue('Atelier OF fictif');
    await expect(price).toHaveValue('180');
    const params=new URL(page.url()).searchParams;
    assert.equal(params.get('emetteur'),second);
    assert.equal(params.get('mission'),assignment);
    const changed='Atelier OF · deuxième entreprise';
    await label.fill(changed);
    await page.getByRole('button',{name:'Enregistrer le brouillon'}).click();
    await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
    await expect(page).toHaveURL(url=>url.searchParams.get('emetteur')===second&&
      !!url.searchParams.get('piece')&&url.searchParams.get('piece')!=='new');
    const draft=new URL(page.url()).searchParams.get('piece');

    await page.goto(mission);
    await expect(resume).toBeVisible();
    await expect(invoice).toHaveCount(0);
    const link=new URL(await resume.getAttribute('href'),base);
    assert.equal(link.searchParams.get('piece'),draft);
    assert.equal(link.searchParams.get('emetteur'),second);
    await resume.click();
    await expect(issuer).toHaveValue(second);
    await expect(label).toHaveValue(changed);
    await expect(price).toHaveValue('180');
    for(const path of ['/settings','/invoice_list','/rpc/save_draft','/rpc/document'])
      assert.ok(reads.some(([name])=>name===path),path);
    for(const [path,id] of reads)assert.equal(id,second,path);

    await operator('FIXTURE_ISSUERS_OFF');
    const beforeReturn=financialReads.length,readCount=reads.length;
    await page.goto(link.href);
    await expect(workspace).toContainText('Entreprise indisponible');
    await expect(workspace).not.toContainText(/TEST-1|ALT-0001|180,00/);
    await expect(price).toHaveCount(0);
    await expect(label).toHaveCount(0);
    noWorkspaceSince(beforeReturn);
    assert.equal(reads.length,readCount);

    await page.goto(billing);
    await expect(workspace).toContainText('TEST-1');
    await expect(issuer).toHaveCount(0);
    const remaining=reads.slice(readCount);
    assert.ok(remaining.some(([name])=>name==='/invoice_list'));
    for(const [path,id] of remaining)assert.equal(id,first,path);
    console.log('PASS entreprises homonymes · choix explicite, navigation, mission OF, reprise du bon brouillon et refus du lien révoqué.');
  }finally{
    page.off('request',track);
    if(!page.isClosed())await page.setViewportSize(viewport);
  }
}

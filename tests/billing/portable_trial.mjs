import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,symlink,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {exportDirectory,transferFixtures,verifyDirectory} from '../../services/billing/portable.mjs';

function portableSource(){
  const entity=randomUUID(),id=randomUUID(),party={name:'Entreprise fictive',siren:'000000001',address:'Rue test'};
  const snapshot={simulation:true,number:'T1',kind:'invoice',issued_at:'2026-12-10T10:00:00Z',seller:party,buyer:party,
    amounts:{net:10,tax:2,gross:12,lines:[],vat_breakdown:{}}};
  const bytes=Buffer.from(JSON.stringify(snapshot));
  return {entity:{id:entity},format:'clementplane-billing-fixture-v1',documents:[{entity_id:entity,id,status:'issued',snapshot}],
    archives:[{document_id:id,format:'snapshot-json-v1',base64:bytes.toString('base64'),
      sha256:createHash('sha256').update(bytes).digest('hex')}],dispatches:[]};
}

function indexedSeries(opening=99,digits=4){
  const bundle=portableSource(),sample=bundle.documents[0].snapshot,entity=bundle.entity.id;
  bundle.entity.siren=sample.seller.siren;
  const start={prefix:'FA-',last_value:opening,date:opening?'2026-12-09':null,min_digits:digits};
  bundle.access_history=[{change:'series.INSERT',entity_id:entity,details:start}];
  bundle.series={entity_id:entity,prefix:'FA-',last_value:opening+2,last_issue_date:'2026-12-12',min_digits:digits};
  bundle.documents=[];bundle.archives=[];
  // Reverse order on purpose. The order of exported IDs is not chronological.
  for(const i of [2,1]){
    const number='FA-'+String(opening+i).padStart(digits,'0'),id=randomUUID(),issued_on='2026-12-1'+i;
    const snapshot={...sample,issued_on,issued_at:issued_on+'T12:00:00Z',number};
    bundle.documents.push({entity_id:entity,id,status:'issued',kind:snapshot.kind,number,snapshot});
    const bytes=Buffer.from(JSON.stringify(snapshot));
    bundle.archives.push({document_id:id,format:'snapshot-json-v1',base64:bytes.toString('base64'),
      sha256:createHash('sha256').update(bytes).digest('hex')});
  }
  bundle.documents.push({entity_id:entity,id:randomUUID(),status:'draft',number:null});
  for(const name of ['events','actions','report_drafts','sandbox_attempts','sandbox_links','customers','missions',
    'applied_deposits','exports','transmission_events','evidence','bank_history','report_status','manual_handoffs'])
    bundle[name]=[];
  bundle.recovery_index_version=2;bundle.event_index_version=1;
  bundle.recovery_index={entity_id:entity,counts:Object.fromEntries(Object.entries(bundle)
    .filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length])),
    archives:Object.fromEntries(bundle.archives.map(a=>[a.document_id,a.sha256])),
    dispatches:{},payments:{},evidence:{},manual_handoffs:{}};
  return bundle;
}

test('transfert après reprise, suite numérique indépendante du tri, des brouillons et des zéros initiaux',async()=>{
  const old=indexedSeries(0,1);
  delete old.series.min_digits;delete old.access_history[0].details.min_digits;
  for(const bundle of [indexedSeries(),indexedSeries(9999),old]){
    const sent=[];
    await transferFixtures(bundle,bundle.entity.id,entry=>sent.push(entry));
    assert.equal(sent.filter(entry=>entry.format==='pdf').length,2);
  }
});

test('interrompt la restitution avant le premier fichier si le compteur ou la chronologie divergent',async()=>{
  for(const change of [
    b=>{b.series.last_value++;},
    b=>{b.series.last_issue_date='2026-12-10';},
    b=>{b.access_history[0].details.date='2026-12-12';},
    b=>{b.access_history[0].details.prefix='AV-';},
    b=>{delete b.access_history[0].details.min_digits;},
    b=>{b.series.min_digits=0;},
    b=>{b.series.last_value=Number.MAX_SAFE_INTEGER;},
    b=>{b.access_history[0].details.last_value=100;},
    b=>{b.access_history[0].change='memberships.INSERT';},
    b=>{b.documents[0].snapshot.issued_on='2026-02-31';},
    b=>{b.documents[0].snapshot.issued_on='2026-12-10';},
    b=>{b.documents[0].number=b.documents[0].snapshot.number='FA-0100';},
    b=>{b.documents[0].number=b.documents[0].snapshot.number='FA-0102';},
    b=>{b.documents[2].number='FA-0102';},
    b=>{b.documents[2].snapshot=b.documents[1].snapshot;},
  ]){
    const bundle=indexedSeries();
    change(bundle);
    let sent=0;
    await assert.rejects(transferFixtures(bundle,bundle.entity.id,()=>sent++),/Série|Numéro|Date de la dernière/);
    assert.equal(sent,0);
  }
});

test('dossier privé réservé à un seul export, vérification sans écriture et reprise après interruption',async()=>{
  const first=portableSource(),other=portableSource(),entity=first.entity.id;
  const dir=await mkdtemp(join(tmpdir(),'billing-resume-'));
  const files=async()=>Promise.all((await readdir(dir)).sort().map(async name=>[name,await readFile(join(dir,name))]));
  try{
    const result=await exportDirectory(first,entity,dir);
    const check=()=>verifyDirectory(dir,entity,result.receipt);
    const before=await files();
    assert.deepEqual((await check()).documents,result.documents);
    await assert.rejects(verifyDirectory(dir,entity,'0'.repeat(64)),/Reçu/);
    await assert.rejects(verifyDirectory(dir,other.entity.id,result.receipt),/entreprise/);
    await assert.rejects(exportDirectory(other,other.entity.id,dir),/version différente/);
    await assert.rejects(exportDirectory({...first,events:[]},entity,dir),/version différente/);
    assert.deepEqual(await files(),before);
    const pdf=join(dir,first.documents[0].id+'.pdf');
    await unlink(pdf);
    await assert.rejects(check(),{code:'ENOENT'});
    await unlink(join(dir,'manifest.json'));
    await assert.rejects(check(),{code:'ENOENT'});
    await assert.rejects(exportDirectory(other,other.entity.id,dir),/version différente/);
    assert.deepEqual(await exportDirectory(first,entity,dir),result);
    assert.deepEqual(await files(),before);
    await writeFile(join(dir,'intrus.txt'),'fictif');
    await assert.rejects(check(),/inattendu/);
    await unlink(join(dir,'intrus.txt'));
    await writeFile(pdf,'incomplet');
    await assert.rejects(check(),/empreinte/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('un dossier déjà rempli ou un lien ne reçoit aucune copie',async()=>{
  const first=portableSource(),entity=first.entity.id;
  const dir=await mkdtemp(join(tmpdir(),'billing-private-'));
  try{
    const destination=join(dir,'existant');
    await writeFile(destination,'ne pas écraser');
    await assert.rejects(exportDirectory(first,entity,dir),/dossier privé vide/);
    assert.deepEqual(await readdir(dir),['existant']);
    if(process.platform!=='win32'){
      await symlink(destination,join(dir,'.lot.json'));
      await assert.rejects(exportDirectory(first,entity,dir),/lié/);
      assert.equal(await readFile(destination,'utf8'),'ne pas écraser');
    }
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('deux entreprises en concurrence ne peuvent pas mélanger leurs fichiers',async()=>{
  const pair=[portableSource(),portableSource()];
  const dir=await mkdtemp(join(tmpdir(),'billing-two-'));
  try{
    const results=await Promise.allSettled(pair.map(b=>exportDirectory(b,b.entity.id,dir)));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const i=results.findIndex(r=>r.status==='fulfilled');
    const manifest=await verifyDirectory(dir,pair[i].entity.id,results[i].value.receipt);
    assert.equal(manifest.documents.length,2);
    assert.ok(manifest.documents.every(item=>item.documentId===pair[i].documents[0].id));
    assert.equal((await readdir(dir)).length,4);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('avant de transférer une série, refuser un rejet déplacé ou un original incohérent en fin de lot',async()=>{
  const entity=randomUUID();
  const party={name:'Entreprise fictive',address:'Rue du test',siren:'000000001'};
  const source={entity:{id:entity},format:'clementplane-billing-fixture-v1',event_index_version:1,documents:[],archives:[],
    dispatches:[],transmission_events:[]};
  const hash=b=>createHash('sha256').update(b).digest('hex');
  for(const [n,code] of ['fr:203','fr:213'].entries()){
    const id=randomUUID(),number='TEST-'+n;
    const snapshot={simulation:true,number,kind:'invoice',issued_at:'2026-12-10T10:00:00Z',
      seller:party,buyer:party,amounts:{net:10,tax:2,gross:12,lines:[],vat_breakdown:{}}};
    const xml=Buffer.from('<Invoice>'+number+'</Invoice>'),json=Buffer.from(JSON.stringify(snapshot));
    source.documents.push({entity_id:entity,id,status:'issued',snapshot});
    source.archives.push({document_id:id,format:'snapshot-json-v1',base64:json.toString('base64'),sha256:hash(json)});
    source.dispatches.push({document:id,plan:{channel:'platform'},event_codes:{[n+1]:code},
      xml_base64:xml.toString('base64'),sha256:hash(xml)});
    source.transmission_events.push({entity_id:entity,document_id:id,provider:'superpdp-sandbox',event_id:String(n+1),code});
  }
  const normal=await transferFixtures(source,entity,()=>{});
  assert.equal(normal.documents.length,6);
  for(const alter of [
    b=>{b.transmission_events[1].document_id=b.documents[0].id;},
    b=>{b.transmission_events[1].entity_id=randomUUID();},
    b=>{b.transmission_events[1].provider='brevo-fixture';},
    b=>{b.transmission_events[1].code='fr:203';},
    b=>b.transmission_events.pop(),
    b=>b.transmission_events.push(b.transmission_events[1]),
    b=>{delete b.dispatches[1].event_codes;},
    b=>{for(const entry of b.dispatches)delete entry.event_codes;},
    b=>{b.event_index_version=2;},
    b=>b.dispatches.push(b.dispatches[1]),
    b=>b.documents.push(b.documents[0]),
    b=>{b.dispatches[1].sha256='0'.repeat(64);},
    b=>{b.archives[1].sha256='0'.repeat(64);},
  ]){
    const bundle=structuredClone(source),seen=[];
    alter(bundle);
    await assert.rejects(transferFixtures(bundle,entity,item=>seen.push(item)));
    assert.deepEqual(seen,[]);
  }
});

for(const kind of ['PDF','e-mail']){
  test(`une erreur de préparation du dernier ${kind} ne remet aucun fichier et ne crée pas de dossier`,async()=>{
    const bundle=indexedSeries(),entity=bundle.entity.id,doc=bundle.documents[1];
    doc.snapshot.print_layout=2;
    doc.snapshot.buyer={...doc.snapshot.buyer,name:kind==='PDF'?'Client Łódź':'Client fictif',email:'client@example.invalid'};
    doc.snapshot.fiscal={email_consent:kind==='PDF'};
    const bytes=Buffer.from(JSON.stringify(doc.snapshot));
    const sha256=createHash('sha256').update(bytes).digest('hex');
    Object.assign(bundle.archives[1],{base64:bytes.toString('base64'),sha256});
    bundle.recovery_index.archives[doc.id]=sha256;
    bundle.dispatches.push({document:doc.id,plan:{channel:'email'},event_codes:{},sha256:null});
    bundle.recovery_index.dispatches[doc.id]=['email',null];
    bundle.recovery_index.counts.dispatches=1;

    const check=error=>{
      assert.match(error.message,/pièce 2 du lot/);
      assert.ok(error.message.includes(kind));
      assert.doesNotMatch(error.message,/Client|Ł|client@example|WinAnsi|BILLING_|FA-/);
      return true;
    };
    const sent=[];
    await assert.rejects(transferFixtures(bundle,entity,entry=>sent.push(entry)),check);
    assert.deepEqual(sent,[]);
    const parent=await mkdtemp(join(tmpdir(),'billing-preflight-'));
    try {
      await assert.rejects(exportDirectory(bundle,entity,join(parent,'lot')),check);
      assert.deepEqual(await readdir(parent),[]);
    } finally {await rm(parent,{recursive:true,force:true});}
  });
}

test('restitue le même PDF et son enveloppe e-mail avec manifeste, détecte un changement de pièce',async()=>{
  const party={name:'Atelier fictif',address:'Rue du test',siren:'000000001',email:'client@example.invalid'};
  const snapshot={simulation:true,number:'T1',kind:'invoice',issued_at:'2026-12-10T10:00:00Z',seller:party,buyer:party,
    fiscal:{email_consent:true},amounts:{net:10,tax:2,gross:12,lines:[],vat_breakdown:{}}};
  const documentId=randomUUID(),entity=randomUUID(),json=Buffer.from(JSON.stringify(snapshot));
  const bundle={entity:{id:entity},format:'clementplane-billing-fixture-v1',documents:[{entity_id:entity,id:documentId,status:'issued',snapshot}],
    archives:[{document_id:documentId,format:'snapshot-json-v1',base64:json.toString('base64'),sha256:createHash('sha256').update(json).digest('hex')}],
    dispatches:[{document:documentId,plan:{channel:'email'}}]};
  const dir=await mkdtemp(join(tmpdir(),'billing-exit-'));
  try {
    const manifest=await exportDirectory(bundle,entity,dir);assert.equal(manifest.documents.length,3);
    const mail=JSON.parse(await readFile(join(dir,documentId+'.mail.json'),'utf8'));
    assert.ok((await readFile(join(dir,documentId+'.pdf'))).equals(Buffer.from(mail.attachment[0].content,'base64')));
    assert.deepEqual(await exportDirectory(bundle,entity,dir),manifest);
    await assert.rejects(exportDirectory(bundle,randomUUID(),dir),/Entreprise/);
    await writeFile(join(dir,documentId+'.pdf'),'copie modifiée');
    await assert.rejects(exportDirectory(bundle,entity,dir),/version différente/);
    assert.equal(await readFile(join(dir,documentId+'.pdf'),'utf8'),'copie modifiée');
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('modèle A4 groupé, logo incorporé et réédition identique de la pièce figée',async()=>{
  const {renderInvoicePdf}=await import('../../services/billing/pdf.mjs');
  const {PDFDocument,PDFName,PDFDict}=await import('pdf-lib');
  const seller={name:'Camille Martin',address:'12 rue des Lilas\n77500 Chelles',siren:'000000001',
    print_identity:{status:'ei',logo:{w:2,h:1,rgb:'FDh4FDh4'}}};
  const buyer={name:'OF Cap Formation',address:'8 rue de la Formation\n75012 Paris',siren:'000000002'};
  const line={label:'Atelier prévention',quantity:1,unit:'session',unit_price:25.1234,discount_pct:10,vat_rate:20,
    regime:'standard',net:22.61,tax:4.52,service_dates:['2026-12-10'],final_client:'Ateliers du Parc',city:'Chelles',postal_prefix:'77'};
  const snapshot={simulation:true,print_layout:2,kind:'invoice',number:'TEST-8',issued_on:'2026-12-11',
    issued_at:'2026-12-11T12:00:00Z',due_date:'2027-01-10',seller,buyer,terms:'Virement à 30 jours.',
    amounts:{net:904.40,tax:180.88,gross:1085.28,lines:Array.from({length:40},(_,i)=>({...line,label:i+1+' · '+line.label})),
      vat_breakdown:{'20':{regime:'standard',rate:20,net:904.4,tax:180.88}}}};
  const bytes=await renderInvoicePdf(snapshot);
  const pdf=await PDFDocument.load(bytes);
  const pages=pdf.getPages();
  assert.ok(pages.length>1 && pages.length<10);
  assert.ok(pages.every(page=>Math.abs(page.getWidth()-595.28)<.01));
  const images=pages[0].node.Resources().lookup(PDFName.of('XObject'),PDFDict);
  assert.ok(images.entries().some(([,ref])=>String(pdf.context.lookup(ref).dict.get(PDFName.of('Subtype')))==='/Image'));
  assert.deepEqual(await renderInvoicePdf(snapshot),bytes);
});

test('dépôt manuel · copie privée, réservation, déclaration et compatibilité de l’inventaire',async()=>{
  const bundle=portableSource(),entity=bundle.entity.id,doc=bundle.documents[0],id=doc.id;
  Object.assign(doc,{number:'T1',kind:'invoice'});
  doc.snapshot.issued_on='2026-12-10';
  const json=Buffer.from(JSON.stringify(doc.snapshot));
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  Object.assign(bundle.archives[0],{base64:json.toString('base64'),sha256:sha(json)});
  bundle.entity.siren=doc.snapshot.seller.siren;
  Object.assign(bundle,{series:{entity_id:entity,prefix:'T',last_value:1,last_issue_date:'2026-12-10'},
    event_index_version:1,recovery_index_version:1});
  for(const name of ['events','actions','report_drafts','sandbox_attempts','sandbox_links','access_history','customers',
    'missions','applied_deposits','exports','transmission_events','evidence','bank_history','report_status'])bundle[name]=[];
  bundle.access_history.push({entity_id:entity,change:'series.INSERT',details:{prefix:'T',last_value:0,date:null}});
  bundle.recovery_index={entity_id:entity,archives:{[id]:sha(json)},dispatches:{},payments:{},evidence:{},
    counts:Object.fromEntries(Object.entries(bundle).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length]))};
  const legacy=await transferFixtures(bundle,entity,()=>{});
  assert.deepEqual(legacy.documents.map(d=>d.format),['json','pdf']);
  bundle.recovery_index_version=2;
  const xml=Buffer.from('<Invoice>T1</Invoice>');
  const m={entity_id:entity,document_id:id,phase:'reserved',day:null,reference:null,sha256:sha(xml),xml_base64:xml.toString('base64')};
  bundle.manual_handoffs=[m];
  bundle.recovery_index.counts.manual_handoffs=1;
  for(const declared of [false,true]){
    if(declared)Object.assign(m,{phase:'declared',day:'2026-12-12',reference:'DÉMO-7'});
    bundle.recovery_index.manual_handoffs={[id]:[sha(xml),m.phase,m.day,m.reference]};
    const dir=await mkdtemp(join(tmpdir(),'billing-handoff-'));
    try{
      const result=await exportDirectory(bundle,entity,dir);
      assert.deepEqual(await exportDirectory(bundle,entity,dir),result);
      assert.ok(xml.equals(await readFile(join(dir,id+'.xml'))));
      const path=join(dir,id+'.handoff.json');
      const declaration=JSON.parse(await readFile(path));
      assert.deepEqual(declaration,{simulation:true,entity_id:entity,document_id:id,phase:m.phase,day:m.day,
        reference:m.reference,sha256:sha(xml)});
      await writeFile(path,'{}');
      await assert.rejects(verifyDirectory(dir,entity,result.receipt),/empreinte/);
    }finally{await rm(dir,{recursive:true,force:true});}
  }
});

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
function replacePdf(bundle,i,bytes){
  const copy=bundle.pdf_copies[i];
  copy.base64=bytes.toString('base64');
  copy.sha256=sha256(bytes);
  bundle.recovery_index.pdf_copies[copy.document_id]=[copy.source_sha256,copy.sha256];
}

async function indexedPdfs(count=2){
  const {PDFDocument}=await import('pdf-lib');
  const bundle=indexedSeries(),index=bundle.recovery_index;
  bundle.recovery_index_version=3;
  bundle.pdf_copies=[];
  index.pdf_copies={};
  index.counts.pdf_copies=count;
  for(let i=0;i<count;i++){
    const doc=bundle.documents[i];
    // This name is not supported by the legacy renderer. A re-render would fail.
    Object.assign(doc.snapshot,{pdf_archive:1,buyer:{name:'Atelier Łódź',address:'Rue test',email:'client@example.invalid'},
      fiscal:{email_consent:true}});
    const source=Buffer.from(JSON.stringify(doc.snapshot));
    const source_sha256=sha256(source);
    Object.assign(bundle.archives[i],{base64:source.toString('base64'),sha256:source_sha256});
    index.archives[doc.id]=source_sha256;
    const pdf=await PDFDocument.create({updateMetadata:false});
    pdf.addPage().drawText('Document de recette '+doc.number);
    bundle.pdf_copies.push({entity_id:bundle.entity.id,document_id:doc.id,source_sha256});
    replacePdf(bundle,i,Buffer.concat([await pdf.save(),Buffer.from('\r\n')]));
  }
  const doc=bundle.documents[0];
  bundle.dispatches.push({document:doc.id,plan:{channel:'email'},event_codes:{},sha256:null,xml_base64:null});
  index.dispatches[doc.id]=['email',null];
  index.counts.dispatches=1;
  return bundle;
}

test('restitue les octets du PDF archivé et de sa pièce jointe, y compris dans un lot mixte',async()=>{
  for(const count of [1,2]){
    const bundle=await indexedPdfs(count),entity=bundle.entity.id;
    const copies=new Map(bundle.pdf_copies.map(c=>[c.document_id,Buffer.from(c.base64,'base64')]));
    bundle.pdf_copies.reverse();
    const dir=await mkdtemp(join(tmpdir(),'billing-pdf-'));
    try {
      const result=await exportDirectory(bundle,entity,dir);
      assert.equal(result.documents.filter(f=>f.format==='pdf').length,2);
      for(const [id,pdf] of copies)assert.deepEqual(await readFile(join(dir,id+'.pdf')),pdf);
      const id=bundle.documents[0].id;
      const mail=JSON.parse(await readFile(join(dir,id+'.mail.json'),'utf8'));
      assert.deepEqual(Buffer.from(mail.attachment[0].content,'base64'),copies.get(id));
      assert.deepEqual(await exportDirectory(bundle,entity,dir),result);
    }finally{await rm(dir,{recursive:true,force:true});}
  }
});

test('une copie manquante, altérée, permutée ou hors entreprise suspend tout le transfert',async()=>{
  const bundle=await indexedPdfs();
  for(const damage of [
    b=>{b.pdf_copies.pop();b.recovery_index.counts.pdf_copies--;delete b.recovery_index.pdf_copies[b.documents[1].id];},
    b=>{b.pdf_copies[1]=b.pdf_copies[0];},
    b=>{b.pdf_copies[1].entity_id=randomUUID();},
    b=>{b.pdf_copies[1].document_id=b.documents[2].id;},
    b=>{b.pdf_copies[1].source_sha256=b.pdf_copies[0].source_sha256;
        b.recovery_index.pdf_copies[b.documents[1].id][0]=b.pdf_copies[1].source_sha256;},
    b=>{b.pdf_copies[1].base64=b.pdf_copies[0].base64;},
    b=>{const [a,d]=b.pdf_copies;for(const k of ['base64','sha256'])[a[k],d[k]]=[d[k],a[k]];},
    b=>{b.recovery_index.counts.pdf_copies++;},
    b=>{delete b.recovery_index.pdf_copies;},
    b=>{b.recovery_index_version=2;delete b.pdf_copies;delete b.recovery_index.pdf_copies;delete b.recovery_index.counts.pdf_copies;},
    b=>{delete b.recovery_index_version;delete b.pdf_copies;delete b.recovery_index;delete b.manual_handoffs;},
    b=>replacePdf(b,1,Buffer.from('%PDF-1.7 sans marque finale')),
    b=>replacePdf(b,1,Buffer.from('pas un PDF\n%%EOF')),
    b=>replacePdf(b,1,Buffer.concat([Buffer.from('%PDF-1.7'),Buffer.alloc(8*1024*1024),Buffer.from('%%EOF')])),
  ]){
    const altered=structuredClone(bundle),sent=[];
    damage(altered);
    await assert.rejects(transferFixtures(altered,altered.entity.id,e=>sent.push(e)));
    assert.deepEqual(sent,[]);
  }
});

test('aucune archive PDF sans marqueur explicite et aucun repli sur le rendu historique',async()=>{
  const bundle=await indexedPdfs(1);
  for(const version of [undefined,0,true,'1',2,null]){
    const b=structuredClone(bundle),doc=b.documents[0],copy=b.pdf_copies[0];
    doc.snapshot.pdf_archive=version;
    if(version===undefined)delete doc.snapshot.pdf_archive;
    const source=Buffer.from(JSON.stringify(doc.snapshot));
    Object.assign(b.archives[0],{base64:source.toString('base64'),sha256:sha256(source)});
    b.recovery_index.archives[doc.id]=copy.source_sha256=sha256(source);
    b.recovery_index.pdf_copies[doc.id][0]=copy.source_sha256;
    await assert.rejects(transferFixtures(b,b.entity.id,()=>{}));
  }
  const older=indexedSeries();
  older.pdf_copies=[];
  older.recovery_index.counts.pdf_copies=0;
  await assert.rejects(transferFixtures(older,older.entity.id,()=>{}));
});

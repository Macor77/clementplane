import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {exportDirectory} from '../../services/billing/portable.mjs';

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

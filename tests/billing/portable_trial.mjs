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

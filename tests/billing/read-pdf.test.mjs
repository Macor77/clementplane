import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readPdfCopy} from '../../services/billing/read-pdf.mjs';

const scope={entity:'one',documentId:'id',number:'FA-0001'};
const bytes=Buffer.from('%PDF-1.7\n...\n%%EOF');
const row={entity_id:'one',document_id:'id',number:'FA-0001',state:'ready',
  base64:bytes.toString('base64'),sha256:createHash('sha256').update(bytes).digest('hex')};
const call=patch=>readPdfCopy(scope,async(name,args)=>{
  assert.equal(name,'document_pdf');
  assert.deepEqual(args,{p_entity:'one',p_document:'id'});
  return {...row,...patch};
},new AbortController().signal);

test('PDF figé · attente explicite et copie vérifiée sans changement des octets',async()=>{
  assert.equal(await call({state:'pending',base64:null,sha256:null}),null);
  assert.deepEqual(Buffer.from(await call({})),bytes);
});
test('PDF figé · toute confusion de pièce, de société ou d’empreinte bloque le téléchargement',async()=>{
  for(const patch of [{entity_id:'two'},{document_id:'other'},{number:'FA-0002'},{sha256:'0'.repeat(64)},
    {base64:'YQ=='},{state:'pending'},{state:'absent'}])await assert.rejects(call(patch));
});
test('PDF figé · réponse tardive ignorée à la sortie du dossier',async()=>{
  const controller=new AbortController();
  await assert.rejects(readPdfCopy(scope,async()=>{controller.abort();return row;},controller.signal),{name:'AbortError'});
});

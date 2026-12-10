import {createHash,randomUUID} from 'node:crypto';
import {link,mkdir,readFile,unlink,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {renderInvoicePdf} from './pdf.mjs';
import {prepareInvoiceMail} from './providers/brevo-fixture.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const validId=id=>typeof id==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

function original(record,key) {
  const bytes=Buffer.from(record[key],'base64');
  if(hash(bytes)!==record.sha256)throw Error('Empreinte de l’original incorrecte');
  return bytes;
}

/** Rehearse a provider exit using an owner export. The new adapter receives verified bytes. */
export async function transferFixtures(bundle,expectedEntity,accept) {
  if(!validId(expectedEntity)||bundle.entity?.id!==expectedEntity||bundle.format!=='clementplane-billing-fixture-v1')throw Error('Entreprise ou format incorrect');
  const entries=[];
  async function copy(documentId,format,bytes) {
    const item={documentId,format,sha256:hash(bytes)};
    await accept(item,bytes);entries.push(item);
  }
  for(const d of bundle.documents){
    if(d.entity_id!==expectedEntity||!validId(d.id))throw Error('Pièce hors périmètre');
    if(d.status!=='issued')continue;
    const records=bundle.archives.filter(a=>a.document_id===d.id&&a.format==='snapshot-json-v1');
    if(records.length!==1||d.snapshot?.simulation!==true)throw Error('Original de simulation requis');
    const json=original(records[0],'base64'),snapshot=JSON.parse(json);
    if(!isDeepStrictEqual(snapshot,d.snapshot))throw Error('Écart avec la pièce figée');
    await copy(d.id,'json',json);
    const pdf=Buffer.from(await renderInvoicePdf(snapshot));await copy(d.id,'pdf',pdf);
    const dispatch=bundle.dispatches.find(a=>a.document===d.id);
    if(dispatch?.plan.channel==='platform')await copy(d.id,'xml',original(dispatch,'xml_base64'));
    if(dispatch?.plan.channel==='email'){
      const mail=prepareInvoiceMail({snapshot,plan:dispatch.plan,pdfBase64:pdf.toString('base64'),sender:{email:'recette@example.invalid'}});
      await copy(d.id,'mail.json',Buffer.from(JSON.stringify(mail)));
    }
  }
  return {entity:expectedEntity,documents:entries};
}

async function store(dir,name,bytes) {
  const target=join(dir,name),tmp=join(dir,'.'+randomUUID());
  try {
    await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
    try {await link(tmp,target);}
    catch(error) {
      if(error.code!=='EEXIST')throw error;
      if(!(await readFile(target)).equals(bytes))throw Error('Une version différente existe déjà');
    }
  }finally{await unlink(tmp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

export async function exportDirectory(bundle,entity,dir) {
  await mkdir(dir,{recursive:true,mode:0o700});
  const result=await transferFixtures(bundle,entity,(item,bytes)=>store(dir,item.documentId+'.'+item.format,bytes));
  await store(dir,'manifest.json',Buffer.from(JSON.stringify(result,null,2)));
  return result;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [file,entity,dir]=process.argv.slice(2);
  if(!file||!entity||!dir)throw Error('Usage : node services/billing/portable.mjs export.json UUID-entreprise répertoire-privé');
  await exportDirectory(JSON.parse(await readFile(file,'utf8')),entity,dir);
}

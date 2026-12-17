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

// Check every source before the first callback. Do not retain rendered PDFs
// for the entire batch. The receiving adapter never gets the raw event log.
function checkSources(bundle,expectedEntity){
  const seen=new Set(),issued=new Map(),archives=new Map(),dispatches=new Map();
  for(const doc of bundle.documents){
    if(doc.entity_id!==expectedEntity || !validId(doc.id) || seen.has(doc.id) ||
       !['draft','issued'].includes(doc.status))throw Error('Pièce hors périmètre ou en double');
    seen.add(doc.id);
    if(doc.status==='issued')issued.set(doc.id,doc);
  }
  for(const record of bundle.archives){
    const id=record.document_id;
    if(!issued.has(id)||archives.has(id)||record.format!=='snapshot-json-v1')throw Error('Archive incohérente');
    archives.set(id,record);
  }
  for(const record of bundle.dispatches){
    const id=record.document,channel=record.plan?.channel;
    if(!issued.has(id)||dispatches.has(id)||!['platform','email'].includes(channel)||
       (channel==='platform'?!record.xml_base64:record.xml_base64!=null||record.sha256!=null))
      throw Error('Transmission incohérente');
    dispatches.set(id,record);
  }
  const versioned=Object.hasOwn(bundle,'event_index_version');
  if(versioned && (bundle.event_index_version!==1||!Array.isArray(bundle.transmission_events)))
    throw Error('Format du journal de transmission incohérent');
  const indexed=versioned||bundle.dispatches.some(d=>Object.hasOwn(d,'event_codes'));
  const histories=new Map(),eventIds=new Set();
  for(const event of bundle.transmission_events??[]){
    const id=event.document_id,record=dispatches.get(id),key=event.event_id;
    const provider=record?.plan.channel==='platform'?'superpdp-sandbox':'brevo-fixture';
    if(!record || event.entity_id!==expectedEntity || event.provider!==provider ||
       typeof key!=='string' || !key.length || key.length>160 || typeof event.code!=='string' ||
       !event.code.trim() || event.code.length>120 || eventIds.has(provider+'/'+key))
      throw Error('Événement incohérent ou en double');
    eventIds.add(provider+'/'+key);
    if(!histories.has(id))histories.set(id,new Map());
    histories.get(id).set(key,event.code);
  }
  if(indexed)for(const [id,record] of dispatches){
    if(!isDeepStrictEqual(record.event_codes,Object.fromEntries(histories.get(id)??[])))
      throw Error('Historique de transmission incomplet ou incohérent');
  }
  const sources=[];
  for(const [id,d] of issued){
    if(!archives.has(id)||d.snapshot?.simulation!==true)throw Error('Original de simulation requis');
    const json=original(archives.get(id),'base64'),snapshot=JSON.parse(json);
    if(!isDeepStrictEqual(snapshot,d.snapshot))throw Error('Écart avec la pièce figée');
    const dispatch=dispatches.get(id);
    const xml=dispatch?.plan.channel==='platform'?original(dispatch,'xml_base64'):null;
    const plan=dispatch?.plan.channel==='email'?structuredClone(dispatch.plan):null;
    sources.push({id,json,snapshot,xml,plan});
  }
  return sources;
}

/** Rehearse a provider exit using an owner export. The new adapter receives verified bytes. */
export async function transferFixtures(bundle,expectedEntity,accept) {
  if(!validId(expectedEntity)||bundle.entity?.id!==expectedEntity||bundle.format!=='clementplane-billing-fixture-v1')throw Error('Entreprise ou format incorrect');
  const entries=[];
  async function copy(documentId,format,bytes) {
    const item={documentId,format,sha256:hash(bytes)};
    await accept(item,bytes);entries.push(item);
  }
  for(const {id,json,snapshot,xml,plan} of checkSources(bundle,expectedEntity)){
    await copy(id,'json',json);
    const pdf=Buffer.from(await renderInvoicePdf(snapshot));await copy(id,'pdf',pdf);
    if(xml)await copy(id,'xml',xml);
    if(plan){
      const mail=prepareInvoiceMail({snapshot,plan,pdfBase64:pdf.toString('base64'),sender:{email:'recette@example.invalid'}});
      await copy(id,'mail.json',Buffer.from(JSON.stringify(mail)));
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

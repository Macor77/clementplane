import {createHash,randomUUID} from 'node:crypto';
import {link,lstat,mkdir,readFile,readdir,unlink,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {renderInvoicePdf} from './pdf.mjs';
import {prepareInvoiceMail} from './providers/brevo-fixture.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const validId=id=>typeof id==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

function original(record,key,maxBytes=Infinity) {
  if(typeof record[key]!=='string')throw Error('Original manquant');
  const encoded=record[key].replace(/[\r\n\t ]/g,'');
  if(encoded.length>4*Math.ceil(maxBytes/3))throw Error('Original trop volumineux');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>maxBytes||bytes.toString('base64')!==encoded||hash(bytes)!==record.sha256)
    throw Error('Empreinte de l’original incorrecte');
  return bytes;
}

// Never silently re-render a missing server copy, including when a caller
// removes the entire v3 index. Historic documents keep their previous path.
function archivedPdfs(bundle,entity,issued,archives){
  const pending=new Set(),copies=new Map();
  for(const [id,{snapshot}] of issued){
    if(!Object.hasOwn(snapshot,'pdf_archive'))continue;
    if(snapshot.pdf_archive!==1)throw Error('Format d’archive PDF inconnu');
    pending.add(id);
  }
  if(bundle.recovery_index_version!==3){
    if(pending.size||Object.hasOwn(bundle,'pdf_copies'))throw Error('Inventaire des PDF manquant');
    return copies;
  }
  if(!pending.size||!Array.isArray(bundle.pdf_copies)||bundle.pdf_copies.length!==pending.size)
    throw Error('Nombre de PDF incohérent');
  for(const row of bundle.pdf_copies){
    const id=row.document_id;
    if(row.entity_id!==entity||!pending.delete(id)||!archives.has(id)||row.source_sha256!==archives.get(id).sha256)
      throw Error('PDF sans pièce correspondante ou en double');
    // Keep only immutable string references. Decoding the complete batch
    // here would keep a second copy of every PDF in memory.
    copies.set(id,{base64:row.base64,sha256:row.sha256,source_sha256:row.source_sha256});
  }
  return copies;
}

function storedPdf(record){
  const bytes=original(record,'base64',8*1024*1024);
  let end=bytes.length;
  while(end&&[9,10,13,32].includes(bytes[end-1]))end--;
  if(bytes.toString('latin1',0,5)!=='%PDF-'||bytes.toString('latin1',end-5,end)!=='%%EOF')
    throw Error('Archive PDF incomplète');
  return bytes;
}

// Index v2 distinguishes a reservation from a declaration by the owner.
// A manual handoff must never be treated as a platform acknowledgement.
function manualInventory(bundle,issued,dispatches,entity){
  const manual=new Map();
  if(![2,3].includes(bundle.recovery_index_version)){
    if(Object.hasOwn(bundle,'manual_handoffs'))throw Error('Inventaire des dépôts manquant');
    return manual;
  }
  if(!Array.isArray(bundle.manual_handoffs))throw Error('Dépôts manuels manquants');
  for(const item of bundle.manual_handoffs){
    const {document_id:id,entity_id,phase,day,reference}=item;
    if(entity_id!==entity||manual.has(id)||dispatches.has(id)||!issued.has(id))
      throw Error('Circuit de transmission ou entreprise incohérents');
    const issuedDay=issued.get(id).snapshot?.issued_on;
    if(phase==='reserved'){
      if(day!==null||reference!==null)throw Error('Réservation avec dépôt');
    }else if(phase!=='declared'||typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||
        !Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||
        !issuedDay||day<issuedDay||typeof reference!=='string'||!reference.trim()||
        [...reference].length>80||/\p{Cc}/u.test(reference)){
      throw Error('Date ou référence du dépôt incorrecte');
    }
    manual.set(id,item);
  }
  return manual;
}

// Numbers are assigned in issue order. The export can be sorted by document
// ID instead, and a previous billing tool can account for the opening value.
function checkSeries({series,access_history,documents},issued){
  const starts=access_history.filter(h=>h.change==='series.INSERT');
  const opening=starts[0]?.details;
  const validDay=day=>typeof day==='string'&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)&&
    !day.startsWith('0000')&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
  const validCounter=n=>Number.isSafeInteger(n)&&n>=0&&n<=999999999999999;
  const digits=Object.hasOwn(series,'min_digits')?series.min_digits:1;
  if(starts.length!==1||!opening||typeof series.prefix!=='string'||!/^[A-Za-z0-9/-]{1,24}$/.test(series.prefix)||
     opening.prefix!==series.prefix||!Number.isInteger(digits)||digits<1||digits>15||
     opening.min_digits!==series.min_digits||!validCounter(opening.last_value)||!validCounter(series.last_value)||
     series.last_value-opening.last_value!==issued.size||
     (opening.last_value===0?opening.date!==null:!validDay(opening.date))||
     documents.some(d=>d.status==='draft'&&(d.number!=null||d.snapshot!=null)))
    throw Error('Série ou reprise de numérotation incohérente');
  const days=new Map();
  for(const d of issued.values())days.set(d.number,d.snapshot.issued_on);
  let latest=opening.date;
  // Bound the scan by the actual documents, never by a supplied counter.
  for(let i=1;i<=issued.size;i++){
    const number=series.prefix+String(opening.last_value+i).padStart(digits,'0');
    const day=days.get(number);
    if(!validDay(day)||(latest&&day<latest))throw Error('Numéro manquant ou date d’émission incohérente');
    latest=day;
  }
  if(latest!==series.last_issue_date)throw Error('Date de la dernière pièce incohérente');
}

function checkInventory(bundle,entity,issued,manual,pdfs){
  if(!Object.hasOwn(bundle,'recovery_index_version')&&!Object.hasOwn(bundle,'recovery_index'))return;
  const scoped=['documents','events','actions','report_drafts','sandbox_attempts','sandbox_links',
    'access_history','customers','missions','applied_deposits','exports','transmission_events'];
  const sections=[...scoped,'archives','dispatches','evidence','bank_history','report_status'];
  if(![1,2,3].includes(bundle.recovery_index_version)||bundle.event_index_version!==1||bundle.series?.entity_id!==entity||
      sections.some(k=>!Array.isArray(bundle[k]))||scoped.some(k=>bundle[k].some(row=>row.entity_id!==entity)))
    throw Error('Export incomplet ou entreprise incorrecte');
  for(const doc of issued.values()){
    const s=doc.snapshot;
    if(s?.number!==doc.number||s?.kind!==doc.kind||s?.seller?.siren!==bundle.entity.siren||
        Boolean(doc.original_id)!==Boolean(s.original_number)||doc.original_id===doc.id||
        (doc.original_id&&(!issued.has(doc.original_id)||issued.get(doc.original_id).snapshot.number!==s.original_number)))
      throw Error('Identité de la pièce ou de son original incohérente');
  }
  checkSeries(bundle,issued);
  const payments=new Map(),evidence=new Map(),reversed=new Set();
  for(const a of bundle.actions){
    if(!['payment','reverse'].includes(a.kind))continue;
    if(!issued.has(a.document_id)||payments.has(a.id))throw Error('Règlement sans pièce ou en double');
    payments.set(a.id,[a.document_id,a.kind,a.data.amount,a.data.payment_id??null,a.data.date??null]);
  }
  for(const [doc,kind,amount,id] of payments.values()){
    if(kind!=='reverse')continue;
    if(reversed.has(id)||!isDeepStrictEqual(payments.get(id)?.slice(0,3),[doc,'payment',amount]))
      throw Error('Annulation sans règlement concordant');
    reversed.add(id);
  }
  for(const e of bundle.evidence){
    if(!issued.has(e.document_id)||evidence.has(e.id))throw Error('Justificatif sans pièce ou en double');
    original(e,'base64');
    evidence.set(e.id,[e.document_id,e.sha256]);
  }
  const expected={entity_id:entity,
    counts:Object.fromEntries(Object.entries(bundle).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length])),
    archives:Object.fromEntries(bundle.archives.map(a=>[a.document_id,a.sha256])),
    dispatches:Object.fromEntries(bundle.dispatches.map(d=>[d.document,[d.plan.channel,d.sha256]])),
    evidence:Object.fromEntries(evidence),payments:Object.fromEntries(payments)};
  if(bundle.recovery_index_version>=2)expected.manual_handoffs=Object.fromEntries(
    [...manual].map(([id,m])=>[id,[m.sha256,m.phase,m.day,m.reference]]));
  if(bundle.recovery_index_version===3)expected.pdf_copies=Object.fromEntries(
    [...pdfs].map(([id,p])=>[id,[p.source_sha256,p.sha256]]));
  if(!isDeepStrictEqual(expected,bundle.recovery_index))throw Error('Inventaire de la copie incohérent');
}

// Check every source before the first callback. Do not retain rendered PDFs
// for the entire batch. The receiving adapter never gets the raw event log.
function checkSources(bundle,expectedEntity){
  if(!validId(expectedEntity)||bundle.entity?.id!==expectedEntity||bundle.format!=='clementplane-billing-fixture-v1')throw Error('Entreprise ou format incorrect');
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
  const manual=manualInventory(bundle,issued,dispatches,expectedEntity);
  const pdfs=archivedPdfs(bundle,expectedEntity,issued,archives);
  checkInventory(bundle,expectedEntity,issued,manual,pdfs);
  const sources=[];
  for(const [id,d] of issued){
    if(!archives.has(id)||d.snapshot?.simulation!==true)throw Error('Original de simulation requis');
    const json=original(archives.get(id),'base64'),snapshot=JSON.parse(json);
    if(!isDeepStrictEqual(snapshot,d.snapshot))throw Error('Écart avec la pièce figée');
    const dispatch=dispatches.get(id);
    const m=manual.get(id);
    const xml=m?original(m,'xml_base64'):dispatch?.plan.channel==='platform'?original(dispatch,'xml_base64'):null;
    const handoff=m?{simulation:true,entity_id:expectedEntity,document_id:id,phase:m.phase,
      day:m.day,reference:m.reference,sha256:m.sha256}:null;
    const plan=dispatch?.plan.channel==='email'?structuredClone(dispatch.plan):null;
    sources.push({id,json,snapshot,xml,plan,handoff,archived:pdfs.get(id)});
  }
  return sources;
}

async function prepareCopies({snapshot,plan,archived},position){
  let pdf;
  try {
    pdf=archived?storedPdf(archived):Buffer.from(await renderInvoicePdf(snapshot));
  } catch(error) {
    if(archived)throw Error(`Le PDF archivé de la pièce ${position} du lot est invalide. Vérifie la copie d’origine.`);
    const reason=error?.message?.startsWith('WinAnsi cannot encode')
      ? 'La police ne prend pas en charge certains caractères.'
      : 'Vérifie le contenu et le logo dans l’aperçu.';
    throw Error(`Impossible de créer le PDF de la pièce ${position} du lot. ${reason}`);
  }
  if(!plan)return {pdf};
  try {
    const envelope=prepareInvoiceMail({snapshot,plan,pdfBase64:pdf.toString('base64'),sender:{email:'recette@example.invalid'}});
    return {pdf,mail:Buffer.from(JSON.stringify(envelope))};
  } catch {
    throw Error(`Impossible de préparer l’e-mail de la pièce ${position} du lot. Vérifie les destinataires et l’accord d’envoi.`);
  }
}

// Exercise the actual renderers before handing anything to the adapter or
// creating a directory. Rebuild one document at a time to bound memory.
async function preflight(sources){
  for(const [index,source] of sources.entries())await prepareCopies(source,index+1);
}

/** Rehearse a provider exit using an owner export. The new adapter receives verified bytes. */
export async function transferFixtures(bundle,expectedEntity,accept) {
  const sources=checkSources(bundle,expectedEntity);
  await preflight(sources);
  return transferSources(sources,expectedEntity,accept);
}

async function transferSources(sources,expectedEntity,accept){
  const entries=[];
  async function copy(documentId,format,bytes) {
    const item={documentId,format,sha256:hash(bytes)};
    await accept(item,bytes);entries.push(item);
  }
  for(const [index,source] of sources.entries()){
    const {id,json,xml,handoff}=source;
    const {pdf,mail}=await prepareCopies(source,index+1);
    await copy(id,'json',json);
    await copy(id,'pdf',pdf);
    if(xml)await copy(id,'xml',xml);
    if(handoff)await copy(id,'handoff.json',Buffer.from(JSON.stringify(handoff)));
    if(mail)await copy(id,'mail.json',mail);
  }
  return {entity:expectedEntity,documents:entries};
}

const bindingFile='.lot.json';
const manifestFile='manifest.json';
const serialize=value=>Buffer.from(JSON.stringify(value,null,2));

async function privateContents(dir){
  const stat=await lstat(dir);
  if(!stat.isDirectory()||(process.platform!=='win32'&&(stat.mode&0o077)!==0))
    throw Error('Répertoire privé requis');
  return readdir(dir);
}

async function storedFile(dir,name){
  const filename=join(dir,name);
  const stat=await lstat(filename);
  if(!stat.isFile()||stat.nlink!==1||(process.platform!=='win32'&&(stat.mode&0o077)!==0))
    throw Error('Fichier non privé ou lié');
  return readFile(filename);
}

async function store(dir,name,bytes) {
  const target=join(dir,name),tmp=join(dir,'.'+randomUUID());
  try {
    await writeFile(tmp,bytes,{flag:'wx',mode:0o600});
    try {await link(tmp,target);}
    catch(error) {
      if(error.code!=='EEXIST')throw error;
      if(!(await storedFile(dir,name)).equals(bytes))throw Error('Une version différente existe déjà');
    }
  }finally{await unlink(tmp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

// A receipt is kept outside the directory. Verification is read-only and
// checks the final bytes, not just the list the sender intended to copy.
export async function verifyDirectory(dir,entity,receipt){
  const contents=await privateContents(dir);
  const bytes=await storedFile(dir,manifestFile);
  if(!validId(entity)||hash(bytes)!==receipt)throw Error('Reçu différent du manifeste');
  const manifest=JSON.parse(bytes);
  const binding=await storedFile(dir,bindingFile);
  if(manifest.entity!==entity||!binding.equals(serialize({entity,source:manifest.source}))||
      !/^[a-f0-9]{64}$/.test(manifest.source))throw Error('Lot ou entreprise incorrecte');
  const expected=new Set([bindingFile,manifestFile]);
  for(const entry of manifest.documents){
    if(!validId(entry.documentId)||!['json','pdf','xml','mail.json','handoff.json'].includes(entry.format))
      throw Error('Entrée du manifeste incorrecte');
    const name=entry.documentId+'.'+entry.format;
    if(expected.has(name)||hash(await storedFile(dir,name))!==entry.sha256)
      throw Error('Pièce en double ou empreinte incorrecte');
    expected.add(name);
  }
  if(contents.length!==expected.size||contents.some(name=>!expected.has(name)))throw Error('Contenu du lot inattendu');
  return manifest;
}

export async function exportDirectory(bundle,entity,dir) {
  const sources=checkSources(bundle,entity);
  const source=hash(JSON.stringify(bundle));
  await preflight(sources);
  await mkdir(dir,{recursive:true,mode:0o700});
  const files=await privateContents(dir);
  if(files.length&&!files.includes(bindingFile))throw Error('Choisis un dossier privé vide pour ce lot');
  // Claim the directory before writing even one document. An interrupted
  // copy can resume only with the very same owner export.
  await store(dir,bindingFile,serialize({entity,source}));
  const names=new Set([bindingFile,manifestFile]);
  for(const {id,xml,plan,handoff} of sources){
    names.add(id+'.json');names.add(id+'.pdf');
    if(xml)names.add(id+'.xml');
    if(plan)names.add(id+'.mail.json');
    if(handoff)names.add(id+'.handoff.json');
  }
  if(files.some(name=>!names.has(name)))throw Error('Contenu du lot inattendu');
  const result=await transferSources(sources,entity,(item,bytes)=>store(dir,item.documentId+'.'+item.format,bytes));
  const bytes=serialize({...result,source});
  await store(dir,manifestFile,bytes);
  const receipt=hash(bytes);
  const checked=await verifyDirectory(dir,entity,receipt);
  return {...checked,receipt};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [file,entity,dir,receipt]=process.argv.slice(2);
  if(!file||!entity||!dir)throw Error('Arguments attendus · export.json UUID-entreprise répertoire-privé');
  if(file==='--verify'){
    const verified=await verifyDirectory(dir,entity,receipt);
    console.log(verified.documents.length+' fichiers vérifiés');
  }else{
    const result=await exportDirectory(JSON.parse(await readFile(file,'utf8')),entity,dir);
    console.log('Reçu du manifeste à conserver séparément · '+result.receipt);
  }
}

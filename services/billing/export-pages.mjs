// The server snapshots the ledger and fingerprints the large fields together.
// Fetch at most one page at a time. Assemble the portable v2/v3 JSON as Blob
// parts instead of stringifying a second in-memory copy of the entire export.
const pageBytes=524288, pageItems=32, maxPdfBytes=8*1024*1024;
const fields=new Map([['documents',null],['archives','base64'],['pdf_copies','base64'],['evidence','base64'],
  ['dispatches','xml_base64'],['manual_handoffs','xml_base64']]);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const requireMatch=ok=>{
  if(!ok)throw Error('Export interrompu. Les données reçues ne correspondent pas au dossier demandé. Relance l’export.');
};

function inventory(bundle,entity,ticket){
  const index=bundle?.recovery_index;
  requireMatch(bundle?.format==='clementplane-billing-fixture-v1'&&bundle.entity?.id===entity&&
    [2,3].includes(bundle.recovery_index_version)&&index?.entity_id===entity&&index.counts&&
    bundle.exports?.some(row=>row.id===ticket&&row.entity_id===entity));
  const withPdfs=bundle.recovery_index_version===3;
  if(withPdfs){
    requireMatch(Array.isArray(bundle.pdf_copies)&&bundle.pdf_copies.length>0&&
      index.pdf_copies&&typeof index.pdf_copies==='object'&&!Array.isArray(index.pdf_copies)&&
      Object.keys(index.pdf_copies).length===bundle.pdf_copies.length);
  }else{
    requireMatch(!Object.hasOwn(bundle,'pdf_copies')&&!Object.hasOwn(index,'pdf_copies'));
  }
  for(const [name,count] of Object.entries(index.counts)){
    requireMatch(Array.isArray(bundle[name])&&bundle[name].length===count);
  }
  for(const [name,rows] of Object.entries(bundle)){
    if(Array.isArray(rows)){
      requireMatch(index.counts[name]===rows.length);
      for(const row of rows)requireMatch(row&&(!Object.hasOwn(row,'entity_id')||row.entity_id===entity));
    }
  }
  const jobs=[],docs=new Set(),archives=new Map(),pdfIds=new Set();
  for(const [section,key] of fields){
    if(section==='pdf_copies'&&!withPdfs)continue;
    const rows=bundle[section],seen=new Set();
    requireMatch(Array.isArray(rows));
    for(const row of rows){
      const id=section==='documents'||section==='evidence'?row.id:section==='dispatches'?row.document:row.document_id;
      requireMatch(uuid(id)&&!seen.has(id));seen.add(id);
      const ref=key?row[key]:row;
      if(section==='dispatches'&&row.plan?.channel==='email'){
        requireMatch(ref===null&&row.sha256===null);continue;
      }
      requireMatch(ref?.id===id&&Number.isSafeInteger(ref.bytes)&&ref.bytes>0&&
        /^[0-9a-f]{64}$/.test(ref.sha256)&&(!key||ref.sha256===row.sha256));
      if(section==='documents')docs.add(id);
      if(section==='archives'){
        requireMatch(index.archives?.[id]===ref.sha256&&docs.has(id)&&row.format==='snapshot-json-v1');
        archives.set(id,ref.sha256);
      }
      if(section==='pdf_copies'){
        const pair=index.pdf_copies[id];
        requireMatch(row.entity_id===entity&&ref.bytes<=maxPdfBytes&&archives.has(id)&&
          archives.get(id)===row.source_sha256&&Array.isArray(pair)&&pair.length===2&&
          pair[0]===row.source_sha256&&pair[1]===ref.sha256);
        pdfIds.add(id);
      }
      if(section==='evidence')requireMatch(index.evidence?.[id]?.[1]===ref.sha256);
      if(section==='dispatches')requireMatch(index.dispatches?.[id]?.[1]===ref.sha256);
      if(section==='manual_handoffs')requireMatch(index.manual_handoffs?.[id]?.[0]===ref.sha256);
      jobs.push({section,id,ref,key,row});
    }
  }
  return {jobs,pdfIds};
}

function* pages(jobs){
  let group=[],available=pageBytes;
  for(const job of jobs){
    const {section,id,ref}=job;
    for(let offset=0;offset<ref.bytes;){
      const length=Math.min(available,ref.bytes-offset);
      group.push({job,query:{section,id,offset,length,sha256:ref.sha256}});
      offset+=length;available-=length;
      if(!available||group.length===pageItems){
        yield group;group=[];available=pageBytes;
      }
    }
  }
  if(group.length)yield group;
}

function base64(bytes){
  const chunks=[];
  // All non-final pieces have lengths divisible by three.
  for(let i=0;i<bytes.length;i+=24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return chunks.join('');
}

async function hash(bytes){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return [...digest].map(n=>n.toString(16).padStart(2,'0')).join('');
}

function checkPdf(bytes){
  let end=bytes.length;
  while(end&&(bytes[end-1]===32||(bytes[end-1]>=9&&bytes[end-1]<=13)))end--;
  requireMatch(end>=10&&String.fromCharCode(...bytes.subarray(0,5))==='%PDF-'&&
    String.fromCharCode(...bytes.subarray(end-5,end))==='%%EOF');
}

async function verifiedRow(job,bytes,entity,pdfIds,snapshots){
  requireMatch(await hash(bytes)===job.ref.sha256);
  if(job.section==='pdf_copies')checkPdf(bytes);
  if(job.section==='documents'||job.section==='archives'){
    const document=job.section==='documents';
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(document)requireMatch(value.id===job.id&&value.entity_id===entity&&['issued','draft'].includes(value.status));
    const snapshot=document?value.snapshot:value;
    if(pdfIds.has(job.id)){
      requireMatch((!document||value.status==='issued')&&snapshot?.pdf_archive===1);
      // The snapshot embedded in the document and its separately stored source
      // must agree. Keep only a digest while crossing page boundaries.
      const sorted=JSON.stringify(snapshot,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
        ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
      const digest=await hash(new TextEncoder().encode(sorted));
      if(document)snapshots.set(job.id,digest);
      else requireMatch(snapshots.get(job.id)===digest);
    }else{
      // Also check v2. Removing the entire PDF inventory cannot turn a marked
      // document into an older document that could be rendered from scratch.
      requireMatch(!Object.hasOwn(snapshot??{},'pdf_archive'));
    }
  }
  return job.key?new Blob([JSON.stringify({...job.row,[job.key]:base64(bytes)})]):new Blob([bytes]);
}

export async function collectExport(entity,request,signal,onProgress=()=>{}){
  signal.throwIfAborted();
  const start=await request('export_begin',{p_entity:entity},signal);
  signal.throwIfAborted();
  requireMatch(uuid(entity)&&start?.entity_id===entity&&uuid(start.export_id));
  const {bundle,export_id:ticket}=start;
  const {jobs,pdfIds}=inventory(bundle,entity,ticket),completed=new Map(),snapshots=new Map();
  const total=jobs.reduce((sum,job)=>sum+job.ref.bytes,0);
  let done=0,chunks=[];
  async function fetchPage(queries){
    signal.throwIfAborted();
    const response=await request('export_page',{p_entity:entity,p_export:ticket,p_items:queries},signal);
    signal.throwIfAborted();
    requireMatch(response?.entity_id===entity&&response.export_id===ticket&&
      Array.isArray(response.items)&&response.items.length===queries.length);
    return response.items;
  }
  for(const group of pages(jobs)){
    const parts=await fetchPage(group.map(x=>x.query));
    for(const [i,{job,query}] of group.entries()){
      const data=parts[i];
      requireMatch(data?.section===query.section&&data.id===query.id&&data.offset===query.offset&&
        typeof data.base64==='string');
      const raw=atob(data.base64);
      requireMatch(raw.length===query.length);
      chunks.push(Uint8Array.from(raw,c=>c.charCodeAt(0)));
      if(query.offset+query.length===job.ref.bytes){
        const bytes=chunks.length===1?chunks[0]:new Uint8Array(await new Blob(chunks).arrayBuffer());
        requireMatch(bytes.length===job.ref.bytes);
        completed.set(job.row,await verifiedRow(job,bytes,entity,pdfIds,snapshots));
        chunks=[];signal.throwIfAborted();
      }
      done+=query.length;
    }
    onProgress(done,total);
  }
  requireMatch(!chunks.length&&completed.size===jobs.length&&done===total);
  const output=['{'];
  for(const [key,value] of Object.entries(bundle)){
    if(output.length>1)output.push(',');
    output.push(JSON.stringify(key),':');
    if(!fields.has(key)){output.push(JSON.stringify(value));continue;}
    output.push('[');
    for(const [i,row] of value.entries()){
      if(i)output.push(',');
      output.push(completed.get(row)??JSON.stringify(row));
    }
    output.push(']');
  }
  output.push('}');
  const file=new Blob(output,{type:'application/json'});
  // Revocation or a session change after the last nonempty response must
  // still prevent a download. This check also covers an empty business.
  await fetchPage([]);
  signal.throwIfAborted();
  return file;
}

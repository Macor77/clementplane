// The server snapshots the ledger and fingerprints the large fields together.
// Fetch at most one page at a time. Assemble the portable v2 JSON as Blob
// parts instead of stringifying a second in-memory copy of the entire export.
const pageBytes=524288, pageItems=32;
const fields=new Map([['documents',null],['archives','base64'],['evidence','base64'],
  ['dispatches','xml_base64'],['manual_handoffs','xml_base64']]);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const requireMatch=ok=>{
  if(!ok)throw Error('Export interrompu. Les données reçues ne correspondent pas au dossier demandé. Relance l’export.');
};

function inventory(bundle,entity,ticket){
  const index=bundle?.recovery_index;
  requireMatch(bundle?.format==='clementplane-billing-fixture-v1'&&bundle.entity?.id===entity&&
    bundle.recovery_index_version===2&&index?.entity_id===entity&&index.counts&&
    bundle.exports?.some(row=>row.id===ticket&&row.entity_id===entity));
  for(const [name,count] of Object.entries(index.counts)){
    requireMatch(Array.isArray(bundle[name])&&bundle[name].length===count);
  }
  for(const [name,rows] of Object.entries(bundle)){
    if(Array.isArray(rows)){
      requireMatch(index.counts[name]===rows.length);
      for(const row of rows)requireMatch(row&&(!Object.hasOwn(row,'entity_id')||row.entity_id===entity));
    }
  }
  const jobs=[];
  for(const [section,key] of fields){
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
      if(section==='archives')requireMatch(index.archives?.[id]===ref.sha256);
      if(section==='evidence')requireMatch(index.evidence?.[id]?.[1]===ref.sha256);
      if(section==='dispatches')requireMatch(index.dispatches?.[id]?.[1]===ref.sha256);
      if(section==='manual_handoffs')requireMatch(index.manual_handoffs?.[id]?.[0]===ref.sha256);
      jobs.push({section,id,ref,key,row});
    }
  }
  return jobs;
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

async function verifiedRow(job,bytes,entity){
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  requireMatch([...digest].map(n=>n.toString(16).padStart(2,'0')).join('')===job.ref.sha256);
  if(job.key)return new Blob([JSON.stringify({...job.row,[job.key]:base64(bytes)})]);
  const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  requireMatch(doc.id===job.id&&doc.entity_id===entity&&['issued','draft'].includes(doc.status));
  return new Blob([bytes]);
}

export async function collectExport(entity,request,signal,onProgress=()=>{}){
  signal.throwIfAborted();
  const start=await request('export_begin',{p_entity:entity},signal);
  signal.throwIfAborted();
  requireMatch(uuid(entity)&&start?.entity_id===entity&&uuid(start.export_id));
  const {bundle,export_id:ticket}=start;
  const jobs=inventory(bundle,entity,ticket),completed=new Map();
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
        completed.set(job.row,await verifiedRow(job,bytes,entity));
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

const requireMatch=ok=>{if(!ok)throw Error('BILLING_PDF_UNAVAILABLE');};
const maxBytes=8*1024*1024;

// A marked snapshot never falls back to generating a different PDF.
export async function readPdfCopy({entity,documentId,number},request,signal){
  requireMatch(entity&&documentId&&number);
  signal.throwIfAborted();
  const reply=await request('document_pdf',{p_entity:entity,p_document:documentId},signal);
  signal.throwIfAborted();
  requireMatch(reply?.entity_id===entity&&reply.document_id===documentId&&reply.number===number);
  if(reply.state==='pending'&&reply.base64===null&&reply.sha256===null)return null;
  requireMatch(reply.state==='ready'&&typeof reply.base64==='string'&&reply.base64.length<=maxBytes*1.5&&
    typeof reply.sha256==='string'&&/^[0-9a-f]{64}$/.test(reply.sha256));
  const raw=atob(reply.base64);
  requireMatch(raw.length<=maxBytes&&raw.startsWith('%PDF-')&&raw.endsWith('%%EOF'));
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  signal.throwIfAborted();
  requireMatch(Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')===reply.sha256);
  return bytes;
}

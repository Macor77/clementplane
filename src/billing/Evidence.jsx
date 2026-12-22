import { useRef, useState } from 'react';
import { rpc } from './client';
import { useOperation } from './useOperation';
import { checkBillingAction,useBillingSignal } from './useBillingSignal';

export default function Evidence({entity,invoice,files,command,reload,write}){
  const input=useRef(null),[file,select]=useState(null),op=useOperation();
  const [action,setAction]=useState(null);
  const screenSignal=useBillingSignal(invoice.id);
  async function attach(){
    setAction('attach');
    if(!file?.size||file.size>1048576||!['application/pdf','image/png','image/jpeg'].includes(file.type))
      throw new Error('Choisis un PDF, PNG ou JPEG non vide de 1 Mo maximum.');
    const signal=screenSignal();
    const contents=new Uint8Array(await file.arrayBuffer());let binary='';
    checkBillingAction(signal);
    for(const byte of contents)binary+=String.fromCharCode(byte);
    await command('store_evidence',{p_entity:entity,p_document:invoice.id,p_name:file.name,p_kind:file.type,p_base64:btoa(binary)});
    checkBillingAction(signal);
    // The write was confirmed. A failed refresh must not invite a second upload.
    if(input.current)input.current.value='';
    select(null);
    try {await reload();}
    catch {
      checkBillingAction(signal);
      throw new Error('Justificatif enregistré. Recharge la facture pour le voir.');
    }
  }
  async function download(item){
    setAction('download');
    const signal=screenSignal();
    const encoded=await rpc('fetch_evidence',{p_entity:entity,p_id:item.id},signal);
    checkBillingAction(signal);
    if(!encoded)throw new Error('Pièce indisponible.');
    const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    checkBillingAction(signal);
    if(hash!==item.sha256)throw new Error('Empreinte de la pièce incorrecte.');
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    const a=document.createElement('a');a.href=url;a.download=item.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  if(!invoice.suspended&&!files.length)return null;
  return <section className="bill-card"><h3>Justificatifs</h3>
    {files.map(item=><p key={item.id}><button disabled={op.busy} onClick={()=>op.run(()=>download(item))}>Télécharger {item.name}</button></p>)}
    {write&&invoice.suspended&&<><label className="bill-field">Pièce de test (PDF, PNG ou JPEG, 1 Mo max.)
      <input ref={input} type="file" accept="application/pdf,image/png,image/jpeg" disabled={op.busy}
        onChange={e=>{select(e.target.files[0]??null);setAction(null);}}/></label>
      <button disabled={!file||op.busy} onClick={()=>op.run(attach,'Justificatif enregistré.')}>Joindre le justificatif</button></>}
    {op.busy&&action==='attach'&&<small role="status">Analyse du justificatif en cours…</small>}
    {action&&op.feedback}</section>;
}

import { useState } from 'react';
import { rpc } from './client';
import { useOperation } from './useOperation';
import { checkBillingAction,useBillingSignal } from './useBillingSignal';

export default function Evidence({entity,invoice,files,command,reload,write}){
  const [file,select]=useState(null),op=useOperation();
  const screenSignal=useBillingSignal(invoice.id);
  async function attach(){
    if(!file||file.size>1048576)throw new Error('Choisis un PDF, PNG ou JPEG de 1 Mo maximum.');
    const signal=screenSignal();
    const contents=new Uint8Array(await file.arrayBuffer());let binary='';
    checkBillingAction(signal);
    for(const byte of contents)binary+=String.fromCharCode(byte);
    await command('store_evidence',{p_entity:entity,p_document:invoice.id,p_name:file.name,p_kind:file.type,p_base64:btoa(binary)});
    checkBillingAction(signal);
    await reload();select(null);
  }
  async function download(item){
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
    {files.map(item=><p key={item.id}><button onClick={()=>op.run(()=>download(item))}>Télécharger {item.name}</button></p>)}
    {write&&invoice.suspended&&<><label className="bill-field">Pièce de test (PDF, PNG ou JPEG, 1 Mo max.)
      <input type="file" accept="application/pdf,image/png,image/jpeg" onChange={e=>select(e.target.files[0])}/></label>
      <button disabled={!file||op.busy} onClick={()=>op.run(attach,'Justificatif enregistré.')}>Joindre le justificatif</button></>}
    {op.feedback}</section>;
}

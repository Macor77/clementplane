// A recipient lookup never changes the sender's delegation. The private
// directory_entries endpoint describes a different resource (our own entries).
export const fixtureSiren=value=>typeof value==='string'&&/^00000\d{4}$/.test(value);
export const eligibleRecipient=c=>c?.category==='business'&&c.country==='FR'&&fixtureSiren(c.siren);

// Keep the spelling used by the directory in the XML. Treat two aliases
// differing only in case as ambiguous rather than choosing a service.
export const recipientAddress=(siren,address)=>typeof address==='string'&&
  /^\d{9}(?:_[A-Za-z0-9_]{1,100})?$/.test(address)&&address.slice(0,9)===siren&&
  !address.toLowerCase().endsWith('_replyto');

const bad=()=>{throw Error('BILLING_DIRECTORY_UNVERIFIED')};
export function activeAddresses(siren,body){
  if(typeof siren!=='string'||!/^\d{9}$/.test(siren)||!Array.isArray(body?.data)||body.data.length>1000)bad();
  for(const key of ['has_more','has_before','has_after']){
    if(Object.hasOwn(body,key)&&body[key]!==false)bad();
  }
  if(Object.hasOwn(body,'count')&&body.count!==body.data.length)bad();
  const seen=new Set(),addresses=[];
  for(const row of body.data){
    const address=row?.identifier;
    if(row?.company?.number!==siren||typeof row.is_active!=='boolean'||typeof address!=='string'||
      !address.startsWith('0225:')||!recipientAddress(siren,address.slice(5))||
      (Object.hasOwn(row,'is_replyto')&&row.is_replyto!==false)||seen.has(address.toLowerCase()))bad();
    seen.add(address.toLowerCase());
    // The UBL writer emits schemeID="0225" separately.
    if(row.is_active)addresses.push(address.slice(5));
  }
  return addresses.sort();
}

// Never treat the first response as a default if several services exist.
export function fixtureChoices(entity,siren,reply){
  if(!entity||!fixtureSiren(siren)||reply?.simulation!==true||reply.entity!==entity||
      reply.siren!==siren||typeof reply.known!=='boolean')bad();
  const addresses=activeAddresses(siren,reply);
  if(!reply.known&&reply.data.length)bad();
  return {known:reply.known,addresses};
}

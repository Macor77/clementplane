// A recipient lookup never changes the sender's delegation. The private
// directory_entries endpoint describes a different resource (our own entries).
export const fixtureSiren=value=>typeof value==='string'&&/^00000\d{4}$/.test(value);
export const eligibleRecipient=c=>c?.category==='business'&&c.country==='FR'&&fixtureSiren(c.siren);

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
      !address.startsWith('0225:'+siren)||address.length>105||!/^[a-zA-Z0-9._-]+$/.test(address.slice(5))||
      address.toLowerCase().endsWith('_replyto')||seen.has(address))bad();
    seen.add(address);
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

import {recipientAddress} from './recipient-directory.mjs';

export const directoryExampleNumber='853322915';
export const isExample=c=>c?.siren===directoryExampleNumber;

export function directoryLabel(siren,address){
  if(!recipientAddress(siren,address))throw Error('BILLING_DIRECTORY_UNVERIFIED');
  if(address===siren)return 'Entreprise · SIREN '+siren;
  const suffix=address.slice(10);
  if(/^\d{14}$/.test(suffix)&&suffix.startsWith(siren))return 'Établissement · SIRET '+suffix;
  return 'Adresse · '+address;
}

export function checkedDirectoryReply({entity,customer,revision,mode},reply){
  const addresses=reply?.addresses;
  if(!['recorded','public'].includes(mode)||reply?.source!==mode||!entity||!customer||
     reply.entity!==entity||reply.customer!==customer||reply.revision!==revision||
     !Number.isSafeInteger(revision)||revision<1||reply.siren!==directoryExampleNumber||
     !Array.isArray(addresses)||addresses.length>1000||
     addresses.some(a=>!recipientAddress(directoryExampleNumber,a))||
     new Set(addresses.map(a=>a.toLowerCase())).size!==addresses.length||
     reply.state!==(!addresses.length?'missing':addresses.length===1?'single':'choose'))
    throw Error('BILLING_DIRECTORY_UNVERIFIED');
  return {addresses,known:true,source:mode};
}

// Labels are known only for the two services in this fixture.
// Never infer a department or a default from an arbitrary routing address.
export function addressLabel(address){
  if(typeof address!=='string')return '';
  if(address==='000000010_COMPTA')return 'Comptabilité · '+address;
  if(address==='000000010_FORMATION')return 'Formation · '+address;
  return address;
}

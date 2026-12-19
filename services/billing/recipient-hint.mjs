import {recipientAddress} from './recipient-directory.mjs';

// Advice about local data only. No lookup, no provider consent, no decision on
// applicability. The review of the individual invoice remains authoritative.
export function recipientHint(customer){
  if(customer?.category!=='business'||customer.country!=='FR')return null;
  const siren=String(customer.siren??'').trim();
  const address=String(customer.routing_address??'').trim();
  if(!/^\d{9}$/.test(siren))return {
    attention:true,label:'SIREN à compléter',
    detail:'Pour identifier le bon destinataire, renseigne le SIREN à neuf chiffres de ton client.'
  };
  if(!address)return {
    attention:true,label:'Adresse électronique à renseigner si nécessaire',
    detail:'Pour une facture électronique, vérifie l’adresse du client dans l’annuaire de facturation ou auprès du client. Ne recopie pas son e-mail.'
  };
  if(address.includes('@')||/\s/.test(address))return {
    attention:true,label:'Adresse de facturation électronique à vérifier',
    detail:'Vérifie cette adresse de facturation électronique. Le contact e-mail se renseigne dans les coordonnées.'
  };
  // Sandbox endpoints may legitimately use a prefix different from the
  // fictional SIREN. Only the server knows whether a mapping was registered.
  if(!address.startsWith(siren))return {
    attention:true,label:'Adresse à rapprocher du SIREN',
    detail:'Le début de l’adresse diffère du SIREN. Vérifie le destinataire. Une adresse dédiée au bac à sable peut être différente.'
  };
  if(!recipientAddress(siren,address))return {
    attention:true,label:'Adresse de facturation électronique à vérifier',
    detail:'Vérifie l’adresse du client. Indique son SIREN seul ou son SIREN suivi de « _ » et du suffixe communiqué. Une adresse de retour technique ne peut pas recevoir de facture.'
  };
  return {
    attention:false,label:'Adresse renseignée · annuaire réel non consulté',
    detail:'Adresse renseignée. Si ton client a plusieurs services, vérifie avec lui lequel doit recevoir la facture.'
  };
}

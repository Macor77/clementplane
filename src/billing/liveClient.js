import {supabase} from '../lib/supabaseClient';
import {durablePilot} from './config';
import {checkBillingAction} from './useBillingSignal';

const problems={
  BILLING_ACCESS_DENIED:'Ton accès à cette entreprise a changé. Rouvre ton espace de facturation.',
  BILLING_ISSUE_DISABLED:'Émission indisponible pour cette entreprise.',
  BILLING_SERIES_REQUIRED:'Fais valider ta numérotation dans les paramètres de facturation.',
  BILLING_REVISION_CONFLICT:'Ce brouillon a changé. Rouvre-le avant de poursuivre.',
  BILLING_BUYER_CHANGED:'Relis les coordonnées du client et enregistre à nouveau le brouillon.',
  BILLING_CREDIT_UNAVAILABLE:'Vérifie le solde de cette facture et ses avoirs avant de poursuivre.',
  BILLING_MISSING_MENTIONS:'Vérifie les mentions de l’entreprise, les coordonnées du client et les conditions de règlement.',
  BILLING_DATES_REQUIRED:'Vérifie les dates de prestation et l’échéance.',
  BILLING_MISSION_UNAVAILABLE:'Vérifie les missions liées à ce brouillon.',
  BILLING_CUSTOMER_UNAVAILABLE:'Choisis un client avant d’enregistrer le brouillon.',
  BILLING_INVALID_TAX_OR_AMOUNT:'Vérifie les quantités, les montants et la TVA de tes lignes.',
  BILLING_ISSUE_SCOPE:'Vérifie les prestations de services en France, le statut professionnel du client et ses données fiscales. Les circuits de validation par un tiers restent fermés.',
  BILLING_PLATFORM_REQUIRED:'Vérifie la catégorie de ton entreprise dans les paramètres. Si une plateforme est requise, l’émission reste bloquée dans ce pilote.',
  BILLING_UBL_LEGAL_FIELDS:'Vérifie les adresses de facturation électronique, les SIREN, la TVA et les mentions de règlement.',
  BILLING_UBL_UNKNOWN_UNIT:'Choisis une unité reconnue pour chaque ligne.',
  BILLING_UBL_REVIEW_EXEMPTIONS:'Vérifie le motif d’exonération de TVA.',
  BILLING_INVALID_SETTLEMENT:'Vérifie la date du règlement et le montant restant à encaisser.',
  BILLING_INVALID_HANDOFF:'Vérifie la plateforme, la référence et la date du dépôt.',
  BILLING_COMMAND_CONFLICT:'Une autre modification est intervenue. Recharge la pièce pour vérifier son historique.',
};

async function call(name,action,args,signal){
  if(!durablePilot||!args.p_entity)throw Error('Accès indisponible.');
  checkBillingAction(signal);
  const {data,error,status}=await supabase.rpc(name,{p_action:action,p_args:args}).abortSignal(signal);
  checkBillingAction(signal);
  if(error||status!==200||!data){
    const message=Object.hasOwn(problems,error?.message)?problems[error.message]:
      'Opération non confirmée. Relis la pièce avant de réessayer.';
    throw Error(message);
  }
  return data;
}

export async function reviewIssue(args,signal){
  const result=await call('trainer_billing_issue','review',args,signal);
  const {ticket,snapshot:s,expires_at}=result;
  const credit=!!args.p_original;
  if(!ticket||typeof ticket!=='string'||!(Date.parse(expires_at)>Date.now())||
      s?.entity_id!==args.p_entity||s.simulation!==false||!s.document_id||!s.number||!s.issued_on||
      !s.buyer?.name||!s.seller?.name||!Number.isFinite(s.amounts?.gross)||s.amounts.gross<=0||
      (credit?s.kind!=='credit'||s.original_id!==args.p_original||s.credit_reason!==args.p_reason:
        s.kind!=='invoice'||s.document_id!==args.p_document||s.revision!==args.p_revision))
    throw Error('Aperçu incomplet ou expiré. Relance la vérification.');
  return result;
}

export async function finalize(review,signal){
  const {ticket,snapshot,expires_at}=review;
  checkBillingAction(signal);
  if(!durablePilot||!(Date.parse(expires_at)>Date.now()))throw Error('Vérification expirée.');
  const {data,error}=await supabase.functions.invoke('billing-finalize',{body:{ticket},signal});
  checkBillingAction(signal);
  if(error||data?.id!==snapshot.document_id||data.kind!==snapshot.kind||data.number!==snapshot.number)
    throw Error('Émission non confirmée.');
  return data;
}

export async function followup(entity,row,action,params,signal){
  const data=await call('trainer_billing_followup',action,{...params,p_entity:entity,p_document:row.id},signal);
  if(data.id!==row.id||data.number!==row.number||data.kind!==row.kind||data.gross!==row.gross||
      data.issued_on!==row.issued_on||!Array.isArray(data.receipts)||typeof data.credited!=='boolean'||
      ![data.paid,data.remaining].every(Number.isFinite)||
      (data.handoff!==null&&(!data.handoff?.reference||!data.handoff.provider||!data.handoff.submitted_on)))
    throw Error('Réponse inattendue. Recharge la pièce avant de poursuivre.');
  return data;
}

export async function downloadArchive(entity,row,format,signal){
  const {number,content,sha256}=await call('trainer_billing_followup','download',
    {p_entity:entity,p_document:row.id,p_format:format},signal);
  const failed=Error('Le fichier reçu n’a pas pu être vérifié. Aucun téléchargement lancé.');
  if(number!==row.number||typeof content!=='string'||!content||!/^([a-f0-9]{64})$/i.test(sha256))throw failed;
  let bytes;
  try{bytes=Uint8Array.from(atob(content),c=>c.charCodeAt(0));}catch{throw failed;}
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(!bytes.length||Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')!==sha256.toLowerCase())throw failed;
  checkBillingAction(signal);
  const pdf=format==='pdf',a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([bytes],{type:pdf?'application/pdf':'application/xml'}));
  a.download=(row.kind==='credit'?'Avoir-':'Facture-')+number.replace(/[^A-Za-z0-9-]/g,'-')+(pdf?'.pdf':'.xml');
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

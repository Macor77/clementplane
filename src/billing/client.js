import { supabase } from '../lib/supabaseClient';
import { readAllRows } from '../services/readAllRows';
import { localFixture,durablePilot } from './config';

export function issuerLabel(company){
  return company.legal_name+(company.siren?' · SIREN '+company.siren:'');
}

const errors = {
  BILLING_PARTY_REQUIRED:'Vérifie le nom, les coordonnées et les conditions de règlement avant d’enregistrer.',
  BILLING_INVALID_DRAFT:'Vérifie les champs du brouillon et les dates des prestations.',
  BILLING_COMMAND_CONFLICT:'Cette demande a déjà été utilisée. Recharge le brouillon pour vérifier la dernière version.',
  BILLING_ACCESS_DENIED:'Ton accès à cette entreprise a changé. Reviens à ton agenda puis rouvre Factures.',
  BILLING_EVIDENCE_UNCONFIRMED:'Le dépôt du justificatif n’a pas pu être confirmé. Recharge la facture pour vérifier sa présence avant de réessayer.',
  BILLING_EVIDENCE_REFUSED:'Le contrôle de sécurité a refusé ce fichier. Choisis un autre justificatif.',
  BILLING_EVIDENCE_UNAVAILABLE:'Le contrôle de sécurité est indisponible. Aucun justificatif enregistré. Réessaie dans un instant.',
  BILLING_INVALID_EVIDENCE:'Vérifie le nom du fichier (160 caractères maximum, sans barre oblique). Choisis un PDF, PNG ou JPEG de 1 Mo maximum.',
  BILLING_CASE_REQUIRED:'Le suivi du litige ou de l’impayé doit être ouvert pour ajouter un justificatif. Recharge la facture pour vérifier son état.',
  BILLING_EXPORT_CHANGED:'Une pièce a changé pendant la préparation. Relance l’export pour inclure la dernière version.',
  BILLING_EXPORT_PAGE:'Le dossier est incomplet. Relance l’export.',
  BILLING_SERIES_REQUIRED:'La numérotation de cette entreprise reste à configurer avant la première émission.',
  BILLING_SERIES_CHRONOLOGY:'La dernière pièce porte une date future. Fais vérifier la date de reprise.',
  BILLING_SERIES_EXHAUSTED:'La série a atteint sa limite. Fais vérifier la numérotation avant de poursuivre.',
  BILLING_SERIES_EXTERNAL:'Une facture signalée dans un autre logiciel dépasse le dernier numéro connu. Fais vérifier la reprise de la série.',
  BILLING_REFERENCE_ALREADY_ISSUED:'Cette référence existe déjà dans Clementplane pour ton entreprise. Vérifie le numéro de la facture externe.',
  BILLING_DIRECTORY_EXAMPLE_ONLY:'Ce destinataire est réservé à la consultation et aux brouillons. Choisis un client fictif pour simuler l’émission.',
  BILLING_RECIPIENT_INACTIVE:'Transmission bloquée. L’adresse de cette facture n’est plus active dans l’annuaire de test. Vérifie le service avec ton client. La facture reste inchangée.',
  BILLING_CHANNEL_TAKEN:'Un autre dépôt a déjà été préparé ou enregistré. Recharge la facture et vérifie son suivi.',
  BILLING_HANDOFF_DETAILS:'Vérifie la référence et la date du dépôt, comprise entre la date de la facture et aujourd’hui.',
  BILLING_CONNECTION_CHANGED:'La demande a changé ou a expiré. Relis le statut avant de poursuivre.',
  BILLING_MISSING_MENTIONS:'La situation a changé. Vérifie les mentions avant l’émission.',
  BILLING_ORIGINAL_UNAVAILABLE:'Choisis la pièce d’origine de ce client.',
  BILLING_CUSTOMER_UNAVAILABLE:'Choisis le client à facturer.',
  BILLING_PRINT_ADDRESS:'Complète la rue, le code postal, la ville et le pays de livraison, ou reprends l’adresse du client.',
  BILLING_PRINT_IDENTITY:'Vérifie les informations imprimées. Le SIRET doit commencer par le SIREN de ton entreprise, et la déclaration de formation doit inclure son numéro et sa région.',
  BILLING_LINE_DATES:'Vérifie les dates de chaque ligne.',
  BILLING_LINE_LOCATION:'Vérifie le client final, la ville et les deux premiers chiffres du code postal.',
  BILLING_RECIPIENTS:'Vérifie les destinataires autorisés dans la fiche client, puis rouvre la facture.',
  BILLING_CONTACT_DETAILS:'Renseigne l’e-mail de facturation et vérifie les coordonnées des contacts.',
  BILLING_MISSION_DRAFT_EXISTS: 'Un brouillon existe déjà pour cette session. Retrouve-le depuis sa fiche mission.',
  BILLING_CONTACT_LINKED: 'Ce contact est déjà relié à une fiche client. Rouvre-la depuis Mes contacts.',
  BILLING_REVISION_CONFLICT: 'Une autre modification a été enregistrée. Recharge la pièce avant de réessayer.',
  BILLING_INVALID_MISSIONS: 'Vérifie les sessions et leurs lignes dans « Missions à facturer ».',
  BILLING_MISSION_UNAVAILABLE: 'Mission indisponible pour cette entreprise. Vérifie la fiche mission, son affectation et les factures ou brouillons déjà liés.',
  BILLING_CREDIT_LIMIT: 'Le montant de l’avoir doit être positif et ne peut pas dépasser le montant encore disponible sur la pièce d’origine.',
  BILLING_CREDIT_TAX_LIMIT: 'Vérifie le régime et le taux de TVA de chaque ligne. Les montants HT et la TVA de l’avoir doivent rester dans les montants disponibles à ce taux.',
  BILLING_CREDIT_ROUNDING: 'Un écart de TVA subsiste après arrondi. Vérifie les avoirs déjà émis et le montant de chaque ligne.',
  BILLING_CORRECTION_EXISTS: 'Cette facture a déjà été remplacée. Ouvre la facture rectificative pour poursuivre.',
  BILLING_PDF_PARTY_TEXT: 'Le PDF ne peut pas afficher un caractère des coordonnées. Garde le brouillon et contacte l’assistance sans modifier les noms officiels.',
  BILLING_INVALID_LINE: 'Vérifie la désignation et l’unité de chaque ligne.',
  BILLING_INVALID_LINE_NOTE: 'Vérifie les précisions de chaque ligne. La limite est de 500 caractères par ligne.',
  BILLING_PDF_LINE_TEXT: 'Le PDF ne peut pas afficher un caractère d’une ligne. Vérifie la désignation, la précision, l’unité, le client final et le lieu. Aucun numéro attribué.',
  BILLING_PDF_NOTE_TEXT: 'Le PDF ne peut pas afficher un caractère dans la référence, les mentions ou les conditions. Aucun numéro attribué.',
  BILLING_PDF_PENDING: 'Un PDF est encore en préparation. Réessaie dans un instant. Si le problème persiste, contacte l’assistance.',
  BILLING_CREDIT_ORIGINAL_FIRST: 'Émets d’abord un avoir intégral sur la facture à remplacer.',
  BILLING_BALANCE_CHANGED: 'Le solde a changé depuis l’ouverture du formulaire. Recharge la facture et vérifie les règlements.',
  BILLING_PAYMENT_REVERSED: 'Cet encaissement a déjà été annulé. Recharge la facture pour vérifier son historique.',
  BILLING_INVALID_PAYMENT: 'Vérifie le montant restant, le mode de paiement et la date réelle d’encaissement.',
  BILLING_REMINDER_RECENT: 'Une relance a déjà été préparée récemment. Recharge la facture et confirme la relecture de la dernière relance avant de poursuivre.',
  BILLING_REMINDER_CHANGED: 'Le solde ou la dernière relance a changé. Recharge la facture et vérifie son historique.',
  BILLING_INVALID_REMINDER: 'Vérifie le destinataire, le message et l’objet sur une seule ligne de 250 caractères maximum.',
  BILLING_REMINDER_SUSPENDED: 'La relance est suspendue ou la créance est soldée.',
  BILLING_SETTINGS_MFA_REQUIRED: 'Valide le second facteur pour modifier les paramètres de l’entreprise.',
  BILLING_OWNER_MFA_REQUIRED: 'Cette opération nécessite le compte propriétaire et un second facteur vérifié.',
  BILLING_TEST_IBAN_REQUIRED: 'Utilise un IBAN de recette avec le code banque 00000 et une clé valide.',
  BILLING_BANK_KEY_UNAVAILABLE: 'La clé de chiffrement de recette est indisponible.',
  BILLING_OWNER_REQUIRED: 'Seul le propriétaire peut modifier les paramètres.',
  BILLING_INVALID_TAX_OR_AMOUNT: 'Vérifie les quantités, prix, remises et régimes de TVA.',
  BILLING_DEPOSIT_UNAVAILABLE: 'Cet acompte doit être encaissé et disponible pour ce client.',
  BILLING_UBL_LEGAL_FIELDS: 'Complète les adresses de facturation électronique et les clauses de règlement avant l’émission.',
  BILLING_INVALID_PAYMENT_SPLIT: 'La ventilation doit correspondre au montant reçu et aux bases de TVA de cette facture.',
  BILLING_UBL_UNKNOWN_UNIT: 'Cette unité libre doit être associée à un code UBL avant transmission.',
  BILLING_UBL_REVIEW_EXEMPTIONS: 'La ventilation des exonérations nécessite une vérification.',
  BILLING_ROUTE_REQUIRES_REVIEW: 'La qualification de cette facture doit être vérifiée.',
  BILLING_FRAMEWORK_REQUIRED: 'Précise le cadre de prestation personnalisé.',
  BILLING_FRAMEWORK_REVIEW: 'Confirme un cadre de facturation électronique reconnu avant d’émettre cette pièce.',
  BILLING_DATES_REQUIRED: 'Renseigne les dates de prestation et une échéance valide.',
};
function api() {
  if (!localFixture) throw new Error('Cette opération est indisponible.');
  return supabase.schema('billing_api');
}
const pilotActions = new Set(['my_entities','workspace','document','record_action','save_draft',
  'discard_draft','mission_options_for_invoice','mission_options','draft_for_mission']);
export async function rpc(name, args, signal) {
  signal?.throwIfAborted();
  if (durablePilot && !pilotActions.has(name)) throw new Error('Cette opération est indisponible pendant le pilote.');
  const request=durablePilot?supabase.rpc('trainer_billing',{p_action:name,p_args:args??{}}):api().rpc(name,args);
  const {data,error} = await (signal?request.abortSignal(signal):request);
  signal?.throwIfAborted();
  if (error) throw Object.assign(new Error(errors[error.message] || (error.code==='42501' ? 'Accès refusé pour cet émetteur.' :
    'Opération non confirmée. Vérifie les informations ou recharge la page avant de réessayer.')),{billingCode:error.message});
  return data;
}
const seriesMessages={
  missing:errors.BILLING_SERIES_REQUIRED,
  future:errors.BILLING_SERIES_CHRONOLOGY,
  exhausted:errors.BILLING_SERIES_EXHAUSTED,
  external:errors.BILLING_SERIES_EXTERNAL,
};
// Never infer a counter from a list of invoices or a client-side number.
export async function readSeries(entity,signal){
  const unavailable={problem:'Vérification de la numérotation indisponible. Réessaie dans un instant.'};
  try{
    const row=await rpc('series_preview',{p_entity:entity},signal);
    if(row?.entity_id!==entity)return unavailable;
    if(Object.hasOwn(seriesMessages,row.status))return {problem:seriesMessages[row.status]};
    const number=value=>typeof value==='string'&&/^[A-Za-z0-9/-]{1,38}[0-9]$/.test(value);
    const first=row.last_number===null&&row.last_date===null;
    if(row.status!=='ready'||!number(row.next_number)||!first&&(
      !number(row.last_number)||row.last_number===row.next_number||!/^\d{4}-\d{2}-\d{2}$/.test(row.last_date)
    ))return unavailable;
    return {next:row.next_number,last:row.last_number,date:row.last_date};
  }catch{
    signal?.throwIfAborted();
    return unavailable;
  }
}
function pages(build,signal) {
  return readAllRows(()=>{
    // A paginated read must not start another page after switching accounts.
    signal?.throwIfAborted();
    const request=build();
    return signal?request.abortSignal(signal):request;
  });
}
export function rows(table,entity,order='id',signal) {
  if(durablePilot && table==='my_entities' && !entity) return rpc('my_entities',{},signal);
  return pages(() => {
    const query=api().from(table).select('*');
    if(entity) query.eq(table==='settings'?'id':'entity_id',entity);
    query.order(order);
    return order==='at'?query.order('id'):query;
  },signal);
}
export function reportRows(entity,days) {
  return readAllRows(()=>api().from('report_contributions').select('*').eq('entity_id',entity).in('actual_date',days)
    .order('actual_date').order('kind').order('source_id'));
}
export async function workspace(entity,signal) {
  if(durablePilot){
    const result=await rpc('workspace',{p_entity:entity},signal);
    if(!result || result.settings?.id!==entity || !['customers','documents','missions'].every(k=>Array.isArray(result[k])))
      throw new Error('Cet émetteur est indisponible.');
    return {balances:[],deposits:[],history:[],evidence:[],directory:[],...result};
  }
  const list=(table,order)=>rows(table,entity,order,signal);
  const [settings,customers,documents,balances,missions,deposits,history,evidence,directory]=await Promise.all([
    list('settings'),list('customers'),list('invoice_list'),list('balances'),
    pages(()=>api().rpc('mission_options_for_invoice',{p_entity:entity}).order('origin').order('mission_id'),signal),
    list('available_deposits'),list('history','at'),list('evidence_list'),
    pages(()=>api().rpc('directory',{p_entity:entity}).order('organization_name').order('contact_id'),signal),
  ]);
  signal?.throwIfAborted();
  if(!settings[0]) throw new Error('Cet émetteur est indisponible.');
  return {settings:settings[0],customers,documents,balances,missions,deposits,history,evidence,directory};
}
export function commandClient() {
  // Keep the command key after an uncertain network response; only discard it on success.
  const pending = new Map();
  return async (name,args,signal) => {
    signal?.throwIfAborted();
    const key=JSON.stringify([name,args]);
    if(!pending.has(key)) pending.set(key,crypto.randomUUID());
    // A write already sent may commit. Let it settle, but never act on its
    // acknowledgement in another screen or start the next command there.
    const result=await rpc(name,{...args,p_command:pending.get(key)});
    signal?.throwIfAborted();
    pending.delete(key);
    return result;
  };
}
export {money,kinds,regimeOptions as regimes} from '../../services/billing/display.mjs';
export const methods = {transfer:'Virement',cheque:'Chèque',card:'Carte',cash:'Espèces',other:'Autre'};
export {billingDay as today} from '../../services/billing/billing-day.mjs';
export function formSaved(element) {
  window.dispatchEvent(new CustomEvent('cp-trainer-draft-saved',{detail:element}));
}

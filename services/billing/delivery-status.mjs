import {money} from './display.mjs';
import {receiptCount,unpairedFiscalNotice} from './providers/superpdp-events.mjs';
import {previewMovements} from './providers/superpdp-movements.mjs';

const paymentCodes=new Set(['api:uploaded','api:validated','fr:200','fr:201','fr:202','fr:203',
  'fr:204','fr:205','fr:211','fr:212','ppf:validated','ppf:validated-ack',
  'ppf:payment-received','ppf:payment-received-ack']);

// Match the validation requirement of billing.sandbox_payment_review.
// A receipt and its fiscal acknowledgements alone cannot establish validation.
function validatedPaymentHistory(codes){
  return (codes.has('api:validated')||['fr:200','fr:201','fr:202','fr:203'].every(code=>codes.has(code)))&&
    [...codes].every(code=>paymentCodes.has(code));
}

// Only server-matched positive receipts can explain an offset. This
// description is deliberately not a provider request or an acknowledgement.
export function correctionPreview(delivery,entity,invoice){
  const {payment_projection:entries,payment_summary:summary,events}=delivery;
  if(delivery.payment_check!=='correction'||delivery.history_complete!==true||
     delivery.sandbox!=='submitted'||!Array.isArray(entries)||!entries.length||
     !validReversal(summary)||!Array.isArray(events))return null;
  const codes=events.filter(e=>e.provider==='superpdp-sandbox').map(e=>e.code);
  if(receiptCount(codes)!==entries.length||!validatedPaymentHistory(new Set(codes)))return null;
  const payments=[],offsets=[];
  for(const [i,row] of entries.entries()){
    if(!count(row?.cents)||typeof row.cancelled!=='boolean'||typeof row.day!=='string'||row.day.startsWith('0000-')||
       !/^\d{4}-\d{2}-\d{2}$/.test(row.day)||!Number.isFinite(Date.parse(row.day))||
       new Date(row.day).toISOString().slice(0,10)!==row.day)return null;
    const id=String(i+1),data={entity,invoice,cents:row.cents};
    payments.push({...data,id,kind:'payment',state:'confirmed'});
    if(row.cancelled)offsets.push({...data,id:'undo-'+id,source:id,kind:'correction',state:'local'});
  }
  const cancelled=offsets.reduce((sum,o)=>sum+o.cents,0);
  if(offsets.length!==summary.reversed||cancelled!==Math.round(summary.reversed_amount*100))return null;
  try{
    const {rows,netCents}=previewMovements({entity,invoice,events:[...payments,...offsets]});
    // The projected rows are matched *positive* receipts. A reversal has
    // only been recorded locally. Never net it into the reported amount.
    return {reported:(netCents+cancelled)/100,adjustment:-cancelled/100,net:netCents/100,
      rows:rows.map(row=>({amount:row.amountCents/100,
        day:entries[Number(row.source??row.id)-1].day,number:row.source??row.id}))};
  }catch{return null;}
}

const count=n=>Number.isSafeInteger(n)&&n>0;
const amount=n=>Number.isFinite(n)&&n>0&&Number.isSafeInteger(Math.round(n*100))&&Math.round(n*100)/100===n;
const validReversal=s=>count(s?.reversed)&&amount(s.reversed_amount)&&s.matched==null&&
  s.pending==null&&s.pending_amount==null&&s.unlinked==null;
function paymentDetail(check,summary,receipts){
  // Older single-payment responses only contain the server's check.
  if(check==='matched'&&receipts===1&&summary==null)summary={matched:1};
  if(!summary)return null;
  const {matched,pending,pending_amount,unlinked,reversed,reversed_amount}=summary;
  if(check==='correction'&&validReversal(summary)){
    const label=reversed===1?'Une annulation locale de ':reversed+' annulations locales pour ';
    return {tone:'attention',title:'Encaissement à vérifier',
      detail:label+money(reversed_amount)+'. Vérifie les déclarations concernées sur la plateforme. Aucune correction externe envoyée.'};
  }
  if(!count(matched)||reversed!=null||reversed_amount!=null)return null;
  if(check==='matched'&&matched===receipts&&pending==null&&pending_amount==null&&unlinked==null)
    return {tone:'recorded',title:'Encaissements concordants',detail:matched===1
      ? 'Les montants, les dates et la répartition de TVA correspondent aux règlements saisis. Le solde reste inchangé.'
      : 'Les '+matched+' règlements correspondent aux retours de la plateforme en montant, en date et en TVA. Le solde reste inchangé.'};
  if(check!=='mismatch')return null;
  if(matched===receipts&&count(pending)&&Number.isSafeInteger(matched+pending)&&amount(pending_amount)&&unlinked==null){
    const text=matched===1?'1 règlement sur '+(matched+pending)+' correspond':matched+' règlements sur '+(matched+pending)+' correspondent';
    return {tone:'pending',title:'Rapprochement partiel',
      detail:text+' aux retours de la plateforme. Montant saisi sans retour correspondant · '+money(pending_amount)+'. Vérifie le suivi avant toute nouvelle déclaration.'};
  }
  if(count(unlinked)&&matched+unlinked===receipts&&pending==null&&pending_amount==null){
    const text=unlinked===1?'Un retour de la plateforme reste':unlinked+' retours de la plateforme restent';
    return {tone:'attention',title:'Retour à vérifier',
      detail:text+' sans règlement local correspondant. Vérifie le relevé bancaire. Aucun paiement ajouté automatiquement.'};
  }
  return null;
}

/** Summarise only the technical progress of a simulated platform transmission. */
export function deliveryStatus({sandbox,events=[],history_complete,payment_check,payment_summary,payment_projection}){
  if(!sandbox)return null;
  if(sandbox==='rejected'){
    return {tone:'attention',title:'Dépôt refusé',detail:'Vérifie la pièce avant toute correction. La facture reste enregistrée.'};
  }
  if(sandbox==='reconciliation_required'){
    return {tone:'attention',title:'Dépôt à vérifier',detail:'La réponse manque. Ne dépose pas la pièce une deuxième fois. Actualise le suivi.'};
  }
  if(sandbox!=='submitted'){
    return {tone:'attention',title:'Statut à vérifier',detail:'Consulte l’historique avant toute action.'};
  }
  const history=events.filter(event=>event.provider==='superpdp-sandbox');
  // SUPER PDP returns a collection of events, not a single final status.
  // Never infer that a later event cleared a rejection or settled a balance.
  const codes=new Set(history.map(event=>event.code));
  const includesAny=(...values)=>values.some(code=>codes.has(code));
  if(includesAny('api:rejected','api:invalid','fr:213','fr:501')){
    return {tone:'attention',title:'Pièce rejetée après le dépôt',detail:'Consulte l’historique pour vérifier le dernier contrôle. Le solde reste inchangé.'};
  }
  if(codes.has('fr:210')){
    return {tone:'attention',title:'Refus du destinataire',detail:'Vérifie le motif du refus avant de corriger la pièce. Le solde reste inchangé.'};
  }
  if(history.some(event=>/^ppf:.*-rejected$/.test(event.code))){
    return {tone:'attention',title:'Rejet d’un flux fiscal',detail:'Vérifie le retour de la plateforme avant toute correction. Ne redépose pas la pièce.'};
  }
  if(includesAny('fr:206','fr:207','fr:208')){
    return {tone:'attention',title:'Historique à vérifier',detail:'Une approbation partielle, un litige ou une suspension a été signalé. Consulte les événements suivants.'};
  }
  const notice=unpairedFiscalNotice(codes);
  if(notice){
    return {tone:'attention',title:'Historique à vérifier',detail:notice==='payment'
      ? 'Un signal fiscal d’encaissement est arrivé sans le statut correspondant. Vérifie le règlement avant toute nouvelle déclaration.'
      : 'Un signal fiscal de refus ou de rejet est arrivé sans le statut correspondant. Actualise le suivi sans redéposer la pièce.'};
  }
  if(history_complete===false){
    return {tone:'pending',title:'Suivi incomplet',detail:'Il reste des statuts à vérifier. Ne redépose pas la pièce. Le solde reste inchangé.'};
  }
  if(codes.has('fr:212')){
    const receipts=receiptCount(history.map(event=>event.code));
    if(receipts===null)return {tone:'attention',title:'Encaissement à vérifier',
      detail:'Le nombre de signaux fiscaux dépasse celui des encaissements signalés. Vérifie le suivi avant toute nouvelle déclaration.'};
    const detail=history_complete===true&&validatedPaymentHistory(codes)&&
      (payment_projection==null||payment_check==='correction')&&paymentDetail(payment_check,payment_summary,receipts);
    if(detail)return detail;
    if(payment_check==='mismatch'){
      return {tone:'attention',title:'Écart d’encaissement',detail:'Compare les montants, les dates et la TVA avec les règlements saisis. Le solde reste inchangé.'};
    }
    const reason=payment_check==='correction'?'Une correction ou une annulation nécessite un contrôle.':
      payment_check==='missing'?'Aucun règlement local ne correspond à ce signal.':
      payment_check==='ambiguous'?'Plusieurs règlements ou statuts sont identiques.':
      'Le détail disponible ne permet pas de confirmer le règlement.';
    return {tone:'attention',title:'Encaissement à vérifier',detail:reason+' Aucun règlement ajouté automatiquement.'};
  }
  if(codes.has('fr:203') && !includesAny('fr:204','fr:205','fr:209','fr:211','fr:212')){
    return {tone:'recorded',title:'Mise à disposition',detail:'Le destinataire peut consulter la pièce. Ce statut ne confirme ni lecture ni paiement.'};
  }
  if(!history.length){
    return {tone:'pending',title:'Dépôt reçu',detail:'La plateforme de test n’a pas encore communiqué de statut.'};
  }
  return {tone:'recorded',title:'Dépôt suivi',detail:'Les étapes techniques figurent ci-dessous. Seuls les règlements enregistrés modifient le montant encaissé.'};
}

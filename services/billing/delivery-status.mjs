import {money} from './display.mjs';
import {unpairedFiscalNotice} from './providers/superpdp-events.mjs';

const count=n=>Number.isSafeInteger(n)&&n>0;
const amount=n=>Number.isFinite(n)&&n>0&&Number.isSafeInteger(Math.round(n*100));
function paymentDetail(check,summary){
  if(!summary)return null;
  const {matched,pending,pending_amount,unlinked,reversed,reversed_amount}=summary;
  if(check==='correction'&&count(reversed)&&amount(reversed_amount)){
    const label=reversed===1?'Une annulation locale de ':reversed+' annulations locales pour ';
    return {tone:'attention',title:'Encaissement à vérifier',
      detail:label+money(reversed_amount)+'. Vérifie les déclarations concernées sur la plateforme. Aucune correction externe envoyée.'};
  }
  if(!count(matched))return null;
  if(check==='matched'&&matched>1)
    return {tone:'recorded',title:'Encaissements concordants',
      detail:'Les '+matched+' règlements correspondent aux retours de la plateforme en montant, en date et en TVA. Le solde reste inchangé.'};
  if(check!=='mismatch')return null;
  if(count(pending)&&amount(pending_amount)&&unlinked==null){
    const text=matched===1?'1 règlement sur '+(matched+pending)+' correspond':matched+' règlements sur '+(matched+pending)+' correspondent';
    return {tone:'pending',title:'Rapprochement partiel',
      detail:text+' aux retours de la plateforme. Montant saisi sans retour correspondant · '+money(pending_amount)+'. Vérifie le suivi avant toute nouvelle déclaration.'};
  }
  if(count(unlinked)&&pending==null){
    const text=unlinked===1?'Un retour de la plateforme reste':unlinked+' retours de la plateforme restent';
    return {tone:'attention',title:'Retour à vérifier',
      detail:text+' sans règlement local correspondant. Vérifie le relevé bancaire. Aucun paiement ajouté automatiquement.'};
  }
  return null;
}

/** Summarise only the technical progress of a simulated platform transmission. */
export function deliveryStatus({sandbox,events=[],history_complete,payment_check,payment_summary}){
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
    const detail=history_complete===true&&paymentDetail(payment_check,payment_summary);
    if(detail)return detail;
    if(history_complete===true && payment_check==='matched'){
      return {tone:'recorded',title:'Encaissements concordants',detail:'Les montants, les dates et la répartition de TVA correspondent aux règlements saisis. Le solde reste inchangé.'};
    }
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

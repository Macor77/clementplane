/** Summarise only the technical progress of a simulated platform transmission. */
export function deliveryStatus({sandbox,events=[]}){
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
  if(history.some(event=>['api:rejected','api:invalid'].includes(event.code))){
    return {tone:'attention',title:'Pièce rejetée après le dépôt',detail:'Consulte l’historique pour vérifier le dernier contrôle. Le solde reste inchangé.'};
  }
  if(!history.length){
    return {tone:'pending',title:'Dépôt reçu',detail:'La plateforme de test n’a pas encore communiqué de statut.'};
  }
  return {tone:'recorded',title:'Dépôt suivi',detail:'Les étapes techniques figurent ci-dessous. Seuls les règlements enregistrés modifient le montant encaissé.'};
}

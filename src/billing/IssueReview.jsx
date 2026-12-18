const partyFields={
  issuer_status:['Paramètres · Facture et logo','status','Statut juridique de l’émetteur','document'],
  issuer_civil:['Paramètres · Facture et logo','civil_name','Prénom et nom de l’entrepreneur','document'],
  issuer_form:['Paramètres · Facture et logo','form','Forme juridique de la société','document'],
  issuer_capital:['Paramètres · Facture et logo','capital','Montant du capital social','document'],
  issuer_nda:['Paramètres · Facture et logo','nda','Numéro de déclaration d’activité et région d’enregistrement','document'],
  issuer_vat:['Paramètres · Identité','vat_number','Numéro de TVA de l’émetteur','identity'],
  issuer_certificate:['Paramètres · TVA','training_certificate','Attestation pour la formation exonérée. Si cette ligne est taxable, modifie son régime de TVA.','tax'],
  issuer_endpoint:['Paramètres · Transmission','routing_address','Adresse de facturation électronique de l’émetteur','delivery'],
  buyer_siren:['Fiche client','siren','SIREN du client professionnel'],
  buyer_endpoint:['Fiche client','routing_address','Adresse de facturation électronique du client associée à son SIREN'],
};
const invoiceFields={
  penalty:['Pénalités de retard','Taux de pénalités de retard ou formule applicable'],
  discount:['Conditions d’escompte','Conditions d’escompte, y compris si aucun escompte n’est accordé'],
  recovery:['Indemnité de recouvrement','Mention de l’indemnité forfaitaire de recouvrement de 40 €'],
  terms:['Conditions de règlement','Conditions de règlement'],
  order_reference:['Référence client ou bon de commande','Numéro du bon de commande établi par le client'],
};
export function legalItem(code) {
  if(code==='buyer_service')return {where:'Sur cette facture',key:'recipient_route',
    title:'Service destinataire à vérifier dans l’annuaire fictif'};
  if(partyFields[code]){
    const [where,key,title,tab]=partyFields[code];
    return {where,key,title,tab,party:code.startsWith('issuer_')?'issuer':'buyer'};
  }
  const [label,title]=invoiceFields[code];
  return {where:'Sur cette facture',label,title};
}
export function lineItems(draft,{customer,kind,original,due,today}) {
  const issues=[];
  const add=(label,title,line)=>issues.push({where:line==null?'Sur cette facture':'Ligne '+(line+1),label,title,line});
  if(!customer)add('Client','Client à facturer');
  if(['credit','correction'].includes(kind)&&!original)add('Pièce d’origine','Pièce d’origine de cet avoir ou de cette rectification');
  if(!due||due<today)add('Échéance','Date d’échéance au plus tôt à la date d’émission');
  if(!draft.lines.length)add('Ajouter une ligne ou des frais','Au moins une ligne de facture');
  const decimal=(v,min,max,places)=>v!=null&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max&&
    (String(v).split('.')[1]||'').length<=places;
  for(const [index,l] of draft.lines.entries()){
    if(!l.label?.trim())add('Désignation','Désignation du produit ou de la prestation',index);
    if(!l.unit?.trim())add('Unité','Unité de facturation',index);
    if(!decimal(l.quantity,0.0001,1000000,4))add('Quantité','Quantité positive (jusqu’à 4 décimales)',index);
    if(!decimal(l.unit_price,0,99999999,4))add('Prix unitaire HT (€)','Prix unitaire HT (zéro est accepté)',index);
    if(!decimal(l.discount_pct??0,0,100,2))add('Remise (%)','Remise entre 0 et 100 %',index);
    if(l.regime==='standard'&&!decimal(l.vat_rate,.01,100,2))add('TVA (%)','Taux de TVA applicable',index);
    const goods=l.nature==='goods',dates=l.service_dates||[];
    if(l.period_start!==undefined){
      if(!l.period_start||l.period_start>dates[0])add(goods?'Première livraison':'Début de prestation','Début de période valide',index);
      if(!dates[0])add(goods?'Dernière livraison':'Fin de prestation','Fin de période',index);
    }else{
      const missing=dates.findIndex(day=>!day);
      if(!dates.length||missing>=0)add((goods?'Date de livraison':'Date de prestation')+(dates.length>1?' '+(missing+1):''),'Date de '+(goods?'livraison':'prestation'),index);
    }
    if(l.postal_prefix&&!/^\d{2}$/.test(l.postal_prefix))add('Deux premiers chiffres du code postal','Deux chiffres pour le lieu, ou laisser ce champ vide',index);
  }
  if(draft.ship_to&&draft.lines.some(l=>l.nature==='goods')){
    for(const [key,label] of [['street','Rue de livraison'],['postal','Code postal de livraison'],['city','Ville de livraison'],['country','Pays de livraison (code ISO)']]){
      if(!draft.ship_to[key]?.trim()||(key==='country'&&!/^[A-Z]{2}$/.test(draft.ship_to.country)))add(label,label);
    }
  }
  return issues;
}

export function focusBillingField(container,{key,label,line}){
  if(!container)return;
  const scope=line==null?container:container.querySelectorAll('fieldset.bill-line')[line];
  const field=Array.from(scope?.querySelectorAll('input,select,textarea,button')||[]).find(el=>key?el.dataset.field===key:
    el.getAttribute('aria-label')===label||(el.tagName==='BUTTON'&&el.textContent.trim()===label));
  if(!field)return;
  for(let parent=field.parentElement;parent&&parent!==container;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  field.focus();
}

export default function IssueReview({panel,issues,stale,owner,busy,onFix,onCheck,onConfirm,onClose}) {
  return <section className="bill-review" aria-label="Vérification avant émission" ref={panel} tabIndex={-1}>
    <h3>{stale?'La facture a été modifiée':issues.length?'À compléter avant l’émission':'Les mentions contrôlées sont renseignées'}</h3>
    {stale?<button type="button" disabled={busy} onClick={onCheck}>Vérifier à nouveau</button>:issues.length?
      <><p>Tu peux enregistrer ce brouillon et le reprendre plus tard.</p><ul>{issues.map((item,i)=><li key={i}>
        <div><small>{item.where}</small><strong>{item.title}</strong></div>
        {item.party==='issuer'&&!owner?<span>À compléter par le propriétaire de l’entreprise</span>:
          <button type="button" disabled={busy} aria-label={'Corriger · '+item.where+' · '+item.title} onClick={()=>onFix(item)}>Corriger</button>}
      </li>)}</ul></>:
      <><p>La confirmation attribue un numéro et fige cette pièce de test.</p>
        <div className="bill-tools"><button type="button" onClick={onClose}>Continuer l’édition</button>
        <button type="button" className="bill-primary" disabled={busy} onClick={onConfirm}>Confirmer l’émission fictive</button></div></>}
  </section>;
}

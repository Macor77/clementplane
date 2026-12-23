/** Build the existing Brevo transactional e-mail envelope for offline inspection only. */
export function prepareInvoiceMail({snapshot,plan,pdfBase64,sender}) {
  if (snapshot?.simulation!==true || plan?.channel!=='email' ||
      !(plan.mail_to||snapshot.buyer?.email) || !(snapshot.fiscal?.email_consent||snapshot.fiscal?.has_invoice_contacts) || !snapshot.number ||
      !pdfBase64?.startsWith('JVBERi0') || !sender?.email?.endsWith('.invalid')) {
    throw new Error('BILLING_MAIL_UNAVAILABLE');
  }
  const to=(plan.mail_to||snapshot.buyer.email).trim().toLowerCase();
  const copies=[...new Set((plan.mail_cc||[]).map(email=>email.trim().toLowerCase()))].filter(email=>email&&email!==to);
  return {sender,to:[{email:to,...(to===snapshot.buyer.email?{name:snapshot.buyer.name}:{})}],
    ...(copies.length?{cc:copies.map(email=>({email}))}:{}),
    subject:'Facture '+snapshot.number,
    textContent:'Bonjour,\n\nVeuillez trouver ci-joint la pièce '+snapshot.number+'.\n\n'+snapshot.seller.name,
    attachment:[{name:'Facture-'+snapshot.number.replace(/[^\w-]/g,'-')+'.pdf',content:pdfBase64}]};
}

export function transmissionLabel(provider,code) {
  const match=provider==='brevo-fixture'?{
    delivered:'Délivré au serveur destinataire',opened:'Signal de consultation non probant',request:'Accepté pour traitement',
    hard_bounce:'Échec définitif de délivrance',soft_bounce:'Échec temporaire de délivrance',blocked:'Message bloqué',
  }:{
    'fr:200':'Dépôt validé','fr:201':'Émission par la plateforme',
    'fr:202':'Réception par la plateforme du client','fr:203':'Mise à disposition',
    'fr:204':'Prise en charge','fr:205':'Approbation','fr:206':'Approbation partielle',
    'fr:207':'Litige signalé','fr:208':'Suspension','fr:209':'Complément apporté',
    'fr:210':'Refus du destinataire','fr:211':'Paiement transmis',
    'fr:212':'Encaissement signalé à la plateforme','fr:213':'Rejet par la plateforme',
    'fr:501':'Document irrecevable',
    'ppf:refused':'Dépôt du fichier fiscal de refus','ppf:rejected':'Dépôt du fichier fiscal de rejet',
    'ppf:payment-received':'Dépôt du fichier fiscal d’encaissement',
    'ppf:payment-received-ack':'Accusé technique du fichier fiscal d’encaissement',
    'api:received':'Réception technique','api:accepted':'Acceptation technique',
    'api:uploaded':'Dépôt technique reçu','api:validated':'Contrôle technique réussi','api:invalid':'Document invalide',
    'api:sent':'Transmis par la plateforme','api:rejected':'Rejeté par la plateforme','api:acknowledged':'Accusé technique reçu',
  };
  return Object.hasOwn(match,code)?match[code]:code;
}

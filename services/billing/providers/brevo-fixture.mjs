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
    'fr:212':'Encaissement signalé à la plateforme',
    'api:uploaded':'Dépôt technique reçu','api:validated':'Contrôle technique réussi','api:invalid':'Document invalide',
    'api:sent':'Transmis par la plateforme','api:rejected':'Rejeté par la plateforme','api:acknowledged':'Accusé technique reçu',
  };
  return Object.hasOwn(match,code)?match[code]:code;
}

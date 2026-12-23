// Same guidance in the private pilot and the standalone demo.
export const superPdpSubtitle = '(Plateforme agréée de facturation électronique)';
export const newCustomerHelp = 'Tant que le lien est actif, tu n’as pas à le refaire pour chaque client. Ajouter un client ne l’inscrit pas chez SUPER PDP et ne déclenche aucun envoi. Il garde sa plateforme de réception.';
export const superPdpHelp = [
  ['À quoi sert le lien ?', 'SUPER PDP est une plateforme de facturation électronique. En reliant ton entreprise, tu autoriseras Clementplane à transmettre tes factures via SUPER PDP. Le rattachement seul n’enverra aucune facture.'],
  ['1. Dans Clementplane', 'Vérifie le nom et le SIREN de l’entreprise qui émet tes factures. Il s’agit de ton entreprise, pas de l’organisme de formation que tu factures.'],
  ['2. Chez SUPER PDP', 'Une page SUPER PDP s’ouvrira. Connecte-toi ou crée ton compte, puis sélectionne ou ajoute ton entreprise. SUPER PDP pourra vérifier ton identité et ton entreprise. Lis la demande et donne ton accord si tout est correct. Si le SIREN est différent, annule.'],
  ['3. De retour dans Clementplane', 'Tu reviendras automatiquement dans Clementplane pour vérifier le résultat. Tu pourras ensuite envoyer tes factures depuis Clementplane sans refaire ce parcours à chaque envoi. Le renouvellement de la connexion est prévu automatiquement. Après une longue période sans utilisation ou un retrait de l’accord, Clementplane pourra te demander de reconnecter ton entreprise. Tes factures et ton historique resteront accessibles.'],
  ['Et si j’ajoute un client ?', newCustomerHelp+' Pour une facture électronique entre entreprises françaises, vérifie le SIREN du client et son adresse de facturation électronique. Si plusieurs services sont proposés, demande au client lequel choisir.'],
  ['Et la réception ?', 'Le parcours prévu concerne uniquement l’émission. Tu gardes ton service de réception actuel. Tu n’as aucune clé API à copier.'],
  ['Dans cette simulation', 'Tu restes dans Clementplane. Aucun compte réel n’est créé, aucune facture n’est envoyée et aucun abonnement n’est souscrit.'],
];

# Prestataires / sous-traitants — Clementplane

Inventaire actualisé le 1er décembre 2026. Vérifier au moins annuellement les DPA, sous-traitants ultérieurs et lieux de traitement.

| Prestataire | Usage | Localisation / transfert à documenter | Action documentaire |
|---|---|---|---|
| Supabase | PostgreSQL, Auth, Edge Functions | projet Clementplane en eu-north-1, Stockholm (Suède) ; autres opérations du fournisseur selon DPA | conserver DPA et liste des subprocessors |
| Vercel | hébergement/déploiement web | fournisseur américain ; transferts éventuels hors EEE encadrés contractuellement | L’accord public vise les offres Pro et Enterprise. Le contrôle de l’équipe Formaplane du 1er décembre indique que le forfait actuel nécessite une évolution vers l’une de ces offres. Vérifier la couverture contractuelle avant d’ouvrir le dossier. [Accord Vercel](https://vercel.com/legal/dpa) |
| Brevo | e-mails transactionnels et nouveautés | infrastructure annoncée en UE ; vérifier sous-traitants du fournisseur | conserver DPA et liste des subprocessors |
| PulseHeberg | Service documentaire et validation des fichiers sur VPS Classic à Marseille, sauvegarde quotidienne chiffrée des pièces | SERVERD SAS assure l’exploitation et le support en France. Les éventuelles sauvegardes du VPS par l’hébergeur sont conservées en Allemagne, chiffrées, jusqu’à six mois. | L’article 1.3 rend l’accord applicable dès la souscription. La gamme Classic figure en annexe A. [Accord VPS](https://pulseheberg.com/fr/contracts/dpa-vps) |
| Google Workspace | messagerie et outils de communication | traitements selon configuration et CDPA Google | conserver CDPA et liste des subprocessors |

Pour les données traitées par Clementplane pour le compte d’un OF, prévoir dans le cadre contractuel les clauses nécessaires au titre de l’article 28 RGPD lorsque Clementplane agit comme sous-traitant.

### V1.2 : connexion au Google Agenda du formateur
Mise en service publique autorisée le 14 octobre 2026. Ne pas assimiler le compte Google personnel/Workspace choisi par le formateur au contrat Google Workspace de Clementplane : qualification, conditions Google API/User Data Policy, localisation et garanties de transfert à valider pour ce flux. La revue de publication doit conserver les preuves correspondantes. Le prestataire d'authentification/calendrier reçoit les données volontairement exportées ; le formateur contrôle le partage côté Google.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Connexion optionnelle au compte Microsoft choisi par le formateur ; ne pas confondre ce destinataire avec un contrat Microsoft détenu par Clementplane. Conditions personnelles/professionnelles, qualification, transferts et justificatifs à examiner avant activation ; aucune validation contractuelle inventée.

## 12 novembre 2026 — services publics de géocodage

IGN (`data.geopf.fr/geocodage/search`) : localisation des lieux saisis. API Découpage administratif (`geo.api.gouv.fr/communes`) : secours en cas d’indisponibilité, ville/code postal uniquement. Appels serveur sans identité ni jeton utilisateur transmis. Documentation du secours : https://geo.api.gouv.fr/decoupage-administratif/communes. Cet inventaire décrit les flux techniques ; il ne constitue pas une attestation de DPA, de lieu d’hébergement ou de durée de journalisation du fournisseur.

### Dossier professionnel · V1.8.0 candidate
Stockholm constatée pour le projet Supabase. Vercel sert le front. L’API documentaire utilise PostgreSQL et le service de validation privé traite les octets en clair pendant le contrôle à Marseille sur le VPS PulseHeberg. FirstHeberg a servi aux essais antérieurs sur pièces fictives. ClamAV, Pillow, qpdf/pikepdf et PDFium sont exécutés sur cet hôte. L’actualiseur récupère des signatures sans soumettre de fichier. Brevo reçoit une adresse et le texte de l’invitation, du code ou du rappel, sans pièce jointe. Le 21 novembre 2026, le compte Brevo indique un mois de conservation des journaux et aucun aperçu enregistré pour les nouveaux messages. Sur l’invitation du dossier reçue le 21 novembre à 17 h 38, le chargement du pixel et l’ouverture du lien direct ont été suivis d’un contrôle à 17 h 44. Seuls l’envoi et la livraison figuraient dans le journal et sur la fiche du contact. Accords applicables, sous-traitants ultérieurs, lieux d’assistance, accès du support et transferts restent à documenter avant ouverture. [Revue de qualification](../sprints/v1.8.0/LEGAL_REVIEW.md).

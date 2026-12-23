# Programme de facturation Clementplane — architecture et sécurité (cadrage initial)

> 10 décembre 2026 · Mini-sprint 1/4 · **document de conception, aucun déploiement**
> Epic #39 ; mini-sprints #40 (architecture), #41 (module formateurs), #42 (plateforme agréée), #43 (recette).

## 1. Vision et frontières du produit

- Au lancement, **seul l'espace formateur** possède des écrans de facturation.
- **Un moteur de facturation multi-entreprises unique** servira ensuite le futur ERP OF ; il n'est pas couplé à la table `trainers` ni à une organisation précise.
- Facturation depuis une mission personnelle ou confiée par un OF, ou facture entièrement manuelle.
- **Les données de la facture constituent leur propre instantané juridique et financier** : modifier une facture ne modifie ni une mission, ni le tarif convenu, ni le bilan de formation.
- La facture relève de l'entreprise **émettrice**, non du compte informatique ; un même utilisateur peut agir dans plusieurs contextes mais les droits sont vérifiés par émetteur.
- Une entreprise cliente peut être un contact du réseau « Mes OF » ou une entité externe.

## 2. Socle technique observé

- Frontend React/Vite, Supabase PostgreSQL/Auth/Edge Functions, Vercel ; envois transactionnels Brevo via fonction serveur `send-transactional-email` (émetteur technique actuel `contact@clementplane.fr`).
- Cinq rubriques formateur dans `TrainerNavigation.jsx` ; une nouvelle entrée « Facturation » sera à prévoir, avec adaptation de la navigation mobile (ne pas sacrifier l'accès aux Paramètres).
- Les missions personnelles et les missions OF ont des routes et sources distinctes ; les bilans utilisent déjà une table partagée et une table privée.
- La documentation RGPD existante comprend registre, sous-traitants, conservations, droits et violations, à compléter spécifiquement pour le module de facturation.
- Vérification en lecture seule du projet Supabase Clementplane : région `eu-north-1` (Suède, UE). Les avertissements de l'advisor doivent être examinés **fonction par fonction** ; leur seule présence ne prouve pas une faille. La documentation RGPD signale une vérification encore ouverte du DPA Vercel.

## 3. Modèle conceptuel proposé (noms provisoires)

| Entité | Principales responsabilités |
|---|---|
| `billing_entities` | Identité juridique de l'émetteur, SIREN, coordonnées, statut fiscal, RIB vérifié, modèle de facture, configuration de conservation ; peut être un formateur ou un OF |
| `billing_memberships` | Permissions utilisateur ↔ entreprise émettrice, rôles explicites, historique des habilitations |
| `billing_customers` | Client juridique de la facture ; liens optionnels au réseau des OF, informations de transmission et contacts financiers |
| `billing_customer_terms` | Conditions propres au client ; priorité de sélection : défaut émetteur → client → facture |
| `billing_documents` | Facture, acompte, avoir, rectification ; statut brouillon/émis, séquence, dates, références, totaux fiscalement validés, numéro attribué à l'émission |
| `billing_document_lines` | Lignes libres ordonnables, quantité, unité, désignation, prix, remise, taux/régime TVA, catégories et références facultatives |
| `billing_document_missions` | Association N:N missions ↔ documents pour factures groupées, partielles et anti-doublons ; conserve origine personnelle/OF |
| `billing_payments` | Paiements datés, montant, mode, référence, compte bancaire, corrections par événement traçable, suivi des paiements partiels |
| `billing_disputes` | Litiges/procédures collectives par client et créance, type, jugement, BODACC, mandataire, preuves, échéances à valider |
| `billing_dispatches` | Envois réglementaires ou e-mails, identifiants fournisseur, tentatives idempotentes, horodatage et statuts distincts |
| `billing_event_log` | Événements métier immuables : émission, corrections, règlements, relances, litiges, changements sensibles, action et acteur |
| `billing_archives` | Références de fichiers immuables et empreintes d'intégrité (PDF, format structuré, justificatifs et accusés) |

Les noms et cardinalités seront arrêtés avant migration. Éviter les accès directs client aux tables sensibles : privilégier les opérations atomiques serveur et des vues minimisées contrôlées.

### Statuts **indépendants**
1. **Document** : brouillon → émis ; facture émise jamais librement modifiable ; corrections via avoir/rectification.
2. **Transmission** : préparation / déposée / mise à disposition / rejetée / etc. selon plateforme et statuts disponibles.
3. **E-mail** : non envoyé / accepté par fournisseur / délivré / échec / ouverture éventuelle non probante ; aucune « preuve de lecture » automatique.
4. **Règlement** : solde calculé par sommes de paiements valides et avoirs applicables ; impayé / partiellement payé / payé.
5. **Recouvrement** : normal / relance / litige / procédure collective / irrécouvrable ; un litige ne règle ni n'efface la créance.

## 4. Invariants et contrôles côté serveur

- Numérotation unique, chronologique et continue **par entité émettrice et séquence légalement cohérente**, attribuée de façon transactionnelle à l'émission ; reprise des numéros existants sans chevauchement.
- Calculs et validation TVA côté serveur ; devise, arrondis et montants en décimaux, jamais dans des `float` binaires sans stratégie d'arrondi.
- Informations fiscales et mentions légales exigées selon contexte : un « sans TVA » par franchise en base n'est pas équivalent à une opération exonérée au titre du CGI 261.
- Aucun envoi réel lors d'un test ; identifiants d'essai et de production séparés ; clé de prestataire **uniquement côté serveur**.
- Idempotence pour : émission, affectation numéro, création de paiement, envois, reprises après panne et événements webhook.
- Aucune facture émise supprimée ou remplacée silencieusement, même lorsque son auteur ferme son compte.
- Documents privés, URLs signées courtes si téléchargement, contrôle serveur d'autorisation sur chaque document et opération.
- Toute correction d'un paiement laisse une trace vérifiable. Les montants des missions ne sont jamais recalculés d'après les factures.

## 5. Matrice d'accès minimale à tester

| Profil | Brouillon émetteur A | Facture émise A | Brouillon émetteur B | Facture client OF reçue |
|---|---|---|---|---|
| Formateur habilité A | lire/éditer | lire, suivre paiement | interdit | voir seulement ses pièces autorisées |
| Formateur B | interdit | interdit | selon ses propres habilitations | interdit sauf destination autorisée |
| Membre OF destinataire A | interdit | éventuel accès **uniquement** au document officiellement reçu, si fonctionnalité future activée | interdit | voir ses seules pièces destinataires |
| Membre OF autre | interdit | interdit | interdit | interdit |
| Utilisateur cumulant formateur + OF | accès **selon contexte et habilitation** | idem | accès uniquement s'il est habilité | idem |
| Administrateur plateforme | pas d'accès au contenu commercial par défaut ; outils de support exceptionnels, tracés et justifiés |

Vérifier concrètement : IDOR (changement d'UUID), liens de téléchargement devinés, sérialisation des endpoints, RLS malgré rôle cumulant plusieurs espaces, fonctions `SECURITY DEFINER`, service role, secrets, exports, sauvegardes.

## 6. Envoi et conformité — routeur métier

- L'émetteur renseigne ou confirme sa qualité, son statut fiscal et les opérations concernées. Le routage ne doit jamais reposer seulement sur le taux de TVA affiché.
- Pour les opérations dans le champ et à l'échéance applicable : transmission via une **plateforme agréée** ; dates et statuts officiels tracés. Pour les opérations hors obligation d'émission : proposer un circuit autorisé, sans e-reporting indu.
- Facture électronique valide ≠ simple PDF envoyé par e-mail ; le message facultatif d'accompagnement n'est pas une seconde émission.
- Fournisseur SUPER PDP candidat à tester **exclusivement en sandbox** via adaptateur indépendant. Contrat, onboarding multi-émetteurs, KYC, coût complet et réversibilité à confirmer.
- Le portail Chorus Pro et les particularités de la sphère publique seront traités dans les règles de routage avant toute ouverture réelle.
- Déclenchement manuel des relances en V1, automatisation ultérieure désactivée par défaut ; relance amiable suspendue seulement pour les créances concernées par la procédure/litige.
- Traces Brevo : « délivré » n'est pas « lu » ; tracking d'ouverture non activé avant vérification RGPD.

## 7. Gouvernance des données et durabilité

- Mise à jour du registre RGPD, contrats DPA/sous-traitants, notice et contrat formateurs/OF ; qualifier responsable de traitement / sous-traitant selon opération.
- Conservation réglementaire des factures et pièces comptables : **10 ans**, avec modèle d'archivage indépendant de la fermeture du compte ; gérer les droits d'accès, purges sélectives et export pour le titulaire.
- Conserver preuves de transmission et versions juridiquement utiles ; logs techniques éphémères selon durée documentée distincte.
- Chiffrement transit/repos, sauvegardes et tests de restauration, procédure incident, suppression graduelle, confidentialité des IBAN et documents.
- Vérifier les garanties DPA et transferts exacts de Supabase, Vercel, Brevo et de la plateforme agréée; ne pas prétendre avoir audité ces contrats tant que non vérifiés.
- Analyse de risques RGPD écrite ; AIPD si l'analyse établit le risque élevé.

## 8. Vérifications et critères de sortie du mini-sprint 1

- [ ] Approuver le modèle conceptuel, les transitions et les invariants.
- [ ] Effectuer une revue détaillée des alertes Supabase ; corriger seulement après analyse, tests et autorisation de migration.
- [ ] Documenter les responsabilités RGPD et les DPA / lieux exacts de traitement.
- [ ] Concevoir et tester RLS, RPC et permissions dans une **base de préproduction distincte** avec des identités et factures fictives.
- [ ] Construire une stratégie de numérotation/reprise du passé, archivage dix ans, fermeture de compte, export et restauration.
- [ ] Valider la stratégie de connecteur de plateforme agréée et les clés séparées.
- [ ] Préparer la suite mini-sprint 2, sans aucun changement de la production ni inscription réelle.

## Références

- [Epic et découpage](https://github.com/Macor77/clementplane/issues/39)
- [Contrôles préliminaires existants](../../rgpd/README.md)
- [Architecture actuelle](../../ARCHITECTURE.md)
- [Règles de facturation (Service Public)](https://entreprendre.service-public.gouv.fr/vosdroits/F31808)
- [Conservation (Service Public)](https://entreprendre.service-public.gouv.fr/vosdroits/F23208)
- [Calendrier officiel (DGFiP)](https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation)
- [Opérations exonérées CGI 261 (DGFiP)](https://www.impots.gouv.fr/professionnel/questions/je-nemets-pas-de-facture-ou-je-facture-sans-tva-suis-je-concerne-par-la)

## 9. Réalisation technique du 10 décembre 2026

Le schéma candidat, les autorisations et le cycle brouillon/émission fictive se trouvent dans [le socle SQL isolé](../../../supabase/operations/billing/). La [recette et la matrice des permissions](RECETTE_SOCLE.md) précisent les contrôles exécutés, la reprise de numérotation et le passage aux mini-sprints suivants. Le [dossier données et contrats](DONNEES_ET_CONTRATS.md) recense les conditions encore ouvertes. Vincent a validé l'architecture multi-émetteurs pour la poursuite du développement isolé le 10 décembre 2026.

## 10. Accès au pilote privé en recette

### Ouverture progressive · 23 décembre 2026

Le groupe envisagé le 17 décembre se constitue à partir du premier formateur volontaire, jusqu’à cinq participants désignés individuellement par Vincent. La limite technique s’applique aux comptes distincts, indépendamment du nombre d’entreprises. Une suspension individuelle peut réduire ce nombre à tout moment. Le contrôle comporte trois conditions cumulatives.

1. L’environnement doit autoriser la recette locale. Le navigateur et la passerelle doivent être sur la boucle locale.
2. Le pilote doit être ouvert côté serveur et le compte authentifié doit occuper une place active. La [migration de recette 042](../../../supabase/operations/billing/042_private_pilot.sql) ne préinscrit personne. Sans décision de l’opérateur, tout est fermé.
3. Le compte doit toujours avoir un profil formateur et une habilitation pour l’entreprise demandée. Les permissions de lecture, modification, propriété et le second facteur existants continuent de s’appliquer.

### Contrôles serveur

- Les cinq numéros de place sont exclusifs et chaque compte ne peut en occuper qu’un. Le profil de l’entreprise ne transmet aucun droit de participation. Supprimer le compte libère sa place.
- La politique restrictive sur les habilitations s’applique aussi au rôle d’écriture. Les fonctions de mission à privilèges élevés contrôlent également la participation via la fonction commune de permission.
- La projection de recette `billing_api.pilot_access` renvoie les seules habilitations du formateur connecté, sans répertoire des participants ni numéro de place. Les droits dépendent de la base au moment de la requête. Le navigateur ne mémorise aucune liste sur le poste.
- L’opérateur de recette est seul habilité à gérer les places et l’interrupteur général. Les interfaces applicatives de facturation ne proposent aucun droit d’administration du pilote.

La [répétition de l’admission individuelle](VALIDATION_ET_BASCULE.md#ajouter-un-formateur-en-cours-de-pilote--23-décembre-2026) permet de préparer une nouvelle entreprise indépendante sans interrompre les lectures des participants déjà admis. Cette opération est limitée à la base de test jetable. Aucun droit d’administration n’est ajouté aux interfaces.

### Révocation et retour arrière

Dans la base jetable, détacher un compte ou désactiver sa place retire le droit dès la prochaine requête. Suspendre le pilote ferme l’accès pour tous sans supprimer les documents, les mouvements, les justificatifs ou les habilitations métier. Toute reprise doit respecter la liste validée. Un fichier déjà téléchargé demeure entre les mains de son détenteur.

La [vérification dans le navigateur](../../../src/billing/usePilotAccess.js) actualise les droits lors du chargement, de l’entrée ou de la sortie du module, du retour au premier plan et de la reconnexion. Elle se répète toutes les 30 secondes au premier plan. La réponse doit correspondre au compte et au profil de la session courante. Une panne, une réponse incohérente ou un délai de six secondes dépassé masque le module. Le retour depuis le cache de navigation impose une nouvelle lecture. Une session hors ligne ou expirée perd également l’affichage.

Cette recette n’active ni la production ni un canal de transmission. Avant une ouverture réelle, vérifier la gestion sécurisée et la traçabilité des attributions par l’opérateur, les accès avec des comptes réels autorisés en préproduction, le comportement sur une application installée et la reprise après incident. Voir les [critères et la décision d’élargissement](VALIDATION_ET_BASCULE.md#pilote-privé-de-facturation).

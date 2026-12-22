# Transmission et e-reporting en recette

Depuis le 15 décembre, les deux accès fictifs SUPER PDP ont été vérifiés sur le poste du propriétaire. La facture et son avoir sont passés par le site du prestataire. Le contrôle des quatre exemplaires par API a réussi le 16 décembre. Les tests de la branche utilisent des réponses en mémoire. Un [essai opérateur](ACCES_SANDBOX.md#essai-démission-par-api) distinct permet de vérifier le dépôt dans le bac à sable. La rubrique formateur peut préparer une transmission sur le serveur local et télécharger le XML généré depuis l’instantané émis. Tous les états créés par ce parcours sont explicitement simulés.

## Routage et données d’encaissement

Le serveur fige avec chaque pièce la catégorie de l’émetteur, l’exigibilité de TVA, l’attestation de formation, la situation vérifiée du client et son consentement e-mail. Le circuit est recalculable depuis cet instantané. Le formulaire de recette couvre les prestations de services ordinaires d’un émetteur établi en France métropolitaine.

| Situation qualifiée | Traitement |
| --- | --- |
| Entreprises établies en France, opération dans le champ | Plateforme à l’échéance applicable à l’émetteur. Le régime de franchise reste dans le champ. |
| Formation exonérée et attestation vérifiée | E-mail possible avec accord du client. L’exonération se détermine opération par opération. Les prestations mixtes à qualifier restent en revue. |
| Particulier | Circuit direct et préparation des données de transaction à compter de l’obligation. |
| Service international | Préparation limitée à la qualification explicite en TVA française sans autoliquidation et hors régime particulier. Autres situations en revue. |
| Client public français | Orientation vers Chorus Pro. |
| Prestations exigibles sur encaissement | Date réelle, montant TTC et ventilation par taux. L’option sur les débits écarte ce flux. Une annulation reste une contribution à régulariser. |

Le bloc de préparation manuelle a été retiré de **Factures**. Dans l’espace de recette, les relevés fictifs sont préparés en mémoire à l’ouverture puis actualisés après émission, encaissement ou annulation. Le calcul se base sur la date d’émission ou la date réelle de l’encaissement, indépendamment des filtres du tableau. Une annulation invalide le relevé de la journée du paiement initial. Les relances et notes ne relancent aucune lecture fiscale.

Chaque émetteur dispose d’une session distincte. La vue `report_contributions` est lue par lots de 40 dates avec les droits de l’appelant et une pagination stable. Les documents émis et les mouvements sont immuables. Seules les journées dont le nombre d’événements a changé sont relues pendant une session. Les vérifications utiles figurent sur la facture concernée. Les données sources conservées permettent de recalculer les relevés à la réouverture. Ce traitement de recette ne programme aucune déclaration, ne fonctionne pas lorsque l’application est fermée et n’effectue aucune transmission externe.

Chaque journée distingue B2C, prestations internationales qualifiées et encaissements domestiques. Les pièces à revoir, avoirs, franchises à traiter en reporting et encaissements multitaux non ventilés restent identifiables. L’émission de périodiques, les corrections de déclarations déjà remises, les agrégats d’une période multi-régime et la déclaration réelle attendent une validation fournisseur. Le calendrier des obligations distingue GE/ETI à partir de septembre 2026 et PME/micro à partir de septembre 2027, sous réserve de la qualification de l’émetteur. Les cas de groupe TVA ou hors métropole exigent une revue.

Sources consultées le 10 décembre 2026 : [calendrier DGFiP](https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation), [franchise et exonérations](https://www.impots.gouv.fr/professionnel/questions/je-nemets-pas-de-facture-ou-je-facture-sans-tva-suis-je-concerne-par-la), [transactions et paiements](https://www.impots.gouv.fr/sites/default/files/media/1_metier/2_professionnel/EV/2_gestion/290_facturation_electronique/fiches_reforme/fiche-1_f_ps.pdf), [Chorus Pro](https://entreprendre.service-public.gouv.fr/vosdroits/R52176).

## Contrat fournisseur et réversibilité

L’intégration de recette retient UBL 2.1 parmi les formats acceptés par l’API. Les codes 380, 381, 384 et 386 représentent les types de pièces gérés. PostgreSQL produit les éléments XML échappés et les montants décimaux. Le récapitulatif d’acompte reprend les bases par taux et les références d’origine. Une unité libre non mappée bloque le XML. La génération n’attribue jamais de numéro supplémentaire.

La recette suit le contrat SUPER PDP 1.45.0.beta consulté le 16 décembre 2026. La règle de dédoublonnage des données de e-reporting ne garantit pas celle des factures. Les événements PPF de type « ack-error » ne sont plus émis. Leur absence ne commande aucune nouvelle tentative. Le connecteur vérifie le mode bac à sable et l’identité attendue sur le domaine partagé. Le contrat de soumission utilise un XML, une référence externe UUID et la règle B2B. Le journal d’essais réserve une tentative unique par pièce et entreprise avant le POST. Une réponse ambiguë, une panne ou un identifiant incohérent imposent le rapprochement. L’API ne promet pas que la seule référence externe dédoublonne les dépôts. Les événements sont paginés, vérifiés par document et conservés comme historique. Une acceptation de dépôt ou de transport ne solde aucune créance. L’export du propriétaire comprend les pièces, empreintes et événements indépendamment de la plateforme.

Le circuit e-mail utilise le format de l’infrastructure Brevo existante pour une enveloppe fictive avec PDF. Le navigateur n’a aucun accès aux secrets. Le contrôle des signatures, l’anti-rejeu et le format des webhooks restent à confirmer par écrit pour ce contrat. La recette utilise la lecture des événements. Aucun endpoint webhook entrant ni suivi d’ouverture n’est activé pour la facturation. [Documentation SUPER PDP](https://www.superpdp.tech/openapi/) · [OpenAPI](https://api.superpdp.tech/openapi/superpdp.json)

## Validation effectuée

Six pièces générées dans la base de recette ont été validées indépendamment avec les XSD OASIS UBL 2.1 et le Schematron européen EN 16931 version 1.3.17 : facture à deux taux avec remise, avoir, rectification, acompte, solde avec déduction et franchise. Le test vérifie l’empreinte des octets exportés. La recette finale ajoute les règles françaises FNFE-MPE flux 2 du profil EN 16931 et les adresses de routage 0225, les trois clauses de règlement et les références datées. L’épreuve utilise lxml et Saxon-HE et se déclenche avec BILLING_TEST_UBL_VALIDATORS. La recette navigateur couvre le téléchargement du XML après une simulation de transmission.

Avant une ouverture, vérifier les habilitations, l’annuaire français hors test, la couverture des différents profils, les mentions, les corrections et les encaissements successifs. Le contrôle des deux adresses Peppol fictives ne valide pas l’annuaire national. Demander les conditions multi-émetteurs, mandats, KYC, tarification, DPA, délais d’incident et export de sortie. L’acceptation fournisseur du ticket #42 reste ouverte.

## Reprise après une réponse perdue

La première tentative réserve la pièce et sa référence avant le dépôt. Si la réponse se perd, l’opérateur peut relancer le traitement avec la même référence. La base contrôle le lien entre la pièce, l’entreprise, l’empreinte et la référence. Une tentative déjà réservée conduit l’adaptateur à consulter les factures sortantes de l’entreprise sandbox. La liste est paginée par identifiant. Le nombre total, les indicateurs de pages et la progression des identifiants doivent rester cohérents pendant toute la lecture. Le rapprochement parcourt cette liste et compare la référence exacte sur chaque page.

Une seule correspondance permet de récupérer le fichier original. Le serveur compare sa longueur et son empreinte SHA-256 aux valeurs calculées sur l’archive locale. Pour les deux racines UBL de Clementplane uniquement, il essaie aussi les deux déclarations observées sur le site, `<?xml version="1.0" encoding="UTF-8"?>` suivie ou non d’un seul saut de ligne LF. Il ne modifie ni l’archive ni son empreinte. Il n’interprète pas et ne réécrit pas le XML distant. Une réponse partielle, un encodage différent, un espace ajouté ou une valeur modifiée empêchent la confirmation. Le résultat confirme uniquement le dépôt technique. Une référence introuvable ou dupliquée, une page incohérente, une lecture interrompue ou un fichier différent laissent le dépôt à vérifier. Aucun de ces résultats ne déclenche un deuxième dépôt. Une recherche interrompue peut être reprise en lecture.

Les tests hors ligne rejouent la perte de réponse, une correspondance sur la deuxième page, un doublon découvert après la première correspondance et les refus ci-dessus. La lecture du 16 décembre confirme les deux variantes de déclaration XML en sandbox. Reste à mesurer la visibilité d’un nouveau dépôt par API. [Contrat OpenAPI de SUPER PDP](https://api.superpdp.tech/openapi/superpdp.json)

## Traitement côté serveur du 15 décembre 2026

La version de travail réunit la composition de la PR #51 (`614f28a`) et la reprise de la PR #52 (`634af97`). Les deux scripts 035 avaient des objets différents. Le suivi des factures garde le numéro 035, le rapprochement passe en 036. La démonstration v11 continue de préparer les données en mémoire. La branche de recette ajoute un traitement indépendant du navigateur sur PostgreSQL local. Aucun processus permanent ni transfert externe n’est activé.

### Préparer une journée

1. La base enregistre dans la transaction de la facture ou de l’encaissement la journée à recalculer. Une annulation reprend la date du versement. Une relance ou une note laisse ces données intactes. Le script 037 reprend aussi les jours existants.
2. Le processus local réserve une journée pour deux minutes et libère la transaction avant le calcul. Un autre processus peut traiter les autres jours. Un mouvement plus récent invalide la réservation précédente. Le résultat tardif est écarté.
3. Le calcul appelle le même module JavaScript que l’écran. Un encaissement annulé sort de la somme uniquement si son identifiant, sa facture, son périmètre et son montant concordent. La correction reste à vérifier. Les relevés précédents restent disponibles.
4. La base enregistre le brouillon et le statut dans une même transaction. Une erreur de calcul entraîne un nouvel essai après 30 secondes, avec un délai croissant plafonné à une heure. Une interruption du processus libère le travail à l’expiration de la réservation.
5. Le formateur autorisé peut consulter le statut de son entreprise dans `billing_api.reporting_status`. Le propriétaire avec second facteur retrouve les révisions dans son export. Les statuts « prepared » et « review » indiquent respectivement un calcul local terminé et une vérification métier nécessaire. Aucun des deux ne constitue une déclaration.

### Vérifier les événements d’une transmission fictive

L’adaptateur `syncDocumentEvents` contrôle la société sandbox, la direction, la référence externe et la pièce à chaque page. Le traitement s’arrête si le journal ne confirme pas le dernier événement. La fonction privée `billing.save_sandbox_page` rattache la page à la tentative réservée. Elle écarte les changements de pièce, les pages incomplètes qui sautent le curseur et les doublons incohérents. La date de consultation ou un rejet ne modifient jamais le montant encaissé.

Le test intégré relie le transport simulé au journal PostgreSQL. L’écran distingue mise à disposition, rejet technique, refus et historique demandant vérification. Il n’infère ni une lecture ni un encaissement de ces événements. Les historiques de remise du premier essai sont confirmés par API. Le [pilote du 17 décembre](ACCES_SANDBOX.md#résultat-du-pilote-de-paiement-et-de-rejet) confirme un encaissement partiel et un rejet après dépôt. Les pages multiples et les corrections restent à éprouver chez SUPER PDP. Aucun point d’entrée webhook n’a été ouvert.

[Essais et conditions de poursuite](RECETTE_SERVEUR.md)


### Conserver la première réponse et reprendre le traitement

Le script 040 enregistre un accusé ou un refus avant le premier événement. Une tentative sans réponse reste à rapprocher. Le service local `runSandboxDispatch` part de l’original figé et de la société liée à l’émetteur. Il réutilise la référence d’une tentative existante. Il ne demande un dépôt initial que si son appelant le permet explicitement. Les reprises consultent les pièces et les événements. Un rejet ultérieur reste dans le journal à côté de l’accusé initial.

Le service requiert le client PostgreSQL de recette et un transport injecté. Aucun transport d’émission n’est raccordé au site. Le contrôle des deux identités est un programme distinct. [Accès sandbox](ACCES_SANDBOX.md).

Le script 041 limite la prévisualisation du statut `fr:212` aux factures B2B françaises de services de la simulation, validées techniquement et assorties d’une ventilation vérifiée. La simulation accepte une validation technique ou le parcours français complet de 200 à 203. Une livraison partielle, un litige, une suspension, une approbation partielle, un rejet ou un refus demandent une vérification. Le statut reprend la date effective du paiement et les montants TTC répartis par taux. Un statut 212 antérieur bloque prudemment tout nouvel aperçu pour la même pièce tant que la règle applicable aux paiements successifs n’a pas été vérifiée. Le cas d’un avoir ou d’une correction reste également à instruire. La préparation suit la structure de [l’exemple de SUPER PDP](https://github.com/superpdp/examples/blob/main/quick_start.js) et ne prouve aucune acceptation par le fournisseur.

### Comparaison en lecture seule des encaissements

Dans la recette du 17 décembre 2026, le vendeur peut comparer les statuts `fr:212` reçus sur une facture fictive aux versements saisis dans Clementplane. Le [schéma de lecture SUPER PDP 1.45.0.beta](https://www.superpdp.tech/openapi/#superpdp/tag/invoice_events/GET/v1.beta/invoice_events) décrit `details[].reported_data[]`. Le [schéma de création](https://www.superpdp.tech/openapi/#superpdp/tag/invoice_events/POST/v1.beta/invoice_events) mentionne le montant total par défaut en l’absence de détail. La comparaison exige des montants explicites. Elle ne crée aucun événement.

Le périmètre retenu pour les essais couvre les factures françaises de services entre entreprises, avec TVA standard sur encaissement. Pour chaque signal, le connecteur vérifie une seule date civile, la devise EUR, le type MEN, les montants positifs et une seule ligne par taux. Il traite les nombres décimaux sans arrondi et refuse les fractions de centime. Un seul groupe contenant au plus 32 lignes est admis pour cet essai. Les autres cas, les corrections et les valeurs manquantes restent à vérifier.

Le journal interne conserve, pour les lignes exploitables, une empreinte SHA-256 calculée sur la date et les couples taux-montant triés. Le taux est exprimé en centièmes de point et la somme en centimes. Une relecture du même événement avec une empreinte différente est bloquée. Les notes libres et les pièces jointes du prestataire ne sont pas conservées par ce traitement. L’empreinte est une donnée de comparaison soumise aux droits de l’entreprise. Elle ne constitue ni une signature du fournisseur ni un justificatif bancaire. Le format de sortie portable et la réponse de suivi omettent cette empreinte. Seule la sauvegarde complète de la base la conserve.

La fiche compare les ensembles de versements sur un journal complet. Elle indique une concordance uniquement si chaque versement trouve une contrepartie unique et si aucun versement ne manque de part et d’autre. Un rejet, une correction locale ou une lecture incomplète empêche cette confirmation. Le script 041 continue de bloquer la préparation d’un nouvel encaissement après un premier statut. Le principe des montants a été précisé le 18 décembre. Les essais externes de correction restent à réaliser. [Cas de recette](RECETTE_SERVEUR.md#comparaison-des-encaissements--17-décembre-2026).

## Actualisation de la fiche du formateur · 17 décembre 2026

Pour une transmission de plateforme simulée, la fiche visible relit le suivi local chaque minute, au retour en ligne et quand l’onglet redevient visible. Changer de pièce ou fermer la fiche arrête cette lecture. Une actualisation manuelle prime sur une réponse automatique ancienne. Si la lecture échoue, l’historique précédent est signalé comme potentiellement incomplet et la concordance est masquée jusqu’à la prochaine réussite.

Ces opérations relisent uniquement les données déjà disponibles pour ce formateur chez Clementplane. Le prestataire ne reçoit aucune requête depuis la page. La lecture côté serveur dépend d’un opérateur de recette distinct. Aucune souscription en production.

## Source des événements et protection de la lecture · 17 décembre 2026

Le [guide de synchronisation SUPER PDP](https://www.superpdp.tech/documentation/14) décrit la consultation régulière des événements par entreprise. Le [contrat de consultation](https://www.superpdp.tech/openapi/#superpdp/tag/invoice_events/GET/v1.beta/invoice_events) autorise un filtre par facture. La recette conserve pour chaque pièce de l’entreprise le dernier identifiant enregistré, reprend strictement après celui-ci et poursuit tant que la plateforme annonce une page suivante. La date d’un paiement ne sert jamais de curseur.

L’opérateur contrôle la société, son environnement, la pièce sortante et sa référence avant chaque page. Le lecteur de statuts expose seulement la consultation et la synchronisation. Il refuse les réponses partielles ou redirigées, les horodatages incohérents et les pages vides annoncées comme contenant la suite. Un arrêt interrompt aussi la requête en cours. Aucun corps de notification reçu de l’extérieur ne peut valider une facture ou enregistrer un paiement. Aucun point d’entrée public ni abonnement externe n’est ouvert.

Les pages consultées ne précisent pas le contrat de signature des notifications entrantes. Avant d’en activer une, obtenir du fournisseur les en-têtes, la méthode de signature, les octets signés, la tolérance d’horloge, l’identifiant de livraison et les modalités de rotation. Prévoir un test de doublon, un message modifié et une notification hors délai. La relecture authentifiée restera la source du statut.


## Versements successifs et annulation · 18 décembre 2026

La [réponse du support](DONNEES_ET_CONTRATS.md#encaissements--réponse-du-support-du-18-décembre-2026) est appliquée dans un calcul isolé, sans élargir le script 041 ni ouvrir le connecteur. `node --test tests/billing/movements.test.mjs` vérifie le rattachement par identifiant, les montants en centimes, le refus des doublons, les corrections sans original et l’état incertain après coupure.

Dans la démo autonome, choisir Camille, simuler le rattachement puis émettre la mission SST et simuler sa remise. Ajouter 75 € puis 45 € et annuler le premier règlement. Les mouvements affichés sont +75 €, +45 €, −75 €. Le net vaut 45 € et le reste dû 255 €. Ce scénario illustratif ne vérifie ni les dates de déclaration fiscale ni la ventilation TVA. Aucun appel vers le prestataire.

Sans rattachement, ouvrir le suivi de DEMO-002. Tester les périodes, la relance fictive, le signalement, la note interne, le justificatif fictif et la fin du suivi. Contrôler que les relances sont suspendues pendant le litige, que le solde de 300 € reste inchangé à la clôture et que les traces sont conservées jusqu’à la réinitialisation. Seuls les deux profils pilotes voient le module. La démo autonome illustre une mission par brouillon. Le module intégré reste la référence pour les factures regroupées et l’édition des originaux.

### Contrôle du nombre de versements · 22 décembre 2026

Le suivi vérifie que le nombre de règlements rapprochés côté serveur concorde avec le nombre d’événements d’encaissement « fr:212 ». Le signal fiscal et son accusé technique ne créent aucun règlement. Un décompte contradictoire, un surplus de signaux ou un montant avec une fraction de centime empêchent l’affichage d’une concordance. Le serveur conserve la responsabilité du rapprochement des montants, dates et taux de TVA.

Les [tests d’affichage](../../../tests/billing/delivery-status.test.mjs) conservent le détail des deux versements de 75 € et 45 € puis de l’annulation de 75 €, y compris avec leurs accusés. Le net reste de 45 €, soit 255 € à régler sur une facture de 300 €. Le [test du pilote](../../../tests/billing/pilot.test.mjs) vérifie que les retours incohérents déclenchent un contrôle sans répéter la déclaration. Aucun correctif n’a été transmis à SUPER PDP.

## Annuaire du destinataire · 18 décembre 2026

La [référence SUPER PDP 1.45.0.beta](https://www.superpdp.tech/openapi/#superpdp/tag/french_directory/GET/v1.beta/french_directory/entries) distingue la recherche des adresses françaises d’un client par numéro et la gestion des inscriptions de l’entreprise émettrice. Le lecteur serveur prépare uniquement la requête GET de recherche par SIREN. Il exige une vérification d’accès avant et après lecture et un transport fourni par le serveur. Il ne contient aucune clé et n’est pas branché à un compte externe. L’ouverture du pilote ne doit pas activer ce transport.

Le lecteur vérifie le SIREN de chaque entreprise retournée, le préfixe 0225, l’activité explicite et l’absence de doublon. Une réponse partielle, incohérente, redirigée ou trop volumineuse échoue sans remplacement par une adresse supposée. Seules les adresses actives sont retournées, sans les coordonnées du client. Le préfixe est séparé du contenu XML. Une réponse valide sans adresse active est distincte d’une consultation en échec.

La base jetable charge 032_test_directory.sql avant 033_issue_review.sql. Recréer la base de recette pour ces essais. Seuls les pilotes disposant du droit d’écriture dans l’entreprise peuvent consulter ses exemples fictifs. Les profils autorisés ne peuvent pas alimenter cet annuaire. Les paires de test Burger Queen et Tricatel conservent leur vérification spécifique. Pour les fiches sans jeu de données associé, les contrôles de saisie habituels restent applicables sans présumer une consultation externe.

| Validation | Preuve recherchée | Limite |
| --- | --- | --- |
| Contrat du lecteur | Tests Node avec réponses injectées, accès retiré en cours de lecture, mauvaise entreprise, panne et contenu incomplet | Valider encore les droits, la disponibilité, les formats et les limites du service distant. |
| Revue et émission | Deux prestations du même client affectées à deux services, adresses XML distinctes, activité et SIREN revérifiés après sauvegarde | Base PostgreSQL de recette uniquement. |
| Formateur | Saisie manuelle préservée, relecture après coupure, sélection, correction, reprise du brouillon et changement de client | Chromium sur données fictives. Essai en ligne limité à la fiche témoin de SUPER PDP. Téléphone physique et autres destinataires à valider. |

### Changement de destinataire en cours de saisie · 18 décembre 2026

Le [guide des adresses SUPER PDP](https://www.superpdp.tech/documentation/7) précise les contraintes de suffixe communes aux deux annuaires. Le sous-ensemble testé accepte le SIREN seul ou un séparateur bas suivi de 1 à 100 caractères alphanumériques ASCII ou traits de soulignement. Les identifiants de retour technique sont écartés. La casse du résultat est conservée. Deux entrées ne différant que par la casse rendent la réponse ambiguë. Une adresse d’établissement ou de service provient de la réponse, sans déduction de sa signification métier à partir du suffixe. Les autres formes restent à valider avec le prestataire.

| Cas | Contrôle en recette isolée | Suite |
| --- | --- | --- |
| Changement ou relecture du client | Chromium vérifie la fermeture de la confirmation et la reprise avant toute numérotation. Une panne n’empêche pas de conserver le brouillon. | Vérifier aussi sur un téléphone physique. |
| Fiche modifiée dans un autre onglet | Le formulaire joint la révision affichée à la revue et au brouillon. Le script 033 compare cette valeur à la fiche courante en revue et sous verrou partagé à l’émission. Le test de base vérifie le refus, la séquence inchangée et la reprise avec le nom corrigé. | Les anciens appels sans révision restent compatibles. Avant ouverture, imposer ce contrôle à toutes les interfaces d’émission. |
| Service ambigu ou technique | Le lecteur et le script 032 de recette contrôlent la forme et les doublons, y compris les suffixes longs. Les paires réservées du bac à sable gardent leur contrôle séparé. | Vérifier les réponses du fournisseur dans l’environnement convenu. Aucun client réel interrogé. |

Ces changements concernent la base jetable et des réponses injectées. Aucun droit de transmission ajouté. Le contrôle de révision concerne la fiche du destinataire et ne certifie pas l’actualisation de l’annuaire externe.

**Essai sur deux onglets de la recette.** Laisser la confirmation ouverte sur le service Formation. Dans un second onglet, renommer le client, puis confirmer dans le premier. Le contrôle doit signaler le changement. Après relecture, le nom corrigé et le même service doivent s’afficher. La première pièce valide conserve le numéro attendu.

**Outil de développement.** La recette du 18 décembre fixe Vite à 7.3.8 pour appliquer le [correctif du serveur de développement exposé au réseau](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7). Le paramétrage réseau du projet et le filtrage des hôtes restent inchangés. Cette mise à jour est limitée à la branche de travail.

### Lecture publique et contrôle du service avant dépôt · 18 décembre 2026

**Ce qui a été observé en ligne.** L’[exemple publié par SUPER PDP](https://www.superpdp.tech/actualites/2025-07-03-comment-interroger-lannuaire-central-du-reseau-peppol/) donne le SIREN de la plateforme elle-même. La [console officielle](https://www.superpdp.tech/openapi/#superpdp/tag/french_directory/GET/v1.beta/french_directory/entries) a répondu HTTP 200. Une [lecture directe du même exemple](https://api.superpdp.tech/v1.beta/french_directory/entries?number=853322915) a également fourni deux lignes actives sans saisie de clé. Le lecteur de Clementplane a traité la réponse reproduite localement et proposé un choix entre 853322915 et 853322915_85332291500010. Ces lignes peuvent évoluer. Cet essai ne démontre ni les conditions commerciales d’un usage continu ni un droit de dépôt.

**Service côté serveur.** Le script 047 de la base jetable vérifie le pilote et les droits d’écriture puis lit soit une fiche client, soit la destination figée sur une pièce émise. L’appelant ne choisit pas le SIREN. Le serveur compare le compte, la session, l’entreprise, la fiche ou la pièce, sa révision et le SIREN avant et après lecture. La fonction de test en ligne limite la recherche à la fiche témoin du fournisseur. Le GET externe reçoit seulement le numéro, sans jeton de l’application, contact, montant ou XML. Une réponse incomplète ou une limite de débit interrompt la recherche. Il n’y a ni déduction d’adresse à partir du SIREN ni renvoi automatique.

**Parcours intégré.** La fiche et la facture n’interrogent le serveur local que sur demande. Le serveur de prévisualisation écoute sur 127.0.0.1:4279. Il accepte uniquement la session locale, les identifiants de l’émetteur et du client d’exemple, et la révision de la fiche. Il vérifie auprès de PostgREST les habilitations, la session et la fiche avant et après lecture. La plateforme ne reçoit que son propre SIREN public. La réponse envoyée à l’écran exclut le contenu brut de l’annuaire. Cette route est absente du déploiement.

**Reproduction.** Le parcours Chromium standard utilise PostgreSQL jetable, PostgREST et la réponse enregistrée. Il couvre la sélection, la réouverture du brouillon, une coupure simulée et la reprise. Dans un environnement de recette déjà équipé pour exécuter `tests/billing/browser_trial.py`, l’option `BILLING_TEST_PUBLIC_DIRECTORY=1` remplace la réponse enregistrée par trois lectures en ligne de l’exemple public, sur la fiche, la facture puis le brouillon rouvert. Une panne fait échouer le contrôle sans bascule vers la réponse enregistrée. TEST-4 conserve son acheteur fictif 000000010.

**Essai en ligne du 18 décembre 2026.** Après les [contrôles hors ligne](https://github.com/Macor77/clementplane/actions/runs/50348546142), le [parcours Chromium connecté](https://github.com/Macor77/clementplane/actions/runs/50349142457/job/155321495665) a réussi sur la même version du module. Les trois consultations demandées depuis la fiche, la facture puis le brouillon rouvert ont obtenu une réponse en ligne. L’écran ne présélectionne aucune adresse à la création. Il reconnaît après relecture celle qui a été choisie et enregistrée. La coupure a été simulée séparément avec la réponse enregistrée. L’essai connecté était limité au SIREN publié par SUPER PDP et à cette exécution de la PR 55. La configuration habituelle reste hors ligne pour la recherche d’adresse. Aucune émission, clé prestataire ou donnée de client réel.

**Restriction de l’exemple.** Le script 033 autorise la mémorisation du choix sur le brouillon et refuse la vérification avant émission ainsi que l’émission directe pour l’exemple public, y compris si son adresse a été conservée après modification du SIREN. Aucun numéro ne doit être consommé.

| Étape | Comportement contrôlé |
| --- | --- |
| Émission en recette | Le script 033 conserve la provenance de l’adresse, y compris si la fiche proposait l’unique destination disponible. |
| Première réservation | Le script 046 vérifie la destination figée pendant la transaction. Un service inactif ou disparu bloque aussi bien la préparation manuelle que la voie automatique. La simple modification de la fiche du client ne change rien au XML. |
| Première tentative de la passerelle | Le même contrôle précède la validation de la tentative. Si la destination a changé entre préparation et tentative, aucune nouvelle tentative n’est enregistrée. |
| Reprise | La lecture d’une réservation, la déclaration d’un dépôt déjà préparé et le rapprochement d’une tentative existante restent accessibles. Le contrôle ne fabrique pas un deuxième dépôt. |
| Preuve dans le fichier | Sur TEST-4, une réponse de réservation est perdue après écriture. Le scénario compare le XML téléchargé au contenu réservé et vérifie exactement un EndpointID acheteur de schéma 0225, avec le service FORMATION. |

**Limites.** La démo autonome reste hors ligne. Les autres clients fictifs utilisent les lignes de la base de recette. Les contrôles de préparation ne font pas d’appel réseau dans une transaction. Avant une ouverture, relier la vérification distante à la politique d’accès de l’environnement retenu, définir la fraîcheur des données et la conduite à tenir en cas de panne, puis valider le parcours sur un appareil physique. Les numéros techniques des deux sociétés du bac à sable restent isolés de la recherche publique. Aucun changement de production.

## Relecture dans l’application · 19 décembre 2026

Le même calcul de mouvements est désormais utilisé dans la [fiche de transmission de la version de recette](RECETTE_SERVEUR.md#détail-de-la-correction-simulée--19-décembre-2026). Son ouverture ne constitue ni une demande de transmission ni un accusé de réception de la correction. Les essais du prestataire restent séparés de cette interface.

## Contrôles de session et de reprise du 22 décembre 2026

Pour la [délégation simulée](../../../services/billing/providers/superpdp-delegation.mjs), la [lecture de session](../../../services/billing/providers/superpdp-session.mjs) cible la route [Sessions de SUPER PDP](https://www.superpdp.tech/openapi/). Après échange ou renouvellement, vérifier le client OAuth et le statut de la relation avec l’entreprise avant toute lecture de la société. Une vérification en attente conserve uniquement les informations nécessaires au renouvellement. Un refus, un état inconnu ou une autre application bloque le rattachement. Vérifier de nouveau les droits et l’identité de l’entreprise dans le bac à sable. L’autorisation d’envoi demeure désactivée. Les tests emploient un transport simulé. Le parcours de consentement avec une application éditeur commune, son retour déclaré et le stockage durable restent à valider avec le prestataire.

Pour le [pilote du 17 décembre](ACCES_SANDBOX.md#résultat-du-pilote-de-paiement-et-de-rejet), comparer les deux historiques complets avant déclaration. Un statut d’encaissement isolé, contradictoire ou dupliqué entraîne une vérification. Exiger une réservation confirmée pour tout premier dépôt. Après rejet, relire les deux listes avant de conclure à l’absence du côté acheteur. Aucun renvoi automatique après réponse partielle. Les références du 17 décembre restent réservées, sans répétition des opérations.

La lecture du témoin public depuis la fiche, la facture puis son brouillon a été rejouée le 22 décembre sur le serveur de recette, avec `BILLING_TEST_PUBLIC_DIRECTORY=1`. Le serveur local n’adresse au fournisseur que son identifiant public d’exemple. La CI par défaut reste sur la réponse enregistrée. Aucun appel authentifié au prestataire dans ces vérifications.

## Annulation locale d’un versement déjà signalé · 22 décembre 2026

Le retour du 18 décembre évoque un montant négatif pour corriger une erreur. La demande du 19 décembre reste ouverte sur la date à utiliser, la ventilation de TVA et le rattachement au versement d’origine lorsque plusieurs versements se ressemblent. L’exemple négatif de la [documentation publique de SUPER PDP](https://www.superpdp.tech/openapi/) traite le remboursement d’un acompte. Garder l’envoi de correction fermé tant que la procédure pour une erreur de saisie n’est pas établie et testée. Les autres essais du pilote peuvent continuer.

Un événement `fr:212` isolé ne suffit jamais à afficher un rapprochement réussi, même si un ancien résultat le suggère. Le [suivi](../../../services/billing/delivery-status.mjs) exige un historique complet, une validation de la pièce et des mouvements cohérents. Si les versements d’origine sont identifiés, le formateur voit séparément la somme signalée, l’annulation locale et le montant conservé. La date affichée est celle du versement initial. Elle ne préjuge pas de la date à déclarer.

Dans le [parcours navigateur](../../../tests/billing/browser_trial.mjs), deux versements de 75 € et 45 € donnent 120 € signalés. Après annulation du premier, le suivi indique −75 € localement et 45 € conservés. Une seconde annulation ramène ce dernier montant à zéro. Aucun redépôt, remboursement ou envoi de correction. La pièce reste intacte.

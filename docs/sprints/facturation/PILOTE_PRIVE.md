# Pilote privé de facturation · préparation à l’ouverture

**Décision du 23 décembre 2026.** Les premiers utilisateurs veulent facturer réellement. Le service doit conserver les données dans la base définitive au moment d’élargir l’accès. La version limitée aux brouillons ne répond pas à cette demande. La [version #61](https://github.com/Macor77/clementplane/pull/61) a ouvert la déclaration à deux comptes invités sur le domaine de production. L’émission reste fermée. La [mise à jour #62](https://github.com/Macor77/clementplane/pull/62) ajoute le suivi des demandes et l’activation autonome de la numérotation. Le déploiement du formulaire, celui du serveur et l’activation des e-mails se vérifient séparément.

## Navigation des formateurs avant l’ouverture générale

Le menu comporte cinq entrées pour tous les formateurs, dans le même ordre sur ordinateur et mobile. Les paramètres du compte sont dans **Mon profil** (ou **Profil** sur mobile) puis **Paramètres**. La cinquième entrée s’appelle **Facturation** sur ordinateur et **Factures** sur mobile.

| État du compte | Comportement attendu au clic |
| --- | --- |
| Accès en cours de vérification | Attendre le résultat avant d’afficher une page ou de rediriger. |
| Sans invitation ni droit, ou module désactivé | Afficher uniquement l’annonce sur `/formateur/factures`, avec un retour à l’agenda. Aucun formulaire, chargement de client ou de pièce ni date d’ouverture annoncée. |
| Invitation ou déclaration en cours | Ouvrir la déclaration ou son suivi dans le parcours privé. |
| Accès accordé | Conserver les rubriques et les opérations permises par les droits existants. |

La page d’information ne reprend aucun paramètre financier et ne confère aucun droit. Les URL privées sous `/formateur/facturation` conservent leurs contrôles, y compris au changement de compte et après suspension. L’espace OF reste inchangé. Vérifier ces parcours dans les essais de navigation et de session, sur ordinateur et mobile. Cette modification du menu ne demande aucune migration.

## Première double authentification

Après « Vérifier mon identité », un titulaire sans application associée peut installer Google Authenticator depuis les boutiques officielles ou conserver son application compatible avec les codes temporaires TOTP. Les liens ne chargent aucune ressource externe avant le clic.

Sur téléphone, la copie de la clé nécessite une action explicite. Le titulaire colle la clé dans son application, choisit une clé basée sur l’heure et revient sans recharger la page. « Afficher ma clé » permet une saisie manuelle si la copie échoue. La copie laisse la clé dans le presse-papiers de l’appareil. Sur ordinateur, le QR code est proposé en premier. On peut changer de méthode sans créer un autre facteur. Ne jamais transmettre de capture ni de clé au support.

Si le compte est déjà associé, seul le code est demandé. La vérification ne relance pas une opération sensible. Par exemple, pour enregistrer les paramètres, sélectionner de nouveau « Enregistrer ». Aucun changement de droits, de facteur côté serveur ni de données existantes au déploiement.

## Première configuration du règlement

L’onglet **Règlement** propose un délai de 30 jours après émission et un paiement par virement à l’échéance indiquée sur la facture. Pour les clients professionnels, le modèle propose une indemnité de recouvrement de 40 € par facture en retard, des pénalités au taux annuel de trois fois le taux d’intérêt légal et aucun escompte. Le titulaire adapte ces propositions à ses conditions de vente et aux accords conclus avec ses clients. Les autres mentions légales restent libres.

Le formulaire préremplit uniquement les champs vides à la première configuration. **Enregistrer** conserve les valeurs de tous les onglets après les contrôles habituels. Une fois les paramètres enregistrés, **Compléter les champs vides** permet de reprendre les propositions manquantes à la demande. Les modifications restent locales jusqu’à l’enregistrement.

Aucune modification de la base ni des pièces existantes. Un champ vide de la fiche client hérite des paramètres de l’entreprise. Un délai de zéro jour reste un règlement immédiat. La formulation proposée renvoie à la date d’échéance pour tenir compte des exceptions par client ou par facture.

## Ouverture après confirmation du SIREN

Le formateur saisit les neuf chiffres de son SIREN. Le serveur recherche le siège auprès de l’API publique Recherche d’entreprises. Le service externe reçoit uniquement le SIREN comme critère de recherche. Pour une demande existante, choisir **Retrouver les données du registre**, relire le résultat et confirmer pour remplacer les champs. Aucune réécriture silencieuse des demandes antérieures.

Pour ouvrir les paramètres, les clients et les brouillons dès la confirmation, l’entreprise doit être active, les coordonnées identiques au résultat récent et le compte déjà habilité pour ce SIREN. Le contrôle porte aussi sur la fiche formateur, le compte confirmé, la révision du dossier et l’absence de conflit avec une entreprise existante. Objectif de parcours inférieur à dix secondes hors temps de lecture. L’émission réelle reste sous contrôle distinct.

Après vérification indépendante des justificatifs professionnels, l’opérateur habilité peut appeler en privé `trainer_billing.verify_authority(slot, compte, fiche, siren, revision)`. Utiliser une révision nulle uniquement avant la toute première déclaration. L’habilitation préalable est valable au plus 30 jours. Passer un SIREN nul pour la retirer. Une invitation ou la connaissance du SIREN ne justifient jamais cet appel.

Une entreprise signalée cessée bloque la déclaration pour ce numéro. Une nouvelle consultation peut actualiser son état. Si l’annuaire est indisponible, si le résultat est incomplet, en cas de coordonnées modifiées ou si les droits restent à établir, proposer l’examen manuel. Aucun e-mail sur une simple recherche. Seule l’ouverture effective déclenche l’avis d’accès validé si les notifications sont actives.

Déployer `billing-company` avec la vérification JWT et l’origine exacte de l’application dans `BILLING_PILOT_ORIGIN`. Vérifier les réponses de l’API réelle, la confidentialité et les limites de débit avant activation. La recherche est désactivée par défaut. Activer `trainer_billing.pilot_control.lookup_enabled` uniquement après autorisation. Le désactiver pour revenir au circuit manuel. Chaque résultat est lié à une place et à une révision pour dix minutes. Le nettoyage a lieu lors des recherches suivantes, sauf pour une cessation connue, conservée pour éviter son contournement. Prévoir un contrôle de conservation si la recherche est suspendue.

## Suivi des demandes de facturation

Si la déclaration reste à examiner, une fenêtre confirme son enregistrement et explique la vérification à venir. Le formateur peut retourner à l’agenda ou revoir sa demande. Une absence de réponse ou une erreur du serveur ne déclenche aucune confirmation. Le statut reste consultable dans **Factures**, même en cas d’incident de messagerie. La fenêtre indique qu’un e-mail est prévu uniquement lorsque les notifications sont actives.

La fenêtre et le statut précisent que le formateur n’a rien à faire pendant la vérification. Aucun délai fixe n’est annoncé. Au dépôt, seule l’équipe Clementplane reçoit un avis interne si les notifications sont actives. Le formateur reçoit un e-mail lors d’une demande de correction, d’un refus ou de l’ouverture effective de son espace. La correction conserve le dossier existant.

Pour les titulaires admis au parcours autonome, le message d’ouverture dirige vers les paramètres. Il explique comment démarrer une série ou reprendre le dernier numéro utilisé, puis émettre exclusivement dans Clementplane dès l’activation. Le serveur vérifie les droits au moment de traiter la notification. Les autres titulaires reçoivent uniquement un avis d’accès à leur espace. Aucune invitation à basculer tant que le parcours réel et le périmètre des prestations ne sont pas vérifiés.

L’opérateur Clementplane examine la file privée dans Supabase chaque jour ouvré, y compris si aucun e-mail n’est reçu. Trier les dossiers en attente par `submitted_at nulls first`. Les demandes antérieures à la mise à jour gardent leur révision et n’ont pas d’horodatage de dépôt. Consulter séparément les données du seul titulaire concerné. Aucun accès aux demandes depuis un espace OF. Le temps écoulé ne déclenche aucune approbation automatique.

| Décision | Action du formateur | Opération de l’équipe habilitée |
| --- | --- | --- |
| Coquille dans l’adresse, la dénomination ou le SIREN | Corriger le champ signalé et choisir **Renvoyer ma demande**. Les autres informations sont conservées. | Appeler `trainer_billing.review_setup(slot, compte, fiche, revision, 'correction', motif, note)`. Motif parmi `address`, `legal_name`, `siren`. Une note facultative de 280 caractères précise la correction dans le compte. Ne citer aucune donnée sensible ni information sur un autre titulaire. |
| Habilitation non vérifiée, rattachement impossible ou hors pilote | Lire le motif, puis demander un réexamen en répondant au mail ou en écrivant à contact@clementplane.fr. | Utiliser la même fonction avec `'refused'`, un motif parmi `authority`, `duplicate`, `ineligible` et une note nulle. Pour rouvrir le dossier après recours, relire la révision puis utiliser `'reopen', null, null`. |
| Accès validé | Ouvrir les clients, les paramètres et les brouillons. | Vérifier les justificatifs et les droits. Exécuter les étapes 6 et 7 ci-dessous dans une même transaction. Seule la première activation effective d’une place validée déclenche le message. L’émission et les séries restent séparées. |

Le SIREN et la forme des champs sont contrôlés à la saisie. Proposer la reprise des coordonnées du siège avant d’examiner manuellement une différence d’adresse. Vérifier séparément le droit d’agir pour l’entreprise. Toute décision ou modification change la révision. Si elle a changé, relire la déclaration et ses justificatifs avant de décider à nouveau. Une demande refusée ou à corriger ne peut pas être approuvée telle quelle. En cas de SIREN déjà enregistré, examiner le rattachement en privé sans révéler l’autre compte.

## Déploiement de la mise à jour des demandes

1. Vérifier la révision, le projet, le périmètre des comptes, la conservation de la demande existante et le fonctionnement du retour à l’agenda. La nouvelle interface accepte encore les anciennes réponses. Sur un ancien client, une modification sans révision est refusée après la mise à jour du serveur. Dans ce cas rouvrir l’application à jour.
2. Sur le pilote existant à l’étape 011, appliquer les étapes 012, 013 et 014 en utilisant **uniquement** `python3 supabase/operations/pilot/package.py --review-only`. Comparer l’empreinte sur la révision contrôlée avant application. Le script ne recrée aucune entreprise et laisse les notifications éteintes. Pour une base neuve uniquement, le paquet complet inclut ce changement. Contrôler que la liste d’accès, les révisions existantes et les autorisations sont intactes.
3. Déployer `billing-access-notify` avec son module partagé et le contrôle serveur prévu dans `supabase/config.toml`. Comme le traitement des réponses de mission, il vérifie le secret serveur avant toute lecture. Contrôler la présence de la clé Brevo et la concordance du secret du traitement avec le coffre. Vérifier le refus d’un appel sans secret et la réponse à vide avec les notifications désactivées. Ne jamais journaliser de valeur secrète.
4. Dans une transaction réservée à l’opérateur, définir localement `clementplane.pilot_project_ref` à la référence vérifiée puis utiliser [le script de planification](../../../supabase/operations/pilot/notifications/install.sql). Le travail planifié vérifie la file chaque minute. L’appel au serveur est conditionnel. Vérifier le domaine du projet et le travail actif avant de passer `trainer_billing.pilot_control.notifications_enabled` à vrai sur autorisation. Aucune reprise automatique des déclarations antérieures. Toute nouvelle décision sur un ancien dossier suit le circuit courant.
5. Contrôler la file privée `trainer_billing.access_notices` chaque jour par statut. L’avis interne de dépôt ou de correction est destiné à contact@clementplane.fr. Une édition spontanée d’un dossier en attente ne déclenche pas de rappel. La décision est destinée à l’adresse confirmée du compte, contrôlée au retrait du message. Les envois en attente devenus obsolètes sont écartés. Le travail de fond ne peut choisir ni la décision ni le destinataire.
6. `sent` indique l’acceptation par Brevo. Seule une limitation de débit explicite déclenche des reprises automatiques, avec cinq tentatives au maximum. Pour `failed` ou `uncertain`, vérifier les événements du prestataire et l’état du dossier avant toute action. Une requête déjà transmise ne peut pas être rappelée. En cas d’incident, remettre `notifications_enabled` à faux, vérifier la file, suspendre le travail planifié si nécessaire et continuer l’examen manuel. Conserver les déclarations, décisions et droits. Ne jamais rejouer le paquet complet.

## Parcours et état du développement

1. L’opérateur réserve un accès à partir du compte confirmé et de sa fiche formateur. La personne invitée renseigne elle-même son SIREN, son nom professionnel et son adresse dans **Factures**. Elle peut corriger sa demande. La clé de contrôle du SIREN ne prouve aucune habilitation.
2. La validation porte sur la dernière version de la déclaration. Une habilitation préalable permet l’accès immédiat en cas de concordance. Un SIREN déjà enregistré nécessite une vérification privée du rattachement. Aucun second émetteur.
3. Le titulaire gère les clients, les paramètres et les brouillons associés à ses missions. Les paramètres sensibles et la soumission d’une numérotation demandent un second facteur. Le délai client vide reprend le délai général, zéro indique un règlement immédiat.
4. Enregistrer les paramètres, puis ouvrir **Préparer la numérotation**. Choisir la première facture de l’entreprise ou recopier la dernière référence de la série et sa date, avoir compris. Pour une référence datée, préciser si le compteur reprend à 1 en janvier ou continue. Vérifier le numéro calculé et les cas pris en charge avant de confirmer. L’activation est définitive et autonome. Elle ne réserve aucun numéro. La première émission confirmée consomme le premier numéro. L’historique extérieur reste hors de Clementplane. Ne jamais réémettre une ancienne pièce ni poursuivre la série ailleurs.
5. Pour le double profil habilité, **Mes factures** sur l’accueil OF présente les derniers brouillons et les cinq pièces émises les plus récentes. Les cumuls encaissés et les soldes proviennent des mêmes écritures que dans l’espace formateur. L’ouverture d’un brouillon renvoie au document d’origine. Ce droit est personnel.

6. Si l’émission est activée pour son entreprise, le titulaire enregistre le brouillon, clique sur **Vérifier avant émission** puis relit la fenêtre de confirmation. **Revenir sans émettre** laisse le brouillon intact. La confirmation vaut pour la version relue pendant cinq minutes. Un changement du client, de l’émetteur, de la mission, du jour, du numéro ou du brouillon impose une nouvelle vérification.
7. Le service reconstruit la pièce à partir du compte connecté et du ticket. Le navigateur ne fournit aucun numéro définitif, montant ou fichier au service de confirmation. L’instantané, le PDF et le XML UBL sont enregistrés ensemble. En cas de coupure, rouvrir **Factures** avant toute nouvelle tentative.
8. Dans **Ouvrir**, télécharger les originaux et effectuer la remise par le canal approprié. Le titulaire peut reporter le nom de sa plateforme, la référence et la date d’un dépôt déjà effectué. Cette déclaration ne déclenche aucun envoi et ne vaut pas accusé de réception. SUPER PDP reste facultatif.
9. Enregistrer les sommes effectivement reçues. Une erreur de saisie se corrige par une écriture inverse, sans effacer le règlement initial. Un avoir intégral exige un motif, un solde d’encaissements nul et une nouvelle confirmation. Les deux pièces restent visibles. Ne pas annuler une entrée d’argent réelle pour contourner ce contrôle.

**Périmètre du pilote.** Prestations de services réalisées, en euros, entre professionnels français, sans validation par un tiers, avec les deux adresses de facturation électronique et les mentions requises. Une pièce soumise au circuit obligatoire non pris en charge est bloquée. Les cas hors périmètre, notamment acomptes, avoirs partiels, remboursements et dépôts automatiques, restent à traiter séparément. La [simulation](GUIDE_FORMATEUR.md) ne fournit ni données ni numérotation au pilote.

## Formats et passage au 1ᵉʳ janvier

Pour une première série, choisir un compteur simple, une année ou une année suivie du mois. Le préfixe est facultatif. Pour une reprise, recopier la dernière pièce, y compris les zéros initiaux. Le formulaire reconnaît une année sur quatre chiffres et un éventuel mois sur deux chiffres, séparés du compteur par un tiret ou une barre oblique. La période doit correspondre à la date d’émission. Le titulaire confirme la règle annuelle, sans déduction automatique à partir du dernier numéro.

| Dernière pièce de décembre | Règle choisie | Première pièce de janvier | Suivante en janvier |
| --- | --- | --- | --- |
| FA2026-261 | Reprise annuelle sans zéros | FA2027-1 | FA2027-2 |
| FA2026-261 | Compteur continu | FA2027-262 | FA2027-263 |
| FA-2026-261 | Reprise annuelle sur trois chiffres | FA-2027-001 | FA-2027-002 |
| 2026-12-0261 | Année et mois, reprise annuelle sur quatre chiffres | 2027-01-0001 | 2027-01-0002 |
| FA-0261 | Préfixe fixe | FA-0262 | FA-0263 |
| 0261 | Compteur seul | 0262 | 0263 |

Le compteur garde la largeur de la dernière référence jusqu’à la fin de son année. La nouvelle largeur minimale s’applique à la reprise annuelle. Un changement de mois seul ne remet jamais le compteur à 1. Les modèles sans période restent continus. Les séries antérieures conservent leur préfixe littéral et toutes les pièces déjà émises restent inchangées.

La date d’émission à Paris détermine le numéro des factures et des avoirs. Le numéro affiché à l’activation est une estimation datée. Une confirmation passée à minuit doit être relue. À chaque émission, le serveur relit la dernière pièce sous verrou et contrôle à nouveau le numéro à l’archivage. L’ordre interne reste continu même quand le compteur visible repart à 1. En cas d’incident, suspendre l’émission comme indiqué ci-dessous. Ne pas réinstaller les anciennes fonctions de numérotation sur une entreprise avec une série datée.

Les [tests de calcul](../../../tests/billing/series-format.test.mjs) et les [contrôles serveur](../../../tests/billing/durable_calendar.py) couvrent les deux règles, une première émission différée et la protection des séries validées. La mise à jour des formats est comprise dans l’étape 014 du lot destiné au pilote 011.

## Conditions d’ouverture

| Point | État au 29 décembre | Contrôle ou opération restante |
| --- | --- | --- |
| Première installation | Déclaration en production | [Contrôles de la version initiale](https://github.com/Macor77/clementplane/pull/61/checks). Vérifier la mise à jour séparément. |
| Identité et confidentialité | À vérifier pour chaque titulaire | [Essais d’admission et des deux espaces](../../../tests/billing/durable_site.py). Validation privée de l’entreprise et de la capacité à agir pour elle. Aucun nom de volontaire dans le dépôt. |
| Première série ou reprise | Essais isolés | [Activation autonome](../../../tests/billing/durable_self_series.py) et [cas limites](../../../tests/billing/durable_series.py). Le titulaire garantit la dernière référence externe et sa date. Clementplane vérifie la cohérence du numéro, sans accès aux autres logiciels. |
| Originaux, affectations et encaissements | Parcours isolé | [Archives de contrôle](../../../tests/billing/durable_archive.py), refus d’écrasement et de double facturation. Une annulation d’encaissement ajoute une écriture inverse et conserve l’original. Le [parcours de confirmation](../../../tests/billing/durable_issuance.py) contrôle les fichiers téléchargés et valide les deux XML par XSD, EN 16931 et BR-FR. |
| Restauration et élargissement | Répétition sur base jetable | [Comparaison des tables et des droits](../../../tests/billing/durable_continuity.py). La répétition simule six accès sur la copie. Le paquet conserve la limite de cinq. Vérifier séparément les sauvegardes du projet et la restauration en hébergement réel. |
| Émission utilisable | Fermée | Vérifier le déploiement fermé du moteur PDF et le parcours sur le domaine cible. Contrôler la remise sur la plateforme choisie avant de conclure à son acceptation. Les essais locaux couvrent le téléchargement et la déclaration du dépôt. |
| Information des participants | En préparation | Valider le [traitement des données](DONNEES_ET_CONTRATS.md), les modalités de conservation, la restitution et la notice. |
| Ouverture | Limitée aux deux invitations | Le suivi ne modifie ni la liste des invités ni les droits d’émission. |

## Préparation côté opérateur

1. Vérifier la révision, le projet de production attendu et l’état de ses sauvegardes. Contrôler la restauration sur une cible indépendante avant la première ouverture. Aucun script ne doit être lancé à partir d’un projet lié par défaut.
2. Depuis la racine de la révision vérifiée, construire hors du dépôt le SQL unique via `python3 supabase/operations/pilot/package.py`. La sortie standard est le SQL et le flux d’erreur contient son empreinte. Comparer à l’empreinte du dernier test de cette révision. Cette commande n’établit aucune connexion.
3. Après autorisation de production, appliquer uniquement cette transaction, avec le rôle habituel d’installation. Ne jamais appliquer le répertoire `supabase/operations/billing`, les fixtures de recette ou un envoi global des migrations. Conserver `trainer_billing` hors des schémas exposés. Sept appels sont réservés aux sessions authentifiées. Trois autres appels sont réservés au serveur. Il s’agit de `trainer_billing_finalize` pour le rendu, de `trainer_billing_notice` pour les notifications et de `trainer_billing_lookup` pour la recherche d’entreprise. Les tables, documents et places sont vides et le contrôle est fermé.
4. Déployer séparément [billing-finalize](../../../supabase/functions/billing-finalize/index.ts) depuis la révision retenue, avec le module partagé de mise en page, la configuration Deno et la vérification JWT active. Garder la clé de service dans la fonction. Configurer `BILLING_PILOT_ORIGIN` avec la seule origine HTTPS autorisée, sans chemin. Tester le refus des autres origines, tickets invalides et comptes hors pilote. Vérifier les droits, les alertes Supabase et l’absence de lecture depuis un compte hors pilote. Vérifier avec les deux identités approuvées, sans emprunter leurs sessions. Le client HTTPS reste fermé à moins que `VITE_BILLING_PILOT_ORIGIN` corresponde exactement à l’origine du site et que `VITE_BILLING_PILOT_API` corresponde à l’origine de l’API utilisée par l’application, sans barre finale. Laisser `VITE_BILLING_FIXTURE` vide. Ces deux variables de sélection ne donnent aucun droit en base. Vérifier le domaine de l’application installée avant de choisir l’origine publique.
5. Après accord, réserver chaque place avec `trainer_billing.offer_setup(slot, compte, fiche)`. Le contrôle global doit être ouvert pour que le titulaire voie le formulaire. Une invitation par e-mail demande un accord d’envoi distinct. Pour retirer une demande avant son approbation, supprimer uniquement la demande identifiée par les trois clés et la version examinée.
6. Comparer les pièces et l’identité de l’entreprise par un canal privé. Vérifier les droits de la personne. Lire la demande dans `trainer_billing.setup_requests`, puis appeler `trainer_billing.approve_setup(slot, compte, fiche, revision)`. Si la version a changé, vérifier la nouvelle déclaration. En cas d’entreprise existante, interrompre ce rattachement. Ne jamais écraser l’entreprise ni réattribuer ses pièces.
7. Vérifier l’émetteur retourné et la place désactivée. Activer le compte autorisé par `trainer_billing.seat_access(slot, compte, entreprise, true)`. La suite concerne seulement le titulaire concerné.
8. Pour autoriser la consultation OF, vérifier la concordance du SIREN, du SIRET éventuel et du double statut, puis utiliser `trainer_billing.organization_view(compte, entreprise, organisme, true)`. Vérifier le refus pour un autre membre. Passer `false` pour retirer uniquement cette vue. Un changement de compte, de rattachement ou d’identifiant d’entreprise entraîne un nouveau contrôle.
9. Après autorisation, vérification de la chaîne réelle, des sauvegardes et du périmètre, activer le parcours autonome pour les titulaires retenus avec `trainer_billing.allow_self_series(slot, compte, fiche, true)`, de préférence sur la demande réservée avant leur invitation. Cette autorisation peut aussi cibler une place déjà attribuée avec une seule entreprise. Elle ne vaut ni habilitation à représenter l’entreprise ni droit immédiat d’émettre. Elle est liée au compte, à l’adresse vérifiée et à l’entreprise à l’admission. Le changement d’adresse bloque une activation en attente. Aucun courriel n’est déclenché par cette opération seule.
10. Le titulaire confirme lui-même avec un second facteur. L’action `activate` de `trainer_billing_series` contrôle les droits, les révisions, les paramètres, le circuit de transmission et le numéro calculé. Dans la même transaction, le serveur fige la série et ouvre l’émission pour cette entreprise. Aucune manipulation de la série par l’équipe n’est prévue. En cas de coupure, relire l’état avant de poursuivre. Une série approuvée ne peut être modifiée ni rouverte par le titulaire. Ne jamais produire de fausse facture sur le registre définitif.
11. Suivre les refus et les erreurs par nombre et par type, sans journaliser les paramètres, les noms, les montants, les identifiants de connexion ou le contenu des pièces.

## Suspension et retour arrière

Pour retirer le droit à une nouvelle activation, utiliser `trainer_billing.allow_self_series(slot, compte, fiche, false)`. Cette action ne désactive pas une entreprise déjà ouverte. Pour suspendre uniquement les nouvelles émissions et écritures, retirer la seule ligne de l’entreprise concernée dans `trainer_billing.live_issuers`. Le titulaire habilité garde la consultation et les téléchargements. Vérifier la série avant reprise. Pour suspendre une seule personne, utiliser `trainer_billing.seat_access(slot, compte, entreprise, false)`. Pour bloquer tous les accès, l’opérateur exécute la commande suivante sur le projet contrôlé.

```sql
update trainer_billing.pilot_control set enabled=false where singleton;
```

Contrôler le refus serveur avant d’envisager un retour à l’interface précédente. Les écrans actifs revérifient les droits au retour au premier plan et périodiquement. Une désactivation ne peut pas récupérer des informations déjà consultées. Ne supprimer ni schéma, ni tables, ni profils. Une restauration applicative ne restaure pas la base. Pour reprendre, vérifier les places actives et les rattachements avant de rouvrir le contrôle global.

## Information et données personnelles à valider avant ouverture

Projet de notice pour les titulaires du pilote

> Dans **Factures**, utilise uniquement les informations professionnelles nécessaires. Les paramètres, clients, brouillons, factures, avoirs, dépôts déclarés et règlements restent rattachés à ton entreprise si le pilote est suspendu ou élargi. Un brouillon retiré disparaît de ta liste et reste enregistré avec sa date de retrait. Si tu diriges aussi un organisme et que le rattachement est validé, tu peux y consulter personnellement le suivi de la même entreprise.
>
> Vérifie le prochain numéro et confirme l’activation. Utilise ensuite uniquement Clementplane pour les nouvelles factures et les avoirs de cette série. Après confirmation, la pièce est définitive. Télécharge les originaux et assure toi-même leur transmission. Conserve les justificatifs de remise. Le dépôt déclaré dans Clementplane ne confirme pas la réception. N’ajoute ni données médicales, ni coordonnées bancaires, ni informations sur les stagiaires dans les champs libres. Pour toute demande d’accès, de correction ou d’effacement, écris à contact@clementplane.fr.

Revoir les CGU, la confidentialité, le registre, les délais de conservation, la procédure de droits et le traitement des incidents. Documenter les responsabilités respectives, les instructions des émetteurs, la conservation après retrait d’un brouillon ou fermeture d’un compte et la purge des sauvegardes. Les événements de ce pilote gardent la référence de l’auteur, la commande, la révision et une empreinte de la demande. Les commandes de l’interface ne remplacent pas une demande d’effacement. Les avis transactionnels utilisent le prestataire de messagerie déjà présent, Brevo, et l’expéditeur Clementplane. Aucun nouveau traceur dans les modèles. Mettre à jour le registre et l’information des participants pour ce flux, contrôler les réglages de suivi et les délais du prestataire. Le courriel ne contient aucune coordonnée d’entreprise, note de l’opérateur ou pièce. La file privée garde les identifiants techniques, l’issue, les dates et le statut, sans contenu ni adresse électronique. Les entrées terminées sont purgées au bout de 30 jours de conservation lorsque le traitement est actif. Contrôler la purge séparément si le service est suspendu. La note de correction disparaît de la déclaration active au renvoi ou à la réouverture. Il reste à vérifier le périmètre des accords existants pour ce traitement. Les conditions publiques et les versions acceptées par les utilisateurs n’ont pas été modifiées.

## Continuité

L’ouverture générale étendra les droits sur les mêmes entreprises. Une évolution du schéma devra préserver les identifiants, les liens aux missions, les réglages, les clients, les brouillons y compris retirés, les séries, les pièces, les empreintes des fichiers, les dépôts déclarés, les avoirs, les écritures et leurs annulations. Intégrer également les justificatifs et accusés dès leur raccordement. Comparer les inventaires, les montants et les autorisations avant et après. En cas d’écart, suspendre les nouvelles écritures et rapprocher les événements avant toute reprise. Ne jamais restaurer une ancienne série sur une entreprise qui a continué d’émettre.

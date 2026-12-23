# Vérifier l’isolement de la facturation avant le pilote

## Deuxième titulaire avec un espace organisme · 23 décembre 2026

Le [parcours HTTPS local](https://github.com/Macor77/clementplane/actions/runs/51312562075) ouvre le sélecteur d’espace avec un compte fictif rattaché à un organisme. Dans son espace formateur, le deuxième titulaire voit « Factures » et « Nouvelle facture » sur une liste vide. Le premier conserve sa facture. Le passage dans l’espace organisme retire le menu de facturation et ne déclenche aucune demande de droits financiers. Après suspension du deuxième titulaire, les deux espaces restent accessibles sans ses fonctions de facturation. Les [contrôles Android distincts](https://github.com/Macor77/clementplane/actions/runs/51312562092) utilisent des appareils virtuels.

### Septième essai Supabase

Une branche jetable vide a reçu le schéma de recette construit à partir de `4e55bb3` et de la version `2f19bcc` de l’application. L’historique automatique s’est de nouveau arrêté après la première migration vide. L’installation séparée `qa_isolated_installation` a créé les 90 tables attendues avec 29 déclencheurs vérifiés. L’empreinte SHA-256 du SQL de cette exécution était `a64302da435b8f36cb2a53b91cef57c77fe71da28d2b81d780e3ae21d66e595f`. Seul le schéma vide issu des sources publiques et des libellés de référence a été préparé pour cette intervention. Le flux normal de tests ne publie aucun fichier d’installation.

Le [scénario à double profil](../../../tests/billing/replay/preview_dual_profile.sql) utilise deux identités fictives sans mot de passe et simule les sessions dans une transaction. Le second compte est propriétaire de l’organisme lié à la fiche du premier. Il garde cette fiche visible pour son activité d’organisme. Aucune habilitation de l’organisme ne donne accès à la facturation du premier formateur.

| Étape | Premier formateur | Second formateur |
| --- | --- | --- |
| Premier titulaire seul | Facture fictive QA-0001 de 480 € TTC | Aucun accès financier |
| Admission du second | Prochaine référence QA-0002 | Même droit de propriétaire sur sa propre entreprise, aucune facture, prochaine référence QA-0001 |
| Suspension du second | Facture et référence inchangées | Aucun accès financier |
| Fermeture de tout le pilote | Aucun accès financier | Aucun accès financier |
| Réouverture | Facture initiale et référence inchangées | Suspension individuelle maintenue |

Le scénario annule toutes les écritures. Après contrôle, aucun compte, siège, envoi, document, fichier ou compteur ne subsistait. Supabase n’a signalé aucune alerte au seuil avertissement sur cette branche. La branche a été supprimée et les deux branches préexistantes ont été retrouvées. La vérification SQL hébergée et le parcours navigateur isolé ont été réalisés séparément. Ces résultats ne valent ni connexion de participants réels ni ouverture en ligne.

## Admission progressive et préparation de l’hébergement · 23 décembre 2026

Le déploiement Vercel de production vérifié le 23 décembre pointe sur `2f19bcc`. Le projet consulté ne comporte aucun environnement personnalisé. Le déploiement Git de la branche de facturation reste désactivé dans [la configuration](../../../vercel.json). Sur Supabase, la branche principale et la branche de démonstration documentaire préexistante sont distinctes du futur pilote. Aucune des deux ne sert de cible à cet essai.

| Étape | Contrôle attendu |
| --- | --- |
| Préparer un hôte d’essai privé | Séparer la base, les identités fictives, les clés publiques et les journaux de ceux de production. Vérifier la restriction des accès et l’absence de courriels, notifications et transmissions réelles. |
| Vérifier le premier compte seul | Exécuter le [contrôle de lecture](../../../tests/billing/preproduction.py) avec `phase` valant `first`. Seul A voit son entreprise et son brouillon. B et le témoin extérieur ne voient aucune ligne financière. |
| Ajouter puis retirer le deuxième compte | Avec les mêmes sessions, contrôler `both`, puis `first`. La personne A conserve ses données et la personne B perd l’accès après le retrait. |
| Suspendre tout le groupe | Avec `closed`, les trois comptes doivent rester authentifiables sans obtenir de donnée financière. Le contrôle ne change aucun droit et ne crée aucune pièce. |

Les trois identités sont des témoins techniques fictifs. Un seul volontaire suffit pour démarrer le futur pilote. La [recette HTTP locale](../../../tests/billing/test_preproduction.py) exerce aussi les écritures sur la base jetable. L’hébergement dédié, son contrôle sur HTTPS, le raccordement des services privés et l’accord d’ouverture restent distincts de cette simulation. La sonde livrée n’a pas de cible distante et le navigateur de recette reste limité à la boucle locale.

## Connexion en HTTPS sur une machine isolée

Le [scénario de connexion privée](../../../tests/billing/private_site.py) lance une copie de Clementplane dans Chromium au format mobile. Il utilise un certificat temporaire de boucle locale, deux comptes inventés, Auth, PostgREST et une base réinitialisée à chaque exécution. Le navigateur vérifie la clé du certificat de cet essai. La vérification HTTP indépendante contrôle également le certificat et son adresse. Aucun certificat n’est installé sur un appareil.

Le [contrôle automatisé](../../../.github/workflows/billing-foundation.yml) exécute ce scénario dans un conteneur sans réseau extérieur. Lorsque Chromium signale que la machine est hors ligne, le test simule un appareil connecté. Toutes les requêtes continuent de passer par le serveur HTTPS local. Les statistiques d’utilisation sont désactivées. Le formulaire de connexion reste celui de l’application. La passerelle limite les routes aux lectures requises et à la gestion de session. Les raccourcis du banc téléphonique, les inscriptions, les envois et les modifications de factures sont interdits. La page et ses réponses doivent interdire la mise en cache. Ce parcours n’installe aucun service worker.

Une première vérification interroge directement le serveur en HTTPS sous les deux identités. Le titulaire doit retrouver la facture fictive QA-0001 de 480 € TTC et le numéro suivant QA-0002. Le second formateur doit obtenir une liste vide et aucune pièce, même avec les identifiants exacts de la facture et de l’entreprise du premier. Les deux agendas restent accessibles à leurs propriétaires.

Dans le navigateur, le premier titulaire doit retrouver QA-0001. Après sa déconnexion, le second compte doit retrouver l’agenda en revenant dans l’historique ou en ouvrant le lien de la pièce. Le dernier essai ouvre ce lien sans session. Le contrôle final exige deux formateurs avec accès à la connexion, un OF fictif sans mot de passe, une pièce, zéro courriel et zéro transmission. Le seul événement de mission créé par le scénario initial doit rester en attente avec zéro tentative.

Cette vérification reste locale. Le programme ne publie aucun port et ne reçoit ni adresse distante ni identifiant humain. L’accès depuis Internet, le filtrage de l’hébergeur et le certificat de la future cible restent à vérifier séparément.

## Restauration après évolution des missions · essai local du 22 décembre 2026

Le [générateur](../../../tests/billing/preview_install.py) vérifie les 28 définitions de déclencheurs du [socle](../../../tests/billing/replay/preview_triggers.txt). La migration `20261222073500_close_obsolete_revalidations.sql` impose en plus le déclencheur `guard_mission_revalidation`. L’installation et la reprise comparent aussi les définitions actives de la base avec la liste attendue avant de valider la transaction. Un remplacement à nombre constant, un ajout inconnu ou une absence entraîne un refus.

Sur la copie qui réunit la facturation et les correctifs des missions du 22 décembre, une réponse saisie par l’OF ne provoque aucune notification supplémentaire à cet OF. Une affectation en attente de revalidation est refusée. Le désistement clôt la demande et retire le lien de réponse. Les deux pièces restent émises et aucune transmission ne démarre. L’annulation des écritures de test restitue les empreintes des 90 tables, comparées en UTC comme lors de leur création. Ces vérifications supplémentaires restent locales.

## Sixième essai Supabase · droits et temps de lecture · 22 décembre 2026

Les diagnostics Supabase signalaient 21 règles qui recalculaient l’identité pour chaque ligne et 7 cas de cumul de règles permissives. Après la [modification des règles](../../../tests/billing/replay/preview_policies.sql) dans le seul schéma `cp_rehearsal`, aucun avertissement de performance, de sécurité ou de santé ne subsistait sur cette branche. Les règles de la production et les migrations de déploiement restent inchangées.

| Comptage des lignes visibles sur 20 000 lignes fictives par table | Avant | Après | Lignes visibles avant et après |
| --- | ---: | ---: | ---: |
| Demandes d’assistance | 240,366 ms | 1,949 ms | 400 |
| Historique des affectations | 3,440 ms | 3,275 ms | 400 |

Le [scénario de mesure](../../../tests/billing/replay/preview_measure.sql) utilise la médiane de sept comptages après une première lecture, sous le rôle authentifié. Les droits du deuxième formateur et de l’administrateur sont contrôlés séparément. Les mesures portent seulement sur l’exécution SQL. L’écart pour l’historique est trop faible pour conclure à un gain reproductible. Les tests automatiques vérifient les résultats et le plan de lecture sans imposer de durée.

Le [contrôle local des accès](../../../tests/billing/test_preview_permissions.py) compare huit profils, les lectures et écritures permises ou refusées, ainsi que les droits sur les tables et les colonnes. Les droits supplémentaires nécessaires pour exercer les règles des anciennes tables sont simulés dans une transaction locale annulée. Le [contrôle des règles](../../../tests/billing/test_preview_plan.py) vérifie aussi les conditions qui s’appliquent après modification d’une ligne. Pour reproduire la comparaison sur deux jeux identiques, lancer `python3 -m unittest discover -s tests/billing -p 'test_preview*.py' -v` dans le banc de recette serveur. Pour mesurer localement avec le jeu de données élargi, lancer `python3 tests/billing/preview_benchmark.py`.

La branche temporaire a été créée sans données de production. Comme lors du cinquième essai, le démarrage par les anciennes migrations échoue et l’installation isolée a réussi. Le scénario a annulé ses écritures à chaque passage. Avant suppression de la branche, les contrôles ont trouvé zéro compte, session, demande, affectation, mission, courriel, pilote, facture, transmission ou objet Storage. Les deux branches préexistantes ont été retrouvées après suppression.

## Cinquième essai Supabase · reprise d’une facture et de ses fichiers · 22 décembre 2026

**Résultat.** Une base de préproduction vide a reçu les 42 scripts de facturation, deux comptes de connexion fictifs, un OF sans mot de passe et les données de l’essai. La copie a démarré avec le pilote suspendu. Les 90 tables applicatives contenaient ensemble 64 lignes. Les quantités et les empreintes des contenus correspondaient aux relevés conservés sur le poste de recette. Les sessions, anciens jetons, facteurs d’authentification et secrets de services sont exclus du transfert.

| Vérification | Preuve |
| --- | --- |
| Préparation | Le [générateur de reprise](../../../tests/billing/preview_restore.py) démarre un serveur temporaire et construit sa propre source fictive. Il ne prend aucun fichier utilisateur ni aucune adresse de base en entrée. La source locale est arrêtée avant la restauration. Le [scénario](../../../tests/billing/restore_files.py) conserve QA-0001 et ses deux missions puis crée QA-0002 sans mission, avec un PDF émis, un litige et un justificatif PNG. |
| Cible | Branche temporaire sans copie des données de production, sous PostgreSQL 17.12. Contrôle du projet parent, de la référence et de la branche. Aucune table publique, identité, session ou donnée Storage au départ. Le rejeu natif des migrations s’est arrêté après la première version vide. La migration de recette distincte a réussi en une transaction. Ne pas fusionner cette branche. |
| Intégrité | Les déclencheurs d’inscription, de journalisation et de préparation de fichiers sont installés après les lignes d’origine. Aucune nouvelle tâche PDF. Le [test local](../../../tests/billing/test_preview_restore.py) modifie un nom de pièce sans modifier l’inventaire et vérifie l’annulation de toute l’installation, comptes et rôles inclus. Une deuxième installation sur la cible déjà remplie est refusée. |
| Identités et accès | Auth et PostgREST par HTTPS avec une clé publiable. Seul le schéma de vues et fonctions `billing_api` a été sélectionné dans la configuration de l’API de la branche. Les deux formateurs sont d’abord refusés. Après levée de la suspension, seul Alex accède aux pièces, au PDF et au justificatif. L’écriture directe par API est refusée y compris pour Alex. |
| Reprise de la facturation | Deux missions déjà facturées, QA-0001 et QA-0002 disponibles. Pour QA-0002, le montant de 120 € TTC et l’échéance de 15 jours sont conservés. Le prochain numéro prévu reste QA-0003. Le PDF de 2 657 octets s’ouvre avec le numéro attendu. Le PDF et le PNG de 340 octets sont identiques aux originaux et repassent au scanner sur le poste de recette. |
| Export | Refus avec le mot de passe seul, nouveau second facteur enregistré et vérifié sur Supabase. L’export paginé restitue les trois contenus contrôlés pour QA-0002, soit l’instantané JSON, le PDF et le PNG. Les trois empreintes concordent. La lecture par le second compte est refusée. |
| Diagnostics | Aucun signal de santé ou de sécurité au seuil avertissement sur cette branche. Les deux catégories d’alerte de performance observées précédemment subsistent, avec 21 réévaluations de règles d’accès par ligne et 7 cumuls de règles permissives. |

Après suspension, les deux sessions ont perdu l’accès, y compris au téléchargement préparé avant la coupure. Après déconnexion, les 89 tables autres que le journal d’export conservaient leurs empreintes initiales. Le journal contenait l’unique export attendu. Zéro session active, transmission, courriel, objet Storage ou tâche de génération de PDF. La branche créée à 15 h 49 a été supprimée avant 15 h 57, heure de Paris. Les deux branches préexistantes ont été retrouvées. La copie de travail temporaire, les fichiers de connexion et les originaux téléchargés ont été supprimés du poste.

Le [test de restauration](../../../tests/billing/test_preview_restore.py) se rejoue sur un poste équipé pour la recette serveur. Lancer `python3 -m unittest discover -s tests/billing -p test_preview_restore.py -v` à la racine du dépôt. Le scénario utilise exclusivement des instances locales jetables. Le mode officiel de ClamAV est sélectionné avec `BILLING_TEST_CLAM_DEFINITIONS` comme indiqué ci-dessous. Le générateur conserve en mémoire les accès fictifs aléatoires et l’image SQL contenant uniquement leurs empreintes de mot de passe. Ne jamais déposer ces données dans le dépôt, ni journaliser la requête. Toute répétition distante exige une branche vierge vérifiée séparément, sans copie des données de production, et sa suppression après les contrôles.

### Vérifier le service antivirus sans utiliser les documents existants

- Sur le [runner de recette](../../../.github/workflows/billing-foundation.yml), lancer [le scénario isolé](../../../tests/billing/private_sockets.sh) après construction de l’image `billing-test`. Trois conteneurs sans réseau externe exécutent la passerelle, le validateur et ClamAV. La passerelle voit uniquement la socket du validateur. Le validateur a aussi accès à celle de ClamAV. Le test utilise le transport privé par défaut, une règle synthétique avec date simulée et les véritables analyseurs. Le témoin et un PDF incomplet sont refusés. Un dépôt valide rejoué deux fois produit une seule pièce qui reste inaccessible à Sam.
- Avec l’image supplémentaire `billing-https`, lancer `bash tests/billing/private_sockets.sh --browser`. Après le test direct, le script arrête le validateur de cet essai. Dans Chromium au format mobile, le formateur ouvre le suivi de la facture fictive et joint une image. Le contrôle exige un message d’indisponibilité, la conservation de la sélection et zéro pièce en base. Le script redémarre le validateur et le navigateur reprend la même commande. Le téléchargement doit être identique à l’original. Le témoin de détection est ensuite refusé. Une seule pièce reste en base. Un second titulaire doit rester sans accès au fichier même avec ses identifiants exacts. Ces deux routes supplémentaires sont réservées à ce scénario isolé. Le site de lecture reste fermé aux dépôts. Une réponse positive du validateur doit avoir une longueur unique, bornée et entièrement reçue.
- Sur le poste isolé doté des bases officielles, un cycle du service FreshClam a confirmé les versions 63, 28219 et 339 par HTTPS après indisponibilité du contrôle DNS. La [sonde](../../../services/billing/scanner_health.py) a comparé les fichiers au manifeste et la version quotidienne chargée par le moteur à celle sur disque. Un arrêt du moteur a produit une alerte, puis le contrôle et le dépôt d’une image propre ont réussi après redémarrage. Cette sonde ne télécharge rien. La vérification de l’éditeur appartient à ClamAV.
- Pour rejouer la sonde en lecture seule sur un **hôte de recette**, lui donner accès au dossier des bases et à la socket privée de ClamAV, sans identifiant applicatif. La commande `python3 services/billing/scanner_health.py --database /var/lib/clamav --socket /run/dossier/clamd.sock` produit un état JSON. Seul le code 0 confirme que le moteur est prêt. Le code 1 signale un rechargement en attente depuis moins de cinq minutes. Refaire le contrôle après ce délai. Le code 2 signale une anomalie ou une indisponibilité. Les essais de retard, de date future, de fichiers tronqués ou de contenu incohérent utilisent des [données synthétiques](../../../tests/billing/test_scanner_health.py).

### Liaison avec PostgreSQL pour le dépôt HTTPS

Dans le scénario `--browser`, le service d’écriture se connecte au PostgreSQL 17 jetable en TLS avec vérification du certificat et de l’adresse. Il utilise un compte éphémère limité au rôle `billing_evidence_worker`, sans héritage ni option d’administration. La connexion contrôle ces propriétés avant de transmettre les identifiants métier et le contenu du fichier. Le test vérifie trois refus successifs, lorsque PostgreSQL ne propose aucun chiffrement, lorsque la racine de confiance appartient au site web et lorsque le compte a reçu en plus le rôle `pg_monitor`. Le script retire ce rôle avant le dépôt.

La connexion d’écriture reste limitée à la boucle locale. Il n’y a aucune adresse distante configurable. Le contrôle des droits auprès de PostgREST a lieu sur la même machine avant et après l’analyse. Les certificats éphémères, les comptes de test et la règle synthétique sont supprimés avec l’environnement. Un essai sur un hébergement distinct reste nécessaire pour la chaîne de certificats de cet hébergeur et le renouvellement des signatures officielles.

### Rechargement automatique des signatures

Le [scénario facultatif](../../../tests/billing/scanner_reload.py) démarre un moteur jetable avec une règle locale sans date. Le dépôt d’une image doit échouer avec HTTP 503. Le scénario vérifie ensuite les copies de `main.cvd`, `bytecode.cvd` et `daily.cvd`, les place dans le dossier temporaire du moteur et attend son contrôle automatique pendant cinq minutes au maximum. Il conserve le même processus et l’heure réelle, sans commande de rechargement. Le contrôle final exige une sonde au vert, l’acceptation du même PNG et la détection du témoin inoffensif EICAR.

Depuis la racine du dépôt, avec l’image de recette `billing-test` et un dossier de définitions officielles récentes accessible en lecture, adapter le chemin local.

```sh
docker run --rm --network none --user postgres --entrypoint python3 \
  -v "$PWD:/checkout:ro" -w /checkout -e PYTHONPATH=/checkout \
  --mount type=bind,src=/chemin/absolu/definitions,dst=/definitions,readonly \
  -e BILLING_TEST_CLAM_DEFINITIONS=/definitions billing-test tests/billing/scanner_reload.py
```

Le 22 décembre 2026, sur la boucle locale, la sonde a confirmé la version quotidienne 28219 après 136 secondes. Le même moteur a accepté le PNG et refusé le témoin EICAR. Le test ne télécharge rien. La fréquence des recherches de mises à jour par FreshClam et leur réussite sur le futur hébergement restent à vérifier séparément.

### Limites avant les invitations

Le test de reprise couvre le contenu applicatif PostgreSQL, la connexion de comptes fictifs, un nouvel enrôlement au second facteur et l’API de la branche. La configuration de l’API a été faite séparément sur la cible. La restauration d’une instance complète, des services distants et d’éventuels objets Storage demeure à éprouver. Aucun fichier Storage ne figurait dans cet essai.

Le contrôle par ClamAV avec définitions officielles a eu lieu sur le poste de recette avant le transfert, puis sur les originaux relus après la restauration. Le test à trois conteneurs s’est déroulé sur un runner distinct. La branche Supabase n’était pas reliée en continu au scanner. Il reste à raccorder le service privé sur une cible de recette dédiée, observer plusieurs cycles automatiques de mise à jour et vérifier la remise en service sur cette cible. Ne pas monter les sockets ou les secrets du dossier professionnel de production sur un poste de test.

La [recette Android](ESSAI_TELEPHONE.md) distingue les contrôles automatisés et l’installation sur un appareil. La revue des conditions de service et la désignation des formateurs par Vincent restent ouvertes. Ni l’émission réelle ni les corrections automatiques d’encaissement auprès de SUPER PDP ne sont activées.

## Justificatifs de litige et réouverture du pilote · 22 décembre 2026

**État de la recette.** Le contrôle porte sur les justificatifs fictifs de litige ou d’impayé. Le script candidat 051 vient après les 41 scripts du quatrième essai Supabase. L’installation des 42 scripts et l’analyse ont été vérifiées sur des serveurs locaux isolés. Le script 051 reste hors des migrations automatiques. Aucun compte réel n’a reçu de droit.

| Contrôle | Résultat et preuve |
| --- | --- |
| Dépôt direct | Le [script 051](../../../supabase/operations/billing/051_evidence_scanner.sql) retire aux utilisateurs l’accès aux deux fonctions d’écriture directe. Seul le rôle technique dédié peut appeler l’écriture interne. Il ne peut pas lire la table des justificatifs. |
| Autorisation | La [passerelle](../../../services/billing/evidence.py) interroge PostgREST avant et après l’analyse. L’identité provient de la session vérifiée. Le retrait du pilote pendant l’analyse empêche l’écriture. La base vérifie une dernière fois l’entreprise, l’auteur, la facture et le dossier. |
| Confidentialité | Seuls les octets sont transmis au scanner privé. Aucun nom de fichier, jeton, numéro de facture ou nom du client. L’original du justificatif est conservé après contrôle du type, de la taille et de la structure. Les images normalisées du validateur ne remplacent pas cet original. |
| Arrêt et reprise | Le [test du dépôt](../../../tests/billing/test_evidence_intake.py) refuse les signatures non datées, périmées ou datées dans le futur. Il arrête puis relance ClamAV. Aucun dépôt pendant la panne. Deux requêtes concurrentes avec la même commande produisent une seule pièce. |
| Perte du serveur | Les trois originaux PDF, JPEG et PNG sont identiques après restauration et repassent au scanner. L’ancien jeton est refusé. L’autre formateur ne peut pas télécharger ces pièces. Aucun courrier ni envoi de facture. |
| Réouverture | Le [contrôle de continuité](../../../tests/billing/pilot_continuity.py) bloque la reprise si un PDF attendu manque, si son empreinte diverge du relevé conservé séparément ou si le PDF renvoie au mauvais instantané. Le contrôle utilise le marqueur inscrit à l’émission. Les anciennes pièces sans PDF restent compatibles. |

### Portée de l’essai antivirus

Le [banc isolé](../../../tests/billing/scan_lab.py) lance un moteur ClamAV et le validateur des dossiers. La recette standard de GitHub crée une seule règle reconnaissant un texte inoffensif. Elle simule la date de mise à jour pour vérifier les refus. Un témoin reconnu est refusé et un PDF incomplet est également rejeté bien que le moteur ne le signale pas.

Un second essai local a utilisé ClamAV 1.4.3 avec les bases officielles `main` 63, `bytecode` 339 et `daily` 28219 du 22 décembre 2026 à 06 h 27 UTC. Le scanner a détecté le témoin inoffensif EICAR, présenté directement au validateur privé, et renvoyé un refus HTTP 422. Le parcours de dépôt avec comptes fictifs a vérifié la panne, la reprise, la révocation en cours d’analyse, le double clic, la restauration et la relecture des trois originaux. Cet essai ponctuel ne vérifie pas la mise à jour automatique du futur service hébergé.

Pour refaire cet essai depuis la racine du dépôt, préparer les dépendances de la [recette serveur](../../../.github/workflows/billing-foundation.yml) avec `npm ci --ignore-scripts` et `docker build --tag billing-test tests/billing`. Placer les copies officielles à jour de `daily.cvd`, `main.cvd` et `bytecode.cvd` dans un dossier de recette accessible en lecture au compte du conteneur. Adapter le chemin local. La commande de test fonctionne sans accès à Internet.

```sh
docker run --rm --network none --user postgres --entrypoint python3 \
  -v "$PWD:/checkout:ro" -w /checkout \
  --mount type=bind,src=/chemin/absolu/definitions,dst=/definitions,readonly \
  -e BILLING_TEST_CLAM_DEFINITIONS=/definitions billing-test \
  -m unittest discover -s tests/billing -p test_evidence_intake.py -v
```

Les trois tests doivent réussir, sans test ignoré. Ce mode utilise une copie temporaire des trois bases, active `OfficialDatabaseOnly` et conserve la date réelle du moteur. Une base absente ou illisible fait échouer la recette. Une date future ou de plus de 48 heures bloque le dépôt. Sur un poste déjà équipé des services locaux de recette, définir la même variable avec un chemin absolu avant le lancement de Python. La boucle locale avec `BILLING_TEST_CLAMD_LOOPBACK=1` est réservée aux postes de test qui interdisent les sockets Unix.

La machine locale utilise la boucle réseau privée et des ports temporaires. Le conteneur serveur de la CI utilise les sockets Unix sans réseau externe. Le scénario Chromium injecte les refus pour tester les messages et la conservation du fichier sélectionné. Quand ClamAV est disponible en local, le dépôt final passe par le scanner. La tâche mobile de CI limite son double de test au PDF exact déjà généré par la recette pour cette entreprise. La tâche serveur exerce séparément l’analyse des trois formats.

### Avant tout hébergement

- Maintenir les accès suspendus. Réserver la route `POST /rest/v1/rpc/store_evidence` à la passerelle privée. Ne jamais rendre le rôle technique accessible au navigateur. Le code livré ici vise une instance de recette sur la boucle locale.
- Raccorder le scanner isolé avec les définitions officielles actualisées et contrôler la surveillance de leur âge, la rotation des accès et le refus en cas de panne. Ne jamais déployer le banc de test ou sa date simulée.
- Comparer les pièces à un inventaire indépendant issu d’un export contrôlé avant l’incident. Ne jamais reconstituer cet inventaire depuis la base que l’on vérifie. En cas de divergence, conserver la suspension et récupérer l’original.
- Rejouer ces contrôles sur la cible d’hébergement et vérifier les résultats du parcours [Android](ESSAI_TELEPHONE.md). L’ouverture au premier volontaire puis aux suivants nécessite la décision de Vincent.

## Quatrième essai Supabase · installation isolée en une opération · 22 décembre 2026

**Résultat.** La branche de test a reçu les 90 tables et les droits attendus à partir d’un seul fichier SQL. La vérification finale a compté 12 lignes de catalogue, zéro compte et zéro pièce. La branche éphémère créée à 14 h 54 a été supprimée avant 15 h, heure de Paris. Les deux branches préexistantes sont restées en place.

### Installation sur une branche vierge

Le rejeu automatique de l’historique s’est encore arrêté après la première version vide, `20260716180000`. Le script suivant suppose que la table des missions existe. Une opération ultérieure dépend aussi d’anciennes fiches de test. L’installation de recette a donc son propre chemin. Les migrations historiques et celles des environnements existants restent intactes.

1. Le [générateur](../../../tests/billing/preview_install.py) reconstruit le socle sur un serveur PostgreSQL 17 jetable en local. Il conserve les définitions, les droits et douze libellés de référence. Aucun compte de construction ne part dans le fichier. Les 41 scripts candidats de facturation sont intégrés dans la même opération.
2. Sur une **branche jetable distincte sans copie de données**, contrôler la référence, l’absence de données et de branche persistante, puis l’historique. La cible de cet essai était sous PostgreSQL 17.12. La [protection SQL](../../../tests/billing/replay/preview_guard.sql) vérifie les prérequis, refuse une cible occupée et n’accepte qu’un historique vide ou la première version seule. Elle ne peut pas vérifier l’identité du projet auprès du gestionnaire de branches.
3. Le connecteur Supabase a appliqué le fichier intégral en une migration de recette, `qa_isolated_installation`. La transaction vérifie les droits, le contenu et la fermeture du pilote avant de se terminer. Aucune migration historique en échec n’a été déclarée réussie. La branche garde son statut d’échec initial. Ne pas fusionner cette branche.
4. Le schéma applicatif privé `cp_rehearsal` a reçu 44 tables avec politiques par ligne, le schéma financier 34 et le dossier professionnel 12. Les deux déclencheurs d’inscription et les 26 déclencheurs applicatifs du socle étaient actifs. Aucune table dans `public`. Aucun droit d’accès anonyme aux schémas de recette et aucun rôle de service créé avec connexion directe.
5. Le contrôle sous le rôle authentifié avec une identité simulée hors pilote a renvoyé zéro mission et zéro facture. Aucun siège, session, envoi ni objet de stockage. Les contrôles Supabase au seuil avertissement n’ont trouvé aucun problème de sécurité ou de santé sur cette cible. Les deux alertes de performance du troisième essai restent présentes, avec 21 réévaluations par ligne et 7 cumuls de règles permissives.

### Reproduire et contrôler hors ligne

Dans l’environnement Linux x64 de la recette serveur, installer les dépendances verrouillées avec `npm ci --ignore-scripts`. Le conteneur inclut PostgreSQL, GoTrue, PostgREST et `age`. Exécuter depuis la racine du dépôt en tant qu’utilisateur sans privilèges.

```sh
python3 -m unittest discover -s tests/billing -p test_preview_install.py -v
workdir=$(mktemp -d)
PYTHONPATH=. python3 tests/billing/preview_install.py --prepare "$workdir/recette"
```

La dernière commande génère uniquement `qa_isolated_installation.sql` dans un nouveau dossier privé, en dehors du dépôt. Le [test automatisé](../../../tests/billing/test_preview_install.py) applique ce fichier par la CLI Supabase à un serveur temporaire sur la boucle locale et y facture deux missions. Il vérifie aussi le refus d’une deuxième installation et le retour à l’état initial après une erreur volontaire en fin de transaction. Ne pas placer le fichier dans les migrations de déploiement.

### Reprise après perte du serveur local

| Vérification | Résultat sur données fictives |
| --- | --- |
| [Facture et avoir](../../../tests/billing/test_pdf_disaster_recovery.py) | Après destruction de la source, les deux originaux PDF et leurs instantanés ont conservé leurs empreintes. L’export paginé du propriétaire après double authentification restitue les deux PDF. L’ancien jeton et un autre propriétaire authentifié sont refusés. |
| [Dossier professionnel](../../../tests/billing/test_auxiliary_files.py) | Deux versions du même PNG chiffrées sous deux clés, dont une répartie sur deux blocs. Récupération hors ligne via `age` et la commande de restauration du dossier, puis vérification sur un autre serveur. Un propriétaire différent ou une clé manquante ne produit aucun fichier. Un fichier existant reste intact. L’OF retrouve uniquement la version partagée, sans note privée. Le retrait du partage prend effet. |
| [Traitements interrompus](../../../tests/billing/test_worker_recovery.py) | Deux traitements concurrents produisent un PDF et un seul relevé de 30 € encaissés. Après interruption de la préparation d’une réponse à une mission, une seule reprise est autorisée. Si l’envoi avait déjà commencé, son résultat reste à vérifier et aucun renvoi automatique ne part. Les retours tardifs sont refusés. |

### Conditions d’ouverture du pilote

- Contrôler la connexion, la reprise de saisie, l’export avec double authentification et le retour après coupure sur [Android virtuel](ESSAI_TELEPHONE.md). Consigner séparément les vérifications propres à un appareil installé avant toute décision d’ouverture.
- Vérifier séparément les services sur un hébergement de recette, notamment les accès externes, la rotation des secrets, les fonctions distantes et l’analyse antivirus. Les documents testés ici résident dans PostgreSQL. Aucun transfert de fichiers d’un espace Storage réel n’a été éprouvé.
- Avant chaque invitation, faire valider le compte concerné, ses entreprises, ses droits et la numérotation. Rejouer le [contrôle de préparation](../../../tests/billing/pilot_readiness.py) avec les accès suspendus et consigner la décision d’ouverture. Les données fictives restent isolées.
- Maintenir la correction automatique des encaissements déjà déclarés désactivée en l’absence de validation du fournisseur. Une reprise locale ne prouve aucune transmission à SUPER PDP.

## Troisième essai Supabase · identités et reprise sur une base neuve · 22 décembre 2026

**Résultat du parcours de facturation.** Deux formateurs fictifs se sont reconnectés sur la branche hébergée avec les mots de passe créés sur le serveur local. La facture, les deux missions et la numérotation ont été retrouvées. La suspension a pris effet sur les sessions ouvertes. La branche de test a été supprimée et son absence vérifiée. Aucune opération sur la production.

### Contrôles effectués

| Étape | Observation |
| --- | --- |
| Cible indépendante | Branche sans copie de données, créée à 14 h 14 et vérifiée absente à 14 h 25, heure de Paris. PostgreSQL 17.12. Au départ, aucun utilisateur, aucune session, aucune table publique et aucun objet de stockage. La première migration vide était la seule enregistrée. |
| Reconstruction | L’installation automatique de la branche s’est arrêtée. Un serveur local a fourni la structure des six schémas applicatifs. Le schéma habituellement public a été reconstruit dans un schéma privé dédié. Les chemins de recherche correspondants ont été adaptés. Les 41 scripts candidats de facturation ont été appliqués séparément, sans changer l’historique de déploiement. |
| Identités | Trois acteurs, dont deux comptes de connexion factices et un OF sans mot de passe. Comptes et identités de connexion uniquement. Aucune session ni aucun jeton de renouvellement importé. Les deux déclencheurs d’inscription ont été installés après reprise des profils existants. |
| Inventaire | Les 90 tables applicatives inventoriées, dont 44 pour le socle et 34 pour la facturation, contiennent ensemble 56 lignes fictives. Les effectifs et les empreintes des contenus concordent, tables vides comprises. Les tables internes de Supabase sont exclues de ce décompte. Les liens temporaires de proposition ont été retirés avant la comparaison. |
| Vérification SQL | Le titulaire retrouve QA-0001 de 480 € TTC, deux missions sur trois jours et une échéance de 15 jours. La simulation QA-0002 et le contrôle de réservation de la notification sont annulés dans la transaction. L’OF retrouve sa propre affectation. Aucun déclencheur métier ne reste désactivé. |
| Connexions HTTPS | Auth et PostgREST sur la branche temporaire, avec une clé publiable. Les identifiants des comptes restent identiques. Alex retrouve la facture, les deux missions et le prochain numéro QA-0002. Sam ne voit aucune de ces données, même avec la référence exacte. |
| Export | Refus avec le mot de passe seul. Inscription et validation d’un **nouveau** second facteur sur la branche. Export paginé accepté pour le titulaire et refusé pour le second compte. L’empreinte de l’original JSON téléchargé correspond à celle de la source. Un seul export journalisé. |
| Arrêt et reprise | Les deux sessions déjà ouvertes perdent l’accès après suspension collective. Le rétablissement rend à Alex la même facture et les deux prestations. Après déconnexion, les 89 autres tables restent identiques. La seule modification métier attendue est l’enregistrement de l’export dans la table restante. |
| Sortie | Zéro session active, envoi de facture, e-mail, requête HTTP en attente ou objet de stockage. Suppression de la branche et des fichiers locaux temporaires contenant des données de connexion. Le montant facturé relève du relevé de consommation Supabase. |

### Limites constatées lors du troisième essai

- **Démarrage à vide.** Il reste à rendre reproductible l’installation automatique sur un projet neuf. Les adaptations ci-dessus ont été appliquées sur la seule branche de test. Utiliser un socle distinct pour une base vide, conserver les versions des bases existantes et comparer les droits après installation. Ne jamais marquer une migration en échec comme exécutée.
- **Identités et documents.** Le second facteur déjà inscrit a été restauré sur serveur local. Le test hébergé a validé une nouvelle inscription. L’original contrôlé en ligne est la représentation JSON de la facture. Les PDF conservés ont leurs propres essais. Le transfert des objets de stockage, des secrets, des fonctions distantes et des intégrations externes reste à tester séparément.
- **Performance.** Les contrôles Supabase ont signalé deux familles d’avertissements sur les règles de lecture du socle reconstitué. Vingt et un cas de réévaluation par ligne et sept cas de règles permissives multiples. Mesurer sur un volume représentatif puis vérifier les droits de chaque rôle avant toute optimisation. Aucun avertissement de sécurité ou de santé dans le relevé de cette branche. Cette observation ne vaut que pour la configuration privée testée.
- **Ouverture.** La liste des formateurs, la date et les conditions du pilote restent à décider. Le résultat ne déclenche aucune ouverture et ne transforme aucune pièce fictive en facture réelle.

### Rejouer les contrôles locaux

L’[inventaire](../../../tests/billing/recovery_inventory.py) compare le contenu de chaque table dans une transaction cohérente en lecture seule. La comparaison conserve les doublons, les montants décimaux et les valeurs nulles, quelle que soit la position physique des lignes. Les tests de dérive modifient un montant à nombre de lignes égal et suppriment une table vide. Ce contrôle est dimensionné pour le petit jeu d’essai. Il complète la comparaison des droits et des structures.

L’[essai de reprise du groupe](../../../tests/billing/test_pilot_recovery.py) sauvegarde quatre entreprises suspendues, détruit le serveur local puis restaure leur contenu sur un second serveur. Une cinquième rejoint ensuite le groupe. Il vérifie les anciennes sessions, les accès entre entreprises et le rejeu de la même émission. Aucun compte du pilote réel n’intervient.

```sh
python3 -m unittest discover -s tests/billing -p 'test_*recovery*.py' -v
python3 -m unittest discover -s tests/billing -p test_replay.py -v
```

## Installation à vide et perte du serveur local · 22 décembre 2026

Le [banc de connexion](ESSAI_TELEPHONE.md) prépare automatiquement une base locale vierge avec PostgreSQL 17 et Auth. Le démarrage automatique hébergé reste à valider.

1. Le [programme d’installation](../../../tests/billing/clean_start.py) reconstruit l’historique sur un premier serveur jetable avec les tables et types antérieurs au dépôt. Il extrait la structure de six schémas applicatifs, deux déclencheurs d’inscription et douze entrées de référence. Aucun compte, organisme ou dossier métier ne provient de ce serveur.
2. Sur le second serveur, l’installation exige une application vide, des droits connus et un historique vide ou limité à la première migration vide `20260716180000`. L’essai reproduit aussi l’arrêt de la migration suivante sur la table `public.missions` absente. Aucun historique de déploiement n’est réécrit.
3. La création s’exécute dans une transaction. Les droits par défaut sont neutralisés pendant la création puis rétablis dans leur état initial. Sans cette précaution, des droits retirés sur le calendrier et les annonces réapparaissaient. La comparaison de la structure et des droits explicites précède l’installation séparée des candidats de facturation. Une cible occupée est refusée. Une erreur injectée pendant la création annule celle-ci.
4. L’[essai de perte du serveur](../../../tests/billing/test_account_recovery.py) sauvegarde les données fictives avec deux sessions actives, puis détruit le serveur source. La restauration refuse une clé erronée et une copie altérée. Les sessions, codes temporaires et jetons de renouvellement sont exclus. Les deux comptes peuvent se reconnecter, avec les mêmes identités et les mêmes droits. L’ancien lien d’export et les anciens jetons sont refusés.
5. Le titulaire retrouve ses deux missions sur trois jours, la pièce QA-0001 de 480 € TTC, le prochain numéro QA-0002 et son second facteur. Après une nouvelle vérification, le contenu de l’original réexporté et son empreinte sont contrôlés. L’autre compte ne voit aucune de ces données.

Dans l’environnement de [recette serveur](RECETTE_SERVEUR.md), avec GoTrue et PostgREST configurés, vérifier que les essais sont exécutés sans saut.

```sh
python3 -m unittest discover -s tests/billing -p test_clean_start.py -v
python3 -m unittest discover -s tests/billing -p test_account_recovery.py -v
python3 tests/billing/phone_lab.py --check
```

Le banc accepte exclusivement des serveurs locaux jetables. Une restauration hébergée avec les identités, les objets du stockage, les fonctions distantes, les secrets et les services tiers reste à éprouver séparément. Ces essais ne transfèrent aucune donnée d’un utilisateur réel.

## Deuxième essai Supabase · reprise des missions et de la facture · 22 décembre 2026

**Résultat partiel.** La facture fictive QA-0001 et ses liens ont été restaurés sur une branche Supabase neuve. La suspension de l’accès puis son rétablissement ont laissé les pièces intactes. La branche de test a été supprimée et son absence vérifiée. Aucune inscription de formateur, bascule ou modification de la production.

### Déroulement et preuves

| Étape | Observation |
| --- | --- |
| Départ | Branche temporaire sans copie des données. Aucune table publique, aucun utilisateur, aucune session, aucun compartiment de stockage au départ. PostgreSQL hébergé 17.12 disponible. Le rejeu automatique de l’historique s’arrête encore après la première migration vide, avant la création de la table des missions. |
| Source | Révision `e448435`, PostgreSQL local 17.9, socle local et 128 versions historiques, puis 41 scripts candidats. Trois identités fictives sans adresse de contact ni mot de passe sur la cible. Aucune donnée issue d’un compte en service. |
| Cible | Reconstruction contrôlée dans des schémas isolés. 44 tables applicatives dont 11 alimentées et 34 tables financières dont 13 alimentées. Les 78 tables ont le filtrage par ligne actif. Les règles de lecture et les dépendances des missions nécessaires à l’exercice ont été reprises. Les trois rôles métier ont été exercés par contexte SQL. Aucune connexion par mot de passe pendant cet essai. |
| Transfert | 22 enregistrements financiers. Comparaison du contenu réexporté et de son empreinte avec la source. Seuls les six déclencheurs d’insertion à effet de bord identifiés ont été suspendus dans la transaction d’import, puis rétablis. Aucun déclencheur désactivé au contrôle final. |
| Reprise | Deux missions, trois journées, une facture de 400 € HT et 480 € TTC, délai client de 15 jours. Original et liens inchangés. Nouvelle émission fictive QA-0002 et aperçu QA-0003, réservation unique de la notification en attente puis annulation de ces essais. Retour à une facture et au prochain numéro QA-0002. |
| Accès | Retrait de la place du titulaire, puis suspension du groupe. Lecture et émission refusées pendant la suspension. Le planning reste accessible. La suspension individuelle préserve les droits du second formateur sur sa propre entreprise. À la réouverture, le titulaire retrouve l’original, les deux missions, le solde de 480 € et le prochain numéro QA-0002. |
| Sortie | Aucune session ni transmission, aucun e-mail. Aucun avertissement ou niveau supérieur au dernier contrôle des conseillers Supabase. Points informatifs à réévaluer sur des volumes représentatifs, notamment les index et les tables fermées sans politique. Branche supprimée le jour même. Tarif annoncé de 0,01344 USD par heure. Seule la facture du prestataire confirmera le montant. |

**Limites.** Le schéma applicatif privé a été reconstitué pour ce scénario. Les anciennes tâches, les déclencheurs applicatifs de notification et les services tiers ne sont pas démarrés. Les fonctions d’identité de la plateforme restent appelées avec les droits de l’appelant. Deux valeurs par défaut dynamiques des missions personnelles sont omises, les valeurs figurant déjà dans la copie. Les opérations de lecture et de reprise testées ne couvrent ni un projet Supabase complet avec identités, objets et secrets, ni une migration générale des utilisateurs. Le démarrage automatique à vide reste à corriger séparément. La continuité du pilote suppose de conserver la même entreprise et la même série lors de l’élargissement des droits.

### Reproduire la partie locale

Le [test de transfert](../../../tests/billing/test_transfer.py) prend deux bases jetables. La seconde reçoit le schéma et les tables annexes sans les données financières. Le [module de transfert](../../../tests/billing/replay/transfer.sql) refuse les cibles non vides et vérifie les acteurs, les colonnes, les volumes, les relations, la pièce et le compteur. Une erreur pendant la restauration doit annuler les insertions et rétablir les déclencheurs. Le [test des habilitations](../../../tests/billing/replay/switches.sql) vérifie séparément le retrait individuel et collectif.

Dans le même environnement que la [recette serveur](RECETTE_SERVEUR.md), lancer les commandes suivantes.

```sh
python3 -m unittest discover -s tests/billing -p test_transfer.py -v
python3 -m unittest discover -s tests/billing -p test_phone_backend.py -v
```

Le transfert du dépôt est verrouillé sur la boucle locale et ces données fictives. Les adaptations temporaires à la plateforme hébergée ne font pas partie des migrations de déploiement. L’empreinte contrôle l’intégrité du contenu comparé à la source. Le corps de l’export contient les données en clair et doit rester hors des journaux.

Voir aussi la [séance sur téléphone](ESSAI_TELEPHONE.md) pour l’authentification locale avec deux comptes jetables.

## Missions et restauration sur deux serveurs locaux · 22 décembre 2026

**Résultat.** Le [test de reprise](../../../tests/billing/test_replay.py) exécute les fichiers historiques de la branche et les candidats de facturation dans PostgreSQL 17. Il restaure ensuite la base dans un autre serveur local vierge. Les identifiants de connexion des deux serveurs sont indépendants. Aucun compte de production n’a été importé.

| Contrôle | Résultat observé |
| --- | --- |
| Départ à vide | Neuf tables et quatre types reconstruits dans un [socle réservé au test](../../../tests/billing/replay/initial.sql). Le premier des 128 fichiers reste vide. Les 127 suivants passent dans l’ordre des versions textuelles, puis les 41 scripts de facturation, sans substitution de SQL. La tentative de réinstallation du socle sur une base remplie échoue. |
| Proposition et agenda | Un OF propose deux journées à un formateur. L’acceptation pose deux options au planning. La mission devient facturable après affectation. Le formateur ajoute une prestation personnelle pour le même payeur. |
| Facturation | [Scénario à trois comptes](../../../tests/billing/replay/mission_invoice.sql). Les deux prestations de 280 € et 120 € donnent une seule facture fictive QA-0001 de 400 € HT, soit 480 € TTC. Délai client de 15 jours, dates des trois journées et liens conservés. Une répétition de la confirmation rend le même résultat. La réservation en double et une nouvelle facturation de la mission sont refusées. |
| Sauvegarde et reprise | Annulation du premier exercice, deuxième passage avec conservation temporaire, sauvegarde logique complète via pg_dump, coffre de recette chiffré, puis pg_restore en une transaction sur le second serveur. Les rôles techniques sont recréés séparément. [Contrôles de reprise](../../../tests/billing/replay/verify_restored.sql) sur l’original, le solde de 480 €, les deux missions et le prochain numéro. Une émission supplémentaire obtient QA-0002. La notification en attente peut être réservée une seule fois. L’essai est annulé avant tout envoi. |
| Droits et interface | L’OF conserve son affectation. L’autre formateur a sa propre série et ne peut pas lire la facture, même par identifiant. PostgREST 14.1 relit les données restaurées. Dans Chromium à 1 440 et 390 px, les deux comptes retrouvent chacun leur écran et leur prochain numéro. La déconnexion retire le jeton et ramène à la connexion. Les sessions du navigateur et les réponses Auth sont simulées. |

### Comparaison au catalogue de référence

Contrôle en lecture seule sur les définitions du schéma public, sans données métier. L’essai complémentaire inclut les deux migrations du 22 décembre relatives à la revalidation et à la notification des réponses saisies par l’OF, soit 130 fichiers historiques au total. Il réussit également. Les noms, types de base et possibilités de valeur nulle des 463 colonnes des 44 tables concordent, ainsi que les définitions comparées des 216 contraintes et des 27 déclencheurs applicatifs.

Les 62 règles de filtrage existantes ont les mêmes opérations et expressions. Le candidat 019 ajoute une règle de lecture des contacts destinée au rôle interne de facturation. Les 120 fonctions publiques comparées concordent pour le corps, le mode de sécurité, la volatilité et les paramètres de fonction après harmonisation des fins de ligne et restitution de deux chemins de recherche configurés hors historique. Le contrôle ne certifie pas tous les droits, les index, les tâches hébergées ou les paramètres du projet.

### Périmètre et reproduction

Le banc utilise GoTrue 2.197.0 pour initialiser le schéma Auth, une vue de coffre vide, des droits de plateforme limités aux besoins de l’exercice et trois marqueurs exigés puis supprimés par l’ancien nettoyage de test. Chaque connexion est limitée à la machine locale. Les marqueurs proviennent des prédicats du fichier de nettoyage du dépôt. Aucun utilisateur Auth n’est créé pour ces marqueurs. Le candidat 014 réutilise pgcrypto dans le schéma extensions et refuse un emplacement inattendu. Le 019 retire le droit temporaire de création après changement de propriétaire.

Le contrôle PostgreSQL et HTTP est inclus dans la suite serveur, exécutée en conteneur sans réseau externe. Pour l’isoler, reprendre la commande de [recette serveur](RECETTE_SERVEUR.md) avec le filtre suivant. Pour rejouer aussi les quatre contrôles Chromium, installer les dépendances du projet et le navigateur de test et définir BILLING_TEST_REPLAY_BROWSER à 1 sur un poste de recette équipé de PostgreSQL 17, GoTrue et PostgREST.

```sh
python3 -m unittest discover -s tests/billing -p test_replay.py -v
BILLING_TEST_REPLAY_BROWSER=1 python3 -m unittest discover -s tests/billing -p test_replay.py -v
```

**Limite de la démonstration.** Le socle est arrêté par des gardes sur un serveur distant. L’historique de déploiement reste intact. Le provisionnement automatique d’une branche Supabase neuve exige encore un plan de départ compatible avec les rôles gérés, les migrations déjà enregistrées et les anciennes opérations de données. La restauration du service hébergé avec ses composants externes, la PWA sur téléphone physique et la correction d’encaissement auprès de SUPER PDP restent à éprouver séparément.

## Recette Supabase temporaire du 22 décembre 2026

Essai avec les composants de facturation de `899da61` sur une branche Supabase neuve en Europe, sans copie des données de production. Les contrôles portent sur le module isolé, avec PostgreSQL 17.12 et GoTrue 2.200.0. Aucun raccordement de l’application de production, du prestataire de facturation ou d’un service d’envoi.

### Installation et limites

Le service de base de données était disponible. Le rejeu automatique de l’historique de Clementplane a échoué sur l’absence de `public.missions`. Le premier fichier [create_missions](../../../supabase/migrations/20260716180000_create_missions.sql) est vide et le [suivant](../../../supabase/migrations/20260716183000_adjust_missions_schema.sql) modifie immédiatement cette table. L’historique des migrations existantes n’a pas été modifié. Le banc local décrit plus haut a ensuite permis de valider le rejeu sur une base vide.

La branche ne contenait alors aucun utilisateur, objet stocké ou table publique. Les 41 scripts métier jusqu’au 050 ont été assemblés pour ce seul essai. Les sept dépendances minimales des missions et profils ont été isolées dans un schéma privé. Les fonctions d’identité de Supabase sont appelées avec les droits de l’appelant via deux fonctions SQL privées. L’extension pgcrypto existante reste dans son schéma d’origine. Un schéma HTTP temporaire a limité les appels aux opérations testées et à quatre vues, avec les droits de l’appelant. La référence du projet et les secrets sont absents du dépôt. Ces adaptations ne constituent pas une migration de production.

### Résultats

| Épreuve | Observation |
| --- | --- |
| Règles métier en transaction | Quatre factures de 300 € sur la même série. Délais successifs de 0, 30, 5 puis 30 jours. Note de ligne et service destinataire préservés. Annulation de la transaction vérifiée après export. |
| Connexions par mot de passe | Trois comptes fictifs, deux places actives. Les trois identités et seize lectures alternées ont été contrôlées via HTTPS avec les en-têtes de confidentialité. Le troisième compte, membre sans place, ne voit aucune ligne et ne peut pas écrire. |
| Demandes simultanées | Deux enregistrements du même brouillon puis deux confirmations avec la même référence de commande. Chaque entreprise a reçu une seule facture QA-0001. Pour le 22 décembre, échéance le jour même avec zéro jour et le 21 janvier avec le délai par défaut de 30 jours. |
| Transmission simulée | Deux préparations du même XML et une seule réservation. Contrôle du service COMPTA et de la note de ligne. Deux demandes par opération pour les règlements de 75 € et 45 €, puis l’annulation de 75 €. Net de 45 €, solde de 255 €. Aucun envoi au prestataire. |
| Second facteur et archives | Export refusé avec un seul facteur, puis réussi après validation TOTP sur le compte de test. PDF généré par le moteur local depuis la tâche réservée sur le serveur, déposé sur Supabase, relu par le client et retrouvé à l’identique dans l’export paginé. Le XML a passé les contrôles XSD, CEN et FNFE configurés pour le test. |
| Restauration | Deux lots issus du serveur, restaurés dans un second coffre local puis comparés. Le premier contient quatre instantanés avec PDF reconstruits. Le second contient le PDF archivé. Le lecteur refuse une copie altérée. La restauration d’une instance Supabase complète reste à tester. |
| Révocation individuelle | À session inchangée, disparition des données et refus de l’écriture, du PDF et d’une page d’export déjà commencé. L’autre entreprise garde ses droits. À la réactivation, PDF inchangé et prochain numéro QA-0002. |
| Suspension générale | Les trois sessions ont perdu l’accès en lecture et en écriture. Les deux pièces émises et le PDF conservé étaient toujours présents avant la fermeture. |

Supabase a relevé un chevauchement de règles de lecture des coordonnées bancaires. Le script de recette 014 sépare maintenant insertion et mise à jour. Un essai avec deux IBAN fictifs a confirmé la création, le rejeu, la modification et l’isolement entre émetteurs. Après correction, le contrôle des problèmes de niveau avertissement ou supérieur n’a renvoyé aucun élément. Les huit tables signalées à titre informatif avec filtrage actif sans règle de lecture restent fermées aux utilisateurs ordinaires.

**Fin de l’essai.** Le 22 décembre, de 11 h 44 à 11 h 59 à Paris. Les trois sessions ont été déconnectées. Le contrôle final a relevé zéro session, zéro compte étranger au test et zéro coordonnée bancaire enregistrée. Suppression confirmée par Supabase puis vérifiée dans la liste des branches. Aucun changement de la branche principale ou de la branche préexistante. Les essais suivants nécessitent une nouvelle cible. Les contrôles sur téléphone réel et la validation de la transmission avec SUPER PDP restent distincts.

## Essais locaux du 22 décembre 2026

Quatre tests réussis sur une base jetable PostgreSQL 17 avec les scripts jusqu’au 050. Trois utilisateurs fictifs se sont connectés par mot de passe à GoTrue 2.197.0. Les deux titulaires ont chacun enregistré un brouillon via PostgREST 14.1. La répétition de la demande a renvoyé la même révision sans créer de doublon. Le retrait de la deuxième place a pris effet sur la session toujours ouverte. Le deuxième titulaire ne pouvait plus consulter, modifier ni créer de brouillon. Le premier a conservé ses droits. Ces écritures sont réservées au test local jetable. Les lectures SQL directes, le refus d’une cible inconnue et les anomalies de réponse sont également testés.

Dans ces quatre tests locaux, la construction des URL et les anomalies de transport ont été simulées. Le contrôle en lecture seule du dépôt reste sans cible par défaut. La recette hébergée ci-dessus a réutilisé les contrôles d’identité et de vues avec un adaptateur HTTP temporaire.

## Rejouer sans accès externe

Depuis la racine, utiliser le conteneur de [validation](VALIDATION_ET_BASCULE.md) déjà construit.

```sh
docker run --rm --network none --user postgres --entrypoint python3 \
  -v "$PWD:/checkout:ro" -w /checkout clementplane-billing-test \
  -m unittest discover -s tests/billing -p test_preproduction.py -v
```

Attendre quatre réussites. Sans les deux services HTTP installés et indiqués dans `BILLING_TEST_GOTRUE` et `BILLING_TEST_POSTGREST`, le test des connexions est ignoré.

## Préparer la vérification distante

1. Réserver un projet Supabase dédié, vierge de données réelles. Préparer les dépendances du schéma sans copier les comptes, les secrets ou les canaux sortants. Faire relire les scripts candidats sur cette cible. Le générateur de base de test local remplace des services Supabase et doit rester local.
2. Préparer l’accès limité au schéma `billing_api` avec les droits de la recette et les en-têtes de confidentialité attendus. Séparer la configuration de l’hébergement et les journaux. Bloquer les courriels, notifications, tâches externes et transmissions. Le déploiement automatique de la branche demeure désactivé.
3. Vérifier la référence du nouveau projet et la renseigner dans `REHEARSAL_REF` de [preproduction.py](../../../tests/billing/preproduction.py) lors d’une modification revue. Sa valeur initiale `None` provoque un arrêt avant toute lecture de session ou requête. La commande ne reçoit ni adresse libre ni configuration Vite.
4. Préparer les trois comptes fictifs ci-dessous sans émission ni invitation. Garder les identifiants attendus du jeu de données indépendamment du résultat des requêtes testées.

| Compte | Attribution | Résultat attendu |
| --- | --- | --- |
| billing-a@example.invalid | Propriétaire de A, place active | Une entreprise A et son unique brouillon |
| billing-b@example.invalid | Propriétaire de B, place active | Une entreprise B et son unique brouillon |
| billing-outside@example.invalid | Propriétaire de A, sans place | Aucune ligne dans les quatre vues |

## Lancer le contrôle distant après configuration

Le tableau précédent décrit la phase historique `both`. La propriété facultative `phase` accepte exclusivement `first`, `both` et `closed`. En son absence, la sonde attend `both`. Transmettre les trois profils à chaque passage, même si leurs données doivent rester invisibles. Le profil fictif B conserve ses identifiants de référence lors de son retrait.

Depuis un poste de test, alimenter `python3 tests/billing/preproduction.py` par un flux JSON privé sur l’entrée standard. Le flux contient la référence `project`, la clé publique `publishable` et trois objets `a`, `b`, `outside`. Chacun contient l’UUID du compte `account` et un jeton de session court `token`. Pour les deux comptes autorisés, ajouter les UUID `trainer`, `entity` et `document`. N’utiliser aucun mot de passe, jeton de renouvellement ou secret d’administration. Ne rien inscrire dans le dépôt, les arguments, le terminal ou les journaux.

Le contrôle filtre d’abord les erreurs de saisie. Seul le serveur vérifie l’identité. Le contrôle enchaîne trois lectures d’identité et seize lectures financières sans filtre par entreprise, dans l’ordre A, B, hors pilote, A. Il compare le nombre total de lignes, les identifiants, les permissions et les en-têtes de confidentialité. Seuls les identifiants et droits nécessaires sont demandés aux vues financières. Aucune redirection HTTP n’est suivie. Un écart rend le code de sortie non nul et interrompt le parcours.

Le succès concerne uniquement ces lectures. Il reste à vérifier les écritures concurrentes, la restauration indépendante, les accès avec second facteur, l’application installée et les canaux de transmission dans les environnements prévus. En fin de recette, retirer les places fictives, révoquer les sessions et désactiver la cible. Voir les [critères du pilote](VALIDATION_ET_BASCULE.md#pilote-privé-de-facturation).

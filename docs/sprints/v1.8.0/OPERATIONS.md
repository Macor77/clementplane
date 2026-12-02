# Préparation de livraison · V1.8.0

## Préparation des services sur le VPS de Marseille le 2 décembre 2026

Le service de sauvegarde a indiqué `Result=success` le 2 décembre à 03 h 15 min 12 s, heure de Paris. Son minuteur affiche le prochain passage le 3 décembre à 03 h 15. Le relevé Docker de Vincent montre le validateur, ClamAV et l’actualiseur de signatures en fonctionnement. Ce relevé précède l’installation de l’API documentaire et du worker.

Le [programme de préparation](../../../services/dossier/production/preparer-services-fermes.sh) utilise les sources de la candidate `a6b7660` et vérifie l’empreinte de l’archive avant extraction. Le 2 décembre, Vincent l’a exécuté sur le VPS. Son résultat confirme l’API sur la boucle locale au port 8260, le refus HTTP 404 sur la route de dépôt, le démarrage du worker en mode fermé et la présence du socket du validateur. Le minuteur de sauvegarde et le groupe antivirus sont indépendants de ces deux services.

La génération retenue le 2 décembre est `prod-2026-12-02-7aa4d21e`. Vincent a ouvert l’archive sur son PC et vérifié le déchiffrement du témoin ainsi que sa signature HMAC. Le SHA-256 affiché pour `Clementplane-cles-prod-2026-12-02-7aa4d21e.asc` est `c58856e3962dfbe5899bcb35dba8bc4de95d0235011e5b829229f09725a590e4`. Le contrôle de la table `dossier.versions` du même jour comptait zéro version utilisant la génération du 21 novembre. Conserver cette ancienne archive. Pour vérifier la copie de secours, comparer l’empreinte du fichier téléchargé depuis Dropbox à celle ci-dessus.

Pour préparer la configuration des services, lancer [le programme Windows](../../../services/dossier/production/installer-cles.ps1) avec la révision Git contrôlée. Il vérifie l’empreinte de la copie OpenPGP, la déchiffre en mémoire sur le PC et remet les valeurs au [programme d’installation du VPS](../../../services/dossier/production/recevoir_configuration.py) par l’entrée standard d’OpenSSH. La phrase de passe reste sur le PC. Si GnuPG est absent, le lanceur utilise une copie temporaire de Node.js et d’OpenPGP.js après vérification de leurs empreintes. Le service d’envoi reçoit la clé HMAC. Seul le portail reçoit les clés AES. Les deux fichiers sont préparés en mode fermé dans `/etc/clementplane/dossier-production`. Le résultat contient les empreintes publiques des nouveaux jetons de service. Leur enregistrement dans Supabase et la recette privée de la configuration définitive précèdent l’ouverture publique.

Le 2 décembre, l'archive de 850 octets a été déposée dans le Dropbox professionnel et son empreinte de contenu a été contrôlée. Le programme Windows a confirmé l’installation des fichiers de production en mode fermé sur le VPS. Supabase a remplacé ensemble les deux empreintes de recette par celles des services définitifs. Une relecture a confirmé chaque affectation, zéro ancienne empreinte et le maintien de la connexion SQL désactivée.

Sur le VPS, relancer le programme de préparation avec `--raccorder-production`. Il vérifie les permissions des fichiers et la configuration fermée avant de la charger dans l’API et le worker existants. Il vérifie ensuite la réponse 404 du dépôt local, l’authentification de chaque service sur sa fonction Supabase et le passage d’une image fictive par le validateur et le chiffrement applicatif. Le témoin reste en mémoire. Consigner le résultat effectivement affiché avant de lancer la recette privée des utilisateurs.

Pour exercer le parcours formateur–OF avec les clés définitives, lancer [le programme de recette](../../../services/dossier/recette/essai_comptes.py) sur ce VPS avec `--definitif`. Fournir sur l’entrée standard un objet JSON avec les mots de passe des deux comptes fictifs dédiés dans les champs `formateur` et `of`. La remise depuis le poste Windows utilise un bloc age chiffré pour la clé de liaison de l’essai sur le VPS. Le client de test appelle les routes du portail dans un processus éphémère. Le programme contrôle la fermeture du service HTTP et de la messagerie avant et après le parcours. Après exécution, vérifier en base les sessions des deux comptes, les pièces, les partages actifs et les tentatives d’envoi de la recette.

**Clé API Brevo du service d’envoi.** Sur le VPS, ouvrir un terminal SSH interactif et lancer [le programme de saisie](../../../services/dossier/production/installer-cle-brevo.py). Il enregistre la clé dédiée dans `/etc/clementplane/dossier-production/brevo-worker.env`, accessible à root, et préserve toute clé déjà installée. Saisir la valeur uniquement à l’invite masquée. Exécuter ensuite `preparer-services-fermes.sh --raccorder-production` de la même révision pour charger la configuration sur le seul worker. Le raccordement confirme la présence de la clé avec le dépôt et les envois désactivés. Le 2 décembre, Vincent a confirmé la réussite de ce raccordement. Pour vérifier la remise, exécuter [le contrôle ponctuel](../../../services/dossier/production/verifier-remise-brevo.py) depuis le VPS avec la seule adresse de recette autorisée. Il utilise le service d’envoi en mode test pour transmettre une invitation et un code fictifs. Vérifier la réception des deux messages dans la boîte destinataire.

## Préparation de l’ouverture sur PulseHeberg · actualisée le 30 novembre 2026

Le VPS de Marseille héberge l’actualiseur de signatures, ClamAV et le validateur de fichiers. Les quatre [essais privés](ACCEPTANCE.md) ont abouti. Le parcours invité a également abouti sur le nom HTTPS définitif dans un environnement temporaire. Monit est actif et démarre automatiquement sur ce VPS. Le service utilise `/var/lib/clementplane-alertes-ram` pour son état. La configuration systemd `71-clementplane-etat.conf` lui accorde l’écriture dans ce répertoire. Le cycle de mesure est de 60 secondes. La préalerte est configurée à 70 % sur cinq mesures consécutives, l’alerte haute à 90 % sur une mesure et les retours sous seuil sur trois mesures. Le mail de test du relais a été reçu dans Gmail. La restauration isolée d’une sauvegarde de la configuration finale reste à vérifier.

IONOS a confirmé le 30 novembre la création de l’enregistrement A de `dossiers.clementplane.fr` vers `193.168.145.206`, avec un TTL d’une heure. Le même jour, la vérification DNS depuis Vercel a renvoyé cette IPv4. Le test exécuté par Vincent sur cette adresse a validé le certificat public, le code d’accès, l’aperçu et le téléchargement de la pièce fictive, puis le refus du téléchargement après révocation. La recette a été fermée à l’issue de l’essai.

Le contrôle `python services/dossier/tests/guest_browser.py` parcourt la page invitée compilée avec Chromium derrière le proxy Nginx de recette, sur la boucle locale. Il utilise une base temporaire, un certificat de test et récupère en mémoire les deux messages préparés par le service d’envoi. Le test distinct sur PulseHeberg a validé son certificat public. Un second essai a confirmé la livraison de l’invitation et du code dans la boîte Gmail de l’opérateur depuis ce VPS. La clé API temporaire a été désactivée après le contrôle.

La version en production est la V1.7.0. La livraison de la V1.8.0 se prépare depuis la PR 29. Le contrôle en lecture seule des catalogues de la base de production a retrouvé les 29 colonnes référencées ou nécessaires aux deux premières migrations, la fonction d’enregistrement des acceptations et son déclencheur actif. Ce relevé précédait la création du schéma et du rôle documentaires. Le 30 novembre, après accord de Vincent, les trois premières migrations ont été appliquées au projet en service dans l’ordre ci-dessous. L’historique distant et la présence des objets ont été vérifiés après exécution. La répétition sur deux bases isolées a couvert ces deux premières migrations. Le test d’inscription a accepté les versions prévues, actuelles et antérieures, et rejeté les versions inconnues ou l’absence de prise de connaissance. La suite documentaire sur PostgreSQL temporaire a exécuté 11 scénarios avec succès, dont le contrôle des accès, la révocation, la panne du scanner et la reprise. Les deux scénarios dépendant d’un antivirus réel n’ont pas été exécutés dans cette répétition. Les essais antérieurs sur le VPS sont consignés séparément.

| Ordre | Fichier source | Version enregistrée par Supabase | SHA-256 du fichier contrôlé |
|---|---|---|---|
| 1 | `20261118104552_professional_dossier.sql` | `20261130125728` | `59337514932b60f18b903951c213a8a185cf8a83dd369ce3c493f827a7068dc6` |
| 2 | `20261118111329_dossier_legal_notice.sql` | `20261130125755` | `5515fe2c234b2cc92ef4b456920be08ecdf5eaee38ea8ba425739fab9f25bcdb` |
| 3 | `20261121173000_dossier_agreements.sql` | `20261130125759` | `7c108276d611ec3a7015bd486a49f8fcbb5bb1f0ed972d3ba36765db8189d033` |
| 4 | `20261130183043_prepare_dossier_service_role.sql` | `20261130183043` | `7db24281916344af0425ad80dca57fd097baddba002fbcb23d430dd558bf0a4a` |
| 5 | `20261201140000_dossier_backup_export.sql` | `20261201134309` | `24f8e1a82de7a772e62575b3c701fc101c29032d7f77b69ccdfe55bb6a5b0af9` |
| 6 | `20261201163353_dossier_private_gateway.sql` | `20261201173436` | `fc7aa880abb4dbb4143d31ba9c42500a0f3a370b5c12a01bb0ea8e6b5401e302` |

ALTER PREVENTION a adopté l’annexe le 30 novembre 2026. Son fichier de publication a pour empreinte SHA-256 `22e76cf1b2a7de623577e74b2306c28aca4b73d0fbd33fba91455b3796c43c15`. Lors de la configuration de l’API, comparer le résultat de `sha256sum docs/sprints/v1.8.0/ANNEXE_DOSSIER_PROFESSIONNEL.md` à cette valeur et utiliser cette empreinte pour `DOSSIER_AGREEMENT_SHA256`. Le navigateur contrôle le texte livré avant de proposer l’acceptation. Le serveur conserve l’empreinte acceptée par le compte et l’horodatage. Dans la configuration finale sous accès restreint, vérifier la lecture de cette version et le dépôt d’une pièce fictive après accord. Toute future révision du texte demande un nouvel accord avant un dépôt ou un remplacement.

Le 30 novembre 2026, le tableau des [sauvegardes de la base Clementplane](https://supabase.com/dashboard/project/hctvkynrgmnxjynbncdi/database/backups/scheduled) affichait sept sauvegardes physiques quotidiennes, du 23 au 29 novembre inclus. La plus récente, datée du **29 novembre à 23 h 39 min 12 s (heure de Paris)**, était proposée à la restauration. Cette vérification a été faite en lecture seule, avant les migrations du dossier professionnel.

La version candidate stocke le contenu chiffré des pièces dans la colonne PostgreSQL `dossier.versions.bytes`. Après les premiers dépôts, la sauvegarde de la base contiendra les pièces présentes à la date du point de sauvegarde. Pour pouvoir les relire, il faudra aussi récupérer les clés conservées séparément. Une répétition sur PostgreSQL 17 a vérifié la sauvegarde physique, le démarrage d’une instance distincte et le retour sous contrôle des accès et suppressions postérieurs au point restauré. Le scénario et ses limites figurent dans la [recette](ACCEPTANCE.md). La restauration isolée d’une sauvegarde issue de la configuration finale reste à vérifier.

Pour une récupération physique isolée, choisir une sauvegarde terminée dont le point de récupération est postérieur au **30 novembre 2026 à 13 h 02 min 47,053250 s UTC**. Utiliser une cible de restauration distincte de la production et isolée du trafic et des envois. Sur cette cible, relever la version témoin avec la requête suivante.

```sql
SELECT encode(v.bytes, 'hex') AS enveloppe_temoin
FROM dossier.documents d
JOIN dossier.versions v ON v.doc_id = d.id AND v.id = d.current_version
WHERE d.id = 'f64da481-d279-4f56-88a2-7cf3f57b7b99'
  AND v.id = 'd3cafa6b-8e7f-4a3b-abeb-7bf39e657e26'
  AND v.key_id = 'temoin-restauration-20261130';
```

Transmettre uniquement la valeur hexadécimale au vérificateur privé `verifier-temoin-clementplane-20261130.py` sur son entrée standard. Il contient la clé aléatoire de cette seule pièce fictive et compare le PDF à l’empreinte d’origine. Le fichier est conservé par Vincent séparément de la base. La clé de ce témoin reste hors de la configuration du service documentaire. Consigner l’identifiant de la cible, le point restauré, le résultat du déchiffrement et les contrôles de partage dans le dossier de recette.

Avant la bascule, comparer de nouveau ces empreintes et l’historique, relever la dernière sauvegarde Supabase utilisable et utiliser le jeu de clés dont la récupération locale est confirmée ci-dessous. Le contrôle de catalogue ne fournit aucune preuve des privilèges qu’aura le futur compte de service. Préparer les accès de production et le certificat définitif, avec des secrets distincts de la recette. Les contrôles de privilèges, de capacité et d’alertes portent sur la configuration réellement retenue. La preuve d’une restauration de données fictives et le détail des alertes déjà reçues figurent dans [la recette](ACCEPTANCE.md).

Pour la livraison, identifier ces six migrations par leur nom et leur version distante dans le tableau. Elles sont déjà en place. Après accord de mise en service, livrer les services et l’interface avec l’ouverture publique désactivée. Sur la configuration finale sous accès restreint, exécuter le parcours sur une pièce fictive, observer la charge pendant des dépôts concurrents et un rechargement des signatures, puis vérifier le refus après révocation. Ouvrir ensuite le périmètre autorisé avec les conditions adoptées. Si un contrôle échoue, suivre le retour arrière décrit ci-dessous en préservant les données et les clés.

Au 20 novembre 2026, le serveur FirstHeberg de 8 Go exécute l’API sur la boucle locale, le validateur, ClamAV et FreshClam. Les estimations OVHcloud ci-dessous retracent la préparation du 18 novembre. [Tests sur le serveur](ACCEPTANCE.md)

### Sauvegarde dédiée des pièces et récupération hors ligne

Le ticket Supabase SU-576933 du 1er décembre confirme qu’une copie physique démarre avec les tâches externes du point restauré. L’export dédié lit les documents, leurs versions courantes et les versions remplacées depuis moins de 30 jours par pages. Une empreinte de la liste des versions et de leurs révisions au début de la lecture permet de refuser un export incohérent si un document change pendant le transfert. Chaque ligne contient le propriétaire, les identifiants, les métadonnées et le fichier toujours chiffré par Clementplane. L’archive entière est chiffrée avec age avant écriture sur le VPS de Marseille. Elle se lit hors ligne. Les partages, codes, sessions, accords, tâches et files d’envoi restent dans la sauvegarde générale Supabase.

**Préparer l’export et l’hôte.** La [migration d’export](../../../supabase/migrations/20261201140000_dossier_backup_export.sql) installe une fonction de lecture dans la Data API Supabase et une table privée d’autorisation initialement vide. La fonction refuse les appels tant que l’empreinte du jeton du VPS n’est pas enregistrée. Elle accepte trois opérations fixes, l’inventaire initial, une page de métadonnées et un fragment chiffré de 512 Kio au maximum. La connexion à la base demeure désactivée pour le compte de l’API documentaire. L’export utilise uniquement HTTPS et la clé publiable du projet. Lors du contrôle du 1er décembre, la configuration PostgreSQL accordait des droits hérités de PUBLIC sur les files techniques réseau. Le VPS n’a donc besoin d’aucun nouveau compte SQL pour sauvegarder les pièces.

Le 1er décembre à 14 h 43 (Paris), avec l’accord de Vincent, la cinquième migration a installé cet export sur le projet en service. Le catalogue confirmait alors la table d’autorisation vide et la connexion de `clementplane_dossier_service` désactivée. Deux appels HTTPS sur le domaine du projet, le premier avec la seule clé publiable et le second avec un jeton de sauvegarde invalide, ont reçu HTTP 401 et le code PostgreSQL `42501`. L’empreinte du VPS a ensuite été enregistrée et vérifiée. Le premier export du 1er décembre à 16 h 04 (Paris) a abouti, puis le service a activé le minuteur quotidien. Vincent a récupéré le PDF témoin à l’identique depuis cette archive sur son poste. [Preuve de récupération](ACCEPTANCE.md#sauvegarde-dédiée-et-récupération-hors-ligne--1er-décembre-2026)

Sur le PC Windows de l’opérateur, extraire les sources de la candidate vérifiée et exécuter `services\dossier\backup\installer-windows.ps1 -ApiKey <clé-sb_publishable-du-projet>` dans PowerShell. Le programme utilise OpenSSH et tar de Windows et demande une phrase de passe lors de la création de la clé dédiée. Conserver une copie chiffrée de la clé privée hors du PC dans le coffre des clés, avec sa phrase de passe séparée. Le programme transfère uniquement la clé publique et les fichiers d’installation sur le VPS. Le [script Debian](../../../services/dossier/backup/install.sh) installe age si nécessaire, crée localement un jeton de 256 bits et affiche uniquement son empreinte SHA-256. Une relance avec la même clé conserve le jeton.

Après autorisation du raccordement, enregistrer cette empreinte dans le projet confirmé. Utiliser une valeur hexadécimale de 64 caractères. La première inscription est volontairement distincte d’une rotation. Pour révoquer l’accès, supprimer la ligne de la table d’autorisation. Une prochaine demande de lecture sera refusée. L’activation de l’API documentaire et l’ouverture aux formateurs font l’objet de leur propre décision.

```sql
INSERT INTO dossier.backup_authorization(fingerprint)
VALUES (decode('<empreinte-publique-du-VPS>', 'hex'));
```

Après confirmation de l’inscription, appuyer sur Entrée dans la session SSH. Le programme lance un premier export avant d’activer le timer. Vérifier `systemctl list-timers clementplane-dossier-backup.timer` et le dernier succès dans `journalctl -u clementplane-dossier-backup.service`. Lors d’un échec transitoire, systemd peut essayer de nouveau à cinq minutes d’intervalle, avec trois démarrages au maximum sur trois heures. Vérifier le succès d’un premier export avant d’activer le timer si l’installation a été interrompue.

L’export s’exécute chaque jour à **02 h 15 UTC** (03 h 15 en hiver et 04 h 15 en été à Paris). Systemd rattrape une échéance manquée au redémarrage. Entre deux succès quotidiens, jusqu’à 24 heures de changements peuvent manquer. Le répertoire privé `/var/lib/clementplane-dossier-backup/` contient les fichiers `dossier-*.age`. Chaque lancement retire les archives arrivées à sept jours, y compris si l’export suivant échoue. Si le service reste arrêté, la rotation reprend au prochain lancement. Les éventuelles copies de l’hébergeur suivent la durée annoncée dans l’annexe. Le calendrier porte sur ce VPS, indépendant de la base de Stockholm. À la limite pilote de 512 Mio de fichiers, sept copies en base64 représentent environ 4,7 Gio, auxquels s’ajoutent les métadonnées et le travail en cours. Vérifier l’espace disponible avant activation et surveiller son évolution. Une écriture interrompue ne publie aucune archive. Seul un export terminé met à jour `last-success`. Le [contrôle Monit proposé](../../../services/dossier/backup/monit.conf.example) signale son absence ou un âge de plus de 26 heures. Renseigner le destinataire opérateur, vérifier la syntaxe dans le Monit existant et sa réception lors du raccordement.

**Retrouver une pièce.** Sur le poste privé de récupération, récupérer l’archive choisie, disposer de Python 3, de la commande age et de la clé privée. Vérifier la demande, le propriétaire et les effacements intervenus depuis la sauvegarde. La commande `list` écrit la liste des versions de ce seul propriétaire dans un fichier local. Pour récupérer la pièce, préparer `DOSSIER_FILE_KEYS` avec la génération de clés de secours correspondante et installer la dépendance cryptography de l’application sur ce poste. Les chemins de sortie doivent être nouveaux et dans un dossier privé. Depuis les sources de la candidate, exécuter les commandes suivantes en remplaçant les valeurs entre chevrons.

```text
python services/dossier/backup/archive.py list --identity <clé-privée> <archive.age> <propriétaire> <inventaire.json>
python services/dossier/backup/archive.py recover --identity <clé-privée> <archive.age> <propriétaire> <document> <version> <pièce.pdf>
```

Le contrôle d’intégrité porte sur l’archive complète puis sur le fichier avec sa clé AES. Le résultat est une pièce locale. Une remise à un formateur exige une vérification d’identité et une transmission privée. Une suppression demandée doit rester effective et un partage révoqué doit rester fermé. Nettoyer les fichiers temporaires de récupération après l’intervention.

**Première vérification sur le VPS.** Copier une archive produite par le service vers le poste privé. Le témoin fictif est enregistré sous le propriétaire `3b56c4c6-e4be-4882-9100-96272822c65d`. Utiliser la commande `recover` avec `--envelope-hex`, les deux identifiants du témoin indiqués ci-dessus et un fichier de sortie temporaire. Fournir ce fichier sur l’entrée standard du vérificateur privé du témoin. Enregistrer l’heure de l’archive et l’empreinte obtenue. La valeur attendue est `d5ad6e4035c90172963099133ab3f5756d76d2a83048de6d068dacddb6bd9194`. Cette preuve concerne le nouvel export. Pour suspendre les nouveaux exports, arrêter et désactiver le timer et attendre la fin d’un éventuel service en cours. Maintenir la rotation des anciennes copies pendant l’arrêt.

## Architecture et limites

### Connexion de l’API documentaire à Supabase

Le 30 novembre 2026 à 19 h 30 (Paris), après accord de Vincent, la quatrième migration a créé `clementplane_dossier_service` sur le projet en service. Les catalogues ont confirmé la connexion désactivée, l’unique rôle `dossier_runtime` reçu sans faculté de le transmettre, l’absence d’attribut administratif et de droits directs sur les tables métier, `auth.users` et `auth.sessions`. Les compteurs de partages et de courriels étaient nuls. Aucun mot de passe n’a été créé. Ce compte conserve la connexion désactivée.

Le 1er décembre, une lecture des catalogues du projet a confirmé que le rôle désactivé hérite aussi de droits de lecture et d’écriture sur les files de l’extension réseau `pg_net`. Les trois tâches planifiées actives utilisent le rôle `postgres`. Le schéma appartient à l’administrateur de la plateforme. L’opérateur du projet ne dispose pas du droit de gérer l’accès au schéma. L’activation de cette connexion directe est suspendue. Le vérificateur contrôle désormais ces droits hérités dans les catalogues. Vincent a retenu le raccordement par l’API de données pour l’essai privé.

#### Raccordement retenu pour la recette privée

La [migration de recette](../../../supabase/migrations/20261201163353_dossier_private_gateway.sql) installe trois fonctions à opérations prédéfinies. Le portail vérifie le jeton signé du membre, sa session active et ses droits pour la pièce. L’entrée invitée vérifie le partage et le code. Le worker traite les rappels, la rétention et les messages du dossier. Les autorisations techniques sont vides après installation.

1. Sur une nouvelle base de recette isolée, appliquer la migration après les migrations documentaires. Sur le projet en service, elle figure déjà dans l’historique sous la version `20261201173436`. Conserver le rôle SQL de service désactivé.
2. Générer séparément deux valeurs aléatoires de 32 octets représentées en hexadécimal. Enregistrer dans `dossier.gateway_tokens(purpose,fingerprint)` les usages `portal` et `worker` avec le SHA-256 binaire de chaque chaîne de 64 caractères. Conserver les valeurs originales uniquement dans les fichiers d’environnement privés des services. L’export de sauvegarde possède déjà son propre jeton.
3. Dans les deux fichiers privés, renseigner l’origine HTTPS de la base de recette dans `SUPABASE_URL` et sa clé `sb_publishable_…` dans `SUPABASE_PUBLISHABLE_KEY`. Seul le fichier de l’API reçoit `DOSSIER_API_GATEWAY_TOKEN` et seul celui du worker reçoit `DOSSIER_WORKER_GATEWAY_TOKEN`. Utiliser des clés de chiffrement et des comptes fictifs propres à la recette. Garder les envois désactivés ou limités à la boîte de recette.
4. Associer [compose.gateway.yaml](../../../services/dossier/compose.gateway.yaml) à la configuration de base. Depuis `services/dossier`, contrôler les deux accès avec les commandes ci-dessous. Elles vérifient l’autorisation effective de chaque service sans lire de pièce.

```bash
docker compose -f compose.yaml -f compose.gateway.yaml config --quiet
docker compose -f compose.yaml -f compose.gateway.yaml run --build --rm --no-deps api python check_connection.py api
docker compose -f compose.yaml -f compose.gateway.yaml run --build --rm --no-deps worker python check_connection.py worker
```

La suppression d’une empreinte arrête les nouveaux appels du service concerné. Pour arrêter l’essai, fermer ses entrées HTTP, arrêter son worker et retirer ses deux empreintes. L’export quotidien reste indépendant. Le 1er décembre à 18 h 34 (Paris), après accord de Vincent, la sixième migration a installé les trois fonctions dans le projet en service en vue de l’essai privé. Le catalogue a confirmé le rôle SQL désactivé, le registre d’autorisations vide, une pièce témoin, zéro partage et zéro message. Les trois entrées HTTPS ont chacune refusé l’appel avec la clé publiable seule puis avec un jeton invalide (HTTP 401, code `42501`).

Sur le VPS, le [programme de raccordement](../../../services/dossier/recette/raccorder_vps.py) réutilise la clé API publiable déjà configurée. Il crée deux fichiers privés distincts dans `/etc/clementplane/dossier-prive`, `portal.env` et `worker.env`. Le serveur affiche les deux empreintes SHA-256. L’opérateur enregistre les deux empreintes en une transaction après vérification de leur provenance et de leur usage. Le programme contrôle automatiquement les deux accès par HTTPS et le refus des jetons intervertis. Une relance conserve les mêmes jetons. Aucun service applicatif ne démarre à cette étape.

**Reprendre un essai privé déjà en attente.** Si la clé de l’opérateur qui a servi à la préparation des deux comptes fictifs est perdue, laisser la première session ouverte. Dans une seconde session sur le VPS, créer une clé age réservée à cet essai dans son répertoire privé, sous le nom `liaison.age`. Transmettre sa clé publique à l’opérateur. Celui-ci prépare pour ces deux identités un bloc chiffré contenant leurs identifiants temporaires, leurs UUID et une échéance d’une heure. Le [programme d’activation](../../../services/dossier/recette/activer_comptes.py) reçoit l’identifiant d’essai et ce bloc. Il vérifie les UUID auprès de Supabase Auth, rattache les deux comptes aux mots de passe déjà présents sur le VPS, vérifie les connexions et ferme ses sessions. Il retire sa clé de liaison après succès. Valider ensuite l’invite de la première session pour exécuter le parcours documentaire.

#### Ancien essai de connexion SQL directe

Pour reproduire le contrôle TLS isolé depuis PulseHeberg, utiliser le nom de serveur fourni par le projet Supabase et `sslmode=verify-full` dans `DOSSIER_DSN`. L’extension Compose monte le [certificat public du projet](../../../services/dossier/certificates/supabase-root-2021.crt) en lecture seule pour l’API et le worker. Le certificat téléchargé depuis les [paramètres du projet](https://supabase.com/dashboard/project/hctvkynrgmnxjynbncdi/database/settings) porte le nom « Supabase Root 2021 CA ». Son empreinte SHA-256 X.509 est `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`. Pour une rotation, vérifier le nouveau certificat auprès du projet et fournir son chemin absolu dans `DOSSIER_DB_CA_FILE`. Le fichier doit être lisible par l’UID 10001 des conteneurs.

Dans une base de recette SQL disposant d’un compte temporaire, le contrôle suivant s’exécute depuis le répertoire `services/dossier`, avec les deux chemins de fichiers d’environnement du projet Compose. Il lance le vérificateur seul, sans démarrer le service HTTP ni le worker. Il contrôle l’identité de connexion, les droits documentaires et l’absence de droits directs sur les tables métier et les comptes Auth, en lisant les catalogues PostgreSQL.

```bash
docker compose -f compose.yaml -f compose.supabase.yaml config --quiet
docker compose -f compose.yaml -f compose.supabase.yaml run --build --rm --no-deps api python check_connection.py
```

### Raccordement du site et des invitations

Le 2 décembre, après la recette privée, le contrôle fourni par Vincent sur PulseHeberg a montré un port TCP 443 libre, une API publiée sur `127.0.0.1:8260` et une dernière exécution de la sauvegarde terminée avec succès à 03 h 15 min 12 s (Paris).

**Installation HTTPS en mode fermé.** Depuis la racine du dépôt sous Linux, exécuter `npm ci`, puis `python3 services/dossier/production/kit-https.py /tmp/raccorder-https-clementplane.py`. Le [générateur](../../../services/dossier/production/kit-https.py) compile la page invitée avec les dépôts désactivés et réunit les fichiers publics et les deux configurations. Depuis le PC de l’opérateur, transmettre le fichier ASCII au Python du VPS par l’entrée standard de SSH. Le [lanceur](../../../services/dossier/production/installer-https-ferme.sh) contrôle d’abord le mode fermé des deux services existants et la disponibilité des ports.

Caddy reçoit les connexions HTTPS sur 443 et utilise `/opt/clementplane-recette/certificat-dossiers` pour le certificat et son renouvellement TLS-ALPN-01. Nginx écoute sur `127.0.0.1:18261`, sert les fichiers publics de l’espace invité et transmet les routes documentaires à l’API locale. Le programme vérifie la chaîne de confiance, le nom du certificat et les octets de la page, puis attend HTTP 404 sur le dépôt et la demande de code. Le contrôle final depuis Internet porte sur `https://dossiers.clementplane.fr/dossier-invite.html`. La racine du domaine est volontairement fermée.

Une relance du même fichier reconnaît les conteneurs dédiés grâce à l’empreinte du kit. En cas d’échec, le lanceur retire les conteneurs qu’il vient de créer. Pour suspendre ensuite ce raccordement, vérifier le label `fr.clementplane.https-ferme` puis arrêter `clementplane-dossier-tls` et `clementplane-dossier-web`. Conserver le répertoire du certificat pour la reprise.

**Bascule de la page invitée pour la mise en service.** Préparer le kit depuis la révision retenue, avec les dépendances du projet installées et un nom de sortie neuf. Conserver ce fichier pour le retour arrière.

```bash
python3 services/dossier/production/kit-https.py --bascule-page /tmp/page-invite-clementplane.py
```

Transférer le fichier sur le VPS documentaire. Exécuter `python3 /root/page-invite-clementplane.py --activer-page` pour présenter le formulaire aux destinataires disposant d’une invitation. Le kit démarre un Nginx dédié sur l’écoute locale existante avec l’image et la configuration du serveur d’origine. Caddy conserve le certificat. La bascule contrôle les octets du HTML, du JavaScript, des styles et du logo via HTTPS. La commande de retour est `python3 /root/page-invite-clementplane.py --restaurer-page`. Elle remet en service le Nginx initial et retire le conteneur de la page activée. Utiliser cette commande avant de changer de révision du kit. Les drapeaux du portail, du worker et du site Vercel se règlent séparément. La fermeture des accès aux pièces passe par la désactivation du portail et du worker. Les essais de remise Brevo peuvent être exécutés avant cette bascule.

**Mise en service de l’API et du worker.** Avant l’ouverture, contrôler la remise des messages de recette, les partages actifs, les rappels à échéance et les messages en attente. Préparer l’interface des membres avec les domaines définitifs et vérifier le formulaire invité. Sur le VPS, lancer [le programme de mise en service](../../../services/dossier/production/basculer-services.sh) avec `--activer` à l’ouverture. Il vérifie la configuration, le scanner et les deux connexions à Supabase. Il démarre le portail et vérifie que l’accès anonyme à l’espace membre reçoit HTTP 401, puis démarre le traitement des courriels. Un démarrage incomplet déclenche le retour au mode fermé. La commande `--fermer` rétablit le dépôt fermé (HTTP 404) et coupe le traitement des courriels. L’activation de l’interface Vercel sur le domaine des membres s’effectue séparément.

Le site des formateurs et des OF utilise `https://www.clementplane.fr`. La page invitée et l’API sont servies en HTTPS sur `https://dossiers.clementplane.fr`. Pour cette configuration, préparer les valeurs suivantes dans les environnements ciblés.

| Paramètre | Service | Valeur |
|---|---|---|
| `DOSSIER_WEB_ORIGIN` | API et worker | `https://www.clementplane.fr` |
| `DOSSIER_GUEST_ORIGIN` | API et worker | `https://dossiers.clementplane.fr` |
| `VITE_DOSSIER_API` | Compilation du site et de la page invitée | `https://dossiers.clementplane.fr` |

Le worker envoie le formateur et les membres d’un OF vers le site principal. Le lien d’un invité ouvre la page dédiée sur le domaine des dossiers. En recette sur une origine unique, omettre `DOSSIER_GUEST_ORIGIN` conserve le comportement existant.

Le [modèle Nginx](../../../services/dossier/recette/nginx-guest.conf.template) sert le site invité seul par défaut. Pour la configuration avec membres, rendre ce modèle avec le port de l’API cible (`8260` pour le Compose principal) et installer le [fichier des routes authentifiées](../../../services/dossier/nginx-member-routes.conf) en lecture seule dans `/etc/nginx/dossier-enabled/members.conf` **dans cette instance Nginx**. Utiliser le certificat du domaine et la compilation dédiée à la page invitée. Vérifier la configuration avec `nginx -t` avant le rechargement. Le formulaire de dépôt et la boîte des OF sont servis par le site principal.

Ce raccordement ne modifie aucun drapeau d’activation. Pour retirer les routes membres, retirer le fichier inclus puis valider et recharger Nginx. Pour suspendre aussi les accès invités et les envois, désactiver l’API et le worker selon la procédure de retour arrière.

Le navigateur Clementplane parle en HTTPS à l’API documentaire. Le front Vercel ne transporte pas les octets. Le lien invité arrive sur dossier-invite.html sans initialiser Supabase Auth. Le fragment est retiré de la barre d’adresse. Le service vérifie les utilisateurs auprès de l’Auth de Clementplane et recoupe le session_id en base. L’OF sélectionné doit correspondre à une adhésion active dont le rôle figure dans dossier.managers. Le formateur peut posséder un deuxième rôle OF et reste limité à ses propres dépôts.

PDF passifs lisibles, JPEG et PNG simples. Maximum 5 Mio à l’entrée et après réencodage, 100 pages par PDF, 24 mégapixels par photo, 30 pièces actuelles, 64 Mio par formateur (historique compris), 512 Mio global pour le pilote, 100 partages actifs par formateur. Le PDF accepté conserve ses octets. Le validateur refuse notamment PDF chiffrés, formulaires, pièces jointes, actions et liens interactifs. Pour une pièce refusée, choisir une version PDF simple ou une photo lisible. Les images sont réencodées et leurs métadonnées retirées. Seul un aperçu en image est présenté au navigateur. Les octets déjà reçus peuvent être conservés par le destinataire.

Le projet n’avait aucun bucket. Pour le pilote limité, les fichiers chiffrés sont dans un schéma PostgreSQL privé. Attribution, chiffrement, version courante, historique et mise en file sont atomiques. La limite globale représente 6,25 % de 8 Gio à titre d’ordre de grandeur, hors index, WAL, espace récupérable et snapshots. La base mesurait 309 MB. Le forfait Pro annonce 8 GB de disque inclus et 0,125 USD/GB/mois au-delà sur gp3. La taille exacte allouée, le trafic sortant et la facture agrégée restent à vérifier. Le quota applicatif ne plafonne pas la facture fournisseur. [Tarification Supabase](https://supabase.com/docs/guides/platform/manage-your-usage/disk-size)

ClamAV recommande au moins 3 Gio de RAM sur Linux. Pour héberger API, validateur et antivirus avec marge de rechargement des signatures, enveloppe de 8 Go. Exemple chiffré, VPS-2 8 Go OVHcloud affiché à partir de 7,21 € HT/mois, prix et site exacts à confirmer à la commande. Exploitation, sauvegarde des clés, éventuels dépassements de trafic et quotas Brevo sont distincts. Un hôte UE existant convenablement dimensionné évite l’abonnement supplémentaire. Au 18 novembre, aucun service souscrit. [ClamAV](https://docs.clamav.net/Introduction.html) · [Configurateur OVHcloud](https://www.ovhcloud.com/fr/vps/configurator/)

## Mise en recette puis livraison

1. Choisir une machine de recette UE et une base isolée compatible avec le schéma Clementplane. Ne pas utiliser la branche documentation-demo en échec pour ce sprint. Épingler les images construites et conserver leurs empreintes et inventaires. Déployer un reverse proxy HTTPS devant 127.0.0.1:8260. Accepter POST et OPTIONS, corps JSON de 7 Mio maximum, fixer délais et limitations de débit à l’entrée. Interdire la mise en cache et les journaux de corps, de paramètres et d’Authorization. Le port de scan et la base restent inaccessibles au public. Désactiver les core dumps et exclure tmpfs des sauvegardes.
2. Appliquer uniquement les trois nouvelles migrations dans l’ordre, après comparaison du nom, de l’empreinte et de l’historique. La première crée dossier, son rôle NOLOGIN et les objets privés. La seconde étend la liste des versions CGU/confidentialité acceptées à l’inscription, avec compatibilité des clients en cache. La troisième crée les reçus d’accord propres à l’annexe du dossier. Le rôle PostgreSQL dédié à l’API doit hériter uniquement de dossier_runtime. Activer sslmode=verify-full et lui fournir la chaîne de confiance Supabase. Vérifier par SELECT son absence de privilèges administratifs, d’accès aux tables Auth et d’accès via les rôles Web. Ne jamais fournir un login postgres, BYPASSRLS ou service_role au service. Paramétrer son logging opérateur sans valeurs ni paramètres de requête, examiner les messages d’erreur avec des marqueurs fictifs.
3. Le modèle services/dossier/compose.yaml prévoit API, worker, analyseur privé, clamd et actualisation des signatures. Préparer les volumes Unix accessibles à l’UID 10001 et le répertoire de certificats. Les conteneurs clamd et validator n’ont pas de réseau. Seul l’actualiseur a besoin des serveurs de distribution ClamAV. Restreindre en sortie l’API à Auth et à PostgreSQL, et le worker à PostgreSQL et Brevo. Le test local ne valide pas à lui seul le confinement du système hôte.
4. Fournir des fichiers d’environnement externes au dépôt, droits opérateur seulement. API : DOSSIER_ENABLED, DOSSIER_WEB_ORIGIN, DOSSIER_DSN, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, DOSSIER_HMAC_KEY (aléatoire ≥ 32 octets), DOSSIER_FILE_KEYS (objet JSON identifiant → clé AES de 32 octets en base64), DOSSIER_CURRENT_KEY_ID. Worker : DSN distinct si disponible, DOSSIER_WEB_ORIGIN, DOSSIER_ENABLED, DOSSIER_HMAC_KEY, DOSSIER_MAIL_MODE, BREVO_API_KEY. Le worker ne reçoit pas les clés de fichiers. Le navigateur reçoit uniquement VITE_DOSSIER_ENABLED et VITE_DOSSIER_API (origine HTTPS approuvée). En recette utiliser une origine et un projet isolés. DOSSIER_MAIL_MODE=off par défaut, test et DOSSIER_TEST_MAILBOXES uniquement pour des boîtes autorisées. Le mode live exige une décision de production.
5. Faire un dépôt fictif suivi d’un téléchargement et de plusieurs pages d’aperçu. Examiner le flux en ouvrant un partage OF et un partage invité, puis après changement de rôle, remplacement, révocation et suppression. Vérifier que les journaux des fournisseurs et le cache de la PWA ne contiennent aucun document, note, code ou lien d’accès. Désactiver les aperçus Brevo pour l’expéditeur, vérifier le suivi/réécriture de liens et la conservation des journaux, sans modifier incidemment les autres expéditeurs. Vérifier DKIM et l’expéditeur contact@clementplane.fr.
6. Pour l’ouverture, attester MFA, quotas/coûts, contrats, restauration, recette et revue de sécurité. L’autorisation de fusion/déploiement est distincte de celle d’ouvrir le service. L’API et le front sont fermés par défaut. Le tag final, l’archive et la release sont liés au SHA effectivement validé après ce point.

### Recette privée sur un hôte qui exécute déjà ClamAV

Depuis `services/dossier`, utiliser le projet Compose du moteur existant pour reprendre son volume de sockets. Pour l’hôte de recette, ce projet est `clementplane-antivirus`. Le profil `recette` lance le client de test et PostgreSQL dans un conteneur éphémère sans réseau externe. Les pièces, les identités et les clés de chiffrement sont générées pour le test. Le service de validation et ClamAV communiquent par sockets Unix. L’API liée à la boucle locale peut rester fermée pendant les essais.

Sur cet hôte, fournir à `DOSSIER_API_ENV_FILE` le chemin absolu d’un fichier hors du dépôt contenant `DOSSIER_WEB_ORIGIN=https://recette.example.invalid` et `DOSSIER_ENABLED=0`. Pointer `DOSSIER_WORKER_ENV_FILE` sur un fichier vide hors du dépôt. Le worker reste arrêté. Vérifier que le projet, son volume de sockets et le service `clamd` correspondent à l’installation attendue avant de démarrer les deux services.

```bash
dc=(docker compose -p clementplane-antivirus -f compose.yaml -f compose.recette.yaml)
"${dc[@]}" up -d --build --no-deps validator api
"${dc[@]}" --profile recette build recette
"${dc[@]}" --profile recette run --no-deps --rm recette
```

Le résultat détaille les scénarios terminés et omis. Le témoin EICAR utilise les signatures officielles. Le test supplémentaire avec un PNG marqué est conditionné à une signature de laboratoire distincte. Contrôler aussi que l’API de l’hôte répond 404 à un POST sur `http://127.0.0.1:8260/v1/upload` et que le moteur et le validateur ne publient aucun port.

### Essai HTTPS depuis un téléphone sur le VPS de recette

Utiliser le nom DNS destiné à la recette et un certificat public valide pour ce nom. Le serveur HTTPS sert une copie dédiée de la page invitée. Construire depuis la racine du dépôt, avec une origine identique pour la page, l’API et les liens des courriels. Le répertoire de sortie doit être neuf et réservé à cette page.

```bash
VITE_DOSSIER_ENABLED=true VITE_DOSSIER_API="https://${DOSSIER_GUEST_HOST}" \
  npm exec -- vite build --config services/dossier/recette/vite.guest.config.mjs \
  --outDir "$DOSSIER_GUEST_ROOT"
```

Renseigner le nom d’hôte, l’adresse d’écoute et les chemins absolus du certificat, de sa clé et du répertoire compilé. Pour une configuration manuelle, inclure dans `DOSSIER_HTTPS_EXTRA_LISTEN` une directive `listen [adresse]:443 ssl;` par adresse IPv6 publiée pour cet hôte. Laisser cette variable vide pour un essai sur la seule boucle locale IPv4. Exporter les paramètres `DOSSIER_…` avant d’exécuter le programme de rendu. Celui-ci conserve les variables internes de Nginx. Charger le résultat dans le contexte `http` après validation avec `nginx -t`.

```bash
export DOSSIER_API_PORT="${DOSSIER_API_PORT:-8260}"
python3 services/dossier/recette/rendre_nginx.py > "$DOSSIER_RENDERED_CONF"
```

Le proxy relaie cinq actions invitées vers la boucle locale. Le formulaire de dépôt, les routes du propriétaire et la base restent privés. Vérifier le certificat depuis l’extérieur avant de créer le partage. Utiliser la base de recette isolée, une pièce fictive, le mode de messagerie `test` et une seule adresse autorisée. Fournir au worker son accès Brevo par la configuration privée du serveur. Créer le partage une seule fois, rapprocher l’invitation des journaux de livraison puis demander le code une seule fois depuis la page. En fin de test, révoquer le partage, vérifier le refus d’un nouveau téléchargement, arrêter le worker de recette et retirer l’entrée HTTPS temporaire.

Pour un essai isolé sur le même hôte, le sous-répertoire `services/dossier/recette` contient le projet Compose `guest-trial.compose.yaml`. Sa base temporaire écoute sur la boucle locale de son conteneur. Seule son API est publiée sur la boucle locale du VPS, au port 18260. La base limite les envois à une invitation et un code. Le partage expire en fin de journée à Paris. L’arrêt du conteneur PostgreSQL efface les données du test.

- Construire la page invitée dans `dist` à la racine de cette copie. Exporter `DOSSIER_TRIAL_DIR` vers un nouveau répertoire sous `/run`, `DOSSIER_GUEST_HOST` vers le nom public et `DOSSIER_SCANNER_VOLUME` vers le volume de sockets déjà vérifié. Depuis le sous-répertoire, lancer `python3 settings.py "$DOSSIER_TRIAL_DIR" "$DOSSIER_GUEST_HOST" "$DESTINATAIRE"`. Les fichiers privés sont créés en mode 0600.
- Lancer les services `db` et `api` du projet. La commande `python3 gateway.py certificate` réserve le port 443 pendant trois minutes au maximum pour obtenir le certificat. Vérifier le certificat et arrêter ce conteneur par son nom `clementplane-invite-cert` avant de lancer `python3 gateway.py open`. La passerelle publique cesse de servir au bout d’une heure.
- Une fois la page vérifiée depuis l’extérieur, exécuter `docker compose -f guest-trial.compose.yaml run --rm --no-deps seed` pour faire analyser et chiffrer le PDF fictif. Fournir la clé Brevo privée sur l’entrée standard de `docker compose -f guest-trial.compose.yaml run -T --rm --no-deps worker`, d’abord pour l’invitation puis après la demande de code. Contrôler la remise de chaque envoi dans la boîte autorisée.
- Pour révoquer, exécuter le service opérateur `seed` avec la commande `python /trial/operate.py revoke`. Après contrôle du refus côté invité, arrêter la passerelle `clementplane-invite-https` et le projet de recette avec `docker compose -f guest-trial.compose.yaml down`. Révoquer la clé Brevo temporaire et retirer les fichiers privés du répertoire dédié à l’essai.

## Enveloppe validée pour la recette et le passage en production

Décision de Vincent du 18 novembre 2026. Garder une cible de **8 Go de RAM** pendant le développement et lors de la préparation de production. Les limites documentaires et la capacité disque sont distinctes de la mémoire vive. Ne pas activer d’augmentation automatique payante.

Décision actualisée le 18 novembre 2026. Attendre le contrôle de disponibilité du VPS-2 Linux en France le vendredi 20 novembre. L’option temporaire Discovery d2-8 (48 heures maximum, 5 € TTC tout compris) est suspendue. Le contrôle porte sur le site disponible, le tarif TTC réel sans engagement annuel et, en cas de rupture, les alternatives durables en France dans le budget indicatif de 10 à 12 € TTC/mois. Communiquer le résultat à Vincent pour décision. Aucune commande automatique.

La recette peut se poursuivre en environnement isolé avec des pièces fictives. Un déploiement technique du code en production nécessiterait un accord distinct, les contrôles de livraison et les drapeaux API et interface désactivés. Avant toute ouverture aux utilisateurs, vérifier sur l’hôte choisi le scan, le refus en cas de panne, les droits et les autres points de confidentialité de la matrice. Si le même hôte est retenu pour la production, le réinitialiser après la recette et séparer les données et les secrets des deux environnements.

Avant d’ouvrir en production, mesurer le pic pendant les dépôts concurrents et le rechargement des signatures, vérifier la réception des alertes et présenter le coût mensuel réel. Tout abonnement de production, dépassement du plafond ou augmentation de capacité requiert un accord budgétaire distinct.

[Tarifs OVHcloud](https://www.ovhcloud.com/fr/public-cloud/prices/) · [Facturation IPv4 et stockage](https://blog.ovhcloud.com/fr/posts/public-cloud-pricing-model-update-2026/)

## Surveillance mémoire de la recette

Le serveur de 8 Go doit prévenir l’opérateur avant saturation. Sur le nouvel hôte Linux, Monit mesure toutes les minutes la RAM utilisée sur l’ensemble de la machine, y compris les conteneurs. Sur Debian, sa mesure utilise la mémoire disponible du noyau, cache récupérable compris. Les seuils portent sur la mémoire utilisable détectée au démarrage.

| Seuil atteint | Notification opérateur |
|---|---|
| 70 % sur cinq relevés consécutifs | Préalerte, environ 5,6 Go utilisés sur 8. Comparer la consommation au repos, pendant un dépôt fictif et pendant la mise à jour des signatures. |
| 90 % dès un relevé | Alerte critique, environ 7,2 Go utilisés sur 8. Suspendre les tests de charge et identifier le processus concerné. Vérifier aussi la limite propre à clamd. |
| Trois relevés sous un seuil précédemment franchi | Message de rétablissement pour ce seuil. La préalerte peut rester ouverte après la fin d’une alerte critique. |

Le dispositif s’exécute sur l’hôte. Il fonctionne navigateur fermé et ne lit aucun fichier documentaire. Les messages contiennent la mesure, l’état et l’heure. Monit traite chaque franchissement et met les alertes non transmises en file locale bornée. Un serveur complètement arrêté ne peut pas émettre cette alerte locale. Le dimensionnement reste une décision de l’opérateur.

**Installation sur une machine Debian de recette neuve**

1. Installer les paquets Debian `monit` et `ca-certificates`. Conserver la configuration d’origine avant d’installer le profil dédié. Sur une machine déjà supervisée, intégrer les règles au service existant.
2. Depuis le dépôt, installer `services/dossier/monitoring/monitrc` dans `/etc/monit/monitrc` (root, mode 0600). Créer `/etc/monit/clementplane/` (0700), y copier `services/dossier/monitoring/mail.conf.example` sous le nom `mail.conf` (0600). Renseigner localement le relais Brevo de Clementplane, sa clé SMTP dédiée et la boîte autorisée de l’opérateur. Autoriser le SMTPS sortant vers ce seul relais (port 465). Vérifier l’expéditeur avant l’essai.
3. Exécuter `sudo monit -t`, puis `sudo systemctl enable monit && sudo systemctl restart monit`. Contrôler `systemctl is-active monit` puis `journalctl -t monit`. Aucun port entrant ni tableau de bord public n’est nécessaire.
4. Pour vérifier la réception sur la machine louée, utiliser temporairement un seuil inférieur à sa consommation au repos et une seule boîte de recette autorisée. Relever l’heure du message dans la boîte, rétablir le fichier de référence, relancer le service et contrôler les seuils actifs. Vérifier le démarrage automatique après redémarrage. Supprimer les alertes de test de la file avant de changer de destinataire. Sur le VPS FirstHeberg, l’essai du 21 novembre 2026 a utilisé un processus Monit distinct avec un seuil temporaire de 0 %. Gmail a reçu le message à 12 h 20 min 55 s, heure de Paris. La clé SMTP dédiée affiche une échéance au 21 novembre 2027 et Brevo indique également une expiration après 90 jours d’inactivité.

[Configuration Monit](../../../services/dossier/monitoring/monitrc) · [Manuel Monit](https://mmonit.com/monit/documentation/monit.html)

## Copie indépendante des clés

Vincent a choisi une archive OpenPGP chiffrée dans le Dropbox professionnel et une phrase de passe conservée séparément. Le fichier dont le nom commence par `TEST-recuperation-cles` contient des clés de recette. Il ne peut déchiffrer aucune pièce réelle.

Pour le premier jeu de clés, Vincent dispose d’un outil HTML autonome à ouvrir localement sur son PC. Il génère une clé AES-256 et une clé HMAC indépendante. Son seul fichier de sortie est une archive OpenPGP symétrique nommée `Clementplane-cles-prod-….asc`. L’outil utilise OpenPGP.js 6.3.3 embarqué. Vincent conserve la phrase dans son gestionnaire séparé de Dropbox et dépose l’archive dans le dossier professionnel Clementplane.

Le fichier déchiffré a pour format `clementplane-dossier-cles-v1`. Il contient l’identifiant courant, le dictionnaire des clés AES et la clé HMAC sous les noms attendus par l’application, ainsi que deux témoins de contrôle. À la mise en service initiale, reprendre ces valeurs dans les secrets de l’API et du service d’envoi selon les besoins de chacun. Pour un service qui dispose déjà de clés, sauvegarder les générations effectivement utilisées selon la procédure ci-dessous. L’outil de création initiale ne réalise aucune rotation.

Après la synchronisation, télécharger à nouveau l’archive depuis Dropbox. La vérification locale déchiffre une pièce témoin et contrôle sa signature HMAC. Les seules informations à consigner sont le nom du fichier, son SHA-256, la date et le résultat. Le 21 novembre, le code embarqué a réussi la création et la relecture hors réseau sur clés fictives. Une phrase erronée a échoué. GnuPG a ouvert l’archive et la fonction `unseal` de la candidate a restitué le témoin. Le 21 novembre 2026, Vincent a fourni l’archive chiffrée de remplacement `Clementplane-cles-prod-2026-11-21-e864a481.asc` et son empreinte. Elle a été déposée dans le dossier Clementplane du Dropbox professionnel, puis téléchargée à nouveau. Les 850 octets sont identiques à la source et leur SHA-256 est `3f53f16bbd82b2cc38cc34c946e6dd9041098347b1a0c49e1d6f92897a218dfd`. C’est cette génération qui est réservée à la première mise en service. Vincent a ensuite ouvert cette copie sur son PC. La capture du 21 novembre indique « Récupération vérifiée » pour le jeu `prod-2026-11-21-e864a481`. La clé de chiffrement a déchiffré la pièce témoin et la clé HMAC en a validé la signature. L’empreinte affichée correspond à celle consignée ci-dessus. La phrase de passe reste sous la garde de Vincent.

Lors de la préparation de l’environnement réel :

1. Dans le contexte privé de l’API documentaire, sélectionner uniquement `DOSSIER_CURRENT_KEY_ID`, `DOSSIER_FILE_KEYS` (toutes les générations encore nécessaires) et `DOSSIER_HMAC_KEY`. Exclure les mots de passe SQL, les clés de messagerie et les pièces. Éviter toute commande qui affiche l’environnement dans le terminal.
2. Utiliser GnuPG en chiffrement symétrique AES-256 avec protection d’intégrité et sortie ASCII. Saisir la phrase dans la fenêtre privée de GnuPG. La conserver dans un coffre indépendant accessible à Vincent en cas de perte du VPS. Transférer uniquement le fichier chiffré dans le dossier Dropbox convenu, sous un nom daté propre à la production.
3. Depuis un environnement distinct, récupérer l’archive depuis Dropbox, comparer son SHA-256 puis la déchiffrer en privé. Vérifier l’identifiant courant, la relecture d’une pièce témoin par génération et un résultat HMAC de test, sans consigner de secret. Noter la date, le nom d’archive et le résultat dans le suivi d’exploitation.
4. Refaire cette copie après une rotation. Garder la génération précédente tant qu’une sauvegarde restaurable l’utilise. Lors d’une reprise de la base, appliquer la procédure de révocation et de purge ci-dessous avant la réouverture.

## Exploitation et retour arrière

- Surveiller uniquement des compteurs de refus, erreurs, files, latence, occupation disque, mémoire et âge des signatures. Alerter sur arrêt du worker, retard de maintenance, envois en sending/unknown, 503 répétés, seuils 70/90 % et dernier succès de sauvegarde. Un rejet d’envoi définitif doit être visible à l’opérateur. Un 429 est réessayé avec délai croissant. Après un délai réseau ambigu ou un crash, rapprocher l’identifiant technique chez Brevo avant tout renvoi. Retenter via un nouveau partage ou le renvoi contrôlé du partage actif. « Accepté » signifie prise en charge par Brevo.
- Le worker fonctionne hors navigateur. Le rappel J−30 est éligible jusqu’à J−8, le rappel J−7 jusqu’à J−1. Un délai manqué avant la saisie de la date n’est jamais créé rétroactivement. La date, la version et les droits sont relus avant traitement. Une date expirée coupe le partage seulement s’il s’agit de la date de fin d’accès.
- Choisir une clé de chiffrement distincte de la clé HMAC. Pour une rotation AES, ajouter d’abord une nouvelle clé, la désigner pour les nouveaux dépôts puis rechiffrer les anciennes lignes dans une opération contrôlée avant de retirer une clé. Garder les clés des sauvegardes encore restaurables dans un coffre distinct. En cas de compromission, fermer l’API et le worker, révoquer sessions/invitations, examiner les événements minimaux et activer la procédure d’incident.
- Une révocation ou une expiration bloque la prochaine requête, y compris avec un ticket invité existant. Aucun lien de téléchargement n’est émis. Une réponse déjà en cours, un aperçu déjà rendu ou une copie téléchargée ne peut pas être repris.
- Retour arrière : fermer d’abord API et worker et désactiver le front. Préserver la base, les clés et l’état de purge. Ne pas supprimer le schéma en rollback. Une restauration doit se faire à l’écart du trafic et des envois. Réappliquer les suppressions survenues depuis le point restauré, invalider toutes les sessions et partages restaurés, vider/réconcilier les envois, rejouer les purges, puis vérifier avant exposition. Si les suppressions intermédiaires ne sont pas réconciliables, garder le dossier restauré hors ligne et ne pas réintroduire ses pièces.

Le conteneur antivirus attend les bases officielles main, daily et bytecode. La disponibilité d’un fichier de signatures n’établit pas à elle seule son chargement : vérifier le journal de démarrage, la version effective, l’âge < 48 h et un fichier témoin inoffensif reconnu. L’inactivité d’un scanner ou une base trop ancienne ferme le dépôt et le rendu PDF. Le moteur de test local a chargé la base daily officielle 28187 et une signature de test pour une image PNG fictive ; main/bytecode n’ont pas été qualifiées localement. Les clauses de consentement à l’inscription doivent être livrées au plus tard avec le frontend qui les utilise.

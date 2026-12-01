# Retour au pilotage · Dossier professionnel

**Sprint non clôturé.** La V1.8.0 candidate est sur la PR #29 en brouillon. La production observée reste la V1.7.0. La clarification de Vincent réserve toute intégration ou modification des pièces au formateur propriétaire. Le rôle de l’OF est limité à la consultation et au téléchargement de la sélection partagée.

## Essai privé sur le projet en service · 1er décembre 2026

Vincent a autorisé le raccordement privé de PulseHeberg. Les trois fonctions documentaires sont installées. En l’absence d’empreintes autorisées, les six appels de contrôle ont été refusés. Le compte SQL reste désactivé. L’enregistrement des empreintes du VPS et le parcours avec des comptes fictifs restent à vérifier. [Exploitation](OPERATIONS.md#raccordement-retenu-pour-la-recette-privée)

## Sauvegarde documentaire dédiée · 1er décembre 2026

Supabase a répondu dans le ticket SU-576933 qu’une restauration physique ne permet ni l’extraction d’une ligne seule ni le blocage des appels sortants avant le démarrage. Vincent a demandé de poursuivre avec une sauvegarde dédiée. L’export quotidien chiffré est installé à Marseille, avec une conservation configurée de sept jours. La première archive réelle a été relue sur le PC de Vincent. Le PDF témoin récupéré a l’empreinte de l’original. Le dépôt, le partage et la révocation ont réussi sur la base isolée via les opérations documentaires. La prochaine étape est l’essai privé depuis le VPS vers le projet hébergé. Le compte SQL documentaire est désactivé. Le contrôle de ses droits effectifs a identifié un accès hérité à l’extension réseau des agendas et des missions avant toute activation. [Résultat de la restauration](ACCEPTANCE.md#sauvegarde-dédiée-et-récupération-hors-ligne--1er-décembre-2026) [Mode opératoire](OPERATIONS.md#sauvegarde-dédiée-des-pièces-et-récupération-hors-ligne)

## Contrôle du 1er décembre 2026 à 8 h

Le contrôle s’est terminé à 8 h 38 (Paris). Supabase présente le point du **30 novembre à 23 h 39 min 10 s** comme `COMPLETED` dans le [tableau des sauvegardes restaurables](https://supabase.com/dashboard/project/hctvkynrgmnxjynbncdi/database/backups/restore-to-new-project). Ce point est postérieur au dépôt de la pièce fictive à 14 h 02. La restauration logique précédente avait restitué le PDF à l’identique. La relecture depuis cette sauvegarde physique reste à effectuer.

Le formulaire Supabase chiffre la copie complète dans la même région à **10,18 USD par mois** (9,68 USD de calcul et 0,50 USD de disque). Aucun projet de restauration n’a été créé lors du contrôle. La base source exécute trois tâches qui émettent des appels HTTP chaque minute pour Google Agenda, Microsoft 365 et les réponses aux missions. Les journaux montrent que chacune s’est exécutée sept fois entre 23 h 36 inclus et 23 h 43 exclu, autour du point de sauvegarde (heure de Paris).

La [documentation Supabase](https://supabase.com/docs/guides/platform/clone-project) indique que les tâches planifiées peuvent repartir dès le démarrage de la copie physique, sans option pour les suspendre avant la restauration. Avant de créer la copie, obtenir un moyen d’isoler les appels sortants dès le démarrage ou de récupérer uniquement la ligne témoin de ce point avec l’assistance de Supabase. Une fois la cible isolée, relire la pièce selon la [procédure de vérification](OPERATIONS.md) et comparer son empreinte au PDF d’origine.

## Situation au 30 novembre 2026

Le VPS retenu pour l’ouverture est le Classic-8 de PulseHeberg à Marseille. Les [essais de téléchargement, révocation, antivirus, restauration et dépôts concurrents](ACCEPTANCE.md) sont validés sur cette machine. Vincent Macor a adopté pour ALTER PREVENTION [l’annexe destinée aux formateurs](ANNEXE_DOSSIER_PROFESSIONNEL.md) le 30 novembre. Vincent a validé le parcours invité sur `dossiers.clementplane.fr` avec le certificat public, l’aperçu et le téléchargement d’une pièce fictive, puis un refus d’accès après révocation. La recette temporaire a été fermée. Gmail a confirmé la réception de l’invitation et du code envoyés depuis ce VPS le 30 novembre à 12 h 30 (heure de Paris). Monit est actif sur PulseHeberg et Gmail a reçu le test du relais d’alertes à 13 h 18 (heure de Paris). Les seuils ont été vérifiés en recette isolée. À 14 h 03, la base en service contenait les trois migrations et un PDF témoin chiffré, relu à l’identique. La fonctionnalité reste fermée aux formateurs. Une copie logique a restitué le PDF à l’identique en base isolée. Le contrôle de la sauvegarde automatique postérieure au dépôt est prévu le 1er décembre à 8 h (heure de Paris). Le raccordement du site et de l’espace invité est préparé sur la branche de développement. La vérification sur la configuration finale reste à effectuer avant l’ouverture. Les résultats FirstHeberg ci-dessous se rapportent aux essais précédents.

Le 30 novembre à 19 h 30 (Paris), le rôle de service documentaire a été créé et vérifié dans Supabase avec la connexion désactivée. Le certificat public du projet et le contrôle de connexion sont préparés pour le VPS. Le même soir, depuis le VPS PulseHeberg, Vincent a établi une connexion directe en IPv6 sur le port PostgreSQL 5432. OpenSSL a négocié TLS 1.3, renvoyé `Verification: OK` et confirmé le nom `db.hctvkynrgmnxjynbncdi.supabase.co` avec le certificat d’autorité fourni par Supabase. L’essai s’est arrêté avant l’authentification PostgreSQL. Le raccordement de l’application avec ses identifiants définitifs reste à vérifier. [Configuration de la connexion](OPERATIONS.md#connexion-de-lapi-documentaire-à-supabase)

## Préparation du passage en production · 21 novembre 2026

Le [projet d’annexe destiné au formateur](ANNEXE_DOSSIER_PROFESSIONNEL.md) est rédigé. Les [points à valider pour son adoption](LEGAL_REVIEW.md) portent notamment sur l’accord de FirstHeberg, les conditions applicables des prestataires et la preuve d’acceptation des comptes existants. Le contrôle en lecture seule de Supabase a retrouvé les dépendances des deux migrations. Leurs empreintes, l’ordre de livraison et les contrôles sur l’environnement final sont consignés dans la [préparation opérationnelle](OPERATIONS.md). Le 21 novembre, Vincent a ouvert sur son poste la copie des clés récupérée depuis Dropbox. L’outil a déchiffré la pièce témoin et validé sa signature HMAC. L’empreinte affichée correspond à celle de l’archive conservée.

## Partage vérifié sur le VPS FirstHeberg · 21 novembre 2026

Le test exécuté par Vincent a réuni Chromium, les comptes fictifs du formateur et de l’organisme, et le validateur antivirus du VPS. Le fichier reçu était identique à celui téléchargé par le formateur. Dès la révocation, une nouvelle tentative de téléchargement dans l’onglet de l’organisme a reçu HTTP 404. L’environnement temporaire a été supprimé.

Le 21 novembre à 17 h 38, le service Clementplane a envoyé une invitation fictive à la seule boîte autorisée. Après le chargement du pixel et l’ouverture du lien direct, la fiche du contact et le journal Brevo indiquaient uniquement l’envoi et la livraison au contrôle de 17 h 44. La clé de test a été désactivée. L’annexe de sous-traitance demandée à FirstHeberg reste attendue. [Preuve et périmètre du test](ACCEPTANCE.md)

## Confidentialité et récupération du 21 novembre 2026

Vincent a choisi un suivi Brevo limité aux contacts consentants et une archive de clés chiffrée dans son Dropbox professionnel, avec la phrase de passe conservée séparément. Les deux réglages Brevo ont été enregistrés puis relus. Le consentement de la boîte d’essai était non renseigné. À 12 h 38 min 05 s, heure de Paris, Gmail a reçu l’unique essai envoyé par l’éditeur de modèles. Le HTML d’origine contenait un lien direct vers l’accueil et aucune image. Dans le MIME reçu, le lien passe par le domaine de redirection Brevo et une image distante a été ajoutée. Cela ne permet pas de conclure à une mesure individuelle ni de valider l’envoi du worker, qui utilise l’API et transmet explicitement le refus de suivi. Le modèle de recette est inactif.

Une archive OpenPGP de clés fictives a été récupérée depuis le dossier Clementplane du Dropbox professionnel. Son empreinte correspondait à l’original. La mauvaise phrase a été refusée. La bonne a permis de relire deux PDF chiffrés avec deux générations de clés et de vérifier la clé HMAC. Le même jour, la première archive de clés de production retenue pour l’ouverture a été sauvegardée dans le Dropbox professionnel. Après téléchargement, son empreinte et son contenu chiffré correspondaient à l’original. [Référence de l’archive](OPERATIONS.md)

Le partage formateur vers un OF a réussi dans Chromium sur la branche candidate. Le téléchargement a été refusé dès la révocation dans l’onglet déjà ouvert. [Exécution sur comptes fictifs](https://github.com/Macor77/clementplane/actions/runs/44901114884/job/136837017553)

## Point du 21 novembre 2026

Vincent a ouvert et téléchargé le PDF reçu sur son téléphone en 5G après l’envoi depuis FirstHeberg. Sur la candidate, deux comptes fictifs authentifiés ont ensuite permis de vérifier le partage vers un OF et la perte d’accès immédiate à la révocation. Une restauration en base isolée a restitué la pièce à l’identique avec une clé récupérée séparément. Supabase affiche sept sauvegardes physiques. La plus récente précède la migration du dossier.

La surveillance mémoire tourne sur le VPS avec le démarrage automatique activé. Gmail a reçu l’unique alerte de test émise par Monit depuis le VPS via Brevo à 12 h 20 min 55 s, heure de Paris.

Avant l’ouverture, vérifier le parcours sur la configuration hébergée retenue, la garde hors VPS des clés et le comportement du suivi dans un e-mail Brevo après décision sur le réglage du compte. Le serveur de messagerie de FirstHeberg a rejeté la demande d’accord de sous-traitance du 21 novembre pour destinataire inconnu. Le même jour à 11 h 33, heure de Paris, Gmail a confirmé un nouvel envoi à l’adresse de contact général. La prise en charge par l’hébergeur reste à confirmer. [Résultats de recette](ACCEPTANCE.md)

## Point du 20 novembre 2026

Le VPS FirstHeberg accueille l’API documentaire privée, le validateur et l’antivirus. La recette des dépôts fictifs est passée sur cet hôte. Le parcours navigateur a ensuite réussi sur une instance Supabase Auth isolée avec trois comptes fictifs. Le propriétaire a retrouvé et téléchargé sa pièce. Le deuxième formateur a vu son dossier vide. L’administrateur a dû valider son second facteur pour accéder au dossier. La réception des courriels et des alertes de supervision sur l’infrastructure cible reste à vérifier. [Résultats des deux recettes](ACCEPTANCE.md)

Le 20 novembre, les deux messages de test Brevo ont été reçus dans Gmail. Le lien et le code reçus ont servi à vérifier le téléchargement et la révocation dans la recette privée. Le prochain contrôle de messagerie porte sur l’envoi automatique depuis le worker du VPS et l’ouverture du lien HTTPS depuis un appareil externe. Avant ouverture, attester la sauvegarde de la base et des clés, la réception des alertes mémoire et les réglages de confidentialité du prestataire de messagerie. Le contrôle npm de la candidate ne signale plus d’alerte élevée. [Constats de mise en service](ACCEPTANCE.md)

## Point du 18 novembre 2026

Le prochain travail utile est la recette hébergée sur données fictives, avec MFA, cycle de sauvegarde et vérification Brevo. Vincent a retenu un hôte de recette OVHcloud de 8 Go en France et demandé une alerte mémoire. Le configurateur du VPS-2 ne proposait aucun site français le 18 novembre. Vincent a décidé d’attendre le point de stock du vendredi 20 novembre. La location temporaire de 48 heures est suspendue. Un contrôle ponctuel avec compte rendu privé est programmé, sans commande. Garder 8 Go comme référence en développement et en production. Le suivi mémoire est préparé sur la branche. Tout abonnement de production ou dépassement demande un nouvel accord. L’activation et la réception sur la boîte de l’opérateur restent à vérifier sur la machine livrée. Les trois rôles documentaires retenus à titre conservatoire correspondent aux libellés existants Propriétaire, Administrateur et Dirigeant. Toute extension de cette lecture demande un arbitrage. L’alerte de chaîne de construction et les garanties fournisseurs restent ouvertes.

Aucun message général prévu. Aucun tag ni release finale pour cette candidate. Ne pas reprendre la production sur un simple feu vert budgétaire. Le suivi Outlook, les missions et les statistiques restent gérés dans leurs sprints respectifs.

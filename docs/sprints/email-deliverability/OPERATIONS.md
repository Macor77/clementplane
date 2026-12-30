# Préparation de mise en service

L’état effectif de la migration, des fonctions et de l’activation est consigné dans [DEPLOYMENT.md](DEPLOYMENT.md). Les constats ci-dessous décrivent l’audit réalisé avant la bascule ; ils ne remplacent pas ce journal de mise en service.

## Audit initial du 30 décembre 2026, avant bascule

Branche de départ main `775349c8e1c4b8868075ec8e22df81a0050a5c16`. Développement séparé de la refonte du site #65. Aucun changement de production n’avait été effectué au moment de cet audit initial.

Audit Supabase en lecture seule : projet `hctvkynrgmnxjynbncdi` actif et sain, PostgreSQL 17 ; send-transactional-email v48, notify-mission-response v24, notify-mission-change-response v21, submit-public-contact v22, send-feature-announcement v28, brevo-webhook v25, billing-access-notify v2. Les contenus des sept fonctions et de leurs dépendances relatives ont été comparés exactement aux sources pré-sprint `775349c8e1c4b8868075ec8e22df81a0050a5c16` : ils correspondent. Aucun ne contient encore la nouvelle garde. Les paramètres `verify_jwt` correspondent au dépôt ; aucune de ces sept fonctions ne possède de configuration Deno ou d’import map dédiée.

Constats de préparation, sans exécution de migration, modification de secret ni envoi :

- La migration `20261230160000_email_deliverability.sql`, le schéma `email_delivery_private` et les sept RPC publics du sprint sont absents. Les colonnes et contraintes de `email_logs`, `is_platform_admin()` et les quatre RPC existants des workers sont compatibles avec les sources préparées.
- `email_logs` possède la RLS et n’accorde aucun accès direct à `anon` ou `authenticated`. Les RPC des workers sont réservés au rôle de service. Le contrôle administrateur consulte `platform_admins`, également fermé aux accès directs. Les vérifications Supabase sécurité, performance et santé sont terminées : aucun incident critique retourné, avec des avertissements existants ; cela ne vaut pas validation du futur schéma non installé.
- L’historique comporte 131 migrations locales et 132 distantes : 28 noms identiques ont des versions différentes. Trois migrations sont exclusivement distantes (scheduler Google et deux lots du pilote facturation) ; `tutorial_analytics` et `email_deliverability` sont exclusivement locales. Appliquer le seul lot e-mails explicitement relu, sans réexécuter les migrations historiques ni ajouter `operations/billing/032_reminder_review.sql` au pilote.
- Les crons `clementplane-mission-responses` et `clementplane-billing-access-notices` sont actifs chaque minute. Le déploiement des fonctions reste donc une opération sur des services utilisés.
- Les outils de cet audit ne permettent pas de lister les secrets Edge : leur présence et leur configuration restent non attestées. La sauvegarde disponible, Brevo/DNS, la réception réelle et l’organisation de la purge restent à vérifier séparément.

Journaux des 30 derniers jours : 64 messages marqués delivered et un blocked, toutes catégories confondues dans email_logs. Ces chiffres ne couvrent pas les messages non journalisés, le SMTP Auth ou le service documentaire. Ils ne démontrent ni arrivée en boîte principale ni lecture.

## Circuits et couverture

| Circuit | Nouveau contrôle | Déploiement |
|---|---|---|
| Messages de mission et partage via send-transactional-email | Réservation, quota, suppression, historique | Edge + migration |
| Réponses de mission et revalidation | Même garde essential | Deux workers Edge |
| Avis de compte facturation | Journal stable par avis puis garde essential | billing-access-notify + module partagé |
| Contact public vers l’équipe | Garde essential si journal disponible | submit-public-contact |
| Nouveautés | Garde news et expéditeur dédié | send-feature-announcement |
| Factures / relances | Flux distincts réservés ; relances du banc isolé seulement | Aucun transport réel ajouté au pilote |
| Authentification Supabase par SMTP | Circuit prestataire distinct | Vérifier SPF/DKIM/DMARC et suppressions Brevo |
| Partages documentaires et alertes VPS | Service distinct, essentiel | Inventaire opérateur restant, non couvert par ces compteurs |

## Ordre de bascule à valider

1. Relire le diff, vérifier historique des migrations et sauvegarde ; le lot `20261230160000_email_deliverability.sql` a été appliqué sous la version distante indiquée dans [DEPLOYMENT.md](DEPLOYMENT.md). Ne pas le réappliquer sous son horodatage local. Jamais de db push global.
2. Confirmer explicitement que `EMAIL_DELIVERY_GUARDS_ENABLED` est absent/faux, puis déployer les sept fonctions concernées et leurs modules partagés, webhook compris. Le flag est commun au projet : le code ne propose pas d’activation indépendante par fonction. Vérifier version, fichiers et authentification ; ne déclencher aucun envoi pour un contrôle de disponibilité.
3. Configurer les expéditeurs `EMAIL_NEWS_SENDER` (et l’expéditeur facturation lors du raccordement de son transport réel) seulement après vérification des noms effectivement attendus dans le code. Domaines prévus actualites.clementplane.fr et factures.clementplane.fr. Reprendre les valeurs DNS exactes données par Brevo, sans inventer sélecteur DKIM, SPF ou clé.
4. Confirmer SPF/DKIM/DMARC, alignement, webhooks avec secret en en-tête, quotas/IP et suppression chez Brevo. Les sous-domaines ne rendent pas indépendants la réputation du domaine principal, le compte ou une IP partagée.
5. Valider d’abord dans un environnement isolé avec garde active : acceptation, remise, erreur définitive, répétition du webhook, notification essentielle pendant pause relances et erreur réseau. Les contrôles de transport réel utilisent uniquement des boîtes explicitement autorisées. Une recette exécutée avec le flag faux ne valide pas les nouvelles protections.
6. Après validation de tous les déploiements, activer le flag commun lors d’une bascule coordonnée ; `news`, `billing` et `billing_reminders` restent en pause initialement. Une modification de secret est prise en compte sans redéploiement. Vérifier chaque service et effectuer la recette de production autorisée avant d’annoncer un flux protégé ; les réglages admin n’attestent pas à eux seuls cette activation.
7. Ouvrir les flux nécessaires et ajuster leurs plafonds aux volumes observés. Contrôler journal, alertes et erreurs de clients anciens. La relance réelle exige son propre transport autorisé, hors pilote actuel.

## Incident et retour arrière

Pause ciblée des relances/nouveautés depuis l’administration ; ne pas couper les messages essentiels pour un problème de facturation. Une tentative réservée, acceptée ou incertaine n’est jamais rejouée automatiquement. Rapprocher avec les événements Brevo avant une nouvelle action ; un résultat HTTP 429 est également consommé par la garde, il ne justifie pas un nouvel envoi aveugle.

Si la garde fonctionne mal : privilégier un correctif compatible et suspendre les flux non essentiels. Avant tout retour à une fonction précédente ou au flag commun faux, interrompre effectivement les sollicitations de ces flux au point d’entrée : arrêter les actions manuelles, traitements et campagnes concernés. Une pause SQL seule ne protège plus un envoi qui repasse par l’ancien transport. Un repli du frontend seul n’annule ni la migration ni l’activation des fonctions.

Le retour aux sources pré-sprint retire les nouvelles protections des fonctions restaurées ; le flag faux les retire de l’ensemble des sept fonctions. Ce repli exige une décision opérateur explicite, une surveillance renforcée et le rapprochement des messages en cours avec Brevo. Conserver les tables, suppressions et journaux ; ne pas supprimer la migration ni les événements pour « débloquer » un envoi. Réactiver seulement après déploiement complet de la version corrigée et nouvelle vérification du flag commun. Les payloads de retour arrière conservent les paramètres JWT constatés en production et n’incluent aucun secret.

## Rétention et revue des blocages

Responsable opérationnel : **Vincent, administrateur Clementplane**. La politique existante fixe les journaux techniques d’e-mails à douze mois maximum et prévoit une revue manuelle trimestrielle tant que les purges longues ne sont pas automatisées. Prochaine revue : **31 mars 2027**. Cette date n’autorise pas à dépasser douze mois : relever l’âge des journaux avant la bascule et avancer l’intervention si une échéance survient avant la revue.

La fonction service-only `purge_email_delivery_history()` supprime les `email_logs` âgés de plus de douze mois ; les tentatives et événements associés suivent leurs clés étrangères en cascade. Elle purge aussi `control_history` au-delà de douze mois. Elle ne touche ni l’historique métier ni les suppressions anti-abus. La migration ne l’exécute pas et ne crée aucun cron. Avant une exécution, relever les comptes arrivés à échéance et rapprocher les anciennes tentatives incertaines avec le fournisseur ; après exécution, consigner date, opérateur, comptes supprimés et contrôle des cascades. Ne pas recopier adresses, corps, jetons ou réponses brutes dans le compte rendu. En cas d’échec, conserver le constat et reprogrammer l’intervention sans la considérer comme accomplie.

Les suppressions contiennent uniquement `recipient_email`, `scope`, `reason`, `created_at`. Réexaminer leur besoin lors des demandes de droits, d’une rectification d’adresse, d’une fermeture du compte et à la revue périodique :

- Pour `hard_bounce` ou `invalid`, vérifier la correction de l’adresse ou de sa délivrabilité avant toute levée ciblée. Une nouvelle adresse ne débloque pas automatiquement l’ancienne. Supprimer une entrée devenue inutile seulement après examen de son périmètre et des autres blocages éventuels.
- Pour `spam` ou `unsubscribed`, ne jamais lever sur simple ancienneté, purge des journaux ou fermeture de compte. Exiger une demande explicite du titulaire, vérifiée par le circuit existant d’exercice des droits, puis rapprocher la préférence `feature_news_preferences`, les blocages Clementplane et ceux de Brevo. Un désabonnement Nouveautés ne doit pas être transformé en réabonnement par une intervention technique.
- La levée se fait par intervention privilégiée de l’opérateur, aucune commande de déblocage n’est offerte dans l’écran admin. Tracer sobrement le motif, l’auteur, la date et le périmètre de l’intervention dans le suivi restreint de la demande. Préserver une donnée d’opposition encore nécessaire ; ne pas exporter une liste générale de destinataires.

Le cycle de douze mois s’applique à l’historique technique, pas à une expiration automatique de la liste de blocage. Cette dernière ne doit servir qu’à éviter les envois concernés et rester limitée aux données dont la conservation est justifiée. Une restauration doit réappliquer les effacements et oppositions intervenus après la sauvegarde avant toute reprise d’envoi. Aucune purge, levée de blocage ou restauration n’est exécutée par l’ajout de ces consignes.

## Sources primaires consultées

- https://developers.brevo.com/docs/transactional-webhooks : événement, identifiant message, dates UTC, identifiant du webhook différent de celui de l’événement.
- https://support.google.com/mail/answer/81126 : authentification des domaines, alignement et réputation. Objectif plaintes <0,1 %, éviter 0,3 % ; le taux interne basé sur webhooks n’est pas le taux Gmail Postmaster.
- https://supabase.com/docs/guides/functions/secrets : secrets de production du projet, pris en compte par les fonctions sans redéploiement.

La validation DNS et des contrats prestataires reste une opération réelle distincte du test logiciel.

Intégration des publications du site #65 et #67 jusqu’à main `3c6c3cee596997bb2976554a1db05a1fc2c24102` : code, documentation et contrôles conservés. [PR #66](https://github.com/Macor77/clementplane/pull/66) pour le diff et les vérifications CI. Aucun tag de production e-mails créé.

# Journal de mise en service — 30 décembre 2026

**V1.10.0 publiée, protections activées et archive vérifiée. Test essentiel remis au destinataire autorisé. Exploitation non clôturée : DNS Nouveautés notamment en attente d’accès IONOS.**

## Base et fonctions serveur

Projet Supabase `hctvkynrgmnxjynbncdi`. Sauvegarde physique du 29 décembre 2026 à 22:39:05 UTC présente ; aucun essai de restauration pendant la bascule. Les objets Storage ne font pas partie de cette sauvegarde.

Migration source `20261230160000_email_deliverability.sql` appliquée avec succès sous la version distante **`20261230161454`**. Ne pas rejouer le fichier sous son horodatage local. Aucun `db push` global ni migration du simulateur de facturation appliqué au pilote.

| Fonction | Avant | Après | JWT passerelle |
|---|---:|---:|---|
| send-transactional-email | 48 | 49 | requis |
| send-feature-announcement | 28 | 29 | requis |
| notify-mission-response | 24 | 25 | contrôle applicatif existant |
| notify-mission-change-response | 21 | 22 | contrôle applicatif existant |
| submit-public-contact | 22 | 23 | requis |
| brevo-webhook | 25 | 26 | secret de webhook existant |
| billing-access-notify | 2 | 3 | contrôle applicatif existant |

Les sept fonctions sont `ACTIVE`. Sources et dépendances comparées exactement au code PR #66 `db23af5b513f6912ee5431f5ae881ccbb37bf53e` ; paramètres JWT préservés. Payloads de retour arrière préparés depuis les sources précédentes réellement déployées, sans exécution du repli.

Après l’actualisation de configuration globale, l’inventaire a indiqué les révisions 50/30/26/23/24/27/4 dans l’ordre du tableau, avec les mêmes empreintes de sources, points d’entrée et dates de modification. Il ne s’agissait pas d’une différence de code constatée. Le contrôle final du Reply-To ci-dessous porte ensuite `send-feature-announcement` à la révision 31.

Contrôle indépendant à 16:18:29 UTC : cinq tables privées RLS, aucun privilège de schéma/table/colonne pour anon/authenticated ; cinq RPC réservées au service, deux RPC administrateur avec contrôle is_platform_admin et search_path vide. Aucun droit EXECUTE pour PUBLIC/anon. Les deux nouveaux avertissements authenticated SECURITY DEFINER correspondent aux deux RPC administrateur ; cinq informations RLS sans policy correspondent aux tables volontairement fermées. Aucun incident critique. Aucune entrée d’e-mail créée ou envoyée depuis la migration lors de ce contrôle.

Contrôles SQL : essential ouvert (1 000/h, 10 000/j), news/billing/billing_reminders en pause (100/h, 1 000/j). Aucun événement ni tentative au contrôle initial.

## Activation et recette

Avant déploiement, EMAIL_DELIVERY_GUARDS_ENABLED, EMAIL_NEWS_SENDER et SENDER_EMAIL étaient absents de l’inventaire des secrets. Aucune valeur secrète lue. Les réglages SQL seuls n’attestent pas l’activation. Le flag commun **EMAIL_DELIVERY_GUARDS_ENABLED=true** a été enregistré dans Supabase le **30 décembre à 16:40:51 UTC (17:40:51 Paris)**, après réussite des trois contrôles CI et publication du frontend testé. Les autres paramètres sont restés absents ; news, billing et billing_reminders restent en pause.

Le premier clic de bascule avait été refusé par l’approbation automatique alors que la CI était en cours. Aucun flag n’avait été enregistré et aucun message n’avait été envoyé. L’activation a été reprise uniquement après succès des contrôles, vérification du même arbre Git en production et relecture de la notice publiée. Aucun contournement du refus.

Essai unique autorisé par Vincent vers **contact@clementplane.fr**, via le formulaire public, expéditeur Clementplane contact@clementplane.fr. Contenu entièrement synthétique, marqueur CP53-20261230-PUBLIC-01 ; aucun CC/BCC, accusé au demandeur ou autre destinataire. Demande support `b0741c2e-63bc-403e-82b5-66d1801091fe`, journal `7aefbf96-98df-4582-be55-3b67528fb927`.

| Événement réel | Horodatage UTC |
|---|---|
| reserved, flux essential | 16:41:20.250293 |
| accepted, fournisseur Brevo | 16:41:21.033749 |
| delivered, retour webhook | 16:41:22 |

Statut final relu : delivered, outcome accepted, aucune erreur. Cette preuve atteste une remise annoncée par le fournisseur, pas la boîte principale ni une lecture humaine. Le formulaire n’a pas été répété : chaque demande a un contenu distinct et ne constitue pas un test de déduplication. Les scénarios de doublon, suppression, incertitude et pause ciblée restent validés dans les bancs isolés.

La demande synthétique a été classée `closed` à 16:43:08 UTC par une mise à jour opérateur limitée à son ID, son marqueur, son adresse, sa source publique et son statut initial. Une seule ligne modifiée ; note explicite de recette, aucun nouvel e-mail, aucune suppression et aucune attribution à une session utilisateur. Le contrôle final retrouve une seule tentative et exactement un événement reserved, accepted et delivered ; les trois flux non essentiels restent en pause.

Rétention avant recette : 443 journaux, plus ancien du 19 août 2026 à 08:45:05 UTC, première échéance à douze mois le 19 août 2027 ; aucun journal hors durée. La revue opérateur du 31 mars 2027 précède cette échéance. Aucune purge exécutée.

## Interface et contrôles

Publication initiale : PR #66 fusionnée au commit `7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`. Son arbre `6284b35e79d88491d64ecb1b632904c44f83dbf1` est strictement identique au head testé `8d382d445a11ef4977a28b8ba393845bbf6612fa`. Vercel production `dpl_FpNSm8nviQnmuWWRRvG54rmmk9Wj` READY, alias app.clementplane.fr, www.clementplane.fr et clementplane.fr attachés. Notice de confidentialité actualisée relue sur le domaine public dans le navigateur.

Contrôle HTTP de cette publication initiale : réponse 200, bundle servi `appEntry-DI22PzRX.js`, version `1.10.0` et précisions de confidentialité présentes. La version affichée dérive de ce package ; le parcours connecté de réglages est contrôlé en CI, sans prétendre une nouvelle connexion à un compte réel pendant cette recette.

Contrôles du head exact : Quality `52792152277`, Facturation `52792152227`, Android `52792152419` réussis. Le contrôle de version a été corrigé pour lire package.json en conservant une comparaison exacte. Le premier essai Chrome virtuel avait dépassé trente secondes au retour à l’agenda ; la reprise du seul job a réussi l’intégralité du parcours. Aucun test affaibli. Cette intermittence reste à surveiller ; aucun appareil Android physique revendiqué.

## Domaines et périmètre restant

Brevo a confirmé l’authentification de clementplane.fr et l’expéditeur contact@clementplane.fr. actualites.clementplane.fr est préparé dans l’assistant Brevo, sans authentification attestée : connexion IONOS déclinée. Aucun enregistrement DNS, expéditeur Nouveautés ni campagne activé. Domaines et transport de facturation restent distincts du pilote actuel.

La livraison V1.10.0 conserve les publications éditoriales précédentes. Le tag et l’archive validés portent sur le commit final `60853e8af120b9e9703bdd1f03fff7e7ed43557e`, détaillé ci-dessous. Le présent complément documentaire après tag ne change pas le code applicatif et ne déplace pas cette référence de livraison.

## Dernier correctif du flux Nouveautés fermé

La revue finale a identifié qu’un futur From sur actualites.clementplane.fr ferait répondre vers une adresse du sous-domaine sans boîte attestée. Le payload serveur fixe désormais `replyTo` à Clementplane, contact@clementplane.fr ; aucune entrée client ne peut le remplacer. Une seule ligne métier ajoutée, sans modifier la garde commune, les droits ou les autres fonctions.

Quatre scénarios envoi/test avec garde active/inactive exécutent le handler et inspectent le corps transmis au fetch simulé : From dédié en mode actif, réponse au domaine principal dans les deux modes, destinataire unique, aucune copie et réservation/finalisation conformes. 33 tests ciblés réussis, lint et diff valides. Aucun e-mail supplémentaire envoyé.

Fonction `send-feature-announcement` déployée en **v31**, ACTIVE, JWT requis, à **16:49:37.754 UTC**. Empreinte du bundle : `86b5228b79434b3ba29d361e65e77fc1b6ad082804e34e6439334a96e5e855c6`. Le flux reste en pause, sans expéditeur dédié configuré. La recette réelle de ce flux attend son authentification DNS et un expéditeur validé ; le test essentiel précédent ne la remplace pas.

## Publication finale et archive vérifiée

Commit final **`60853e8af120b9e9703bdd1f03fff7e7ed43557e`**, arbre **`8bf40fa172830bbf884540006cf556ef30bfa79f`**. Il inclut le complément Reply-To ci-dessus et le dossier de livraison. [Quality 52795927032](https://github.com/Macor77/clementplane/actions/runs/52795927032) : **succès sur ce commit exact**, 525 tests Vitest dans 76 fichiers et 134 parcours navigateur. Les CI Android/facturation antérieures restent applicables à leurs périmètres inchangés ; elles ne sont pas revendiquées comme relancées sur ce commit final.

Vercel final **`dpl_9BKwLeQDm19AFvv7uB2dnnYgWXpg`** : **READY** sur `60853e8`, avec les alias `app.clementplane.fr`, `www.clementplane.fr` et `clementplane.fr` attachés. Le contrôle final sur `app.clementplane.fr` renvoie HTTP 200 et sert le même script **`app-CLChTdDA.js`** que le déploiement vérifié. Les preuves de la première publication restent ci-dessus comme historique ; aucune nouvelle session utilisateur réelle n’est revendiquée.

La [release v1.10.0](https://github.com/Macor77/clementplane/releases/tag/v1.10.0) est publique, non brouillon, publiée le **30 décembre 2026 à 16:57:27 UTC (17:57:27 à Paris)**. Tag et cible de release : `60853e8af120b9e9703bdd1f03fff7e7ed43557e`.

| Pièce / contrôle | Preuve vérifiée |
|---|---|
| ZIP | `Clementplane_v1.10.0_Sources.zip`, 23 263 510 octets, 1 325 fichiers |
| SHA-256 | `43a7e32425a5fe7ff3f31b0ca1c53155898c7f1a7eb64a390bb8fb479ee2c4e0` |
| Fichier de contrôle | `.sha256`, 99 octets |
| Workflow | [Release 52796937463 / job 163424344507](https://github.com/Macor77/clementplane/actions/runs/52796937463/job/163424344507), succès |
| Vérification des pièces téléchargées | `ZIP: OK`, test ZIP terminé, `SOURCE_COMMIT` égal au commit exact de livraison |

Le présent ajout de preuves est **strictement documentaire après tag**. Il ne modifie aucun code et ne doit entraîner aucun déplacement de `v1.10.0`, référence immuable sur `60853e8`. L’archive est validée ; **l’exploitation reste non clôturée**, notamment pour le DNS Nouveautés, les circuits SMTP Auth/documentaire distincts et les limites déjà décrites. Aucun envoi additionnel lié à l’archivage.

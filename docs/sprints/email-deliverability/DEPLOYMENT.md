# Journal de mise en service — 30 décembre 2026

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

Contrôle indépendant à 16:18:29 UTC : cinq tables privées RLS, aucun privilège de schéma/table/colonne pour anon/authenticated ; cinq RPC réservées au service, deux RPC administrateur avec contrôle is_platform_admin et search_path vide. Aucun droit EXECUTE pour PUBLIC/anon. Les deux nouveaux avertissements authenticated SECURITY DEFINER correspondent aux deux RPC administrateur ; cinq informations RLS sans policy correspondent aux tables volontairement fermées. Aucun incident critique. Aucune entrée d’e-mail créée ou envoyée depuis la migration lors de ce contrôle.

Contrôles SQL : essential ouvert (1 000/h, 10 000/j), news/billing/billing_reminders en pause (100/h, 1 000/j). Aucun événement ni tentative au contrôle initial.

## Activation et recette

Avant déploiement, EMAIL_DELIVERY_GUARDS_ENABLED, EMAIL_NEWS_SENDER et SENDER_EMAIL étaient absents de l’inventaire des secrets. Aucune valeur secrète lue. Les gardes restent inactives jusqu’à la bascule explicite du flag commun ; les réglages SQL seuls n’attestent pas leur activation.

Essais autorisés par Vincent uniquement vers contact@clementplane.fr, non exécutés à ce stade. Le contact public permet une notification synthétique vers cette seule adresse. Vérifier réservation, acceptation fournisseur et retour delivered : le succès visuel ne prouve pas l’envoi. Ne pas répéter ce formulaire pour tester la déduplication, chaque demande ayant un contenu distinct.

## Domaines et périmètre restant

Brevo a confirmé l’authentification de clementplane.fr et l’expéditeur contact@clementplane.fr. actualites.clementplane.fr est préparé dans l’assistant Brevo, sans authentification attestée : connexion IONOS déclinée. Aucun enregistrement DNS, expéditeur Nouveautés ni campagne activé. Domaines et transport de facturation restent distincts du pilote actuel.

CI db23af5b entièrement réussie : Quality 52784345296, Facturation 52784345261, Android 52784345274. La candidate V1.10.0 et l’intégration des ajouts éditoriaux de main doivent être publiées et vérifiées séparément.

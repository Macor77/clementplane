# Préparation de mise en service

## État vérifié le 30 décembre 2026

Branche de départ main `775349c8e1c4b8868075ec8e22df81a0050a5c16`. Développement séparé de la refonte du site #65. Aucun changement de production effectué dans ce sprint.

Inventaire Supabase en lecture seule : projet clementplane actif ; send-transactional-email v48, notify-mission-response v24, notify-mission-change-response v21, submit-public-contact v22, send-feature-announcement v28, brevo-webhook v25, billing-access-notify v2. Cet inventaire prouve présence/version, pas équivalence source ni configuration des secrets.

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

1. Relire le diff, vérifier historique des migrations et sauvegarde ; appliquer uniquement `20261230160000_email_deliverability.sql` après comparaison à la base cible. Jamais de db push global.
2. Déployer les fonctions concernées et modules partagés avec `EMAIL_DELIVERY_GUARDS_ENABLED` absent/faux. Vérifier version et authentification ; ne déclencher aucun envoi pour un contrôle de disponibilité.
3. Configurer les expéditeurs `EMAIL_NEWS_SENDER` (et l’expéditeur facturation lors du raccordement de son transport réel) seulement après vérification des noms effectivement attendus dans le code. Domaines prévus actualites.clementplane.fr et factures.clementplane.fr. Reprendre les valeurs DNS exactes données par Brevo, sans inventer sélecteur DKIM, SPF ou clé.
4. Confirmer SPF/DKIM/DMARC, alignement, webhooks avec secret en en-tête, quotas/IP et suppression chez Brevo. Les sous-domaines ne rendent pas indépendants la réputation du domaine principal, le compte ou une IP partagée.
5. Réaliser une recette avec boîtes explicitement autorisées : acceptation, remise, erreur définitive, répétition du webhook, notification essentielle pendant pause relances, erreur réseau. Aucun envoi vers des utilisateurs pour ce test.
6. Activer les gardes par fonction après validation ; news et facturation restent en pause initialement. Les réglages admin n’attestent pas l’activation des fonctions. Vérifier réellement chaque service avant d’annoncer un flux protégé.
7. Ouvrir les flux nécessaires et ajuster leurs plafonds aux volumes observés. Contrôler journal, alertes et erreurs de clients anciens. La relance réelle exige son propre transport autorisé, hors pilote actuel.

## Incident et retour arrière

Pause ciblée des relances/nouveautés depuis l’administration ; ne pas couper les messages essentiels pour un problème de facturation. Une tentative réservée, acceptée ou incertaine n’est jamais rejouée automatiquement. Rapprocher avec les événements Brevo avant une nouvelle action ; un résultat HTTP 429 est également consommé par la garde, il ne justifie pas un nouvel envoi aveugle.

Si la garde fonctionne mal : suspendre d’abord les flux non essentiels. Un retour à la fonction précédente ou au drapeau faux retire les nouvelles protections : décision opérateur explicite, surveillance renforcée et contrôle des messages en cours. Conserver tables et journaux. Ne pas supprimer la migration ni les événements pour « débloquer » un envoi.

## Sources primaires consultées

- https://developers.brevo.com/docs/transactional-webhooks : événement, identifiant message, dates UTC, identifiant du webhook différent de celui de l’événement.
- https://support.google.com/mail/answer/81126 : authentification des domaines, alignement et réputation. Objectif plaintes <0,1 %, éviter 0,3 % ; le taux interne basé sur webhooks n’est pas le taux Gmail Postmaster.

La validation DNS et des contrats prestataires reste une opération réelle distincte du test logiciel.

Intégration des publications du site #65 et #67 jusqu’à main `3c6c3cee596997bb2976554a1db05a1fc2c24102` : code, documentation et contrôles conservés. [PR #66](https://github.com/Macor77/clementplane/pull/66) pour le diff et les vérifications CI. Aucun tag de production e-mails créé.

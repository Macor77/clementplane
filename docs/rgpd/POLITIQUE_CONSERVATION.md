# Politique de conservation — Clementplane

Version : 29/08/2026. Principe : aucune donnée n’est conservée sans finalité active ou justification légale/documentée.

| Catégorie | Durée cible/maximale | Sortie |
|---|---:|---|
| Empreintes anti-abus formulaire public | 24 h | suppression automatique opportuniste |
| Erreurs techniques `client_error` | 6 mois | purge/anonymisation |
| Événements produit | 12 mois | purge/anonymisation |
| Logs techniques d’e-mails | 12 mois | purge ; conserver séparément l’historique métier nécessaire |
| Support clôturé | 3 ans après clôture | suppression/anonymisation sauf litige/obligation |
| Support ouvert | durée du traitement | revue des dossiers anciens |
| Preuves d’acceptation CGU/information | durée du compte puis durée nécessaire à la preuve/défense des droits | archivage limité puis suppression |
| Compte utilisateur | durée de la relation | suppression/dissociation selon règles métier |
| Fiche formateur non revendiquée | tant qu’un OF a un besoin professionnel légitime / prévention de doublon | minimisation, suppression ou anonymisation quand plus nécessaire |
| Missions / relations OF-formateur | durée opérationnelle puis historique professionnel justifié | suppression/anonymisation selon obligations et défense des droits |

Les purges longues (6/12 mois, 3 ans) doivent être automatisées après stabilisation du mécanisme de planification en production. Une revue manuelle trimestrielle est requise tant que l’automatisation n’est pas en place.

## Fiabilité des e-mails — précisions du 30 décembre 2026

La durée existante de douze mois s’applique aux journaux d’e-mails, à leurs tentatives et événements techniques, ainsi qu’à l’historique des réglages de délivrabilité. La fonction de maintenance `purge_email_delivery_history()` supprime les journaux âgés de plus de douze mois et leur historique associé en cascade, puis les changements de réglages de plus de douze mois. Elle ne purge ni les données métier ni la liste des blocages. Sa présence ne signifie pas qu’une planification ou une exécution a eu lieu.

La liste de blocage a une finalité distincte : éviter de réutiliser une adresse invalide ou de solliciter un destinataire opposé aux messages concernés. Elle contient uniquement l’adresse normalisée, le périmètre, le motif et la date. La conservation reste limitée au besoin justifié ; elle est réexaminée lors d’une demande de droits, d’une correction d’adresse, de la fermeture du compte et de la revue périodique. Aucune réutilisation pour constituer une liste de prospection.

- Rebond définitif ou adresse invalide : levée ciblée après vérification de la correction par l’opérateur. Corriger l’adresse de contact n’autorise pas à réutiliser automatiquement l’ancienne adresse ; son blocage est réexaminé séparément.
- Opposition, désabonnement ou signalement d’abus : aucune expiration ou réactivation automatique. Une levée exige une demande explicite du titulaire, vérifiée et tracée, et le rapprochement des préférences Clementplane et du blocage prestataire. La purge des journaux ou la fermeture du compte n’effacent pas par défaut la seule donnée encore nécessaire pour respecter l’opposition.

Opérateur : **Vincent, administrateur Clementplane**. Prochaine revue manuelle : **31 mars 2027**, puis trimestrielle tant que la purge n’est pas automatisée. Cette revue ne prolonge pas le maximum de douze mois : contrôler l’âge des journaux et avancer l’intervention si une échéance survient avant la revue. Les résultats d’exécution sont consignés avec date, périmètre et comptes agrégés, sans recopier les adresses. Modalités dans [OPERATIONS.md](../sprints/email-deliverability/OPERATIONS.md).

## Missions personnelles — v0.21.1
Les missions personnelles suivent le besoin professionnel et la vie du compte. Une annulation conserve le dossier privé et son horodatage ; elle ne constitue pas un effacement. La suppression du compte supprime ces missions via `owner_user_id` (cascade Auth), même lorsque la fiche formateur reste référencée par des OF. Les demandes individuelles sont traitées par la procédure d’exercice des droits. Aucun nouveau traitement Brevo, traceur ou sous-traitant.

V1.2 ouverte le 14 octobre 2026 : états OAuth 10 minutes, nettoyés par le worker ; secrets chiffrés supprimés à la déconnexion ; identifiant du compte/calendrier et correspondances techniques conservés jusqu'à suppression du compte Clementplane pour éviter une duplication lors d'une reconnexion. Les copies Google ne sont pas effacées automatiquement ; expliquer au titulaire comment les supprimer dans Google. Consigne : aucun corps OAuth/événement dans les journaux applicatifs ni archives. Cela ne prouve pas l’absence de collecte de paramètres par l’hébergeur ; qualification amont encore ouverte.


## V1.2.3 — 22 octobre 2026

File technique mission_response_outbox : réponses en attente jusqu'au traitement ; états terminaux sent/failed/uncertain supprimés après 30 jours par le worker. Commentaire supprimé de la file dès sent ; suppression de relation en cascade. Journaux email_logs soumis à la durée existante. Une interruption de planification retarde la purge et appelle une vérification opérateur.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Microsoft (non activé) : state valable 10 minutes, supprimé à consommation/nouvelle tentative/déconnexion et nettoyé par le worker actif. Jeton effacé à la déconnexion ; identité/calendrier/mappings conservés pour reprise jusqu’à suppression du compte. Les copies Outlook restent chez le titulaire. Aucun secret dans export/journal/archive.

## V1.3 — Bilans, 12 novembre 2026
Bilans partagés et privés conservés pendant la vie du compte pour son historique professionnel. Suppression en cascade du compte Auth, de la mission source ou de la fiche formateur. Désaffectation et annulation ne valent pas effacement. Aucun archivage comptable ni obligation BPF promise. Pas de copie dans Google/Microsoft/Brevo. Les champs libres doivent rester minimaux et sans identités d’apprenants.

## V1.7.0 — Objectifs personnels, 17 novembre 2026

Les objectifs mensuels sont conservés pendant la vie du compte comme préférence de suivi personnel. Chaque objectif peut être supprimé dans l’interface ; suppression en cascade du compte Auth. Aucun archivage comptable imposé ni copie externe. La conservation des autres bilans et dépenses reste inchangée.

## V1.8.0 candidate · dossier professionnel

| Donnée | Durée, déclencheur et sortie |
|---|---|
| Accord du déposant sur l’annexe | Identifiant du compte, empreinte du texte et horodatage serveur. Chaque reçu est conservé pendant la vie du compte et supprimé avec celui-ci. |
| Pièce courante, informations et note | Tant que le compte et le document sont conservés par le formateur. Un document expiré reste accessible aux seuls destinataires d’un partage actif. |
| Versions remplacées | Propriétaire uniquement. Purge automatique après 30 jours à compter du remplacement, sous supervision du worker. |
| Suppression d’une pièce ou du compte Auth | Suppression transactionnelle en base active, historique et relations compris. Les téléchargements déjà réalisés par les OF relèvent de leur propre conservation. |
| Dépôt en échec ou interrompu | Aucun dépôt persistant en attente. Mémoire et répertoire temporaire d’analyse éphémère, libérés à la fin du traitement ou au redémarrage. Aucun dump des processus. |
| Partages | Durée choisie, puis traces nominatives du partage pendant 30 jours maximum après retrait/expiration avant purge. |
| Codes, sessions et compteurs | Code 10 minutes, session 20 minutes, compteurs périmés purgés après deux jours. Jamais de code/ticket en clair en base. |
| Journal de partage/consultation/téléchargement | 180 jours dans la base active, supprimé plus tôt à la suppression du compte. L’événement constate une opération technique et ne démontre pas la lecture par une personne. |
| File et statuts des e-mails | 30 jours maximum, supprimés plus tôt pour les pièces ou comptes effacés. Envois ambigus à rapprocher avant renvoi. Règles Brevo à vérifier séparément. |
| Sauvegardes | Cible de rotation 7 jours avec le plan Pro constaté. Le VPS de Marseille produit une archive quotidienne chiffrée des pièces et métadonnées avec une conservation configurée de sept jours. Le 1er décembre, la première archive a restitué le PDF témoin à l’identique. La première échéance automatique est le 2 décembre à 03 h 15, heure de Paris. Les éventuelles sauvegardes de l’hébergeur suivent la durée annoncée dans l’annexe. Restauration en environnement fermé, invalidation des sessions et réapplication des effacements avant exploitation. |

Exécution et contrôles détaillés dans [le dossier de livraison](../sprints/v1.8.0/OPERATIONS.md).

## Préférences de navigation du formateur · V1.9.0

La vue, les filtres, le repli et le témoin local du parcours restent dans le stockage du navigateur jusqu’à modification ou effacement. Le masquage du bandeau est lié à la session de l’onglet. Le témoin de présentation du parcours dans Supabase Auth suit la vie du compte. Les compteurs sont calculés à partir des sources métier qui ont leurs propres durées de conservation.

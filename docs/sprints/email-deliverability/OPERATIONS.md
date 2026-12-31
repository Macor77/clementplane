# Exploitation et mise en service — état au 31 décembre 2026

**Clôturé — configuration, recette et correctif Communications V1.11.1 validés.** Le domaine Nouveautés et son expéditeur sont validés ; la recette réelle a été remise et retrouvée dans la boîte autorisée. [Preuves détaillées](DEPLOYMENT.md) et [bilan de clôture](CLOSURE.md).

## Configuration et conduite actuelle

- `EMAIL_DELIVERY_GUARDS_ENABLED=true` reste actif. `EMAIL_NEWS_SENDER` a été enregistré le 31 décembre à 11:04:50 UTC et désigne `nouveautes@actualites.clementplane.fr`, vérifié par Brevo.
- `actualites.clementplane.fr` est authentifié : code TXT et deux CNAME DKIM ajoutés chez IONOS, DMARC existant hérité et reconnu ; autres enregistrements conservés.
- `essential` reste ouvert ; `news`, `billing` et `billing_reminders` sont en pause, plafonds inchangés. Le flux Nouveautés a été ouvert uniquement pour la recette autorisée, puis remis en pause. Le transport réel des factures et relances demeure hors du pilote et n’est pas ouvert par cette clôture. Aucune campagne n’a été envoyée.
- Avant un futur envoi autorisé, vérifier la cible effective et le résultat serveur ; pour les incertitudes, rapprocher Brevo avant toute nouvelle tentative.
- La recette du 31 décembre a produit une tentative et une remise, avec SPF/DKIM/DMARC réussis et Reply-To `contact@clementplane.fr`. Elle ne vaut pas autorisation de campagne.

## Couverture des circuits essentiels

Le SMTP Auth est confirmé actif dans Supabase : relais `smtp-relay.brevo.com`, port 587, nom Clementplane, expéditeur `contact@clementplane.fr`. Lecture ciblée des seuls paramètres non secrets ; aucun mot de passe ou clé lu. Le documentaire conserve son circuit séparé : les preuves d’invitation, code et alerte Monit du 2 décembre restent applicables ([recette V1.8.0](../v1.8.0/ACCEPTANCE.md)). Le relevé du 31 décembre compte deux messages `accepted`, deux `cancelled`, aucun en attente, en cours d’envoi ou incertain. Aucun nouveau contrôle SSH/Monit ni nouvelle recette documentaire ne sont revendiqués.

Cette vérification complète l’inventaire d’exploitation. Elle ne rattache pas artificiellement ces services aux compteurs Edge et ne requiert pas de refaire une recette documentaire déjà prouvée.

## Conduite de Communications après correctif

Les défauts observés le 31 décembre sont corrigés en V1.11.1 : la confirmation du test exige exactement un message accepté, sans échec ni résultat incertain, et précise « accepté par le prestataire ». Échec et incertitude ont des retours distincts. Le compteur ne conserve que la sélection courante ; l’envoi reste désactivé sans sélection, pendant le calcul ou en cas d’échec de ce calcul. Le groupe de choix des populations utilise un fieldset et une legend, avec des noms accessibles individuels. Ces corrections du critère 8 sont validées par la recette simulée et le contrôle de production décrits dans DEPLOYMENT.md. La réception réelle reste attestée séparément par le journal serveur, le webhook et les métadonnées de réception ; le toast ne constitue pas une preuve de livraison.

## Archivage et suivi

Tag, release et ZIP V1.11.1 sont publiés et vérifiés ; références exactes dans DEPLOYMENT.md. V1.10.0 reste immuable sur `60853e8af120b9e9703bdd1f03fff7e7ed43557e`. Ce complément de clôture est documentaire, après le tag. Il ne modifie aucun code applicatif ni dépendance ; le commit applicatif V1.11.1 référencé dans DEPLOYMENT.md reste la cible de la release et du tag. Aucun tag publié ne doit être déplacé et aucun marqueur de publication ne doit être repris pour ce seul complément. Les consignes d’incident et de conservation ci-dessous restent applicables ; revue par Vincent le 31 mars 2027, sans purge exécutée à ce jour.

## Historique et consignes de mise en service du 30 décembre 2026

Les mentions de DNS non validé, expéditeur absent et exploitation non clôturée décrivent l’état au 30 décembre. La configuration courante ci-dessus les remplace ; les mesures de reprise et de conservation restent inchangées.

La livraison technique est réalisée, l’exploitation reste non clôturée. La migration et les sept fonctions sont déployées ; `EMAIL_DELIVERY_GUARDS_ENABLED=true` a été enregistré le 30 décembre 2026 à 16:40:51 UTC (17:40:51 à Paris), après les trois CI du head `8d382d445a11ef4977a28b8ba393845bbf6612fa` réussies. Le premier essai avait été refusé par le contrôle automatique d’approbation avant leur fin ; aucun flag enregistré, envoi ni contournement pendant ce refus.

Un seul test autorisé vers `contact@clementplane.fr`, journal `7aefbf96-98df-4582-be55-3b67528fb927`, flux essential : réservé à 16:41:20.250 UTC, accepté à 16:41:21.033 UTC, `delivered` à 16:41:22 UTC, erreur NULL. Aucun autre test ni campagne déclenché. Les trois flux `news`, `billing` et `billing_reminders` restent en pause, plafonds inchangés. Le statut technique ne prouve ni lecture humaine ni arrivée en boîte principale.

PR #66 fusionnée sur main `7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`, arbre identique au head testé. Vercel `dpl_FpNSm8nviQnmuWWRRvG54rmmk9Wj` est READY, les trois domaines officiels sont attachés et la notice publiée a été relue. Les preuves effectives font foi dans [DEPLOYMENT.md](DEPLOYMENT.md). L’audit initial ci-dessous reste conservé comme historique avant bascule, pas comme description de l’état actuel.

### Audit initial du 30 décembre 2026, avant bascule

Branche de départ main `775349c8e1c4b8868075ec8e22df81a0050a5c16`. Développement séparé de la refonte du site #65. Aucun changement de production n’avait été effectué au moment de cet audit initial.

Audit Supabase en lecture seule : projet `hctvkynrgmnxjynbncdi` actif et sain, PostgreSQL 17 ; send-transactional-email v48, notify-mission-response v24, notify-mission-change-response v21, submit-public-contact v22, send-feature-announcement v28, brevo-webhook v25, billing-access-notify v2. Les contenus des sept fonctions et de leurs dépendances relatives ont été comparés exactement aux sources pré-sprint `775349c8e1c4b8868075ec8e22df81a0050a5c16` : ils correspondent. Aucun ne contient encore la nouvelle garde. Les paramètres `verify_jwt` correspondent au dépôt ; aucune de ces sept fonctions ne possède de configuration Deno ou d’import map dédiée.

Constats de préparation, sans exécution de migration, modification de secret ni envoi :

- La migration `20261230160000_email_deliverability.sql`, le schéma `email_delivery_private` et les sept RPC publics du sprint sont absents. Les colonnes et contraintes de `email_logs`, `is_platform_admin()` et les quatre RPC existants des workers sont compatibles avec les sources préparées.
- `email_logs` possède la RLS et n’accorde aucun accès direct à `anon` ou `authenticated`. Les RPC des workers sont réservés au rôle de service. Le contrôle administrateur consulte `platform_admins`, également fermé aux accès directs. Les vérifications Supabase sécurité, performance et santé sont terminées : aucun incident critique retourné, avec des avertissements existants ; cela ne vaut pas validation du futur schéma non installé.
- L’historique comporte 131 migrations locales et 132 distantes : 28 noms identiques ont des versions différentes. Trois migrations sont exclusivement distantes (scheduler Google et deux lots du pilote facturation) ; `tutorial_analytics` et `email_deliverability` sont exclusivement locales. Appliquer le seul lot e-mails explicitement relu, sans réexécuter les migrations historiques ni ajouter `operations/billing/032_reminder_review.sql` au pilote.
- Les crons `clementplane-mission-responses` et `clementplane-billing-access-notices` sont actifs chaque minute. Le déploiement des fonctions reste donc une opération sur des services utilisés.
- Les outils de cet audit ne permettent pas de lister les secrets Edge : leur présence et leur configuration restent non attestées. La sauvegarde disponible, Brevo/DNS, la réception réelle et l’organisation de la purge restent à vérifier séparément.

Journaux des 30 derniers jours : 64 messages marqués delivered et un blocked, toutes catégories confondues dans email_logs. Ces chiffres ne couvrent pas les messages non journalisés, le SMTP Auth ou le service documentaire. Ils ne démontrent ni arrivée en boîte principale ni lecture.

### Circuits et couverture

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

### Bascule réalisée et suites

1. La migration source `20261230160000_email_deliverability.sql` a été appliquée seule sous la version distante `20261230161454`, après comparaison à la base cible et contrôle de la sauvegarde. Ne pas la réappliquer sous son horodatage local. Aucun db push global.
2. Les sept fonctions et leurs modules partagés ont été déployés et comparés aux sources, avec leurs paramètres d’authentification conservés. Le flag commun a ensuite été activé après les CI et la recette unique ci-dessus a vérifié réservation, acceptation fournisseur et retour `delivered` sur le circuit contact essentiel. Les autres circuits raccordés utilisent la même garde ; aucun nouvel envoi réel n’a été déclenché pour les tester séparément.
3. Le domaine principal et l’expéditeur `contact@clementplane.fr` sont validés dans Brevo. `actualites.clementplane.fr` reste préparé mais son authentification DNS n’est pas attestée après la connexion IONOS déclinée. `EMAIL_NEWS_SENDER` n’a pas été configuré ; conserver `news` en pause. Reprendre uniquement les valeurs DNS exactes données par Brevo lors de la reprise autorisée, sans inventer sélecteur DKIM, SPF ou clé.
4. Ne pas déduire une indépendance de réputation du seul usage de sous-domaines : domaine principal, compte ou IP peuvent rester partagés. Les contrôles SMTP Auth, partages documentaires et alertes VPS restent distincts des compteurs et de la recette de ce sprint.
5. Factures et relances restent en pause ; leur transport réel et l’identité serveur de l’expéditeur sont hors du pilote actuel. Ne pas ouvrir ces flux sur la seule existence des cartes de contrôle.
6. Pour toute évolution ultérieure, revalider en environnement isolé acceptation, remise, erreur définitive, répétition du webhook, notification essentielle pendant pause relances et erreur réseau. Tout nouveau test de transport réel nécessite une boîte et un périmètre autorisés ; le test unique de cette livraison ne doit pas être rejoué par automatisme.

### Incident et retour arrière

Pour les Nouveautés, le Reply-To reste fixé côté serveur à contact@clementplane.fr, indépendamment du futur From actualites.clementplane.fr. Avant ouverture : authentifier le sous-domaine, vérifier l’expéditeur exact, renseigner EMAIL_NEWS_SENDER, puis faire une recette autorisée de ce flux avec contrôle de remise et du Reply-To. La recette essentielle du 30 décembre ne valide pas cette ouverture.

Pause ciblée des relances/nouveautés depuis l’administration ; ne pas couper les messages essentiels pour un problème de facturation. Une tentative réservée, acceptée ou incertaine n’est jamais rejouée automatiquement. Rapprocher avec les événements Brevo avant une nouvelle action ; un résultat HTTP 429 est également consommé par la garde, il ne justifie pas un nouvel envoi aveugle.

Si la garde fonctionne mal : privilégier un correctif compatible et suspendre les flux non essentiels. Avant tout retour à une fonction précédente ou au flag commun faux, interrompre effectivement les sollicitations de ces flux au point d’entrée : arrêter les actions manuelles, traitements et campagnes concernés. Une pause SQL seule ne protège plus un envoi qui repasse par l’ancien transport. Un repli du frontend seul n’annule ni la migration ni l’activation des fonctions.

Le retour aux sources pré-sprint retire les nouvelles protections des fonctions restaurées ; le flag faux les retire de l’ensemble des sept fonctions. Ce repli exige une décision opérateur explicite, une surveillance renforcée et le rapprochement des messages en cours avec Brevo. Conserver les tables, suppressions et journaux ; ne pas supprimer la migration ni les événements pour « débloquer » un envoi. Réactiver seulement après déploiement complet de la version corrigée et nouvelle vérification du flag commun. Les payloads de retour arrière conservent les paramètres JWT constatés en production et n’incluent aucun secret.

### Rétention et revue des blocages

Responsable opérationnel : **Vincent, administrateur Clementplane**. La politique existante fixe les journaux techniques d’e-mails à douze mois maximum et prévoit une revue manuelle trimestrielle tant que les purges longues ne sont pas automatisées. Prochaine revue : **31 mars 2027**. Le contrôle préalable porte sur 443 journaux : plus ancien le 19 août 2026 à 08:45:05 UTC, première échéance à douze mois le 19 août 2027, aucun élément au-delà de douze mois. La revue est donc adaptée à ce relevé ; avancer l’intervention si de nouveaux constats font apparaître une échéance antérieure. Le relevé n’est pas une exécution de purge.

La fonction service-only `purge_email_delivery_history()` supprime les `email_logs` âgés de plus de douze mois ; les tentatives et événements associés suivent leurs clés étrangères en cascade. Elle purge aussi `control_history` au-delà de douze mois. Elle ne touche ni l’historique métier ni les suppressions anti-abus. La migration ne l’exécute pas et ne crée aucun cron. Avant une exécution, relever les comptes arrivés à échéance et rapprocher les anciennes tentatives incertaines avec le fournisseur ; après exécution, consigner date, opérateur, comptes supprimés et contrôle des cascades. Ne pas recopier adresses, corps, jetons ou réponses brutes dans le compte rendu. En cas d’échec, conserver le constat et reprogrammer l’intervention sans la considérer comme accomplie.

Les suppressions contiennent uniquement `recipient_email`, `scope`, `reason`, `created_at`. Réexaminer leur besoin lors des demandes de droits, d’une rectification d’adresse, d’une fermeture du compte et à la revue périodique :

- Pour `hard_bounce` ou `invalid`, vérifier la correction de l’adresse ou de sa délivrabilité avant toute levée ciblée. Une nouvelle adresse ne débloque pas automatiquement l’ancienne. Supprimer une entrée devenue inutile seulement après examen de son périmètre et des autres blocages éventuels.
- Pour `spam` ou `unsubscribed`, ne jamais lever sur simple ancienneté, purge des journaux ou fermeture de compte. Exiger une demande explicite du titulaire, vérifiée par le circuit existant d’exercice des droits, puis rapprocher la préférence `feature_news_preferences`, les blocages Clementplane et ceux de Brevo. Un désabonnement Nouveautés ne doit pas être transformé en réabonnement par une intervention technique.
- La levée se fait par intervention privilégiée de l’opérateur, aucune commande de déblocage n’est offerte dans l’écran admin. Tracer sobrement le motif, l’auteur, la date et le périmètre de l’intervention dans le suivi restreint de la demande. Préserver une donnée d’opposition encore nécessaire ; ne pas exporter une liste générale de destinataires.

Le cycle de douze mois s’applique à l’historique technique, pas à une expiration automatique de la liste de blocage. Cette dernière ne doit servir qu’à éviter les envois concernés et rester limitée aux données dont la conservation est justifiée. Une restauration doit réappliquer les effacements et oppositions intervenus après la sauvegarde avant toute reprise d’envoi. Aucune purge, levée de blocage ou restauration n’est exécutée par l’ajout de ces consignes.

### Sources primaires consultées

- https://developers.brevo.com/docs/transactional-webhooks : événement, identifiant message, dates UTC, identifiant du webhook différent de celui de l’événement.
- https://support.google.com/mail/answer/81126 : authentification des domaines, alignement et réputation. Objectif plaintes <0,1 %, éviter 0,3 % ; le taux interne basé sur webhooks n’est pas le taux Gmail Postmaster.
- https://supabase.com/docs/guides/functions/secrets : secrets de production du projet, pris en compte par les fonctions sans redéploiement.

La validation DNS et des contrats prestataires reste une opération réelle distincte du test logiciel.

Les ajouts du site jusqu’à main `f8fbf0ce` ont été intégrés sans perte ; la PR #66 est fusionnée. Quality 52792152277 et Facturation 52792152227 sont réussis. Android 52792152419 est réussi après un timeout initial Chrome au retour Agenda, puis une seule relance ciblée complète sans changement de code ; conserver cet incident dans le bilan.

Correction documentaire : l’archivage a été vérifié et publié le 30 décembre à 16:57:27 UTC, workflow Release 52796937463, sur le commit exact `60853e8`. La mention antérieure d’une archive encore à produire était périmée ; les preuves sont conservées dans [CLOSURE.md](CLOSURE.md).

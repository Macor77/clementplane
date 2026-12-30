# État de livraison V1.10.0 — 30 décembre 2026

**Livraison technique réalisée ; exploitation non clôturée.** Les gardes serveur et l’interface sont publiées, avec un test unique autorisé ayant abouti à `delivered`. Le DNS Nouveautés, les circuits distincts et les actions d’exploitation restent ouverts. Tag, release et ZIP ne sont pas encore créés ni vérifiés.

La [PR #66](https://github.com/Macor77/clementplane/pull/66) est fusionnée sur main **`7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`**. Son arbre `6284b35e` est identique à celui du head testé **`8d382d445a11ef4977a28b8ba393845bbf6612fa`**. Vercel **`dpl_FpNSm8nviQnmuWWRRvG54rmmk9Wj`** est READY, avec `app.clementplane.fr`, `www.clementplane.fr` et `clementplane.fr` attachés. Le package porte `1.10.0` et l’affichage de version en dérive. Le contrôle HTTP 200 sur `app.clementplane.fr` confirme le bundle `appEntry-DI22PzRX.js` contenant `1.10.0` et la notice actualisée, également relue dans le navigateur. Aucune session utilisateur connectée en production n’est revendiquée. Les versions serveur, droits et preuves détaillées sont conservés dans [DEPLOYMENT.md](DEPLOYMENT.md).

## Matrice de validation

| Exigence / contrôle | État, preuve et environnement | Suite / limite |
|---|---|---|
| Périmètre | Quatre flux, pauses, plafonds, incidents, journal, relecture relances ; PLAN.md | Identité expéditeur formateur au raccordement du futur transport facturation |
| Tests généraux | 521 tests Vitest, 76 fichiers ; Quality réussi sur `8d382d44` | Refaire les contrôles si le code évolue |
| Facturation JS | 227 tests Node réussis, dont 4 tests relecture | Aucun nouveau transport réel livré |
| SQL délivrabilité | PGlite : permissions, CAS, quotas, répétitions, suppression, incertitude, événements désordonnés, purge et cloisonnement | Conditions de purge suivies par l’opérateur |
| Installation / restauration | 10 tests ciblés PostgreSQL : seed, privilèges/RLS, inventaire et conservation exacte des réglages restaurés | Journaux vides dans la restauration complète, limite détaillée ci-dessous |
| SQL relances | 5 scénarios PostgreSQL ciblés : concurrence, ack périmé, droits, replay, solde/litige ; fondation complète de 216 tests avec XML/pgcrypto | Le banc isolé ne vaut pas ouverture des relances réelles |
| UI | 134 parcours Playwright réussis, dont 4 e-mails à 390/1440 px ; droits refusés, conflit de réglages et captures inspectées | Aucun appareil physique revendiqué |
| Android | Chrome API 36 et WebView API 35 réussis ; Chrome après une relance ciblée | Timeout initial conservé dans les preuves, sans cause établie |
| Qualité | Build, lint, SQL/RLS et audit au seuil high réussis ; diff sans erreur d’espacement | 2 avertissements hooks et taille bundle préexistants ; avis moderate minimatch/glob, aucune dépendance ajoutée |
| Revue | Revue croisée des écritures tardives, incertitudes, verrous, purge, doublons et erreurs webhook ; revue finale de la confidentialité | La recette réelle couvre le circuit de contact essentiel testé |
| Supabase | Migration ciblée appliquée sous `20261230161454`, sept fonctions ACTIVE, sources et droits contrôlés | Aucun db push global ; ne pas rejouer le fichier sous son horodatage local |
| Activation | `EMAIL_DELIVERY_GUARDS_ENABLED=true` enregistré à 16:40:51 UTC après les CI | Le réglage SQL seul ne constitue jamais une preuve d’activation |
| Transport | Domaine `clementplane.fr` et expéditeur `contact@clementplane.fr` validés ; un test unique essential réservé, accepté puis livré | Ni boîte principale ni lecture humaine attestées ; DNS Nouveautés en attente |
| Vercel / version | Production READY sur l’arbre exact testé ; trois domaines officiels attachés ; V1.10.0 publiée | Conserver l’identité de l’arbre lors de l’archivage |
| Documentation | README, roadmaps, changelogs, notes de version et dossier de mise en service actualisés | Clôture documentaire de l’archive après exécution du workflow |
| RGPD | Notice datée publiée et relue ; CGU et identifiant privacy inchangés ; historique douze mois, blocages minimaux séparés | Revue Vincent le 31 mars 2027 ; aucune purge ou levée réputée exécutée |
| Découvrir Clementplane | Tutoriels publics conservés : sprint technique/admin, facturation réelle non étendue ; notice de non-garantie dans l’écran admin | Revoir l’aide formateur lors de l’ouverture réelle des relances |
| Évolutions envisagées | #53 livré techniquement ; exploitation ouverte ; #54 prochaine priorité ; partenaires indépendants | Aucun sprint suivant lancé automatiquement |
| Communication | Un test autorisé vers `contact@clementplane.fr`, aucun autre test ni campagne | Aucun e-mail de nouveautés décidé ou envoyé pour cette livraison technique |
| GitHub | PR #66 fusionnée, arbre main identique au head ayant passé les trois CI | Conserver les preuves du commit publié |
| Tag, archive et release | Notes V1.10.0 préparées ; tag/release/ZIP encore à produire | Workflow après commit documentaire main portant `release-v1.10.0`, puis contrôle des pièces produites |
| Retour pilotage | RETOUR_PILOTAGE.md, OPERATIONS.md et DEPLOYMENT.md actualisés | DNS et exploitation restent ouverts |

## Activation et test réel unique

La première tentative d’activation a été refusée par le contrôle automatique d’approbation tant que les CI du dernier head n’étaient pas achevées. Aucun flag sauvegardé, aucun test envoyé et aucun contournement pendant ce refus. Après les trois succès, le flag commun a été enregistré à **16:40:51 UTC (17:40:51 à Paris)**.

Un seul test, explicitement autorisé vers `contact@clementplane.fr`, a utilisé le circuit contact essentiel. Journal **`7aefbf96-98df-4582-be55-3b67528fb927`** : `reserved` à **16:41:20.250 UTC**, `accepted` à **16:41:21.033 UTC**, `delivered` à **16:41:22 UTC** ; erreur NULL, flux `essential`. Le retour du fournisseur atteste une remise technique. Aucun autre test, envoi de facture, relance ou campagne n’a été déclenché pour cette recette.

`essential` reste ouvert ; `news`, `billing` et `billing_reminders` restent en pause, sans changement de plafonds. Le statut de pause et le flag ont des fonctions distinctes ; la recette ne s’appuie pas sur les seuls réglages de l’écran administrateur.

Le contrôle après activation constate exactement une tentative et un événement de chacun des types `reserved`, `accepted`, `delivered`, avec les trois flux optionnels toujours en pause. La demande support synthétique a été clôturée à **16:43:08 UTC**, par mise à jour d’une seule ligne ciblée par identifiant, marqueur, adresse, source et statut initial ; aucune suppression ni nouvel e-mail.

## Preuves CI du code publié

Head **`8d382d445a11ef4977a28b8ba393845bbf6612fa`**, identique en contenu au merge main `7c903c9f` :

- [Quality #357 — 52792152277](https://github.com/Macor77/clementplane/actions/runs/52792152277) : succès, tests généraux et navigateur, SQL/RLS, build et audit au seuil high.
- [Facturation isolée #159 — 52792152227](https://github.com/Macor77/clementplane/actions/runs/52792152227) : succès PostgreSQL et mobile, installation et restauration incluses.
- [Android #50 — 52792152419](https://github.com/Macor77/clementplane/actions/runs/52792152419) : succès WebView API 35 ; Chrome API 36 réussi à la seconde tentative.

La première tentative Chrome a expiré sur « Agenda inaccessible » après le changement de compte, alors que le contrôle refusant l’ancienne facture venait de passer. Une seule relance ciblée, sans changement du code ni affaiblissement d’assertion, a réussi le parcours complet : retour Agenda, lien protégé, coupure/rétablissement, second facteur, export unique, déconnexion et démarrage à froid. Le timeout initial reste un incident de test non expliqué ; la réussite suivante ne démontre pas à elle seule son absence future.

Au head précédent `517288d8`, Quality avait identifié une assertion de version figée à V1.9.0. Elle a été remplacée par une comparaison exacte avec la version du package ; le scénario ciblé a réussi avant publication. Aucun contrôle PWA n’a été retiré. Les fonctions serveur initialement livrées reprennent `db23af5b`, dont les trois workflows avaient également réussi.

La dernière revue a ajouté un Reply-To explicite vers contact@clementplane.fr au seul flux Nouveautés, toujours fermé, pour préserver les réponses lors de son futur changement de From. Quatre nouveaux scénarios du handler contrôlent les corps réellement transmis en mode simulé actif/inactif ; les 33 tests ciblés sont réussis. `send-feature-announcement` v31 est déployée, sans envoi de nouveautés. Le commit d’archivage inclut ce complément et doit réussir Quality avant publication de sa release ; détails dans DEPLOYMENT.md.

Les preuves initiales de volumétrie restent accessibles : [Quality 52782450955](https://github.com/Macor77/clementplane/actions/runs/52782450955), 521 tests Vitest et 134 parcours Playwright ; [Facturation 52782451061](https://github.com/Macor77/clementplane/actions/runs/52782451061), 227 tests Node et 216 tests PostgreSQL.

## Conservation et sauvegarde

Le tableau de bord Supabase a affiché sept sauvegardes quotidiennes PHYSICAL, dernière au **29 décembre 2026 à 22:39:05 UTC (23:39:05 à Paris)**. Aucune restauration exécutée. Cette preuve porte sur la présence et les métadonnées ; les objets Storage ne sont pas inclus.

Le relevé préalable de **443 journaux** trouve le plus ancien au **19 août 2026 à 08:45:05 UTC**, soit une première échéance à douze mois le **19 août 2027** ; aucun journal de plus de douze mois. La revue de Vincent au **31 mars 2027** est donc compatible avec ce relevé. La purge service-only n’est pas planifiée automatiquement et aucune exécution n’est revendiquée. Les suppressions minimales restent distinctes : rectification technique vérifiée, opposition uniquement sur demande explicite du titulaire.

La restauration complète de recette utilise des journaux e-mail vides. Les réglages modifiés et leurs timestamps sont vérifiés séparément ; aucune reprise complète de tentatives, événements et suppressions déjà peuplés n’est revendiquée.

## Réserves d’exploitation et archivage

- `actualites.clementplane.fr` reste en attente d’authentification DNS après la connexion IONOS déclinée. Aucun expéditeur Nouveautés ni campagne activé.
- Le SMTP Auth et le service documentaire/VPS restent des circuits essentiels séparés, non couverts par les nouveaux compteurs. Leur inventaire et leurs contrôles d’exploitation demeurent distincts.
- Aucun transport de facture ou de relance n’est ajouté au pilote. L’identité « formateur via Clementplane » et le replyTo vérifié restent à traiter lors de son raccordement.
- Une garde traite un seul destinataire ; les copies exigent leur propre journal. Les anciennes reprises 429 deviennent un blocage avec réexamen manuel lorsque la garde est active. Un résultat incertain exige un rapprochement avant toute nouvelle action.
- Les vérifications Brevo et le test `delivered` n’attestent ni boîte principale, ni lecture humaine, ni recertification des contrats ou paramètres de suivi fournisseur. Aucune réserve n’est considérée comme acceptée par le seul fait de cette publication.

L’intégration des publications du site jusqu’à main `f8fbf0ce` a conservé le code, l’historique documentaire et les contrôles Quality. Les manifestes du banc facturation ont été adaptés au namespace privé : installation neuve sans reprise des événements/réglages, restauration avec conservation du snapshot. L’historique des migrations n’a pas été rejoué en production.

Le tag `v1.10.0`, la release et le ZIP doivent encore être produits par le workflow après le prochain commit documentaire de main portant le marqueur `release-v1.10.0`. Leur présence et leur intégrité ne sont pas encore attestées. La livraison technique ne ferme pas ces opérations ni les réserves DNS/exploitation.

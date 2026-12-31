## 30 décembre 2026 · Recette du site public

Le scénario `25-public-site.spec.js` contrôle les réponses HTML des 18 routes, les métadonnées et le sitemap, la lecture sans JavaScript, 320/390/768/1440 px, les images, le menu et son clavier, le choix du profil, les tutoriels et le formulaire avec erreurs et succès simulés. `scripts/site-preview-check.mjs` contrôle l’aperçu isolé, sans appel API ni service worker. Les comptes et captures sont fictifs. [Résultats et limites](sprints/site-vitrine/ACCEPTANCE.md).

## Recette de l’espace formateur · V1.9.0

Les parcours ciblent le calendrier à 320, 390 et 1 440 px, l’identité des propositions, les anciens liens, les préférences par compte et les saisies lors des mises à jour PWA. Les cinq rubriques ont été contrôlées avec axe sur ordinateur et en vue mobile. Le bilan distingue les essais automatisés, les contrôles sur le site en ligne et ceux qui demandent un téléphone physique. [Bilan V1.9.0](sprints/v1.9.0/CLOSURE.md)

## V1.7.0 publiée — statistiques mobile

Scénario 19 : CA réalisé HT/TTC, frais et catégories répétées, aides et focus, listes à compléter datées, filtres/périodes/comparaison, objectif sauvegardé/rechargé/supprimé, erreurs réseau. Formats 320/390/768/1440 px. Tests unitaires de centimes/périodes/historique et services ; script trainer-statistics-sql.mjs pour contraintes et RLS. API navigateur simulée et PostgreSQL PGlite réels distingués ; résultats définitifs dans sprints/v1.7.0/ACCEPTANCE.md. Aucun téléphone physique ou parcours Auth/PostgREST hébergé prétendu.

## V1.6.0 publiée — décomptes séparés

Scénario navigateur 18 (ordinateur/mobile, API simulée) : relecture de l’ancien total 4 avec 1 partiel en 3 complets, sauvegarde/rechargement, zéro complet, ajout/suppression, statistiques et lecture OF sans privé. Historique détaillé préservé pour une observation et conversion explicite. Unitaires : mapping bidirectionnel, durées inconnues, périodes, statuts non réalisés historiques. PGlite vérifie le contrat RPC inclusif et les permissions existantes. Résultats et limites : sprints/v1.6.0/ACCEPTANCE.md.

# Tests automatisés et recette — Clementplane v0.20.0

## Objectif

Le dispositif de tests introduit au Sprint 18 protège les règles métier sensibles de Clementplane. Le Sprint 20 ajoute la recette PWA, tout en conservant l’interdiction absolue des tests destructifs sur la production.

## Commandes

```bash
npm test
npm run test:unit
npm run test:contracts
npm run test:watch
```

`npm run test:coverage` sera utilisé lorsque le module de couverture Vitest sera ajouté/validé.

## Couche 1 — tests unitaires

Les tests placés dans `src/**/__tests__` protègent les validations métier et le comportement des services JavaScript. Supabase est simulé lorsque le test n'a pas besoin d'une vraie base.

## Couche 2 — contrats de sécurité SQL

Les tests de `tests/contracts` vérifient que les migrations de référence conservent les garde-fous critiques : RLS, cloisonnement par organisme, absence de droits anonymes directs, authentification des RPC sensibles et affectation atomique.

Ces tests sont volontairement distincts de vrais tests d'intégration base. Ils empêchent une régression dans le code versionné, mais ne prouvent pas à eux seuls l'état d'une base déployée.

## Couche 3 — E2E Playwright : tests isolés et activation contrôlée

Les parcours Playwright nécessitant des données métier restent conditionnés à un environnement Supabase E2E séparé de la production. Les tests de shell ne nécessitant pas d’écriture métier, comme le contrôle des métadonnées PWA du Sprint 20, peuvent être exécutés localement sans projet Supabase E2E.

## Règle absolue

Aucun test automatisé ne doit :

- envoyer un vrai e-mail à un utilisateur ;
- écrire ou supprimer des données de production ;
- utiliser un token public réel issu d'une mission en production ;
- exposer une clé `service_role` dans le navigateur ou dans Git.

## Sprint 18 — Livraison B

La livraison B ajoute des garde-fous sur les flux sensibles qui entourent les missions :

- visibilité des disponibilités selon l’OF destinataire ;
- confidentialité des missions/options concurrentes ;
- contrat serveur du cooldown de 20 jours ;
- verrou atomique anti double-envoi ;
- validation du formulaire public et de son rate limiting ;
- désabonnement public limité aux nouveautés ;
- appels au moteur d’e-mails simulés : aucun test n’envoie de véritable e-mail ;
- capture des erreurs React, `window.error` et promesses non gérées pour les utilisateurs authentifiés.

### Surveillance applicative

Les erreurs client authentifiées sont enregistrées comme événement `client_error` dans `product_events` via `track_product_event`. La table reste sous RLS et aucune donnée n’est écrite directement depuis le navigateur. L’échec du monitoring ne doit jamais provoquer une nouvelle panne : la remontée d’erreur est volontairement non bloquante.

Les Edge Functions conservent par ailleurs leurs `console.error`, consultables dans les logs Supabase. Une solution d’alerte externe pourra être branchée ultérieurement si le volume d’utilisation justifie un monitoring dédié.


## Tests E2E Playwright

Playwright est installé et les parcours critiques sont préparés, mais ils restent **désactivés dans GitHub Actions** tant qu’aucun projet Supabase E2E isolé n’est configuré.

La CI active du Sprint 18 exécute gratuitement à chaque `push` sur `main`, Pull Request vers `main`, lancement manuel et chaque lundi matin (07:00 UTC) :

```bash
npm ci
npm test
npm audit --audit-level=high
npm run build
```

Les scripts E2E restent disponibles pour une activation future :

```bash
npm run e2e:seed
npm run test:e2e
```

Le seed est protégé par `E2E_ALLOW_RESET=true`, `E2E_PROJECT_REF` et un blocage explicite de la ref production `hctvkynrgmnxjynbncdi`. Voir `docs/E2E_SETUP.md`.

## Sprint 20 — Recette PWA

### Contrôles Codespaces / preview de production

1. `npm ci`
2. `npm test`
3. `npm run lint`
4. `npm run build`
5. `npm run preview -- --host 0.0.0.0`
6. Chrome DevTools → Application → Manifest : vérifier **Clementplane**, `standalone`, icônes 192/512 et couleur `#0B132B`.
7. Chrome DevTools → Application → Service Workers : vérifier qu’un worker est activé et contrôle la page.
8. Après un premier chargement, passer DevTools → Network → Offline : le shell doit rester visible et le message « Vous êtes hors connexion » doit apparaître.
9. Repasser Online : le message doit disparaître et les données en ligne doivent pouvoir être rechargées.
10. Après un nouveau build/déploiement, ouvrir l’ancienne PWA : la notification de nouvelle version doit apparaître puis le bouton **Mettre à jour** doit activer la nouvelle version.

### Contrôles mobile réel

- Android / Chrome : installation, icône, lancement standalone, navigation, fermeture/réouverture, offline/online.
- iPhone / Safari : aide « Partager → Sur l’écran d’accueil → Ajouter », icône, lancement standalone, safe areas, navigation, modales, clavier, fermeture/réouverture, offline/online.
- Dans les deux cas, vérifier que Clementplane ne prétend jamais permettre une saisie métier hors connexion et qu’aucune donnée Supabase ancienne n’est présentée comme une donnée hors ligne synchronisable.


### Sprint 20 — invitation et statistiques PWA

1. Utilisateur authentifié sur Android/Chrome avec PWA non installée : l’invitation **Clementplane sur votre téléphone** doit proposer **Installer Clementplane** dès que le navigateur expose l’installation native.
2. Fermer l’invitation : elle ne doit plus réapparaître pendant 7 jours sur ce navigateur.
3. Installer puis lancer Clementplane depuis l’icône : l’invitation d’installation ne doit pas apparaître dans la PWA.
4. iPhone/iPad : le bouton d’installation doit afficher l’aide **Partager → Sur l’écran d’accueil → Ajouter**.
5. Après migration Supabase, ouvrir une session depuis le navigateur puis depuis la PWA et vérifier que `product_events` reçoit `app_opened` avec `access_mode` respectivement `browser` et `pwa`.
6. Dans `/admin`, vérifier la section **Application mobile / PWA** : utilisateurs PWA, taux global, détail OF/Formateurs et répartition des ouvertures sur 30 jours.


## Clôture Sprint 20 — résultats validés

La recette finale du Sprint 20 a confirmé :

- `npm ci` réussi ;
- 19 fichiers de tests Vitest réussis, soit 78 tests sur 78 ;
- `npm run lint` : 0 erreur et 2 warnings React Hooks connus ;
- `npm run build` réussi avec génération de `manifest.webmanifest`, `sw.js` et Workbox ;
- `npx playwright test tests/e2e/specs/05-pwa-shell.spec.js` réussi après installation des dépendances navigateur nécessaires ;
- installation Android réelle validée ;
- lancement depuis l’icône et mode standalone validés ;
- comportement offline / retour online validé ;
- disparition de l’invitation dans la PWA installée validée ;
- statistiques PWA vérifiées dans l’Admin ;
- déploiement de production Vercel validé.

Le warning Vite sur la taille du bundle reste un axe d’optimisation et n’a pas bloqué la clôture du Sprint 20.


## V1.2 — État du 15 octobre 2026

Recette réelle du 14 octobre et CI du commit 7235e265f79a8ab8d2989525277761b465fb6d20 réutilisées : https://github.com/Macor77/clementplane/actions/runs/38532131687. Les nouvelles modifications portent sur aide/version/documentation/archivage ; contrôles applicables consignés dans CLOSURE.md. Distinguer la PWA sous service worker simulée de la PWA sur téléphone installé, non testée et réserve acceptée.

## V1.2.1 — Correctif disponibilités (livré le 15 octobre 2026)

Les statuts ne sont confirmés qu'après réponse du serveur. Les erreurs de réseau et de session sont distinguées, avec reprise manuelle et rechargement au retour du réseau. Aucune synchronisation hors connexion. Dossier : `docs/sprints/v1.2.1/PLAN.md`.

## V1.2.2 — Conservation des formulaires (19 octobre 2026)

Un événement SIGNED_IN ou TOKEN_REFRESHED du même compte dont le contexte est déjà chargé ne déclenche plus de chargement global. AccountRouter dépend de user.id pour éviter de démonter le formulaire OF à chaque nouvel objet de session. Déconnexion et changement de compte conservent leur traitement. Les brouillons ne sont pas persistés après rechargement complet/fermeture. Test de régression : tests/e2e/specs/10-form-tab-return.spec.js ; dossier de livraison : docs/sprints/form-tab-return/.


## V1.2.3 — 22 octobre 2026

tests/notifications : RPC réelles public/connecté dans PostgreSQL embarqué, accepter/refuser, rollback, unicité, droits, verrous, reprises, réconciliation ; transport Brevo simulé, modèles de mails et destinataire. Dry-run authentifié du worker déployé sans mail ni écriture métier. Ces contrôles ne prouvent pas la livraison d'un mail réel.

## V1.2.4 — Confirmation manuelle de revalidation
L’OF peut enregistrer un accord reçu hors Clementplane, même après envoi d’un e-mail. RPC `confirm_mission_change_for_organization` : vérification OF actif, réponse ciblée en attente, journal auteur/canal, conservation de l’affectation. Dossier et preuves : `docs/sprints/manual-revalidation/`. Tests : `node scripts/testing/manual-revalidation-sql.mjs`, scénario navigateur `11-manual-revalidation.spec.js`.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Tests Microsoft dans tests/contracts/microsoft-*.test.js et tests/calendar/microsoft-*.test.js ; intégration PGlite avec Graph simulé ; `node scripts/testing/microsoft-calendar-sql.mjs` ; Playwright 13-microsoft-calendar-ui.spec.js (1440/390, callbacks PWA et connexion simulée). Tous les tests Google restent requis. Recette Microsoft réelle distincte : docs/sprints/outlook-calendar-sync/ACCEPTANCE.md.

## V1.3 — activité
`npm run test:activity-sql` exécute la migration dans PostgreSQL embarqué PGlite avec rôles, droits, validations, reprise et conflits. `src/utils/__tests__/trainerActivity.test.js` couvre groupes/multidates, deux années, partiels/en cours, zéro/vide, options, montants et bilans conservés. `trainerActivityService.test.js` contrôle confirmation, erreur, liste fermée et pagination.
`tests/e2e/specs/14-trainer-activity.spec.js` : vrai navigateur Chromium, API simulée, 1440/390 px, perte réseau, correction/km, statistiques, OF lecture seule et aucun appel privé/envoi. `scripts/testing/trainer-activity-staging.sql` cible exclusivement documentation-demo et annule toutes les fixtures par ROLLBACK. Ce contrôle SQL hébergé ne constitue pas une recette HTTP Auth/PostgREST. Les scénarios calendrier existants restent obligatoires. Pas de test destructif en production ni de message à un partenaire.

## Recette origine PWA et e-mails — V1.3.1

`tests/contracts/featureAnnouncementHandler.test.js` exécute le véritable gestionnaire Edge avec Supabase/Brevo simulés : clients anciens, origines temporaires/externes/localhost, envoi/test, jeton de désabonnement, aperçu sans écriture et contrôle administrateur. Six cas reproduisaient le défaut avant correction.

`tests/e2e/specs/05-pwa-shell.spec.js` couvre Android/iOS sur origine officielle/temporaire, absence de paramètres et referrer transférés, largeur mobile et création de mission en mode standalone. Les origines HTTPS sont interceptées et servies depuis le bundle local ; aucune donnée réelle ni envoi. Le test utilise les variables Supabase fictives du workflow Quality.

## V1.3.2 — Recette du bilan simplifié
367 unitaires et 49 parcours navigateur réussis. test:activity-sql couvre aussi simple-activity-sql.mjs : conversion historique, demi-journée, reprogrammation, ancrage, ancien client et titres/dates serveur. simple-activity-staging.sql cible exclusivement documentation-demo et annule les fixtures. Scénario 14 : 1440/390 px, sauvegarde/reprise/rechargement, un groupe, titre verrouillé, jours/heures, statistiques, OF privé/partagé et anciens groupes. Preuves et portée : sprints/v1.3.2/ACCEPTANCE.md et PRODUCTION.md.


## V1.4.0 — dépenses privées
389 unitaires et 53 parcours Chromium réussis. trainerExpenses.test.js : centimes, catégories, répétitions, zéro, invalides, lignes vides, historiques inconnus. trainer-expenses-sql.mjs : migration de toutes formes historiques, total serveur, listes invalides, CAS/reprise, archives, droits, agrégation future. trainer-expenses-staging.sql : PostgreSQL réel sur documentation-demo uniquement, fixtures annulées. Playwright 15 : 1440/768/390 px, validation, panne, ajout/édition/suppression/rechargement, modifications d’autres champs et reprise ancienne sans montant. Projection calendrier vérifie l’exclusion explicite des dépenses. Portée et preuves : sprints/v1.4.0/ACCEPTANCE.md et PRODUCTION.md.


## V1.5.0 publiée — 16 novembre 2026

V1.5.0 : `src/utils/__tests__/partialAttendance.test.js`, `scripts/testing/partial-attendance-sql.mjs`, `tests/e2e/specs/16-partial-attendance.spec.js`. Tests sous-ensemble, durées, migration additive, anciens clients, confidentialité, réseau, responsive et statistiques. Distinction local PostgreSQL/PGlite, navigateur API simulée et recette Supabase hébergée dans `sprints/v1.5.0/ACCEPTANCE.md`.


## V1.5.1 publiée — aides contextuelles, 16 novembre 2026

Quality 43857208016 : 406 unitaires, 63 parcours navigateur et suites SQL/RLS réussis. Le scénario 17 couvre aides complètes, clavier/Echap/fond/focus, état propre et modifié, erreurs, sauvegarde/rechargement, confidentialité, 1440/768/390 px et tactile 390×480. Captures contrôlées ; aucune recette sur appareil physique revendiquée. Détails : sprints/v1.5.1/ACCEPTANCE.md.


## Dossier professionnel · candidate du 18 novembre 2026

V1.8.0 prépare des scénarios PostgreSQL, validation de fichiers et parcours mobiles. [Portée et exécution](sprints/v1.8.0/ACCEPTANCE.md).


## Navigation OF - candidate du 30 décembre 2026

Le scénario `tests/e2e/specs/26-organization-navigation.spec.js` couvre 390/1440 px, redirections historiques, navigation des comptes à deux espaces, brouillons entre onglets, erreur réseau et absence d’envoi. Les tests de non-régression 05, 10, 12, 23 et 25 couvrent PWA simulée, retour d’onglet, nouveaux onglets, formateurs/admin et site public. Les captures fictives se régénèrent avec `scripts/testing/capture-of-navigation.mjs` sur le build local example.supabase.co. Aucun test destructif ni cible de production.

## Sprint e-mails #53

Les tests de garde, journal et RPC sont intégrés aux suites Vitest ; les tests de relance au banc facturation isolé. Aucune cible Brevo réelle n’est utilisée. La recette navigateur couvre le suivi administrateur sur desktop/mobile avec API fictive. Le succès local ne prouve ni DNS/authentification d’un domaine ni remise réelle ; voir `sprints/email-deliverability/CLOSURE.md`.

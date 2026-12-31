## 30 décembre 2026 · Pages publiques générées au build

`src/site/content.js` porte les 18 routes, descriptions, guides et données structurées. `PublicSite.jsx` sert au rendu React navigateur et au rendu HTML de `scripts/site-build.mjs`. Le plugin génère les pages et le sitemap avant le précache PWA. Les réécritures Vercel et la prévisualisation Vite servent chaque document propre, sans retour silencieux vers l’accueil.

`main.jsx` charge l’entrée publique pour ces URL et pour l’accueil sur le domaine vitrine ; `appEntry.jsx` conserve l’amorçage authentifié et la PWA de l’application. Les anciennes navigations SPA utilisent les mêmes pages par correspondance exacte. Le service de contact n’est chargé qu’à l’envoi.

La branche `feature/site-vitrine-seo-geo` sur Vercel Preview (ou `CLEMENTPLANE_SITE_PREVIEW=1` localement) remplace l’entrée par la seule vitrine, exclut les variables VITE du projet, le portail invité et l’enregistrement PWA, désactive l’envoi du formulaire et marque les pages `noindex`. Aucun changement serveur métier.

## Navigation du formateur · V1.9.0

Le contexte de l’espace formateur mutualise les lectures des propositions, des bilans et des échéances du dossier. Les préférences du planning et du repli sont propres au compte. La PWA diffère la mise à jour tant qu’un onglet signale une saisie protégée. Les routes OF et administrateur utilisent leurs propres composants. [Bilan V1.9.0](sprints/v1.9.0/CLOSURE.md)

## V1.7.0 publiée — agrégation privée des statistiques

TrainerActivity utilise trainerStatistics (calculs purs) au-dessus de calculateActivity, qui conserve les règles historiques. Les lectures paginées des bilans et des expense_items sont séparées, avec filtres trainer_id/owner_user_id. Aucun champ kilomètres/difficultés demandé. Les montants privés ne traversent pas le service OF. Changement de compte : remontage de la page et abandon des réponses précédentes. Erreur de frais : aucun faux total affiché. Objectif : service isolé et erreur non bloquante pour les statistiques, dialogue natif et aides existantes réutilisées. Aucun nouveau paquet ni appel calendrier.

## V1.6.0 publiée — frontière brouillon/API

Le brouillon du bilan porte un effectif entièrement formé exclusif. activityDraft soustrait partial_attendance du total inclusif persistant ; validateActivity réadditionne avant le RPC. Les objets source ne sont pas mutés. Statistiques et lecture OF dérivent les deux effectifs depuis les données persistantes. Un ancien bilan détaillé n’est reclassé qu’après une saisie explicite ; les autres modifications préservent ses sessions. Voir sprints/v1.6.0/DESIGN.md.

# ARCHITECTURE — Clementplane

Version : 0.20
Dernière mise à jour : 27/08/2026
Correspond au Sprint 20.5 terminé et validé.

------------------------------------------------------------------------

# Objectif

Ce document décrit l'architecture technique de Clementplane et les
principes qui guident son évolution.

L'objectif est de conserver une architecture :

-   simple ;
-   lisible ;
-   modulaire ;
-   évolutive ;
-   adaptée à une future version SaaS.

------------------------------------------------------------------------

# Stack technique

## Frontend

-   React
-   Vite
-   JavaScript

## Backend

-   Supabase
-   PostgreSQL

## Déploiement

-   GitHub
-   GitHub Codespaces
-   Vercel

## Cartographie

-   Leaflet
-   OpenStreetMap
-   Nominatim via Edge Function

------------------------------------------------------------------------

# Architecture générale

``` text
Utilisateur
      │
      ▼
Pages React
      │
      ▼
Hooks
      │
      ▼
Services
      │
      ▼
Supabase
      │
      ▼
PostgreSQL
```

Les pages orchestrent, les hooks coordonnent, les services exécutent la
logique métier et les accès aux données.

------------------------------------------------------------------------

# Organisation du projet

``` text
src/
 ├── components/
 ├── hooks/
 ├── pages/
 ├── services/
 ├── utils/
 └── lib/
```

Chaque dossier possède une responsabilité unique.

------------------------------------------------------------------------

# Architecture du moteur de missions

Le Sprint 6 introduit trois tables métier :

``` text
missions
mission_dates
mission_formateurs
```

Le moteur suit le flux :

``` text
Mission
    ↓
Recherche
    ↓
Sélection
    ↓
Proposition
    ↓
Acceptation
    ↓
Option
    ↓
Affectation
    ↓
Mission confirmée
```

------------------------------------------------------------------------

# Planning intelligent

Le planning n'est plus basé sur une seule table.

Il est calculé à partir de deux sources :

``` text
trainer_availability
        +
mission_formateurs
        +
mission_dates
```

## Rôle de chaque table

### trainer_availability

Contient uniquement les disponibilités déclarées par le formateur :

-   Disponible
-   Indisponible
-   Non renseigné
-   Notes

### mission_formateurs

Contient les états métier :

-   Sélectionné
-   Proposition envoyée
-   Accepté
-   Refusé
-   Affecté
-   indisponible_affecte_ailleurs

### mission_dates

Détermine les journées réellement concernées par les missions.

------------------------------------------------------------------------

# Fusion des données

Le planning applique la priorité suivante :

``` text
Mission
↓
Option
↓
Indisponible déclaré
↓
Disponible
↓
Non renseigné
```

Les états Option et Mission ne sont jamais enregistrés dans
`trainer_availability`.

Ils sont calculés dynamiquement.

Cette architecture évite les incohérences lors :

-   d'une suppression de mission ;
-   d'une modification de dates ;
-   d'une désaffectation.

------------------------------------------------------------------------

# Confidentialité

Le moteur est conçu pour un futur fonctionnement multi-organismes.

Par conséquent :

-   aucun OF ne voit les missions d'un autre ;
-   aucune information client n'est partagée ;
-   seuls les statuts utiles sont exposés.

------------------------------------------------------------------------

# Services principaux

-   formateursService
-   availabilityService
-   missionMatchingService
-   missionsService
-   geocodingService
-   distanceService

Toute la logique métier est centralisée dans les services.

------------------------------------------------------------------------

# Hooks principaux

-   useFormateurs
-   usePlanningAvailability
-   useListingFilters
-   useSort
-   useDistances

Les hooks orchestrent les appels aux services sans accéder directement à
Supabase.

------------------------------------------------------------------------

# Décisions structurantes

-   Une mission est indépendante d'un formateur.
-   Une option n'est pas une mission.
-   Une option ne pénalise pas les recommandations.
-   Une mission bloque automatiquement les dates concernées.
-   Une seule source de vérité est conservée pour chaque information.

------------------------------------------------------------------------

# Cycle de développement

``` text
Développement
      ↓
Tests
      ↓
Documentation
      ↓
Git Commit
      ↓
Git Push
      ↓
Vercel
      ↓
Validation
```

La documentation est considérée comme une partie intégrante du
développement.

------------------------------------------------------------------------

# Philosophie

L'architecture privilégie toujours :

-   la séparation des responsabilités ;
-   la réutilisation ;
-   la simplicité ;
-   la maintenabilité ;
-   l'évolutivité.


------------------------------------------------------------------------

# Évolution v0.6.1

La consultation d'une mission est désormais séparée de la liste des missions.

- page dédiée par mission ;
- panneau latéral d'informations ;
- réutilisation du moteur de filtres du listing ;
- calcul des distances partagé avec le listing ;
- tri par proximité ou par nom ;
- consultation de la fiche formateur dans un nouvel onglet.


------------------------------------------------------------------------

# Évolutions Sprint 7

## Nouvelles vues

L'architecture intègre désormais les pages :

- Dashboard
- Planning
- Missions
- Carte
- Paramètres

Ces vues réutilisent les mêmes services métier afin d'éviter toute duplication de logique.

------------------------------------------------------------------------

## Moteur de proximité

Le calcul de proximité repose désormais exclusivement sur :

- adresse ;
- code postal ;
- ville.

Le champ « Nom du site » est conservé à des fins descriptives uniquement et n'intervient plus dans le géocodage.

------------------------------------------------------------------------

## Planning

Le planning mensuel est devenu une vue dédiée.

Les composants ont été optimisés afin de conserver une hauteur fixe des cellules, d'afficher un compteur de missions et d'améliorer la lisibilité générale de l'interface.
------------------------------------------------------------------------

# Évolutions Sprint 8 — Authentification et architecture multi-organismes

Le Sprint 8 introduit une couche d'identité et de rattachement permettant à Clementplane de fonctionner avec plusieurs utilisateurs, plusieurs organismes et des profils formateurs partagés.

## Modèle d'identité

L'architecture distingue désormais :

``` text
Utilisateur Supabase Auth
        │
        ▼
profiles
        │
        ├──────── memberships ──────── Organisation(s)
        │
        └──────── trainer_profiles ─── Profil formateur
```

Un même utilisateur peut donc disposer de plusieurs contextes sans multiplier les comptes d'authentification.

## Relations organisme / formateur

La relation entre un organisme et un formateur est désormais distincte de l'identité globale du formateur.

``` text
Organisation
     │
     ▼
organization_trainers
     │
     ▼
Formateur
```

Cette séparation permet :

- à plusieurs OF de référencer le même formateur ;
- d'éviter la duplication des profils ;
- de partager les données communes autorisées ;
- de conserver séparément les données propres à chaque relation OF / formateur.

## Services ajoutés

Le Sprint 8 ajoute notamment les services suivants :

- `authService`
- `currentUserService`
- `organizationSignupService`
- `proposalService`
- `trainerAvailabilityService`
- `trainerClaimService`
- `trainerProfileService`
- `trainerProposalService`
- `trainerSearchService`

Ils complètent les services historiques du moteur de missions.

## Nouvelles pages et composants

L'application intègre désormais notamment :

- `Login`
- `Signup`
- `OrganizationSignup`
- `ForgotPassword`
- `ResetPassword`
- `SpaceChooser`
- `TrainerClaimStart`
- `TrainerHome`
- `TrainerSearch`
- les pages de l'espace `trainer/`
- des composants dédiés à l'authentification et à l'espace formateur.

## Authentification

Supabase Auth devient la source d'authentification.

Le contexte React d'authentification :

- suit la session ;
- charge le contexte utilisateur ;
- détermine les espaces disponibles ;
- permet le routage entre espace OF et espace formateur ;
- gère la déconnexion.

## Disponibilités

L'architecture des disponibilités distingue la déclaration globale du formateur et la déclaration locale d'un organisme.

- `trainer_availability` porte la déclaration globale du formateur ;
- `organization_trainer_availability` porte la déclaration propre à un OF ;
- les deux déclarations sont conservées séparément ;
- la RPC sécurisée `get_organization_trainer_availability` calcule l'état effectif visible par l'OF.

Lorsque les deux sources sont renseignées pour une même journée, la déclaration la plus récente selon `updated_at` est retenue comme état effectif.

Ainsi, si un OF déclare « Disponible » puis que le formateur déclare « Indisponible », l'OF voit « Indisponible ». L'OF conserve cependant sa déclaration locale et peut la réaffirmer directement, sans devoir d'abord sélectionner l'état opposé.

Une modification locale d'un OF ne modifie ni la déclaration globale du formateur ni celles des autres OF.

Les migrations du Sprint 8 introduisent ou renforcent :

- l'édition des disponibilités par le formateur ;
- les notes ;
- la propriété des notes ;
- l'historique ;
- la lecture sécurisée de l'historique ;
- la traçabilité de la source de modification.

Le planning reste calculé à partir des disponibilités déclarées et des engagements de mission.

## Recherche globale et réseau

Une recherche globale permet de retrouver un formateur existant au-delà du seul réseau local d'un OF.

La relation `organization_trainers` rattache ensuite ce profil à l'organisme demandeur.

Le profil global et les données spécifiques à l'OF sont volontairement séparés.

## Multi-organismes et missions

Les migrations du Sprint 8 adaptent progressivement le modèle des missions au multi-organismes.

Les accès aux missions sont cloisonnés par organisation.

Les engagements d'un formateur restent toutefois utilisables pour détecter un conflit de planning entre plusieurs OF.

## RPC de confidentialité des engagements

La fonction :

``` text
get_trainer_mission_commitments_safe
```

est appelée par `getTrainerMissionCommitments()`.

Elle utilise une logique sécurisée côté base afin de fournir uniquement les informations nécessaires au calcul d'une disponibilité.

Principe :

``` text
OF propriétaire de la mission
        → peut obtenir l'état Mission nécessaire à son affichage

OF tiers
        → reçoit uniquement une indisponibilité neutre
```

Aucune donnée métier de la mission externe n'est exposée.

Cette couche est essentielle : la détection globale des conflits doit fonctionner sans casser l'isolation entre organismes.

## Migrations Sprint 8

Les migrations ajoutées pendant le Sprint 8 couvrent notamment :

- propositions publiques de mission ;
- revendication de profil formateur ;
- profil et disponibilités en libre-service formateur ;
- correction des RPC de disponibilité ;
- propositions côté formateur ;
- notes et historique de disponibilités ;
- consultation des missions côté formateur ;
- relation `organization_trainers` ;
- recherche globale des formateurs ;
- inscription d'un organisme ;
- missions multi-organisations ;
- confidentialité des missions externes.

## Principe de sécurité

Le modèle vise désormais explicitement le fonctionnement suivant :

``` text
Données globales du formateur
        +
Relation privée OF / formateur
        +
Données privées de l'organisation
        +
Engagements globaux exposés uniquement sous forme minimale
```

Le besoin métier de prévention des doubles affectations est ainsi concilié avec la confidentialité inter-organismes.

------------------------------------------------------------------------

# État architectural après le Sprint 8

Clementplane n'est plus architecturé comme une application mono-organisme avec un futur multi-tenant théorique.

Les briques fondamentales du multi-organismes sont désormais présentes :

- authentification ;
- profils utilisateurs ;
- memberships ;
- profil formateur rattachable ;
- double espace ;
- réseau de formateurs ;
- inscription d'organismes ;
- cloisonnement des données ;
- détection sécurisée des conflits entre OF.


------------------------------------------------------------------------

# Évolutions Sprints 9 et 10

## Identité Formaplane

À partir du Sprint 9, le produit est exploité sous le nom Formaplane. Les ressources publiques de marque sont regroupées sous `public/brand/`.

## Confidentialité du réseau formateurs

Le Sprint 10 renforce la séparation entre profil global et relation privée OF / formateur. La recherche globale passe par des fonctions sécurisées et la localisation d'un profil non revendiqué peut rester spécifique à chaque organisme. Une fois le profil revendiqué, les données pilotées par le formateur deviennent la référence commune.

## Référentiels de saisie

Les composants `CompetencyInput` et `EquipmentInput` s'appuient sur des services et catalogues dédiés. Cette couche normalise progressivement les compétences et le matériel tout en conservant la compatibilité avec les données métier existantes.

## Workflow mission enrichi

Le moteur de mission comprend désormais :

- plusieurs options acceptées en parallèle ;
- désistement formateur ;
- clôture automatique des autres options lors de l'affectation ;
- historique des actions avec auteur et commentaires ;
- revalidation lorsqu'une mission engagée est modifiée ;
- blocage d'une affectation tant qu'une revalidation nécessaire est en attente.

L'affectation finale est réalisée par une opération SQL atomique afin d'éviter les états intermédiaires incohérents.

## Espace formateur

L'espace formateur possède des vues dédiées pour les propositions, les missions, le planning, les disponibilités, le profil et le contact avec l'organisme. Les cartes de planning et de disponibilité donnent accès à la fiche mission concernée.

## Suppression de compte

Le projet contient une Edge Function `delete-account` et un service `accountDeletionService`. La suppression est protégée par les règles métier et de sécurité mises en place côté Supabase.

# État architectural après le Sprint 10

Clementplane dispose désormais d'un socle pré-bêta multi-organismes : authentification, espaces OF/formateur, confidentialité renforcée, réseau partagé, référentiels, workflow mission traçable, revalidation et prévention des doubles affectations. Le Sprint 11 peut se concentrer sur les e-mails transactionnels sans remettre en cause ce socle.

# Évolution Sprint 19.5 — Rebranding Clementplane

Le produit est renommé **Clementplane** avant son lancement public.

Le rebranding porte sur :
- le nom du produit ;
- les domaines ;
- les e-mails ;
- les ressources publiques ;
- les textes applicatifs ;
- les ressources de marque regroupées sous `public/brand/`.

Le fonctionnement métier et l’architecture multi-organismes restent inchangés.

# Évolutions Sprint 11 — Couche transactionnelle et parcours publics

## Architecture des communications

Les communications métier reposent désormais sur :
- le frontend React/Vite pour déclencher les actions et recueillir le choix de canal ;
- Supabase pour la persistance, les RPC métier et la sécurité ;
- des Supabase Edge Functions pour les notifications transactionnelles ;
- le service d'envoi d'e-mails configuré pour Clementplane ;
- Vercel pour l'application web publique.

Le déclenchement d'un e-mail est séparé autant que possible de l'enregistrement de l'action métier : une erreur d'e-mail ne doit pas annuler une décision métier déjà enregistrée.

## Parcours publics sécurisés

Certains destinataires ne disposent pas encore de compte Clementplane. Des parcours publics dédiés permettent de répondre aux propositions ou aux demandes de revalidation prévues à cet effet, sans exposer le reste des données de l'application.

Les liens et fonctions publiques doivent rester limités au contexte nécessaire à l'action et utiliser les mécanismes de sécurité prévus par les migrations/RPC correspondantes.

## Revalidation

Le sous-système de revalidation s'appuie sur les demandes de modification de mission et leurs destinataires formateurs. La mission peut être mise à jour tandis que l'engagement de chaque formateur est revalidé séparément.

## Notifications OF

Les réponses et désistements peuvent déclencher une notification vers l'organisme concerné. Les liens profonds utilisent l'identifiant de mission afin de ramener l'utilisateur au bon contexte métier.

## État architectural après le Sprint 11

Clementplane dispose maintenant d'un workflow complet OF ↔ formateur couvrant proposition, réponse, affectation, désaffectation, modification importante, revalidation, annulation et désistement, avec prise en charge des utilisateurs inscrits et de certains parcours publics pour les destinataires non inscrits.

------------------------------------------------------------------------

# Évolutions architecturales Sprints 12 à 20

## Disponibilités OF / formateur — Sprint 20.5

Le calcul des disponibilités OF utilise désormais deux sources séparées. La priorité entre les deux déclarations est temporelle (`updated_at`) lorsque les deux sont renseignées. Cette logique permet à une modification récente du formateur de devenir visible chez un OF sans supprimer la déclaration locale de celui-ci.

## Partage des disponibilités

Le partage de disponibilités s’appuie sur les disponibilités réelles du formateur, un carnet privé de contacts OF, les journaux d’e-mails et un contrôle serveur du délai anti-spam.

## Administration et instrumentation

L’administration repose notamment sur `platform_admins`, `is_platform_admin()`, `support_requests` et `product_events`.

Le Sprint 20 réutilise `product_events` pour enregistrer `app_opened` avec un mode d’accès limité à `pwa` ou `browser`.

Aucune donnée matérielle du téléphone n’est stockée.

## PWA — Sprint 20

La PWA repose notamment sur Vite, `vite-plugin-pwa`, Workbox, `pwa.config.js`, `src/components/pwa/PwaManager.jsx` et `src/pwa/pwaEnvironment.js`.

Le build génère notamment `manifest.webmanifest`, `sw.js` et les fichiers Workbox nécessaires.

Le service worker conserve uniquement le shell et les ressources statiques utiles au démarrage. Les données métier Supabase ne constituent pas une base hors connexion synchronisable.

En cas de perte du réseau, le shell peut rester visible et Clementplane affiche un message hors connexion. Au retour du réseau, le fonctionnement normal reprend.

## Installation mobile

Sur Chromium compatible, Clementplane utilise `beforeinstallprompt` lorsqu’il est disponible.

Sur iPhone/iPad, l’installation reste pilotée par Safari : Partager → Sur l’écran d’accueil → Ajouter.

L’état d’installation reste propre à l’appareil et au navigateur ; il n’est pas enregistré comme un attribut global du compte utilisateur.

## État architectural après le Sprint 20

Clementplane est une application web SaaS multi-organismes disposant d’un frontend React/Vite, d’un backend Supabase/PostgreSQL, d’Edge Functions, d’une couche transactionnelle Brevo, d’une administration interne, de tests automatisés, d’un déploiement Vercel et d’une PWA installable sans duplication du produit en application native.


## v0.21.1 — livrée le 6 octobre 2026

Le service trainerAgendaService combine les propositions OF et trainer_personal_missions avec une origine explicite et une navigation dédiée. Les listes/planning/tableau de bord partagent cette lecture. Les RPC d’engagement servent aussi à la recherche OF et au partage des disponibilités. Les disponibilités déclarées ne sont jamais modifiées par le CRUD personnel. Pas de trigger e-mail ni de liaison automatique aux organisations.


## V1.2 — État du 15 octobre 2026

Handler OAuth authentifié, PKCE/state à usage unique, callback statique sans analytique, chiffrement serveur des jetons, worker à authentification dédiée et queue durable. Verrous et rapprochement périodique gèrent les reprises. Les notifications métier ne dépendent pas de Google. Aucun import des rendez-vous personnels. Voir le DESIGN et OPERATIONS du sprint pour les invariants.

## V1.2.1 — Correctif disponibilités (livré le 15 octobre 2026)

Les statuts ne sont confirmés qu'après réponse du serveur. Les erreurs de réseau et de session sont distinguées, avec reprise manuelle et rechargement au retour du réseau. Aucune synchronisation hors connexion. Dossier : `docs/sprints/v1.2.1/PLAN.md`.

## V1.2.2 — Conservation des formulaires (19 octobre 2026)

Un événement SIGNED_IN ou TOKEN_REFRESHED du même compte dont le contexte est déjà chargé ne déclenche plus de chargement global. AccountRouter dépend de user.id pour éviter de démonter le formulaire OF à chaque nouvel objet de session. Déconnexion et changement de compte conservent leur traitement. Les brouillons ne sont pas persistés après rechargement complet/fermeture. Test de régression : tests/e2e/specs/10-form-tab-return.spec.js ; dossier de livraison : docs/sprints/form-tab-return/.


## V1.2.3 — 22 octobre 2026

Trigger mission_formateurs → mission_response_outbox → cron → notify-mission-response → Brevo/email_logs. Verrou SKIP LOCKED, jeton et fence sending ; résultats ambigus isolés et réconciliés via les webhooks. Endpoint historique public désormais sans effet d'envoi ; worker authentifié. Voir docs/sprints/v1.2.3/OPERATIONS.md.

## V1.2.4 — Confirmation manuelle de revalidation
L’OF peut enregistrer un accord reçu hors Clementplane, même après envoi d’un e-mail. RPC `confirm_mission_change_for_organization` : vérification OF actif, réponse ciblée en attente, journal auteur/canal, conservation de l’affectation. Dossier et preuves : `docs/sprints/manual-revalidation/`. Tests : `node scripts/testing/manual-revalidation-sql.mjs`, scénario navigateur `11-manual-revalidation.spec.js`.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Tables, fonctions et worker `microsoft-calendar` séparés ; projection.js, crypto.js, naming.js et RPC calendar_source_snapshot partagés, sans modification du moteur Google. Microsoft Graph exige des IDs serveur : récupération par marqueurs de propriété et transactionId ; arrêt conservateur sur POST ambigu. OAuth code+PKCE via callback isolé et identité UserInfo serveur. Voir OPERATIONS pour le flux et ses verrous.

## V1.3 — Activité formateur
`ActivityReport.jsx` intègre le bilan aux deux fiches formateur et une lecture OF. `TrainerActivity.jsx` utilise des sources paginées, sans chargement des champs privés. Calcul pur `utils/trainerActivity.js`, dates Europe/Paris ; aucune dépendance ajoutée. `trainerActivityService.js` attend la confirmation serveur et transmet une liste fermée de champs. Révision optimiste et UUID de mutation rendent une nouvelle tentative idempotente. Les saisies restent en mémoire lors d’une erreur ou d’un rafraîchissement d’authentification. `RetainedActivityReport` conserve l’accès à un bilan propriétaire après disparition de l’affectation.

Mutation atomique dans `activity_private.save_report`, SECURITY DEFINER avec search_path vide et contrôle auth/titulaire/affectation. Wrapper public SECURITY INVOKER ; schéma privé non exposé. Tables séparées et RLS : données privées exclues des réponses OF, y compris une jointure directe. Aucun trigger métier, événement analytique, log de contenu, e-mail ou appel calendrier ajouté.

## Installation et origine des liens — V1.3.1

`PwaManager` ne capture le prompt d’installation que sur `https://app.clementplane.fr`. Ailleurs, une ancre sans paramètres ni referrer conduit à cette origine ; les prévisualisations ne sont pas redirigées globalement. `send-feature-announcement` ignore toute origine fournie par le client et construit les liens automatiques à partir de son origine officielle constante. Le service worker et son cycle de mise à jour restent inchangés. Une PWA déjà liée à une ancienne origine ne peut pas être migrée par ce frontend.

## V1.3.2 — Bilan simplifié, 14 novembre 2026
Le formulaire utilise des totaux summary (état, apprenants, jours, heures). Les dates et l’intitulé sont contrôlés par le serveur, actualisés avant réalisation si la source reste accessible. Les anciens sessions restent archivés lors d’une conversion ; ne jamais additionner sessions et summary. Plusieurs anciens groupes gardent leur édition historique sans modification de structure. Statistiques : une date d’affectation pour les totaux simples, ancien calcul par journée conservé pour les bilans détaillés. RPC atomique et séparation des données inchangées.


## V1.4.0 — frais par ligne
ExpenseFields.jsx réutilise le formulaire et son indicateur de brouillon. trainerExpenses.js convertit les chiffres en centimes entiers, valide les lignes et calcule le total. Le service lit expense_items et l’archive uniquement dans la table privée. save_report recalcule expenses et conserve CAS/reprise/transaction ; aucun total reçu du client. Aucun changement des requêtes Mes statistiques ou des projections agenda. Dossier sprints/v1.4.0/.


## V1.5.0 publiée — 16 novembre 2026

`partial_attendance` est un tableau JSONB partagé dans le bilan existant, sauvegardé atomiquement par la RPC avec les champs privés séparés. Aucun nouveau endpoint, groupe, événement calendrier ni calcul de statistiques. Validation client et serveur, UUID de ligne, contrôle des révisions et retries existants conservés.


## V1.5.1 publiée — aides contextuelles, 16 novembre 2026

`ActivityHelp.jsx` centralise un dialog natif dans un portail hors formulaire, sans nouveau service ni dépendance. État local indépendant du brouillon ; fond inerte, focus restitué, défilement restauré à la fermeture/démontage. Présentation basse mobile, centrée desktop. API et schéma inchangés.


## Dossier professionnel · candidate du 18 novembre 2026

Un service indépendant vérifie Auth, les partages et le scan avant tout stockage PostgreSQL privé. Le worker gère rappels, envois et purges. [Architecture V1.8.0](sprints/v1.8.0/OPERATIONS.md).


## Navigation OF - candidate du 30 décembre 2026

Les liens OF et leur section active sont centralisés dans `src/utils/organizationNavigation.js`. `OrganizationSection` compose les pages existantes ; les URL Missions restent stables. Les routes Configuration/Aide sont explicites pour les comptes à deux espaces. Le contrôle initial de revendication est mémorisé en mémoire après réussite pour éviter le démontage des formulaires à chaque navigation. Aucune API modifiée.

## Contrôle de délivrabilité préparé le 30 décembre 2026

Adaptateur serveur commun `_shared/email-delivery-guard.js`, réservation atomique et schéma privé `email_delivery_private`. Les gardes sont activées séparément via variable serveur et échouent sans envoi si l’état de contrôle est indisponible. Webhook authentifié puis événements dédupliqués ; les erreurs incertaines ne sont pas rejouées. RPC de consultation/contrôle réservées à platform_admin, RPC d’envoi réservées au service. Les services SMTP Auth et documentaire restent des circuits distincts. Voir `sprints/email-deliverability/OPERATIONS.md`.

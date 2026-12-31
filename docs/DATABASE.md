## Revalidations du formateur · V1.9.0

La fonction de lecture `public.get_my_navigation_revalidations()` s’exécute avec les droits de l’appelant et renvoie la mission, la demande et son statut. Le rôle `authenticated` peut l’appeler. Le rôle `anon` en est exclu. La [migration du dépôt](../supabase/migrations/20261203173000_trainer_navigation_revalidations.sql) est enregistrée en production sous `20261203203915`. [Bilan V1.9.0](sprints/v1.9.0/CLOSURE.md)

## V1.7.0 publiée — objectifs mensuels privés

Migration additive `20261117134215_trainer_statistics_goals.sql` (appliquée en production le 17 novembre sous 20261117142308 ; correspondance source conservée dans PRODUCTION.md). Table `trainer_activity_goals` : clé propriétaire/mois, indicateur, cible numérique positive à deux décimales (entier pour sessions). FK auth.users avec cascade. RLS SELECT/INSERT/UPDATE/DELETE réservée au propriétaire disposant d'un profil formateur, WITH CHECK pour empêcher une attribution à autrui. Grants authenticated minimaux, aucun accès anon, aucun trigger métier. Aucune modification des tables de bilan/frais ni des anciennes données. Retour arrière : ancien frontend, table et données conservées.

## V1.6.0 publiée — aucun changement de schéma

summary.learner_count reste le total inclusif dans les tables et RPC. partial_attendance conserve son contrat existant. Seule la frontière de formulaire convertit l’effectif entièrement formé ; ne pas soustraire ces lignes côté SQL ni migrer les anciens totaux. Les RLS et protections des anciens clients sont inchangées. Anciennes sessions conservées lors de la conversion historique existante. Voir sprints/v1.6.0/DESIGN.md.

# DATABASE — Clementplane

Version : 0.20
Dernière mise à jour : 27/08/2026
Correspond au Sprint 20.5 terminé et validé.

------------------------------------------------------------------------

# Objectif

Ce document décrit la structure de la base de données PostgreSQL
utilisée par Clementplane.

La base est hébergée sur Supabase et constitue l'unique source de vérité
des données métier.

------------------------------------------------------------------------

# Principes

-   Une information n'est stockée qu'à un seul endroit.
-   Les relations sont privilégiées aux duplications.
-   Les contraintes SQL garantissent la cohérence métier.
-   Toutes les opérations passent par les services de l'application.

------------------------------------------------------------------------

# Tables principales

## trainers

Contient les fiches des formateurs.

Principales informations :

-   identité
-   coordonnées
-   compétences
-   matériel
-   statut
-   tarif
-   coordonnées GPS

------------------------------------------------------------------------

## trainer_availability

Contient uniquement les disponibilités globales déclarées par le formateur.

Les déclarations effectuées par un OF ne sont pas écrites dans cette table.

Colonnes principales :

-   trainer_id
-   day
-   status
-   note
-   updated_at

### Statuts autorisés

-   dispo
-   indispo
-   (vide = non renseigné)

⚠️ Les états **Option** et **Mission** ne sont jamais enregistrés dans
cette table.

------------------------------------------------------------------------

## missions

Représente une mission.

Informations :

-   code interne
-   client
-   intitulé
-   formation
-   lieu
-   adresse
-   coordonnées GPS
-   compétences requises
-   matériel requis
-   prix de vente
-   coût formateur
-   commentaire
-   statut

### Statuts

-   a_pourvoir
-   affectee
-   confirmee
-   realisee
-   annulee
-   archivee

------------------------------------------------------------------------

## mission_dates

Une mission possède une ou plusieurs journées.

Colonnes :

-   mission_id
-   date
-   heure_debut
-   heure_fin

Relation :

``` text
1 mission
    ↓
1..n mission_dates
```

------------------------------------------------------------------------

## mission_formateurs

Table de liaison entre les missions et les formateurs.

Colonnes principales :

-   mission_id
-   formateur_id
-   statut
-   propose_le
-   repondu_le
-   affecte_le
-   commentaire

### Statuts

-   selectionne
-   proposition_envoyee
-   accepte
-   refuse
-   affecte
-   indisponible_affecte_ailleurs
-   annule

------------------------------------------------------------------------

# Relations

``` text
missions
    │
    ├───────────────┐
    ▼               ▼
mission_dates   mission_formateurs
                     │
                     ▼
                 trainers
```

------------------------------------------------------------------------

# Planning intelligent

Le planning est calculé par fusion :

``` text
trainer_availability
        +
mission_formateurs
        +
mission_dates
```

Priorité :

1.  Mission
2.  Option
3.  Indisponible déclaré
4.  Disponible
5.  Non renseigné

------------------------------------------------------------------------

# Contraintes importantes

## Une seule affectation

Une mission ne peut posséder qu'un seul formateur avec le statut :

``` text
affecte
```

Un index unique partiel garantit cette règle.

------------------------------------------------------------------------

## Conflits

Lorsqu'un formateur est affecté à une mission :

-   toutes les autres propositions acceptées en conflit passent
    automatiquement à :

``` text
indisponible_affecte_ailleurs
```

Si le conflit disparaît, elles reviennent automatiquement à :

``` text
accepte
```

------------------------------------------------------------------------

# Philosophie

La base doit rester simple, normalisée et prête à évoluer vers une
architecture multi-organismes sans remise en cause des tables
existantes.


------------------------------------------------------------------------

# Évolutions de la base — Sprints 8 à 10

## Identité et multi-organismes

Le modèle distingue désormais `profiles`, `organizations`, `memberships`, `trainer_profiles` et `organization_trainers`. Un profil formateur peut être partagé entre plusieurs organismes sans partager leurs données privées.

Pour un profil non revendiqué, la localisation propre à chaque OF est portée par `organization_trainers` (`ville`, `code_postal`, `latitude`, `longitude`). Après revendication du profil, la localisation globale du formateur devient la référence.

## Référentiels

Deux catalogues structurent désormais les saisies :

- `competency_catalog` pour les compétences ;
- `equipment_catalog` pour le matériel.

Les données historiques ont été normalisées sans refondre le moteur de matching existant.

## Historique du workflow mission / formateur

La table `mission_trainer_history` conserve les changements d'état et leur auteur. Les commentaires associés aux actions sont également conservés afin que l'OF et le formateur disposent d'une traçabilité exploitable.

Les statuts autorisés de `mission_formateurs` après le Sprint 10 sont :

- `selectionne` ;
- `proposition_envoyee` ;
- `accepte` ;
- `refuse` ;
- `affecte` ;
- `indisponible_affecte_ailleurs` ;
- `annule` ;
- `desiste` ;
- `mission_pourvue`.

L'affectation définitive est transactionnelle : le formateur choisi passe à `affecte` et les autres propositions/options actives de la même mission passent à `mission_pourvue`.

## Revalidation après modification d'une mission

Les tables `mission_change_requests` et `mission_change_request_trainers` assurent le suivi des modifications nécessitant une nouvelle validation des formateurs déjà engagés. Elles mémorisent la demande, les formateurs concernés, leur réponse et leur commentaire.

Tant qu'une revalidation est attendue, l'affectation définitive du formateur concerné est bloquée. Une mission précédemment affectée n'est plus considérée comme confirmée tant que le formateur n'a pas revalidé les nouvelles conditions.

## Statut des missions

Le statut métier `brouillon` a été supprimé au Sprint 10. Toute nouvelle mission entre directement dans le workflow avec `a_pourvoir`. Les anciennes lignes `brouillon` ont été migrées vers `a_pourvoir`.

Les statuts SQL autorisés de `missions` sont désormais :

- `a_pourvoir` ;
- `affectee` ;
- `confirmee` ;
- `realisee` ;
- `annulee` ;
- `archivee`.

## Sécurité

Le Sprint 10 renforce les RLS et les RPC de recherche/édition afin qu'un OF n'accède qu'aux données qui lui sont destinées. Les engagements externes restent utilisables pour prévenir les conflits de planning sans exposer les informations métier d'un autre organisme.

# Évolutions de la base — Sprint 11

## Revalidation des modifications

Le modèle utilise les structures `mission_change_requests` et `mission_change_request_trainers` pour suivre une modification importante et la réponse individuelle des formateurs concernés.

Une revalidation conserve notamment :
- la mission concernée ;
- l'organisme ;
- l'auteur de la demande ;
- les valeurs précédentes ;
- les nouvelles valeurs ;
- les anciennes et nouvelles dates ;
- l'état de réponse de chaque formateur.

## Historique

`mission_trainer_history` reste la trace métier des actions importantes entre une mission et un formateur. Le Sprint 11 renforce son rôle pour les changements de conditions, réponses, désistements et commentaires associés.

## Statuts et clôture

L'affectation d'un formateur clôt fonctionnellement les autres candidatures/options incompatibles avec une mission désormais pourvue.

Le désistement d'un formateur affecté fait passer sa relation au statut `desiste`, libère l'affectation et peut remettre la mission au statut `a_pourvoir`.

## Canaux de contact

Les migrations du Sprint 11 ajoutent les informations nécessaires pour distinguer les communications effectuées par Formaplane des informations transmises par un autre canal. Le canal de communication ne remplace pas le statut métier de la mission ou de la relation formateur/mission.

## Sécurité des réponses publiques

Les parcours destinés aux formateurs sans compte utilisent des fonctions dédiées et un périmètre de données limité. Les RPC authentifiées restent utilisées pour les actions propres aux utilisateurs connectés.


------------------------------------------------------------------------

# Évolutions de la base — Sprints 12 à 20

## Disponibilités OF / formateur — Sprint 20.5

La table `organization_trainer_availability` conserve les déclarations de disponibilité propres à un couple OF + formateur.

Les deux sources restent indépendantes :

- `trainer_availability` = déclaration globale du formateur ;
- `organization_trainer_availability` = déclaration locale d'un OF.

La RPC `get_organization_trainer_availability` calcule l'état effectif pour un OF. Lorsque les deux déclarations sont renseignées, celle dont `updated_at` est la plus récente est retenue. La déclaration locale de l'OF reste conservée même lorsqu'une modification plus récente du formateur devient prioritaire.

La lecture de la disponibilité globale passe par les fonctions sécurisées prévues à cet effet ; la table globale n'est pas exposée en lecture directe aux utilisateurs.

## Partage des disponibilités

Les migrations des Sprints 12 et 13 ajoutent les contacts de partage, le statut de référencement du contact, l’historique des partages et les garde-fous serveur nécessaires au délai anti-spam de 20 jours et à la réservation atomique d’un envoi.

## Support, contact public et mini-CRM

Les tables et fonctions liées à `support_requests` et aux demandes de contact public permettent de centraliser les demandes issues de l’application et de la landing page. Le Sprint 17 enrichit cette couche pour l’Admin et les statistiques.

## Administration et communications nouveautés

Le Sprint 17 ajoute les structures nécessaires aux statistiques d’administration, à l’historique des communications « nouveautés » et à la gestion de leurs destinataires. Le désabonnement des nouveautés reste distinct des e-mails opérationnels.

La migration `20260825094000_enforce_single_platform_admin.sql` impose le garde-fou correspondant à l’administration unique prévue pour Clementplane.

## Monitoring

Le Sprint 18 utilise `product_events` pour la journalisation non bloquante d’événements produit, notamment les erreurs client authentifiées via les RPC sécurisées prévues à cet effet.

## Invitations OF — Sprint 19

La migration `20260826110000_sprint19_trainer_organizations_invitations.sql` prend en charge le suivi des invitations envoyées par un formateur à ses organismes partenaires et les informations nécessaires au parcours d’inscription associé.

## Analytics PWA — Sprint 20

La migration `20260827113000_sprint20_pwa_analytics.sql` réutilise `product_events` pour enregistrer l’événement `app_opened` et son `access_mode` (`pwa` ou `browser`).

La fonction d’administration `admin_pwa_stats()` fournit les agrégats nécessaires au suivi de l’adoption PWA. Aucun identifiant matériel du téléphone n’est nécessaire à cette mesure.

# État de la base après le Sprint 20

Supabase/PostgreSQL reste l’unique source de vérité des données métier. La PWA n’introduit pas de base locale métier ni de mécanisme de synchronisation offline concurrent. Les règles RLS, RPC et contraintes serveur restent les garde-fous de référence pour le cloisonnement multi-organismes et les opérations sensibles.


## v0.21.1 — livrée le 6 octobre 2026

Table trainer_personal_missions : id stable, owner_user_id (Auth, cascade), trainer_id, title, formation, client_name libre, location, dates JSON (1–100 journées uniques avec horaires par paire), private_notes, fee/fee_unit, status confirmed/cancelled, revision et horodatages serveur. RLS propriétaire ; colonne de propriété non insérable/modifiable côté client. Annulation terminale. RPC d’engagement existantes étendues sans changer leurs signatures ; détail formateur et agrégat neutre OF. Trois migrations appliquées en production ; correspondance des versions dans docs/sprints/v0.21.1/CLOSURE.md. Adresse structurée : site_name, address, postal_code et city.


## V1.2 — État du 15 octobre 2026

Tables calendar_connections, calendar_events, calendar_oauth_states : RLS activée, lecture client refusée. RPC calendrier réservées au rôle serveur. Quatre migrations applicatives ciblées déjà appliquées, plus installation du scheduler ; aucune migration à rejouer pour cette clôture. Les noms historiques locaux et distants diffèrent : correspondances dans PUBLICATION_PLAN.md. Contrôle du 15 octobre : RLS, privilèges RPC et tâche active vérifiés. Tombstones de correspondance conservés pour la réconciliation.

## Correctif V1.2.1 — 15 octobre 2026

Disponibilités : confirmation serveur, messages de session/réseau et reprise. Aucun changement SQL, RLS, API serveur ou traitement de données. Livraison et preuves : docs/sprints/v1.2.1/CLOSURE.md.


## V1.2.3 — 22 octobre 2026

mission_response_outbox (RLS, service_role uniquement) : unicité relation/statut/repondu_le, snapshot du commentaire, état, tentatives et verrou. RPC invoker service-only claim_mission_response, start_mission_response_send, finish_mission_response. Trigger interne notification_private.enqueue_response. Cascade à la suppression de relation, purge des jobs terminaux après 30 jours. Pas de backfill.

## V1.2.4 — Confirmation manuelle de revalidation
L’OF peut enregistrer un accord reçu hors Clementplane, même après envoi d’un e-mail. RPC `confirm_mission_change_for_organization` : vérification OF actif, réponse ciblée en attente, journal auteur/canal, conservation de l’affectation. Dossier et preuves : `docs/sprints/manual-revalidation/`. Tests : `node scripts/testing/manual-revalidation-sql.mjs`, scénario navigateur `11-manual-revalidation.spec.js`.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Migrations préparées `20261028065329_microsoft_calendar_sync.sql` et `20261028071102_microsoft_calendar_privacy_notice.sql`, non appliquées à distance. Trois tables microsoft_calendar_connections/oauth_states/events, RLS sans politiques navigateur, privilèges service_role uniquement ; RPC claim/lock/finish service-only, triggers privés additifs. Les tables Google restent inchangées. PGlite vérifie privilèges, RLS, cycles et handler/worker réels sur ce schéma.

## V1.3 — Bilans (migrations appliquées le 12 novembre 2026)
`trainer_activity_reports` : propriétaire Auth + formateur, un seul lien mission OF/personnelle, OF nul pour le personnel, unicité par formateur/source, snapshot serveur du tarif convenu, montant déclaré + HT/TTC, observations, sessions JSON, revision, UUID de mutation, horodatages.
`trainer_activity_private` : lien unique au bilan, propriétaire Auth, dépenses, détail, kilomètres, difficultés. Suppression en cascade du compte, de la mission ou du formateur. RLS active et SELECT uniquement pour authenticated ; aucune écriture directe autorisée. OF membre actif : SELECT sur les seuls bilans de son organisme, jamais le privé ni une mission personnelle.
Les sessions ont UUID, formation, repère, effectif réel/prévu nullable et journées (date, pending/done/not_done, heures réelles/prévues nullable). Validation serveur des dates, doublons, types/champs, bornes et états ; pas d’identités d’apprenants. L’API refuse les clés inconnues.
Migrations sources : `20261112071707_trainer_activity_reports.sql`, `20261112073103_activity_privacy_notice.sql` et `20261112074645_activity_validation_and_author.sql`. La seconde autorise la notice du 12/11 tout en conservant les versions auparavant admises. La troisième ajoute trainer_name (instantané serveur) et valide les nombres bruts avant conversion numeric(10,2). Ne jamais rejouer globalement l’historique divergent ; suivre `sprints/v1.3/OPERATIONS.md`.

## V1.3.2 — Migration appliquée le 14 novembre 2026
Ajout de report_mode (detailed/simple), summary JSON, formation_title, reference_dates et activity_date à trainer_activity_reports. Les détails sessions existants ne sont pas modifiés par la migration. validate_summary vérifie nombres bruts, états, réalisation future et liste de champs. save_report interdit la création détaillée et l’écrasement simple par une ancienne PWA, verrouille la structure historique et conserve révisions/reprises. Source 20261114194307 ; production 20261114200754 ; recette 20261114195629. Droits/RLS et table privée inchangés. Voir sprints/v1.3.2/OPERATIONS.md.


## V1.4.0 — dépenses détaillées, 15 novembre 2026
Ajout expense_items JSONB, legacy_expenses numeric(10,2) et legacy_expense_details texte dans trainer_activity_private. Chaque ligne porte UUID, catégorie stable, amount_cents entier et précision ; le total expenses est calculé côté serveur. Archives d’origine non modifiables via API et exclues des totaux. amount_cents=null réservé aux lignes historiques déjà inconnues. RLS propriétaire et grants inchangés. Source 20261115110744 ; recette 20261115111417 ; production 20261115114709. RPC atomique existante, helper privé expense_total ; requêtes sans expense_items refusées. Voir sprints/v1.4.0/DESIGN.md et PRODUCTION.md.


## V1.5.0 publiée — 16 novembre 2026

Migration source `20261116065258_partial_trainer_attendance.sql` : colonne JSONB `trainer_activity_reports.partial_attendance`, non nulle, défaut `[]`, validation privée serveur et évolution de save_report. Lignes `{id, learner_count, actual_days, actual_hours}`. Une ligne exige count positif et au moins une durée positive, deux décimales maximum ; somme <= summary.learner_count. Les anciens comptes et sessions restent intacts. Appliquée sur documentation-demo sous `20261116095029`, recette PostgreSQL/RLS réussie le 16 novembre après accord explicite. Production : `20261116095526`, appliquée une seule fois après accord explicite le 16 novembre. Trois bilans et leurs données privées conservés à l’identique (empreintes vérifiées) ; détails partiels initialement vides. Voir sprints/v1.5.0/PRODUCTION.md.


## Dossier professionnel · candidate du 18 novembre 2026

Le schéma dossier contient pièces, versions chiffrées, partages et sélection figée, défis, sessions, événements, compteurs et file de notifications. Le rôle applicatif privé contrôle les droits métier. Aucune permission REST aux rôles Web. [Exploitation](sprints/v1.8.0/OPERATIONS.md).

## Site vitrine — 30 décembre 2026

Aucun changement de schéma, migration, fonction SQL, politique RLS ou droit. Le rendu HTML public n’accède pas à Supabase. Seul le formulaire de production réutilise le service public existant.


## Navigation OF - candidate du 30 décembre 2026

Aucun changement de schéma, migration, RLS, RPC ou fonction serveur pour la navigation OF. Le panneau Mon organisme utilise les informations déjà présentes dans le contexte authentifié. Le résumé personnel de facturation conserve son RPC et toutes ses conditions d’accès.

## Sprint #53 — migration préparée, non appliquée

`20261230160000_email_deliverability.sql` ajoute contrôles par flux, tentatives, événements, suppressions et historique des réglages dans `email_delivery_private` ; aucune table privée exposée directement aux utilisateurs. Les accès administrateur sont contrôlés par les RPC. Appliquer la migration seule après vérification de l’historique cible. Le lot `operations/billing/032_reminder_review.sql` concerne exclusivement le banc de facturation isolé et ne doit pas être ajouté au pilote de production.

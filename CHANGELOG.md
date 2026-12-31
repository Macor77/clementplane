## 31 décembre 2026 — V1.11.1 : correctif de l’écran Communications publié

Le test de communication affiche une confirmation seulement lorsque le prestataire accepte exactement un message, sans échec ni résultat incertain. Le libellé précise cette acceptation ; les échecs et les situations incertaines ont des retours distincts. Le compteur de destinataires suit la sélection courante, même si les réponses de calcul arrivent dans le désordre ; l’envoi reste désactivé sans sélection, pendant le calcul ou si le calcul échoue.

Correctif d’interface sans migration ni modification des dépendances. Les travaux V1.11.0 de navigation OF sont conservés. Le test réel unique autorisé du 31 décembre a déjà été livré avec SPF, DKIM et DMARC valides ; aucun nouvel envoi réel n’est nécessaire à ce correctif. Nouveautés, factures et relances restent en pause. L’état de validation et de livraison est suivi dans le [bilan e-mails](docs/sprints/email-deliverability/CLOSURE.md).


Les cases de choix des populations ont des noms accessibles distincts (fieldset/legend). PR #71 fusionnée, CI finales réussies, production V1.11.1 contrôlée sans nouvel envoi et release/archive vérifiées. Sprint e-mails clôturé ; les événements du 30 décembre ci-dessous restent historiques.

## 31 décembre 2026 - V1.11.0 : navigation OF publiée

Agenda devient la page d'arrivée OF, avec Planning et Missions. Formateurs reste directement accessible. Configuration regroupe Mon profil, Mon organisme et Paramètres ; Aide et ressources réunit les guides et le contact. Accueil et Carte retirés du menu, anciens liens conservés. Publiée le 31 décembre et vérifiée dans l’espace OF d’Alter Prévention. PR #70 fusionnée, tag et archive finale vérifiés ; réserves de recette conservées dans le bilan. [Suivi](docs/sprints/of-navigation/CLOSURE.md).

## V1.10.0 publiée — 30 décembre 2026 — fiabilité des e-mails

- Contrôles distincts pour messages essentiels, factures, relances et nouveautés ; pauses ciblées et plafonds d’envoi.
- Écran administrateur des incidents et événements de livraison, prévention des doubles envois et traitement explicite des résultats incertains. Un événement de livraison ou d’ouverture ne prouve pas une lecture humaine.
- Relecture des relances récentes dans le banc de facturation, sans nouveau transport ni envoi réel de facture ou de relance.
- PR #66 fusionnée ; migration ciblée, sept fonctions serveur et interface publiées. Gardes activées après les trois CI réussies ; un seul test autorisé vers `contact@clementplane.fr` a suivi `reserved` → `accepted` → `delivered`.
- Information de confidentialité précisée, historique technique limité à douze mois et blocages minimaux conservés séparément ; CGU et mécanisme d’inscription inchangés.

**Exploitation non clôturée** : Nouveautés, factures et relances restent en pause ; DNS Nouveautés et circuits SMTP Auth/documentaire restent à suivre. Android Chrome a réussi après une relance ciblée consécutive à un timeout, conservé dans le bilan. Aucune campagne ni autre test envoyé. Tag, release et ZIP restent à créer et vérifier. Le programme Formateurs partenaires demeure indépendant. [État et preuves](docs/sprints/email-deliverability/CLOSURE.md).

## 30 décembre 2026 · Nouvelle vitrine publiée

18 pages publiques : présentation mobile pour les formateurs, parcours OF distinct, Tarifs, programme volontaire Formateurs partenaires, 9 guides avec PDF et 8 liens vidéo. Accès offert pendant le lancement ; facturation offerte en pilote. Le sitemap et les métadonnées SEO/GEO sont publiés. PR #65 fusionnée après autorisation de Vincent ; contrôles de production consignés dans le [bilan de livraison](docs/sprints/site-vitrine/CLOSURE.md).

La livraison éditoriale porte le tag `site-vitrine-2026-12-30`. Lors de cette livraison éditoriale, l’application et ses fichiers de verrouillage étaient en V1.9.0 : cette refonte ne change ni les fonctions métier ni les accès pilotes. Aucun e-mail de nouveautés envoyé.

## 22 décembre 2026 · Mettre à jour ses disponibilités avant le partage

Sous le titre « Partager mes disponibilités », le lien « Agenda → Mes disponibilités » ouvre directement le calendrier en mode « Saisir / Modifier ».

## 22 décembre 2026 · Partager mes documents

Dans « Mes OF », l’onglet « Partager mes documents » ouvre directement « Ajouter un partage de document ». Le second bouton permet de gérer les accès existants. Les deux vues proposent un lien direct vers « Mon profil → Mes documents » pour ajouter ou mettre à jour les pièces du dossier.

## 22 décembre 2026 · Envoyer ses disponibilités par e-mail

L’envoi depuis Clementplane tient dans un seul bloc. Choisissez les mois, les organismes et, si vous le souhaitez, ajoutez un commentaire. Le bouton « Partager mes disponibilités » ouvre le récapitulatif. Une fois l’envoi confirmé, le partage est terminé. La publication sur les réseaux sociaux et le téléchargement d’un PDF personnalisé se trouvent dans deux menus indépendants.

## 22 décembre 2026 · Partage des disponibilités

Dans l’espace formateur, choisissez d’abord les mois à partager. Ouvrez ensuite « Choisir mes OF » juste en dessous pour cocher les destinataires. Une fois le menu refermé, le nom de l’organisme ou le nombre d’OF sélectionnés reste visible.

## 22 décembre 2026 · Réponses aux propositions et revalidation des horaires

Quand un organisme saisit lui-même une acceptation ou un refus, la réponse reste visible dans l’historique sans déclencher d’e-mail de réponse à l’organisme. Le formateur qui répond depuis son espace ou par le lien reçu continue de déclencher la notification habituelle.

Après un changement d’horaires, retirer un formateur ou réinitialiser son suivi clôture sa demande de revalidation en attente. L’ancienne demande ne bloque plus la nouvelle proposition. Sur la fiche mission, la ligne du formateur donne accès à la confirmation d’un accord reçu hors de Clementplane. Choisir un canal de contact conserve sa trace dans l’historique. L’accord et l’affectation restent deux décisions explicites.

## 3 décembre 2026 · V1.9.0 en production

L’Agenda accueille désormais les formateurs. Cinq rubriques donnent accès aux propositions, aux bilans, aux contacts OF, au dossier et aux réglages. Le bandeau de réponse et les compteurs signalent les actions en attente. [Guide illustré](docs/sprints/v1.9.0/RECETTE.md) · [Vérifications de production](docs/sprints/v1.9.0/CLOSURE.md)

## 3 décembre 2026 · Dossiers partagés côté organisme

Les OF habilités retrouvent les documents partagés sur chaque fiche formateur et l’ensemble des dossiers reçus dans la page Formateurs. Le courriel de partage ou de remplacement identifie le formateur et ouvre sa fiche pour l’organisme destinataire. Une adresse invitée conserve le lien privé avec vérification par code. [Guide du dossier](docs/sprints/v1.8.0/GUIDE.md)

## 2 décembre 2026 · V1.8.0 en production

Le dossier professionnel est activé sur le site des membres. Le formateur gère ses justificatifs et leurs échéances, puis choisit les pièces à partager avec un OF ou un invité. L’API accepte désormais les requêtes des deux adresses du site. La vérification du parcours connecté reste ouverte. [Suivi du sprint](docs/sprints/v1.8.0/CLOSURE.md)

## 18 novembre 2026 · V1.8.0 en préparation

Dossier professionnel privé du formateur, échéances et partages sélectifs aux OF ou invités. PR #29 en brouillon. Production V1.7.0. Les contrôles Outlook conservent leur suivi distinct. [État du sprint](docs/sprints/v1.8.0/CLOSURE.md)

## V1.7.0 publiée — statistiques sur mobile, 17 novembre 2026

CA des formations réalisées (HT/TTC séparés), frais privés par catégorie et dépense, chiffres consultables par mission, aides « ? », périodes/filtres, évolution/comparaison, bilans à compléter avec date de fin et objectif mensuel facultatif. Publication explicitement validée par Vincent : PR #28 fusionnée, migration des objectifs appliquée en production, Vercel READY et V1.7.0 vérifiée sur app.clementplane.fr. 424 tests unitaires/contrats et 74 parcours navigateur réussis ; captures fictives contrôlées. Dossier : `docs/sprints/v1.7.0/` (ou `sprints/v1.7.0/` depuis docs). Aucun e-mail envoyé.

## V1.6.0 publiée — décomptes séparés, 16 novembre 2026

Apprenants entièrement formés et partiellement formés saisis et affichés séparément ; total des participants calculé à part et statistiques cohérentes. Anciennes données conservées sans migration. Publication explicitement validée par Vincent : [PR #27](https://github.com/Macor77/clementplane/pull/27) fusionnée, Vercel production READY et V1.6.0 servie sur app.clementplane.fr. 413 tests unitaires/contrats et 67 parcours navigateur réussis ; captures contrôlées. Preuves : `docs/sprints/v1.6.0/` (ou `sprints/v1.6.0/` depuis docs). Cette saisie séparée remplace l’inclusion décrite dans les versions historiques ci-dessous.

## V1.5.1 publiée — bilan compact et aides contextuelles, 16 novembre 2026

Les boutons « ? » conservent toutes les explications dans une fenêtre adaptée au mobile. Intitulés, unités, confidentialité et inclusion des apprenants partiels restent visibles. Publication explicitement autorisée par Vincent : PR #26 fusionnée, Vercel production READY et V1.5.1 servie sur app.clementplane.fr. 406 tests unitaires et 63 parcours navigateur réussis ; captures contrôlées. Aucun changement métier ou de permissions, aucune migration. Dossier : `docs/sprints/v1.5.1/` (ou `sprints/v1.5.1/` depuis docs).

## V1.5.0 publiée — apprenants partiellement formés, 16 novembre 2026

Volet fermé par défaut, lignes par effectif et durée, incluses dans le total existant sans double comptage. Publiée après accord explicite de Vincent : PR #25 fusionnée, migration production `20261116095526`, Vercel READY et version V1.5.0 servie sur app.clementplane.fr. Recette : 406 tests unitaires, 58 parcours navigateur et PostgreSQL/RLS réel en démonstration. Dossier et preuves : `docs/sprints/v1.5.0/` (ou `sprints/v1.5.0/` depuis docs). Statistiques et données privées préservées ; aucune nouvelle complexité de groupes.

## [1.4.0] — publiée le 15 novembre 2026

Frais privés par lignes (onze catégories, répétitions, précision obligatoire pour Autres frais), total exact en centimes et sauvegarde avec le bilan. Migration additive préservant anciennes valeurs et textes ; anciennes PWA protégées contre les écrasements. Kms, difficultés, autres champs, statistiques et agendas inchangés. Publication autorisée par Vincent, PR #24 fusionnée, migration 20261115114709 et déploiement Vercel READY vérifiés.

## [1.3.2] — 14 novembre 2026

Bilan simplifié à un groupe, intitulé non modifiable, totaux réels (apprenants, jours et heures). Champs prévisionnels et ajout de groupes retirés. Migration additive préservant les anciens détails, protection contre les écrasements par une ancienne PWA, statistiques et aide actualisées. Publié après accord : PR #23, migration 20261114200754, Vercel READY. 367 unitaires et 49 parcours navigateur réussis.

## [1.3.1] — 12 novembre 2026

Correction du parcours d’installation mobile : accès préalable à https://app.clementplane.fr depuis toute autre origine. Liens de connexion et désabonnement des e-mails de nouveautés imposés côté serveur, y compris pour les anciens clients. Aide Android/iOS et FAQ complétées. Aucun changement de données ni migration ; anciennes installations à remplacer une fois si elles restent liées à un déploiement figé. Communication préparée, non envoyée. Preuves et état : `docs/sprints/pwa-official-installation/CLOSURE.md` (depuis la racine).

## [1.3.0] — 12 novembre 2026

Bilans formateur progressifs, sessions/groupes multidates, réalisations explicites et statistiques Réalisé / À venir. Frais/kilomètres/difficultés privés, consultation OF des seuls champs partagés, bilans conservés après réaffectation. Tarif convenu préservé ; ni e-mails, ni notifications, ni changement du planning/calendriers. Trois migrations additives et notice de confidentialité 2026-11-12 appliquées. PR #21 publiée après accord ; recette 349 tests unitaires et 43 parcours navigateur, droits contrôlés en production. Dossier : `docs/sprints/v1.3/`. Cette V1.3 concerne l’activité formateur ; le pilote Outlook décrit historiquement ci-dessous reste restreint.

## 28 octobre 2026 — Outlook / Microsoft 365 (pilote restreint)

- Connexion facultative depuis les paramètres formateur, indépendante de Google.
- Calendrier distinct, missions/propositions/options privées, synchronisation serveur et reconnexion sans duplication.
- OAuth PKCE serveur, jetons chiffrés, règles RLS, gestion des erreurs Graph, migration de notice et tests de non-régression.
- Authentification du worker par clé générée dans Vault, vérification booléenne réservée au serveur ; aucun secret à copier dans le navigateur.
- **Pilote activé en production sur liste de comptes, aucune ouverture générale** : PR #19 fusionnée, migrations/fonctions/cron vérifiés. Recette personnelle réelle réussie ; recette professionnelle reportée avec accord de Vincent. Version stable 1.2.4 conservée, clôture et version 1.3.0 différées. Preuves : [PILOT.md](docs/sprints/outlook-calendar-sync/PILOT.md).

> **Mise à jour du 27 octobre 2026 : navigation multi-onglets publiée en production.** PR #18 fusionnée, déploiement Vercel READY sur clementplane.fr. Preuves et périmètre : `docs/sprints/new-tab-navigation/DEPLOYMENT.md`. Les mentions « préparée, non publiée » ci-dessous décrivent l’étape antérieure.


## 27 octobre 2026 — Ouverture des pages dans un nouvel onglet (préparée, non publiée)

- Navigation native sur les missions OF, les fiches formateurs, recherche, édition et accès de liste : clic droit, Ctrl/Cmd-clic et molette.
- Plannings OF et formateur : fenêtre journée au clic simple, lien direct de la mission pour les autres gestes.
- Compte double rôle : une adresse OF explicite ne dépend plus de l’espace mémorisé dans le nouvel onglet ; onboarding OF seul conservé.
- Recette et état : `docs/sprints/new-tab-navigation/VALIDATION.md`. Pas de migration serveur.

# V1.2.4 — 23 octobre 2026

Confirmation par l’OF d’un accord reçu hors application après modification de mission, quel que soit le canal initial. Historique explicite et protection contre une seconde réponse.

# V1.2.3 — 22 octobre 2026

Notifications de réponse aux missions : déclenchement serveur pour les deux parcours, reprises bornées et protection contre les doublons. Livré en production le 22 octobre 2026 (PR #15), release v1.2.3 et archive vérifiées. Dossier de livraison : docs/sprints/v1.2.3/.

# V1.2.2 — Conservation des saisies (19 octobre 2026)

- Correction de la réinitialisation des formulaires lors du retour sur l’onglet pour le même compte connecté, espaces OF et formateur.
- Maintien du traitement des déconnexions et changements de compte. Aucun enregistrement automatique ajouté.
- Tests de non-régression desktop/mobile ajoutés. Livraison de production le 19 octobre 2026 ; PR #14.

# V1.2.0 — Google Agenda

Fonction ouverte le 14 octobre 2026 ; régularisation de version et documentation le 15 octobre 2026.

- Connexion facultative depuis les paramètres formateur et invitation non bloquante après une première mission.
- Calendrier séparé « Prénom Nom — Clementplane ». Synchronisation à sens unique des propositions, options et missions OF/personnelles, même application fermée.
- Horaires, mises à jour, annulations et revalidation pris en compte. Aucun invité automatique ; événements privés ; rémunération et notes exclues par défaut.
- Reconnexion au même compte avec conservation du calendrier. Les rendez-vous personnels Google ne sont pas lus.
- Aide, FAQ, évolutions envisagées, version affichée et documentation harmonisées avec l’ouverture.

Les réserves de recette PWA installée réelle et droits Google avancés ont été explicitement acceptées le 14 octobre. Le dossier de clôture distingue ces réserves des justificatifs de gouvernance encore manquants. Une release applicative ne vaut pas certification juridique ni clôture administrative du sprint.

Recette réelle du 14 octobre : connexion, création fictive, modification, retrait, reconnexion sans second calendrier. Vérification serveur renouvelée le 15 octobre. Aucun nouvel e-mail de nouveautés envoyé.

Références : [bilan du sprint](../sprints/v1.2/CLOSURE.md), [retour au pilotage](../sprints/v1.2/RETOUR_PILOTAGE.md). Les notes historiques de préversion restent conservées.

---

# V1.1 / v1.1.0 — Rectification de numérotation — 6 octobre 2026

- Nom de livraison corrigé à la demande de Vincent : **V1.1**, version technique et tag `v1.1.0`.
- Même périmètre fonctionnel que la livraison v0.21.1 ci-dessous ; aucune nouvelle migration.
- Version affichée, package/lock, documentation et notes de release harmonisés.
- L’ancien tag v0.21.1 est conservé pour la traçabilité. Notes : docs/releases/v1.1.0.md.

# v0.21.1 — Missions personnelles du formateur — livrée le 6 octobre 2026

- Création autonome, consultation, modification et annulation d’interventions privées, avec plusieurs dates, horaires, client libre, lieu, notes et rémunération HT facultative avec unité.
- Intégration dans Mes missions, Mon planning, prochaine mission et disponibilités ; compteurs par mission distincte.
- Engagements quotidiens dérivés sans écraser les déclarations ; OF : indisponibilité neutre uniquement.
- Validation SQL, RLS propriétaire, verrouillage optimiste et UUID stable ; suppression avec le compte.
- Aide Découvrir, FAQ, documentation et information de confidentialité actualisées.
- Formation conservée comme titre ; client final et donneur d’ordre distincts dans Mon planning ; lieu sans répétition ; ajout à Mes OF prérempli.
- Trois migrations appliquées avant fusion ; production vérifiée sur www.clementplane.fr.
- 159 tests Vitest / 33 fichiers, 3 tests Playwright en CI, SQL/RLS et build réussis ; lint 0 erreur, 2 avertissements préexistants. Voir docs/sprints/v0.21.1/CLOSURE.md.

# CHANGELOG — Clementplane

## v0.20.6 — Sprint 20.6 — Suivi des améliorations — 31 août 2026

- ajout d'un registre privé des bugs, améliorations, idées et autres sujets dans l'Admin ;
- filtres par statut, catégorie et priorité, avec recherche textuelle ;
- suivi automatique des dates de création et de résolution ;
- accès Supabase réservé à l'administrateur de plateforme ;
- 97/97 tests Vitest réussis, build réussi et lint sans erreur.

## v0.20.0 — Sprint 20 — PWA / Clementplane installable sur mobile — 27 août 2026

### PWA et expérience mobile
- transformation de Clementplane en Progressive Web App installable ;
- manifest Clementplane avec identité et icônes validées ;
- icône maskable Android ;
- lancement en mode `standalone` depuis l’écran d’accueil ;
- service worker généré via `vite-plugin-pwa` ;
- précache limité au shell et aux ressources statiques ;
- comportement hors connexion contrôlé avec message « Vous êtes hors connexion » ;
- reprise automatique du fonctionnement normal au retour du réseau.

### Installation
- invitation « Clementplane sur votre téléphone » pour les utilisateurs connectés ;
- bouton d’installation natif Android lorsque le navigateur expose le prompt PWA ;
- aide spécifique iPhone/iPad : Partager → Sur l’écran d’accueil → Ajouter ;
- fermeture de l’invitation mémorisée pendant 7 jours ;
- masquage de l’invitation lorsque Clementplane est utilisé en mode PWA ;
- guide pas à pas d’installation manuelle ajouté dans « Découvrir Clementplane ».

### Statistiques PWA
- ajout de l’événement `app_opened` dans l’instrumentation produit ;
- distinction `pwa` / `browser` ;
- aucun identifiant matériel ou modèle de téléphone stocké ;
- ajout de `admin_pwa_stats()` ;
- suivi Admin du nombre d’utilisateurs ayant utilisé la PWA ;
- détail OF / Formateurs ;
- taux d’adoption ;
- répartition des ouvertures PWA / navigateur sur 30 jours.

### Supabase
- migration `20260827113000_sprint20_pwa_analytics.sql` ;
- migration appliquée et vérifiée sur le projet Clementplane ;
- réutilisation de `product_events` plutôt que création d’un système analytics parallèle.

### Documentation et roadmap
- Sprint 20 marqué terminé ;
- Sprint 21 confirmé : création autonome de missions par le formateur ;
- Sprint 22 confirmé : synchronisation Google Agenda ;
- FAQ PWA ajoutée ;
- guide d’installation mobile ajouté ;
- version affichée mise à jour vers `v0.20.0`.

### Recette
- installation réelle Android validée ;
- lancement depuis l’écran d’accueil validé ;
- mode standalone validé ;
- offline / online validé ;
- disparition de l’invitation après installation validée ;
- statistiques PWA vérifiées dans l’Admin ;
- production `clementplane.fr` validée ;
- 78/78 tests Vitest réussis ;
- lint : 0 erreur, 2 warnings React Hooks connus ;
- test Playwright PWA réussi ;
- `npm ci` validé ;
- audit npm : 0 vulnérabilité ;
- build production PWA réussi.

---


## v0.19.6 — Sprint 19.6 — Remplacement global du logo Clementplane — 27 août 2026

### Identité visuelle
- remplacement du logo principal par le fichier officiel du pack `Clementplane_Logo_Pack_FINAL` ;
- remplacement de la variante utilisée sur fonds navy/sombres ;
- remplacement du symbole Clementplane utilisé dans l’application et sur le site public ;
- conservation des URL d’assets existantes afin de ne pas modifier inutilement les composants et parcours ;
- ajout des fichiers SVG/PNG canoniques du pack final dans les assets publics ;
- remplacement du favicon par le `favicon.ico` officiel ;
- ajout des icônes 16, 32, 48, 180, 192, 512 et 1024 px ainsi que de l’icône Apple Touch ;
- mise à jour des métadonnées d’icônes dans `index.html`.

### Périmètre préservé
- aucune modification des règles métier, de la base de données ou des workflows ;
- aucune modification des templates e-mails qui n’intégraient pas d’ancien fichier logo ;
- aucune ancienne géométrie du logo remplacé conservée dans les assets de marque actifs.

### Recette technique
- contrôle d’identité binaire entre les assets actifs et les fichiers du pack FINAL : réussi ;
- recherche statique de l’ancienne géométrie du logo dans les assets actifs : aucune occurrence ;
- tests/build non exécutables dans l’environnement de préparation du ZIP : installation npm bloquée par l’absence de résolution réseau de `cdn.sheetjs.com`.


## v0.19.5 — Sprint 19.5 — Rebranding Formaplane → Clementplane — 26 août 2026

### Rebranding complet
- renommage de l'identité applicative de Formaplane vers Clementplane ;
- remplacement de l'identité visuelle et des logos ;
- mise à jour des textes, interfaces et messages utilisateur ;
- renommage des pages et composants concernés ;
- migration des références applicatives vers Clementplane ;
- conservation des références techniques et historiques nécessaires à la compatibilité ;
- mise à jour du domaine applicatif vers `app.clementplane.fr` ;
- configuration du domaine e-mail `clementplane.fr` et de l'expéditeur `contact@clementplane.fr` ;
- mise à jour de la configuration Supabase Auth ;
- suppression des anciens domaines Formaplane des configurations Vercel et Brevo ;
- renommage du dépôt GitHub en `clementplane` ;
- vérification de la configuration Vercel, Supabase et Brevo.

### Recette
- recherche globale des anciennes références effectuée ;
- aucune ancienne URL `formaplane.fr` / `formaplane.com` dans le code actif ;
- build Vite de production : réussi ;
- tests automatisés : **62/62 réussis** ;
- application déployée sur `app.clementplane.fr` et testée en conditions réelles ;
- connexion et parcours principaux validés.

## v0.19.0 — Sprint 19 — Optimisation UX & expérience mobile — 26 août 2026

### UX & expérience mobile
- refonte du socle de navigation mobile avec header compact et menu latéral dédié sur smartphone ;
- adaptation responsive des principaux écrans Formateur et OF, sans dégrader les usages desktop ;
- optimisation des zones tactiles, formulaires, modales, cartes, listes et espacements ;
- transformation des disponibilités Formateur en liste mobile compacte et dépliable ;
- adaptation du listing Formateurs en cartes mobiles plus compactes ;
- affichage des numéros de jours dans le mini-planning du listing ;
- suppression des principaux débordements horizontaux sur petits écrans.

### Plannings OF & Formateur
- refonte des barres de navigation et de filtres au-dessus du calendrier ;
- filtres Formateurs + Statut côté OF et Organismes + Statut côté Formateur ;
- affichage de tous les organismes/formateurs et statuts par défaut ;
- ajout d’une fenêtre de détail de journée avec accès direct à la mission ;
- suppression de la colonne latérale permanente du planning Formateur ;
- calendrier mensuel mobile OF affiché sur 7 colonnes sans défilement horizontal, dans l’esprit d’un agenda mobile ;
- conservation des cartes de missions existantes avec présentation compacte sur smartphone.

### Mes OF & invitation des organismes
- nouveau carnet central **Mes OF** dans l’espace Formateur ;
- alimentation automatique de la page **Partager mes disponibilités** depuis ce carnet ;
- statut visuel indiquant si l’OF utilise déjà Formaplane et si le formateur est déjà dans son réseau ;
- invitation d’un OF à rejoindre Formaplane avec délai serveur de 7 jours par couple formateur + adresse e-mail ;
- e-mail d’invitation conservant le contexte du formateur ;
- après inscription ou connexion, redirection vers la fiche du formateur invitant ;
- ajout du CTA **Ajouter à mon réseau** sur la fiche d’un formateur non encore référencé ;
- consultation par un OF authentifié d’un profil Formaplane revendiqué même avant référencement, sans exposer les données internes propres aux autres OF ;
- message pédagogique à l’entrée de **Partager mes disponibilités** pour encourager d’abord l’invitation des OF sur Formaplane.

### Découvrir Formaplane & roadmap
- version affichée mise à jour vers `v0.19.0` ;
- retrait de l’optimisation mobile des évolutions futures puisqu’elle est désormais livrée ;
- ajout de **Formaplane installable sur mobile (PWA)** juste après la création autonome de missions par le formateur ;
- ajout de la **synchronisation Formaplane → Google Agenda** immédiatement après la PWA ;
- ajout de ces deux évolutions dans la roadmap publique visible par les utilisateurs ;
- mise à jour du guide Formateur pour présenter **Mes OF** et repositionner le partage par e-mail/PDF comme solution complémentaire.

### Recette
- recette visuelle mobile complète réalisée sur les espaces Formateur et OF ;
- tests automatisés : **62/62 réussis** ;
- build Vite de production : réussi ;
- parcours réel d’invitation OF validé jusqu’à l’inscription, la fiche du formateur et l’ajout au réseau.


## v0.18.0 — Sprint 18 — Tests automatisés & surveillance — 25 août 2026

### Tests et sécurité
- mise en place de Vitest et de 47 tests automatisés ;
- couverture des validations métier, propositions, disponibilités, partage, e-mails et parcours publics ;
- contrats de sécurité sur les règles RLS/RPC et le cloisonnement multi-organismes ;
- tests de la règle anti-spam de 20 jours et du verrou anti double-envoi ;
- mise à jour des dépendances et audit npm ramené à 0 vulnérabilité connue lors de la clôture.

### Surveillance et CI
- journalisation non bloquante des erreurs React et JavaScript des utilisateurs authentifiés ;
- préparation de Playwright et de scénarios E2E critiques avec garde-fou anti-production ;
- activation des E2E réels différée afin de ne pas engager le coût d'un projet Supabase dédié ;
- ajout d'un workflow GitHub Actions exécutant tests, audit npm et build à chaque push sur `main`, Pull Request, lancement manuel et chaque lundi matin ;
- notifications GitHub configurées pour signaler par e-mail les workflows en échec.

### Découvrir Formaplane et roadmap
- ajout de la FAQ « Comment Formaplane s'assure-t-il que la plateforme reste fiable ? » ;
- ajout de la revue systématique de « Découvrir Formaplane » à la méthode de clôture des futurs sprints ;
- Sprint 19 repositionné sur l'optimisation UX et l'expérience mobile ;
- création autonome de missions par le formateur conservée et décalée au Sprint 20 ;
- version affichée mise à jour vers `v0.18.0`.

### Recette
- 47/47 tests automatisés validés ;
- `npm audit` : 0 vulnérabilité ;
- `npm run build` : réussi ;
- GitHub Actions : workflow Quality validé automatiquement sur `main`.


## v0.17.0 — Sprint 17 — Dashboard Admin, mini-CRM & statistiques d’utilisation — 25 août 2026

### Administration Formaplane
- ajout d’un espace Admin réservé à la plateforme, distinct des rôles internes aux organismes ;
- accès Admin protégé côté interface et côté serveur via `platform_admins` / `is_platform_admin()` ;
- durcissement final garantissant que `vincent.macor@alter-prevention.com` est le seul administrateur plateforme autorisé ;
- ajout des vues Dashboard, Mini-CRM, Utilisateurs et Organismes.

### Mini-CRM
- centralisation des demandes provenant de l’application et du site public ;
- recherche et filtres ;
- gestion des statuts, priorités et notes internes ;
- consultation du contexte utilisateur / organisme lorsqu’il existe.

### Statistiques et pilotage
- séparation claire entre comptes utilisateurs, utilisateurs OF, utilisateurs formateurs, doubles profils et organismes ;
- activité OF et formateurs calculée sur 7 jours glissants avec nombre et pourcentage ;
- suivi des formateurs ayant renseigné manuellement une disponibilité ou indisponibilité au moins une fois sur les 30 derniers jours, hors changements automatiques liés aux missions ;
- suivi du nombre de formateurs référencés dans les listings OF, moyenne et médiane par OF ;
- suivi des OF ayant ajouté au moins un formateur dans leur listing sur 30 jours ;
- suivi des missions, propositions, réponses, affectations, partages de disponibilités, e-mails et demandes support ;
- instrumentation légère des principales consultations produit ;
- ajout des courbes d’évolution avec dates visibles : inscrits, utilisateurs actifs, missions créées, fiches formateurs créées et fiches revendiquées.

### Communications « Nouveautés Formaplane »
- nouvel écran Admin pour préparer une information de nouvelle fonctionnalité ;
- ciblage Utilisateurs OF / Utilisateurs formateurs / doubles profils avec déduplication des destinataires ;
- affichage du nombre de destinataires éligibles avant envoi ;
- envoi test et confirmation avant envoi réel ;
- historique des communications avec date, contenu, populations ciblées et nombre de destinataires ;
- désabonnement spécifique aux e-mails de nouveautés, sans couper les e-mails transactionnels nécessaires au fonctionnement de Formaplane ;
- double confirmation du désabonnement ;
- préférence de réabonnement dans Paramètres avec rappel de la date du désabonnement volontaire et double confirmation ;
- conservation d’un historique des changements de préférence ;
- template d’e-mail simplifié avec bouton discret « Se connecter à mon espace » et sans logo distant dans le corps du message.

### Roadmap et clôture
- mise à jour de la version affichée vers `v0.17.0` ;
- ajout du Sprint 19 dédié à la création autonome de missions par le formateur ;
- maintien dans les évolutions envisagées de la création de mission par le formateur et des évaluations par les apprenants ;
- ajout de la règle permanente de clôture : version affichée, décision d’e-mail de nouveautés et révision des évolutions envisagées.

### Recette
- migrations Supabase appliquées ;
- Edge Function `send-feature-announcement` déployée et testée ;
- compteur de destinataires, déduplication, envoi test, désabonnement et réabonnement validés en conditions réelles ;
- accès Admin durci côté base ;
- `npm run build` : réussi.

## v0.16.0 — Sprint 16 — Landing page / site public Formaplane — 21 août 2026

### Ajouté
- nouvelle landing page publique Formaplane ;
- proposition de valeur et parcours de lecture distincts pour les organismes de formation et les formateurs indépendants ;
- sections dédiées aux fonctionnalités principales, au fonctionnement général, à la confidentialité, à la FAQ et au contact ;
- navigation interne du hero vers les contenus OF et Formateur ;
- sélecteur de création de compte OF / Formateur avec explication du fonctionnement en double profil ;
- intégration de trois schémas pédagogiques et de cinq captures produit validées.

### Présentation produit et UX
- mise en avant des disponibilités partagées, de la recherche ciblée, du réseau privé, des propositions de mission et du planning synchronisé ;
- présentation du parcours formateur avec propositions reçues et planning centralisé ;
- présentation du suivi d'une mission côté OF jusqu'à l'affectation ;
- clarification de la confidentialité des réseaux propres à chaque organisme ;
- responsive desktop / mobile validé sur l'ensemble de la landing ;
- vérification des CTA, liens, FAQ, modale de création de compte et parcours d'inscription ;
- correction des deux CTA principaux afin qu'ils mènent aux sections OF / Formateur plutôt qu'à l'inscription immédiate.

### Contact public et mini-CRM
- remplacement du bloc de contact provisoire par un formulaire public réel ;
- collecte du prénom, du nom, de l'e-mail, du profil et du message ;
- nouvelle Edge Function `submit-public-contact` pour traiter les demandes côté serveur ;
- validation serveur des champs et ajout de garde-fous anti-spam ;
- raccordement au socle `support_requests` créé au Sprint 15 ;
- distinction des demandes provenant de l'application (`source = app`) et de la landing (`source = public`) ;
- conservation du fonctionnement sécurisé des demandes authentifiées existantes ;
- notification Brevo vers `contact@formaplane.fr` avec `replyTo` vers le demandeur ;
- journalisation des notifications publiques dans `email_logs`.

### Recette
Validés en conditions réelles :
- affichage desktop de la landing ;
- responsive mobile sur l'ensemble des sections ;
- navigation OF / Formateur depuis le hero ;
- parcours de connexion et de création de compte ;
- fonctionnement de la FAQ ;
- envoi du formulaire public ;
- création de la demande dans `support_requests` avec `source = public` ;
- réception de la notification e-mail Brevo ;
- `npm run build` : réussi.

---

## v0.15.0 — Sprint 15 — Découvrir Formaplane : tutos, FAQ & contact — 21 août 2026

### Ajouté
- nouvelle rubrique **« Découvrir Formaplane »** dans les espaces Organisme de Formation et Formateur ;
- présentation pédagogique des bénéfices concrets de Formaplane selon le profil utilisateur ;
- guides pas à pas dédiés aux principaux parcours OF et formateur ;
- FAQ contextualisée avec recherche par mot-clé ;
- bloc de transparence produit avec version publiée et évolutions envisagées ;
- accès **« Nous contacter »** directement visible dans les deux menus ;
- formulaire de contact intégré à Formaplane sans ouverture de messagerie externe.

### Contact et suivi des demandes
- enregistrement des demandes utilisateur dans Supabase avant l’envoi de la notification e-mail ;
- notification automatique vers `contact@formaplane.fr` ;
- conservation du demandeur, de son e-mail, de son profil réel (OF, Formateur ou double profil), du contexte d’envoi, de l’organisme ou du formateur concerné, de la catégorie, du message et de la version Formaplane ;
- catégories structurées pour préparer le futur outil de pilotage : question générale, problème technique, compte, suggestion d’amélioration, confidentialité / données et autre demande ;
- préparation des champs de suivi futurs : statut, priorité, tags, attribution, notes internes et dates de traitement ;
- reprise et catégorisation des demandes déjà enregistrées.

### UX et pédagogie
- mise en avant du planning partagé et actualisé en temps réel afin de limiter les échanges par e-mail, SMS ou WhatsApp ;
- explication du parcours complet d’une mission côté OF : création, recherche selon disponibilités / distance / compétences, proposition, réponse du formateur et affectation ;
- clarification du caractère privé du réseau de formateurs propre à chaque organisme ;
- explication de la mise à jour automatique des indisponibilités lorsqu’une mission est affectée ;
- présentation adaptée du profil formateur afin de ne pas laisser penser aux OF qu’ils alimentent une base accessible à leurs concurrents ;
- guides présentés comme des parcours pas à pas et non comme des vidéos ;
- roadmap publique simplifiée centrée sur les évolutions utiles aux utilisateurs.

### Évolutions envisagées affichées
- amélioration continue de l’expérience utilisateur ;
- optimisation de Formaplane sur mobile ;
- enrichissement des fiches formateurs : expériences, compétences, formations et informations professionnelles ;
- stockage et partage maîtrisé des documents de référencement : CV, NDA, avis SIREN et autres justificatifs ;
- messagerie interne OF / formateur autour des sessions de formation ;
- amélioration du parcours de recherche, proposition et affectation des missions ;
- évolutions régulières issues des retours utilisateurs.

### Sécurité et données
- création des demandes via une fonction serveur afin que l’identité et les rattachements soient déterminés côté Supabase ;
- règles RLS limitant la lecture des demandes à leur propre demandeur dans l’espace utilisateur ;
- catégories normalisées par clé technique pour éviter une dépendance aux libellés visibles ;
- stockage structuré prévu pour le futur Dashboard Admin / mini-CRM sans exposer les données internes aux utilisateurs.

### Recette
Validés en conditions réelles :
- accès « Découvrir Formaplane » côté OF et côté Formateur ;
- guides, FAQ, transparence produit et roadmap publique ;
- accès direct « Nous contacter » depuis les deux menus ;
- enregistrement des demandes en base ;
- réception des notifications sur `contact@formaplane.fr` ;
- distinction du contexte OF / Formateur ;
- affichage du profil réel de l’utilisateur dans la notification ;
- `npm run lint` : 0 erreur, 2 warnings React Hooks connus ;
- `npm run build` : réussi.

---

## v0.14.0 — Sprint 14 — Harmonisation des e-mails côté OF — 21 août 2026

### Ajouté
- option commune **« Recevoir une copie de cet e-mail »** dans les parcours e-mail déclenchés depuis l’espace OF ;
- prise en charge des invitations formateurs, invitations en masse, propositions et relances de mission, affectations, désaffectations, revalidations et annulations ;
- récupération sécurisée de l’adresse de copie depuis le compte Formaplane authentifié ;
- composant réutilisable pour harmoniser l’option de copie dans l’application.

### Sécurité
- remplacement du CC identique par un e-mail de copie distinct destiné à l’utilisateur OF ;
- neutralisation dans la copie OF des liens et boutons d’action réservés au formateur ;
- maintien du message principal comme seul événement métier journalisé ;
- traçabilité de l’option de copie dans les métadonnées de l’envoi ;
- redéploiement de l’Edge Function `send-transactional-email`.

### UX
- harmonisation des fenêtres d’envoi sur le modèle de proposition de mission ;
- option e-mail Formaplane affichée en premier ;
- case de copie positionnée immédiatement sous l’option e-mail ;
- autres moyens de contact regroupés ensuite ;
- libellé adapté lorsque plusieurs e-mails sont envoyés.

### Corrigé
- cooldown d’invitation depuis le listing formateurs : prise en compte des statuts `sent` et `delivered` ;
- conservation de la réinvitation volontaire depuis la fiche formateur ;
- statut erroné « revalidation en attente » d’une mission déjà affectée lorsque seul un autre formateur devait encore revalider ;
- cohérence du statut d’affectation entre la liste des missions et le planning.

### Recette
Validés en conditions réelles :
- envoi avec et sans copie ;
- copie sécurisée reçue par l’utilisateur OF ;
- impossibilité d’utiliser la copie pour agir à la place du formateur ;
- invitation ;
- proposition / relance ;
- affectation ;
- désaffectation ;
- revalidation ;
- annulation ;
- envois simples et multiples ;
- harmonisation visuelle des fenêtres ;
- build de production réussi.

---


## v0.13.0 — Sprint 13 — Sécurisation du partage des disponibilités — 21 août 2026

### Ajouté
- délai minimal de 20 jours complets entre deux partages de disponibilités par e-mail d'un même formateur vers une même adresse destinataire ;
- contrôle côté PostgreSQL et Edge Function, indépendant de l'identifiant du contact ;
- réservation atomique avant envoi afin d'éviter les doubles envois concurrents ;
- affichage de la date et de l'heure exactes du prochain envoi autorisé ;
- possibilité pour le formateur de recevoir une copie de l'e-mail envoyé ;
- génération et téléchargement d'un PDF personnalisé des disponibilités ;
- personnalisation du PDF selon l'organisme destinataire ;
- intégration du commentaire du formateur dans le PDF ;
- séparation claire des trois modes de partage : e-mail Formaplane, PDF et réseaux sociaux.

### Sécurité et garde-fous
- impossibilité de contourner le délai de 20 jours en supprimant puis recréant un contact avec la même adresse e-mail ;
- contrôle basé sur le couple formateur + adresse e-mail normalisée ;
- blocage appliqué côté serveur et non uniquement dans l'interface ;
- maintien du téléchargement PDF même lorsqu'un destinataire est temporairement bloqué pour l'envoi par e-mail.

### UX
- contacts temporairement bloqués clairement identifiés ;
- information sur la prochaine date d'envoi possible ;
- rappel qu'un organisme inscrit peut consulter les disponibilités actualisées directement dans Formaplane ;
- invitation à encourager les organismes partenaires à utiliser Formaplane ;
- cartes contacts compactées ;
- parcours de partage réorganisé en trois parties distinctes.

### Recette
Validés :
- envoi vers un contact autorisé ;
- blocage immédiat après envoi ;
- délai de 20 jours ;
- suppression/recréation d'un contact avec la même adresse ;
- mélange de destinataires bloqués et autorisés ;
- copie facultative au formateur ;
- PDF disponible indépendamment du délai anti-spam ;
- PDF personnalisé par organisme ;
- commentaire intégré au PDF.

---

Version : 10.0
Date : 18/08/2026

------------------------------------------------------------------------

# Sprint 6 --- Moteur de missions (Terminé)

Le Sprint 6 transforme Formaplane d'un gestionnaire de formateurs en un
véritable moteur de gestion des missions.

## Mini Sprint 6.1 --- Base de données

### Ajouts

-   Création de la table `missions`
-   Création de la table `mission_dates`
-   Création de la table `mission_formateurs`
-   Relations entre les trois tables
-   Contraintes d'intégrité
-   Préparation de l'architecture multi-organismes

------------------------------------------------------------------------

## Mini Sprint 6.2 --- Gestion des missions

### Fonctionnalités

-   Création d'une mission
-   Modification d'une mission
-   Suppression d'une mission
-   Duplication d'une mission
-   Gestion de plusieurs dates
-   Bandeau récapitulatif de la mission
-   Écran unique de gestion

------------------------------------------------------------------------

## Mini Sprint 6.3 --- Recommandation des formateurs

### Ajouts

-   Classement automatique
-   Calcul des distances
-   Filtres multicritères
-   Sélection multiple des compétences
-   Sélection multiple du matériel
-   Affichage des résultats recommandés

------------------------------------------------------------------------

## Mini Sprint 6.4 --- Workflow métier

### Nouveau cycle

Sélection → Proposition → Acceptation → Affectation

### Nouveaux statuts

-   selectionne
-   proposition_envoyee
-   accepte
-   refuse
-   affecte

### Ajouts

-   Simulation des réponses
-   Historique des dates
-   Désaffectation

------------------------------------------------------------------------

## Mini Sprint 6.5 --- Conflits et planning intelligent

### Nouveautés

-   Distinction Option / Mission
-   Confidentialité entre organismes
-   Statut `indisponible_affecte_ailleurs`
-   Retour automatique à `accepte`
-   Affectation unique par mission
-   Fusion automatique du planning

Priorité d'affichage :

1.  Mission
2.  Option
3.  Indisponible déclaré
4.  Disponible
5.  Non renseigné

------------------------------------------------------------------------

# Architecture

-   Nouvelle séparation entre disponibilités déclarées et engagements de
    mission
-   Centralisation de la logique métier dans les services
-   Calcul dynamique du planning

------------------------------------------------------------------------

# Interface

Améliorations :

-   Bandeau mission compact
-   Réorganisation des panneaux
-   Filtres multiples
-   Liste des formateurs allégée
-   Modification des missions
-   Meilleure ergonomie générale

------------------------------------------------------------------------

# Résultat

À l'issue du Sprint 6, Formaplane permet :

-   de créer une mission ;
-   de rechercher les meilleurs formateurs ;
-   de proposer une mission ;
-   de suivre les réponses ;
-   d'affecter un formateur ;
-   de sécuriser les conflits ;
-   d'afficher automatiquement les Options et les Missions dans le
    planning.

Le Sprint 6 constitue la première version opérationnelle du moteur de
missions.

------------------------------------------------------------------------

# Prochaine étape

Sprint 7 --- Tableau de bord des missions.


------------------------------------------------------------------------

# Version corrective v0.6.1

- Refonte de la page Mission.
- Consultation d'une mission sur une page dédiée.
- Filtres identiques au listing.
- Tri par proximité.
- Affichage du lieu réellement reconnu.
- Accès à la fiche formateur dans un nouvel onglet.
- Correction du calcul des distances entre le listing et les missions.


------------------------------------------------------------------------

# Sprint 7 — Vues opérationnelles des missions (Terminé)

Le Sprint 7 transforme Formaplane en un véritable outil de planification quotidien.

## Mini Sprint 7.1 — Nouvelle architecture

### Ajouts

- Nouvelle navigation (Accueil, Planning, Missions, Formateurs, Carte, Paramètres)
- Création des nouvelles pages principales
- Planning mensuel des missions
- Synthèse mensuelle
- Navigation entre les mois

------------------------------------------------------------------------

## Mini Sprint 7.2 — Polish UI

### Améliorations

- Planning compact affichable sans scroll vertical
- Déplacement des commandes du calendrier dans la colonne de droite
- Compteur du nombre de missions par journée
- Une seule étiquette affichée par cellule
- Suppression des horaires sur les étiquettes du calendrier
- Optimisation de la densité d'affichage
- Harmonisation générale de l'interface

### Missions

- « Intitulé de la mission » devient « Code interne de session »
- « Lieu » devient « Nom du site » (facultatif)
- Calcul de proximité basé exclusivement sur l'adresse, le code postal et la ville

------------------------------------------------------------------------

# Résultat

À l'issue du Sprint 7, Formaplane dispose :

- d'une navigation moderne ;
- d'un planning mensuel opérationnel ;
- d'une interface optimisée pour la planification ;
- d'une recherche géographique plus fiable grâce à l'utilisation de l'adresse structurée.

------------------------------------------------------------------------

# Prochaine étape

Sprint 8 — Comptes formateurs.
------------------------------------------------------------------------

# Sprint 8 — Comptes, espaces et collaboration multi-organismes (Terminé)

Le Sprint 8 fait évoluer Formaplane vers une véritable plateforme multi-utilisateurs et multi-organismes. Un même compte peut désormais disposer d'un espace organisme de formation, d'un espace formateur, ou des deux.

## Authentification et sécurité

- Connexion et déconnexion avec Supabase Auth.
- Création de compte organisme.
- Création de compte formateur.
- Mot de passe oublié et réinitialisation sécurisée.
- Déconnexion après modification du mot de passe.
- Affichage / masquage du mot de passe sur les formulaires concernés.
- Gestion de session et routage selon le contexte utilisateur.
- Choix de l'espace pour les utilisateurs ayant une double casquette OF + formateur.

## Espace formateur

- Revendication sécurisée d'une fiche formateur existante.
- Rattachement d'un profil formateur à un compte utilisateur sans duplication.
- Tableau de bord formateur.
- Consultation et modification du profil professionnel.
- Consultation et modification des disponibilités.
- Consultation de l'historique des disponibilités.
- Consultation des propositions de mission.
- Consultation des missions.
- Planning formateur.
- Navigation dédiée à l'espace formateur.

## Gouvernance des disponibilités

- Les disponibilités sont rattachées au profil formateur.
- Elles peuvent être modifiées depuis l'espace formateur ou depuis un organisme autorisé.
- Les modifications sont historisées.
- L'origine d'une modification est affichée de façon adaptée :
  - le formateur peut identifier l'organisme ayant effectué une modification ;
  - l'OF auteur voit « Vous » ;
  - un autre OF voit une formulation neutre afin de préserver la confidentialité.
- Les notes de disponibilité respectent également les règles de propriété et de confidentialité.

## Propositions de mission

- Un formateur peut consulter les propositions qui lui sont adressées.
- Il peut accepter ou refuser une proposition.
- Les propositions et réponses sont intégrées au workflow métier existant.
- Les propositions publiques préparées au Sprint 8.2 restent compatibles avec les formateurs non encore inscrits.

## Réseau de formateurs et multi-organismes

- Création de la relation `organization_trainers`.
- Une même fiche formateur peut être référencée par plusieurs organismes.
- Recherche globale de formateurs existants.
- Ajout d'un formateur existant au réseau d'un OF sans créer de doublon.
- Les données communes du profil restent partagées.
- Les informations propres à chaque organisme restent cloisonnées.
- Inscription d'un nouvel organisme avec création de son espace.
- Adaptation progressive des missions au fonctionnement multi-organismes.

## Confidentialité des missions externes

Correction et sécurisation du comportement lorsqu'un formateur est affecté par un autre organisme :

- l'OF propriétaire de la mission voit normalement l'état « Mission » ;
- les autres OF voient uniquement « Indisponible » ;
- aucune information sur la mission externe, son client ou l'organisme concerné n'est révélée ;
- le moteur de recommandation conserve l'information nécessaire pour empêcher les doubles affectations sans exposer les données confidentielles.

Une RPC sécurisée `get_trainer_mission_commitments_safe` fournit uniquement les informations minimales nécessaires au calcul des disponibilités.

## Validation

La batterie de tests multi-organismes a validé notamment :

- accès d'une même fiche formateur par deux OF ;
- cloisonnement des informations propres à chaque OF ;
- double casquette OF + formateur ;
- modification des disponibilités depuis l'espace formateur et visibilité côté OF ;
- propositions et réponses de mission ;
- affectation d'une mission ;
- confidentialité d'une affectation réalisée par un autre OF ;
- affichage « Indisponible » chez l'OF tiers au lieu de « En mission ».

`npm run lint` : aucune erreur bloquante, un avertissement React Hook restant dans `usePlanningAvailability.js`.

`npm run build` : build de production validé.

------------------------------------------------------------------------

# Résultat du Sprint 8

Formaplane dispose désormais des fondations nécessaires à son fonctionnement SaaS multi-organismes :

- comptes utilisateurs réels ;
- authentification ;
- espaces OF et formateur ;
- double casquette avec un compte unique ;
- profil formateur revendicable ;
- réseau de formateurs partagé sans duplication ;
- disponibilités pilotables et historisées ;
- réponses aux propositions ;
- inscription d'organismes ;
- confidentialité inter-organismes ;
- missions et indisponibilités compatibles avec plusieurs OF.

------------------------------------------------------------------------

# Prochaine étape

Sprint 9 — Notifications, relances et automatisations.


------------------------------------------------------------------------

# Sprint 9 — Nom et identité Formaplane (Terminé)

## Identité produit

- Adoption officielle du nom **Formaplane**.
- Renommage technique du projet.
- Ajout des ressources de marque et harmonisation visuelle.
- Préparation des domaines `formaplane.fr` et `formaplane.com`.
- Mise en service de l'adresse `contact@formaplane.fr`.
- Dépôt de la marque engagé.

------------------------------------------------------------------------

# Sprint 10 — Préparation bêta et consolidation métier (Terminé)

Version de clôture : **v0.10.0**.

## Confidentialité et multi-organismes

- Sécurisation de la recherche globale des formateurs.
- Renforcement des RLS.
- Séparation de la localisation privée OF et de la localisation globale revendiquée.
- Durcissement des privilèges de `organization_trainers`.

## Référentiels

- Ajout du catalogue de compétences.
- Ajout du catalogue de matériel.
- Normalisation des compétences historiques.

## Comptes et paramètres

- Amélioration des informations de compte et d'organisation.
- Ajout du parcours de suppression de compte avec garde-fous et Edge Function dédiée.

## Workflow missions

- Historique détaillé des actions mission / formateur avec auteur.
- Gestion explicite des options acceptées.
- Désistement d'une option par le formateur.
- Historique formateur avec filtres.
- Fiche contact de l'organisme côté formateur.
- Revalidation après modification des conditions d'une mission.
- Blocage de l'affectation tant qu'une revalidation nécessaire est en attente.
- Commentaires rattachés aux actions d'historique.
- Affectation atomique : le formateur retenu est affecté et les autres options sont clôturées en `mission_pourvue`.
- Suppression définitive du statut mission `brouillon` au profit de `a_pourvoir`.

## Planning et ergonomie

- Simplification de la synthèse du planning OF.
- Masquage des missions annulées dans le planning.
- Liens directs vers la fiche mission depuis le planning et les disponibilités formateur.
- Amélioration des états et messages liés aux revalidations.

## Recette

Les parcours principaux ont été rejoués et validés : proposition simple, options concurrentes, affectation, mission pourvue ailleurs, désistement, désaffectation, revalidation, historiques/commentaires, plannings et création directe en `À pourvoir`.

# Prochaine étape

Sprint 11 — Brevo et e-mails transactionnels.

# Sprint 11 — Communications transactionnelles et consolidation des workflows métier (Terminé)

## Infrastructure e-mail

- Mise en place et consolidation des e-mails transactionnels Formaplane.
- Déploiement des fonctions Supabase nécessaires aux notifications métier.
- Harmonisation des e-mails envoyés aux formateurs et aux organismes de formation.
- Liens d'action et liens profonds vers les missions concernées.
- Gestion différenciée des destinataires disposant déjà d'un compte Formaplane et des destinataires externes.
- Invitation à créer un compte lorsque le destinataire n'est pas encore inscrit.

## Propositions de mission

- Envoi d'une proposition par E-mail Formaplane ou déclaration d'une information transmise par un autre canal.
- Acceptation ou refus possible depuis un lien public pour un formateur sans compte.
- Notification de l'OF après réponse du formateur.
- Commentaires de réponse conservés dans le workflow.
- Une mission déjà pourvue ne peut plus être acceptée depuis un ancien lien.

## Affectation et désaffectation

- L'OF choisit le canal utilisé pour informer le formateur.
- E-mail Formaplane proposé par défaut, avec possibilité d'utiliser un canal externe.
- Notification d'affectation adaptée au statut de compte du formateur.
- Désaffectation avec information du formateur et conservation de la cohérence métier.
- Les autres options sont clôturées lorsqu'un formateur est affecté.

## Modification importante et revalidation

- Les modifications importantes d'une mission engagée déclenchent une revalidation des formateurs concernés.
- L'OF choisit le canal d'information.
- Présentation des nouvelles conditions au formateur.
- Acceptation ou refus depuis Formaplane ou depuis un parcours public lorsque nécessaire.
- Notification de l'OF après réponse.
- Lorsqu'un formateur est finalement affecté, les autres demandes de revalidation deviennent non actionnables et la mission est indiquée comme pourvue.

## Annulation

- Workflow d'annulation consolidé.
- Information du formateur selon le canal choisi.
- E-mail d'annulation enrichi pour les formateurs ayant un compte.
- Remise en cohérence du planning et des disponibilités après annulation.

## Désistement formateur

- Désistement possible depuis une option acceptée.
- Désistement également possible après affectation.
- Commentaire facultatif.
- Notification de l'OF.
- Si le formateur affecté se désiste, son affectation est libérée et la mission redevient à pourvoir lorsque son état le permet.
- Le bouton du mail OF ouvre directement la mission concernée.

## Recette Sprint 11.9

Les parcours critiques ont été testés de bout en bout :

- proposition à un formateur avec compte ;
- proposition à un formateur sans compte ;
- acceptation et refus ;
- affectation et désaffectation ;
- modification importante acceptée ou refusée ;
- annulation d'une mission ;
- désistement avant et après affectation ;
- plusieurs formateurs intéressés puis mission pourvue ;
- liens contenus dans les e-mails ;
- canaux externes sans envoi automatique d'e-mail Formaplane.

Résultat : recette fonctionnelle validée avant clôture du Sprint 11.

------------------------------------------------------------------------

# Sprint 12 — Partage des disponibilités formateur (Terminé)

Version de clôture prévue : **v0.12.0**.

## Carnet de contacts OF

- Création d'un carnet de contacts propre à chaque formateur.
- Ajout et suppression de contacts.
- Sélection d'un ou plusieurs destinataires avant partage.
- Distinction entre OF inscrits sur Formaplane et contacts externes.
- Affichage du statut de référencement du formateur dans le réseau de l'OF.

## Sélection et aperçu

- Sélection d'un ou plusieurs mois à communiquer.
- Exploitation des disponibilités réelles du planning.
- Aperçu avant envoi.
- Présentation adaptée au destinataire : Disponible, Indisponible, Option avec votre organisme et signalement neutre d'options auprès d'autres organismes.

## E-mails de partage

- Envoi via l'infrastructure transactionnelle Formaplane / Brevo.
- Planning directement visible dans l'e-mail.
- Message facultatif commun à tous les OF.
- Message personnalisable contact par contact.
- Liens adaptés aux OF inscrits vers la fiche ou la recherche du formateur.
- Invitation à découvrir Formaplane pour les OF non inscrits.
- Consultation des disponibilités sans obligation de créer un compte.

## Historique et délivrabilité

- Journalisation des partages dans `email_logs`.
- Conservation du destinataire et des mois partagés.
- Affichage du dernier partage par contact.
- Suivi de l'état d'envoi et de délivrabilité Brevo.
- Conservation de la date de délivrance lorsque disponible.

## Partage public

- Sélection d'un mois pour une publication publique.
- Génération d'un visuel aux couleurs de Formaplane.
- Mise en avant de Formaplane dans le contenu généré.
- Texte de publication proposé puis librement modifiable.
- Sélection des compétences à mettre en avant.
- Intégration des compétences sélectionnées au visuel et au texte.

## Recette

Les parcours de partage privé et public ont été testés fonctionnellement. Les liens profonds, les messages personnalisés, la délivrabilité, l'historique des mois partagés, le texte modifiable, la sélection des compétences et la génération du visuel ont été validés.

# Prochaine étape

Sprint 17 — Dashboard Admin, mini-CRM & statistiques d'utilisation.

## V1.2.1 — Correctif disponibilités (livré le 15 octobre 2026)

Les statuts ne sont confirmés qu'après réponse du serveur. Les erreurs de réseau et de session sont distinguées, avec reprise manuelle et rechargement au retour du réseau. Aucune synchronisation hors connexion. Dossier : `docs/sprints/v1.2.1/PLAN.md`.

## Historique de préparation — 30 décembre 2026 · Refonte du site public

Candidate SEO/GEO et présentation actuelle de Clementplane : 17 pages, guides et navigation mobile. Voir `docs/sprints/site-vitrine/ACCEPTANCE.md`. Production non modifiée à ce stade.

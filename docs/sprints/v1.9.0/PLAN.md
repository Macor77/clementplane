# Espace formateur V1.9.0 · audit et plan de réalisation

## Point de départ du 3 décembre 2026

Le dépôt Macor77/clementplane et le déploiement Vercel de production dpl_7npzWVvHmNVTJJ2Nme77Q6n6c94L correspondent au commit ae9713a74910ec6ac1deb957e944c6a929660e7b, version 1.8.0. GitHub liste 42 branches et aucune PR ouverte au début du travail. Le correctif OF du dossier professionnel est intégré. Le projet Supabase Clementplane visible est celui de production. Les contrôles utilisent des données fictives, Chromium et des services locaux ou simulés.

## Inventaire de navigation

| Entrée de la version 1.8.0 | Destination du sprint | Comportement à préserver |
| --- | --- | --- |
| /formateur/espace | Agenda → Planning | Redirection après connexion, accès aux prochaines missions, aux dates, aux options et à la fiche. |
| /formateur/planning | Agenda → Planning | Mois initial, lecture du détail d’une journée, liens natifs, client final, donneur d’ordre, options acceptées avant affectation et filtre OF. |
| /formateur/disponibilites | Agenda → Mes disponibilités | Visualisation et saisie, notes, historique, statut serveur, reprise réseau, journées occupées par une mission. Les valeurs déclarées sont dispo, indispo ou vides. |
| /formateur/propositions | Missions → Propositions reçues | Proposition envoyée et demande de revalidation en attente, historique, conflits entre options, accepter/refuser, commentaires et contact OF. |
| /formateur/missions et routes enfants | Missions → Toutes mes missions | Interventions personnelles et reçues, détail, contact, désistement, création, modification et annulation selon le statut. |
| /formateur/statistiques, /formateur/bilans/:id | Missions → Statistiques et Bilans à compléter | Même calcul, dates de fin, bilan personnel ou partagé, bilans conservés, CA réalisé, frais privés, objectifs et graphiques. |
| /formateur/mes-of | Mes OF → Mes contacts | Carnet privé, coordonnées, statut sur Clementplane, invitations, délais de relance et ajout depuis une mission personnelle. |
| /formateur/partage-disponibilites | Mes OF → Partager mes disponibilités | Calendrier et destinataires, copie, confirmations et historique du service existant. |
| /formateur/dossier | Mon profil → Mes documents et Mes OF → Partager mes documents / Mes partages | Même page protégée et API privée, contrôle du second facteur, accord, dépôt, copie PDF, versions, alertes, choix de notification, invitations, révocation. |
| /formateur/profil | Mon profil → Ma fiche | Identité, adresse, compétences, matériel et informations professionnelles. |
| /formateur/parametres | Paramètres | Compte, e-mail, préférences réelles, suppression, choix d’espace, calendrier Google, pilote Microsoft et déconnexion. |
| /formateur/decouvrir, #contact | Paramètres → Aide et découverte | Tutoriels, FAQ, actualités et contact. Liens juridiques publics et liens OAuth conservés. |

## Risques et choix techniques

- Le préfixe /formateur appartient aussi à l’OF pour les fiches view/edit/new. Étendre uniquement les routes personnelles explicitement reconnues. Maintenir les URL du dossier pour conserver les protections HTTP et les exclusions du service worker.
- Les préférences du planning et du repli sont isolées par compte. Aucun jeton, commentaire, document, coordonnée ou contenu de formulaire dans le cache d’interface.
- Un seul jeu de données authentifié alimente l’agenda, les listes et les compteurs. Distinguer une source indisponible d’un résultat vide, invalider après confirmation de mutation et actualiser les propositions pendant l’utilisation. Une revalidation appartient à la liste existante des réponses attendues. Une option acceptée reste distincte.
- Réutiliser la règle d’échéance du dossier (expiration passée ou dans les 30 jours). Sa politique d’accès et le déploiement FirstHeberg restent sous le contrôle du service existant.
- Le mécanisme PWA en 1.8.0 appelle immédiatement updateServiceWorker(true). Protéger les saisies lors des mises à jour et de la navigation. Les deux fournisseurs de calendrier conservent leurs propres règles d’activation.
- Priorité aux tests sur le vrai bundle avec API fictives et services jetables. Une prévisualisation de recette doit empêcher les échanges métier avec la production.

## Lots et vérifications

### Task 1: Agenda et disponibilités

Reprendre TrainerPlanning et TrainerAvailability. Créer trois vues avec préférences par compte et filtres, jour ouvrable même sans événement, légende textuelle, traitement distinct des options acceptées et des propositions. Conserver les liens natifs et les détails de session. Visualiser les disponibilités en lecture seule et ouvrir l’éditeur existant sur la bonne date. Tester les jours aux frontières de mois, les filtres et les anciens liens.

### Task 2: Navigation, données et actions à traiter

Créer une navigation formateur imbriquée à cinq entrées, barre mobile, raccourcis et compteurs. Centraliser les lectures authentifiées, l’identité de session et les invalidations. Rediriger l’ancienne page d’accueil. Vérifier rôle double, liens directs, onglets, nouvelle proposition, changement de compte, déconnexion/reconnexion et sources indisponibles.

### Task 3: Missions, partenaires et dossier

Conserver la gestion, les filtres et l’historique des propositions. Offrir filtres de mission, fiches contact et liens préfiltrés. Donner des entrées directes vers la pièce, le partage et les accès via le même dossier avec ses contrôles. Réutiliser le calcul existant et les lignes de bilans dans le nouvel onglet.

### Task 4: Paramètres, découverte et saisies

Regrouper les réglages réels. Offrir le parcours facultatif en cinq étapes à la première connexion et une fois pour les comptes existants, puis depuis les paramètres. Protéger les modifications en cours, la mise à jour et les liens légaux et OAuth.

### Task 5: Recette et livraison

Exécuter les contrôles du dépôt et les nouveaux parcours. Vérifier 320/390 px et ordinateur, captures fictives, caches PWA, OF et administration. Préparer l’aperçu isolé, le compte rendu, la procédure de recette, la publication après accord et le retour arrière.

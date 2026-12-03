# Livraison de la V1.9.0 · espace formateur

**Production le 3 décembre 2026 à 21 h 46 (Paris).** [Résultats et vérifications restantes](CLOSURE.md)

**Avant la publication** · Version candidate sur la [PR de recette nº 36](https://github.com/Macor77/clementplane/pull/36). La production vérifiée en début de sprint correspond à la V1.8.0, commit `ae9713a74910ec6ac1deb957e944c6a929660e7b`, déploiement `dpl_7npzWVvHmNVTJJ2Nme77Q6n6c94L`.

## Modifications et critères de recette

| Périmètre | Vérification réalisée | Preuve |
| --- | --- | --- |
| Accueil, menus et actions | Agenda par défaut, cinq entrées, ancienne adresse conservée, compteurs, repli, fermeture et réapparition du bandeau, parcours de découverte facultatif. | [Parcours navigateur](../../../tests/e2e/specs/23-trainer-navigation.spec.js) |
| Planning et disponibilités | Mois, semaine, liste, journée, filtres mémorisés par compte, navigation au clavier et statuts déclarés. Conservation de la note après une erreur et validation au prochain essai. | [Recette à 320, 390 et 1 440 px](../../../tests/e2e/specs/13-trainer-agenda.spec.js) |
| Missions, bilans et indicateurs | Lecture par pages en cas de compte volumineux, accès direct à une mission, tri des bilans par date de fin. Les calculs du chiffre d’affaires réalisé, des frais et de la participation réutilisent les règles en service. | [Tests de statistiques](../../../tests/e2e/specs/19-trainer-statistics.spec.js) · [Lecture de 1 205 résultats](../../../src/services/__tests__/navigationPagination.test.js) |
| OF, profil et dossier | Contacts et missions préfiltrées, dossier privé, dépôt, versions, téléchargement et gestion des partages par le service existant. Les règles d’accès du second facteur s’appliquent aux mêmes personnes. | [Parcours du dossier](../../../tests/e2e/specs/20-professional-dossier.spec.js) · [Recette sur données fictives](RECETTE.md) |
| Cloisonnement | Le nouveau regroupement de revalidations s’exécute avec les droits de l’appelant et appelle des fonctions déjà limitées au formateur connecté. Les espaces OF et administrateur gardent leurs propres menus. | [Contrat SQL avec deux comptes et un anonyme](../../../tests/contracts/trainerNavigationSql.test.js) · [Contrôles des rôles et des routes](../../../tests/e2e/specs/23-trainer-navigation.spec.js) |
| PWA et formulaires | Protection des modifications lors d’une navigation, retour d’onglet, installation depuis l’adresse officielle et changement de service worker avec une saisie en cours. | [Installation](../../../tests/e2e/specs/05-pwa-shell.spec.js) · [Saisie en cours](../../../tests/e2e/specs/10-form-tab-return.spec.js) · [Mise à jour à deux onglets](../../../tests/e2e/specs/24-trainer-pwa-update.spec.js) |
| Présentation et accessibilité | Dix captures et vérification automatisée WCAG A/AA sur les cinq écrans principaux à 390 et 1 440 px. Aucune anomalie détectée sur ces écrans et aucun débordement horizontal constaté. Le calendrier a aussi été parcouru à 320 px. | [Galerie](RECETTE.md#captures-des-cinq-rubriques) |

Les propositions sont relues à l’affichage puis environ chaque minute lorsque l’application est visible. Les missions personnelles, les bilans et les échéances sont actualisés sur leurs modifications et périodiquement. La détection d’un nouveau besoin de réponse s’appuie sur l’identité de la proposition ou de la revalidation, y compris si le total est identique. Un échec du service documentaire ne transforme pas un contenu privé en un compteur affiché à zéro.

## Environnements vérifiés

Les **453 tests unitaires et de contrat** et les **100 parcours Chromium** ont réussi sur le candidat local. La recette interactive a également réussi un essai de bout en bout avec simulation d’une proposition, réponse, création de mission, bilan, dépôt et téléchargement d’une pièce fictive. Les suites SQL ont vérifié les droits, les agendas, les bilans et la revalidation dans des bases jetables.

- Bundle applicatif standard et bundle de recette isolé. Le second s’active uniquement pour la prévisualisation Vercel de la branche dédiée, ou explicitement en local. Il fonctionne avec un profil fictif et empêche les requêtes vers les services externes.
- Tests sur Chromium avec écrans mobiles émulés et sur PostgreSQL jetable. Les parcours Google et Microsoft vérifient les écrans, séquences et autorisations sur services simulés. Le pilote Microsoft conserve son périmètre.
- Le contrôle local du service dossier a exécuté 38 cas avec succès. Deux essais demandent chacun un composant antivirus dédié au test. Leur exécution demande un démon ClamAV et sa signature bénigne de recette.
- Le lint ne relève aucune erreur. Deux avertissements de dépendances de hooks existaient avant la refonte. L’audit npm franchit le seuil du dépôt, fixé à la sévérité élevée. Neuf signalements modérés restent présents dans les dépendances existantes.
- La manipulation avec VoiceOver ou TalkBack et l’installation sur un téléphone physique restent à vérifier. Les données, partages, comptes de calendrier et destinataires de production ont été exclus de la recette.

## Publication après accord de Vincent

1. Relever le commit courant de `main`, la tête de la PR et le dernier déploiement Vercel de production. Vérifier la réussite de **Quality** sur le candidat approuvé. Si `main` a évolué, intégrer les changements sur la branche et rejouer les parcours touchés avant publication.
2. Sur le projet Supabase Clementplane, examiner l’historique des migrations et la définition éventuelle de `public.get_my_navigation_revalidations()`. Appliquer uniquement [la migration additive du sprint](../../../supabase/migrations/20261203173000_trainer_navigation_revalidations.sql) si elle manque. Elle installe une fonction de lecture, sans écriture sur les tables ni transformation de données. Vérifier les droits du rôle authentifié et l’absence de droit pour le rôle anonyme. Aucun changement de service documentaire, de drapeau calendrier, de secret ni de tâche planifiée n’est requis.
3. Fusionner le candidat approuvé sur `main`. Suivre le déploiement **Production** du projet Vercel `clementplane` jusqu’à **Ready** et vérifier le commit ainsi que les alias officiels. Le build normal utilise la configuration métier existante et produit le manifeste, le service worker et les pages de retour OAuth.
4. Sur l’adresse officielle, vérifier la version **V1.9.0** dans Paramètres, l’accueil Agenda, l’ancienne adresse `/formateur/espace`, les liens de mission et les menus OF/administrateur avec les comptes autorisés. Contrôler que les en-têtes du service worker et de l’HTML permettent leur revalidation. Vérifier le chargement du dossier et son contrôle d’accès, puis les compteurs sans effectuer d’action sur un vrai dossier.
5. Contrôler l’icône déjà installée sur téléphone et une ouverture depuis le navigateur. Avant **cette première bascule**, terminer les saisies dans les onglets ouverts en V1.8.0. Leur JavaScript utilise encore l’ancienne politique de rechargement. Vérifier la réception de la V1.9.0 après réouverture depuis l’icône, sans désinstallation ni effacement de stockage. Relever l’appareil, le navigateur, la version affichée et le déploiement.
6. Surveiller les premières erreurs frontend et les durées des lectures de propositions, de bilans et d’échéances. Consigner le déploiement, la vérification des appareils et le verdict dans le dossier du sprint avant la clôture.

## Retour arrière

1. Relever la version active et le dernier déploiement de production sain avant l’opération. En cas de régression bloquante, restaurer ce déploiement via le rollback Vercel du projet Clementplane. Vérifier que les alias officiels servent à nouveau ce déploiement.
2. Contrôler l’ancien menu formateur, une fiche mission, l’ouverture du dossier et les espaces OF/administrateur. Vérifier le manifeste et le service worker sur l’adresse officielle, puis la version après réouverture de la PWA. Conserver les données de navigation et les saisies locales.
3. La fonction SQL additive peut rester en place avec ses droits restreints puisque la V1.8.0 ne l’appelle pas. Si son retrait est requis ultérieurement, vérifier les dépendances et la version servie aux clients avant une migration séparée. Le retour frontend conserve les missions, les bilans et les documents enregistrés.
4. Aligner `main` avec la version restaurée par un commit de rétablissement vérifié, puis consigner l’incident et la version réellement servie. Rejouer le scénario en cause avant toute nouvelle publication.

[Correspondance des menus et audit initial](PLAN.md) · [Recette utilisateur et captures](RECETTE.md)

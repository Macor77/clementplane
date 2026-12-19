# Facturation · recette du socle du 10 décembre 2026

**Architecture validée par Vincent le 10 décembre pour le développement isolé** — rattacher chaque facture à l'entreprise juridique émettrice. Un formateur reçoit une habilitation sur cette entreprise. La suppression de son compte révoque son accès et préserve les pièces émises. L'entité OF existe dans le modèle pour le futur ERP. Les contrôles du premier parcours exigent une entreprise de type formateur.

## Ce qui fonctionne

Le dossier [SQL de recette](../../../supabase/operations/billing/) est en dehors des migrations automatiques. Son installation demande un marqueur de base de recette. Le schéma privé `billing` reste absent des schémas servis par PostgREST. Une façade de recette, `billing_api`, publie deux vues et quatre commandes sous les droits de l'appelant. Seul le serveur PostgREST de test expose cette façade. Aucun parcours utilisateur, worker ou transport externe ne l'appelle.

| Objet | Décision testée |
|---|---|
| Entreprise et membres | Unicité du SIREN, rattachement explicite, propriétaire, éditeur ou lecteur. Le provisionnement et la reprise de série sont réservés à l'opérateur. Aucun droit financier déduit d'un contact client, d'un rôle OF ou d'un rôle d'administration de plateforme. |
| Client | Identité et conditions indépendantes du réseau OF. Les clefs étrangères composites imposent le même émetteur pour client, facture, pièce et document rectifié. |
| Brouillon | Plusieurs enregistrements autorisés avec contrôle de révision. Une clé de commande rejouée restitue son résultat initial. Une commande différente qui réutilise la même clé est rejetée. |
| Émission fictive | Dans une transaction, verrou du document puis de la série, calcul en décimal, numéro, instantané émetteur/client/lignes/conditions, archive et événement. Remises en pourcentage, quantité et PU à quatre décimales, arrondi HT et TVA au centime par ligne. Le futur rendu et le XML devront reproduire la même convention. |
| Référence et avoir | Numéro par émetteur, série continue commune aux documents du candidat, sans remise à zéro annuelle. L'avoir ou la correction référence une pièce émise du même client et émetteur. Les montants de l'avoir sont des valeurs absolues qualifiées par le type. Le lettrage et les limites cumulées de crédit relèvent de #41. |
| Portabilité | Export JSON du propriétaire avec second facteur, paramètres, clients, documents, séries, journal, historique des habilitations, exportations et octets de chaque archive avec SHA-256. Export de petite volumétrie réalisé en un instantané de lecture. |
| Cloisonnement | Les mutations s'exécutent avec un rôle dédié, sans connexion ni contournement de RLS. Le trigger interne d'audit écrit seulement les événements de provisionnement. Une mutation ordinaire ne dispose d'aucun droit d'administration. |
| Pièces émetteur | Les données figées et les archives ne dépendent pas de la survie d'une mission, d'une fiche client modifiable ou d'un compte Auth. Le format testé est une archive JSON de simulation. |

### Matrice de permissions

| Identité | Lecture des brouillons et pièces | Création / émission fictive | Export financier |
|---|---|---|---|
| Propriétaire formateur habilité A | A | A | A, avec AAL2 |
| Éditeur formateur A | A | A | Refusé |
| Lecteur formateur A | A | Refusé | Refusé |
| Formateur habilité B | B | B | B si propriétaire avec AAL2 |
| OF seul, même destinataire ou membre provisionné sans profil formateur | Refusé | Refusé | Refusé |
| Compte mixte OF + formateur A | A via habilitation formateur | A | A selon rôle |
| Administrateur plateforme sans habilitation, accès anonyme | Refusé | Refusé | Refusé |

Le choix d'espace actuel est une préférence de navigation dans `AuthContext.jsx`. La base vérifie le profil courant et l'habilitation à l'émetteur à chaque commande. Un membre cumulant plusieurs rôles peut exercer ses droits de formateur sur son émetteur. Un changement d'écran ne constitue pas un changement d'identité.

### Reprise de numérotation

**19 décembre 2026 · exercice isolé.** La préparation de la série reste réservée à l’opérateur. Le [contrôle de reprise](../../../tests/billing/pilot_series.py) utilise uniquement le serveur PostgreSQL jetable de la recette. Il refuse un serveur différent, un pilote actif, une place ouverte ou une entreprise de l’espace OF. Le propriétaire doit figurer parmi les places fermées. Aucun accès ne s’ouvre lors du contrôle ou de l’initialisation.

1. Rapprocher séparément l’identifiant de l’entreprise et son SIREN, son historique et l’accord de l’émetteur. Pour une première pièce, indiquer le premier numéro attendu sans fournir d’historique. Pour une reprise, relever le dernier numéro complet et sa date, faire confirmer la fin d’utilisation de la série dans le précédent logiciel et le rapprochement des pièces. Conserver les justificatifs et la correspondance avec les anciennes pièces hors des journaux de test.
2. Préciser le préfixe, la largeur minimale du compteur et le prochain numéro convenu indépendamment. Le modèle d’essai accepte une seule série continue par émetteur. Le préfixe comporte de 1 à 24 lettres latines non accentuées, chiffres, tirets ou barres obliques et se termine par un séparateur ou une lettre. Le compteur accepte de 1 à 15 chiffres pour conserver une représentation numérique exacte dans les exports JSON. Les séries multiples, les changements automatiques de préfixe et les autres formats demandent une étude séparée.
3. Dans un test, constituer un `SeriesPlan` fictif et appeler `check_series(cluster, plan)` en lecture seule. La reprise de `FA-0099` sur quatre chiffres donne `FA-0100`. La largeur s’étend lors du passage de `FA-9999` à `FA-10000`. Le contrôle compare les deux calculs, côté opérateur et côté serveur. Les références externes connues ne déterminent jamais le numéro initial.
4. Appeler `initialize_series(cluster, plan)` sur le même environnement jetable. Les contrôles sont rejoués sous verrou. Un second démarrage identique retrouve la série et son entrée d’audit. Un écart, une série supprimée dont l’historique existe ou une première émission déjà enregistrée interdisent la réinitialisation. Le rapport technique ne contient aucun identifiant, numéro de facture ou nom.

L’aperçu en lecture seule est limité aux propriétaires et éditeurs habilités du pilote. L’émission relit le compteur sous verrou. Une référence externe de la même entreprise, au même format et supérieure au dernier numéro confirmé, suspend l’émission pour rapprochement. L’opération inverse refuse une référence déjà émise dans Clementplane. Aucun numéro n’est sauté pour contourner le conflit. Les références libres ou d’un autre format demandent un rapprochement humain. Les attestations de la recette sont simulées, sans connexion à un logiciel tiers.

Les scripts candidats sont reconstruits sur base vierge. Ne pas rejouer le socle initial sur une base existante. Les [essais opérateur](../../../tests/billing/test_pilot_series.py) et les [contrôles serveur](../../../tests/billing/test_series.py) sont exécutés par la suite PostgreSQL isolée.

## Preuves reproductibles

Utiliser un utilisateur système ordinaire avec PostgreSQL 17 (serveur, client et outils de sauvegarde), PostgREST 14.1 et Python 3 doté de psycopg 3. Depuis la racine du dépôt :

```sh
python -m unittest discover -s tests/billing -v
```

Le chemin du répertoire des binaires peut être fourni dans `BILLING_TEST_PGBIN`. Le binaire PostgREST se trouve dans le PATH ou dans `BILLING_TEST_POSTGREST`. Le test crée son propre cluster temporaire sur 127.0.0.1, port aléatoire et mot de passe éphémère. Il installe des tables Auth/profils fictives et la définition du sélecteur de profil issue de la migration Clementplane. Aucun DSN externe. La CI dédiée exécute la suite dans un conteneur PostgreSQL 17 sans réseau externe.

| Vérification du 10 décembre | Résultat et portée |
|---|---|
| Suite financière, PostgreSQL 17.12 | 12 tests d'intégration réussis. Un compte gère deux entreprises avec les mêmes identifiants locaux de document et des séries indépendantes. Autorisations, rôles cumulés et révoqués, références inter-émetteurs, révisions et rejeux, conditions héritées, régimes TVA, conservation à la fermeture du compte, archives et export propriétaire. |
| Concurrence et transaction | 4 connexions, même commande : un numéro et une émission. 8 documents émis simultanément : numéros 10001 à 10008. Échec de validation ou rollback explicite : prochain numéro conservé. Deuxième émetteur indépendant. |
| Reprise | Sauvegarde logique PostgreSQL, restauration dans une deuxième base du cluster, comparaison des pièces, empreintes, historiques et droits après restauration. Les rôles PostgreSQL préexistent sur ce même cluster. L'exercice sur infrastructure distincte avec restauration de clés reste ouvert. |
| Non-régression | 453 tests Vitest réussis, suites SQL missions personnelles et activité formateur réussies. Build Vite/PWA réussi avec l'avertissement de taille existant. ESLint : 0 erreur, 2 avertissements dans usePlanningAvailability et TrainerSearch. Audit npm des dépendances de production : 0 alerte remontée. |
| API HTTP réelle en local | PostgREST 14.1 vérifie les signatures JWT fictives. Création de brouillon, émission/rejeu, consultation et export sur HTTP. Une seconde identité reçoit une liste vide et ne peut pas émettre pour le premier émetteur. Accès anonyme, schéma privé et tables financières internes refusés. |
| Portée | Aucun test de parcours connecté au Supabase hébergé. JWT signés par la recette, AAL déclaré par l'émetteur de test, annuaire Auth fictif. L'enrôlement MFA et le rafraîchissement/retrait des sessions GoTrue restent à tester. Pas d'essai physique mobile, de fichier PDF/UBL officiel ou d'acceptation SUPER PDP à cette étape. |

## Audit des intégrations existantes

* **Supabase.** Le catalogue du projet de référence indique PostgreSQL 17, région eu-north-1. Le relevé Advisor comprend 23 tables RLS sans politique, une extension dans public, 9 signalements de fonctions privilégiées exécutables en rôle anonyme et 88 en rôle authentifié. Les catégories se recoupent. Le catalogue de 91 signatures distinctes a été rapproché de ses droits d'exécution. Aucun corps ne référence directement le schéma candidat. Le CSV relève des indices de contrôle : le nom d'un contrôle ne prouve ni son application sur toutes les branches ni l'absence de dépendances indirectes. [Inventaire par signature](INVENTAIRE_RPC.csv) · [Interpréter les alertes](https://supabase.com/docs/guides/database/database-linter)
* **Lecture ciblée.** Le sélecteur de profil utilise le compte courant. Les fonctions de dossier invité et worker vérifient leur authentification de passerelle. Le portail vérifie également la session et, dans les cas prévus, le second facteur. La sauvegarde du dossier exige un jeton dédié dont l'empreinte est contrôlée. Les fonctions de proposition publique appartiennent à un circuit à jeton distinct. Une RLS sans politique refuse l'accès ordinaire aux lignes, mais les propriétaires de tables et fonctions privilégiées nécessitent une analyse séparée. L'extension pg_net est sans usage dans le candidat. Une revue défensive des anciens helpers de planning reste pertinente avant toute réutilisation pour des données financières. Aucun de ces helpers ne donne d'habilitation de facturation.
* **Vercel.** Projet Vite et déploiement Preview antérieur de la PR #44 constatés. Une Preview n'est pas une preuve d'isolation des services. Le candidat ne publie aucune interface, et la configuration Git désactive la Preview pour sa branche. Les règles de cache et le service worker devront exclure les futures pièces et les données de facture. Les essais de cette étape n'ont interrogé aucun endpoint applicatif de production.
* **Brevo.** Lecture du code de la fonction transactionnelle et de son webhook. L'envoi utilise une clé serveur et un journal de messages. Le webhook distingue acceptation, délivrance et ouverture technique. Le candidat ne dépend d'aucun de ces flux. La recette de #41 doit utiliser un réceptacle local, ignorer le suivi d'ouverture et refuser les relances sur les créances suspendues. L'état du contrat et les réglages du compte Brevo ne sont pas attestés par une lecture du code.

## Portes suivantes

1. **#40 · Revue d'architecture.** Vincent a validé la propriété par entreprise, sa série, les habilitations et la conservation après fermeture du compte. Cette décision autorise le développement isolé de #41. Prévoir un projet Supabase d'intégration distinct ou une pile Supabase locale complète pour le parcours combiné GoTrue/MFA, rôles cumulés et stockage avant toute ouverture. Le candidat SQL reste hors de l'historique de migrations appliquées.
2. **#41 · Parcours formateur.** La fiche personnelle dispose de `owner_user_id`, la mission OF d'une affectation `mission_formateurs.statut='affecte'`. Relire ces conditions côté serveur lors de l'association. Prévoir la table N:N des imputations partielles/finales et du marquage externe, le suivi des acomptes/avoirs, les encaissements et annulations append-only, les dossiers de litige et les relances suspendues. Les modifications du brouillon portent sur une copie. Conserver le prix négocié dans la mission. Brancher en dernier les deux fiches mission et la sixième rubrique mobile. Recetter un même compte avec plusieurs émetteurs.
3. **#42 · SUPER PDP.** Le contrat OpenAPI public 1.42.0.beta décrit un hôte commun. Contrôler côté serveur l'entreprise attendue et `env=sandbox` dans `GET /v1.beta/companies/me` avant tout dépôt. Client credentials pour l'entreprise de test du détenteur, mandat/délégation multi-entreprises à confirmer. UBL ou CII en XML, Factur-X en PDF. La réponse de dépôt enregistre une mise en file, les événements sont paginés par identifiant. Le champ `external_id` n'apporte aucune garantie documentée d'idempotence. Réconcilier un résultat incertain avant une nouvelle tentative. Un lecteur serveur indépendant non raccordé vérifie l'environnement, l'entreprise, le sens et l'appartenance de la facture avant lecture des événements. Cinq tests sur réponses simulées couvrent les refus, la pagination et les statuts. Commande : `node --test tests/billing/provider-contract.test.mjs`. Parcours extérieur émis/rejeté/avoir à prouver avec des identifiants sandbox vérifiés. [Référence du prestataire](https://www.superpdp.tech/openapi)
4. **#43 · Recette et décision.** Refaire scénario mobile complet, fraude inter-émetteurs en revue défensive, restauration indépendante, export volumineux, conservation/exercice des droits et réversibilité après changement de PA. Demander l'autorisation distincte pour toute production. Ni tag ni release publique à cette étape.

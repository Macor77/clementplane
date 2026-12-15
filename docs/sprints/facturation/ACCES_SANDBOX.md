# SUPER PDP · préparer le premier essai

**Accès confirmés le 15 décembre 2026.** Les deux applications fictives sont créées. Le contrôle exécuté sur le poste du propriétaire a confirmé, via OAuth et la lecture de chaque société, le vendeur Burger Queen et l’acheteur Tricatel en environnement de test. Aucune clé n’a été confiée au dépôt ni à la CI. Ce résultat porte sur les accès. Les deux pièces d’essai ont emprunté l’interface web de SUPER PDP. [Preuves et limites](RECETTE_SERVEUR.md#essai-super-pdp-du-15-décembre-2026).

## Pour reproduire la création des accès dans un autre environnement de test

1. Ouvrir le [guide de démarrage de SUPER PDP](https://www.superpdp.tech/documentation/2). Utiliser un compte de test ou [créer un compte](https://www.superpdp.tech/app/users/create) après vérification des conditions du fournisseur.
2. Repérer les deux entreprises fictives du guide. **Burger Queen** est le vendeur et **Tricatel** l’acheteur. Ne pas ajouter Alter Prévention, un formateur réel ou une entreprise cliente.
3. Dans **Applications**, utiliser **Nouvelle application** une fois par société fictive. Conserver séparément les identifiants et les secrets dans un gestionnaire de mots de passe. Le secret n’est affiché qu’une fois. Ne pas le coller dans une conversation, une issue ou une capture.
4. S’arrêter à cette étape. L’exemple complet fourni par SUPER PDP envoie une facture et un statut. Le contrôle de Clementplane se limite à l’authentification puis à l’identité de chaque entreprise.

## Contrôle réservé à l’opérateur

Utiliser Node 22 sur un poste de confiance. Injecter ces variables dans le seul processus de test depuis un gestionnaire de secrets. Aucune valeur ne doit figurer dans le dépôt, les arguments du processus, les journaux, les variables VITE ou les environnements de production.

| Partie | Identifiant | Secret | Identifiant numérique de société à vérifier, si connu |
| --- | --- | --- | --- |
| Vendeur | `SUPERPDP_SELLER_CLIENT_ID` | `SUPERPDP_SELLER_CLIENT_SECRET` | `SUPERPDP_SELLER_COMPANY_ID` |
| Acheteur | `SUPERPDP_BUYER_CLIENT_ID` | `SUPERPDP_BUYER_CLIENT_SECRET` | `SUPERPDP_BUYER_COMPANY_ID` |

```sh
node services/billing/providers/superpdp-check.mjs --check-sandbox
```

Le contrôle demande un jeton OAuth temporaire à l’adresse officielle puis lit l’identité liée à ce jeton. Il s’arrête si le fournisseur ne confirme pas le mode sandbox, si les deux entreprises sont identiques ou si un identifiant numérique fourni ne correspond pas. Il refuse les redirections. Seuls le mode et les deux numéros internes sont renvoyés en cas de réussite. Au premier passage sans numéros attendus, rapprocher manuellement les deux numéros des sociétés prévues, puis fixer ces valeurs pour les contrôles suivants.

Une erreur **CONFIGURATION** concerne les variables. **AUTH** indique une erreur d’authentification ou de transport. **IDENTITY** signale un échec du contrôle de société ou d’environnement. En cas de doute, garder les dépôts fermés. Une authentification réussie ne valide ni la transmission ni les habilitations d’un éditeur multi-entreprises.

## Prochain contrôle distinct

Contrôler par API les originaux UBL et les événements des deux sociétés avant de tester de nouvelles pièces, les refus et les corrections. Ne pas redéposer les pièces qui ont déjà circulé via le site. Le parcours de délégation d’un futur formateur repose sur une autorisation distincte. Ne pas lui demander de confier ses propres secrets applicatifs à Clementplane.

Sources consultées le 15 décembre 2026 — [authentification](https://www.superpdp.tech/documentation/4), [synchronisation](https://www.superpdp.tech/documentation/14), [e-reporting](https://www.superpdp.tech/documentation/15) et [exemple officiel](https://github.com/superpdp/examples/blob/main/quick_start.js).

## Vérification du routage le 15 décembre 2026

Les deux entreprises fictives sont présentes et leurs lignes Peppol sont actives dans le compte de test. L’exemple UBL France téléchargé depuis la société vendeuse montre que les numéros légaux fictifs (schéma 0002) et les adresses de réception (schéma 0225) ne partagent pas le même préfixe.

Le script 032 permet à l’opérateur d’une base de recette jetable de rattacher une paire précise de sociétés à un seul émetteur et à sa fiche client. La vérification contrôle les deux numéros, les deux adresses électroniques et le sens vendeur vers acheteur. Le suffixe de réponse, une autre société ou une adresse modifiée bloquent l’émission. Sans association, la règle de routage ordinaire reste en vigueur. L’approbation du routage est figée au moment de l’émission par le serveur. Les identifiants du compte utilisé et les secrets restent hors du dépôt.

Le test automatisé utilise des identifiants synthétiques. La vérification de fichier et le contrôle de connexion par OAuth restent deux essais distincts.

## Vérifier par API les deux pièces existantes

Ce contrôle est indépendant du dépôt. Le service `checkSandboxExchange` dans `services/billing/providers/superpdp-exchange.mjs` reçoit le vendeur, l’acheteur, le transport et un manifeste local. Les deux numéros de société attendus sont obligatoires. Le manifeste comprend le total TTC de l’avoir intégral, les numéros de facture et d’avoir, leurs quatre identifiants distincts chez le prestataire et les empreintes calculées par `originalProof` sur les deux XML d’origine. Aucun identifiant du compte de recette n’est livré avec la branche.

Les deux demandes de jeton sont les seules requêtes POST. Une fois les deux sociétés confirmées, le lecteur consulte les métadonnées, les originaux et l’historique paginé de chacune des quatre pièces. Il vérifie le sens, les types 380 et 381, la devise EUR, le total TTC, le lien entre l’avoir et la facture et les octets. Il vérifie les événements français 200 à 203 côté vendeur et 202 à 203 côté acheteur.

- `verified` confirme la concordance des quatre exemplaires et la mise à disposition.
- `pending` indique un parcours incomplet. Attendre puis reprendre uniquement la lecture.
- `review` signale un événement nécessitant un examen. Vérifier le journal, sans nouveau dépôt.
- Une erreur de lecture ou un écart arrête la vérification. Le code distingue le document, le sens et l’étape. Aucun détail fournisseur, jeton ou XML ne doit être communiqué.

Les dépôts manuels n’ont pas la référence externe d’une tentative Clementplane. Ce contrôle ne les inscrit jamais dans le journal de soumission et ne modifie aucun solde. Un contrôle positif ne valide pas encore l’émission automatisée. Les tests de `tests/billing/exchange.test.mjs` utilisent des réponses fictives, dont des pages supplémentaires, un avoir mal rattaché et un retour de production.

Référence consultée le 15 décembre 2026 — [SUPER PDP OpenAPI 1.43.0.beta](https://www.superpdp.tech/openapi/).

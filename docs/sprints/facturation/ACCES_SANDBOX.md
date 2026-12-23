# SUPER PDP · accès et essais des deux sociétés fictives

**Accès confirmés le 15 décembre 2026.** Les deux applications fictives sont créées. Le contrôle exécuté sur le poste du propriétaire a confirmé, via OAuth et la lecture de chaque société, le vendeur Burger Queen et l’acheteur Tricatel en environnement de test. Aucune clé n’a été confiée au dépôt ni à la CI. Ce résultat porte sur les accès. Les deux pièces d’essai ont emprunté l’interface web de SUPER PDP. [Preuves et limites](RECETTE_SERVEUR.md#essai-super-pdp-du-15-décembre-2026).

## Pour reproduire la création des accès dans un autre environnement de test

1. Ouvrir le [guide de démarrage de SUPER PDP](https://www.superpdp.tech/documentation/2). Utiliser un compte de test ou [créer un compte](https://www.superpdp.tech/app/users/create) après vérification des conditions du fournisseur.
2. Repérer les deux entreprises fictives du guide. **Burger Queen** est le vendeur et **Tricatel** l’acheteur. Ne pas ajouter Alter Prévention, un formateur réel ou une entreprise cliente.
3. Dans **Applications**, utiliser **Nouvelle application** une fois par société fictive. Conserver séparément les identifiants et les secrets dans un gestionnaire de mots de passe. Le secret n’est affiché qu’une fois. Ne pas le coller dans une conversation, une issue ou une capture.
4. S’arrêter à cette étape. L’exemple complet fourni par SUPER PDP envoie une facture et un statut. La commande `--check-sandbox` se limite à l’authentification puis à l’identité de chaque entreprise.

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

## Périmètre du contrôle

Le 16 décembre 2026, le propriétaire a confirmé la lecture croisée par API des quatre exemplaires du premier essai. Les deux originaux UBL, les montants, le rattachement de l’avoir et les étapes de remise concordent. Ne pas redéposer les pièces qui ont déjà circulé via le site. Le parcours de délégation d’un futur formateur repose sur une autorisation distincte. Ne pas lui demander de confier ses propres secrets applicatifs à Clementplane.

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

## Essai d’émission par API

Le lanceur privé du 16 décembre 2026 utilise `runSandboxTrial` et le même adaptateur `submitInvoice` que le service de recette PostgreSQL. Il fonctionne sur le poste qui détient les clés. Il ne démarre aucun service et ne modifie aucun paramètre de l’application. Une réponse vide après la saisie des quatre valeurs lance la lecture seule.

**Reprise terminée le 16 décembre 2026.** Le propriétaire a obtenu `OK_API_1_LXLX` sous Windows. Une seule tentative a eu lieu pendant la reprise, celle de l’avoir. Le lanceur a attendu un numéro et relu le détail sans renvoi. Les deux pièces ont été confirmées en vente et en achat. Conserver le journal et ne plus utiliser les commandes de dépôt pour ces références. Les modalités ci-dessous décrivent l’essai réalisé.

- Le mode `creditOnlyFor` impose les deux identifiants de facture relevés dans le bac à sable. Chaque recherche doit les retrouver dans le bon sens. Les contrôles de société, de référence externe vendeur, d’original et de remise restent obligatoires. La facture est exclue du dépôt, même si le journal local ne contient aucune réservation. Le lanceur privé limite aussi le transport de pièces à une seule tentative pour le fichier et la référence de l’avoir.
- Si un document apparaît sans numéro, le contrôle relit uniquement son détail, après 1, 2, 4 puis 8 secondes au maximum. Chaque lecture contrôle à nouveau le document, la société et le sens. Huit lectures supplémentaires au maximum sont autorisées pour l’ensemble de la session. Si le numéro reste absent, `SUPERPDP_MISSING_NUMBER` interrompt le contrôle. Une pièce sans numéro ne rend jamais une référence disponible.
- `SUPERPDP_INVOICE_BINDING` signale une facture absente ou des exemplaires différents de ceux attendus. Conserver les réservations et examiner le dossier en lecture seule.

- La facture fictive CP-API-261216-1 et son avoir intégral CP-API-261216-2 portent sur 300 € TTC. L’essai couvre uniquement les deux sociétés fictives Burger Queen et Tricatel. Les deux identifiants numériques, les empreintes des fichiers validés et les XML sont fournis séparément du dépôt Git. Les quatre valeurs OAuth sont saisies sans affichage. Aucune clé ne figure dans les fichiers ou les arguments du processus.
- Les deux XML sont contrôlés avant la première authentification. Le lanceur confirme les deux identités et l’environnement, puis lit les ventes et les achats, avec pagination et extension du numéro de pièce. Une référence déjà utilisée pour une autre pièce, une page incohérente ou un doublon interrompent l’essai.
- La réservation exclusive de chaque référence est synchronisée sur disque avant la requête de dépôt. Chaque fichier de réservation est conservé dans `.clementplane-sandbox` du profil utilisateur. Il contient l’identifiant de la société fictive, la référence externe, l’empreinte et la date de tentative. Il ne contient aucun secret ni texte de facture. Un fichier vide après interruption bloque également un nouveau dépôt.
- La lecture des deux exemplaires et des historiques de la facture doit aboutir avant toute tentative pour l’avoir. Le lanceur attend les étapes 200 à 203 côté vendeur et 202 à 203 côté acheteur. Il vérifie l’avoir rattaché à la bonne facture, puis recontrôle la facture après une nouvelle tentative d’avoir. Aucun règlement n’est créé.
- Une reprise sur le même profil conserve les réservations. Utiliser un seul poste et un seul profil. Deux ordinateurs ne partagent pas ce verrou. La recherche distante protège contre les dossiers déjà visibles et ne garantit pas l’exclusion entre postes concurrents.
- `OK_API_2_…` indique deux tentatives pendant cette exécution suivies du contrôle des quatre exemplaires. `OK_API_1_…` ou `OK_API_0_…` indique une reprise partielle ou une vérification d’exemplaires existants. `ATTENTE` indique que le contrôle reste incomplet. `REFUS` ou `VERIFIER` demande un examen du journal du prestataire.
- En cas d’interruption, conserver le journal local et commencer par une vérification en lecture seule. Ne jamais déposer manuellement les mêmes pièces ni supprimer la réservation pour forcer le dépôt. Une tentative sans preuve de réception ne suffit pas pour conclure à un échec. Aucun renvoi automatique n’est programmé.

Les tests intégrés utilisent des numéros fictifs sans accès réseau. Ils se lancent avec `node --test tests/billing/emission.test.mjs`. La CI ne reçoit ni les clés ni les fichiers du compte. Référence technique consultée le 16 décembre 2026 — [SUPER PDP OpenAPI 1.45.0.beta](https://www.superpdp.tech/openapi/).

## Pilote de règlement partiel et de rejet · 17 décembre 2026

Le lanceur privé appelle `runPaymentPilot`. Les identifiants restent sur le poste de l’opérateur. Les deux exemples sont synthétiques, créés par `pilotDocuments`. Les pièces déjà contrôlées le 16 décembre et les factures des formateurs sont hors périmètre.

| Choix | Opérations de recette | Preuve recherchée |
| --- | --- | --- |
| Entrée | Lecture après authentification | Adresses des deux entreprises de test et résultat déjà visible |
| CONTROLER | Deux rapports de validation, sans dépôt | Témoin à 300 € accepté et écart d’un centime détecté |
| TESTER | Contrôles précédents, une facture fictive et un signal de 75 € au maximum | Les deux originaux, la remise puis un unique retour détaillé de 75 € avec TVA à 20 % |
| REJET | Seulement après concordance du règlement, essai distinct sur le fichier erroné | Rejet après dépôt lié à cette pièce et à son original |

Une réponse HTTP 400, un rapport négatif avant dépôt, un refus par le destinataire et un rejet enregistré après dépôt ont des résultats différents. Une réponse manquante n’autorise pas une seconde tentative. Une adresse de réponse seule ou une entreprise ambiguë bloque tout dépôt. La consultation porte sur les entrées des deux sociétés de test, sans couvrir l’annuaire national.

En cas d’erreur sur le règlement, conserver les références, consulter les événements et confirmer le procédé de correction auprès du prestataire avant toute intervention externe. L’annulation dans la base de recette rétablit le solde et signale une vérification. Le lanceur ne transmet ni contrepassation ni montant négatif. Aucun mouvement bancaire.

Les tests de `pilot.test.mjs` emploient un transport simulé. Le contrôle Python de la facture témoin utilise les validateurs locaux UBL, EN 16931 et français et attend BR-CO-16 pour le montant erroné. Ces essais ne valent pas une exécution sur les comptes SUPER PDP.

### Contrôle des adresses de test du 17 décembre 2026

Le lanceur initial a signalé `ANNUAIRE_A_VERIFIER` sous Windows. Le témoin est passé au contrôle et le montant incorrect a été détecté. Aucun dépôt de cette série et aucune déclaration de 75 € à cette étape. Les fiches de Burger Queen et de Tricatel ont ensuite été consultées en lecture seule. Chacune affiche une ligne principale et une ligne de réponse Peppol avec le statut OK.

La [description de la réponse SUPER PDP](https://www.superpdp.tech/openapi/#superpdp/tag/directory_entries/GET/v1.beta/directory_entries) indique que `is_replyto` est facultatif. En simulation, son absence sur une adresse principale valide reproduit le blocage de la première version. La capture Windows ne permet pas de confirmer le contenu de la réponse reçue sur le poste.

Le correctif exige l’adresse principale exacte et unique, le réseau Peppol, le statut `created`, la société attendue et l’environnement de test. L’indicateur de réponse peut être absent ou explicitement faux. La seule présence d’une adresse technique, un doublon, un indicateur invalide, une erreur de lecture ou un statut en attente bloquent les nouvelles opérations. Les deux contrôles d’identité précèdent toujours l’accès à l’annuaire.

Le diagnostic `ANNUAIRE_BQ_…_TR_…` indique le résultat de chaque lecture, sans renvoyer le contenu de la réponse. Si le contrôle échoue, les modes de test s’arrêtent avant l’envoi des fichiers au validateur, avant toute réservation et avant tout dépôt. Les mêmes références et le même journal local restent utilisés. Le pilote V2 a ensuite confirmé les deux adresses sur le poste du propriétaire.

### Reprise après remise de la facture de 300 € · 17 décembre 2026

Le poste Windows a lancé uniquement TESTER avec le pilote V2. Les deux adresses ont été confirmées, le témoin accepté et le fichier erroné détecté au contrôle préalable. Le pilote a ensuite signalé `SUPERPDP_INVOICE_IN_ORIGINAL`. Le site du bac à sable montre une vente et un achat pour CP-PILOT-261217-1. Les événements 200, 201, 203 et 202 sont visibles chez le vendeur, 202 et 203 chez l’acheteur. Aucun statut 212 observé lors de cette lecture, ni dépôt de la pièce négative.

Les deux originaux ont été téléchargés et comparés au fichier produit par la V2. Les 3 598 octets de la vente correspondent au modèle précédé de la déclaration XML et d’un saut de ligne. Pour les 3 569 octets de l’achat, la déclaration touche la racine et les 28 sauts de ligne entre balises ont disparu. Les trois sauts de ligne dans la note sont conservés. Le contrôle initial échoue sur cette copie de l’acheteur.

La V3 calcule une empreinte supplémentaire uniquement à partir du modèle local de la facture témoin, pour l’achat. Elle ne modifie aucun fichier reçu. La comparaison de l’original du vendeur, de la pièce erronée et des factures du connecteur général reste inchangée. Un changement de texte, de routage, de montant, de saut de ligne dans la note ou une réponse partielle doit bloquer avant la déclaration.

Le lanceur privé est lié aux deux références de la facture déjà remise. Il ne peut pas déposer à nouveau le témoin. Entrée seule permet de consulter. Le choix 75 autorise une tentative de déclaration fictive si les deux preuves concordent et si aucun encaissement ou signal contradictoire n’est présent. Le journal de la V2 reste utilisé. REJET est une confirmation distincte proposée uniquement après vérification du statut détaillé de 75 €. Les résultats de cette exécution figurent ci-dessous.

### Résultat du pilote de paiement et de rejet

Le 17 décembre 2026, le pilote V3 exécuté sous Windows a retourné `OK_75_REJET`. Le contrôle du site de test en lecture seule et la comparaison de l’original rejeté ont confirmé les observations suivantes.

| Pièce fictive | Preuve observée | Conséquence |
| --- | --- | --- |
| CP-PILOT-261217-1 · 300 € TTC | Un seul événement `fr:212` par exemplaire, chez Burger Queen puis Tricatel. Les deux messages concernent la même facture et indiquent 75,00 EUR, le 17 décembre, type MEN, TVA à 20 %. | Une seule déclaration partielle. Le second exemplaire ne constitue pas un second paiement. |
| CP-PILOT-261217-2 · 300,01 € à payer pour 300 € TTC | Après téléversement, événement `fr:213`, motif `REJ_SEMAN`, règle `BR-CO-16`. La comparaison des 3 598 octets de l’original confirme le fichier prévu. Aucune copie correspondante dans les achats de Tricatel lors du contrôle. | Rejet après dépôt confirmé, distinct du contrôle préalable et d’un refus de l’acheteur. |

Ne pas relancer ces deux références. Conserver le journal du poste. Aucun mouvement bancaire. Le statut de plateforme ne crée aucune écriture de paiement dans Clementplane. Le solde théorique de 225 € a été vérifié séparément en recette après saisie locale du règlement.

Le site affiche la vente rejetée sans numéro. La branche de recette teste également le cas où l’API omet le numéro. Pour cette seule pièce, le lecteur peut le retrouver dans le modèle de test après contrôle de la société, du sens, de la référence externe, du rejet 213 et de l’empreinte de l’original complet. Une pièce sans preuve suffisante ne peut jamais être considérée comme absente et redéposée. Ce cas de relecture a été testé hors ligne après le résultat Windows. Il n’exige aucune nouvelle manipulation sur le poste.

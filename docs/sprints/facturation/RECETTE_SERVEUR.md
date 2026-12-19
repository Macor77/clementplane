# Facturation · recette serveur du 15 au 17 décembre 2026

**Décision de recette** — poursuivre sur données fictives. Le programme #39 reste ouvert. La démonstration v11, les comptes utilisateurs, les envois et la production restent inchangés.

Les modifications sont regroupées dans la [PR #55](https://github.com/Macor77/clementplane/pull/55). Cette branche part de la PR #51 et reprend les six fichiers de la PR #52, avec un numéro SQL distinct. La branche exclut son propre aperçu Vercel. Les scripts sont destinés à une base de recette neuve, hors des migrations automatiques. Ne pas appliquer ces scripts sur une base en service.

## Ce qui a été vérifié

| Exigence | Preuve du 15 décembre | État et suite |
| --- | --- | --- |
| Récupérer un dépôt incertain sans doublon | Tests Node des réponses perdues, recherche sur plusieurs pages, comparaison des octets et refus des doublons | Vérifié en mémoire. Confirmer avec le prestataire. |
| Conserver les statuts sans solder la facture | Tests de reprise après coupure et de refus de page incohérente. Journal PostgreSQL, rejeu, rejet et séparation par entreprise | Vérifié de bout en bout avec un transport en mémoire et PostgreSQL. À confirmer chez le prestataire. |
| Calculer sans navigateur | Émission, paiement antidaté, annulation et recalcul du jour initial, panne, deux processus concurrents, résultat périmé, transaction annulée | Vérifié en local. Aucun processus installé en ligne. |
| Protéger les relances manuelles | Contrôles de solde, dernière relance, litige, double clic, destinataire de la facture et annulation | Vérifié sur le composant isolé et en SQL. Envoi réel fermé. |
| Restaurer les pièces et les relevés | Sauvegarde chiffrée, reçu distinct, altérations, export de 120 pièces, restauration sur un autre serveur PostgreSQL local | Vérifié sur données fictives. Choix du coffre externe, clés et conservation à valider. |
| Vérifier le parcours complet en ligne | V11 sur téléphone physique, contrat, avis fiscal, sécurité et essai réel du prestataire | En attente. Aucune décision de déploiement. |

## Reproduire sur base jetable

Les procédures d’installation figurent dans [Validation et bascule](VALIDATION_ET_BASCULE.md). Les tests Python utilisent un serveur local créé à la demande, sans reprendre les paramètres de connexion de l’application. Le lanceur a besoin de Node et du module pg (paquet node-pg dans le conteneur de recette), de psycopg, de cryptography et des binaires PostgreSQL avec XML et pgcrypto. Les tests de restauration demandent également pg_dump, createdb et pg_restore.

```sh
node --test tests/billing/*.test.mjs tests/billing/portable_trial.mjs
PYTHONPATH=.:tests/billing python3 -m unittest -v test_vault test_foundation
```

- 39 tests Node réussis, avec PDF, contrats, statuts et calculs.
- 36 tests Python réussis avec PostgreSQL 16.13 et le coffre local. Les 32 scénarios SQL indépendants des outils de sauvegarde ont aussi réussi sous PostgreSQL 17.9.
- Chromium sur le composant React de suivi, avec appels remplacés par des données fictives, à 320, 390, 768 et 1 440 pixels. Contrôles du débordement, de l’heure de Paris, de la séparation des entreprises, du double clic et des factures en litige ou soldées. Le scénario complet du dépôt passe par la CI.
- Les essais locaux ne couvrent pas la passerelle HTTP complète, le second facteur GoTrue réel, une PWA installée ou une certification du format par le fournisseur.

Le test `test_server_reporting_rebuilds_after_reversal_and_restart` montre le lancement et l’arrêt de `run_local_worker`. Ce traitement accepte uniquement une connexion de recette sur 127.0.0.1. Une liste d’entreprises explicite limite le travail. Le rôle interne sans connexion dispose seulement des deux fonctions de préparation. Le navigateur n’accède ni aux réservations ni aux brouillons internes. L’export du propriétaire comporte le journal et les versions, sans jeton de réservation.

## Dépôt et encaissement en environnement local

Le scénario automatisé `test_sandbox_dispatch_across_restarts` lance le connecteur sur une facture fictive, son avoir et une seconde facture refusée. Le code de la plateforme est remplacé par des réponses en mémoire. La réservation, les accusés et le journal utilisent PostgreSQL. Une réponse perdue, un premier relevé de statuts vide et une interruption de la lecture après une page donnent chacun lieu à une reprise. Le test exige une seule tentative de dépôt par pièce. Cinq événements sont conservés pour la facture, deux pour l’avoir dont la réponse initiale a été perdue puis le rejet signalé. Un refus immédiat reste consultable après redémarrage.

La fonction privée `billing.preview_sandbox_payment` prépare un exemple de message d’encaissement en lecture seule. La recette vérifie 5,01 € répartis en 2,00 € au taux de 5,5 % et 3,01 € au taux de 20 %. Une annulation invalide immédiatement l’aperçu. Un rejet, un précédent statut d’encaissement ou une journée encore à vérifier bloquent également sa préparation. Aucun envoi de statut n’est implémenté par cette fonction.

Le composant de transmission a été vérifié séparément dans Chromium aux quatre largeurs indiquées. L’essai couvre l’erreur de lecture, la conservation de la dernière information connue, le passage à une autre entreprise et l’absence de commande de dépôt pendant une actualisation. [Capture du composant isolé à 390 pixels](recette/rejet-simule-mobile.png).

[Préparation du test avec deux entreprises fictives](ACCES_SANDBOX.md)

## Essai SUPER PDP du 15 décembre 2026

| Contrôle | Constat | Portée |
| --- | --- | --- |
| Sociétés de test | Deux applications distinctes. Le propriétaire a obtenu le résultat OK pour les deux sociétés via OAuth sur son poste Windows. | Authentification et attribution des rôles confirmées. Aucun secret sur les serveurs de Clementplane. |
| Pièces produites par Clementplane | Facture fictive de 300 € TTC et avoir intégral la référençant. Les deux XML ont passé le validateur web UBL, EN 16931 et règles françaises Flux 2. | Dépôt manuel unique par pièce depuis Burger Queen. Aucune émission par API dans cet essai. |
| Historique du site | Les deux ventes présentent les étapes 200, 201, 202 et 203. Tricatel a reçu la facture et l’avoir. | Mise à disposition confirmée. Aucune preuve de lecture ou d’encaissement. |
| Fichiers téléchargés | Dans les deux ventes, une déclaration XML UTF-8 et un LF précèdent les octets d’origine. Les deux achats ont la même déclaration sans LF. Les quatre corps correspondent aux deux empreintes initiales. | Comparaison locale des quatre fichiers issus du site. Restitution par API vérifiée le 16 décembre. |
| Reprise simulée | Les quatre fichiers sont reconnus avec un transport injecté. Modifier un chiffre du montant bloque les quatre rapprochements. Aucun nouveau dépôt. | Les identifiants de tentative et les réponses HTTP de ce test sont simulés. Le test public utilise exclusivement des cas synthétiques. |

## Vérifications du 16 décembre 2026

| Contrôle | Constat | Limite |
| --- | --- | --- |
| Lecture API des pièces déjà déposées | Le propriétaire a obtenu `OK_4_PIECES_LXLX` sous Windows. Les montants, les originaux, le lien de l’avoir et les historiques concordent. Les deux exemplaires vendeur ont une déclaration avec saut de ligne et les deux achats une déclaration seule. | Ces pièces avaient été déposées sur le site. Elles ne seront pas réémises. |
| Nouvelle paire pour le dépôt API | Deux fichiers préparés à partir des XML de Clementplane. Numéros, dates et référence d’origine renouvelés. Le validateur web SUPER PDP a accepté les deux pièces. Les trois contrôles portent sur UBL 2.1, EN 16931 et les règles françaises Flux 2. | Le validateur n’envoie rien au destinataire. |
| Première émission par API | Après la tentative sous Windows, le contrôle a signalé `SUPERPDP_MISSING_NUMBER`. Une seule facture CP-API-261216-1 de 300 € TTC a été retrouvée dans les ventes, avec son exemplaire dans les achats. Les deux XML téléchargés correspondent au fichier préparé, avec les deux variantes de déclaration déjà observées. Les historiques couvrent 200 à 203 côté vendeur et 202 à 203 côté acheteur. | Le vendeur affiche 203 avant 202. L’instant où le numéro est devenu lisible par API reste inconnu. Aucun avoir CP-API-261216-2 visible lors de la consultation. |
| Reprise limitée à l’avoir | Le 16 décembre, capture Windows du propriétaire avec `OK_API_1_LXLX` sur le lanceur 3d2b708. Seul l’avoir a fait l’objet d’une tentative. Après une nouvelle lecture du numéro en attente, les quatre originaux, les montants, le rattachement et la remise concordent. La facture n’a pas été réémise. | Résultat dans le bac à sable pour ces deux pièces uniquement. Conserver le journal et utiliser d’autres références pour les essais suivants. |

### Rejets et encaissements partiels sur base jetable

Les contrôles suivants utilisent un transport simulé. Ils n’appellent pas le compte du propriétaire. La [documentation SUPER PDP 1.45.0.beta](https://www.superpdp.tech/openapi/#superpdp/tag/invoice_events/POST/v1.beta/invoice_events) indique que sans détail, le statut d’encaissement peut reprendre le total de la facture. Une annulation de saisie locale ne constitue pas un remboursement d’acompte.

| Cas | Résultat attendu |
| --- | --- |
| Signal de refus ou de rejet du portail public de facturation avant le statut français | Demander une vérification et suspendre l’avoir. Conserver le motif précis dès réception du statut. Ne pas confondre le dépôt du fichier fiscal avec un rejet du flux par le portail. |
| Facture fictive de 300 € TTC, premier versement de 75 € saisi deux fois avec la même référence de commande | Solde de 225 €. Un seul versement comptabilisé. |
| Deuxième versement de 45 € | Solde de 180 €. Chaque aperçu contient sa date, son montant exact et le taux de TVA. Aucun envoi. |
| Signal fiscal d’encaissement, refus ou rejet | Suspendre les aperçus. Les seuls événements du prestataire ne modifient pas le solde. |
| Annulation des 75 € | Solde de 255 €. Les 45 € restent au relevé, la correction demande une revue et la journée ne peut plus servir à une déclaration automatique. |

### Documents non conformes avant transmission

Le test `test_archived_ubl_and_dispatch_authorization` valide les originaux fictifs créés dans PostgreSQL avant de modifier des copies en mémoire. Les trois contrôles sont exécutés séparément sur une facture et sur un avoir dans le conteneur de recette sans réseau. Aucun fichier du propriétaire n’est requis.

- Un centime ajouté au montant à payer doit déclencher [BR-CO-16](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-tc434/BR-CO-16/).
- Cinq euros ajoutés au seul total de TVA doivent déclencher [BR-CO-14](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-tc434/BR-CO-14/).
- L’absence du montant à payer doit être détectée par le schéma UBL 2.1 au niveau de `PayableAmount`.

Ces tests vérifient les validateurs en recette. Ils ne créent aucun événement de rejet chez SUPER PDP. Une erreur de validation avant dépôt, une erreur HTTP au dépôt, un rejet ultérieur de la plateforme et un refus du destinataire restent quatre situations distinctes.

Le lanceur utilise le même adaptateur de dépôt que la recette PostgreSQL et un journal de fichiers local. Il ne contient aucun accès à la production. Il ne teste pas l’interface utilisateur, l’hébergement du connecteur ou le stockage en exploitation. La version, les réglages de déploiement, les droits des utilisateurs et le traitement des données réelles restent inchangés. [Modalités et limites](ACCES_SANDBOX.md#essai-démission-par-api).

## Reprise après une lecture interrompue · 17 décembre 2026

Une première page peut signaler une validation et la suivante un rejet. Dans la recette serveur, la lecture du journal suspend désormais l’aperçu d’encaissement avant le premier appel de consultation. Le journal conserve les événements déjà lus. Le formateur voit « Suivi incomplet » tant que le serveur n’a pas confirmé la fin de la lecture. Une alerte de refus ou de rejet déjà connue reste prioritaire.

| Cas de recette | Contrôle attendu |
| --- | --- |
| Coupure avant la première page ou entre deux pages | Conserver le dernier événement enregistré et suspendre l’aperçu, même si une lecture précédente avait abouti. |
| Page suivante annoncée puis réponse vide | Conserver l’attente après redémarrage. Un historique vide reste acceptable si aucune suite n’a été annoncée. |
| Deux lectures concurrentes | Seule la plus récente peut poursuivre et terminer la lecture au bon emplacement. |
| Reprise sur un rejet tardif | Afficher le rejet, garder le solde intact et bloquer l’aperçu, sans nouveau dépôt. |

Le pilote local `runSandboxDispatch` reprend avec `allowDeposit=false` sur la même entreprise et la même pièce. Une lecture complète signifie que les pages disponibles ont été lues lors de ce passage. De nouveaux événements peuvent arriver ensuite. La table de travail `billing.sandbox_syncs` reste privée. L’interface ne reçoit que l’indicateur de complétude, sans identifiant de lecture. Aucun export portable ne réactive une lecture en cours.

Ces scénarios utilisent une base jetable et des réponses simulées. Le rejet observé chez le prestataire relève de l’essai séparé du 17 décembre. La fonction de prévisualisation reste sans envoi.

## Vérification des copies et des rejets · 17 décembre 2026

L’export de recette du propriétaire ajoute un index des statuts par pièce, produit dans la même lecture PostgreSQL que le journal. Le champ `event_index_version` vaut 1. Chaque transmission contient la correspondance `event_codes` entre les identifiants des événements et leurs codes. La comparaison ne dépend pas de l’ordre des lignes.

- Le coffre compare les deux représentations avant l’archivage et après restauration. Il vérifie également l’émetteur, l’unicité des références et la cohérence des accusés. Un événement répété, absent, réaffecté à une autre facture ou remplacé par un statut différent interrompt le contrôle.
- L’outil de sortie vérifie les pièces, les historiques et les empreintes des originaux de tout le lot avant la première copie. Une erreur de rendu ou une interruption de stockage peut encore laisser un répertoire partiel. Seul le manifeste final accompagné de la vérification des empreintes permet de terminer la reprise.
- Les anciens exports entièrement dépourvus d’index restent lisibles. Ils ne permettent pas cette comparaison supplémentaire. L’index ne constitue pas une preuve indépendante en cas de modification simultanée du journal et de l’index. Conserver séparément le reçu de la copie chiffrée.

Les contrôles utilisent `tests/billing/test_vault.py`, `tests/billing/portable_trial.mjs` et le scénario PostgreSQL `test_sandbox_dispatch_across_restarts` avec une facture, un avoir rejeté et un dépôt refusé.

## Comparaison des encaissements · 17 décembre 2026

Le scénario `test_sandbox_payment_from_provider_to_trainer_never_changes_balance` traite un retour simulé par le connecteur, avec une interruption et une reprise du journal, puis vérifie la réponse destinée au formateur. Seule une action de règlement ou d’annulation change le solde de la facture testée. L’essai utilise une base jetable, sans transfert d’argent ni appel à un compte SUPER PDP.

| Cas sur une facture fictive de 300 € | Contrôle attendu |
| --- | --- |
| Un statut signale 75 € avant toute saisie | Vérification demandée. Solde de 300 €. |
| Le formateur enregistre 75 € à la même date et au même taux | Concordance. Solde de 225 €. |
| Écart d’un centime, de date ou de ventilation entre taux | Écart signalé, sans création ni correction de règlement. |
| Deux signaux ou deux versements identiques | Vérification demandée, sans rapprochement arbitraire. |
| Deux versements de 75 € et 45 € | Deux signaux concordent même en ordre inverse. Un signal unique de 120 € ou de 300 € reste à vérifier. |
| Annulation de la saisie de 75 € sur la facture à un versement | La concordance disparaît. Le solde repasse à 300 €. Aucun message correctif transmis. |
| Détail inexploitable ou absent | Le statut reste visible, sans présumer du montant. Aucun nouvel aperçu d’encaissement. |
| Journal incomplet, refus, litige ou rejet | L’alerte de transmission reste prioritaire. |

Le calcul relit les règlements à chaque consultation. La comparaison porte sur les montants en centimes, la date effective et chaque taux de TVA. L’historique doit être complet et présenter une validation technique ou les quatre étapes de remise. Les hypothèses et limites figurent dans [le protocole de transmission](TRANSMISSION_RECETTE.md#comparaison-en-lecture-seule-des-encaissements).

## Validation restante avant un pilote

1. **Entreprises fictives** — contrôler à nouveau les permissions et les deux identités au début de chaque session. Garder les secrets hors du dépôt.
2. **Parcours fournisseur** — la facture, l’avoir après interruption, les deux adresses, le [paiement partiel et le rejet après dépôt](ACCES_SANDBOX.md#résultat-du-pilote-de-paiement-et-de-rejet) sont confirmés dans le bac à sable. Confirmer le protocole de correction d’un encaissement déjà déclaré avant tout essai de correction externe. Vérifier les références, les originaux, les statuts et les montants, sans renvoi automatique.
3. **Points à confirmer par écrit** — accès multi-émetteurs et révocation, signatures d’événements, délais de visibilité, restitution de l’original, régularisation des périodes, contrôles d’identité, tarification, hébergement, incident et sortie. Aucun contact fournisseur lancé.
4. **Données** — conserver le reçu de la copie séparément de la clé de déchiffrement et du fichier. Valider le coffre indépendant, les habilitations, les délais de restauration, les mesures de purge et la mise à jour du registre et de la notice. Les essais ne valent pas validation réglementaire.
5. **Retour arrière** — arrêter le processus local par son signal d’arrêt et conserver les résultats de recette si nécessaire. Pour abandonner cette version, revenir sur la branche de composition et recréer une base jetable. Aucune modification du site en ligne à annuler.

Le module formateur garde sa simulation manuelle. Aucune campagne, relance réelle, modification DNS ou notification de compte ou de mission. La délivrabilité générale reste distincte du présent lot.

## Lecture périodique des retours et contrôle à l’écran · 17 décembre 2026

Sur la base de recette jetable, `refreshSandboxBatch` sélectionne une seule entreprise et une seule identité de test. Il parcourt uniquement les tentatives déjà réservées, hors dépôts refusés. La lecture peut retrouver un accusé perdu par référence et empreinte. Seules les requêtes GET de consultation sont permises au transport. Le serveur vérifie l’identité avant de lire les événements. Aucun accès à la plateforme n’est confié au navigateur.

`watchSandbox` s’utilise côté serveur avec un signal d’arrêt et les dépendances de test. Chaque cycle traite dix pièces par défaut, au maximum cinquante. Le suivant reprend après la dernière pièce du lot, puis revient au début après le dernier lot. Une panne sur une pièce laisse le reste du lot avancer. La tentative est relue au prochain passage. Aucun démarrage au chargement du module, aucune tâche planifiée installée.

La recette Chromium contrôle aussi la fiche après la saisie de 75 € sur 300 €. Le processus de test dépose six événements fictifs dans PostgreSQL. Deux actualisations par la véritable passerelle du formateur doivent afficher la concordance et laisser un seul paiement, un solde de 225 € et les originaux inchangés. Le résultat de ce contrôle est indépendant des historiques simulés directement à l’écran.

## Versements successifs et annulation ciblée · 17 décembre 2026

Le formulaire annonce le montant encaissé et le solde prévus avant validation. Chaque règlement a un numéro dans l’historique de la facture. Pour une annulation, le formateur retrouve la date, le moyen de paiement, le montant et la référence éventuelle. Un encaissement déjà annulé reste visible et ne figure plus dans le sélecteur. L’opération laisse la déclaration externe intacte.

Le formulaire joint le solde consulté à chaque paiement et annulation. Sous verrou sur la facture, le serveur compare ce solde au solde courant. Si deux formulaires ouverts sur 300 € soumettent chacun 75 €, une seule écriture doit aboutir. Pour saisir un deuxième paiement, rouvrir le formulaire sur le solde actualisé. En cas de perte de réponse, la reprise de la même commande retrouve le premier résultat. Cette protection de concurrence concerne les formulaires qui fournissent le solde attendu.

| Étape simulée | Résultat attendu dans la fiche |
| --- | --- |
| 75 € saisis et un retour de 75 € | Concordance, reste 225 € |
| Ajout de 45 € avant le retour correspondant | 120 € enregistrés, reste 180 €, 45 € sans retour correspondant |
| Deux retours distincts de 75 € et 45 € | Deux correspondances et solde toujours à 180 € |
| Annulation des 75 € | Les 45 € restent enregistrés, reste 255 €, contrôle externe demandé |
| Annulation des 45 € | Les deux annulations restent visibles et le solde revient à 300 € |
| Avoir intégral | Solde nul, aucune relance possible, export des deux originaux |

Le rapprochement partiel exige des montants, dates et taux complets et une correspondance unique pour tous les éléments d’un côté. Aucun montant déduit d’un retour incomplet, contradictoire ou dupliqué n’est proposé. Les signaux supplémentaires sont à vérifier. Les empreintes restent hors du navigateur.

L’[opération de déclaration](https://www.superpdp.tech/openapi/#superpdp/tag/invoice_events/POST/v1.beta/invoice_events) décrit le montant négatif pour un remboursement d’acompte. Le cas testé ici concerne une erreur de saisie sur une facture de services. Aucune déclaration négative, seconde déclaration externe, relance ni correction fournisseur n’est lancée par ces essais. La [réponse du support du 18 décembre](DONNEES_ET_CONTRATS.md#encaissements--réponse-du-support-du-18-décembre-2026) a ensuite confirmé un montant par versement et le principe du montant négatif pour cette correction. Les détails de mise en œuvre et la validation chez le prestataire restent ouverts.


## Détail de la correction simulée · 19 décembre 2026

Le [suivi sur la facture](../../../src/billing/Delivery.jsx) propose une explication repliable après une annulation locale lorsque chaque règlement initial correspond à un retour distinct et vérifié. Exemple sur une facture fictive de 300 € TTC avec deux versements de 75 € et 45 €. La correction du premier donne trois lignes de +75 €, +45 € et −75 €. Le montant net est de 45 € et le solde de la facture reste de 255 €. Une seconde annulation des 45 € donne un net nul.

Le [rapprochement](../../../supabase/operations/billing/040_sandbox_receipts.sql) vérifie que le journal est complet et que les dates, montants et ventilations de TVA des versements sont concordants et uniques, indépendamment de l’ordre des retours. Un cumul de 120 € à la place des deux versements, une date différente, un retour manquant, un doublon ou une pièce rectificative empêchent cette projection. Les empreintes et les références techniques des paiements restent sur le serveur. Le contrôle final de l’écran écarte aussi les codes inattendus et les réponses périmées.

Le statut reste « Encaissement à vérifier ». Le détail n’effectue aucune écriture, aucun envoi de statut et aucun remboursement. Le lanceur isolé et les droits des comptes de recette sont inchangés. Avant un essai externe, obtenir un exemple de ventilation, de datation et de rattachement à la déclaration initiale.

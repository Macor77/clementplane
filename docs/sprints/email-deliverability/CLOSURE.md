# Finalisation du sprint e-mails #53 — 31 décembre 2026

**Clôturé — configuration, recette et correctif Communications V1.11.1 validés.** Les contrôles serveur et administrateur sont livrés ; le domaine Nouveautés, l’expéditeur et la configuration serveur sont maintenant validés, avec une recette réelle réussie. Les preuves du 30 décembre restent conservées plus bas comme historique. La clôture ne constitue ni une ouverture générale des campagnes, ni une garantie de remise future ou de lecture humaine.

## État courant et preuves du 31 décembre

| Contrôle | Résultat et preuve | Portée |
|---|---|---|
| DNS Nouveautés | Trois entrées IONOS ajoutées, TTL 3 600 ; toutes les lignes antérieures conservées à l’identique ; quatre contrôles Brevo concordants | DMARC existant hérité, non modifié |
| Domaine et expéditeur | `actualites.clementplane.fr` authentifié ; Clementplane `nouveautes@actualites.clementplane.fr` vérifié dans Brevo | Aucun changement des DNS du site, de Google Workspace ou du domaine principal |
| Configuration | `EMAIL_NEWS_SENDER` enregistré à 11:04:50 UTC (12:04:50 à Paris) | Garde commune déjà active, aucune nouvelle migration |
| Recette réelle | Un clic « M’envoyer un test » depuis le compte administrateur connecté de Vincent, avec son autorisation explicite ; aucun public sélectionné | Un seul destinataire, aucune campagne |
| Journal | `8fb09baa-f5d1-478d-8a25-0536216a8087`, une tentative ; réservé, accepté puis `delivered` à 11:08:42 UTC ; erreur NULL | Détail dans [DEPLOYMENT.md](DEPLOYMENT.md) |
| Réception | Message retrouvé en boîte de réception, catégorie Updates ; SPF, DKIM `actualites.clementplane.fr` et DMARC réussis | En-têtes de réception ; aucune lecture humaine déduite |
| Identité | From `nouveautes@actualites.clementplane.fr`, Reply-To `contact@clementplane.fr` | Correspondance entre le test reçu et la configuration attendue |
| Circuits distincts | SMTP Auth actuel vérifié ; inventaire documentaire complété avec preuves antérieures et état de file actuel | Ils restent hors des nouveaux compteurs |
| État final | Essential ouvert ; nouveautés, factures et relances en pause ; plafonds inchangés | Aucun envoi additionnel après la recette |

Le SMTP Auth est confirmé actif dans Supabase : relais `smtp-relay.brevo.com`, port 587, nom Clementplane, expéditeur `contact@clementplane.fr`. Lecture ciblée des seuls paramètres non secrets ; aucun mot de passe ou clé lu. Le documentaire conserve son circuit séparé : les preuves d’invitation, code et alerte Monit du 2 décembre restent applicables ([recette V1.8.0](../v1.8.0/ACCEPTANCE.md)). Le relevé du 31 décembre compte deux messages `accepted`, deux `cancelled`, aucun en attente, en cours d’envoi ou incertain. Aucun nouveau contrôle SSH/Monit ni nouvelle recette documentaire ne sont revendiqués.

## Matrice courante des neuf critères d’acceptation

| Critère | État, preuve datée et environnement | Action restante |
|---|---|---|
| 1 — Droits administrateur | Vérifié : contrats SQL/RLS et refus navigateur du 30 décembre, toujours applicables ; contrôles Quality du correctif réussis | Aucune |
| 2 — Quotas, concurrence et doublons | Preuve antérieure applicable : contrats SQL du 30 décembre ; transport et règles serveur inchangés par V1.11.1 | Aucune |
| 3 — Événements répétés et tardifs | Preuve antérieure applicable : déduplication et historique validés le 30 décembre ; serveur inchangé | Aucune |
| 4 — Rejets et blocages | Preuve antérieure applicable : hard bounce, invalidité, plainte et non-levée par ouverture validés le 30 décembre ; aucune levée exécutée | Suivi périodique normal des blocages |
| 5 — Flux indépendants et refus sur erreur SQL | Preuves du 30 décembre applicables ; garde active et trois flux optionnels en pause constatés le 31 décembre | Aucune ouverture supplémentaire |
| 6 — Décisions métier conservées malgré l’échec | Preuve antérieure applicable : contrats métier du 30 décembre ; aucun changement de ces traitements | Aucune |
| 7 — Relances explicites et confirmation actualisée | Recette facturation du 30 décembre applicable et CI facturation du correctif réussie ; aucun transport réel ajouté | Futur raccordement hors périmètre |
| 8 — Simulation, acceptation, remise, erreur et incertitude | Vérifié : six nouvelles régressions Communications, dix scénarios e-mails au total ; CI finale et contrôle de sélection en production ; états serveur antérieurs préservés | Aucune |
| 9 — Recette hors ligne et absence de campagne | Vérifié : régressions sur données fictives/réponses simulées ; contrôle final de production sans envoi ; les tests réels uniques des 30 et 31 décembre disposent de leurs autorisations distinctes documentées dans PLAN.md | Aucune campagne autorisée par la clôture |

Les preuves antérieures ne sont pas présentées comme de nouvelles exécutions. La recette réelle du 31 décembre, ses en-têtes et les réglages Brevo lus sont conservés ci-dessus et dans DEPLOYMENT.md et PRIVACY.md. Aucun appareil physique ou nouvelle recette documentaire n’est revendiqué.

## Exploitation et suivi distincts

`essential` reste ouvert ; `news`, `billing` et `billing_reminders` sont en pause, plafonds inchangés. Le flux Nouveautés a été ouvert uniquement pour la recette autorisée, puis remis en pause. Le transport réel des factures et relances demeure hors du pilote et n’est pas ouvert par cette clôture. Aucune campagne n’a été envoyée.

Les défauts observés le 31 décembre sont corrigés en V1.11.1 : la confirmation du test exige exactement un message accepté, sans échec ni résultat incertain, et précise « accepté par le prestataire ». Échec et incertitude ont des retours distincts. Le compteur ne conserve que la sélection courante ; l’envoi reste désactivé sans sélection, pendant le calcul ou en cas d’échec de ce calcul. Le groupe de choix des populations utilise un fieldset et une legend, avec des noms accessibles individuels. Ces corrections du critère 8 sont validées par la recette simulée et le contrôle de production décrits dans DEPLOYMENT.md. La réception réelle reste attestée séparément par le journal serveur, le webhook et les métadonnées de réception ; le toast ne constitue pas une preuve de livraison.

La revue de conservation reste attribuée à Vincent au 31 mars 2027 ; aucune purge ou levée de blocage n’a été exécutée. Les suppressions anti-abus, les conditions fournisseur et les réglages de suivi conservent leur suivi opérationnel distinct. Deux images de suivi ont été constatées dans le HTML du message de recette. Lecture Brevo du 31 décembre : suivi anonyme désactivé ; journaux et aperçus conservés un mois pour tous les expéditeurs. Ces réglages préexistants n’ont pas été modifiés ; détails dans PRIVACY.md. Aucune affirmation d’absence de suivi dans le message n’est faite. L’absence de recertification globale des contrats n’est pas présentée comme une certification, ni transformée en nouveau périmètre de développement.

## Version et archivage

La [PR #71](https://github.com/Macor77/clementplane/pull/71) est fusionnée. Commit applicatif `3ac241c384dbb02a834d394e4fedead4e2448cdf`, arbre `68468f8fb2e3d367c9dcd5137eec987bfd80a646`, identique à celui du head testé `890765819a61ea301c41c19933d543eb9a656cc2`.

[Quality PR](https://github.com/Macor77/clementplane/actions/runs/52956441768) et [Quality main](https://github.com/Macor77/clementplane/actions/runs/52957760757) réussis : 533 tests unitaires et 144 parcours navigateur, dont dix scénarios e-mails. [Facturation isolée](https://github.com/Macor77/clementplane/actions/runs/52956441853) réussie. Lint et build réussis ; deux avertissements hooks préexistants, aucune vulnérabilité haute ou critique et cinq avis modérés de l’outillage déjà présents en V1.11.0. Aucun seuil de contrôle abaissé.

Vercel `dpl_GKCCS5cKcWMpXqpxEi2LCVgPLABE` est READY sur ce commit ; la version V1.11.1 et le parcours Communications ont été contrôlés en production par lecture et sélection des populations : compteur courant, retour à zéro sans sélection et envoi désactivé sans destinataire. Aucun nouveau test e-mail réel ni campagne n’a été déclenché. Les erreurs et résultats incertains sont couverts par les réponses simulées de la recette navigateur.

La première CI du head `686588e9ef8b63dcd091562d8bf2e86817fafc4a` avait réussi les 533 tests unitaires et 143 parcours navigateur sur 144. L’unique échec concernait le nom accessible de la case OF, réellement mal formé par des labels imbriqués ; le défaut a aussi été constaté dans l’interface de production. Il a été corrigé avec fieldset/legend et le style associé, sans affaiblir ni supprimer l’assertion. Ce résultat initial reste un échec documenté ; les CI finales réussies ci-dessus portent sur le code corrigé.

La [release publique v1.11.1](https://github.com/Macor77/clementplane/releases/tag/v1.11.1) et son tag désignent exactement `3ac241c384dbb02a834d394e4fedead4e2448cdf`. Publication : `2026-12-31T11:45:07Z` (31/12/2026 à 12:45:07 à Paris). Archive `Clementplane_v1.11.1_Sources.zip` : 26 306 254 octets, 1 360 fichiers. SHA-256 : `34277465433657fb5a98f1dbe3d3e252ade90a937697500aaf847b08f06c357d`. Le [workflow de release](https://github.com/Macor77/clementplane/actions/runs/52958629492/job/163965716653) a réussi après téléchargement du ZIP et de son empreinte, contrôle SHA-256, test d’intégrité ZIP et vérification de `SOURCE_COMMIT.txt`.

Ce complément de clôture est documentaire, après le tag. Il ne modifie aucun code applicatif ni dépendance ; le commit applicatif ci-dessus reste la cible de la release et du tag. Aucun tag publié ne doit être déplacé et aucun marqueur de publication ne doit être repris pour ce seul complément.

Le tag `v1.10.0`, sa release et son archive vérifiée restent fixés au commit `60853e8af120b9e9703bdd1f03fff7e7ed43557e` ; `v1.11.0` conserve également sa cible. Aucune référence historique n’est déplacée.

## Documentation, information et communication

Revue de Découvrir Clementplane, FAQ, tutoriels, explications, captures, landing et évolutions publiques : aucun changement supplémentaire nécessaire pour ce correctif réservé à l’administrateur. Il ne modifie aucun parcours formateur/OF ni les promesses publiques. Aucune communication générale Nouveautés n’est nécessaire pour cette correction ; aucune campagne envoyée. Le programme Formateurs partenaires reste indépendant.

La revue technique RGPD est consignée dans PRIVACY.md : informations et conservation précisées, CGU et référence de notice inchangées ; deux images de suivi fournisseur observées, suivi anonyme désactivé et rétention fournisseur d’un mois lus sans modification. Les contrats ne sont pas recertifiés. La revue de conservation du 31 mars 2027 et la gouvernance fournisseur constituent un suivi normal, sans réserve réputée acceptée. Aucun autre sprint n’est lancé.

## Historique de la livraison du 30 décembre 2026

Les statuts et restrictions qui suivent décrivent la situation au 30 décembre ; l’état courant ci-dessus les complète et lève le blocage DNS.

**Livraison technique réalisée ; exploitation non clôturée.** Les gardes serveur et l’interface sont publiées, avec un test unique autorisé ayant abouti à `delivered`. Le DNS Nouveautés, les circuits distincts et les actions d’exploitation restent ouverts. Le tag, la release et le ZIP sont publiés et vérifiés ; ces preuves ne ferment pas les réserves d’exploitation.

La [PR #66](https://github.com/Macor77/clementplane/pull/66) a été fusionnée sur main **`7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`**, arbre identique au head **`8d382d445a11ef4977a28b8ba393845bbf6612fa`** testé par les trois CI. Le complément Reply-To du flux Nouveautés fermé et le dossier de livraison sont inclus dans le commit final **`60853e8af120b9e9703bdd1f03fff7e7ed43557e`**, arbre **`8bf40fa172830bbf884540006cf556ef30bfa79f`**, cible exacte du tag `v1.10.0` et de la release.

Vercel final **`dpl_9BKwLeQDm19AFvv7uB2dnnYgWXpg`** est READY sur `60853e8`, avec `app.clementplane.fr`, `www.clementplane.fr` et `clementplane.fr` attachés. Le contrôle final de `app.clementplane.fr` renvoie HTTP 200 et le même script `app-CLChTdDA.js` que le déploiement vérifié. Le package porte `1.10.0` et l’affichage de version en dérive ; la notice actualisée a été relue dans le navigateur. Aucune session utilisateur connectée en production n’est revendiquée. Les versions serveur, droits et preuves détaillées sont conservés dans [DEPLOYMENT.md](DEPLOYMENT.md).

### Matrice de validation

| Exigence / contrôle | État, preuve et environnement | Suite / limite |
|---|---|---|
| Périmètre | Quatre flux, pauses, plafonds, incidents, journal, relecture relances ; PLAN.md | Identité expéditeur formateur au raccordement du futur transport facturation |
| Tests généraux | 525 tests Vitest, 76 fichiers ; Quality final réussi sur `60853e8` | Refaire les contrôles si le code évolue |
| Facturation JS | 227 tests Node réussis, dont 4 tests relecture | Aucun nouveau transport réel livré |
| SQL délivrabilité | PGlite : permissions, CAS, quotas, répétitions, suppression, incertitude, événements désordonnés, purge et cloisonnement | Conditions de purge suivies par l’opérateur |
| Installation / restauration | 10 tests ciblés PostgreSQL : seed, privilèges/RLS, inventaire et conservation exacte des réglages restaurés | Journaux vides dans la restauration complète, limite détaillée ci-dessous |
| SQL relances | 5 scénarios PostgreSQL ciblés : concurrence, ack périmé, droits, replay, solde/litige ; fondation complète de 216 tests avec XML/pgcrypto | Le banc isolé ne vaut pas ouverture des relances réelles |
| UI | 134 parcours Playwright réussis, dont 4 e-mails à 390/1440 px ; droits refusés, conflit de réglages et captures inspectées | Aucun appareil physique revendiqué |
| Android | Chrome API 36 et WebView API 35 réussis ; Chrome après une relance ciblée | Timeout initial conservé dans les preuves, sans cause établie |
| Qualité | Build, lint, SQL/RLS et audit au seuil high réussis ; diff sans erreur d’espacement | 2 avertissements hooks et taille bundle préexistants ; avis moderate minimatch/glob, aucune dépendance ajoutée |
| Revue | Revue croisée des écritures tardives, incertitudes, verrous, purge, doublons et erreurs webhook ; revue finale de la confidentialité | La recette réelle couvre le circuit de contact essentiel testé |
| Supabase | Migration ciblée appliquée sous `20261230161454`, sept fonctions ACTIVE, sources et droits contrôlés | Aucun db push global ; ne pas rejouer le fichier sous son horodatage local |
| Activation | `EMAIL_DELIVERY_GUARDS_ENABLED=true` enregistré à 16:40:51 UTC après les CI | Le réglage SQL seul ne constitue jamais une preuve d’activation |
| Transport | Domaine `clementplane.fr` et expéditeur `contact@clementplane.fr` validés ; un test unique essential réservé, accepté puis livré | Ni boîte principale ni lecture humaine attestées ; DNS Nouveautés en attente |
| Vercel / version | Production finale READY sur `60853e8`, trois domaines officiels attachés ; HTTP 200 et script vérifiés | Référence exacte identique au tag et à l’archive |
| Documentation | Notes de version et dossier de mise en service actualisés ; preuves d’archivage ajoutées après le tag | Complément documentaire uniquement, sans changement de code ni déplacement du tag |
| RGPD | Notice datée publiée et relue ; CGU et identifiant privacy inchangés ; historique douze mois, blocages minimaux séparés | Revue Vincent le 31 mars 2027 ; aucune purge ou levée réputée exécutée |
| Découvrir Clementplane | Tutoriels publics conservés : sprint technique/admin, facturation réelle non étendue ; notice de non-garantie dans l’écran admin | Revoir l’aide formateur lors de l’ouverture réelle des relances |
| Évolutions envisagées | #53 livré techniquement ; exploitation ouverte ; #54 prochaine priorité ; partenaires indépendants | Aucun sprint suivant lancé automatiquement |
| Communication | Un test autorisé vers `contact@clementplane.fr`, aucun autre test ni campagne | Aucun e-mail de nouveautés décidé ou envoyé pour cette livraison technique |
| GitHub | PR #66 fusionnée ; commit final `60853e8` vérifié par Quality puis archivé | Conserver les preuves antérieures Android/facturation pour leurs périmètres inchangés |
| Tag, archive et release | `v1.10.0` publié sur `60853e8` ; ZIP téléchargé, SHA-256, intégrité ZIP et SOURCE_COMMIT vérifiés | Tag conservé immuablement sur ce commit ; réserves d’exploitation distinctes |
| Retour pilotage | RETOUR_PILOTAGE.md, OPERATIONS.md et DEPLOYMENT.md actualisés | DNS et exploitation restent ouverts |

### Activation et test réel unique

La première tentative d’activation a été refusée par le contrôle automatique d’approbation tant que les CI du dernier head n’étaient pas achevées. Aucun flag sauvegardé, aucun test envoyé et aucun contournement pendant ce refus. Après les trois succès, le flag commun a été enregistré à **16:40:51 UTC (17:40:51 à Paris)**.

Un seul test, explicitement autorisé vers `contact@clementplane.fr`, a utilisé le circuit contact essentiel. Journal **`7aefbf96-98df-4582-be55-3b67528fb927`** : `reserved` à **16:41:20.250 UTC**, `accepted` à **16:41:21.033 UTC**, `delivered` à **16:41:22 UTC** ; erreur NULL, flux `essential`. Le retour du fournisseur atteste une remise technique. Aucun autre test, envoi de facture, relance ou campagne n’a été déclenché pour cette recette.

`essential` reste ouvert ; `news`, `billing` et `billing_reminders` restent en pause, sans changement de plafonds. Le statut de pause et le flag ont des fonctions distinctes ; la recette ne s’appuie pas sur les seuls réglages de l’écran administrateur.

Le contrôle après activation constate exactement une tentative et un événement de chacun des types `reserved`, `accepted`, `delivered`, avec les trois flux optionnels toujours en pause. La demande support synthétique a été clôturée à **16:43:08 UTC**, par mise à jour d’une seule ligne ciblée par identifiant, marqueur, adresse, source et statut initial ; aucune suppression ni nouvel e-mail.

### Preuves CI du code publié

Le [Quality final 52795927032](https://github.com/Macor77/clementplane/actions/runs/52795927032) est **réussi sur `60853e8af120b9e9703bdd1f03fff7e7ed43557e`** : 525 tests Vitest dans 76 fichiers et 134 parcours navigateur, avec les contrôles de qualité du workflow. Ce commit inclut les quatre nouveaux scénarios Reply-To.

Les contrôles antérieurs sur **`8d382d445a11ef4977a28b8ba393845bbf6612fa`**, identique en contenu au merge main `7c903c9f`, restent les preuves applicables aux périmètres Android/facturation inchangés ; ils ne sont pas présentés comme de nouvelles exécutions sur `60853e8` :

- [Quality #357 — 52792152277](https://github.com/Macor77/clementplane/actions/runs/52792152277) : succès, tests généraux et navigateur, SQL/RLS, build et audit au seuil high.
- [Facturation isolée #159 — 52792152227](https://github.com/Macor77/clementplane/actions/runs/52792152227) : succès PostgreSQL et mobile, installation et restauration incluses.
- [Android #50 — 52792152419](https://github.com/Macor77/clementplane/actions/runs/52792152419) : succès WebView API 35 ; Chrome API 36 réussi à la seconde tentative.

La première tentative Chrome a expiré sur « Agenda inaccessible » après le changement de compte, alors que le contrôle refusant l’ancienne facture venait de passer. Une seule relance ciblée, sans changement du code ni affaiblissement d’assertion, a réussi le parcours complet : retour Agenda, lien protégé, coupure/rétablissement, second facteur, export unique, déconnexion et démarrage à froid. Le timeout initial reste un incident de test non expliqué ; la réussite suivante ne démontre pas à elle seule son absence future.

Au head précédent `517288d8`, Quality avait identifié une assertion de version figée à V1.9.0. Elle a été remplacée par une comparaison exacte avec la version du package ; le scénario ciblé a réussi avant publication. Aucun contrôle PWA n’a été retiré. Les fonctions serveur initialement livrées reprennent `db23af5b`, dont les trois workflows avaient également réussi.

La dernière revue a ajouté un Reply-To explicite vers contact@clementplane.fr au seul flux Nouveautés, toujours fermé, pour préserver les réponses lors de son futur changement de From. Quatre nouveaux scénarios du handler contrôlent les corps réellement transmis en mode simulé actif/inactif ; les 33 tests ciblés sont réussis. `send-feature-announcement` v31 est déployée, sans envoi de nouveautés. Le commit d’archivage `60853e8` inclut ce complément et son Quality a réussi avant publication de la release ; détails dans DEPLOYMENT.md.

Les preuves initiales de volumétrie restent accessibles : [Quality 52782450955](https://github.com/Macor77/clementplane/actions/runs/52782450955), 521 tests Vitest et 134 parcours Playwright ; [Facturation 52782451061](https://github.com/Macor77/clementplane/actions/runs/52782451061), 227 tests Node et 216 tests PostgreSQL.

### Conservation et sauvegarde

Le tableau de bord Supabase a affiché sept sauvegardes quotidiennes PHYSICAL, dernière au **29 décembre 2026 à 22:39:05 UTC (23:39:05 à Paris)**. Aucune restauration exécutée. Cette preuve porte sur la présence et les métadonnées ; les objets Storage ne sont pas inclus.

Le relevé préalable de **443 journaux** trouve le plus ancien au **19 août 2026 à 08:45:05 UTC**, soit une première échéance à douze mois le **19 août 2027** ; aucun journal de plus de douze mois. La revue de Vincent au **31 mars 2027** est donc compatible avec ce relevé. La purge service-only n’est pas planifiée automatiquement et aucune exécution n’est revendiquée. Les suppressions minimales restent distinctes : rectification technique vérifiée, opposition uniquement sur demande explicite du titulaire.

La restauration complète de recette utilise des journaux e-mail vides. Les réglages modifiés et leurs timestamps sont vérifiés séparément ; aucune reprise complète de tentatives, événements et suppressions déjà peuplés n’est revendiquée.

### Réserves d’exploitation et archivage

- `actualites.clementplane.fr` reste en attente d’authentification DNS après la connexion IONOS déclinée. Aucun expéditeur Nouveautés ni campagne activé.
- Le SMTP Auth et le service documentaire/VPS restent des circuits essentiels séparés, non couverts par les nouveaux compteurs. Leur inventaire et leurs contrôles d’exploitation demeurent distincts.
- Aucun transport de facture ou de relance n’est ajouté au pilote. L’identité « formateur via Clementplane » et le replyTo vérifié restent à traiter lors de son raccordement.
- Une garde traite un seul destinataire ; les copies exigent leur propre journal. Les anciennes reprises 429 deviennent un blocage avec réexamen manuel lorsque la garde est active. Un résultat incertain exige un rapprochement avant toute nouvelle action.
- Les vérifications Brevo et le test `delivered` n’attestent ni boîte principale, ni lecture humaine, ni recertification des contrats ou paramètres de suivi fournisseur. Aucune réserve n’est considérée comme acceptée par le seul fait de cette publication.

L’intégration des publications du site jusqu’à main `f8fbf0ce` a conservé le code, l’historique documentaire et les contrôles Quality. Les manifestes du banc facturation ont été adaptés au namespace privé : installation neuve sans reprise des événements/réglages, restauration avec conservation du snapshot. L’historique des migrations n’a pas été rejoué en production.

La [release publique v1.10.0](https://github.com/Macor77/clementplane/releases/tag/v1.10.0), non brouillon, a été publiée le **30 décembre 2026 à 16:57:27 UTC (17:57:27 à Paris)**. Le tag et la cible de release correspondent exactement au commit **`60853e8af120b9e9703bdd1f03fff7e7ed43557e`**, arbre **`8bf40fa172830bbf884540006cf556ef30bfa79f`**.

- Archive : `Clementplane_v1.10.0_Sources.zip`, **23 263 510 octets**, **1 325 fichiers**.
- SHA-256 vérifié : `43a7e32425a5fe7ff3f31b0ca1c53155898c7f1a7eb64a390bb8fb479ee2c4e0` ; fichier de contrôle `.sha256` de **99 octets**.
- [Workflow Release 52796937463, job 163424344507](https://github.com/Macor77/clementplane/actions/runs/52796937463/job/163424344507) : **succès** après téléchargement des pièces, contrôle `ZIP: OK`, test ZIP terminé et `SOURCE_COMMIT` vérifié.

Le présent complément de preuves intervient après le tag et ne modifie aucun code applicatif. **Le tag reste immuable sur `60853e8` et ne doit pas être déplacé** pour y inclure cette documentation. L’archivage est validé ; le verdict reste **exploitation non clôturée**, avec les réserves DNS et circuits distincts ci-dessus.

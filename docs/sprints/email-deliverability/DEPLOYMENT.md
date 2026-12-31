# Journal de mise en service — état au 31 décembre 2026

**Clôturé — configuration, recette et correctif Communications V1.11.1 validés.** La recette réelle Nouveautés complète le test essentiel du 30 décembre. La configuration et ses preuves sont distinctes du correctif applicatif V1.11.1 documenté ci-dessous ; aucun secret d’authentification n’est recopié.

## DNS et expéditeur Nouveautés

Après retour du contrôle par Vincent, la zone IONOS a été lue puis trois entrées manquantes ont été créées, TTL 3 600 secondes :

| Type | Nom relatif dans clementplane.fr | Valeur |
|---|---|---|
| TXT | `actualites` | `brevo-code:27fee28274d270d0c82d82b2c8842673` |
| CNAME | `brevo1._domainkey.actualites` | `b1.actualites-clementplane-fr.dkim.brevo.com` |
| CNAME | `brevo2._domainkey.actualites` | `b2.actualites-clementplane-fr.dkim.brevo.com` |

La comparaison de la table avant/après confirme trois ajouts et toutes les lignes antérieures conservées à l’identique. Le DMARC du domaine principal, `p=none`, est hérité et reconnu par Brevo ; aucun DMARC supplémentaire, SPF, MX ou serveur de noms n’a été modifié. Brevo a validé le code, les deux DKIM et DMARC, puis affiché « Your domain has been authenticated. ». L’expéditeur Clementplane `nouveautes@actualites.clementplane.fr` est `Verified`.

`EMAIL_NEWS_SENDER` a été enregistré dans Supabase à **11:04:50 UTC (12:04:50 à Paris)**. La garde commune est déjà active. La valeur désigne le nouvel expéditeur vérifié ; aucune clé ni aucun mot de passe n’a été lu ou recopié.

## Recette réelle du 31 décembre

Vincent a explicitement autorisé le test vers l’adresse de son compte administrateur connecté. Un seul clic **« M’envoyer un test »**, aucun public sélectionné et aucune campagne. Le flux `news` a été ouvert pour ce test, puis remis en pause.

Journal **`8fb09baa-f5d1-478d-8a25-0536216a8087`** :

| Événement | Horodatage UTC |
|---|---|
| Création du journal | 11:08:40.151914 |
| Réservation, flux news | 11:08:40.620661 |
| Acceptation Brevo | 11:08:41.383209 |
| Remise, webhook delivered | 11:08:42 |

Une seule tentative, aucune erreur. Le message correspondant a été retrouvé par ses métadonnées dans la boîte de réception Gmail, catégorie Updates : **SPF pass, DKIM pass pour actualites.clementplane.fr, DMARC pass**. Le From est `nouveautes@actualites.clementplane.fr` et le Reply-To `contact@clementplane.fr`. L’adresse privée du destinataire et le MIME brut ne sont pas conservés dans ce dossier. Ces preuves attestent cette réception précise, sans inférer une lecture humaine ni garantir le classement de futurs messages. L’inspection du HTML a montré deux images de suivi (1 × 1 pixel et masquage par style), issues du dispositif fournisseur existant ; réglage lu le 31 décembre : suivi anonyme sur « No », journaux et aperçus conservés un mois pour tous les expéditeurs. Aucun réglage modifié ; le HTML et les URL de suivi ne sont pas recopiés.

`essential` reste ouvert ; `news`, `billing` et `billing_reminders` sont en pause, plafonds inchangés. Le flux Nouveautés a été ouvert uniquement pour la recette autorisée, puis remis en pause. Le transport réel des factures et relances demeure hors du pilote et n’est pas ouvert par cette clôture. Aucune campagne n’a été envoyée.

## Autres circuits essentiels

Le SMTP Auth est confirmé actif dans Supabase : relais `smtp-relay.brevo.com`, port 587, nom Clementplane, expéditeur `contact@clementplane.fr`. Lecture ciblée des seuls paramètres non secrets ; aucun mot de passe ou clé lu. Le documentaire conserve son circuit séparé : les preuves d’invitation, code et alerte Monit du 2 décembre restent applicables ([recette V1.8.0](../v1.8.0/ACCEPTANCE.md)). Le relevé du 31 décembre compte deux messages `accepted`, deux `cancelled`, aucun en attente, en cours d’envoi ou incertain. Aucun nouveau contrôle SSH/Monit ni nouvelle recette documentaire ne sont revendiqués.

## Correctif Communications V1.11.1 vérifié

Les défauts observés le 31 décembre sont corrigés en V1.11.1 : la confirmation du test exige exactement un message accepté, sans échec ni résultat incertain, et précise « accepté par le prestataire ». Échec et incertitude ont des retours distincts. Le compteur ne conserve que la sélection courante ; l’envoi reste désactivé sans sélection, pendant le calcul ou en cas d’échec de ce calcul. Le groupe de choix des populations utilise un fieldset et une legend, avec des noms accessibles individuels. Ces corrections du critère 8 sont validées par la recette simulée et le contrôle de production décrits dans DEPLOYMENT.md. La réception réelle reste attestée séparément par le journal serveur, le webhook et les métadonnées de réception ; le toast ne constitue pas une preuve de livraison.

La réussite de cette recette repose sur le résultat serveur, les événements et la réception, et non sur le seul toast ou le compteur de l’écran. Aucun renvoi de contrôle ou campagne n’a été déclenché pour vérifier ce correctif.

## Référence de livraison

La [PR #71](https://github.com/Macor77/clementplane/pull/71) est fusionnée. Commit applicatif `3ac241c384dbb02a834d394e4fedead4e2448cdf`, arbre `68468f8fb2e3d367c9dcd5137eec987bfd80a646`, identique à celui du head testé `890765819a61ea301c41c19933d543eb9a656cc2`.

[Quality PR](https://github.com/Macor77/clementplane/actions/runs/52956441768) et [Quality main](https://github.com/Macor77/clementplane/actions/runs/52957760757) réussis : 533 tests unitaires et 144 parcours navigateur, dont dix scénarios e-mails. [Facturation isolée](https://github.com/Macor77/clementplane/actions/runs/52956441853) réussie. Lint et build réussis ; deux avertissements hooks préexistants, aucune vulnérabilité haute ou critique et cinq avis modérés de l’outillage déjà présents en V1.11.0. Aucun seuil de contrôle abaissé.

La première CI du head `686588e9ef8b63dcd091562d8bf2e86817fafc4a` avait réussi les 533 tests unitaires et 143 parcours navigateur sur 144. L’unique échec concernait le nom accessible de la case OF, réellement mal formé par des labels imbriqués ; le défaut a aussi été constaté dans l’interface de production. Il a été corrigé avec fieldset/legend et le style associé, sans affaiblir ni supprimer l’assertion. Ce résultat initial reste un échec documenté ; les CI finales réussies ci-dessus portent sur le code corrigé.

Vercel `dpl_GKCCS5cKcWMpXqpxEi2LCVgPLABE` est READY sur ce commit ; la version V1.11.1 et le parcours Communications ont été contrôlés en production par lecture et sélection des populations : compteur courant, retour à zéro sans sélection et envoi désactivé sans destinataire. Aucun nouveau test e-mail réel ni campagne n’a été déclenché. Les erreurs et résultats incertains sont couverts par les réponses simulées de la recette navigateur. La session ouverte avant publication affichait encore l’ancien formulaire au premier rechargement ; un nouvel accès aux pages connectées a chargé V1.11.1, puis le formulaire corrigé. Les sélections ont été remises à zéro, les champs sont restés vides et aucun bouton d’envoi n’a été utilisé. Le suivi actualisé confirme une seule tentative Nouveautés, acceptée puis remise, zéro échec ou incertitude et les trois pauses conservées.

La [release publique v1.11.1](https://github.com/Macor77/clementplane/releases/tag/v1.11.1) et son tag désignent exactement `3ac241c384dbb02a834d394e4fedead4e2448cdf`. Publication : `2026-12-31T11:45:07Z` (31/12/2026 à 12:45:07 à Paris). Archive `Clementplane_v1.11.1_Sources.zip` : 26 306 254 octets, 1 360 fichiers. SHA-256 : `34277465433657fb5a98f1dbe3d3e252ade90a937697500aaf847b08f06c357d`. Le [workflow de release](https://github.com/Macor77/clementplane/actions/runs/52958629492/job/163965716653) a réussi après téléchargement du ZIP et de son empreinte, contrôle SHA-256, test d’intégrité ZIP et vérification de `SOURCE_COMMIT.txt`.

Ce complément de clôture est documentaire, après le tag. Il ne modifie aucun code applicatif ni dépendance ; le commit applicatif ci-dessus reste la cible de la release et du tag. Aucun tag publié ne doit être déplacé et aucun marqueur de publication ne doit être repris pour ce seul complément.

Les tags V1.10.0 et V1.11.0 sont conservés avec leurs archives historiques ; aucun changement serveur ni migration n’est nécessaire au correctif V1.11.1.

## Historique du déploiement du 30 décembre 2026

Les mentions « DNS en attente », « expéditeur non configuré » et « exploitation non clôturée » ci-dessous sont l’état historique du 30 décembre, désormais complété par les preuves ci-dessus.

**V1.10.0 publiée, protections activées et archive vérifiée. Test essentiel remis au destinataire autorisé. Exploitation non clôturée : DNS Nouveautés notamment en attente d’accès IONOS.**

### Base et fonctions serveur

Projet Supabase `hctvkynrgmnxjynbncdi`. Sauvegarde physique du 29 décembre 2026 à 22:39:05 UTC présente ; aucun essai de restauration pendant la bascule. Les objets Storage ne font pas partie de cette sauvegarde.

Migration source `20261230160000_email_deliverability.sql` appliquée avec succès sous la version distante **`20261230161454`**. Ne pas rejouer le fichier sous son horodatage local. Aucun `db push` global ni migration du simulateur de facturation appliqué au pilote.

| Fonction | Avant | Après | JWT passerelle |
|---|---:|---:|---|
| send-transactional-email | 48 | 49 | requis |
| send-feature-announcement | 28 | 29 | requis |
| notify-mission-response | 24 | 25 | contrôle applicatif existant |
| notify-mission-change-response | 21 | 22 | contrôle applicatif existant |
| submit-public-contact | 22 | 23 | requis |
| brevo-webhook | 25 | 26 | secret de webhook existant |
| billing-access-notify | 2 | 3 | contrôle applicatif existant |

Les sept fonctions sont `ACTIVE`. Sources et dépendances comparées exactement au code PR #66 `db23af5b513f6912ee5431f5ae881ccbb37bf53e` ; paramètres JWT préservés. Payloads de retour arrière préparés depuis les sources précédentes réellement déployées, sans exécution du repli.

Après l’actualisation de configuration globale, l’inventaire a indiqué les révisions 50/30/26/23/24/27/4 dans l’ordre du tableau, avec les mêmes empreintes de sources, points d’entrée et dates de modification. Il ne s’agissait pas d’une différence de code constatée. Le contrôle final du Reply-To ci-dessous porte ensuite `send-feature-announcement` à la révision 31.

Contrôle indépendant à 16:18:29 UTC : cinq tables privées RLS, aucun privilège de schéma/table/colonne pour anon/authenticated ; cinq RPC réservées au service, deux RPC administrateur avec contrôle is_platform_admin et search_path vide. Aucun droit EXECUTE pour PUBLIC/anon. Les deux nouveaux avertissements authenticated SECURITY DEFINER correspondent aux deux RPC administrateur ; cinq informations RLS sans policy correspondent aux tables volontairement fermées. Aucun incident critique. Aucune entrée d’e-mail créée ou envoyée depuis la migration lors de ce contrôle.

Contrôles SQL : essential ouvert (1 000/h, 10 000/j), news/billing/billing_reminders en pause (100/h, 1 000/j). Aucun événement ni tentative au contrôle initial.

### Activation et recette

Avant déploiement, EMAIL_DELIVERY_GUARDS_ENABLED, EMAIL_NEWS_SENDER et SENDER_EMAIL étaient absents de l’inventaire des secrets. Aucune valeur secrète lue. Les réglages SQL seuls n’attestent pas l’activation. Le flag commun **EMAIL_DELIVERY_GUARDS_ENABLED=true** a été enregistré dans Supabase le **30 décembre à 16:40:51 UTC (17:40:51 Paris)**, après réussite des trois contrôles CI et publication du frontend testé. Les autres paramètres sont restés absents ; news, billing et billing_reminders restent en pause.

Le premier clic de bascule avait été refusé par l’approbation automatique alors que la CI était en cours. Aucun flag n’avait été enregistré et aucun message n’avait été envoyé. L’activation a été reprise uniquement après succès des contrôles, vérification du même arbre Git en production et relecture de la notice publiée. Aucun contournement du refus.

Essai unique autorisé par Vincent vers **contact@clementplane.fr**, via le formulaire public, expéditeur Clementplane contact@clementplane.fr. Contenu entièrement synthétique, marqueur CP53-20261230-PUBLIC-01 ; aucun CC/BCC, accusé au demandeur ou autre destinataire. Demande support `b0741c2e-63bc-403e-82b5-66d1801091fe`, journal `7aefbf96-98df-4582-be55-3b67528fb927`.

| Événement réel | Horodatage UTC |
|---|---|
| reserved, flux essential | 16:41:20.250293 |
| accepted, fournisseur Brevo | 16:41:21.033749 |
| delivered, retour webhook | 16:41:22 |

Statut final relu : delivered, outcome accepted, aucune erreur. Cette preuve atteste une remise annoncée par le fournisseur, pas la boîte principale ni une lecture humaine. Le formulaire n’a pas été répété : chaque demande a un contenu distinct et ne constitue pas un test de déduplication. Les scénarios de doublon, suppression, incertitude et pause ciblée restent validés dans les bancs isolés.

La demande synthétique a été classée `closed` à 16:43:08 UTC par une mise à jour opérateur limitée à son ID, son marqueur, son adresse, sa source publique et son statut initial. Une seule ligne modifiée ; note explicite de recette, aucun nouvel e-mail, aucune suppression et aucune attribution à une session utilisateur. Le contrôle final retrouve une seule tentative et exactement un événement reserved, accepted et delivered ; les trois flux non essentiels restent en pause.

Rétention avant recette : 443 journaux, plus ancien du 19 août 2026 à 08:45:05 UTC, première échéance à douze mois le 19 août 2027 ; aucun journal hors durée. La revue opérateur du 31 mars 2027 précède cette échéance. Aucune purge exécutée.

### Interface et contrôles

Publication initiale : PR #66 fusionnée au commit `7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`. Son arbre `6284b35e79d88491d64ecb1b632904c44f83dbf1` est strictement identique au head testé `8d382d445a11ef4977a28b8ba393845bbf6612fa`. Vercel production `dpl_FpNSm8nviQnmuWWRRvG54rmmk9Wj` READY, alias app.clementplane.fr, www.clementplane.fr et clementplane.fr attachés. Notice de confidentialité actualisée relue sur le domaine public dans le navigateur.

Contrôle HTTP de cette publication initiale : réponse 200, bundle servi `appEntry-DI22PzRX.js`, version `1.10.0` et précisions de confidentialité présentes. La version affichée dérive de ce package ; le parcours connecté de réglages est contrôlé en CI, sans prétendre une nouvelle connexion à un compte réel pendant cette recette.

Contrôles du head exact : Quality `52792152277`, Facturation `52792152227`, Android `52792152419` réussis. Le contrôle de version a été corrigé pour lire package.json en conservant une comparaison exacte. Le premier essai Chrome virtuel avait dépassé trente secondes au retour à l’agenda ; la reprise du seul job a réussi l’intégralité du parcours. Aucun test affaibli. Cette intermittence reste à surveiller ; aucun appareil Android physique revendiqué.

### Domaines et périmètre restant

Brevo a confirmé l’authentification de clementplane.fr et l’expéditeur contact@clementplane.fr. actualites.clementplane.fr est préparé dans l’assistant Brevo, sans authentification attestée : connexion IONOS déclinée. Aucun enregistrement DNS, expéditeur Nouveautés ni campagne activé. Domaines et transport de facturation restent distincts du pilote actuel.

La livraison V1.10.0 conserve les publications éditoriales précédentes. Le tag et l’archive validés portent sur le commit final `60853e8af120b9e9703bdd1f03fff7e7ed43557e`, détaillé ci-dessous. Le présent complément documentaire après tag ne change pas le code applicatif et ne déplace pas cette référence de livraison.

### Dernier correctif du flux Nouveautés fermé

La revue finale a identifié qu’un futur From sur actualites.clementplane.fr ferait répondre vers une adresse du sous-domaine sans boîte attestée. Le payload serveur fixe désormais `replyTo` à Clementplane, contact@clementplane.fr ; aucune entrée client ne peut le remplacer. Une seule ligne métier ajoutée, sans modifier la garde commune, les droits ou les autres fonctions.

Quatre scénarios envoi/test avec garde active/inactive exécutent le handler et inspectent le corps transmis au fetch simulé : From dédié en mode actif, réponse au domaine principal dans les deux modes, destinataire unique, aucune copie et réservation/finalisation conformes. 33 tests ciblés réussis, lint et diff valides. Aucun e-mail supplémentaire envoyé.

Fonction `send-feature-announcement` déployée en **v31**, ACTIVE, JWT requis, à **16:49:37.754 UTC**. Empreinte du bundle : `86b5228b79434b3ba29d361e65e77fc1b6ad082804e34e6439334a96e5e855c6`. Le flux reste en pause, sans expéditeur dédié configuré. La recette réelle de ce flux attend son authentification DNS et un expéditeur validé ; le test essentiel précédent ne la remplace pas.

### Publication finale et archive vérifiée

Commit final **`60853e8af120b9e9703bdd1f03fff7e7ed43557e`**, arbre **`8bf40fa172830bbf884540006cf556ef30bfa79f`**. Il inclut le complément Reply-To ci-dessus et le dossier de livraison. [Quality 52795927032](https://github.com/Macor77/clementplane/actions/runs/52795927032) : **succès sur ce commit exact**, 525 tests Vitest dans 76 fichiers et 134 parcours navigateur. Les CI Android/facturation antérieures restent applicables à leurs périmètres inchangés ; elles ne sont pas revendiquées comme relancées sur ce commit final.

Vercel final **`dpl_9BKwLeQDm19AFvv7uB2dnnYgWXpg`** : **READY** sur `60853e8`, avec les alias `app.clementplane.fr`, `www.clementplane.fr` et `clementplane.fr` attachés. Le contrôle final sur `app.clementplane.fr` renvoie HTTP 200 et sert le même script **`app-CLChTdDA.js`** que le déploiement vérifié. Les preuves de la première publication restent ci-dessus comme historique ; aucune nouvelle session utilisateur réelle n’est revendiquée.

La [release v1.10.0](https://github.com/Macor77/clementplane/releases/tag/v1.10.0) est publique, non brouillon, publiée le **30 décembre 2026 à 16:57:27 UTC (17:57:27 à Paris)**. Tag et cible de release : `60853e8af120b9e9703bdd1f03fff7e7ed43557e`.

| Pièce / contrôle | Preuve vérifiée |
|---|---|
| ZIP | `Clementplane_v1.10.0_Sources.zip`, 23 263 510 octets, 1 325 fichiers |
| SHA-256 | `43a7e32425a5fe7ff3f31b0ca1c53155898c7f1a7eb64a390bb8fb479ee2c4e0` |
| Fichier de contrôle | `.sha256`, 99 octets |
| Workflow | [Release 52796937463 / job 163424344507](https://github.com/Macor77/clementplane/actions/runs/52796937463/job/163424344507), succès |
| Vérification des pièces téléchargées | `ZIP: OK`, test ZIP terminé, `SOURCE_COMMIT` égal au commit exact de livraison |

Le présent ajout de preuves est **strictement documentaire après tag**. Il ne modifie aucun code et ne doit entraîner aucun déplacement de `v1.10.0`, référence immuable sur `60853e8`. L’archive est validée ; **l’exploitation reste non clôturée**, notamment pour le DNS Nouveautés, les circuits SMTP Auth/documentaire distincts et les limites déjà décrites. Aucun envoi additionnel lié à l’archivage.

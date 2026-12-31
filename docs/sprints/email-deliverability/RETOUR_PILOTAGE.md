# Retour au pilotage — sprint e-mails #53, état du 31 décembre 2026

**Clôturé — configuration, recette et correctif Communications V1.11.1 validés.** Le programme Formateurs partenaires reste indépendant.

Les quatre flux, pauses ciblées, plafonds, incidents et événements de livraison sont en production. La V1.10.0 a été livrée et archivée le 30 décembre ; la finalisation du 31 décembre lève les derniers points de configuration et de recette du flux Nouveautés, avec le correctif UI V1.11.1 distinct validé et publié, sans modification des tags historiques.

- Domaine `actualites.clementplane.fr` authentifié dans Brevo après trois ajouts DNS IONOS ; anciens réglages conservés, DMARC hérité reconnu.
- Expéditeur Clementplane `nouveautes@actualites.clementplane.fr` vérifié ; `EMAIL_NEWS_SENDER` enregistré à 11:04:50 UTC.
- Un test expressément autorisé vers le compte administrateur connecté de Vincent : une tentative, accepté puis livré à 11:08:42 UTC (12:08:42 à Paris), retrouvé en boîte de réception, catégorie Updates ; SPF/DKIM/DMARC réussis, réponse dirigée vers `contact@clementplane.fr`.
- SMTP Auth actif sur Brevo 587, expéditeur `contact@clementplane.fr` confirmé ; inventaire documentaire complété avec la recette antérieure du 2 décembre et une file sans message en attente ou incertain au 31 décembre.

`essential` reste ouvert ; `news`, `billing` et `billing_reminders` sont en pause, plafonds inchangés. Le flux Nouveautés a été ouvert uniquement pour la recette autorisée, puis remis en pause. Le transport réel des factures et relances demeure hors du pilote et n’est pas ouvert par cette clôture. Aucune campagne n’a été envoyée.

Les défauts observés le 31 décembre sont corrigés en V1.11.1 : la confirmation du test exige exactement un message accepté, sans échec ni résultat incertain, et précise « accepté par le prestataire ». Échec et incertitude ont des retours distincts. Le compteur ne conserve que la sélection courante ; l’envoi reste désactivé sans sélection, pendant le calcul ou en cas d’échec de ce calcul. Le groupe de choix des populations utilise un fieldset et une legend, avec des noms accessibles individuels. Ces corrections du critère 8 sont validées par la recette simulée et le contrôle de production décrits dans DEPLOYMENT.md. La réception réelle reste attestée séparément par le journal serveur, le webhook et les métadonnées de réception ; le toast ne constitue pas une preuve de livraison.

La conservation et les blocages anti-abus relèvent du suivi normal : prochaine revue Vincent le 31 mars 2027. Aucune réserve n’est réputée acceptée ; aucune recertification juridique ou garantie de lecture n’est revendiquée. La réception réelle précise est attestée indépendamment du défaut d’affichage.

Le tag `v1.10.0`, la [release](https://github.com/Macor77/clementplane/releases/tag/v1.10.0) et le ZIP restent immuables sur `60853e8af120b9e9703bdd1f03fff7e7ed43557e`. [Preuves actuelles](DEPLOYMENT.md) · [Bilan et historique](CLOSURE.md). Cette finalisation ne lance aucun autre sprint et préserve le travail V1.11.0 ; la réception des factures fournisseurs et la continuité #54 restent à prioriser dans le pilotage.


## Livraison finale et transmission

La [PR #71](https://github.com/Macor77/clementplane/pull/71) est fusionnée. Commit applicatif `3ac241c384dbb02a834d394e4fedead4e2448cdf`, arbre `68468f8fb2e3d367c9dcd5137eec987bfd80a646`, identique à celui du head testé `890765819a61ea301c41c19933d543eb9a656cc2`.

[Quality PR](https://github.com/Macor77/clementplane/actions/runs/52956441768) et [Quality main](https://github.com/Macor77/clementplane/actions/runs/52957760757) réussis : 533 tests unitaires et 144 parcours navigateur, dont dix scénarios e-mails. [Facturation isolée](https://github.com/Macor77/clementplane/actions/runs/52956441853) réussie.

Vercel `dpl_GKCCS5cKcWMpXqpxEi2LCVgPLABE` est READY sur ce commit ; la version V1.11.1 et le parcours Communications ont été contrôlés en production par lecture et sélection des populations : compteur courant, retour à zéro sans sélection et envoi désactivé sans destinataire. Aucun nouveau test e-mail réel ni campagne n’a été déclenché. Les erreurs et résultats incertains sont couverts par les réponses simulées de la recette navigateur.

La [release publique v1.11.1](https://github.com/Macor77/clementplane/releases/tag/v1.11.1) et son tag désignent exactement `3ac241c384dbb02a834d394e4fedead4e2448cdf`. Publication : `2026-12-31T11:45:07Z` (31/12/2026 à 12:45:07 à Paris). Archive `Clementplane_v1.11.1_Sources.zip` : 26 306 254 octets, 1 360 fichiers. SHA-256 : `34277465433657fb5a98f1dbe3d3e252ade90a937697500aaf847b08f06c357d`. Le [workflow de release](https://github.com/Macor77/clementplane/actions/runs/52958629492/job/163965716653) a réussi après téléchargement du ZIP et de son empreinte, contrôle SHA-256, test d’intégrité ZIP et vérification de `SOURCE_COMMIT.txt`.

Ce complément de clôture est documentaire, après le tag. Il ne modifie aucun code applicatif ni dépendance ; le commit applicatif ci-dessus reste la cible de la release et du tag. Aucun tag publié ne doit être déplacé et aucun marqueur de publication ne doit être repris pour ce seul complément.

Revue de Découvrir Clementplane, FAQ, tutoriels, explications, captures, landing et évolutions publiques : aucun changement supplémentaire nécessaire pour ce correctif réservé à l’administrateur. Il ne modifie aucun parcours formateur/OF ni les promesses publiques. Aucune communication générale Nouveautés n’est nécessaire pour cette correction ; aucune campagne envoyée. Le programme Formateurs partenaires reste indépendant.

## Historique du retour au pilotage du 30 décembre 2026

Les statuts ci-dessous sont conservés comme historique avant la finalisation DNS et la recette Nouveautés.

30 décembre 2026. **Livraison technique réalisée ; exploitation non clôturée.** Le programme Formateurs partenaires reste indépendant.

Les contrôles serveur et l’écran administrateur protègent les envois raccordés : quatre flux, pauses ciblées, plafonds, incidents et événements de livraison. Les incertitudes imposent un rapprochement avant un renvoi. Le banc de facturation exige une relecture des relances récentes sous verrou serveur ; aucun nouveau transport réel de facture ou de relance n’est ouvert.

La PR #66 a été fusionnée sur main `7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`, arbre identique au head `8d382d445a11ef4977a28b8ba393845bbf6612fa` ayant passé Quality, Facturation isolée et Android. Chrome a d’abord expiré au retour Agenda, puis réussi intégralement lors d’une seule relance ciblée ; l’incident initial reste documenté. Ces preuves Android/facturation restent applicables aux périmètres inchangés.

Le commit final **`60853e8af120b9e9703bdd1f03fff7e7ed43557e`**, arbre `8bf40fa172830bbf884540006cf556ef30bfa79f`, inclut le Reply-To explicite du flux Nouveautés fermé et le dossier de livraison. [Quality 52795927032](https://github.com/Macor77/clementplane/actions/runs/52795927032) est réussi sur ce commit : **525 tests Vitest / 76 fichiers et 134 parcours navigateur**. Vercel final `dpl_9BKwLeQDm19AFvv7uB2dnnYgWXpg` est READY sur ce SHA avec les trois domaines officiels attachés ; HTTP 200 et script `app-CLChTdDA.js` contrôlés. V1.10.0 est publiée, notice relue, sans nouvelle session utilisateur réelle revendiquée.

Le flag commun a été activé après les CI le 30 décembre à 16:40:51 UTC. Un premier essai avait été refusé par le contrôle automatique d’approbation avant leur fin ; aucun changement ni envoi pendant ce refus. Le test unique autorisé vers `contact@clementplane.fr` a suivi `reserved` → `accepted` → `delivered` entre 16:41:20.250 et 16:41:22 UTC, sans erreur, sur le flux essential. Aucun autre test ni campagne. Ce résultat ne prouve ni lecture humaine ni arrivée en boîte principale. Versions serveur et journal exact dans [DEPLOYMENT.md](DEPLOYMENT.md).

Nouveautés, factures et relances restent en pause. `actualites.clementplane.fr` attend le DNS après connexion IONOS déclinée ; le SMTP Auth et le service documentaire/VPS ne sont pas couverts par les nouveaux compteurs. Ces points empêchent de déclarer l’exploitation entièrement clôturée.

La sauvegarde PHYSICAL du 29 décembre à 22:39:05 UTC est présente dans une liste de sept sauvegardes ; aucune restauration effectuée, objets Storage exclus. Le relevé préalable de 443 journaux ne contient aucun élément de plus de douze mois ; le plus ancien arrive à échéance le 19 août 2027. La revue de Vincent au 31 mars 2027 est adaptée. Les blocages minimaux sont réexaminés séparément, sans réabonnement automatique.

La [release publique v1.10.0](https://github.com/Macor77/clementplane/releases/tag/v1.10.0) a été publiée le 30 décembre à **16:57:27 UTC (17:57:27 à Paris)**, avec tag et cible exacts `60853e8af120b9e9703bdd1f03fff7e7ed43557e`. L’archive `Clementplane_v1.10.0_Sources.zip` contient **1 325 fichiers**, pèse **23 263 510 octets** et porte le SHA-256 **`43a7e32425a5fe7ff3f31b0ca1c53155898c7f1a7eb64a390bb8fb479ee2c4e0`** ; le fichier de contrôle `.sha256` pèse 99 octets. [Release 52796937463 / job 163424344507](https://github.com/Macor77/clementplane/actions/runs/52796937463/job/163424344507) a réussi après téléchargement et contrôles du ZIP et de `SOURCE_COMMIT`.

**Archivage validé ; exploitation non clôturée.** Le présent complément de preuves est documentaire, après le tag, sans changement de code. Le tag `v1.10.0` reste immuable sur `60853e8` et ne doit pas être déplacé. Le suivi détaillé, les tests et les réserves figurent dans [CLOSURE.md](CLOSURE.md).

Prochaine priorité produit : réception des factures fournisseurs et continuité #54, selon le périmètre validé. Aucun nouveau sprint n’est lancé automatiquement ; les actions d’exploitation e-mails restent suivies.

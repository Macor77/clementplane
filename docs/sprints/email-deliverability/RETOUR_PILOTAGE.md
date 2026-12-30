# Retour au pilotage — V1.10.0, sprint e-mails #53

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

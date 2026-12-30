# Retour au pilotage — V1.10.0, sprint e-mails #53

30 décembre 2026. **Livraison technique réalisée ; exploitation non clôturée.** Le programme Formateurs partenaires reste indépendant.

Les contrôles serveur et l’écran administrateur protègent les envois raccordés : quatre flux, pauses ciblées, plafonds, incidents et événements de livraison. Les incertitudes imposent un rapprochement avant un renvoi. Le banc de facturation exige une relecture des relances récentes sous verrou serveur ; aucun nouveau transport réel de facture ou de relance n’est ouvert.

La PR #66 est fusionnée sur main `7c903c9f1b2176eaa4ae2d4b56896f56610cd5d1`, arbre identique au head `8d382d445a11ef4977a28b8ba393845bbf6612fa` ayant passé Quality, Facturation isolée et Android. Chrome a d’abord expiré au retour Agenda, puis réussi intégralement lors d’une seule relance ciblée ; l’incident initial reste documenté. Vercel `dpl_FpNSm8nviQnmuWWRRvG54rmmk9Wj` est READY avec les trois domaines officiels attachés. V1.10.0 est publiée et la notice en ligne a été relue.

Le flag commun a été activé après les CI le 30 décembre à 16:40:51 UTC. Un premier essai avait été refusé par le contrôle automatique d’approbation avant leur fin ; aucun changement ni envoi pendant ce refus. Le test unique autorisé vers `contact@clementplane.fr` a suivi `reserved` → `accepted` → `delivered` entre 16:41:20.250 et 16:41:22 UTC, sans erreur, sur le flux essential. Aucun autre test ni campagne. Ce résultat ne prouve ni lecture humaine ni arrivée en boîte principale. Versions serveur et journal exact dans [DEPLOYMENT.md](DEPLOYMENT.md).

Nouveautés, factures et relances restent en pause. `actualites.clementplane.fr` attend le DNS après connexion IONOS déclinée ; le SMTP Auth et le service documentaire/VPS ne sont pas couverts par les nouveaux compteurs. Ces points empêchent de déclarer l’exploitation entièrement clôturée.

La sauvegarde PHYSICAL du 29 décembre à 22:39:05 UTC est présente dans une liste de sept sauvegardes ; aucune restauration effectuée, objets Storage exclus. Le relevé préalable de 443 journaux ne contient aucun élément de plus de douze mois ; le plus ancien arrive à échéance le 19 août 2027. La revue de Vincent au 31 mars 2027 est adaptée. Les blocages minimaux sont réexaminés séparément, sans réabonnement automatique.

Tag `v1.10.0`, release et ZIP restent à créer et vérifier après le commit documentaire de main marqué `release-v1.10.0`. Les notes de version sont préparées ; aucune archive validée n’est revendiquée. Le suivi détaillé, les tests et les réserves figurent dans [CLOSURE.md](CLOSURE.md).

Prochaine priorité produit : réception des factures fournisseurs et continuité #54, selon le périmètre validé. Aucun nouveau sprint n’est lancé automatiquement ; les actions d’exploitation e-mails restent suivies.

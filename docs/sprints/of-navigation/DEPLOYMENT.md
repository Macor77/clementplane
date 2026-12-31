# Mise en production V1.11.0 — 31 décembre 2026

Vincent autorise explicitement la production : « O. Mais vas-y, mets en production. » Aucun nouvel envoi d'e-mail ni changement de base de données n'est inclus.

## Préparation

- Candidate validée : 9520dfa881fab5c0b283162f23a2d395be0c0458, PR #70. Quality 52795465900, Facturation isolée 52795465875 et Android 52795465926 sont tous réussis.
- Main avant publication : d970d564c085813dfb9569e02213e501d8f7b9e1, production Vercel dpl_A8ePDvwYNrR3emiBs7xD4tFicsmS. Repli frontend possible vers ce déploiement.
- Les deux compléments V1.10.0 de main sont intégrés : documentation de livraison et Reply-To des nouveautés avec ses tests. Les conflits portent uniquement sur les titres des documents communs ; le code navigation n'est pas modifié.
- Aucune migration, modification RLS/RPC, configuration, secret ou fonction serveur n'est déployée par ce sprint. Les fonctions e-mails de main restent inchangées.
- Workflow release-v1.11.0 préparé : tag/archive/release après Quality réussi sur le commit main annoncé. La publication ne déplace aucun tag existant.

## État

Publication autorisée et préparée ; les preuves de fusion, de Vercel, des parcours en ligne et de la release sont à ajouter après exécution. Ne pas déduire une production effective de cette autorisation.

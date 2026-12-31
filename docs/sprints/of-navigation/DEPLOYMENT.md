# Mise en production V1.11.0 — 31 décembre 2026

Vincent autorise explicitement la production : « O. Mais vas-y, mets en production. » Aucun nouvel envoi d'e-mail ni changement de base de données n'est inclus.

## Préparation

- Candidate validée : 9520dfa881fab5c0b283162f23a2d395be0c0458, PR #70. Quality 52795465900, Facturation isolée 52795465875 et Android 52795465926 sont tous réussis.
- Main avant publication : d970d564c085813dfb9569e02213e501d8f7b9e1, production Vercel dpl_A8ePDvwYNrR3emiBs7xD4tFicsmS. Repli frontend possible vers ce déploiement.
- Les deux compléments V1.10.0 de main sont intégrés : documentation de livraison et Reply-To des nouveautés avec ses tests. Les conflits portent uniquement sur les titres des documents communs ; le code navigation n'est pas modifié.
- Aucune migration, modification RLS/RPC, configuration, secret ou fonction serveur n'est déployée par ce sprint. Les fonctions e-mails de main restent inchangées.
- Workflow release-v1.11.0 préparé : tag/archive/release après Quality réussi sur le commit main annoncé. La publication ne déplace aucun tag existant.

## État

Publication réalisée le 31 décembre 2026. La PR #70, le déploiement de production et la release v1.11.0 sont vérifiés. Les preuves ci-dessous complètent l’historique de préparation.

## Contrôle du 31 décembre avant bascule

La candidate `6e812f5` a réussi les 533 tests unitaires/contrats, le build et le lint (deux avertissements antérieurs). La CI Quality 52951168427 a ensuite échoué à l'audit npm : avis de sévérité haute sur `js-yaml` et `ws`. Aucune bascule en production pendant ce blocage. Correctif ciblé du verrouillage : js-yaml 4.3.2 → 4.3.3 et ws 8.23.1 → 8.23.4, dans les plages déjà acceptées ; aucune autre dépendance ni fonction de navigation modifiée.

La suite navigateur de ce contrôle a terminé avec 137 parcours réussis et un parcours Dossiers réussi au réessai (assertion trop précoce sur le HTML initial). Ce résultat n'est pas présenté comme une exécution sans incident. Le seuil de sécurité reste inchangé ; les vulnérabilités modérées de l'outillage glob/Workbox restent documentées séparément.

## Résultat après correction et publication

- Candidate `0256d734df81ded2d44dcc5d89ff8e3a01012160` : 533 tests unitaires/contrats et 138 parcours navigateur réussis sans réessai signalé ; lint et build réussis. Quality [52952234207](https://github.com/Macor77/clementplane/actions/runs/52952234207), Facturation isolée [52952234322](https://github.com/Macor77/clementplane/actions/runs/52952234322) et Android virtuel [52952234186](https://github.com/Macor77/clementplane/actions/runs/52952234186) réussis. Audit : 0 haute/critique, 5 modérées de l’outillage ; aucune baisse du seuil.
- Main inchangé depuis `d970d564` avant fusion. [PR #70](https://github.com/Macor77/clementplane/pull/70) fusionnée avec contrôle du commit attendu. Commit publié `06c6b391406f7959c5e3aab925b01d14a96a1607` ; arbre `26cc909fdba704c3d72d1b9194f314e012dac3cf`, strictement identique à la candidate testée. Quality main [52953729352](https://github.com/Macor77/clementplane/actions/runs/52953729352) réussi.
- Vercel `dpl_9MiAJWF5Sf5LNG8FJqwjs2qnhSBA`, READY, cible production, commit `06c6b391`. Domaines vérifiés : `app.clementplane.fr`, `clementplane.fr`, `www.clementplane.fr`.
- HTTP 200 : `/agenda`, `/planning`, `/missions`, `/configuration/profil`, `/aide/contact` et `/tutorials/pdf/Clementplane_Navigation_OF.pdf`. Entrée `/assets/app-BuCpl95z.js`, bundle `appEntry-BPQR2BVW.js`, version 1.11.0 et nouvelles routes présents. Les réponses HTTP seules ne sont pas assimilées à une recette connectée.
- Recette connectée distincte dans l’espace OF d’Alter Prévention : Agenda avec missions chargées, onglet Missions, Mon profil, Mon organisme, Paramètres, Découvrir Clementplane et Nous contacter. Anciennes routes `/planning` → `/agenda` et `/parametres` → `/configuration/parametres` confirmées. La session initiale conservait l’ancien menu ; une actualisation a chargé la nouvelle version. Aucune donnée éditée, aucun formulaire sauvegardé, aucun e-mail envoyé.
- Pas de contrôle sur un téléphone réellement installé ni de facture personnelle du pilote. Le résumé pilote n’était pas visible dans la session de recette ; aucune action de facturation effectuée.

## Tag et conservation des sources

Release [v1.11.0](https://github.com/Macor77/clementplane/releases/tag/v1.11.0), publiée le 31 décembre 2026 à 12 h 14 (Europe/Paris). Workflow [52954482149](https://github.com/Macor77/clementplane/actions/runs/52954482149) réussi. Tag contrôlé : `06c6b391406f7959c5e3aab925b01d14a96a1607`. Les tags existants n’ont pas été déplacés.

L’archive `Clementplane_v1.11.0_Sources.zip` et son fichier `.sha256` sont attachés à la release. Le workflow les a retéléchargés, comparés et vérifiés avant publication. Digest de l’actif GitHub vérifié identique à la copie locale : `775ced1ca285609bcd404bc44e9369783493105a15883fb2396fa1477f8cec00` ; 26 290 276 octets, 1 358 entrées et manifeste contrôlé. Les deux fichiers sont sauvegardés dans la Library du projet.

Les preuves documentaires sont ensuite ajoutées sur main sans changer le code de l’application ni le tag. Le repli frontend reste le déploiement V1.10.0 indiqué en préparation ; aucune restauration de base n’est nécessaire.

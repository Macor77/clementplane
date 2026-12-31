# V1.11.0 - Navigation OF

État courant du 31 décembre 2026 : **livraison technique publiée et vérifiée en production**. La [PR #70](https://github.com/Macor77/clementplane/pull/70) est fusionnée au commit `06c6b391406f7959c5e3aab925b01d14a96a1607`, portant le tag `v1.11.0`. Le [journal de déploiement](DEPLOYMENT.md) contient les preuves. Les changements e-mails du main V1.10.0 `d970d564` sont conservés. Aucun message envoyé, aucune opération Supabase.

## Résultat de production du 31 décembre

| Contrôle | Résultat et preuve |
|---|---|
| Candidate finale | `0256d734df81ded2d44dcc5d89ff8e3a01012160` ; arbre identique au commit fusionné : `26cc909fdba704c3d72d1b9194f314e012dac3cf` |
| Tests et CI | 533 tests unitaires/contrats et 138 parcours navigateur réussis ; Quality [52952234207](https://github.com/Macor77/clementplane/actions/runs/52952234207), Facturation isolée 52952234322 et Android virtuel 52952234186 réussis. Quality du commit main [52953729352](https://github.com/Macor77/clementplane/actions/runs/52953729352) également réussi |
| Lint / build | 0 erreur, 2 avertissements antérieurs ; build Vite/PWA réussi |
| Audit dépendances | 0 haute/critique après correctifs js-yaml 4.3.3 et ws 8.23.4 ; 5 modérées dans l’outillage de build. Seuil de contrôle inchangé |
| Production Vercel | `dpl_9MiAJWF5Sf5LNG8FJqwjs2qnhSBA`, READY, commit fusionné exact et domaines officiels ; version 1.11.0 servie |
| Recette OF connectée | Espace Alter Prévention : Agenda, Missions, trois onglets Configuration, Découvrir/Contact, anciens liens `/planning` et `/parametres` vérifiés. Une actualisation a chargé les nouveaux menus. Consultation seulement |
| Téléphone et pilote facturation | Pas de recette d’une PWA réellement installée ni de facture personnelle ; tests simulés et banc Android distincts de cette recette |
| Release et archive finale | [v1.11.0 publiée](https://github.com/Macor77/clementplane/releases/tag/v1.11.0), workflow 52954482149 réussi ; ZIP et empreinte retéléchargés et contrôlés par le workflow, puis digest GitHub comparé à la copie locale sauvegardée dans la Library |
| Documentation et communication | Documentation, guide PDF, FAQ et captures livrés. Communication préparée, non envoyée ; aucun nouveau sprint lancé |

Archive : `Clementplane_v1.11.0_Sources.zip`, 26 290 276 octets, 1 358 entrées, SHA-256 `775ced1ca285609bcd404bc44e9369783493105a15883fb2396fa1477f8cec00`. Elle contient le commit exact de publication et son manifeste ; les ajouts ultérieurs de preuves documentaires ne déplacent pas le tag.

## Historique de préparation du 30 décembre

Les états ci-dessous décrivent les candidates avant l’autorisation de production et sont remplacés, pour le statut courant, par le bilan ci-dessus.

État du 30 décembre 2026 : **non clôturé - candidate développée, publication à valider**.

## Livré sur la branche

Agenda à l'arrivée, Planning/Missions en onglets ; menu Formateurs préservé ; Configuration à trois onglets ; Aide et ressources à deux onglets en bas ; Accueil et Carte retirés. Anciennes URL conservées ou redirigées. Résumé personnel pilote déplacé vers Agenda sans changement de droits.

Branche : `feature/of-agenda-navigation`, base initiale `f8fbf0c`. Version candidate 1.11.0 ; package et verrouillage cohérents. Documentation, FAQ, guide PDF et captures fictives inclus. Dossier : DESIGN, ACCEPTANCE, IMPACTS, COMMUNICATION, RETOUR_PILOTAGE.

## Matrice de livraison

| Contrôle | État au 30 décembre | Preuve / action restante |
|---|---|---|
| Périmètre | Vérifié localement | DESIGN et ACCEPTANCE ; pas de fonctions ERP |
| Développement | Réalisé | [PR #70](https://github.com/Macor77/clementplane/pull/70), main e-mails `7c903c9` intégré après la candidate initiale `df31fb2` |
| Tests unitaires / contrats | Vérifié | 529 tests réussis, 76 fichiers après intégration du main e-mails ; première candidate : 490 tests |
| Lint | Vérifié | 0 erreur ; 2 avertissements antérieurs dans usePlanningAvailability et TrainerSearch |
| Build | Vérifié | Build Vite/PWA réussi ; avertissement antérieur sur la taille des bundles |
| Navigateur | Vérifié localement | 48 scénarios réussis après intégration du main e-mails : 4 nouveaux OF (390/1440 px), 40 régressions PWA/onglets/formateur/admin/site public et 4 scénarios e-mails |
| Audit dépendances | Vérifié au seuil requis | Aucune vulnérabilité haute/critique ; 1 modérée antérieure, minimatch transitif via glob dans l'outillage de build ; pas de modification des dépendances |
| CI GitHub | Première candidate V1.11 vérifiée ; candidate intégrée à suivre sur la PR | `df31fb2` : Quality, Facturation isolée et Facturation sur Android virtuel réussis ; nouveaux contrôles déclenchés après intégration de main |
| Supabase | Non applicable justifié | Aucun changement de base/API/droits/secrets ; aucune migration |
| Recette réelle pilote | À faire après publication | Vérifier le résumé personnel des factures sur le compte autorisé, sans émission/envoi |
| PWA installée réelle | Non vérifiée | Couverture navigateur simulée et shell seulement ; pas de recette téléphone réel annoncée |
| Production Vercel | À faire après validation de publication | Vérifier déploiement, commit, version et navigation connectée |
| Documentation / roadmap | Mise à jour candidate | Racine/docs, architecture, fonctionnel, base, tests, décisions ; historique conservé |
| Légal/RGPD | Revue technique effectuée | IMPACTS : aucun nouveau traitement ; aucune certification des contrats existants |
| Découvrir / tutoriels | Mis à jour | FAQ OF, entrées des guides, guide PDF et captures de navigation fictives ; actions métier inchangées |
| Évolutions envisagées | Revue effectuée | Aucune carte promise ; pistes métier conservées |
| Communication | Préparée, non envoyée | COMMUNICATION ; autorisation d'envoi distincte nécessaire |
| GitHub / PR | Candidate publiée | [PR #70](https://github.com/Macor77/clementplane/pull/70), aucune fusion |
| Archive candidate | Vérifiée et sauvegardée | `Clementplane_v1.11.0_Candidate_df31fb2.zip`, code exact `df31fb2` et manifeste vérifié, conservée dans la Library du projet |
| Tag, archive finale et release | À faire à la livraison définitive | Ne pas publier de tag stable avant publication validée et contrôlée |
| Bilan / pilotage | Préparé | RETOUR_PILOTAGE ; aucun sprint suivant lancé |

## Exploitation et retour arrière

Aucune opération Supabase requise. Retour arrière frontend par restauration du déploiement précédent. La candidate n'active aucun nouveau pilote. La production existante conserve son fonctionnement jusqu'à validation de la publication.

## Preuves et historique des candidates

- Première candidate applicative V1.11 : `df31fb2b6fba2b2d7413b0012747b11b673886ff` ; branche `feature/of-agenda-navigation`. La tête courante de la PR intègre ensuite main `7c903c9`.
- Première prévisualisation V1.11 : [Agenda avant intégration e-mails](https://clementplane-ht7cl77v5-formaplane.vercel.app/agenda), déploiement `dpl_12K7CFXsywSsPFPjVFTNnTR9c2bZ`, état READY, environnement preview. Contrôle HTTP authentifié : entrée et bundle répondent 200 ; version 1.11.0 et routes nouvelles présentes. L'interface connectée a été testée localement avec des données fictives, pas avec un compte réel sur ce déploiement. La dernière prévisualisation intégrée est référencée dans la PR.
- Archive : `Clementplane_v1.11.0_Candidate_df31fb2.zip` ; SHA-256 `fcc58a61a5ad2bae058b2460c0d11df02715b796e78233f73c978328b671526c`. Elle correspond au commit applicatif cité, avant l'ajout de ces preuves documentaires.
- Guides et captures : `public/tutorials/pdf/Clementplane_Navigation_OF.pdf` et `public/tutorials/images/of-navigation/` ; 7 pages et 14 captures, données fictives exclusivement.
- La première candidate `011f73d` a réussi Quality, Facturation isolée et Facturation sur Android virtuel. Le passage à `df31fb2` ne change aucun comportement applicatif : version 1.11, documentation et guide PDF uniquement. Build et 10 scénarios OF/formateur rejoués localement avec succès après ce passage.
- CI `df31fb2` réussie : [Quality](https://github.com/Macor77/clementplane/actions/runs/52793371930), [Facturation isolée](https://github.com/Macor77/clementplane/actions/runs/52793371622), [Android virtuel](https://github.com/Macor77/clementplane/actions/runs/52793371590).
- Intégration du main `7c903c9` (V1.10 e-mails) dans la candidate : conflits limités à la documentation, aux versions et aux listes/assertions de tests ; aucune résolution de conflit dans le code applicatif. Conservation du code e-mails de main et du code navigation de `df31fb2`, vérifiée sur 654 fichiers. Les 529 tests unitaires/contrats, les 48 scénarios navigateur, le lint et le build réussissent sur cette combinaison. Les preuves ultérieures, la dernière preview et l'archive du commit intégré figurent dans la PR #70, sans annoncer ici une production.

# V1.11.0 - Navigation OF

État du 30 décembre 2026 : **non clôturé - candidate développée, publication à valider**.

## Livré sur la branche

Agenda à l'arrivée, Planning/Missions en onglets ; menu Formateurs préservé ; Configuration à trois onglets ; Aide et ressources à deux onglets en bas ; Accueil et Carte retirés. Anciennes URL conservées ou redirigées. Résumé personnel pilote déplacé vers Agenda sans changement de droits.

Branche : `feature/of-agenda-navigation`, base initiale `f8fbf0c`. Version candidate 1.11.0 ; package et verrouillage cohérents. Documentation, FAQ, guide PDF et captures fictives inclus. Dossier : DESIGN, ACCEPTANCE, IMPACTS, COMMUNICATION, RETOUR_PILOTAGE.

## Matrice de livraison

| Contrôle | État au 30 décembre | Preuve / action restante |
|---|---|---|
| Périmètre | Vérifié localement | DESIGN et ACCEPTANCE ; pas de fonctions ERP |
| Développement | Réalisé | Branche candidate, contrôles et PR à référencer ci-dessous |
| Tests unitaires / contrats | Vérifié | 490 tests réussis, 73 fichiers |
| Lint | Vérifié | 0 erreur ; 2 avertissements antérieurs dans usePlanningAvailability et TrainerSearch |
| Build | Vérifié | Build Vite/PWA réussi ; avertissement antérieur sur la taille des bundles |
| Navigateur | Vérifié localement | 4 nouveaux scénarios (dont 390/1440 px) + 40 régressions : PWA, retour d'onglet, nouveaux onglets, formateur/admin, site public |
| Audit dépendances | Vérifié au seuil requis | Aucune vulnérabilité haute/critique ; 1 modérée antérieure, minimatch transitif via glob dans l'outillage de build ; pas de modification des dépendances |
| CI GitHub | À vérifier | Workflow Quality complet sur le dernier candidat, scénario 26 ajouté |
| Supabase | Non applicable justifié | Aucun changement de base/API/droits/secrets ; aucune migration |
| Recette réelle pilote | À faire après publication | Vérifier le résumé personnel des factures sur le compte autorisé, sans émission/envoi |
| PWA installée réelle | Non vérifiée | Couverture navigateur simulée et shell seulement ; pas de recette téléphone réel annoncée |
| Production Vercel | À faire après validation de publication | Vérifier déploiement, commit, version et navigation connectée |
| Documentation / roadmap | Mise à jour candidate | Racine/docs, architecture, fonctionnel, base, tests, décisions ; historique conservé |
| Légal/RGPD | Revue technique effectuée | IMPACTS : aucun nouveau traitement ; aucune certification des contrats existants |
| Découvrir / tutoriels | Mis à jour | FAQ OF, entrées des guides, guide PDF et captures de navigation fictives ; actions métier inchangées |
| Évolutions envisagées | Revue effectuée | Aucune carte promise ; pistes métier conservées |
| Communication | Préparée, non envoyée | COMMUNICATION ; autorisation d'envoi distincte nécessaire |
| GitHub / PR | À référencer | Code et documentation sur la branche ; pas de fusion annoncée |
| Tag, archive exacte et release | À faire à la livraison définitive | Ne pas publier de tag stable avant publication validée et contrôlée |
| Bilan / pilotage | Préparé | RETOUR_PILOTAGE ; aucun sprint suivant lancé |

## Exploitation et retour arrière

Aucune opération Supabase requise. Retour arrière frontend par restauration du déploiement précédent. La candidate n'active aucun nouveau pilote. La production existante conserve son fonctionnement jusqu'à validation de la publication.

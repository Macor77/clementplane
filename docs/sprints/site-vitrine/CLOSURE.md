# Livraison du site public Clementplane · 30 décembre 2026

**État : publié et vérifié ; archivage final en cours.** La clôture finale dépend du résultat observé de la release, sans l’assimiler à une simple intention du workflow.

Vincent a validé la présentation commerciale puis la priorité visuelle mobile et autorisé explicitement la production le 30 décembre : « OK. Vas-y, tu peux produire et mettre en ligne. »

## Références de livraison

- Application publiée : `cac45dbe2e2480414c781a5de9afb06412d9c735`, fusion de la [PR #65](https://github.com/Macor77/clementplane/pull/65). Arbre identique à la candidate revue `2096fcdb4f84863dcd09d99badb320c623ec8a72`.
- Production : `dpl_4wbvMeYT6GggsuHFt1xoZDLpdb2V`, READY, domaines officiels attachés ; [site](https://www.clementplane.fr/).
- Qualité : [Quality #344](https://github.com/Macor77/clementplane/actions/runs/52774753593) sur la candidate et [Quality #345](https://github.com/Macor77/clementplane/actions/runs/52777716564) sur la fusion, réussies.
- Version métier : V1.9.0, issue de `package.json`, inchangée avec ses fichiers de verrouillage ; présence vérifiée dans le bundle de production `appEntry-BcbpELw6.js`. Livraison éditoriale distincte : `site-vitrine-2026-12-30`. Aucun tag existant déplacé.
- Le complément de livraison ajoute uniquement documents, preuves et workflow d’archive. Le tag identifie son commit exact ; `SOURCE_COMMIT.txt` dans l’archive permet de le retrouver.
- [Release prévue et sources](https://github.com/Macor77/clementplane/releases/tag/site-vitrine-2026-12-30) : ZIP, manifeste par fichier et SHA-256, avec téléchargement de contrôle avant publication de la release.

## Matrice de clôture

| Contrôle | Résultat et preuve du 30 décembre | Action restante |
| --- | --- | --- |
| Périmètre | 18 pages, 9 guides/PDF, 8 liens vidéo, parcours mobile formateur prioritaire et parcours OF vert avec libellés, Tarifs, partenaires volontaires, SEO/GEO. Brief et retours comparés dans `REVIEW-2026-12-30.md`. | Aucune dans la refonte validée. |
| Développement | Code intégré par #65 ; captures de la vraie interface avec données fictives. Aucun écran métier inventé. | Aucune. |
| Recette | 482 tests Vitest et 130 scénarios navigateur dans Quality ; 13 scénarios site, 18 pages d’aperçu, formats 320/390/768/1440, revue 1024, axe sur 7 pages × 2 formats sans violation. Voir `ACCEPTANCE.md` et `accessibility.json`. | Pas d’appareil physique ni certification d’accessibilité revendiqués. |
| Supabase | Aucun changement de migration/RLS/RPC/droits. Fonction publique existante relue, ACTIVE v22, insertion Support/contact et reçu serveur vérifiés dans la source déployée. `LEGAL_REVIEW.md`. | Aucun déploiement serveur ; pas de soumission réelle de recette. |
| CI et qualité | #344 et #345 réussies : tests, SQL/droits, lint, build et audit au seuil high. Deux avertissements lint préexistants, taille du bundle applicatif historique. | Dette conservée, aucun contournement de contrôle. |
| Production | HTTP anonyme sur 18 routes, H1/titres/descriptions/canonical/indexation, sitemap, assets identiques aux sources, 9 PDF, redirection 308. `production-http.json`. Accueil et Formateurs relus visuellement en ligne ; deux captures du premier écran chargées. Connexion affiche le formulaire existant après amorçage. | L’envoi réel d’un formulaire, la connexion à un compte métier et l’installation physique PWA ne font pas partie de cette recette. |
| Formulaires | Contact et candidature actifs après JavaScript ; aperçu distinct désactivé. Reçu requis et erreurs couverts par tests simulés. | Aucun message réel envoyé pour tester. |
| Documentation | README, fonctionnel, architecture, base, décisions, tests, dépannage, exploitation, registre et notes synchronisés. | Aucune. |
| Légal/RGPD | CGU, confidentialité, mentions, traceurs, registre, prestataires/DPA, conservation, droits et incidents examinés ; décisions motivées dans `LEGAL_REVIEW.md`. | Aucune nouvelle exigence contractuelle induite ; les anciens suivis restent distincts et ne sont pas déclarés résolus. |
| Roadmap/notes/version | Roadmaps et changelogs racine/docs actualisés. Aucun changement de version métier pour une refonte éditoriale. | Aucune. |
| Évolutions envisagées | Rubrique membre relue : pistes BPF, profil, messagerie et ergonomie restent des pistes ; dossier déjà masqué des futures fonctions lorsqu’activé. Cette vitrine n’y était pas promise. Rubrique conservée. | Aucune promesse de date ni nouveau sprint lancé ici. |
| Découvrir Clementplane | FAQ et aide membre relues, fonctions inchangées ; tutoriels historiques conservés dans le membre. Sur la vitrine : neuf guides actuels, PDF régénérés, raccourci vidéos, captures actuelles. | Maintien éditorial à chaque évolution concernée. |
| Communication | Campagne e-mail jugée inutile pour cette seule refonte ; informations publiques dans Nouveautés et guides. Programme partenaires indépendant. | Aucun envoi demandé ou effectué. |
| SEO/GEO | Sitemap soumis à Search Console avec confirmation ; accueil déjà indexé, pages Formateurs/OF détectées mais non indexées à cet instant. État de départ privé conservé hors dépôt public. `SEO-GEO.md`. | Suivre exploration et résultats à 28/90 jours ; ce n’est pas une garantie d’indexation immédiate. |
| Git/tag/archive/release | #65 intégrée ; workflow de publication limité au commit documentaire testé. Archives filtrées sans secrets, dépendances, caches ou ZIP imbriqués. | Observer et consigner tag, archive et téléchargement réussis. |
| Pilotage | `RETOUR_PILOTAGE.md` décrit résultat, limites et suites distinctes. | Compléter la preuve d’archivage finale. |

## Limites du périmètre

Outlook reste décrit selon les connexions accessibles au compte ; le drapeau pilote observé en production n’a pas été modifié. La facturation est offerte en pilote et seule une offre payante future de facturation est envisagée, sans prix ni échéance. Aucun paiement, compte, groupe WhatsApp ou accès pilote n’est créé par la publication. Les vues applicatives authentifiées et les services existants sont conservés.

Les mesures automatiques ne prouvent ni usage sur appareil physique, ni score terrain Core Web Vitals, ni gain de classement ou citation IA. Les opérations de suivi sont dans `OPERATIONS.md`.


### Vérification d’archivage — incident de pagination corrigé

La première exécution de publication a échoué avant création du tag et de la release : 35 contrôles étaient présents, alors que la réponse GitHub par défaut n’en listait que 30. Le contrôle Quality réussi était hors de la première page. La lecture utilise désormais `--paginate`, demande 100 résultats par page et vérifie aussi l’origine GitHub Actions. Aucun contrôle de qualité n’est désactivé ; le code applicatif reste identique. Les liens du texte de release sont absolus pour fonctionner hors du dossier source.

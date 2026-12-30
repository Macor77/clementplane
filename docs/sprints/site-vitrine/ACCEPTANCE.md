# Recette du site Clementplane — 30 décembre 2026

Statut courant : **publiée après validation de Vincent** ; voir [CLOSURE.md](CLOSURE.md). Les paragraphes de préparation ci-dessous conservent les preuves antérieures. Base `775349c8e1c4b8868075ec8e22df81a0050a5c16`, branche `feature/site-vitrine-seo-geo`. Version app conservée : V1.9.0.

## Livrable

18 pages, dont 9 guides ; navigation par profil et sur mobile, tarifs et pilote facturation, nouveautés, présentation de l’éditeur, contact et candidature partenaires, captures actuelles avec données fictives. Textes directement lisibles dans le HTML, titres/descriptions uniques, canonical, données structurées, sitemap, image sociale.

## Contrôles effectués

| Contrôle | Résultat local |
| --- | --- |
| Build complet, paramètres API fictifs | Réussi ; avertissement historique sur la taille du bundle applicatif. |
| ESLint | 0 erreur, 2 avertissements préexistants dans `usePlanningAvailability` et `TrainerSearch`. |
| Suite Vitest | 73 fichiers, 482 tests réussis, avec configuration Supabase fictive. |
| Navigateurs : application existante | 24 scénarios réussis : shell PWA, liens/onglets et rôles, navigation formateur, conservation du brouillon lors d’une mise à jour. |
| Navigateurs : site public | 13 scénarios réussis, incluant les 18 pages et la lecture sans JavaScript, mobile 320/390/768/1440 px, images, formulaire simulé, accès vidéo, redirection Tarifs, neuf PDF et candidature partenaires simulée. |
| Captures | Huit fichiers locaux ; données démonstration ; aucune lecture métier réelle. |
| Aperçu isolé | 18 pages vérifiées, `noindex`, aucun appel aux API privées, aucun service worker, formulaires contact et partenaires désactivés. |
| Accessibilité automatisée | 7 pages × 2 formats, aucune violation détectée après correction du contraste décoratif. [Détail](accessibility.json). Les vérifications manuelles requises par axe restent distinctes d’une certification. |
| Revue d’impact | [Revue technique](LEGAL_REVIEW.md) et documentation synchronisées. |

L’essai initial Vitest sans variables de configuration échouait à initialiser deux fichiers ; il a été repris avec les paramètres fictifs utilisés par la CI. La recette a également détecté puis corrigé la résolution des URL publiques sans barre finale vers leur HTML propre. Le premier passage CI a signalé un contrat qui exigeait exactement l’ancienne configuration monopage : il vérifie désormais la priorité des fichiers statiques, toutes les réécritures publiques et l’absence d’interception des chemins membres.

## Revue hébergée

[PR de revue #65](https://github.com/Macor77/clementplane/pull/65). Premier déploiement prêt : `dpl_6BE7oLUPHck9Uba174xW5XS2fryu`, commit applicatif `c2c605dfec3ef948bd6084f5f2c7948b330a1036`. La page formateur a été relue via le connecteur Vercel : HTTP 200, canonical propre, HTML complet et `noindex`. Les liens temporaires d’accès ne sont pas conservés dans le dépôt.

## Limites et clôture

- Les parcours de test n’envoient aucun contact réel, ne créent aucun compte et n’activent aucun pilote.
- Aucun téléphone physique, score terrain Core Web Vitals, classement Google ou citation IA mesuré n’est revendiqué.
- Huit liens de tutoriels YouTube publics vérifiés et intégrés. Neuf guides relus et neuf PDF régénérés ; les anciennes captures/PDF restent dans l’aide membre historique, mais ne sont plus proposés sur la vitrine comme actuels.
- Aucun changement Supabase : pas de migration, de clé ni de droits à déployer.
- Les pages « Découvrir Clementplane » de l’application continuent d’utiliser les quatre tutoriels historiques partagés ; les nouveaux guides sont publics. Aucun changement de fonctionnalité dans l’espace membre ne nécessite de modifier cette aide.
- Aucun e-mail de nouveautés envoyé. Une communication peut être décidée après publication ; elle n’est pas nécessaire à la revue.
- État historique avant accord : production, tag et archive en attente. L’accord a depuis été donné et la publication vérifiée ; leur état courant est dans `CLOSURE.md`.

## Reproduire

```bash
npm ci
VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=ci-test-anon-key npm test
npm run lint
# Build de recette navigateur : utiliser les mêmes variables fictives que la CI.
npm run build
npx playwright test tests/e2e/specs/25-public-site.spec.js
# Aperçu sans accès au backend :
CLEMENTPLANE_SITE_PREVIEW=1 npm run build -- --outDir /tmp/clementplane-public-preview
CLEMENTPLANE_SITE_PREVIEW_DIR=/tmp/clementplane-public-preview node scripts/site-preview-check.mjs
```

`scripts/site-captures.mjs` et `scripts/site-guide-pdfs.mjs` requièrent un build normal fictif dans `dist` et Chromium Playwright (ou `PLAYWRIGHT_CHROMIUM_EXECUTABLE`). Ils démarrent leurs serveurs locaux et bloquent les services externes.

Relecture des remarques de Vincent et preuves actualisées : [REVIEW-2026-12-30.md](REVIEW-2026-12-30.md).

Complément commercial et visuel mobile intégrés après le brief joint : programme volontaire, accès offert au lancement et facturation offerte en pilote. Formulaire raccordé au Support/contact existant ; aucune mutation Supabase ou notification réelle de recette. Les contrôles hébergés et CI de la révision finale sont consignés dans la PR de revue.

Relecture mobile : accueil et page formateur illustrés par les propositions, documents et statistiques en format téléphone. Le rendu responsive et le chargement des captures visibles sont contrôlés aux quatre largeurs de recette. Aucun appareil physique n’est revendiqué.

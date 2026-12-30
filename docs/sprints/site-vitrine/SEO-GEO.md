# Référencement du site public

Vitrine publiée le 30 décembre 2026. Aucun gain de visibilité n’est attribué à cette publication avant mesure.

## Répartition des intentions

Les expressions ci-dessous sont des hypothèses éditoriales liées aux fonctions réelles du produit, sans volume de recherche inventé.

| Page | Besoin et expressions visées | Action proposée |
| --- | --- | --- |
| Accueil | Clementplane, logiciel de gestion formateur indépendant multi-OF | Découvrir l’espace formateur ; accès OF conservé |
| Formateurs indépendants | planning formateur indépendant, suivi activité formateur | Créer son espace formateur |
| Organismes de formation | gestion réseau formateurs, disponibilités formateurs, affectation missions | Créer son espace organisme |
| Formateurs partenaires | programme formateurs partenaires Clementplane | Comprendre le programme volontaire et candidater |
| Tarifs et accès | tarifs Clementplane, prix logiciel formateur | Comprendre l’offre actuelle et les pilotes |
| Tutoriels et 9 guides | partager disponibilités, dossier professionnel formateur, Google Agenda, installer Clementplane | Réaliser une action précise |
| Nouveautés | fonctionnalités Clementplane, évolutions du logiciel | Identifier les fonctions disponibles |
| À propos / Contact | éditeur Clementplane, support Clementplane | Identifier l’éditeur et obtenir de l’aide |

## Contenu livré

- 18 pages avec texte visible généré dans le HTML, un H1, un titre et une description propres.
- Adresse canonique sur `https://www.clementplane.fr`, plan de site généré depuis les mêmes routes, liens internes descriptifs, anciens repères d’accueil conservés.
- Données structurées Organization, WebSite, WebPage, fil d’Ariane et TechArticle pour les guides. Aucun avis, note, prix futur ou résultat client fictif.
- Résumés directs, étapes concrètes, définition du CA réalisé, limites du partage et identification de l’éditeur : informations exploitables par les lecteurs et les moteurs génératifs.
- Images de l’interface actuelle avec données fictives, textes alternatifs et dimensions explicites ; chargement différé hors image principale. Image sociale 1200 × 630.
- Nouveau chargement léger pour les pages publiques, dont l’accueil sur le domaine vitrine. L’accueil de l’application conserve son parcours authentifié.
- Les parcours de compte et de travail reçoivent un en-tête `X-Robots-Tag: noindex, nofollow`. L’aperçu est également non indexable.

La technique facilite l’exploration et la compréhension. Elle ne garantit ni classement, ni indexation, ni citation par une IA. Aucun fichier « magique », balisage trompeur ou texte réservé aux robots n’est ajouté.

## Suivi de publication et mesure

1. Vérifier les réponses HTTP, les canoniques, le sitemap et le partage social sur le domaine officiel, puis la connexion à l’application.
2. Soumettre `https://www.clementplane.fr/sitemap.xml` dans la propriété Search Console autorisée et inspecter l’accueil et les deux pages de public. Ne pas confondre envoi du sitemap et indexation acquise.
3. Conserver un état initial : pages indexées, impressions, clics et requêtes de marque/hors marque. Comparer à 28 et 90 jours avec le même périmètre. Aucun chiffre de trafic ni de conversion n’a été supposé dans ce sprint.
4. Suivre les créations de compte et demandes pertinentes uniquement avec les dispositifs existants ; décider séparément de toute nouvelle mesure nécessitant un paramétrage ou une information supplémentaire.
5. Relever périodiquement quelques questions identiques dans les moteurs IA, avec date et réponse observée. Une réponse ponctuelle ne mesure pas une visibilité globale.
6. Maintenir les huit liens vidéo publiés et la playlist. Aucun téléversement YouTube, lecteur externe ou traceur tiers automatique dans ce sprint.

## Maintien éditorial

À chaque livraison produit : relire Tarifs, Nouveautés, les guides concernés et les captures ; retirer le statut pilote uniquement après ouverture effective. Mettre à jour la date de contenu lors d’une vraie modification. La formule « Accès actuellement offert pendant la phase de lancement » décrit l’offre actuelle, sans promesse de gratuité permanente ni prix futur. La facturation est la seule option payante envisagée, selon la décision de Vincent du 30 décembre.

Référence technique consultée pendant l’audit : [Google Search Central — JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics).

Relecture des remarques de Vincent et preuves actualisées : [REVIEW-2026-12-30.md](REVIEW-2026-12-30.md).

Le formulaire et la FAQ partenaires sont lisibles dans le même HTML que le contenu visible. Aucun compteur de places, témoignage, exclusivité fonctionnelle ou gain de temps chiffré inventé. Les formulaires ne déclenchent pas de balise de conversion tierce.

Relecture mobile : le descriptif de la page formateur explicite l’usage sur téléphone. Les captures mobiles disposent de textes alternatifs descriptifs, de dimensions réservées et d’un agrandissement accessible. Le premier écran est chargé en priorité ; les illustrations secondaires restent différées. Les URL, canonical et 18 entrées du sitemap sont conservés.


## Contrôle effectué le 30 décembre 2026

Les 18 pages publiques, leurs titres, descriptions, H1, canoniques et directives `index,follow` sont accessibles par HTTP anonyme. Les images et neuf PDF servis ont été comparés aux sources. La redirection de l’ancienne page vers `/tarifs` est une 308 ; les parcours membres concernés portent l’en-tête `noindex, nofollow`. [Rapport technique](production-http.json).

Le sitemap `https://www.clementplane.fr/sitemap.xml` a été soumis à nouveau dans la propriété Search Console `sc-domain:clementplane.fr`, via la session autorisée. Confirmation « Sitemap envoyé » et date du 30 décembre observées. L’accueil était déjà indexé (dernier passage Google connu avant la refonte) ; les deux nouvelles pages de public étaient détectées mais non indexées au contrôle. Ceci ne prouve pas l’indexation de la nouvelle version. Aucune demande d’indexation individuelle ni résultat de classement n’est annoncé.

Un point de départ sur 28 jours a été relevé dans Search Console et conservé dans le bilan privé remis à Vincent, hors de ce dépôt public. L’absence de détail des requêtes sur cette période ne permet pas de calculer une répartition marque/hors marque. Comparaisons ultérieures utiles : 28 et 90 jours avec le même périmètre, sans automatisation nouvelle dans cette livraison.

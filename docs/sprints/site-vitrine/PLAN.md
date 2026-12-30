# Refonte du site public et SEO/GEO · 30 décembre 2026

Vincent a validé la proposition du 30 décembre puis demandé de produire en autonomie. Mandat : concevoir, développer et vérifier une version consultable. La publication sur les domaines de production sera proposée sur le résultat concret. Aucun envoi de messages, aucune modification des droits ni du pilote facturation.

## Résultat attendu

Accueil plus court, pages formateur/OF, tutoriels, tarifs et accès, nouveautés, présentation et contact. Messages fondés sur les fonctions déjà ouvertes ; Outlook mentionné avec Google, selon l’activation du compte ; seule la facturation est envisagée comme payante et reste en pilote. Réseau privé, missions personnelles et frais privés préservés dans les explications. Identité existante conservée.

## Conception

- Composant public partagé entre rendu HTML à la compilation et React. Aucun jeu de textes distinct pour les moteurs.
- Pages publiques exactes : aucun préfixe ne doit détourner les routes métier. Le comportement authentifié de la racine reste celui d’App.
- Entrée légère sur les nouvelles pages publiques ; racine applicative conservée pour les membres et anciennes installations.
- Prévisualisation de cette branche limitée au site public, sans formulaire envoyable ni chargement de l’application connectée.
- Inscription et connexion ciblent app.clementplane.fr ; la prévisualisation indique les sorties vers le service réel.
- Contenu initial, titres, descriptions, canonical, Open Graph, données structurées factuelles et sitemap. Aucun engagement de classement.
- Menu mobile, navigation clavier, FAQ natives, dialogue de choix de profil, formulaire existant avec confirmation serveur.
- Guides dérivés des parcours existants et démonstrations fictives. Vidéos YouTube seulement si leur URL publiée est vérifiée ; aucune publication de vidéo dans ce mandat.
- Aucune mesure publicitaire ou nouvelle collecte. Préparer un plan de mesure à raccorder ensuite au dispositif autorisé.

## Validation prévue

Lecture HTML sans JavaScript, unicité des métadonnées et cohérence des données structurées, liens internes et ressources. Contrôles navigateur à 320/390/768/1440 px, clavier/dialogue/menu, FAQ, filtres, formulaire avec API simulée. Non-régression des routes de connexion et du démarrage authentifié, PWA existante. Lint, Vitest, build, audit et Quality GitHub. Les essais ne doivent envoyer aucun message réel.

## Livraison

Branche feature/site-vitrine-seo-geo depuis main 775349c8e1c4b8868075ec8e22df81a0050a5c16, production Vercel READY constatée sur ce même commit le 30 décembre. Version métier 1.9.0 conservée pendant la revue ; révision éditoriale du site datée. Aucun tag stable ni déclaration de clôture avant publication vérifiée. Documentation, matrice et bilan dans ce dossier. Retour arrière : rétablir les fichiers publics et le build de la version précédente, sans opération de base de données.

Relecture des remarques de Vincent et preuves actualisées : [REVIEW-2026-12-30.md](REVIEW-2026-12-30.md).

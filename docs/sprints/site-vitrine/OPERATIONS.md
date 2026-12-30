# Exploitation de la vitrine · 30 décembre 2026

## Production et aperçu

Le projet Vercel `clementplane` déploie `main` sur `www.clementplane.fr`, `clementplane.fr` et `app.clementplane.fr`. La vitrine utilise le premier comme adresse canonique ; connexion et inscription ouvrent `app.clementplane.fr`. L’entrée de l’application et ses routes restent authentifiées.

La configuration `sitePreview` de `vite.config.js` est limitée à la branche de revue en environnement Preview, ou à un build local explicitement isolé. Un déploiement de production utilise le build normal : pages indexables et formulaires raccordés au circuit existant. Ne pas promouvoir le build isolé de l’aperçu en production.

Le formulaire partenaires réutilise `submit-public-contact` : message identifiable dans Support/contact, reçu serveur requis avant confirmation. La notification e-mail reste un résultat distinct. Ne pas envoyer de soumissions de contrôle aux utilisateurs. Vérifier les demandes et les erreurs depuis les outils habituels du support.

## Vérification après une livraison

Contrôler l’accueil et les deux parcours, les images, les liens d’inscription/connexion, le sitemap et les canoniques. Les pages métier ne doivent pas être indexées. Lire `production-http.json` pour la portée du contrôle initial. Les métriques privées restent hors du dépôt public ; les liens de partage Vercel temporaires ne sont pas archivés.

Pour une correction éditoriale, modifier `src/site/content.js` et les composants concernés, régénérer les PDF si les guides changent. Les captures doivent venir de la version réelle de l’application avec des données fictives. Revoir la page Tarifs, les statuts pilotes et les vidéos à chaque évolution concernée.

## Retour arrière

Le déploiement précédent est `dpl_BFqrxzgiyTXwDhaEf6Jmp8fa96CJ`, sur `775349c8e1c4b8868075ec8e22df81a0050a5c16`. Avant toute restauration, vérifier si une autre livraison est intervenue. Une restauration de ce frontend retire la refonte et sa candidature sans annuler les messages déjà reçus. Aucune migration n’a été exécutée dans ce sprint. Préférer un correctif ciblé si une évolution métier postérieure est présente.

## Communication

Décision : pas de campagne e-mail pour cette seule refonte. Les informations sont accessibles dans Nouveautés, les pages par profil et les guides. Les sollicitations du programme partenaires restent une action commerciale indépendante. Aucun envoi de nouveautés, invitation WhatsApp ou recrutement automatique n’a été effectué.

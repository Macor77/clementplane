# Recette - 30 décembre 2026

Environnement local isolé, données fictives, Chromium automatisé. Aucune connexion ni écriture métier en production.

| Exigence | État | Preuve / portée |
|---|---|---|
| Agenda en page d'arrivée OF | Vérifié | Test `26-organization-navigation`, ouverture `/` -> `/agenda` |
| Onglets Planning et Missions | Vérifié | Calendrier et liste existants, 390 et 1440 px |
| Retrait Accueil / Carte / Missions du menu | Vérifié | Trois entrées métier, aide séparée ; anciens liens conservés |
| Configuration à trois onglets | Vérifié | Profil, organisme, paramètres ; brouillon de profil conservé entre onglets |
| Aide et ressources à deux onglets | Vérifié | Guides/FAQ et contact ; brouillon conservé, aucun envoi à la navigation |
| Formateurs et dossiers reçus | Vérifié / contrôle ciblé | Routes et garde d'accès conservés, section Formateurs active pour les sous-pages |
| Compte à deux espaces et anciens liens | Vérifié | Redirections, ancres, historique, rechargement ; tests existants de lien direct en nouvel onglet |
| Échec de chargement | Vérifié | Erreur explicite du planning ; navigation toujours disponible |
| Menu formateur, admin, PWA | Vérifié dans le navigateur simulé | Scénarios existants `05`, `23` ; aucun test sur téléphone installé réel |
| Saisie après retour à un onglet navigateur | Vérifié | Scénarios existants `10` sur OF et formateur |
| Consultation personnelle pilote des factures | Modification revue | Chemin du résumé déplacé vers `/agenda` ; mêmes gardes d'identité/rôle/échéance, aucune ouverture d'accès. Recette réelle après publication à confirmer. |
| Supabase | Non applicable justifié | Aucun fichier SQL, service métier, RPC/RLS, fonction ou secret modifié ; aucune migration à appliquer |
| Version candidate | Vérifié | 1.10.0 dans package et lock ; affichage dérivé du package |

Le contrôle de revendication d'un compte OF seul reste effectué à l'entrée. Son résultat réussi est mémorisé uniquement en mémoire pour l'identité courante, ce qui évite de démonter les formulaires à chaque changement d'onglet. Une erreur ne marque pas le contrôle comme réussi. La vérification initiale et le renvoi vers la revendication restent couverts par le scénario `12`.

Commandes et résultats définitifs : voir CLOSURE.md. Les captures dans `public/tutorials/images/of-navigation/` proviennent uniquement des fixtures locales. Pas de test d'envoi d'e-mail, de changement d'adresse ou de suppression de compte réel.

# Navigation OF - V1.11.0 candidate

Décision du 30 décembre 2026 : Vincent valide la proposition puis demande « Ça me va. GO ! ». Mandat : développer la simplification du menu OF. La candidate doit être vérifiable avant sa publication ; aucune communication externe n'est demandée.

## Résultat attendu

- Agenda en premier et à l'ouverture de l'espace OF. Onglets Planning (par défaut) et Missions.
- Retrait d'Accueil et Carte. L'ancienne adresse Carte ouvre Formateurs.
- Formateurs reste directement accessible, y compris ses fiches, recherches, import et dossiers reçus.
- Configuration : Mon profil, Mon organisme, Paramètres. Les réglages existants sont répartis ; Mon organisme affiche les informations déjà disponibles et le rôle du membre. Aucun nouvel éditeur de données organisme.
- Aide et ressources en bas du menu : Découvrir Clementplane et Nous contacter.
- Accès personnel pilote à la facturation déplacé de l'ancien Accueil vers Agenda, avec les mêmes contrôles d'identité et d'habilitation.

## Routes et ergonomie

Les listes Missions et fiches conservent leurs URL historiques, et sont identifiées comme appartenant à Agenda dans le menu. /planning redirige vers /agenda ; /parametres vers /configuration/parametres ; /decouvrir vers /aide/decouvrir ; #contact ouvre directement /aide/contact. Recherche et autres ancres sont conservées. Les liens sont natifs : ouverture en nouvel onglet et historique navigateur. L'accès aux espaces reste contrôlé par AuthGate et les autorisations serveur.

Les onglets Configuration et Aide conservent les composants montés, pour ne pas effacer un profil ou message en cours de saisie lorsqu'on consulte un autre onglet du même groupe. Les contenus non sélectionnés sont masqués. Les listes et le calendrier conservent leur fonctionnement existant. Les onglets sont des liens de navigation avec aria-current, accessibles au clavier, et se répartissent sur plusieurs lignes sur petit écran.

## Hors périmètre et exploitation

Pas de fonctionnalité ERP, nouveau rôle, nouveau stockage ni nouvelle API. Pas de modification SQL, RLS, RPC, fonctions serveur ou configuration Supabase. Pas de changement du menu formateur ou administrateur. Pas de notification envoyée par la navigation. PWA : même manifest/service worker, nouvelles ressources de build ; pas de garantie hors connexion des données métier.

Retour arrière : restaurer le précédent déploiement frontend. Aucune migration à annuler. Après publication autorisée, vérifier /agenda connecté, les anciens liens, la version affichée et les deux formats d'écran. Recontrôler le résumé personnel pilote sur le compte autorisé, sans émission ni envoi de facture.

## Coordination des livraisons

La PR e-mails #66 a livré V1.10.0 dans main pendant la recette de navigation. La navigation OF réserve V1.11.0 et intègre ce main `7c903c9` dans sa branche candidate : les deux scénarios de navigateur et les deux ensembles documentaires sont conservés. Le code e-mails livré est repris sans modification ; aucune activation ni opération serveur e-mails n'est effectuée par ce sprint. Avant publication, recontrôler main et la candidate intégrée. Le numéro 1.10.0 utilisé dans la première candidate `011f73d` est remplacé ; aucune production ni release stable correspondante n’a été publiée par ce sprint.

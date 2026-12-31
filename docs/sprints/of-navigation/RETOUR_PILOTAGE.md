# Retour au pilotage - navigation OF

31 décembre 2026 : Vincent a explicitement autorisé la mise en production. Publication en cours, preuves et état courant dans [DEPLOYMENT.md](DEPLOYMENT.md). Les réserves de recette sur téléphone réel et du résumé pilote restent distinctes de la validation des tests automatisés.

Le périmètre validé est développé en V1.11.0 candidate : Agenda avec Planning/Missions, Formateurs, Configuration avec profil/organisme/paramètres, Aide et ressources avec découverte/contact. Accueil et Carte sont retirés. Les anciens liens et les droits des comptes sont conservés.

Les contrôles locaux couvrent 529 tests unitaires/contrats après intégration du main e-mails (490 sur la première candidate), et 48 scénarios navigateur : 4 parcours nouveaux OF, 40 régressions et 4 scénarios e-mails. Données de démonstration uniquement ; aucun message réel, aucune migration, aucune action sur la facturation. La revue a aussi corrigé un démontage des formulaires à chaque navigation OF qui aurait effacé les saisies entre onglets.

Candidate : [PR #70](https://github.com/Macor77/clementplane/pull/70), navigation issue de `df31fb2` puis intégration du main e-mails `7c903c9`. Les prévisualisations, archives exactes, preuves et états CI sont consignés dans CLOSURE et dans la PR ; archives sauvegardées dans la Library du projet. Consulter la PR pour le dernier commit et sa prévisualisation.

Reste de livraison : validation de publication, fusion et contrôle de production, puis tag/archive finale/release. La communication OF est préparée mais nécessite son propre mandat d'envoi. Le dossier CLOSURE fait foi pour les états détaillés et les limites de recette.

Coordination : le main e-mails V1.10 `7c903c9`, livré pendant cette recette, est repris dans la candidate de navigation. L'activation et la recette des e-mails restent suivies dans leur sprint distinct. Cadrer ensuite les fonctions ERP OF dédiées à Alter Prévention. Aucun développement ERP n'est commencé par ce changement de menu.

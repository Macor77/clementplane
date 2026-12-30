# Retour au pilotage — candidate V1.10.0, sprint e-mails #53

30 décembre 2026. Développement autonome demandé par Vincent ; le programme Formateurs partenaires reste indépendant.

Livrable : contrôles serveurs et écran administrateur pour protéger les messages essentiels, isoler les relances des factures et nouveautés, plafonner les envois et afficher les incidents. Les événements Brevo sont conservés sans écraser un statut de livraison ou d’erreur définitive. Une incertitude demande un rapprochement, pas un renvoi automatique. Le banc de facturation exige une relecture des relances récentes sous verrou serveur.

Recette locale : 521 tests généraux, 227 tests facturation JS, 5 tests PostgreSQL ciblés, tests SQL PGlite et 4 parcours navigateur. Build et lint sans erreur. Sur le dernier head distant `db23af5b513f6912ee5431f5ae881ccbb37bf53e`, Quality, Facturation isolée et Android virtuel sont tous réussis. Les preuves exactes figurent dans CLOSURE.md ; le futur commit incluant la version doit être contrôlé à son tour.

La version candidate V1.10.0 est préparée dans package/lock, avec affichage dérivé du package. La version servie, le tag `v1.10.0`, la release et l’archive restent à vérifier ou réaliser après publication. Les ajouts récents de main liés à la clôture du site ont été intégrés localement sans perte.

Contrôles préalables : le tableau de bord Supabase affiche sept sauvegardes quotidiennes PHYSICAL, dernière datée du 29 décembre 2026 à 22:39:05 UTC (23:39:05 à Paris). Aucune restauration effectuée ; les objets Storage ne sont pas inclus. Le domaine `clementplane.fr` et l’expéditeur `contact@clementplane.fr` sont validés dans Brevo. Les noms `EMAIL_DELIVERY_GUARDS_ENABLED` et `EMAIL_NEWS_SENDER` étaient absents de l’inventaire UI avant bascule. La configuration DNS Nouveautés demeure en attente après refus de connexion IONOS.

Aucun envoi réel effectué à ce stade. Vincent a autorisé un test limité à `contact@clementplane.fr`, pas encore exécuté. La suite consiste à consigner la migration et les fonctions déployées, contrôler l’activation effective et les résultats du test, puis vérifier le frontend publié. Les réglages de pause ne prouvent pas à eux seuls que les fonctions appliquent les gardes.

Le programme Formateurs partenaires reste indépendant. La réception des factures fournisseurs et continuité #54 demeure la prochaine priorité produit ; elle n’est pas lancée par cette livraison.

Verdict : candidate préparée et contrôles préalables documentés, **sprint non clôturé en exploitation**. Détail, preuves et limites dans CLOSURE.md.

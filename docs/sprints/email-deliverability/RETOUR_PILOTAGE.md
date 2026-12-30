# Retour au pilotage — sprint e-mails #53

30 décembre 2026. Développement autonome demandé par Vincent ; le programme Formateurs partenaires reste indépendant.

Livrable : contrôles serveurs et écran administrateur pour protéger les messages essentiels, isoler les relances des factures et nouveautés, plafonner les envois et afficher les incidents. Les événements Brevo sont conservés sans écraser un statut de livraison ou d’erreur définitive. Une incertitude demande un rapprochement, pas un renvoi automatique. Le banc de facturation exige une relecture des relances récentes sous verrou serveur.

Recette locale : 521 tests généraux, 227 tests facturation JS, 5 tests PostgreSQL ciblés, tests SQL PGlite et 4 parcours navigateur. Build et lint sans erreur. Vérifier les résultats CI dans la PR avant fusion.

Le développement ne dépend pas des formateurs partenaires. Il n’active ni nouveaux expéditeurs ni envois réels. Étape suivante : recette d’exploitation (migration, domaines et Brevo, activation cohérente des gardes), puis publication autorisée. La réception des factures fournisseurs et continuité #54 reste la prochaine priorité produit ; elle n’est pas lancée par cette livraison.

Verdict : développement prêt pour revue, sprint non clôturé en exploitation. Détail et limites dans CLOSURE.md.

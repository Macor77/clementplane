# État de livraison — 30 décembre 2026

**Développement validé localement. Non clôturé en exploitation : mise en service distincte.**

Branche `feature/email-deliverability-53`, base `775349c8e1c4b8868075ec8e22df81a0050a5c16`. La version publiée reste 1.9.0 : aucune nouvelle release ni activation de production n’est revendiquée.

## Matrice de validation

| Exigence / contrôle | État, preuve et environnement | Action restante |
|---|---|---|
| Périmètre | Quatre flux, pauses, plafonds, incidents, journal, relecture relances ; PLAN.md | Valider identité expéditeur formateur au raccordement du futur transport facturation |
| Tests généraux | 521 tests Vitest réussis, 76 fichiers ; dont service admin et adaptateur de transport | CI sur commit de la PR |
| Facturation JS | 227 tests Node réussis, dont 4 tests relecture | Aucun complément local requis |
| SQL délivrabilité | PGlite : permissions, CAS, quotas, répétitions, suppression, incertitude, événements désordonnés, purge et cloisonnement | Vérifier migration et configuration cible avant application |
| SQL relances | 5 scénarios PostgreSQL réels ciblés, dont deux onglets concurrents, ack périmé, droits, replay, solde/litige | Fondation complète en CI (PostgreSQL avec XML/pgcrypto) ; schéma local réduit explicité dans reminder_guard_trial.py |
| UI | 4 parcours Playwright fictifs réussis à 390/1440 px, droits refusés, conflit de réglages ; captures inspectées | Aucun test sur appareil physique/PWA installée revendiqué |
| Qualité | Build réussi, lint sans erreur ; 2 avertissements hooks préexistants, taille bundle préexistante ; diff sans erreur d’espacement | Surveiller CI |
| Dépendances | npm audit au seuil high réussi ; 1 avis moderate préexistant minimatch/glob outil de build, aucune dépendance ajoutée | Traiter dans maintenance dépendances, sans prétendre audit vierge |
| Revue | Revue croisée UI/backend : écritures tardives, incertitudes, verrous, purge, doublons et erreurs webhook corrigés | Vérification de l’intégration réelle lors de la bascule |
| Supabase | Inventaire Edge et compteurs agrégés lus en production, aucune écriture | Migration ciblée, comparaison historique, sauvegarde et RPC sur cible |
| Transport | Tests réseau entièrement simulés, zéro e-mail réel envoyé | DNS/Brevo, secret webhook et boîtes de contrôle autorisées |
| Vercel / activation | Aucune publication production effectuée | Vérifier commit/domaine/configuration lors de la mise en service |
| Documentation | README, roadmaps, changelogs, fonctionnel, architecture, base, décisions, tests et registre complétés | Documents de publication après validation réelle |
| RGPD | Revue technique PRIVACY.md ; pas de nouveau traceur ; purge service-only prévue, non planifiée automatiquement | Valider information, politique des suppressions et opérateur/périodicité purge avant activation |
| Découvrir Clementplane | Tutoriels publics inchangés : sprint essentiellement technique/admin, facturation réelle non étendue ; notice de non-garantie dans écran admin | Revoir l’aide formateur lors de l’ouverture réelle des relances |
| Évolutions envisagées | Roadmap marque #53 engagé, #54 ensuite ; programme partenaires indépendant | Marquer livré seulement après activation |
| Communication | Aucun e-mail nouveautés nécessaire pour un développement non activé ; aucun message envoyé | Décider communication utile au moment de publier |
| GitHub | Branche et PR de revue prévues ; métadonnées/CI portées par la PR | Fusion séparée, sans accepter automatiquement réserves |
| Tag, archive et release | Pas de release de production ni tag créé : sprint non activé | Tag et archive du commit publié après livraison, sans modifier ancien tag |
| Retour pilotage | RETOUR_PILOTAGE.md et OPERATIONS.md | Confirmer bascule opérationnelle |

## Limites matérielles

Le SMTP Auth et le service documentaire restent des circuits essentiels séparés, non couverts par les nouveaux compteurs. Le transport des factures/relances n’est pas créé par ce sprint ; le pilote continue de ne pas envoyer de relance réelle. Le nom « formateur via Clementplane » et le replyTo vérifié devront venir des données serveur lors du raccordement de ce transport.

L’activation des gardes est distincte des réglages administrateur. La garde traite un seul destinataire par appel ; les copies doivent disposer de leur propre envoi/journal. Les anciennes reprises 429 deviennent un blocage avec réexamen manuel lorsque la garde est active, afin de ne pas rejouer le même identifiant réservé. La conservation des suppressions anti-abus reste à encadrer avant activation, sans réautorisation automatique d’un destinataire opposé.

Aucune réserve n’est considérée comme acceptée par Vincent. Les contrôles locaux n’attestent pas la configuration Brevo, la boîte principale, les contrats ou la lecture humaine.

Intégration après publication du site : main `cac45dbe2e2480414c781a5de9afb06412d9c735` rapproché de la branche e-mails ; les changements de site sont préservés. Tests généraux, build et parcours administrateur relancés après résolution des conflits documentaires.

# État de livraison — 30 décembre 2026

**Développement validé localement et en CI. Non clôturé en exploitation : mise en service distincte.**

Branche `feature/email-deliverability-53`, [PR #66](https://github.com/Macor77/clementplane/pull/66). Base initiale `775349c8e1c4b8868075ec8e22df81a0050a5c16`, puis intégration du site et de sa clôture jusqu’à main `3c6c3cee596997bb2976554a1db05a1fc2c24102`. La version publiée reste 1.9.0 : aucune nouvelle release ni activation de production n’est revendiquée.

## Matrice de validation

| Exigence / contrôle | État, preuve et environnement | Action restante |
|---|---|---|
| Périmètre | Quatre flux, pauses, plafonds, incidents, journal, relecture relances ; PLAN.md | Valider identité expéditeur formateur au raccordement du futur transport facturation |
| Tests généraux | 521 tests Vitest réussis, 76 fichiers ; confirmés par [Quality 52782450955](https://github.com/Macor77/clementplane/actions/runs/52782450955) | Refaire les contrôles si le code évolue |
| Facturation JS | 227 tests Node réussis, dont 4 tests relecture | Aucun complément local requis |
| SQL délivrabilité | PGlite : permissions, CAS, quotas, répétitions, suppression, incertitude, événements désordonnés, purge et cloisonnement | Vérifier migration et configuration cible avant application |
| Installation et restauration e-mails | 10 tests ciblés sur PostgreSQL réel : seed, privilèges/RLS, inventaire et conservation exacte des réglages restaurés | Installation complète et Android validés par les runs ci-dessous |
| SQL relances | 5 scénarios PostgreSQL réels ciblés, dont deux onglets concurrents, ack périmé, droits, replay, solde/litige | Fondation complète validée : 216 tests PostgreSQL avec XML/pgcrypto ; schéma ciblé local explicité dans reminder_guard_trial.py |
| UI | 134 parcours Playwright réussis en CI Quality, dont les 4 nouveaux e-mails à 390/1440 px ; droits refusés, conflit de réglages et captures inspectées | Android virtuel Chrome API 36 et WebView API 35 réussis ; aucun appareil physique revendiqué |
| Qualité | Build réussi, lint sans erreur ; 2 avertissements hooks préexistants, taille bundle préexistante ; diff sans erreur d’espacement | Vérifier le futur commit de publication |
| Dépendances | npm audit au seuil high réussi ; 1 avis moderate préexistant minimatch/glob outil de build, aucune dépendance ajoutée | Traiter dans maintenance dépendances, sans prétendre audit vierge |
| Revue | Revue croisée UI/backend : écritures tardives, incertitudes, verrous, purge, doublons et erreurs webhook corrigés | Vérification de l’intégration réelle lors de la bascule |
| Supabase | Inventaire Edge et compteurs agrégés lus en production, aucune écriture | Migration ciblée, comparaison historique, sauvegarde et RPC sur cible |
| Transport | Tests réseau entièrement simulés, zéro e-mail réel envoyé | DNS/Brevo, secret webhook et boîtes de contrôle autorisées |
| Vercel / activation | Aperçu de branche READY ; aucune publication production effectuée | Vérifier commit/domaine/configuration lors de la mise en service |
| Documentation | README, roadmaps, changelogs, fonctionnel, architecture, base, décisions, tests et registre complétés | Documents de publication après validation réelle |
| RGPD | Revue technique PRIVACY.md ; pas de nouveau traceur ; purge service-only prévue, non planifiée automatiquement | Valider information, politique des suppressions et opérateur/périodicité purge avant activation |
| Découvrir Clementplane | Tutoriels publics inchangés : sprint essentiellement technique/admin, facturation réelle non étendue ; notice de non-garantie dans écran admin | Revoir l’aide formateur lors de l’ouverture réelle des relances |
| Évolutions envisagées | Roadmap marque #53 engagé, #54 ensuite ; programme partenaires indépendant | Marquer livré seulement après activation |
| Communication | Aucun e-mail nouveautés nécessaire pour un développement non activé ; aucun message envoyé | Décider communication utile au moment de publier |
| GitHub | [PR #66 créée](https://github.com/Macor77/clementplane/pull/66), sans conflit avec main ; résultats CI consultables dans la PR | Fusion séparée, sans accepter automatiquement réserves |
| Tag, archive et release | Pas de release de production ni tag créé : sprint non activé | Tag et archive du commit publié après livraison, sans modifier ancien tag |
| Retour pilotage | RETOUR_PILOTAGE.md et OPERATIONS.md | Confirmer bascule opérationnelle |

## Limites matérielles

Le SMTP Auth et le service documentaire restent des circuits essentiels séparés, non couverts par les nouveaux compteurs. Le transport des factures/relances n’est pas créé par ce sprint ; le pilote continue de ne pas envoyer de relance réelle. Le nom « formateur via Clementplane » et le replyTo vérifié devront venir des données serveur lors du raccordement de ce transport.

L’activation des gardes est distincte des réglages administrateur. La garde traite un seul destinataire par appel ; les copies doivent disposer de leur propre envoi/journal. Les anciennes reprises 429 deviennent un blocage avec réexamen manuel lorsque la garde est active, afin de ne pas rejouer le même identifiant réservé. La conservation des suppressions anti-abus reste à encadrer avant activation, sans réautorisation automatique d’un destinataire opposé.

Aucune réserve n’est considérée comme acceptée par Vincent. Les contrôles locaux n’attestent pas la configuration Brevo, la boîte principale, les contrats ou la lecture humaine.

Intégration des publications du site #65 et #67 : code, historique documentaire et contrôles Quality conservés, puis revue croisée. Tests généraux, build et 17 parcours navigateur réussis après intégration. Le premier passage CI a identifié le nouveau namespace privé dans le banc de facturation. Les manifestes d’installation/restauration ont été adaptés explicitement, avec contrôle des privilèges/RLS et initialisation des quatre flux. L’installation neuve ne reprend ni événements ni réglages courants ; la restauration préserve les enregistrements du snapshot. Les workflows de facturation surveillent désormais toutes les migrations, relues par leurs bancs.

## Preuves CI du code livré

Révision applicative testée : `c6e98c8c7907421f94155be6d40d1da08380546d`. L’ajout final des résultats à ce document ne modifie aucun code, configuration ni test.

- [Quality 52782450955](https://github.com/Macor77/clementplane/actions/runs/52782450955) : succès ; 521 tests Vitest, 134 parcours Playwright, SQL/RLS, build et audit au seuil high.
- [Facturation isolée 52782451061](https://github.com/Macor77/clementplane/actions/runs/52782451061) : succès des jobs PostgreSQL et mobile ; 227 tests Node, 216 tests PostgreSQL, accès privé, conservation des brouillons, arrêt/reprise des justificatifs et banc mobile.
- [Android 52782450941](https://github.com/Macor77/clementplane/actions/runs/52782450941) : succès Chrome API 36 et WebView API 35.

La restauration complète utilise des journaux e-mail vides. Les réglages modifiés et leurs timestamps sont vérifiés séparément ; aucune reprise complète de tentatives, événements et suppressions déjà peuplés n’est revendiquée. La mise en service réelle reste décrite dans OPERATIONS.md.

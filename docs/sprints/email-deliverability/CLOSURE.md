# État de livraison V1.10.0 — 30 décembre 2026

**Version candidate préparée ; développement validé localement et en CI. Sprint non clôturé : mise en service et version servie à confirmer.**

Branche `feature/email-deliverability-53`, [PR #66](https://github.com/Macor77/clementplane/pull/66). Base initiale `775349c8e1c4b8868075ec8e22df81a0050a5c16`, puis intégration du site et de sa clôture jusqu’à main `3c6c3cee596997bb2976554a1db05a1fc2c24102`. Les quatre ajouts suivants de main `f8fbf0ce5bb08aca86ca120132f8d6413a554beb` sont intégrés localement sans perte : workflow d’archivage et trois documents vitrine. Le package et les deux entrées applicatives du lock portent désormais la candidate `1.10.0` ; la version affichée en dérive automatiquement. La dernière version applicative publiée attestée reste V1.9.0. Aucun tag stable, release ou résultat d’activation de V1.10.0 n’est revendiqué ici.

La migration ciblée et les sept fonctions serveur ont depuis été déployées et vérifiées. Les versions, droits et étapes d’activation effectives font foi dans [DEPLOYMENT.md](DEPLOYMENT.md) ; l’installation du code ne vaut pas activation des gardes ni recette réelle.

## Matrice de validation

| Exigence / contrôle | État, preuve et environnement | Action restante |
|---|---|---|
| Périmètre | Quatre flux, pauses, plafonds, incidents, journal, relecture relances ; PLAN.md | Valider identité expéditeur formateur au raccordement du futur transport facturation |
| Tests généraux | 521 tests Vitest réussis, 76 fichiers ; Quality réussi sur le dernier head distant `db23af5b` | Contrôler le nouveau commit incluant la version et l’intégration de main |
| Facturation JS | 227 tests Node réussis, dont 4 tests relecture | Aucun complément local requis |
| SQL délivrabilité | PGlite : permissions, CAS, quotas, répétitions, suppression, incertitude, événements désordonnés, purge et cloisonnement ; migration ciblée appliquée, preuves dans DEPLOYMENT.md | Vérifier configuration d’activation et recette effective |
| Installation et restauration e-mails | 10 tests ciblés sur PostgreSQL réel : seed, privilèges/RLS, inventaire et conservation exacte des réglages restaurés | Installation complète et Android validés par les runs ci-dessous |
| SQL relances | 5 scénarios PostgreSQL réels ciblés, dont deux onglets concurrents, ack périmé, droits, replay, solde/litige | Fondation complète validée : 216 tests PostgreSQL avec XML/pgcrypto ; schéma ciblé local explicité dans reminder_guard_trial.py |
| UI | 134 parcours Playwright réussis en CI Quality, dont les 4 nouveaux e-mails à 390/1440 px ; droits refusés, conflit de réglages et captures inspectées | Android virtuel Chrome API 36 et WebView API 35 réussis ; aucun appareil physique revendiqué |
| Qualité | Build réussi, lint sans erreur ; 2 avertissements hooks préexistants, taille bundle préexistante ; diff sans erreur d’espacement | Vérifier le futur commit de publication |
| Dépendances | npm audit au seuil high réussi ; 1 avis moderate préexistant minimatch/glob outil de build, aucune dépendance ajoutée | Traiter dans maintenance dépendances, sans prétendre audit vierge |
| Revue | Revue croisée UI/backend : écritures tardives, incertitudes, verrous, purge, doublons et erreurs webhook corrigés | Vérification de l’intégration réelle lors de la bascule |
| Supabase | Migration ciblée et sept fonctions déployées, sources et droits contrôlés ; sauvegardes PHYSICAL constatées ; preuves dans DEPLOYMENT.md | Poursuivre les contrôles d’activation et de recette consignés dans ce journal |
| Transport | Tests réseau simulés ; domaine `clementplane.fr` validé dans Brevo et expéditeur `contact@clementplane.fr` vérifié ; aucun e-mail réel envoyé à ce stade | Exécuter uniquement le test autorisé vers `contact@clementplane.fr` ; configuration DNS Nouveautés encore en attente |
| Vercel / activation | Aperçu de branche READY ; variables `EMAIL_DELIVERY_GUARDS_ENABLED` et `EMAIL_NEWS_SENDER` absentes de l’inventaire UI consulté avant bascule | Vérifier commit/domaine/configuration lors de la mise en service ; ne pas assimiler réglages en base et gardes actives |
| Documentation | README, roadmaps, changelogs, fonctionnel, architecture, base, décisions, tests et registre complétés | Documents de publication après validation réelle |
| RGPD | Notice précisée le 30 décembre, sans changement de CGU ou d’identifiant privacy ; historique douze mois, blocages minimaux séparés ; Vincent opérateur, revue au 31 mars 2027 ; purge service-only non planifiée automatiquement | Vérifier la notice publiée, l’âge des journaux et consigner les interventions effectives ; avancer la revue si une échéance intervient avant |
| Découvrir Clementplane | Tutoriels publics inchangés : sprint essentiellement technique/admin, facturation réelle non étendue ; notice de non-garantie dans écran admin | Revoir l’aide formateur lors de l’ouverture réelle des relances |
| Évolutions envisagées | Roadmap marque #53 engagé, #54 ensuite ; programme partenaires indépendant | Marquer livré seulement après activation |
| Communication | Aucun e-mail nouveautés envoyé ; test limité à `contact@clementplane.fr` autorisé, pas encore exécuté | Décider communication utile au moment de publier ; aucune campagne implicite |
| GitHub | [PR #66 créée](https://github.com/Macor77/clementplane/pull/66), sans conflit avec main ; résultats CI consultables dans la PR | Fusion séparée, sans accepter automatiquement réserves |
| Version, tag, archive et release | Candidate V1.10.0 dans package/lock ; aucun tag ni release créé | Vérifier version servie, puis tag `v1.10.0` et archive du commit publié après livraison, sans modifier ancien tag |
| Retour pilotage | RETOUR_PILOTAGE.md et OPERATIONS.md | Confirmer bascule opérationnelle |

## Limites matérielles

Le SMTP Auth et le service documentaire restent des circuits essentiels séparés, non couverts par les nouveaux compteurs. Le transport des factures/relances n’est pas créé par ce sprint ; le pilote continue de ne pas envoyer de relance réelle. Le nom « formateur via Clementplane » et le replyTo vérifié devront venir des données serveur lors du raccordement de ce transport.

L’activation des gardes est distincte des réglages administrateur. La garde traite un seul destinataire par appel ; les copies doivent disposer de leur propre envoi/journal. Les anciennes reprises 429 deviennent un blocage avec réexamen manuel lorsque la garde est active, afin de ne pas rejouer le même identifiant réservé. Les suppressions anti-abus restent minimales et séparées des journaux purgés à douze mois : levée technique après correction vérifiée, opposition seulement sur demande explicite du titulaire. Le cadre et la revue sont documentés dans PRIVACY.md et OPERATIONS.md ; leur exécution effective reste à consigner.

Aucune réserve n’est considérée comme acceptée par Vincent. Les vérifications Brevo ci-dessous ne prouvent ni réception en boîte principale, ni lecture humaine, ni validation des contrats.

Intégration des publications du site #65 et #67 : code, historique documentaire et contrôles Quality conservés, puis revue croisée. Tests généraux, build et 17 parcours navigateur réussis après intégration. Le premier passage CI a identifié le nouveau namespace privé dans le banc de facturation. Les manifestes d’installation/restauration ont été adaptés explicitement, avec contrôle des privilèges/RLS et initialisation des quatre flux. L’installation neuve ne reprend ni événements ni réglages courants ; la restauration préserve les enregistrements du snapshot. Les workflows de facturation surveillent désormais toutes les migrations, relues par leurs bancs.

## Contrôles préalables à la mise en service

Le 30 décembre 2026, consultation en lecture seule du tableau de bord Supabase : liste de **sept sauvegardes quotidiennes**, type **PHYSICAL**, dernière sauvegarde affichée le **29 décembre 2026 à 22:39:05 UTC**, soit **23:39:05 à Paris**. Cette observation atteste la présence et les métadonnées affichées, pas un essai de restauration. Aucune restauration exécutée. Les objets Storage ne sont pas inclus dans ces sauvegardes de base de données.

L’inventaire des noms de variables consulté dans l’interface ne contenait ni `EMAIL_DELIVERY_GUARDS_ENABLED` ni `EMAIL_NEWS_SENDER` ; aucune valeur secrète n’a été recopiée. La présence des contrôles SQL ou de l’écran administrateur ne prouve donc pas l’activation des gardes sur les fonctions.

Dans Brevo, le domaine `clementplane.fr` est validé et l’expéditeur `contact@clementplane.fr` vérifié. La configuration de l’expéditeur Nouveautés reste en attente de DNS ; la connexion IONOS a été déclinée. Aucun envoi de test, de facture, de relance ou de nouveautés n’a été effectué pendant ces contrôles. Vincent a autorisé un test limité à `contact@clementplane.fr` ; son résultat reste à consigner après exécution.

## Preuves CI de la dernière révision distante

Révision exacte testée : `db23af5b513f6912ee5431f5ae881ccbb37bf53e`. Les trois workflows et les six checks associés sont terminés avec succès. Ces preuves précèdent la préparation locale de V1.10.0 et l’intégration des ajouts de main ; le futur commit publié doit être contrôlé à son tour.

- [Quality 52784345296](https://github.com/Macor77/clementplane/actions/runs/52784345296) : succès, notamment tests généraux et navigateur, SQL/RLS, build et audit au seuil high.
- [Facturation isolée 52784345261](https://github.com/Macor77/clementplane/actions/runs/52784345261) : succès des jobs PostgreSQL et mobile, installation et restauration incluses.
- [Android 52784345274](https://github.com/Macor77/clementplane/actions/runs/52784345274) : succès Chrome API 36 et WebView API 35.

Les exécutions précédentes conservent les preuves détaillées de volumétrie : [Quality 52782450955](https://github.com/Macor77/clementplane/actions/runs/52782450955), 521 tests Vitest et 134 parcours Playwright ; [Facturation isolée 52782451061](https://github.com/Macor77/clementplane/actions/runs/52782451061), 227 tests Node et 216 tests PostgreSQL ; [Android 52782450941](https://github.com/Macor77/clementplane/actions/runs/52782450941).

La restauration complète utilise des journaux e-mail vides. Les réglages modifiés et leurs timestamps sont vérifiés séparément ; aucune reprise complète de tentatives, événements et suppressions déjà peuplés n’est revendiquée. La mise en service réelle reste décrite dans OPERATIONS.md.

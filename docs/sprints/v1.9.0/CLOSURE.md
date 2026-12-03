# Publication de l’espace formateur V1.9.0

**En production depuis le 3 décembre 2026 à 21 h 46, heure de Paris.** Vincent a donné son accord après la mise à disposition de la recette interactive. La livraison technique est vérifiée. La recette sur téléphone physique reste ouverte.

## Version publiée

| Élément | Attestation |
| --- | --- |
| Candidat approuvé | `c8e5edcb21e3e26a7c056b5de6e4dd471ca3556a` · [PR 36](https://github.com/Macor77/clementplane/pull/36) · [Quality du candidat](https://github.com/Macor77/clementplane/actions/runs/47171405443) |
| Code applicatif sur main | `dd450c250862f00243d959609247031dd9d8a4fd` · [Quality après fusion](https://github.com/Macor77/clementplane/actions/runs/47199495978) |
| Déploiement applicatif | `dpl_3TnxLAFuiyVpqAtcm33EiiMZ4Eap`, Vercel **Ready** sur le commit ci-dessus. Les domaines `app.clementplane.fr` et `www.clementplane.fr` ont servi le même bundle. [Déploiement](https://vercel.com/formaplane/clementplane/3TnxLAFuiyVpqAtcm33EiiMZ4Eap) |
| Supabase | [Migration versionnée](../../../supabase/migrations/20261203173000_trainer_navigation_revalidations.sql) enregistrée sous `20261203203915`. La fonction est stable, avec les droits de l’appelant et un chemin de recherche vide. Le rôle authentifié peut l’exécuter. Le rôle anonyme en est exclu. Une lecture avec le rôle authentifié sans identité de formateur a renvoyé zéro ligne. |
| Retour arrière | V1.8.0, commit `ae9713a74910ec6ac1deb957e944c6a929660e7b`, déploiement `dpl_7npzWVvHmNVTJJ2Nme77Q6n6c94L`. La fonction SQL additive reste compatible avec cet ancien client. [Procédure](LIVRAISON.md#retour-arrière) |

## Vérifications

| Environnement | Résultat observé |
| --- | --- |
| Application publiée, profils fictifs dans le navigateur | Sur le code servi par la production, l’ancienne adresse ouvre l’Agenda à 390 et 1 440 px. Les cinq liens, le bandeau d’une proposition, la version **V1.9.0** dans Paramètres, l’écran du dossier et une fiche de mission par lien direct s’affichent. Les espaces OF et administrateur ont leur propre navigation. Les réponses métier et d’authentification étaient simulées localement et les appels vers les comptes réels bloqués. |
| Contrôles sur les services de production | Le site ouvre la connexion. Le HTML et le service worker répondent avec revalidation du cache. Le portail documentaire a répondu HTTP 401 et `private, no-store` à une requête sans session. Les droits de la nouvelle fonction ont été lus dans le catalogue Supabase. |
| PWA, même profil Chromium sur l’adresse officielle | Avant la publication, la PWA utilisait `app-tO5Myy2r.js`. Après relecture du service worker, elle a activé `app-CnxB4eZc.js` sans effacer le profil ni désinstaller l’application. Le précache contenait 44 ressources, le nouveau bundle et aucune route documentaire privée. L’ancien bundle avait disparu du cache. Le manifeste indique `standalone`. |
| Suites de recette | 453 tests unitaires ou de contrat et 100 parcours Chromium réussis. Dix captures des cinq écrans. Aucun écart signalé par axe sur les écrans et dimensions contrôlés. Le partage d’une pièce, le téléchargement par l’OF et le refus après révocation ont aussi été testés sur une pile isolée avec authentification et accès aux données réels. |
| Dossier et antivirus | 40 tests d’acceptation réussis. La chaîne locale a utilisé PostgreSQL, le vrai service de validation et ClamAV 1.4.6 avec la base officielle quotidienne 28200 du 3 décembre et une signature de recette pour une image bénigne. Le marqueur EICAR et cette image ont été refusés avant stockage. La comparaison des pièces partagées vérifie le même instant à la microseconde lorsque PostgreSQL et FastAPI écrivent différemment les zéros de fin de la date. |
| Premières minutes de production | La consultation agrégée des journaux Vercel n’a retourné aucune entrée d’erreur pour le déploiement applicatif. Deux relevés PostgreSQL ont donné les mêmes compteurs de lectures des propositions, des bilans et des revalidations. Le trafic observé ne permet pas de publier des temps de réponse représentatifs après bascule. |

Sur Chrome de bureau, la PWA a été installée dans un profil vierge puis ouverte dans une fenêtre distincte après sélection de ce mode. Chrome a affiché la connexion en mode `standalone` avec le bundle `app-CnxB4eZc.js`. [Preuve d’installation et de lancement](https://github.com/Macor77/clementplane/actions/runs/47202335954/job/144597072085). Le test de mise à jour à deux onglets et de protection d’une saisie est reproductible dans le dépôt. Une fenêtre émulée permet d’observer la disposition mobile. L’installation et l’ouverture depuis l’icône sur un téléphone physique, ainsi qu’un parcours manuel avec VoiceOver ou TalkBack, restent à constater. Les lint et audit du candidat sont détaillés dans le [compte rendu de livraison](LIVRAISON.md#environnements-vérifiés).

## Sources et communication

Le tag `v1.9.0` identifie le commit qui inclut ce bilan. Le workflow de publication vérifie la réussite de **Quality**, rattache une archive des sources et son SHA-256, puis retélécharge les fichiers pour contrôler leur intégrité. L’archive indique le commit source et contient un manifeste des fichiers. [Release et archive](https://github.com/Macor77/clementplane/releases/tag/v1.9.0)

L’aide intégrée et les notes de version expliquent le nouvel espace aux formateurs. Aucun e-mail de nouveauté n’a été envoyé. [Notes de version](../../releases/v1.9.0.md) · [Retour au pilotage](RETOUR_PILOTAGE.md)

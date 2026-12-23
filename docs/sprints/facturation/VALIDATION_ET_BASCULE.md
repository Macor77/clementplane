# Facturation · dossier de recette et de décision

**Décision au 10 décembre 2026 : développement isolé autorisé. L’ouverture aux utilisateurs attend une décision de Vincent.** Les quatre PR se relisent dans l’ordre du [programme #39](https://github.com/Macor77/clementplane/issues/39), sur la branche issue du [cadrage #44](https://github.com/Macor77/clementplane/pull/44). Aucune migration de ces candidats ne figure dans les migrations de déploiement.

**Android virtuel du 23 décembre 2026.** La [recette Android](ESSAI_TELEPHONE.md) se rejoue sur une machine temporaire avec deux comptes fictifs, sans téléphone personnel. Consulter le résultat du [contrôle Android](../../../.github/workflows/android-billing.yml) sur la révision retenue, séparément des [tests serveur et Chromium](https://github.com/Macor77/clementplane/actions/runs/51283447905). Vérifier quels moteurs ont réellement terminé le parcours. L’installation sur l’écran d’accueil et la récupération du fichier par le système restent des vérifications distinctes. Le pilote reste fermé.

Les [16 contrôles communs de la révision 802c529](https://github.com/Macor77/clementplane/actions/runs/51289704659) ont réussi sous Chrome 133 sur Android 16 et WebView 124 sur Android 15. Les [tests du serveur et de Chromium](https://github.com/Macor77/clementplane/actions/runs/51289704691) ont également réussi. Ces résultats précèdent l’ajout des contrôles du fichier enregistré, du redémarrage sans serveur et des historiques de règlement. Vérifier ces derniers sur la révision candidate.

**Compatibilité du 22 décembre avec le correctif des affectations.** Une copie locale a réuni le code de facturation et les modifications applicatives de `main` jusqu’à [2f19bcc](https://github.com/Macor77/clementplane/commit/2f19bcc5525e49ec0178d06316f464125a24ad34). La compilation, les 466 tests Vitest, les 39 parcours Chromium et les 28 contrôles de connexion aux formats mobile et ordinateur ont réussi. La restauration bloquait sur le nouveau déclencheur de revalidation. Après correction, le contrôle du [détail des déclencheurs](../../../tests/billing/preview_install.py) et [l’essai de reprise](../../../tests/billing/test_preview_restore.py) passent avec et sans cette évolution. La résolution du conflit dans le menu formateur reste locale. Aucun changement de la branche principale.

**Droits et performances du 22 décembre.** Le [sixième essai Supabase](PREPRODUCTION.md) a levé les deux catégories d’alerte sur une base isolée. Les huit profils du test local conservent leurs droits. La branche temporaire a été supprimée. Le rechargement automatique des signatures antivirus a été vérifié localement. Le raccordement au service hébergé et [l’essai Android sur téléphone](ESSAI_TELEPHONE.md) restent à réaliser. Le pilote reste fermé.

**Reprise hébergée du 22 décembre.** Le [cinquième essai Supabase](PREPRODUCTION.md) a rétabli 90 tables, puis vérifié deux connexions, deux factures et l’export du PDF, du justificatif et de l’instantané après double authentification. La suspension bloque un export déjà commencé. L’essai des trois services isolés a [réussi sur GitHub](https://github.com/Macor77/clementplane/actions/runs/51086947009). Les preuves de l’antivirus et de la reprise hébergée restent distinctes. La branche de préproduction est supprimée. Les accès réels restent fermés.

**Justificatifs du 22 décembre.** Les [essais de dépôt et de reprise](PREPRODUCTION.md) couvrent trois formats, les pannes du scanner et le retrait des droits. Le contrôle de réouverture confronte aussi les PDF aux empreintes conservées séparément. Le test standard simule l’âge d’une règle locale. Un second essai a utilisé les bases officielles à jour et détecté le témoin EICAR. Le raccordement au service hébergé et sa mise à jour automatique restent à vérifier.

**Installation et reprise du 22 décembre.** Le [quatrième essai sur Supabase](PREPRODUCTION.md) a installé 90 tables sur une branche vierge en une opération distincte, puis vérifié la fermeture du pilote. Le démarrage natif par l’historique complet demeure en échec. La branche a été supprimée. Sept tests supplémentaires couvrent l’installation, la reprise de la facture et de l’avoir en PDF, deux versions d’un document chiffré et les tâches interrompues. Les contrôles des fichiers et des traitements ont été exécutés localement. Les invitations, l’envoi réel et le déploiement restent fermés.

**Complément du 22 décembre 2026.** Le [troisième essai Supabase](PREPRODUCTION.md) a vérifié la reconnexion de deux comptes fictifs après restauration, les deux missions, la pièce, le solde et le prochain numéro. Les 90 tables comparées concordent avant le nouvel export. La branche a été supprimée. Le [parcours sur Android](ESSAI_TELEPHONE.md) dispose d’une commande USB facultative. Le déploiement et les accès des formateurs restent fermés.

**Campagne du 22 décembre après reprise.** Les [828 tests](https://github.com/Macor77/clementplane/actions/runs/51081491964) ont réussi, dont 453 tests Vitest, 210 tests Node et 165 tests serveur. La campagne couvre l’installation sur une base vide, la reconnexion après perte du serveur, la continuité de quatre à cinq entreprises et le suivi d’une annulation sans envoi à SUPER PDP. Elle inclut dix essais de liaison Android avec ADB simulé. La compilation et l’audit des dépendances ont réussi. Deux avertissements ESLint préexistants subsistent sur le planning et la recherche de formateurs, ainsi qu’un avertissement de taille à la compilation.

**Compatibilité avec la production du 22 décembre.** Les premiers essais ont inclus les PR #56 et #57 et les contrôles ciblés d’installation et de reprise. Une nouvelle copie locale a réuni la facturation et les changements jusqu’à la PR #59 (`872ca5d`). Les 466 tests Vitest, les 39 parcours Chromium et la compilation ont réussi. Ces tests recoupent ceux de la branche et ne s’ajoutent pas au total. Lors de l’intégration, reprendre dans `TrainerNavigation.jsx` les deux évolutions du menu « Mes OF » et de l’accès conditionnel à la facturation. La résolution du conflit a été vérifiée uniquement dans la copie locale.

**Contrôles complémentaires.** 39 scénarios Chromium, 4 parcours de lecture après restauration et 28 contrôles du [banc de connexion](ESSAI_TELEPHONE.md) à 390 et 1 440 px. Une déconnexion volontaire depuis les paramètres mobiles ou la barre latérale oublie l’écran quitté. Une facture expressément demandée hors session retrouve son titulaire après connexion. L’export attend une double authentification puis une nouvelle action du propriétaire. La saisie du délai est conservée pendant ce contrôle. L’affichage du QR code est vérifié dans Chromium, le calcul du code de test utilise la clé de l’inscription temporaire. Aucun scan physique ni essai sur appareil installé n’est compté ici.

**Bilan local initial.** 26 scénarios Python (base, API, MFA, restauration et conservation), 13 tests Node de contrat et de portabilité, 453 tests Vitest et 8 scénarios Chromium existants réussis, en plus du parcours mobile de facturation. Compilation réussie. ESLint dénombre deux avertissements préexistants dans la recherche de formateurs et la disponibilité du planning.

## Ce que la recette a vérifié

| Domaine | Résultat observé |
| --- | --- |
| Missions et mobile | À 390 px, les deux fiches mission ouvrent un brouillon avec le bon prix. Depuis une mission personnelle : modification, émission, téléchargement du PDF et du XML, paiement de 75 € sur 300 €, relance personnalisée, dossier de sauvegarde sur le solde de 225 €, blocage des relances, dépôt et relecture d’un justificatif. Export propriétaire via le menu. Contrôle du menu à 1440 px. |
| Isolement et MFA | PostgreSQL 17 et PostgREST 14.1 vérifient les politiques et rôles sur plusieurs émetteurs fictifs. Un autre scénario crée un compte via GoTrue 2.197.0 local. Connexion par mot de passe, export et changement d’IBAN refusés en AAL1, enrôlement et vérification TOTP, autorisation en AAL2 pour le propriétaire. Les réponses financières du gateway dédié sont privées et portent no-store. |
| Numéros et écritures | Verrouillage concurrent, rejouabilité, révision obsolète, échec et rollback. Aucun numéro consommé pour les données obligatoires de routage manquantes. Acomptes, avoirs, rectifications, double imputation et facturation externe vérifiés dans la base. |
| Interopérabilité | Six XML UBL 2.1 issus du serveur : facture avec remise et deux taux, avoir, rectification, acompte, solde après acompte, franchise. Validés contre les schémas OASIS, les règles CEN v1.3.17 et les assertions bloquantes françaises FNFE-MPE flux 2 pour le profil EN 16931. Le numéro et la date de la pièce d’origine figurent sur l’avoir. Le dépôt et le destinataire de routage relèvent de la future recette de plateforme. |
| Données bancaires | La recette accepte uniquement un IBAN de test français avec code banque 00000 et clé modulo 97. Chiffrement AES-256 via OpenPGP, enveloppe liée à l’émetteur et à la révision, affichage limité aux quatre derniers caractères, changement journalisé et soumis à MFA. L’essai inclut le changement de clé active. Une clé de recette aléatoire est fournie au gateway dédié et reste absente du dump. Le propriétaire retrouve la valeur dans son export AAL2. |
| Sauvegarde et restauration | Sauvegarde logique PostgreSQL, copie chiffrée AES-256-GCM et restauration sur **un deuxième serveur vierge** avec ses propres identifiants. Recréation séparée des rôles de recette, comparaison de toutes les collections financières hors nouvelle entrée d’export, vérification des empreintes, puis contrôle RLS avec un second formateur. La clé, l’identité et le contenu modifiés font échouer les vérifications. |
| Conservation et sortie | Le coffre hors ligne de recette refuse la purge d’une copie avant la fin des dix années suivant la clôture, en l’absence de revue de conservation ou pendant un gel. Après levée motivée, expiration et purge, il garde un reçu avec l’empreinte. Une pièce émise survit à la suppression du compte Auth. Un export de 120 pièces avec 240 événements restitue tous les originaux. |
| Changement de plateforme | Le lecteur de l’export vérifie l’émetteur, l’instantané et les empreintes, remet les octets à un autre adaptateur et écrit un manifeste. Le PDF reconstitué et le XML transféré sont comparés aux téléchargements de la recette navigateur. Le circuit e-mail prépare une enveloppe Brevo et son PDF pour inspection locale. Aucun appel de messagerie. |

[Aperçu d’une facture sur mobile](recette/facture-mobile.png) · [Dossier de créance sur mobile](recette/creance-mobile.png)

Le test d’interface simule Auth et le service de lecture des missions, tout en utilisant la vraie API financière locale. Le test TOTP utilise séparément le véritable service Auth. Les fenêtres sont des tailles Chromium émulées. La purge éprouvée concerne la copie du coffre de recette. Une suppression dans le système comptable actif, l’exercice des droits après résiliation auprès du représentant et l’effacement des copies hors site requièrent un processus dédié. La restitution des PDF utilise une police standard. Le navigateur propose l’impression pour les caractères non représentables. Prévoir la conservation indépendante des octets exacts de chaque pièce réellement remise, y compris les versions produites avec des polices différentes.

## Reproduire sur des données fictives

Avec Docker et Node disponibles, depuis la racine du dépôt :

```sh
npm ci
node --test tests/billing/*.test.mjs tests/billing/portable_trial.mjs
docker build --tag clementplane-billing-test tests/billing
docker run --rm --network none --user postgres --entrypoint python3 \
  -v "$PWD:/checkout:ro" -w /checkout clementplane-billing-test \
  -m unittest discover -s tests/billing -v
```

La construction télécharge les outils de validation publics et vérifie leur SHA-256. En cas de limitation temporaire, le téléchargement peut reprendre jusqu’à trois fois, en respectant le délai indiqué par le serveur. Une empreinte incorrecte ou une indisponibilité persistante fait échouer la validation. Les essais financiers du conteneur utilisent uniquement le loopback. La CI ajoute le parcours navigateur, déconnecté de tous les domaines tiers. Pour le lancer hors Docker, suivre [la recette du module formateur](MODULE_FORMATEUR.md). Pour la réversibilité, utiliser un répertoire privé neuf et **l’export fictif du propriétaire** :

```sh
node services/billing/portable.mjs export-recette.json UUID-entreprise répertoire-privé
```

Le manifeste est écrit en dernier. Les fichiers identiques sont rejouables, un original de contenu différent arrête la copie. Le JSON exporté peut comprendre justificatifs et coordonnées bancaires. Le réserver au propriétaire, le protéger pendant le transfert et appliquer une durée de conservation à chaque copie.

## Prérequis avant toute ouverture

| Point ouvert | Preuve attendue et décision |
| --- | --- |
| SUPER PDP | Les essais du [15 décembre par le site](RECETTE_SERVEUR.md#essai-super-pdp-du-15-décembre-2026) et du [16 décembre par API](RECETTE_SERVEUR.md#vérifications-du-16-décembre-2026) confirment les dépôts de la facture et de l’avoir, leur remise et la reprise après interruption. Le [pilote du 17 décembre](ACCES_SANDBOX.md#résultat-du-pilote-de-paiement-et-de-rejet) confirme les deux adresses de test, la déclaration partielle de 75 € sur 300 € et le rejet du fichier erroné. Restent à valider la correction d’un encaissement déjà déclaré, les versements successifs, la perte de réponse au dépôt chez le prestataire et le périmètre de l’annuaire national. Confirmer le mécanisme de signature des événements avec le fournisseur. Conserver le transport simulé dans l’application. Réserver les dépôts de test au lanceur isolé. |
| Fiscalité et e-reporting | Valider les mentions par régime, les profils d’exonération, les actes mixtes, le pays d’établissement, la territorialité et l’autoliquidation, les périodicités et corrections avec le partenaire et le conseil comptable. Le relevé produit une préparation quotidienne. Il identifie les données qui nécessitent une intervention. Valider aussi le service public avec Chorus. |
| Sous-traitants et financement | Contrat éditeur multi-émetteurs, mandats/KYC, coûts réels, responsabilités, DPA, SLA, lieu/durée de conservation et restitution. Les conditions publiques et le code ne prouvent pas les garanties du contrat souscrit. Comparer les offres avant engagement. [Registre et questions contractuelles](DONNEES_ET_CONTRATS.md) |
| Exploitation et données personnelles | Choisir le coffre indépendant à écriture protégée, le gestionnaire de clés, le contrôle antivirus des pièces, les durées des sauvegardes et les habilitations de récupération. Valider la stratégie de purge et la restauration à l’échelle réelle. Tester un export volumineux par lots avant de confier de gros volumes au service. Finaliser l’analyse RGPD, la notice et le contrat de sortie. |
| Validation métier | Le [parcours Android](ESSAI_TELEPHONE.md) est automatisé. Vincent confirme les modèles, clauses, tarifs, échéances et pièces de correction avec des données inventées. Conserver la liste des réserves dans #43. |

Les sources pour la conservation et le périmètre français sont répertoriées dans le [dossier données et contrats](DONNEES_ET_CONTRATS.md) et le [dossier de transmission](TRANSMISSION_RECETTE.md). Les outils de validation sont publiés par [OASIS](https://docs.oasis-open.org/ubl/os-UBL-2.1/), [le CEN](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/tag/validation-1.3.17) et [le FNFE-MPE](https://github.com/fnfempe/France_RFE/tree/97ba0f3d4ef2abed5780e9490d5c3a2be832ab1d/FNFE_RFE_INVOICE/UBL/EN16931).

## Pilote privé de facturation

**Mise à jour du 23 décembre 2026.** Le groupe de quatre ou cinq personnes envisagé le 17 décembre peut se constituer progressivement. Commencer avec **un seul formateur volontaire** et ajouter les suivants individuellement, dans la limite de cinq comptes. Vincent désigne chaque personne. Le simple fait de proposer un nom ne crée ni invitation ni accès. Attendre la décision d’ouverture et la validation de chaque compte et de ses entreprises.

### Critères à vérifier avant ouverture

| Situation | Résultat attendu |
| --- | --- |
| Formateur sélectionné | Le compte autorisé voit la facturation uniquement dans son espace formateur et pour les entreprises où il détient aussi les droits nécessaires. |
| Autre formateur, nouveau compte ou utilisateur en espace OF | Aucun menu, bouton dans les missions, raccourci, compteur, paramètre, aide, annonce ou notification de facturation. L’interface habituelle reste inchangée sur ordinateur, mobile et application installée. |
| Lien direct, favori ou requête API sans autorisation | Aucune page de facturation ni donnée accessible. Le serveur refuse la lecture, les écritures, l’export, les téléchargements et la transmission. |
| Liste indisponible, session expirée, retrait d’un participant ou bascule de compte | Refus par défaut. Retirer les vues et données précédentes, y compris au retour en ligne. Vérifier qu’aucune donnée ne réapparaît via le cache ou le bouton Retour. |
| Arrêt du pilote | Pouvoir retirer un accès ou suspendre le module entier sans interrompre les missions et le planning. Conserver les pièces, les numéros et les historiques. Organiser la restitution aux personnes habilitées. |

La sélection se fait par identifiant de compte côté serveur, indépendamment de l’appartenance à une entreprise. La liste nominative reste hors du dépôt et du code livré au navigateur. Tester deux formateurs de la même entreprise dont un seul a été retenu. La restriction locale de recette ne constitue pas un contrôle d’accès de production.

### Contrôles du pilote en environnement isolé

La [recette du 17 décembre 2026](https://github.com/Macor77/clementplane/actions/runs/50071441501) sur `b1976c3` a réussi avec 97 tests Node, 52 tests Python et les parcours Chromium. Les comptes et les entreprises sont fictifs. [Règles d’accès et fonctionnement de l’arrêt](ARCHITECTURE_SECURITE.md#10-accès-au-pilote-privé-en-recette).

| Vérification | Résultat et limite |
| --- | --- |
| Sélection individuelle | Cinq places maximum. Une sixième attribution est refusée. Une liste vide, un interrupteur absent ou désactivé et une place désactivée ne donnent aucun accès. Deux comptes propriétaires de la même entreprise reçoivent des réponses différentes si un seul est retenu. |
| Accès aux données | Après retrait, le serveur masque les pièces, les justificatifs, les coordonnées bancaires et les missions à facturer. Les commandes de brouillon, paiement, marquage externe et export sont refusées. La réactivation restitue les pièces conservées. |
| Téléphone simulé et ordinateur | La navigation habituelle et les paramètres restent présents hors sélection. Les fiches de mission personnelle et de mission OF, le carnet et les liens directs ont été contrôlés. Aucune lecture financière observée après le contrôle d’accès négatif. |
| Interruption en session | Sur une facture affichée, le retrait de la place puis le retour du focus ramènent au planning. Une panne de lecture et une réponse destinée à un autre profil n’ouvrent aucun écran financier. Un retour depuis le cache de navigation a été simulé avec le service indisponible. |
| Contrôles restant à faire | Vérifier le changement de compte sur le même appareil, l’expiration de session, les notifications, l’application installée et la navigation arrière réelle sur téléphone. Valider le circuit d’habilitation des participants avant la première ouverture. |

Le [contrôle complémentaire sur la version f7ec903](https://github.com/Macor77/clementplane/actions/runs/50072170186) confirme les 149 tests et le parcours Chromium. La page de facturation est chargée à la demande après autorisation. La coupure réseau retire le module, la reconnexion relit les droits. Ce test du 17 décembre bloquait les service workers. Le contrôle complémentaire du 19 décembre utilise un profil distinct avec le service worker actif. La compilation conserve un avertissement de taille du fichier JavaScript principal.

Le [retour de SUPER PDP](DONNEES_ET_CONTRATS.md#réponse-du-support-super-pdp-du-17-décembre-2026) introduit un parcours de rattachement individuel de chaque entreprise à une application unique. Le tester sur données fictives avant de proposer la transmission aux participants. La sélection des comptes et la souscription au service du fournisseur sont deux décisions séparées.

Aucun déploiement, ajout d’un formateur réel ou élargissement de la liste n’a été réalisé. Cette recette ne vaut pas accord de mise en production.

### Téléphone partagé et reprise après veille · 19 décembre 2026

La [recette complète sur d36e2ca](https://github.com/Macor77/clementplane/actions/runs/50455280946) a réussi. Le décompte de 652 tests regroupe 453 tests généraux, 127 tests Node de facturation, 7 contrôles de portabilité et 65 tests Python. Les parcours Chromium s’y ajoutent. La compilation du module en recette conserve les avertissements de taille et d’import du client Supabase. L’installation propre des dépendances signale zéro vulnérabilité connue à la date du contrôle, contre dix alertes modérées sur les outils de développement auparavant.

**Périmètre.** Les tests utilisent des comptes fictifs, un serveur accessible sur la boucle locale et les seules données de la recette. Le pilote reste fermé. Le serveur vérifie la sélection de chaque compte et ses droits sur chaque entreprise.

| Situation à reproduire | Ce qui doit se passer | Vérification |
| --- | --- | --- |
| Mettre en veille pendant la saisie d’un brouillon | La saisie et la position reviennent sans action du formateur après le contrôle de la session, des entreprises et des droits. | Visibilité simulée avec réponse retenue, puis libérée. Aucune sauvegarde automatique de ce texte. |
| Laisser expirer la session | L’échéance la plus proche entre la session locale et le jeton prévaut. Le formulaire quitte l’écran. Un renouvellement rétablit l’accès après vérification. | Limite locale raccourcie et renouvellement simulé. Le serveur reste responsable de l’authentification. |
| Passer au compte non retenu pendant un export | L’export en attente ne déclenche aucun téléchargement. Le second compte revient au planning. Le bouton Retour et un lien direct ne doivent ni afficher le dossier ni déclencher de lecture financière. | Deux identités de la base de test, événement inter-onglets, réponse de l’export retardée et historique du navigateur. |
| Ouvrir l’agenda hors connexion | L’interface de l’agenda reste disponible. La liste des missions peut nécessiter le réseau. Les liens vers la facturation sont exclus de la page de secours. | Profil mobile distinct avec service worker actif. Contrôle du cache et des ressources téléchargées par un compte non retenu. |

L’interruption d’une action ne prouve pas l’annulation d’une écriture déjà reçue par le serveur. À la reconnexion, vérifier l’état enregistré avant de recommencer. Un fichier précédemment téléchargé reste sur l’appareil. Les essais ne couvrent pas les captures d’écran que le système d’exploitation peut conserver.

**Vérifications propres à un appareil installé.** Pour un essai complémentaire sur un appareil dédié, utiliser le [banc local avec Alex et Sam](ESSAI_TELEPHONE.md). La démo HTML autonome ne reproduit ni la connexion ni les droits de l’application. La prévisualisation locale utilisée en intégration continue n’est pas publiée. Ne pas exposer son serveur sur Internet ni y injecter les identifiants de production.

1. Noter le modèle, la version du système, le navigateur, le mode installé ou onglet et la version de recette. Commencer sans documents ni contacts réels.
2. Sur le premier compte, saisir une désignation reconnaissable sans enregistrer. Passer par le sélecteur d’applications, verrouiller l’appareil, revenir à l’application puis contrôler la saisie. Refaire le test après retrait du droit et vérifier que l’application revient à l’agenda sans afficher la facture.
3. Revenir au compte autorisé, lancer l’export fictif puis changer de compte pendant la préparation. Contrôler le dossier des téléchargements et vérifier Retour, le lien direct, le démarrage après arrêt complet et l’absence de notifications financières.
4. Activer le mode avion, rouvrir l’application, reprendre la connexion et vérifier le planning. Contrôler de nouveau les menus et les raccourcis des deux comptes. Consigner le résultat par appareil et effacer les fichiers de test.

**Dépendances et données personnelles.** Les corrections concernent l’outillage de test et de compilation. Les paquets de production verrouillés restent inchangés. Le remplacement de `glob` est limité à `workbox-build`. Contrôler la compilation et le contenu du cache à toute évolution de cet outil. Le masquage conserve la saisie uniquement en mémoire pendant la vérification. Aucun nouveau destinataire de données, traceur, envoi ou stockage métier persistant n’est introduit par ce lot.

### Préparer une à cinq places · 23 décembre 2026

**Avant toute ouverture.** Vincent choisit les personnes, les entreprises et les droits attendus pour chacune. Conserver cette liste séparément du code, des journaux, de la démo et des données de test. Vérifier les comptes par identifiant stable. Le nom, le courriel ou l’appartenance à un organisme ne suffisent pas à identifier un profil formateur.

Le [contrôle de départ](../../../tests/billing/pilot_roster.py) s’exécute uniquement sur la base de recette jetable. Il compare en lecture seule un instantané de la base à la liste indépendante des personnes déjà choisies. Chaque fiche associe une place, un compte, un profil formateur et les couples entreprise / rôle validés. Plusieurs entreprises peuvent occuper une seule place pour le même formateur. Les habilitations auprès d’un OF sont exclues de ce calcul.

| Point contrôlé | Si le contrôle échoue |
| --- | --- |
| Interrupteur général présent et fermé, toutes les places désactivées | Vérifier l’état du pilote et interrompre la préparation. |
| Une à cinq places et autant de comptes et de profils distincts | Rechercher la place manquante, inattendue ou en double. |
| Chaque compte correspond à la place et au seul profil attendu | Faire corriger l’affectation ou le rattachement avant de rejouer le contrôle. |
| Les entreprises et rôles correspondent exactement à la décision | Vérifier aussi les droits supplémentaires et les autres entreprises du même compte. |
| Connexion à la base jetable vérifiée, transaction en lecture seule | Ne déduire aucun accord d’une erreur ou d’une réponse incomplète. |

Le résultat contient seulement un indicateur de conformité et des codes d’écart, accompagnés si besoin du numéro de place. Il ne modifie aucun droit et ne vaut pas autorisation. Toute modification après la lecture exige une nouvelle comparaison. Dans l’environnement cible, prévoir la vérification finale au moment de la bascule. Aucun raccordement de cet outil à la production.

**Répétition de l’arrêt.** Les [scénarios de test](../../../tests/billing/test_pilot_roster.py) séparent l’inspection de l’opération simulée. Suspendre d’abord un seul compte. Un autre pilote de la même entreprise conserve son accès autorisé. Suspendre ensuite tous les accès. À la réouverture fictive, le premier compte reste suspendu jusqu’à sa réactivation individuelle. Comparer la facture et le dernier numéro avant et après. Une suspension individuelle reste possible à tout moment, y compris pour la dernière personne active.

### Essai autonome sur un téléphone

Le fichier de test utilise uniquement des données fictives. Les exercices vérifient la reprise automatique du brouillon, l’expiration de la session et l’interruption d’un export au changement de compte. Aucun document réel n’est créé. Le bilan reste dans la page et sa copie nécessite une action volontaire.

La commande `node tests/billing/phone/build.mjs /chemin/libre/Clementplane-Test-Mobile.html` construit un fichier autonome après installation des dépendances de test. Le chemin doit être neuf. La reprise du formulaire, le contrôle d’accès côté interface, le champ de saisie et le contrôle des actions proviennent du module. Seuls des profils de démonstration et des réponses locales prédéfinies sont utilisés. La page n’appelle aucun service distant. L’état hors ligne du navigateur bloque l’exercice comme dans le module. Cet essai ne valide ni une connexion Supabase réelle, ni l’installation sur l’écran d’accueil, ni une livraison de notifications à distance.

Le contrôle Chromium avec service worker observe aussi les demandes d’autorisation, les abonnements, les notifications, les pastilles et les raccourcis du compte hors pilote. Les appels aux fonctions de notification sont interceptés avant exécution. Le test ne demande aucune autorisation au système. Sur un appareil réel, compléter le protocole précédent, notamment pour l’écran verrouillé.

### Reprise automatique du brouillon · décision du 19 décembre 2026

Le pilote ne comporte plus de commande pour masquer ou réafficher la facturation. Une simple perte de focus laisse la saisie disponible. Après un passage en arrière-plan, le module vérifie les droits et reprend automatiquement au même endroit du brouillon si la même fiche, la même session et les mêmes droits sont toujours actifs. La fermeture de l’onglet ou le rechargement complet peuvent faire perdre une saisie non enregistrée.

Lors des essais historiques du fichier autonome dans Chrome sur Android, un montant fictif restait lisible dans les aperçus du navigateur et du système. La confidentialité de ces miniatures n’est pas garantie. La vérification des droits porte sur l’accès aux données dans l’application. Le test spécifique des miniatures est retiré du parcours du pilote.

### Numérotation avant le pilote · 19 décembre 2026

| Exigence | Contrôle en environnement isolé | Avant toute ouverture réelle |
| --- | --- | --- |
| Première pièce ou reprise | [Plan opérateur](RECETTE_SOCLE.md#reprise-de-numérotation), historique de la série, essais concurrents sur entreprise fictive | Vérifier les justificatifs et le prochain numéro avec chaque émetteur. |
| Continuité | [Scénarios serveur](../../../tests/billing/test_series.py) sur la largeur, l’archive, l’export, le rejeu et les conflits externes | Rapprocher les pièces émises ailleurs et examiner les formats particuliers. |
| Accès et assistance | [Aperçu de la série](MODULE_FORMATEUR.md#vérifier-sa-numérotation--19-décembre-2026), quatre largeurs de navigateur et reprise après indisponibilité | Aucun accès réel créé. Prévoir le traitement des écarts sans réécriture des pièces. |

### Contrôler le groupe complet · 19 décembre 2026

Le [contrôle commun](../../../tests/billing/pilot_readiness.py) fonctionne sur la base de recette jetable. Avec `check_readiness(cluster, approved, plans)`, l’opérateur fournit uniquement les places déjà approuvées et une fiche de numérotation par entreprise distincte. Préparer ces fiches séparément à partir des informations confirmées par chaque émetteur.

Une seule transaction en lecture seule rapproche les profils, les droits et les séries déjà initialisées. Une entreprise partagée compte une seule fois. Un même profil peut gérer deux entreprises. Les places en lecture seule sont signalées. Une société oubliée, un plan inattendu ou répété, ou une numérotation seulement préparée empêchent un résultat favorable.

Les écarts sont repérés par numéro de place, position dans la liste de plans ou rang de l’entreprise. Ce dernier suit la première apparition de chaque entreprise dans les places triées puis dans les droits fournis pour cette place. Le bilan ne contient ni nom, ni identifiant de compte, ni numéro de facture. Il ne crée aucune série et n’active personne. Le [scénario de répétition](../../../tests/billing/test_pilot_readiness.py) inclut une modification concurrente et la suspension après émission fictive. Toute modification ultérieure impose de reprendre le contrôle.

### Ajouter un formateur en cours de pilote · 23 décembre 2026

Pour le premier volontaire, effectuer la préparation et la vérification d’ouverture habituelles avec une seule place. Ne créer aucun compte de réserve. À chaque arrivée ultérieure, vérifier séparément l’identité du compte, le profil formateur, l’entreprise, le rôle et la prochaine référence de facture. Tenir à jour hors du dépôt la liste des personnes retenues en précisant celles qui restent suspendues.

Dans la base jetable, [l’admission individuelle](../../../tests/billing/pilot_admission.py) concerne un nouveau propriétaire disposant de sa propre entreprise encore sans pièce ni série. Préparer sa place désactivée. Fournir à `admit_owner` la liste approuvée complète, le plan de numérotation du nouvel émetteur, le numéro de place à ajouter dans `slot` et les numéros des places précédemment actives dans `active`.

L’opération exige un pilote déjà ouvert avec au moins une place active. Elle rapproche la liste de la base, vérifie les droits effectifs sous le rôle authentifié, initialise la seule nouvelle série et active la place correspondante en une transaction. Elle préserve les suspensions et ne change jamais l’interrupteur général. Si un contrôle échoue, l’ensemble de la transaction est annulé. En cas d’écriture concurrente, relire la situation avant de recommencer. Une entreprise déjà partagée ou une série existante nécessite un rapprochement distinct. Une suspension générale impose de suivre la procédure de reprise.

La [répétition progressive](../../../tests/billing/test_pilot_continuity.py) garde la session du premier titulaire ouverte pendant les quatre arrivées. Chaque entreprise a sa propre facture, son brouillon, son règlement et son archive. Les [tests de refus](../../../tests/billing/test_pilot_admission.py) couvrent notamment une approbation périmée et une interruption après écriture. Toutes ces opérations sont réservées au serveur jetable. Aucun droit ni aucune invitation en ligne n’en découlent.

### Reprendre un groupe après les premières émissions · 22 décembre 2026

Le contrôle de première ouverture refuse toujours les séries déjà utilisées. Pour une reprise, conserver avant l’arrêt un inventaire indépendant validé par entreprise, les originaux exportés et le prochain numéro attendu. Conserver les identifiants des entreprises, des comptes et des séries. Ne jamais réinitialiser une série existante.

Dans le [contrôle de continuité](../../../tests/billing/pilot_continuity.py), fournir à `check_continuity(cluster, approved, plans)` un `ContinuityPlan` par entreprise. Il associe le plan initial, la suite ordonnée des références des pièces émises avec leurs numéros et empreintes, le prochain numéro attendu et les trois inventaires ci-dessous. Le contrôle compare toutes les entreprises dans une seule transaction en lecture seule. Il n’active personne et ne produit aucun nouvel export. Toute évolution après la vérification impose de la refaire.

**Complément du 23 décembre.** À partir de l’export indépendant du propriétaire, conserver les empreintes des brouillons actifs dans `draft_digests` et celles de toutes les actions, dont les règlements et leurs annulations, dans `action_digests`. Dans chaque collection, trier les lignes par identifiant UUID. Calculer le SHA-256 du texte UTF-8 de chaque ligne JSONB complète sous PostgreSQL en UTC, avant toute conversion des nombres par le navigateur. Utiliser un tuple vide explicite pour une collection vide, y compris pour la cinquième entreprise qui démarre. Ne jamais fabriquer les références à partir de la base à contrôler.

Pour les justificatifs, renseigner `evidence` dans le même ordre par UUID. Chaque entrée `EvidenceLine` relie le justificatif à sa facture et conserve les empreintes des octets originaux et des métadonnées exportées (tableau JSONB du nom, du type et de la date UTC). La vérification recalcule les empreintes et compare aussi le rattachement à la pièce émise. Elle ne remplace pas l’analyse antivirus à l’entrée ou après restauration.

Un inventaire manquant ou invalide (`invalid_inventory`), un écart sur les brouillons (`draft_mismatch`), l’historique (`actions_mismatch`) ou les justificatifs (`evidence_mismatch`) bloque la validation. Le rapport indique le rang de l’entreprise sans valeur métier ni empreinte. Un règlement intervenu après l’export impose de rapprocher le journal et de refaire l’inventaire sur la source de confiance avant de reprendre.

Le [scénario local](../../../tests/billing/test_pilot_continuity.py) passe de quatre à cinq entreprises fictives. Les quatre premières conservent leurs brouillons, paiements et pièces. La cinquième commence sa propre série. Le même numéro QA-0001 peut exister dans ces entreprises distinctes. La sixième place est refusée. La suspension collective préserve un retrait individuel. Après reprise, les cinq séries atteignent QA-0002 avec dix archives et cinq paiements au total. Le prochain numéro de chacune est QA-0003.

L’[essai avec perte du serveur](../../../tests/billing/test_pilot_recovery.py) reprend le même contrôle après restauration d’une sauvegarde chiffrée. Les quatre comptes se reconnectent et le cinquième est créé après restauration. Les quatre anciennes sessions et les jetons de renouvellement sont refusés. La répétition d’une même émission ne crée aucune seconde pièce.

```sh
python3 -m unittest discover -s tests/billing -p 'test_pilot*.py' -v
```

Cette répétition concerne l’élargissement des droits sur les mêmes données. Les données fictives de recette restent séparées du futur pilote réel.

### Répéter la bascule sans ouvrir les accès · 23 décembre 2026

Le [scénario de bascule](../../../tests/billing/pilot_rehearsal.py) s’exécute exclusivement sur une base PostgreSQL jetable avec des identités fictives. Il réutilise la liste approuvée, de une à cinq personnes. Préciser séparément les places à essayer dans `slots`, sans inclure celles dont la suspension doit être maintenue. Une sélection vide, ambiguë ou non approuvée bloque le scénario.

- Avant la première émission, utiliser `rehearse_opening` avec les plans de première ouverture. Après une émission, utiliser `rehearse_reopening` avec les inventaires indépendants complets, y compris pour chaque nouvelle entreprise.
- La répétition reprend les contrôles sous verrou dans une seule transaction. Une modification concurrente incompatible provoque un refus immédiat. En cas d’écart, vérifier les droits et la série auprès de la source autorisée avant toute nouvelle tentative.
- Contrôler les droits de chaque compte sur chaque entreprise avec l’interrupteur fermé, ouvert pour les seules places retenues, puis fermé à nouveau. Vérifier la vue de l’utilisateur, la lecture et l’écriture. Les autres connexions restent à l’écart de ces modifications.
- La transaction est annulée même en cas de réussite. Le compte rendu contient seulement les places et les codes de contrôle. Il ne crée ni autorisation durable ni justificatif d’habilitation pour un autre environnement.

Les [tests de première ouverture](../../../tests/billing/test_pilot_readiness.py) couvrent les interruptions avant et après le changement de l’interrupteur, les modifications concurrentes et les écarts de droits. La [restauration du groupe](../../../tests/billing/test_pilot_recovery.py) répète l’opération avec le cinquième accès suspendu puis inclus. L’ouverture effective, son journal opérateur et le raccordement des services d’hébergement restent à traiter séparément.

### Compatibilité avec la version du 22 décembre

Le [contrôle de composition](../../../tests/billing/compose_preview.py) rapproche la branche de facturation et la révision `2f19bcc` dans une copie temporaire. Deux conflits concernent les dépendances déjà reprises par la branche de facturation. La résolution du troisième conserve le menu « Mes OF » de l’application et la facturation conditionnelle du pilote. Le contrôle vérifie les versions des trois fichiers avant résolution. Si la base ou les fichiers changent, réexaminer la composition.

Sur la PR 55, la [recette automatisée](../../../.github/workflows/billing-foundation.yml) exécute aussi les tests applicatifs, la compilation, l’analyse statique et les parcours Chromium sur cette copie. Les [tests du menu](../../../tests/billing/pilot-navigation.test.js) vérifient les liens de partage et l’accès conditionnel sur les deux formats. Ne pas additionner ces résultats à ceux de la branche seule. Cette étape ne fusionne aucune branche et ne lance aucune migration distante.

### Décision après le pilote

Recueillir auprès des participants les difficultés, erreurs et besoins non couverts sur le parcours mission, facture, paiement, correction et export. Vérifier aussi l’absence d’impact pour les autres comptes. Faire le bilan avec Vincent et maintenir le périmètre fermé jusqu’à sa décision explicite d’élargir, poursuivre ou suspendre le pilote. Aucune généralisation automatique.

## Bascule et retour arrière proposés

1. **Préproduction distincte.** Rejouer les migrations candidates sur une copie de schéma dépourvue de données réelles. Tester les contrats, volumes, SSO/MFA, cache, accès privés et restauration. Faire signer le procès-verbal de recette et désigner le responsable des incidents.
2. **Avant décision.** Recueillir le dernier numéro et la date de chaque émetteur pilote, rapprocher les factures externes et prouver l’export. Faire valider les mandats, canaux et réglages par entreprise. Relire le [guide du formateur](GUIDE_FORMATEUR.md) avant toute diffusion.
3. **Après décision explicite de Vincent uniquement.** Préparer une campagne séparée avec sauvegarde vérifiée, liste validée des comptes formateurs retenus à cette étape et de leurs entreprises autorisées, périmètre validé et moyen d’arrêt. Un responsable active chaque capacité au moment convenu. Les identifiants de recette restent séparés.
4. **En cas d’incident.** Fermer d’abord les nouvelles émissions et transmissions, préserver les pièces/numéros, arrêter les envois en attente et rapprocher les accusés. Maintenir l’accès contrôlé aux originaux. Restaurer dans un environnement séparé, puis comparer séries et journaux avant toute reprise. Une pièce déjà transmise se régularise par le circuit comptable approprié. Informer Vincent et les seuls émetteurs concernés selon le plan d’incident. Aucun message d’ouverture ou d’incident n’a été envoyé pendant la recette.

## Contrôle de restitution

### PDF conservés à l’émission · 19 décembre 2026

Cette évolution concerne les émetteurs fictifs explicitement inscrits dans `billing.pdf_issuers` avant émission. Dans ce cas seulement, une nouvelle pièce porte `pdf_archive = 1`. Le [script de recette 032](../../../supabase/operations/billing/032_pdf_copies.sql) met le travail en attente dans la même transaction que l’archivage du JSON. Le navigateur ne fournit jamais les octets à conserver.

Avant l’attribution d’un numéro, le serveur vérifie les caractères des coordonnées, des lignes et des mentions imprimées pour les émetteurs inscrits. Il utilise le jeu de caractères de la police de recette, après normalisation des accents. Si le texte ne peut pas être imprimé, le brouillon reste modifiable. Ne pas altérer un nom officiel pour contourner ce contrôle. Un rendu qui couvre les caractères concernés reste à prévoir.

Le [processus de rendu](../../../services/billing/pdf_worker.py) lit la source figée sur le serveur local, en vérifie l’empreinte et confie la génération à Node avec les dépendances du projet. Il contrôle la lisibilité du PDF et conserve les octets une seule fois. La réservation expire au bout de deux minutes. En cas d’échec de rendu, le délai de reprise passe de quinze secondes à une heure au maximum. Une ancienne réservation ne peut pas remplacer la copie. Le propriétaire ou un autre membre autorisé peut consulter la pièce tant que son accès est actif. Seul le propriétaire avec second facteur peut récupérer un export complet.

| Contrôle | Preuve et portée |
| --- | --- |
| [Lecture d’une pièce](../../../tests/billing/read-pdf.test.mjs) | Vérification de l’émetteur, de l’identifiant, du numéro et de l’empreinte avant téléchargement. En cas de coupure ou de copie incohérente, l’écran propose de réessayer. |
| [Accès et reprise](../../../tests/billing/test_pdf_worker.py) | Processus privé, expiration de la réservation, copie immuable, blocage du courriel simulé et de l’export en attente de PDF. |
| [Restitution](../../../tests/billing/browser_trial.py) | Comparaison des PDF de facture et d’avoir sur le parcours Chromium, puis sauvegarde chiffrée et relecture depuis une seconde base PostgreSQL sans processus de rendu. |
| [Export paginé](../../../tests/billing/export-pages.test.mjs) et [coffre](../../../tests/billing/test_pdf_vault.py) | L’inventaire v3 associe à chaque pièce marquée l’empreinte du JSON et celle du PDF. La suppression d’une copie ou sa permutation avec une autre bloque la restitution. |
| Volume complémentaire local | 1 000 PDF de simulation, un brouillon et un justificatif de 1 Mio sur PostgreSQL embarqué sans extension bancaire. 97 appels après l’inventaire, contrôle final compris. Comparaison des octets de chaque PDF après restauration et transfert. |

**En cas de panne**, conserver l’instantané, contrôler les travaux en attente et les échecs de rendu, corriger la cause et relancer le processus pour les seuls émetteurs de recette autorisés. Ne pas émettre une seconde facture. Un PDF attendu mais absent bloque le téléchargement de ce PDF et l’export complet. L’ancienne impression depuis le navigateur reste distincte. Un document non marqué conserve son rendu reconstitué. Les copies figées sont limitées à 8 Mio par pièce. Les polices, le traitement des caractères non représentables, le stockage indépendant protégé, les délais de reprise et la conservation des originaux réellement transmis restent à valider avant ouverture.

### Export du propriétaire par lots · 19 décembre 2026

Depuis les paramètres, le [téléchargement](../../../src/billing/OwnerExport.jsx) conserve un seul fichier JSON avec l’inventaire de version 3 s’il contient des PDF figés, sinon de version 2. Le [serveur de recette](../../../supabase/operations/billing/049_export_pages.sql) prépare en une seule lecture les historiques et l’inventaire. Pour les documents, archives, justificatifs et XML automatiques ou manuels, il indique leur taille et leur empreinte. Les contenus sont lus par lots successifs de 32 fragments au maximum et de 512 Kio au total avant encodage par réponse. Aucun fichier temporaire n’est stocké sur le serveur. Le journal conserve une seule demande et son empreinte de session, absente des copies.

Chaque lot et l’ultime contrôle exigent le même émetteur, le même propriétaire habilité dans le pilote, une session identique et un second facteur vérifié. La demande peut être relue pendant une heure en recette. Le [lecteur](../../../services/billing/export-pages.mjs) contrôle la correspondance des fragments et les empreintes des contenus avant le téléchargement. Un brouillon modifié entre l’inventaire et sa lecture interrompt la préparation. Une page peut être redemandée. Depuis l’interface, le formateur relance un nouvel export en cas de coupure.

| Épreuve | Environnement et portée |
| --- | --- |
| 1 000 pièces, un brouillon et un justificatif de 1 Mio | Essai local complémentaire avec PostgreSQL embarqué sans extension bancaire, collecteur JavaScript, coffre Python et restitution des PDF. Les 65 lots de contenu sont suivis du contrôle final. |
| 120 pièces avec justificatif et deux circuits XML | [Test PostgreSQL](../../../tests/billing/test_export_pages.py) avec relecture d’une plage après perte de réponse et comparaison au dossier complet. |
| Interruption sans fichier partiel | [Tests du collecteur](../../../tests/billing/export-pages.test.mjs) et [parcours Chromium](../../../tests/billing/session_trial.mjs) en cas d’annulation, de veille et de changement de compte. |

Les historiques et l’inventaire initial restent regroupés en mémoire. La taille du fichier final et la mémoire disponible sur téléphone restent à mesurer sur les appareils visés avant une ouverture à de gros volumes.

### Préparer toutes les copies avant restitution · 19 décembre 2026

L’[outil de restitution](../../../services/billing/portable.mjs) vérifie que chaque PDF et chaque courriel simulé peuvent être préparés avant de créer le dossier ou de remettre le premier fichier à un autre outil. Le message indique le rang de la pièce et le point à vérifier, sans imprimer le nom du client ni son adresse. Les PDF figés sont repris tels quels. Pour les anciennes pièces, le rendu est calculé une première fois pour le contrôle puis recréé un document à la fois pour la copie. Le lot JSON reste en mémoire.

Les [essais de restitution](../../../tests/billing/portable_trial.mjs) couvrent le dernier PDF avec un caractère non pris en charge par la police et le dernier courriel sans autorisation exploitable. Ces erreurs laissent le dossier de destination absent et le destinataire sans fichier. Une panne de disque pendant la copie exige toujours une reprise et une vérification du reçu. Ce contrôle ne remplace ni la prise en charge complète des caractères ni la conservation du PDF effectivement remis.

### Continuité des numéros · 19 décembre 2026

Le [coffre de recette](../../../services/billing/fixture_vault.py) et le [lecteur de transfert](../../../services/billing/portable.mjs) vérifient les copies avec inventaire avant le scellement ou la première remise de fichier. Ils rapprochent l’entrée initiale du journal, le préfixe, la largeur du compteur, les numéros et dates des pièces figées puis le dernier numéro et sa date. L’ordre des documents dans le fichier est sans effet. Une lacune, un doublon, une date qui recule ou un brouillon doté d’un numéro suspendent l’opération.

Les pièces émises avant la reprise restent à vérifier auprès de l’ancien logiciel. Les anciens inventaires sans largeur explicite aux deux emplacements utilisent une largeur minimale de un chiffre. Les exports antérieurs sans inventaire restent lisibles avec leurs contrôles d’origine. Ce rapprochement interne complète la comparaison avec un reçu conservé séparément.

### Exercice du 17 décembre 2026

Le [premier essai de restitution](https://github.com/Macor77/clementplane/actions/runs/50007737971) utilise les services de test et deux entreprises fictives. L’export du propriétaire et le lot remis à un autre logiciel ont des usages différents.

- L’export complet peut inclure des coordonnées bancaires, des justificatifs, des brouillons et des historiques. Le coffre de recette vérifie son inventaire avant chiffrement et après restauration. Sa clé, son reçu et la copie doivent être conservés séparément. La copie de la base complète reste nécessaire pour reconstruire le service.
- Le lot de portabilité contient, pour les pièces émises, les instantanés JSON, les PDF reconstitués et les XML disponibles ou les enveloppes de courriel simulées. Il exclut les justificatifs privés et les journaux bruts. Il reste confidentiel. Le PDF régénéré ne prouve pas à lui seul quels octets ont été remis au destinataire.
- Pour chaque export récent, la base fournit un inventaire de contrôle de version 2 qui inclut les dépôts manuels. Les inventaires de version 1 restent lisibles. Il indique l’entreprise, les volumes, les empreintes des fichiers par pièce et les liens entre paiements et annulations. Une permutation de deux XML avec leurs empreintes ou une collection manquante bloque le transfert avant la première copie. Les anciens exports sans cet inventaire restent lisibles avec des contrôles réduits. Un inventaire modifié avec les données ne remplace pas un reçu indépendant.

### Marche à suivre pour une répétition hors ligne

1. Sur un poste de test, prendre uniquement l’export fictif du propriétaire obtenu avec second facteur. Utiliser un emplacement privé distinct pour chaque lot. Sur Windows, contrôler les permissions du dossier séparément.
2. Exécuter la commande de restitution ci-dessous. Conserver les 64 caractères du reçu final sur un autre support de confiance. Après une coupure, utiliser exactement le même export et le même chemin. Un nouveau lot demande un répertoire vide.
3. Copier tout le dossier, y compris le fichier caché `.lot.json` et le manifeste, sur le support de contrôle. Employer la seconde commande avec le reçu conservé séparément. Elle relit les fichiers sans les réécrire. Un écart, une absence ou un fichier inattendu invalide le lot.
4. Si le contrôle échoue, isoler la copie et revenir à la source conservée. Ne jamais fabriquer un nouveau reçu à partir du répertoire suspect. Le reçu compare les empreintes, il ne certifie pas l’identité de l’opérateur.

```sh
node services/billing/portable.mjs export-recette.json UUID-entreprise répertoire-privé
node services/billing/portable.mjs --verify UUID-entreprise répertoire-copié reçu-du-manifeste
```

| Épreuve | Preuve et portée |
| --- | --- |
| Deux entreprises ayant le même numéro et le même identifiant de facture | Le coffre isole les copies. Le reçu de la première ne valide pas celle de la seconde. Deux exports simultanés dans le même dossier ne peuvent y mélanger leurs fichiers. |
| Compte fictif fermé | Les droits du titulaire disparaissent. Un autre représentant, habilité séparément dans la base de test, retrouve les originaux, la numérotation, les mouvements, le justificatif et le litige après authentification renforcée simulée. La procédure humaine d’habilitation reste à définir. |
| Restauration de la base après panne | Restauration sur un second serveur PostgreSQL vierge. Les collections sont rapprochées, y compris l’unique export supplémentaire journalisé après restauration. L’autre entreprise reste isolée. |
| Retrait des accès en cours de session | Le même jeton de recette sert à toutes les requêtes HTTP locales. Après passage en lecture seule, l’export est refusé. Après révocation, l’entreprise disparaît et la seconde reste accessible. Après fermeture du compte, aucun des deux exports ne reste autorisé. |
| Interruption de la purge fictive | Une erreur volontaire avant validation annule à la fois la suppression et le reçu. Après réouverture, la reprise ne produit qu’un reçu. La copie de la seconde entreprise reste gelée et lisible. |
| Contrôle de volume local complémentaire | 1 000 pièces synthétiques simples, soit 3 000 fichiers hors manifeste et identifiant de lot. Le retrait du dernier XML est détecté. La reprise produit le même reçu. Un PDF altéré est refusé. Cet essai ne mesure pas un transfert réseau ni un export SQL de cette taille. |

Le lecteur hors ligne traite encore un export JSON complet en mémoire. Les volumes avec pièces jointes réelles, un support indépendant protégé contre la réécriture, la récupération après perte de clé et le transfert chez un autre prestataire restent à éprouver. Aucun mécanisme de purge en production. Voir les [conditions et la procédure de départ](DONNEES_ET_CONTRATS.md#super-pdp-et-sortie-dune-entreprise).

## Rattachement du propriétaire au prestataire

[Parcours de recette du 17 décembre](https://github.com/Macor77/clementplane/actions/runs/50077649509) sur `c20f451`. Les contrôles de la base isolée et du navigateur couvrent l’annulation, le mauvais SIREN, deux validations simultanées, le changement de session, l’expiration, la perte de réponse après enregistrement et la relecture. Le retrait individuel, la suspension générale et la perte du rôle de propriétaire invalident les liens simulés. Le parcours de facturation reste séparé. Le navigateur a vérifié le panneau à 320, 390, 768 et 1 440 pixels.

Avant un essai avec le fournisseur, reprendre les [conditions du raccordement](DONNEES_ET_CONTRATS.md#rattachement-simulé-du-17-décembre-2026). Les simulations ne prouvent ni le consentement chez le prestataire, ni la validité d’un mandat, ni un transfert externe. Les exemples de régularisation des encaissements et de notifications signées sont encore attendus.

## Point de contrôle du 22 décembre 2026

Les essais de minuit couvrent le basculement du 31 décembre au 1er janvier à Paris. Les mentions d’un brouillon suivent la même date civile que l’émission. Les mentions d’une pièce déjà émise restent déterminées par sa date d’origine.

| Exigence | État et preuve | Environnement et suite |
| --- | --- | --- |
| Échéance, lignes, service, numérotation | Vérifié. Délai nul, vide, date personnalisée, deux onglets, retour à l’édition et numéro définitif dans les tests de l’éditeur | Application construite avec API financière locale et sessions navigateur simulées. Vérifier ensuite l’application installée sur téléphone. |
| Précision de ligne | Vérifié. Facture et avoir, PDF, XML, limite, droits et conservation dans `test_line_notes.py` et le parcours navigateur | Base jetable, contrôles XSD, CEN et règles françaises épinglées du dépôt sur les exemples testés. Pas de conclusion générale de conformité. |
| Serveur et sauvegarde | Vérifié localement et sur [une branche Supabase temporaire](PREPRODUCTION.md). Second facteur, accès par entreprise, révocation, comparaison des PDF et restauration locale des exports hébergés | Reprise ciblée sur une deuxième branche hébergée vérifiée. Installation de recette et reprise des 90 tables vérifiées. Le rejeu natif de l’historique, les services externes et la restauration intégrale du projet restent à éprouver. |
| SUPER PDP | Annuaire public vérifié. Réponses aux scénarios d’encaissement, de rejet et de délégation simulées. [Détail](TRANSMISSION_RECETTE.md#contrôles-de-session-et-de-reprise-du-22-décembre-2026) | Confirmer l’autorisation d’une entreprise et la correction d’un encaissement dans le bac à sable, sans rejouer les dépôts historiques. |
| Courriels | Préparation et inspection locale des destinataires, pièces jointes et relances | Aucune remise à une messagerie externe. Tester la délivrance sur boîtes autorisées isolées. |
| Données et exploitation | Champ libre client ajouté au [registre préparatoire](../../rgpd/REGISTRE_TRAITEMENTS.md). Clauses, finalités, conservation, habilitations, coût et réversibilité à valider avant ouverture | Aucun compte réel sélectionné, aucun traitement financier réel activé. |
| Mise en ligne | En attente de décision | Aucun changement de production. L’activation individuelle des personnes du pilote reste distincte des autorisations de transmission. |

Pour revenir à la version précédente en recette, arrêter le processus de génération et recréer la base jetable avec la version antérieure ou restaurer sa sauvegarde correspondante. Conserver séparément les pièces émises avec des précisions de ligne. Revenir au seul code de rendu précédent ne permettrait pas de reproduire ces précisions.

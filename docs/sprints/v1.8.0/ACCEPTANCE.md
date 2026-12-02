# Matrice de recette du dossier professionnel

## Configuration définitive en mode fermé · 2 décembre 2026

Le contrôle exécuté par Vincent sur le VPS de Marseille a recréé l’API et le worker avec leurs fichiers de production. Supabase a reconnu les deux services. L’image fictive a été analysée puis chiffrée et relue avec la génération `prod-2026-12-02-7aa4d21e`. La route locale de dépôt a répondu HTTP 404 et les envois sont restés désactivés. Ce contrôle précède l’essai de dépôt et de partage avec les comptes fictifs sur cette configuration.

Le 2 décembre, le titulaire du compte administrateur a confirmé la vérification de sa session depuis `/admin/securite` sur la préversion. Une lecture des statuts dans Supabase Auth a retrouvé un facteur TOTP vérifié et zéro facteur TOTP en attente sur ce compte.

Avant le nouvel essai, les deux comptes fictifs du 1er décembre étaient confirmés et déconnectés. Le contrôle a compté zéro pièce, zéro partage actif et zéro message en attente ou ayant fait l’objet d’une tentative d’envoi pour ces deux identités. À 16 h 09 (Paris), le client HTTP privé exécuté sur le VPS a déposé un PDF fictif avec les clés définitives. Le journal PowerShell confirme le refus avant partage, le téléchargement identique par l’OF, puis le refus après révocation. L’empreinte SHA-256 du PDF est `15609ff0ac80a91fe68fa85e822024cae3578455ab396c652eb9632ae7d3be2b`. La clé temporaire de liaison a été retirée. Le dépôt du service en fonctionnement répondait HTTP 404 et les envois étaient désactivés. [Programme exécuté](../../../services/dossier/recette/essai_comptes.py) · [Contrôles automatisés de la révision](https://github.com/Macor77/clementplane/actions/runs/46896782450)

La relecture dans Supabase a retrouvé les téléchargements du formateur et de l’OF, le partage et sa révocation. Il restait zéro pièce, zéro version du PDF, zéro partage actif et zéro session pour les deux comptes. L’invitation fictive était encore en file avec zéro tentative. Elle a été annulée de façon ciblée après vérification de la révocation. La seconde lecture a confirmé son état annulé, zéro tentative et zéro message en attente pour la recette. Le parcours depuis le navigateur sur les domaines définitifs reste à vérifier.

Données fictives uniquement. Chaque niveau de vérification ci-dessous est à lire dans son environnement. Les fichiers de tests sont dans services/dossier/tests, les scénarios Playwright 20 et 21 de tests/e2e/specs et la configuration Quality.

## Connexion du VPS au projet en service · 1er décembre 2026

À 19 h 02 (Paris), les deux empreintes publiques remises par Vincent ont été enregistrées en une transaction. Une relecture a confirmé leur affectation au portail et au worker. Le rôle SQL de service était désactivé. À 19 h 02 min 24 s, les journaux HTTPS de Supabase ont enregistré depuis l’adresse du VPS deux réponses 200, puis deux réponses 401 lorsque le programme a interverti les jetons. L’essai a utilisé les opérations de contrôle. La base contenait encore une seule pièce témoin, zéro partage et zéro message lors de la relecture.

Le [parcours privé formateur et OF](../../../services/dossier/recette/essai_comptes.py) utilise deux comptes de test confirmés dans Auth, le scanner du VPS et le partage avec un organisme fictif dédié. Le programme ouvre un client HTTP local de l’application, vérifie le refus avant partage, compare le PDF téléchargé aux octets déposés, révoque le partage puis vérifie un nouveau refus. Il supprime sa pièce et ferme les deux sessions. Le 1er décembre à 22 h 51 (Paris), le parcours a réussi sur le VPS PulseHeberg avec le projet Supabase en service et le validateur de l’hôte. Après la coupure de la première connexion SSH, les deux comptes ont permis de reprendre le même essai. L’OF fictif a reçu un refus HTTP 404 avant le partage, a téléchargé le PDF à l’identique, puis a de nouveau reçu HTTP 404 après révocation. L’empreinte SHA-256 affichée sur le poste de Vincent était `938664b25a94bfa3e653ebfa14e238831942271425e3ad2745f575ffe2c7c2a0`.

Supabase a enregistré le téléchargement du propriétaire, le partage et le téléchargement de l’OF à 22 h 51 min 26 s, puis la révocation une seconde plus tard. Le contrôle final a retrouvé zéro pièce et zéro partage actif pour ce formateur et zéro session pour les deux comptes. L’unique invitation de cet essai a été annulée avec zéro tentative d’envoi. Le test a utilisé le client HTTP local de l’application sur le VPS. La vérification finale du site public relève de la mise en production.

La [suite Quality de la candidate](https://github.com/Macor77/clementplane/actions/runs/46752150234) a réussi après la mise à jour de la dépendance transitive `ws` vers la version 8.23.1. L’audit npm des dépendances de production a relevé zéro alerte. L’audit complet comptait neuf alertes modérées sur les outils de développement.

## Raccordement privé par les opérations du dossier · 1er décembre 2026

Treize scénarios ont réussi sur PostgreSQL et PostgREST isolés, avec des pièces et des identités fictives. Le parcours couvre l’accord préalable, le dépôt, le remplacement, les rappels, le téléchargement par l’OF, le lien et le code invité ainsi que les refus après expiration ou révocation. Une révocation déclenchée pendant la préparation du téléchargement a également empêché la remise des octets et l’inscription d’un téléchargement réussi. Les essais ont vérifié deux dépôts concurrents de plus de 4 Mio, la reprise après indisponibilité du scanner et l’utilisation d’invitations émises avec l’ancien raccordement. Les courriels étaient interceptés. [Scénarios reproductibles](../../../services/dossier/tests/private_gateway.py)

Le portail et le worker utilisent des jetons techniques distincts. Les essais couvrent un jeton échangé entre services, une autorisation retirée, un jeton utilisateur invalide, une session terminée et l’exigence du second facteur pour un administrateur. Le parcours de l’OF dans Chromium est aussi exécuté par la CI sur une base et un service Auth éphémères. Le résultat du raccordement depuis le VPS et de l’essai sur le projet hébergé figure dans la section précédente. [Procédure d’essai privé](OPERATIONS.md#raccordement-retenu-pour-la-recette-privée)

## Sauvegarde dédiée et récupération hors ligne · 1er décembre 2026

En recette locale sur PostgreSQL 16.2, le formateur fictif a déposé puis remplacé un PDF. Le service d’export a lu les documents via PostgREST 14.1 et produit une archive age. Le test a refusé la lecture avant inscription du jeton et après sa révocation. Sur un poste de récupération simulé sans connexion à la base, les deux versions extraites avaient la même empreinte SHA-256 que les originaux. La sélection d’un autre propriétaire, une archive tronquée et l’écrasement d’un fichier existant ont été refusés. Une modification concurrente du document pendant un nouvel export a laissé intacts l’archive valide et son indicateur de succès. Le remplacement a nécessité plusieurs fragments de lecture. Le test vérifie aussi la rotation à sept jours et le format du témoin à remettre au vérificateur indépendant. [Essai reproductible](../../../services/dossier/tests/document_backup.py)

**Récupération vérifiée sur le poste de Vincent depuis la première sauvegarde réelle.** Le VPS PulseHeberg a produit `dossier-20261201T150409Z-3bcd0c0fad2d.age` le 1er décembre à 16 h 04 min 09 s (Paris). La capture montre le transfert complet des 2 950 octets depuis le VPS. Après déchiffrement avec la clé de récupération locale puis avec la clé du PDF fictif, le vérificateur a retrouvé les 1 474 octets de l’original, SHA-256 `d5ad6e4035c90172963099133ab3f5756d76d2a83048de6d068dacddb6bd9194`. Le minuteur quotidien est actif. Sa prochaine échéance affichée était le 2 décembre à 03 h 15 (Paris). Cette preuve porte sur l’export dédié. Le point physique Supabase du 30 novembre reste non testé. [Procédure](OPERATIONS.md#sauvegarde-dédiée-des-pièces-et-récupération-hors-ligne)

## Raccordement du site principal et de la page invitée · 30 novembre 2026

En environnement isolé, le parcours formateur et OF s’est terminé sur deux comptes fictifs dans Chromium. Un second essai a traversé la configuration Nginx prévue pour le raccordement. Depuis l’origine du site et avec les identités simulées de la recette, l’API a accepté le dépôt d’un PDF de 85 pages. L’OF a retrouvé le partage, téléchargé le fichier identique octet par octet, puis reçu un refus après révocation. Le lien de l’OF pointait vers le site principal. Sur l’entrée réservée aux invités, Chromium a ouvert le lien à code sur le domaine dédié et vérifié le téléchargement puis la révocation. Les messages étaient interceptés en mémoire. [Exécution de la révision e82b4ba](https://github.com/Macor77/clementplane/actions/runs/46429028393/job/141883502158)

## Qualification privée sur PulseHeberg à Marseille · 30 novembre 2026

Vincent a exécuté le script sur le VPS Debian 13 `clementplane-dossiers`. Le script a vérifié la cible. Le journal se termine par `VALIDÉ PULSEHEBERG`. Le validateur et ClamAV ont traité les pièces fictives du [code testé](https://github.com/Macor77/clementplane/tree/39bcf7e3ec4019b1ee8527067f59a6670f143d4f), avec une base PostgreSQL temporaire.

| Essai | Résultat |
|---|---|
| Téléchargement et révocation | L’organisme a reçu le PDF à l’identique. Après révocation, une nouvelle demande a reçu HTTP 404. |
| Antivirus | ClamAV a détecté le fichier témoin EICAR. L’API a refusé le dépôt avant son enregistrement. |
| Restauration | Après restauration avec la clé témoin, le PDF était identique et le partage révoqué restait inaccessible. |
| Dépôts simultanés | Les deux PDF de 4 500 526 octets chacun ont été téléchargés à l’identique. Les deux requêtes ont coïncidé pendant 1,24 s avec le rechargement de ClamAV, qui a duré 11,8 s. |
| Mémoire du VPS | 6 768 Mio disponibles sur 8 336 Mio au départ. Pic échantillonné de 34,4 %, minimum disponible de 5 467 Mio et hausse maximale du swap de 0 Mio. |

La [vérification automatisée du 30 novembre](https://github.com/Macor77/clementplane/actions/runs/46399395784) a réussi sur la révision `3a3a575`. Dans Chromium, la page invitée a ouvert le dossier avec le code issu du service d’envoi, téléchargé le PDF à l’identique et reçu HTTP 404 après la révocation. Cet essai utilisait HTTPS en boucle locale, une base temporaire et des courriels interceptés en mémoire.

Vincent a ensuite exécuté la recette HTTPS depuis le VPS sur `https://dossiers.clementplane.fr`. Le client a validé le certificat public. Le service d’envoi a préparé l’invitation et le code pour un destinataire fictif. Le test a utilisé ce code, obtenu un aperçu JPEG et vérifié l’empreinte SHA-256 du PDF téléchargé. Après révocation, une nouvelle demande de téléchargement a reçu HTTP 404. Le script a fermé la recette et indiqué qu’aucun courriel réel n’avait été envoyé.

Lors d’un second essai depuis PulseHeberg, le service d’envoi a transmis à Brevo une invitation et un code pour un dossier fictif. Brevo a accepté chacun des deux envois. La boîte Gmail professionnelle autorisée a reçu les deux messages en boîte de réception le 30 novembre à 12 h 30 min 12 s (heure de Paris). Leurs objets étaient « Invitation à consulter un dossier professionnel » et « Votre code Clementplane », tous deux envoyés par `contact@clementplane.fr`. Le script a fermé la recette et supprimé ses conteneurs et son réseau. La clé temporaire « Test PulseHeberg » a ensuite été vérifiée à l’état désactivé dans Brevo.

Le [contrôle de reprise et de supervision du 30 novembre](https://github.com/Macor77/clementplane/actions/runs/46411438242/job/141823087819) a exécuté les essais suivants dans un conteneur isolé du réseau extérieur.

| Contrôle | Résultat observé |
|---|---|
| Sauvegarde physique PostgreSQL 17 | Une base fictive contenant deux PDF et des partages actifs a été copiée avec `pg_basebackup`. `pg_verifybackup` a vérifié le manifeste SHA-256 et les fichiers. Une seconde instance a démarré à partir de cette copie. |
| Droits et suppressions intervenus après la sauvegarde | Le test a réappliqué une suppression connue, invalidé les partages, sessions et codes restaurés, puis vidé la file d’envoi sur la copie. Le propriétaire a retrouvé le PDF conservé à l’identique avec sa clé témoin. La pièce supprimée, l’accès de l’OF, l’ancienne session invitée et la demande de code sur l’ancienne invitation ont reçu HTTP 404. Le service d’envoi n’avait aucun message à traiter. |
| Alertes mémoire Monit | Le profil a passé la validation de syntaxe TLS et lu la mémoire de l’hôte de test. Avec un compteur témoin, un relais SMTP local a reçu les alertes aux seuils de 70 et 90, puis les deux messages de retour sous les seuils. Aucun doublon observé pendant les périodes de stabilité contrôlées. |

Sur le VPS PulseHeberg, Monit 5.34.3 a validé sa configuration, puis systemd a confirmé le service actif et activé au démarrage. Le script a envoyé le message « Clementplane - PulseHeberg - test alerte RAM » par le relais SMTP configuré. Gmail l’a reçu en boîte de réception le 30 novembre 2026 à 13 h 18 min 29 s (heure de Paris). Cet envoi vérifie le relais sans provoquer de surcharge. Le déclenchement aux seuils et le retour sous les seuils ont été exercés par le test isolé ci-dessus.

Le 30 novembre, avant l’application des migrations, une relecture du projet Supabase en service (PostgreSQL 17.6) a confirmé l’absence du schéma documentaire, du rôle `dossier_runtime` et des trois migrations de la candidate. Le tableau de bord affichait sept sauvegardes physiques du 23 au 29 novembre, la dernière le 29 à 23 h 39 min 12 s (heure de Paris). Ces points précèdent le dépôt d’un dossier témoin.

Une répétition locale a repris les types des colonnes nécessaires au dossier et les valeurs des trois énumérations d’organisation relevées dans le catalogue, avec des comptes et des pièces fictifs. Les trois migrations se sont appliquées. Après sauvegarde puis ouverture de la copie dans une seconde base PGlite, les reçus d’inscription et le reçu d’accord pour la version acceptée étaient identiques. Aucun reçu n’existait pour la nouvelle empreinte témoin. Les droits de lecture des pièces ont été contrôlés pour les quatre rôles `anon`, `authenticated`, `service_role` et `dossier_runtime`.

Dans cette même répétition, deux versions d’un PDF ont été chiffrées avec deux générations de clés fictives en utilisant le module de l’application. Après restauration, les deux versions étaient identiques octet par octet aux originaux et la version courante était correctement désignée. La génération la plus récente à elle seule ne permettait pas de relire la version historique. La [vérification automatisée de PostgreSQL 17](https://github.com/Macor77/clementplane/actions/runs/46417819314/job/141844910761) couvre séparément la restauration physique, les suppressions et la révocation des partages.

### Préparation du témoin dans la base en service

Le 30 novembre à 14 h 02 min 47 s (heure de Paris), un PDF d’une page produit pour le test a été inséré directement en base sous forme chiffrée avec le module de chiffrement de la candidate. Son propriétaire technique est bloqué à la connexion. Il n’a ni adresse e-mail, ni identité de connexion, ni session, ni adhésion à un organisme, ni profil formateur. Le relevé après insertion comptait un document, une version, zéro partage, zéro courriel en file et zéro reçu d’accord documentaire. Le déclencheur qui enregistre les acceptations à l’inscription était actif. Les dix tables documentaires avaient la sécurité au niveau des lignes activée. Les rôles API publics ne disposaient pas du droit d’usage du schéma.

À 14 h 03, l’enveloppe de 1 502 octets a été relue depuis Supabase et déchiffrée hors ligne. Les 1 474 octets du PDF correspondaient à l’original (SHA-256 `d5ad6e4035c90172963099133ab3f5756d76d2a83048de6d068dacddb6bd9194`). Le fichier est entièrement fictif. Ce contrôle porte sur le stockage et la relecture dans la base source. [Procédure de vérification](OPERATIONS.md)

À 14 h 09 (heure de Paris), une lecture cohérente de la production a servi à enregistrer une copie logique limitée au document fictif et à sa version chiffrée. Ces deux enregistrements ont été importés dans une base locale PGlite vierge avec le schéma de la candidate et le propriétaire fictif. Après fermeture et réouverture de cette base sur disque, la version restaurée a été relue puis déchiffrée avec la clé témoin conservée séparément. Les 1 474 octets ont donné la même empreinte SHA-256 que l’original. Une copie dont un octet avait été modifié a été rejetée. Le contrôle retrouvait zéro partage et zéro message en file.

La restauration du témoin depuis une sauvegarde gérée par Supabase reste à vérifier. Lors du contrôle du 30 novembre, le dernier point achevé dans le tableau de bord datait du 29 novembre à 23 h 39 min 12 s (heure de Paris), avant le dépôt. L’option de restauration à une heure précise était désactivée.

## Résultats sur le VPS FirstHeberg · 30 novembre 2026

Vincent a exécuté le contrôle privé sur `vps-103849`. Le journal PowerShell confirme le nom de la machine, la réussite des deux tests et le code de sortie 0. Le programme de qualification et les pièces fictives correspondent à la [révision testée](https://github.com/Macor77/clementplane/tree/f182fcdcac77be89cfe1a92ed382ac3779ae9e96).

| Contrôle | Résultat observé |
|---|---|
| Restauration sur le VPS | Le formateur a téléchargé le PDF à l’identique après restauration de la base de test avec la copie indépendante de la clé témoin. L’accès de l’organisme précédemment révoqué est resté refusé. |
| Deux dépôts simultanés | Les deux PDF de 4 500 526 octets chacun ont été téléchargés à l’identique. Les deux requêtes et le rechargement des signatures ClamAV se sont chevauchés pendant 3,97 s. Le rechargement a duré 25,7 s. |
| Mémoire | Au départ, 5 565 Mio disponibles sur 7 947 Mio. Pic d’utilisation échantillonné de 37,0 %, minimum disponible de 5 008 Mio et hausse maximale de la mémoire d’échange de 0 Mio. |

Ces mesures couvrent deux dépôts concurrents avec la configuration testée. La restauration depuis une sauvegarde de la configuration finale et le parcours sous accès restreint avec une pièce fictive restent à vérifier avant l’ouverture.

## Qualification mémoire et restauration · 26 novembre 2026

La recette PostgreSQL restaure une sauvegarde dans une autre base isolée. Elle vérifie par l’API que le propriétaire retrouve le PDF avec la copie séparée de la clé fictive et que l’organisme dont le partage a été révoqué reçoit toujours un refus. Un autre scénario charge simultanément deux PDF fictifs de plus de 4 Mio et compare les deux téléchargements aux originaux.

Sur le VPS de recette, le programme `services/dossier/tests/vps_qualification.py` utilise le validateur et le démon ClamAV du projet Docker `clementplane-antivirus`. Il crée un conteneur de test sans réseau avec PostgreSQL temporaire. Il échantillonne la mémoire de l’hôte toutes les 200 ms, mesure le chevauchement des deux requêtes avec le rechargement attesté dans le journal du démon, teste un dépôt après rechargement et contrôle les compteurs d’arrêt mémoire. Les envois de courriel de la recette sont désactivés. Le résultat obtenu sur cet hôte figure dans le relevé du 30 novembre ci-dessus. La restauration d’une sauvegarde de recette sur le VPS reste distincte d’une restauration depuis la sauvegarde de la configuration finale.

## Reprise d’un dépôt et écritures simultanées · 26 novembre 2026

Sur mobile et sur ordinateur, le scénario Chromium simule une coupure après l’enregistrement. Il contrôle la reprise avec le même fichier, les mêmes paramètres et une seule pièce affichée. Un second scénario distingue le refus explicite, qui laisse corriger le fichier, et la confirmation incomplète, qui permet de relire le dossier sans envoyer de nouveau fichier.

Sur PostgreSQL temporaire, trois scénarios synchronisent deux dépôts après la validation des pièces fictives. Ils contrôlent le double envoi du même dépôt, deux remplacements concurrents de la même version et deux dépôts pour la dernière place du dossier. Le cas de remplacement vérifie les octets téléchargés par l’organisme, l’historique du formateur et l’unique notification en file. Le transport e-mail est désactivé. La mesure de la mémoire pendant le rechargement des signatures antivirus sur le VPS reste un contrôle distinct.

## Suivi individuel de l’invitation Brevo · 21 novembre 2026

Une seule invitation fictive a été construite et envoyée par le code de la candidate, en mode test, avec un partage temporaire isolé et un seul destinataire. Le worker a transmis `contactPixelTrackingConsent: false`. Brevo a accepté l’envoi à 17 h 38 min 14 s et a enregistré la livraison deux secondes plus tard. Gmail a reçu le message portant le même identifiant. Toutes les heures sont celles de Paris.

Le message reçu contenait un pixel distant de 1 × 1 pixel et un lien direct vers Clementplane. À 17 h 39 min 06 s, le chargement contrôlé du pixel a renvoyé une image GIF (HTTP 200). À 17 h 39 min 15 s, le lien de l’invitation a abouti au site Clementplane (HTTP 200), après une redirection de Clementplane vers son domaine avec `www`. Cette vérification porte sur la messagerie. Le partage fictif ne donnait accès à aucune pièce réelle.

Au contrôle de 17 h 44, le journal transactionnel filtré sur l’identifiant du message et l’adresse contenait uniquement la demande d’envoi et la livraison. L’historique individuel du contact montrait également ces deux événements pour cette invitation. Aucune ouverture ni aucun clic nominatif constaté pendant l’observation. La présence du pixel reste compatible avec des statistiques agrégées. La clé API temporaire a été désactivée à la fin de l’essai. [Fonctionnement du consentement par destinataire](https://developers.brevo.com/changelog/2026/7/21)

## Partage et révocation sur le VPS FirstHeberg · 21 novembre 2026

Vincent a exécuté sur le VPS le scénario Chromium de la candidate `92f17bf` avec deux comptes fictifs et le validateur antivirus de l’hôte. Le contrôle préalable du validateur a accepté l’image PNG témoin. Le scénario a ensuite vérifié les étapes suivantes.

1. Le gestionnaire de l’organisme s’est connecté et a trouvé sa boîte de réception vide.
2. Le formateur a déposé la pièce, téléchargé sa version de référence et accordé l’accès à l’organisme. Le téléchargement de l’organisme contenait les mêmes octets.
3. Le formateur a révoqué le partage. Depuis l’onglet déjà ouvert de l’organisme, une nouvelle demande de téléchargement a reçu HTTP 404. Après actualisation, la boîte de réception était vide.

Le journal PowerShell transmis par Vincent indique un scénario réussi en 9,9 s (11,9 s pour l’exécution Playwright), puis l’arrêt et la suppression de l’environnement temporaire. La vérification finale du script a confirmé un partage révoqué en base et zéro message en cours d’envoi ou accepté. Les comptes, la base et les clés étaient propres à cet essai isolé.

## Essais de confidentialité et de reprise du 21 novembre 2026

Le contrôle du code d’envoi a construit une invitation fictive avec les fonctions normales `worker.message` et `worker.deliver`. À la frontière HTTP, la demande contenait un seul destinataire, le texte de l’invitation, un identifiant de dédoublonnage et `contactPixelTrackingConsent: false`. Le transport était simulé. Brevo précise qu’avec le réglage par contact actif, une ouverture peut être comptabilisée anonymement. Pour examiner le comportement effectif du compte, il faut rapprocher l’invitation réellement reçue et les événements individuels que Brevo lui associe après une interaction contrôlée. [Description du champ dans l’API Brevo](https://developers.brevo.com/changelog/2026/7/21)

- **Brevo.** Choix relus sur le compte Clementplane : consentement par contact activé, suivi si consentement inconnu désactivé. Le filtre de la fiche de la boîte utilisée pour le test a confirmé que son consentement était non renseigné. Le test unitaire du worker vérifie son champ destinataire `contactPixelTrackingConsent: false`. Le message d’essai envoyé depuis l’éditeur Brevo a été reçu à 12 h 38 min 05 s, heure de Paris. L’HTML soumis comportait un lien vers l’accueil public, sans image. Le MIME reçu contenait une image distante et un lien réécrit sur le domaine de suivi. Aucune ressource n’a été appelée lors de cette inspection. L’éditeur ne permet pas de fournir le champ par destinataire du worker. Le comportement de l’invitation du dossier après le changement demande une vérification distincte.
- **Récupération des premières clés de production.** Le 21 novembre, la capture transmise par Vincent montre la vérification réussie sur son ordinateur de l’archive `Clementplane-cles-prod-2026-11-21-e864a481.asc` récupérée depuis Dropbox. Le témoin a été déchiffré et sa signature HMAC validée. Le SHA-256 affiché correspond à la [référence de l’archive](OPERATIONS.md). Ce contrôle porte sur le premier jeu de clés destiné à la production.
- **Récupération depuis Dropbox.** L’archive fictive OpenPGP de 537 octets a été déposée dans le Dropbox professionnel, puis relue par son identifiant de fichier. Les deux SHA-256 de l’archive valent `4154c480debbc79e8fddabf373798d720190bc3ef184b0059d12a1d0dffde90e`. Deux générations de clés AES et une clé HMAC fictives ont été extraites avec la phrase indépendante. Pour chaque génération, le déchiffrement applicatif a rendu le même SHA-256 que le PDF original. La mauvaise phrase a échoué. La phrase de recette et les clés en clair ne figurent pas dans l’archive publique du code. Aucune clé de production n’a été créée par l’essai.

## Sauvegarde, accès OF et messagerie · 21 novembre 2026

| Contrôle | Résultat observé |
|---|---|
| Sauvegardes distantes | Le tableau de bord du projet Supabase Clementplane liste sept sauvegardes physiques du 14 au 20 novembre inclus. La dernière est datée du 20 novembre à 23 h 39 min 20 s, heure de Paris. Elle précède la migration documentaire. |
| Formateur et OF connecté | Deux utilisateurs fictifs distincts ont ouvert une session par mot de passe auprès de Supabase Auth 2.197.0 sur une instance isolée. L’API de la candidate a reçu le PDF du formateur. La boîte de l’OF était vide avant partage. Après partage, l’OF a téléchargé le fichier à l’identique. Après révocation, la boîte était vide et la même demande de téléchargement dans la même session a reçu HTTP 404. Le parseur PDF était réel. Le transport antivirus a été remplacé pour cet essai. Voir plus bas le contrôle ClamAV réalisé sur le VPS. |
| Restauration | Un export complet de la base fictive PostgreSQL a été restauré dans une deuxième base. La pièce y était chiffrée. Le déchiffrement a échoué en l’absence de la clé requise. La clé de test récupérée dans un fichier distinct a permis de restituer le PDF avec la même empreinte SHA-256. Le partage restauré était toujours révoqué. Le contrôle indépendant du premier jeu de clés de production est consigné ci-dessus. La vérification finale reste à réaliser sur la configuration de production. |
| Alerte mémoire | Le 21 novembre, Monit 5.34.3 a été installé depuis le dépôt Debian sur le VPS FirstHeberg. La configuration Debian initiale est conservée dans `/etc/monit/monitrc.avant-clementplane`. Le profil de la branche a passé le contrôle de syntaxe. Après rechargement, systemd indiquait `active` et `enabled`. Monit affichait un cycle de 60 secondes, un seuil de 70 % sur cinq cycles et un seuil de 90 % dès le relevé. Le VPS a négocié TLS 1.3 avec `smtp-relay.brevo.com:465`, certificat vérifié, et reçu la bannière SMTP 220. L’opérateur a exécuté la procédure avec la clé SMTP dédiée. Le 21 novembre 2026 à 12 h 20 min 55 s, heure de Paris, Gmail a reçu un seul message « Clementplane - Test alerte RAM du VPS » de contact@clementplane.fr, pour la seule boîte de l’opérateur. Un processus Monit ponctuel utilisait un seuil de test supérieur à 0 %. Il a mesuré 20,6 % de mémoire utilisée. Les seuils permanents sont restés à 70 % et 90 %. |
| Messagerie Brevo | Dans le compte Clementplane, la conservation des journaux transactionnels est réglée sur un mois et celle des aperçus des nouveaux messages est désactivée. L’invitation reçue contenait des images de suivi. Au moment du contrôle, le consentement par contact était désactivé. Le worker de la candidate transmet désormais `contactPixelTrackingConsent: false` pour chaque destinataire. Son effet sur l’e-mail reçu dépend du réglage du compte et reste à vérifier. [Fonctionnement du consentement par contact](https://help.brevo.com/hc/fr/articles/37113920427922) |

## Envoi automatique depuis FirstHeberg · 21 novembre 2026

Un navigateur externe a ouvert la page invitée en HTTPS sur le VPS de Valenciennes. Sans lien nominatif, la page invitait à ouvrir l’e-mail et n’affichait aucune pièce. Le worker de l’instance isolée a envoyé une invitation pour l’unique PDF fictif. La file indiquait `invite accepted 1`. La boîte Gmail autorisée a reçu ce message à 10 h 15, heure de Paris, avec un seul destinataire et sans copie.

À 10 h 24, le téléphone en 5G a affiché un délai de connexion dépassé. Le nom du VPS publiait une adresse IPv6 et Nginx écoutait uniquement en IPv4. Après ajout de l’adresse IPv6 publiée et rechargement de Nginx, deux requêtes HTTPS depuis le VPS ont obtenu HTTP 200, l’une en IPv6 et l’autre en IPv4. Le conteneur a conservé sa limite initiale d’une heure.

Le destinataire a rouvert la même invitation sur son téléphone. Gmail a reçu le seul code à 10 h 28. Le journal du VPS a enregistré une consultation à 10 h 29 et un téléchargement à 10 h 30. Le destinataire a confirmé que le PDF était lisible et téléchargé. Les deux envois ont été acceptés. Le partage a ensuite été révoqué et la base de recette a renvoyé zéro session. La clé temporaire était marquée désactivée dans Brevo et sa copie a été retirée du VPS. Le contrôle local ne montrait plus d’écoute sur le port 443. Les services de cette recette ont été arrêtés.

## Préparation du partage sur FirstHeberg · 21 novembre 2026

La page invitée a été compilée sur le VPS de Valenciennes. L’API de l’essai utilise le port 18260 de la boucle locale et sa propre base PostgreSQL temporaire. Le service de préparation a fait contrôler un PDF fictif par le validateur et ClamAV avant de le chiffrer et de créer un seul partage. La file a ensuite indiqué une invitation en attente. Le worker d’envoi était arrêté et aucune demande de code n’avait été effectuée.

Le certificat public émis par Let’s Encrypt correspond au nom DNS du VPS. Après son obtention, le service de certification a été arrêté et le port 443 n’avait plus de service en écoute. À ce stade, il reste à ouvrir temporairement la page invitée, à configurer la clé de messagerie restreinte et à vérifier depuis un appareil externe la remise de l’invitation, du code et du document.

## Partage invité en HTTPS sur mobile simulé · 20 novembre 2026

Chromium a ouvert l’invitation sur un écran de 390 px via Nginx 1.26.3 et l’API documentaire. Le test utilisait un certificat local approuvé pour cette exécution, PostgreSQL temporaire et deux pièces fictives. Le worker a composé l’invitation et le code. Un collecteur local a reçu les messages à la place de Brevo. Le navigateur a affiché la seule pièce partagée et téléchargé un PDF dont l’empreinte SHA-256 correspond à l’original. Après révocation par le propriétaire, un second téléchargement depuis la même page a reçu une réponse 404.

La page et les requêtes du parcours sont restées sur une seule origine. Les requêtes vers le dépôt, le dossier du propriétaire et le service worker ont reçu 404. La limite de taille, le refus d’une origine étrangère, la réponse de pré-vérification CORS et les en-têtes de cache ont été contrôlés. Cet essai a utilisé la boucle locale. La vérification suivante porte sur un certificat public et la réception de l’invitation et du code envoyés automatiquement depuis FirstHeberg.

## Réception réelle du partage invité · 20 novembre 2026

L’opérateur a autorisé un envoi de test par Brevo à sa seule boîte. Le worker d’une base de recette temporaire a composé l’invitation et le code pour une pièce fictive. L’envoi a utilisé la fonction de test du compte Brevo de Clementplane. Brevo a marqué les deux messages livrés. Gmail les a reçus dans la boîte de réception à 16 h 57 et 17 h 00, heure de Paris.

Le lien extrait du premier message a permis de demander le code au service privé. Le code extrait du second a ouvert la session invitée. L’API a listé une seule des deux pièces présentes et rendu un PDF identique à celui déposé. Après révocation, une nouvelle demande de téléchargement a renvoyé 404. L’instance a été arrêtée. Le lien fonctionnait sur la boucle locale de recette. L’envoi automatique par le worker du VPS et le parcours HTTPS depuis un appareil externe restent à vérifier.

## Préparation du partage invité et de la mise en service · 20 novembre 2026

- Le test `test_guest_follows_mailed_invitation_and_code` a suivi le lien et le code issus du contenu réellement composé par le worker. Le transport HTTP vers Brevo a été remplacé par un collecteur local. Une seule invitation et un seul code ont été présentés pour l’adresse fictive autorisée. Le partage vers une deuxième adresse est resté en attente. Le bénéficiaire a téléchargé la seule pièce sélectionnée, dont les octets ont été comparés à l’original. La révocation a immédiatement coupé son accès. Aucun courriel n’a quitté le test.
- Expéditeur historique vérifié dans Gmail sur un courriel Clementplane du 4 septembre 2026. Les résultats d’authentification consignés par Gmail indiquent SPF, DKIM et DMARC réussis. La réception d’une invitation et de son code par le nouveau service documentaire reste à vérifier avec la boîte autorisée. Le réglage des aperçus et de la conservation Brevo reste à contrôler dans le compte.
- L’espace client FirstHeberg indique un VPS en ligne à Valenciennes 1 et aucune sauvegarde disponible pour cette machine. Il indique aussi que son service SMTP exige la certification du compte. La portée de cette restriction sur le relais externe au port 465 reste à tester. Le worker documentaire utilise l’API HTTPS de Brevo. Les alertes mémoire utilisent SMTP.
- Le contrôle en lecture seule de la base Supabase de production à 16 h 35 (Paris) confirme l’absence du schéma documentaire. La sauvegarde distante de la base et celle des clés conservées séparément doivent être attestées avant ouverture. La liste des sauvegardes Supabase demande une connexion au tableau de bord.

## Parcours navigateur du 20 novembre 2026 à 16 h 03, heure de Paris

Deux scénarios Playwright ont réussi en 5,3 secondes avec Chromium 149 sur la candidate `654b7e2`. La recette a utilisé une instance Supabase Auth 2.197.0 auto-hébergée temporaire, PostgREST 14.18, PostgreSQL 16.2 et l’API documentaire de la branche. ClamAV 1.5.5 a chargé la base officielle 28188 du 19 novembre. La page de connexion a obtenu les sessions par mot de passe auprès de Supabase Auth. Aucun jeton de session ni aucune réponse d’API n’a été injecté dans le navigateur.

| Parcours | Observation |
|---|---|
| Formateur propriétaire | Depuis la page du dossier, redirection vers la connexion puis retour au dossier. Dépôt d’un PNG fictif de 4 × 4 pixels, état privé après actualisation, aperçu décodé aux dimensions attendues, téléchargement au nom du document avec en-tête PNG et dimensions vérifiés. Dans un nouveau navigateur isolé, la pièce est réapparue après une nouvelle connexion. |
| Second formateur | Connexion indépendante dans un autre contexte du navigateur. Le dossier affichait l’état vide et la pièce du premier formateur était absente. |
| Formateur également administrateur de la plateforme | Dossier bloqué après le mot de passe. Enregistrement du facteur TOTP depuis l’écran de Clementplane, validation du code et accès au dossier après actualisation. PostgreSQL a confirmé un facteur vérifié et une session de niveau AAL2. |

Le contrôle final en base a compté trois utilisateurs distincts avec session, une pièce, une version et zéro entrée dans la file de courriels. La base utilisait les migrations Auth et la migration documentaire de la branche, avec les tables de profils et de rattachements nécessaires à ces parcours. Les services de recette communiquaient par boucle locale. La liaison sur le VPS par sockets Unix a été vérifiée séparément à 15 h 42. Le projet Supabase Cloud de production et le VPS n’ont reçu aucun compte ni document de cette recette. [Capture du dossier du propriétaire](assets/dossier-recette-connectee.webp)

### Rejouer le parcours connecté

Utiliser une préproduction isolée avec trois identités fictives de formateur. Le deuxième dossier doit être vide et le troisième compte doit également être administrateur de plateforme, avec un facteur TOTP encore à inscrire. Compiler la candidate avec `VITE_DOSSIER_ENABLED=true`, l’URL de cette API documentaire et les paramètres publics de cette instance Supabase. Servir le frontend sur `http://127.0.0.1:4173` et désactiver l’envoi de courriels.

Fournir `DOSSIER_BROWSER_FIXTURE=1` et les variables `DOSSIER_TEST_OWNER_EMAIL`, `DOSSIER_TEST_OWNER_PASSWORD`, avec les mêmes suffixes pour `DOSSIER_TEST_OTHER` et `DOSSIER_TEST_ADMIN`. Exécuter `npx playwright test 21-professional-dossier-connected --retries=0` puis détruire l’instance et ses comptes de recette. Les traces et vidéos sont désactivées pour ce scénario.

### Partage vers un organisme connecté

Le 21 novembre, le scénario Chromium a réussi sur la candidate `92f17bf` dans un environnement GitHub Actions isolé. Un gestionnaire OF authentifié a vu une boîte vide, puis téléchargé les mêmes octets PNG que le propriétaire après le partage. Le propriétaire a révoqué cet accès. Dans l’onglet OF déjà ouvert, une nouvelle tentative a reçu HTTP 404, l’interface a affiché l’erreur et la boîte était vide après actualisation. Le contrôle en base a confirmé un partage révoqué et zéro envoi accepté ou en cours. Le parseur de fichier était réel ; l’antivirus de FirstHeberg relève de la recette hébergée distincte. [Exécution du parcours dans Chromium](https://github.com/Macor77/clementplane/actions/runs/44901114884/job/136837017553)

Depuis un checkout de recette, avec Docker Compose, les dépendances de développement du projet, Chromium Playwright et les dépendances Python du dossier, exécuter `python services/dossier/tests/organization_browser.py`. Le script crée puis retire un projet Compose dédié sur la boucle locale. GoTrue, PostgREST, PostgreSQL et l’API réelle servent deux comptes fictifs. Le navigateur passe par les écrans de connexion, de dépôt, de partage, de gestion du dossier reçu et de révocation. Le téléchargement doit être identique à celui du propriétaire puis retourner 404 depuis l’onglet OF déjà ouvert. Aucun worker e-mail ne démarre. En CI, le parseur de fichier fonctionne avec un adaptateur local. Sur une machine qui donne accès à la socket privée du validateur, définir `DOSSIER_SCANNER_SOCKET` pour utiliser la chaîne de scan de cette machine. Le schéma synthétique fournit les profils et rattachements indispensables au parcours.

## Recette hébergée du 20 novembre 2026

Hôte français de 8 Go, code applicatif `e522efe94be9484776250a7649e42ebb357c1626`. L’API locale a transmis une image PNG fictive au validateur et reçu un PNG de 78 octets. Le validateur et ClamAV communiquent par sockets Unix. À 15 h 42, heure de Paris, le service de dépôt fermé répondait HTTP 404 et l’API écoutait uniquement sur la boucle locale.

| Environnement | Résultat observé |
|---|---|
| Moteur permanent, signatures officielles | Dix scénarios réussis. Le fichier EICAR a été identifié par ClamAV et son dépôt refusé avant enregistrement. Les PDF, JPEG et PNG sains ont été acceptés. Les tests de panne ont retourné 503 et conservé la version précédente. Deux tentatives identiques après reprise ont produit une seule nouvelle version. |
| Deuxième moteur éphémère sur le même hôte | Onze scénarios réussis en 23,928 s. Une copie des bases officielles, enrichie d’une signature de laboratoire, a également permis de refuser un PNG valide et marqué. Les volumes et les services de ce test ont été supprimés. |
| Dépendances métier | Les scénarios appellent les routes FastAPI avec un PostgreSQL temporaire et des identités fictives. L’authentification distante est simulée et l’envoi d’e-mails est désactivé. Le parcours depuis le navigateur a ensuite été vérifié dans l’instance isolée décrite ci-dessus. |

Les journaux de test ont signalé des avertissements Python sur des sockets lors de la simulation de panne. Les assertions de refus et de reprise sont passées. Le contrôle Quality a réussi sur le commit applicatif testé.

## Recette du 18 novembre 2026

| Exigence | État et environnement | Preuve et limite |
|---|---|---|
| Dépôt réservé au formateur propriétaire, plusieurs CV | Vérifié en intégration locale | API FastAPI, PostgreSQL temporaire et rôle SQL applicatif, deux formateurs dont un également membre OF, compte OF seul et autre organisme. Le compte OF seul est refusé dès le dépôt. L’autre formateur ne peut remplacer ni modifier le document d’autrui. Auth distante simulée, vérification de l’existence des sessions et de l’exigence MFA réelle en base locale. |
| PDF, JPEG, PNG, format incorrect et taille | Vérifié en intégration locale | PDF de deux pages téléchargé identique, JPEG/PNG décodés, entrées texte et surdimensionnées refusées. Rendu de la page 2 en JPEG. ClamAV 1.4.3, signatures daily 28187 du 18 novembre et signature de test reconnaissant uniquement un PNG inoffensif. Le PNG témoin a été refusé avant création de pièce. Formats avancés, appareil photo physique et bases officielles complètes à vérifier en recette hébergée. |
| Quotas et indisponibilité | Vérifié en intégration locale | Limites de nombre, d’octets propriétaire et globaux testées avec seuils abaissés dans le test. Connexion réelle vers une socket privée absente lors du dépôt et du remplacement. L’API refuse les deux opérations (503). Le destinataire garde uniquement la version précédente déjà contrôlée et aucun avis de remplacement ne part. Après reprise, deux requêtes identiques créent une seule version et un seul avis en file. Lorsque le dossier est désactivé, toutes les routes documentaires renvoient 404. Taille réelle d’entrée dépassée également testée. Coût et saturation d’un hôte réel non mesurés. |
| RAM de la recette | Intégration Monit et relais SMTP local | Lecture réelle de mémoire Linux, syntaxe du relais TLS et seuils de 70/90 %. Les franchissements, les retours sous seuil et l’absence de renvoi en régime stable sont testés sur un compteur fictif à cycles accélérés. Activation, pression réelle de ClamAV et réception sur le VPS à vérifier. |
| Échéance inconnue, sans expiration, proche, expirée | Vérifié en intégration locale | Création et modification, J−30/J−7 et rattrapage après interruption, aucune avalanche lors d’un dépôt tardif. Pièce expirée accessible dans un partage actif. Pas de rappel destiné à l’OF. |
| Partage explicite, partiel, ou de toutes les pièces présentes | Vérifié en base et navigateur | Sélection d’identifiants concrets, retry idempotent, nouvelle pièce invisible dans le partage. Récapitulatif et sélection de toutes les pièces à 390/1440 px avec API simulée. |
| Confidentialité OF, historique, notes, lecture directe | Vérifié en intégration locale | Contrôles avec références d’une pièce appartenant à l’autre compte, OF de lecture seule, autre OF et membre devenu inactif. Métadonnées destinataire sans note. Ancienne version lisible exclusivement par le propriétaire. Aucun accès par URL de stockage. |
| Remplacement et notifications | Vérifié en intégration locale | Remplacement sans notification, sélection d’un seul destinataire actif, relecture des droits, refus d’une confirmation périmée. Une seule entrée dans la file lors du retry. |
| OTP, expiration, renvoi et révocation en session | Vérifié en intégration locale | Lien seul refusé, code incorrect et périmé, cinq tentatives, délai de renvoi, session invalide après fin/renouvellement/révocation. Le fournisseur de mail n’est pas contacté. |
| Envois différenciés et reprise | Vérifié avec outbox PostgreSQL et transport de mail simulé | Une seule invitation initiale par requête, renvoi distinct et limité. Libellés d’envoi sans affirmation de réception. Recette réelle Brevo et contrôle des logs fournisseur en attente. |
| Crypto, purge, sauvegarde | Vérifié en intégration locale | Octets en base différents du PDF. Restauration effective d’un pg_dump dans une autre base locale, déchiffrement avec les clés de test, réapplication d’un effacement. Purge historique/journaux, suppression pièce et cascade du compte vérifiées. La sauvegarde distante Supabase et son calendrier ne sont pas attestés par cet essai. |
| PWA, réseau et mobile | Vérifié sur Chromium headless, API de parcours simulée | 77 parcours dont 3 nouveaux. Reprise après coupure en conservant fichier, champs et identifiant. Le service worker construit est installé dans le navigateur invité, et CacheStorage examiné après consultation. Mobile simulé à 390 px et ordinateur à 1440 px. Une installation physique et la mise à jour depuis une ancienne PWA restent à tester. |
| Non-régression | Vérifié localement | 424 tests unitaires/contrats réussis. Suites SQL missions, Google, Outlook, revalidation, bilans, frais, présences et statistiques réussies. Compilation de production réussie, avertissement de taille de bundle. ESLint sans erreur, deux avertissements Hooks historiques. |
| Dépendances et chaîne de livraison | Bloqué pour la livraison finale | Audit npm hors dev : zéro alerte. Audit Python des exigences API/scan : aucune vulnérabilité connue renvoyée. Audit npm intégral : 18 alertes dont 11 élevées avec répercussions transitives de picomatch, utilisé pour les outils de construction. Quality du premier commit s’est arrêté sur ce contrôle. Le seuil élevé est conservé et la recette indépendante s’exécute avant ce contrôle. |
| Environnement public | À faire | Absence d’activation et de migration de ce sprint en production. Les parcours authentifiés en préproduction et le scan hébergé, la preuve MFA, les paramètres Brevo, les DPA et l’accord de production restent à obtenir. |

## Rejouer

- Frontend et non-régression : les variables de test et les commandes exactes figurent dans .github/workflows/quality.yml. Les API de navigateur pointent exclusivement vers des domaines de test.
- Backend : Python 3.12, requirements.txt et requirements-validator.txt, PostgreSQL local avec pg_config ou pgserver==0.1.4. Exécuter python services/dossier/tests/acceptance.py sous un compte non root. Le test démarre son propre cluster loopback et n’utilise aucune DSN de production. Par défaut, la réponse antivirus est simulée et le parseur réel s’exécute en processus séparé.
- Profil antivirus réel : démarrer les services privés scanner/clamd de recette. Pour la boucle locale du test, scanner écoute sur 127.0.0.1:8261 et clamd sur 127.0.0.1:3310. Avec DOSSIER_REAL_SCANNER=1, le chemin API → scanner → ClamAV est réel. Le scénario de détection conditionnel utilise DOSSIER_TEST_SIGNATURE=1 et une signature HDB de l’image générée par PIL Image.new('RGB',(17,13),'navy') puis sauvegardée en PNG, uniquement dans l’antivirus de recette. But : vérifier un refus de contenu marqué sans manipuler de logiciel malveillant. Le 18 novembre, les dix scénarios sont passés ensemble dans ce profil avec PostgreSQL local et ClamAV 1.4.3, dont la panne de liaison et la reprise. L’authentification distante et la remise des e-mails restent simulées.

- Supervision RAM : installer Monit Debian et `aiosmtpd==1.4.6` dans un environnement Python de test. Exécuter `python services/dossier/tests/ram_monitor.py`. Le relais écoute uniquement sur la boucle locale.

## Accord du déposant avant envoi d’une pièce · 21 novembre 2026

Sur PostgreSQL temporaire, l’API a refusé le premier dépôt avant tout appel au scanner. Un formateur fictif a pu accepter la version proposée puis déposer sa pièce. Une deuxième acceptation de la même version a conservé le premier horodatage. Après changement de version, le formateur a retrouvé la pièce existante et le service a refusé un nouveau dépôt jusqu’au nouvel accord. Un compte OF seul a reçu un refus en tentant d’enregistrer un accord de déposant. L’ensemble de la suite a validé 12 scénarios dans cet environnement. Deux scénarios réservés au scanner ClamAV réel sont couverts par la recette hébergée distincte.

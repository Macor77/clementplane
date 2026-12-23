# Tester la facturation sur Android

## Parcours automatique sans téléphone personnel

La [vérification Android](../../../.github/workflows/android-billing.yml) utilise deux émulateurs x86-64 sur des machines GitHub temporaires, Android 15 (API 35) pour la WebView et Android 16 (API 36) pour Chrome. Elle se déclenche sur la branche de composition pour les fichiers listés dans le workflow. Aucun câble, réglage sur le téléphone, compte Google ou mot de passe Clementplane n’est nécessaire.

Le [lanceur de recette](../../../tests/billing/android/run.sh) refuse de démarrer en présence d’un autre appareil. Deux machines exécutent le même parcours en parallèle, dans le navigateur Chrome de l’image du SDK et dans une WebView temporaire. Les bases, les identités et les sessions sont distinctes. Si un moteur manque ou refuse de démarrer, sa vérification échoue et l’autre se poursuit. L’hôte Android, les bases et les comptes jetables disparaissent avec la machine. Aucun APK destiné à la distribution n’est produit. Sur [l’image API 35 du 23 décembre](https://github.com/Macor77/clementplane/actions/runs/51286012913), Chrome 124 s’est arrêté avant le chargement de Clementplane, même sur une page vide. Un succès sur un autre système ne vaut pas validation de cette combinaison.

Le [parcours](../../../tests/billing/android/journey.mjs) combine des actions Android (accueil, mise en veille, réveil, retour) et des interactions avec les formulaires de l’application. Les requêtes aboutissent aux services d’authentification et de facturation locaux, dans un conteneur sans réseau externe. Les commandes de suspension et de rétablissement du pilote passent par un canal distinct du navigateur.

| Contrôle | Critère |
| --- | --- |
| Alex, titulaire | Afficher QA-0001 à 480 € TTC. Retrouver la saisie non enregistrée après un passage par l’accueil Android. |
| Suspension | Retirer le droit pendant la veille, retrouver l’agenda sans réaffichage de la facture et récupérer la même pièce après rétablissement. |
| Sam, hors pilote | Vérifier le refus de l’ancienne entrée d’historique puis du lien direct. Tester séparément la touche Retour du système. Surveiller les apparitions transitoires et les lectures financières. |
| Export | Refuser le premier essai sans second facteur et le code erroné. Après validation, attendre une demande explicite et comparer le fichier en mémoire à la pièce consultée. |
| Connexion | Couper la redirection du serveur local et vérifier sa reprise. Ouvrir le lien sans session, puis retrouver la facture après identification du titulaire. |
| Téléchargements sous Chrome | Vérifier que le dossier de test est vide avant la demande autorisée. Comparer le fichier unique à l’export en mémoire, contrôler de nouveau son empreinte après déconnexion et arrêt du navigateur, puis retirer uniquement cette copie identifiée. |
| Redémarrage hors ligne | Après déconnexion, vérifier le manifeste de recette, arrêter le processus du navigateur et couper le relais. Dans un nouveau processus, retrouver l’écran de connexion depuis le cache sans session ni facture, puis vérifier le rétablissement du relais. |

Ne pas additionner ces résultats aux tests de Chromium sur ordinateur. Le [contrôle de l’export](../../../tests/billing/android/export.mjs) lit le fichier généré en mémoire dans les deux moteurs. Seul Chrome passe par le [dossier Téléchargements](../../../tests/billing/android/downloads.mjs) de l’émulateur. Ni le fichier, ni son empreinte, ni les écrans, identifiants, codes ou QR codes ne doivent être joints aux journaux. La suppression du fichier est propre à cette recette. Une déconnexion ne supprime pas les copies que le formateur a téléchargées.

Dans la version de recette locale uniquement, le client d’authentification attend la fin d’une transaction IndexedDB en mode de durabilité stricte avant de confirmer la déconnexion. Il ne relit pas les anciennes clés de session de localStorage. Ce choix répond à un échec observé après arrêt brutal du processus sur les deux émulateurs. Une ancienne clé réapparaissait malgré le retour au formulaire, sans facture visible. La version publique conserve son réglage habituel.

Le [contrôle indépendant](../../../tests/billing/session_store.mjs) vérifie le compte attendu, puis exige un magasin vide et aucune clé de session dans les deux stockages Web. Au redémarrage hors ligne, le test répète la vérification. Il rétablit ensuite le relais et rouvre le lien de la facture avant toute reconnexion. L’écran de connexion doit rester la seule destination accessible depuis ce lien.

Le redémarrage se fait à l’adresse de lancement du manifeste de test. L’écran de connexion disponible hors ligne ne permet pas de se connecter sans serveur. L’installation depuis Chrome, le lancement depuis une icône, les particularités des constructeurs et les notifications réelles restent des vérifications distinctes.

## Essai complémentaire sur un appareil dédié

Le parcours USB ci-dessous est facultatif pour diagnostiquer un point propre à un appareil. Le démarrage du serveur sur Windows et la création des comptes fictifs ont été observés le 23 décembre 2026. La liaison avec un téléphone personnel ne fait pas partie de la vérification automatique. N’utilise aucun mot de passe Clementplane, aucune coordonnée de client et aucun moyen de paiement réel.

### Démarrage sur un PC Windows x64

Prévoir Python 3.10 ou plus récent, Docker Desktop en mode conteneurs Linux et un câble USB de données. Le lanceur n’installe rien sur le PC. La première préparation de l’image nécessite Internet et peut prendre plusieurs minutes.

1. Extrais le projet complet dans un dossier court, par exemple `C:\CP`, sur un PC de confiance. L’archive contient le code privé du projet. Garde-la sur ton poste et ne la transmets pas aux formateurs. Démarre Docker Desktop et attends que le moteur soit prêt.
2. Branche uniquement le téléphone d’essai, déverrouille-le, active temporairement le débogage USB et autorise ce PC.
3. Dans le dossier `tests\billing`, double-clique sur [Essai_Telephone.cmd](../../../tests/billing/Essai_Telephone.cmd). Si ADB est déjà installé, choisis **O** pour la liaison automatique. Laisse la fenêtre ouverte.
4. Si la fenêtre demande une redirection manuelle, ouvre `chrome://inspect/#devices` dans Chrome **sur le PC**. Dans **Port forwarding**, relie le port **4279** à **127.0.0.1:4279**. Active la redirection et valide.
5. Attends que l’adresse apparaisse, puis passe sur le téléphone. Pour terminer, saisis **q** et valide dans la fenêtre du PC. Suis aussi les consignes de nettoyage en fin de page.

Le [lanceur Docker](../../../tests/billing/phone_launcher.py) utilise le moteur local uniquement. L’image contient les outils et dépendances. Les sources et le schéma arrivent ensuite par l’entrée standard dans le conteneur temporaire, hors réseau. Seul le relais sur `127.0.0.1:4279` du PC reçoit le trafic de Chrome. Aucun port Docker publié, dossier du PC partagé ni appareil USB confié au conteneur. Le dépôt de justificatifs reste fermé dans ce mode simplifié. L’image reste disponible sur le PC pour les prochains essais.

## Ce que voit le testeur

Quand l’opérateur te le confirme, ouvre `http://127.0.0.1:4279/connexion` dans Chrome sur ton téléphone relié au poste. Vérifie le bandeau **Essai local · Données fictives** et les deux boutons ci-dessous. Si le bandeau est absent, ferme la page.

| Bouton | Résultat attendu |
| --- | --- |
| Essayer avec Alex | Agenda puis rubrique **Factures**. Deux prestations sur la même facture QA-0001 de 480 € TTC. |
| Essayer avec Sam | Son propre agenda. Aucune rubrique de facturation et aucun accès à la facture d’Alex. |

1. Avec Alex, ouvrir **Factures**, le suivi de QA-0001 puis **Voir la facture et le PDF**. Garder le lien local le temps du test dans un onglet du même appareil.
2. Dans les paramètres de facturation, rubrique **Règlement**, saisir 37 jours sans enregistrer. Passer par une autre application, verrouiller l’appareil, revenir. Vérifier la saisie et la position après le contrôle d’accès. Aucune manipulation de masquage n’est demandée.
3. Revenir à la facture. Pendant que le téléphone est en veille, demander à l’opérateur de suspendre l’accès d’Alex. À la reprise, vérifier que l’agenda reste accessible et que la facture ne réapparaît pas. Après rétablissement et actualisation, vérifier le retour de la même pièce.
4. Se déconnecter depuis **Profil**, puis **Paramètres**. Essayer avec Sam. Vérifier l’agenda, le geste Retour, le lien conservé et la réouverture après arrêt complet. Aucune facture ni notification de facturation ne doit apparaître.
5. Se déconnecter de Sam. Ouvrir le lien de la facture hors connexion au compte, avec le serveur accessible. L’écran de connexion doit s’afficher. Choisir Alex pour retrouver la facture.
6. Sur la page de connexion, ouvrir le menu ⋮ de Chrome et chercher **Ajouter à l’écran d’accueil**. Si Chrome permet l’installation, rouvrir **CP Essai** depuis son icône et refaire le parcours. Si seul un raccourci est proposé, noter cette limitation. Vérifier aussi la reprise après une coupure du lien USB. Le mode avion seul peut laisser le lien USB actif.

## Vérification de l’export avec l’opérateur

Utiliser une application d’authentification de test. Le QR code, la clé et les codes de validation sont privés. Ne jamais les joindre à un compte rendu.

- Dans les paramètres de facturation d’Alex, choisir **Exporter les données de l’entreprise**. Lors de la première tentative de la session, aucun fichier ne doit être créé avec le seul mot de passe.
- Choisir **Vérifier mon identité**. Pour une première inscription, lire le QR code depuis un autre appareil ou ouvrir **Je suis sur le même téléphone** pour utiliser la clé dans l’application d’authentification. Un compte déjà configuré présente directement la saisie du code.
- Vérifier que **Plus tard** puis **Reprendre la vérification** retrouvent la même demande. Après un code incorrect, attendre le suivant. Une fois l’identité vérifiée, contrôler la conservation de la saisie, puis redemander l’export. Le fichier **Facturation-recette.json** doit contenir uniquement l’entreprise d’Alex et sa pièce de test.
- Si l’export est suffisamment long, le relancer et changer de compte ou mettre en veille pendant sa préparation. Vérifier l’absence de nouveau fichier partiel. Si le téléchargement est déjà terminé, inscrire « non observé ». Les fichiers précédemment téléchargés restent sur l’appareil.

## Vérifier un justificatif fictif

Le lancement précise si le scanner de recette est disponible. S’il est absent, le dépôt doit rester fermé. Sur un poste équipé, utilise uniquement une image sans donnée personnelle. Avec Alex, ouvre le suivi de la facture, signale un litige fictif puis joins cette image. Pendant l’analyse, le bouton doit rester indisponible. Après confirmation, un seul justificatif apparaît. Vérifie le téléchargement et le retrait de l’accès après déconnexion. Cet exercice est indépendant du test d’export.

## Autre méthode pour l’opérateur technique sous Linux

Sur un poste de développement isolé, non administrateur, utiliser Node 22, les dépendances de `npm ci`, Python 3 avec psycopg 3 et cryptography, PostgreSQL 17 avec ses extensions, GoTrue 2.197.0 et PostgREST 14.1. Les versions et empreintes des binaires Linux x86-64 sont dans le [Dockerfile de test](../../../tests/billing/Dockerfile). Depuis la racine du dépôt, définir les trois chemins pour le poste. Le navigateur Chromium de Playwright est requis uniquement pour la commande de contrôle automatique.

```sh
export BILLING_TEST_PGBIN=/usr/lib/postgresql/17/bin
export BILLING_TEST_GOTRUE=/opt/fixture-auth/auth
export BILLING_TEST_POSTGREST=/usr/local/bin/postgrest
```

Le [lanceur](../../../tests/billing/phone_lab.py) écoute uniquement sur 127.0.0.1. Il crée les deux comptes dans une base temporaire, ferme les inscriptions et construit une version locale séparée. Le lien du téléphone fonctionne uniquement tant que le serveur local et la redirection USB sont actifs. Aucun tunnel public, paramètre Supabase distant ou compte de production n’est nécessaire.

### Relier le téléphone avec ADB

1. Sur un poste de confiance où `adb` est déjà disponible, brancher uniquement le téléphone d’essai avec un câble de données. Fermer les émulateurs. Déverrouiller le téléphone, activer temporairement le débogage USB et autoriser ce seul ordinateur.
2. Exécuter `python3 tests/billing/phone_lab.py --usb`. Attendre **Redirection USB vérifiée** et l’adresse locale avant d’ouvrir Chrome sur le téléphone. Si le port 4279 est déjà pris, identifier l’autre usage. Le lanceur conserve toute redirection existante.
3. Après la coupure du câble prévue dans le parcours, rebrancher le même appareil et saisir `u` dans le terminal, puis valider. Actualiser la page quand la redirection est confirmée. L’essai continue avec les mêmes comptes.

### Autres modes

- **Sans ADB** · Exécuter `python3 tests/billing/phone_lab.py`. Pour la [redirection manuelle dans Chrome](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/), autoriser temporairement le débogage USB, puis ouvrir `chrome://inspect/#devices` sur le poste. Dans **Port forwarding**, relier le port **4279** du téléphone à **127.0.0.1:4279** sur le poste, activer la redirection et valider. Après une coupure, vérifier la redirection dans Chrome.
- **Sans téléphone** · Exécuter `python3 tests/billing/phone_lab.py --check` pour les parcours Chromium mobile et ordinateur. Avec Docker Linux x64, Node et Chromium de Playwright, `python3 tests/billing/phone_launcher.py --check` vérifie le relais et le parcours mobile. Les deux contrôles vérifient le manifeste, les icônes et le démarrage via le service worker. La commande `python3 -m unittest discover -s tests/billing -p test_phone_usb.py -v` vérifie séparément le pilotage USB simulé. Ces essais ne valident pas la liaison physique.

### Pendant l’essai et à la fermeture

Dans le terminal, saisir `s` pour suspendre Alex ou `r` pour rétablir son accès, puis valider. Ces commandes concernent uniquement Alex dans la base jetable. L’application recontrôle les droits à la reprise et pendant son utilisation.

À la fin, déconnecter le compte, supprimer le téléchargement fictif, le facteur d’essai et l’application **CP Essai**, puis effacer les données du site local et le lien copié. Laisser le câble branché et saisir `q` pour arrêter le serveur et détruire la base. En mode `--usb`, le lanceur contrôle la liaison et retire uniquement sa redirection si elle est encore en place. En mode manuel, retirer la redirection de l’essai dans Chrome. Débrancher le câble et révoquer le débogage USB accordé pour le test.

## Compte rendu

Noter la révision, le téléphone, le système, la version de Chrome, le mode employé et le résultat de chaque étape. Distinguer « réussi », « échec » et « non observé ». Interrompre la séance si une pièce d’Alex apparaît chez Sam et relever la suite exacte des gestes, sans conserver d’éléments d’authentification.

Les [contrôles dans Chromium](../../../tests/billing/mobile_lab.mjs) utilisent le même lanceur, un navigateur neuf par format et des requêtes locales vers GoTrue et PostgREST. Chaque format part de comptes neufs. Les fonctions distantes, le courrier, les calendriers et SUPER PDP sont déconnectés. La veille réelle, les gestes Android et l’installation depuis le téléphone restent à contrôler sur l’appareil.

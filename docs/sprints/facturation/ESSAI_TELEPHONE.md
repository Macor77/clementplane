# Tester la facturation sur un téléphone Android

**État au 22 décembre 2026.** Ce parcours local utilise l’application, deux comptes de test et un serveur d’authentification temporaire. Il reste à l’exécuter sur un appareil physique. L’essai utilise uniquement des données fictives. Il ne faut saisir aucun mot de passe Clementplane, aucune coordonnée de client et aucun moyen de paiement réel.

## Ce que voit le testeur

L’écran affiche **Essai local · Données fictives** et deux boutons. Si ce bandeau est absent, fermer l’écran.

| Bouton | Résultat attendu |
| --- | --- |
| Essayer avec Alex | Agenda puis rubrique **Factures**. Deux prestations sur la même facture QA-0001 de 480 € TTC. |
| Essayer avec Sam | Son propre agenda. Aucune rubrique de facturation et aucun accès à la facture d’Alex. |

1. Avec Alex, ouvrir **Factures**, le suivi de QA-0001 puis **Voir la facture et le PDF**. Garder le lien local le temps du test dans un onglet du même appareil.
2. Dans les paramètres de facturation, rubrique **Règlement**, saisir 37 jours sans enregistrer. Passer par une autre application, verrouiller l’appareil, revenir. Vérifier la saisie et la position après le contrôle d’accès. Aucune manipulation de masquage n’est demandée.
3. Revenir à la facture. Pendant que le téléphone est en veille, demander à l’opérateur de suspendre l’accès d’Alex. À la reprise, vérifier que l’agenda reste accessible et que la facture ne réapparaît pas. Après rétablissement et actualisation, vérifier le retour de la même pièce.
4. Se déconnecter depuis **Profil**, puis **Paramètres**. Essayer avec Sam. Vérifier l’agenda, le geste Retour, le lien conservé et la réouverture après arrêt complet. Aucune facture ni notification de facturation ne doit apparaître.
5. Se déconnecter de Sam. Ouvrir le lien de la facture hors connexion au compte, avec le serveur accessible. L’écran de connexion doit s’afficher. Choisir Alex pour retrouver la facture.
6. Refaire le parcours depuis l’icône **CP Essai** si Chrome permet d’installer l’application. Si seul un raccourci est proposé, noter cette limitation. Vérifier aussi la reprise après une coupure du lien USB. Le mode avion seul peut laisser le lien USB actif.

## Vérification de l’export avec l’opérateur

Utiliser une application d’authentification de test. Le QR code, la clé et les codes de validation sont privés. Ne jamais les joindre à un compte rendu.

- Dans les paramètres de facturation d’Alex, choisir **Exporter les données de l’entreprise**. Lors de la première tentative de la session, aucun fichier ne doit être créé avec le seul mot de passe.
- Choisir **Vérifier mon identité**. Pour une première inscription, lire le QR code depuis un autre appareil ou ouvrir **Je suis sur le même téléphone** pour utiliser la clé dans l’application d’authentification. Un compte déjà configuré présente directement la saisie du code.
- Vérifier que **Plus tard** puis **Reprendre la vérification** retrouvent la même demande. Après un code incorrect, attendre le suivant. Une fois l’identité vérifiée, contrôler la conservation de la saisie, puis redemander l’export. Le fichier **Facturation-recette.json** doit contenir uniquement l’entreprise d’Alex et sa pièce de test.
- Si l’export est suffisamment long, le relancer et changer de compte ou mettre en veille pendant sa préparation. Vérifier l’absence de nouveau fichier partiel. Si le téléchargement est déjà terminé, inscrire « non observé ». Les fichiers précédemment téléchargés restent sur l’appareil.

## Préparation par l’opérateur technique

Sur un poste de développement isolé, non administrateur, utiliser Node 22, les dépendances de `npm ci`, Python 3 avec psycopg 3 et cryptography, PostgreSQL 17 avec ses extensions, GoTrue 2.197.0 et PostgREST 14.1. Les versions et empreintes des binaires Linux x86-64 sont dans le [Dockerfile de test](../../../tests/billing/Dockerfile). Depuis la racine du dépôt, définir les trois chemins pour le poste. Le navigateur Chromium de Playwright est requis uniquement pour la commande de contrôle automatique.

```sh
export BILLING_TEST_PGBIN=/usr/lib/postgresql/17/bin
export BILLING_TEST_GOTRUE=/opt/fixture-auth/auth
export BILLING_TEST_POSTGREST=/usr/local/bin/postgrest
python3 tests/billing/phone_lab.py --check
python3 tests/billing/phone_lab.py
```

Le [lanceur](../../../tests/billing/phone_lab.py) écoute uniquement sur 127.0.0.1. Il crée les deux comptes dans une base temporaire, ferme les inscriptions et construit une version locale séparée. Le lien du téléphone fonctionne uniquement tant que le serveur local et la redirection USB sont actifs. Aucun tunnel public, paramètre Supabase distant ou compte de production n’est nécessaire.

1. Vérifier sur l’ordinateur que le serveur affiche son adresse locale. Utiliser un câble USB de données et un poste de confiance. Pour la [redirection de port dans Chrome](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/), autoriser temporairement le débogage USB sur l’appareil d’essai, accepter ce seul ordinateur et ouvrir `chrome://inspect/#devices` sur l’ordinateur.
2. Dans **Port forwarding**, relier le port **4279** du téléphone à **127.0.0.1:4279** sur le poste, activer la redirection et valider. Sur le téléphone, ouvrir `http://127.0.0.1:4279/connexion` dans Chrome. Installer uniquement depuis cette page si l’option est disponible.
3. Dans le terminal, saisir `s` pour suspendre Alex ou `r` pour rétablir son accès, puis valider. Les modifications portent sur la seule place d’Alex dans la base jetable. L’application recontrôle les droits à la reprise et pendant son utilisation.
4. À la fin, déconnecter le compte, supprimer le téléchargement fictif, le facteur d’essai et l’application **CP Essai**, puis effacer les données du site local de test et le lien copié. Saisir `q` pour arrêter le serveur et détruire la base. Retirer la redirection et révoquer le débogage USB accordé pour le test.

## Compte rendu

Noter la révision, le téléphone, le système, la version de Chrome, le mode employé et le résultat de chaque étape. Distinguer « réussi », « échec » et « non observé ». Interrompre la séance si une pièce d’Alex apparaît chez Sam et relever la suite exacte des gestes, sans conserver d’éléments d’authentification.

Les [contrôles dans Chromium](../../../tests/billing/mobile_lab.mjs) utilisent le même lanceur, un navigateur neuf par format et des requêtes locales vers GoTrue et PostgREST. Chaque format part de comptes neufs. Les fonctions distantes, le courrier, les calendriers et SUPER PDP sont déconnectés. La veille réelle, les gestes Android et l’installation depuis le téléphone restent à contrôler sur l’appareil.

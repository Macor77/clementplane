# Essayer le nouvel espace formateur

La prévisualisation ouvre l’Agenda de **Camille Démo**. Aucune connexion Clementplane personnelle n’est nécessaire. Le panneau **Recette · données fictives** permet de simuler une proposition, de récupérer un fichier de test et de repartir de zéro. Les modifications métier vivent dans l’onglet et disparaissent au rechargement. Les préférences du planning et du repli restent mémorisées dans le navigateur.

## Parcours conseillé · environ 10 minutes

| Où aller | Ce que tu peux essayer | Résultat attendu |
| --- | --- | --- |
| Agenda | Ferme le bandeau de proposition. Va dans Mes OF, puis reviens dans Agenda. Ouvre le panneau de recette et clique sur **Simuler une proposition**. | Le bandeau reste fermé pendant la navigation, puis revient avec deux propositions. Le lien ouvre les propositions reçues. |
| Missions → Propositions reçues | Ouvre les deux propositions, accepte l’une et refuse l’autre. | Le bandeau disparaît après la dernière réponse. Le compteur Missions indique alors le nombre de bilans à compléter. Fermer le bandeau seul conserve les propositions. |
| Agenda → À traiter | Ouvre la zone, puis replie-la, change de rubrique et reviens. Déplie-la et ouvre un bilan ou une échéance. | Le repli est mémorisé. Chaque ligne mène aux éléments concernés. Les propositions figurent dans la zone quand le bandeau est fermé. |
| Agenda → Planning | Alterne mois, semaine et liste. Ouvre une journée, filtre un statut, puis utilise **Aujourd’hui**. Sur ordinateur, ouvre une mission dans un nouvel onglet. | Les trois vues montrent les mêmes missions selon la période et les filtres choisis. Le clic sur le jour donne ses détails, le lien natif mène à la mission. |
| Agenda → Mes disponibilités | Choisis une journée libre de mission. Passe de **Visualiser** à **Saisir / Modifier**, déclare une indisponibilité, puis reviens en consultation. | Le statut déclaré apparaît à la bonne date. Une autre date sans déclaration garde la mention **Non renseigné**. |
| Missions → Toutes mes missions | Recherche « SST », filtre par OF puis réinitialise. Sur téléphone, utilise **+ → Ajouter une mission** et renseigne une mission fictive. Change d’onglet avant d’enregistrer. | La liste suit la recherche et les filtres. En revenant dans le formulaire, tu retrouves ta saisie. Une navigation qui ferait perdre la saisie demande confirmation. |
| Missions → Bilans à compléter et Statistiques | Ouvre la mission personnelle terminée, complète son bilan et ajoute un frais. Consulte ensuite le montant réalisé et le détail des frais sur la période correspondante. | La mission sort des bilans attendus, son montant réalisé et ses frais apparaissent dans les statistiques selon les données saisies. |
| Mes OF → Mes contacts | Compare **Campus Horizon Démo** et **Atelier Boréal Démo**. Ouvre la fiche de Campus Horizon, puis **Missions avec cet OF** et les documents partagés. | Le premier organisme utilise Clementplane, le second est un contact externe. La liste de missions est préfiltrée. Les accès documentaires de l’OF sont consultables depuis sa fiche. |
| Mon profil → Mes documents | Télécharge le fichier PNG proposé dans le panneau de recette. Ajoute-le, ouvre-le, puis remplace-le par le même PNG. Tu peux aussi repousser l’échéance de l’attestation de démonstration. | Le document apparaît dans le dossier, son historique conserve la version précédente et le compteur suit l’échéance. Le partage avec l’OF fictif et sa révocation sont consultables sous **Mes OF → Mes partages**. |
| Paramètres | Ouvre l’aide d’un réglage au clavier. Lance **Découvrir Clementplane**, avance, recule, puis termine ou passe le parcours. | Les cinq étapes sont consultables sur téléphone et ordinateur. Les réglages affichent **V1.9.0**. |

Sur téléphone, **À traiter** démarre replié pour laisser de la place au calendrier. Ton choix est ensuite mémorisé. Les cinq entrées se trouvent en bas de l’écran. Le bouton **+** donne aussi accès à la saisie des disponibilités et au dépôt d’un document. Utilise uniquement le PNG de recette pour les essais de dépôt et de remplacement.

## Captures des cinq rubriques

Données fictives, interface du 3 décembre 2026. La barre de commande de démonstration est masquée sur les captures pour montrer l’espace tel qu’un formateur le verra.

| Écran | Téléphone · 390 × 844 | Ordinateur · 1 440 × 900 |
| --- | --- | --- |
| Agenda et actions à traiter | [Agenda mobile](assets/agenda-mobile.png) | [Agenda ordinateur](assets/agenda-bureau.png) |
| Propositions reçues | [Missions mobile](assets/missions-mobile.png) | [Missions ordinateur](assets/missions-bureau.png) |
| Contacts OF | [Mes OF mobile](assets/contacts-mobile.png) | [Mes OF ordinateur](assets/contacts-bureau.png) |
| Dossier professionnel | [Mon profil mobile](assets/profil-mobile.png) | [Mon profil ordinateur](assets/profil-bureau.png) |
| Paramètres | [Paramètres mobile](assets/parametres-mobile.png) | [Paramètres ordinateur](assets/parametres-bureau.png) |

## Portée de la prévisualisation

Le compte, les organismes, les dates et les pièces sont fictifs. L’aperçu permet de manipuler les écrans et leurs compteurs. Les connexions Google et Microsoft, les e-mails, les liens publics et l’authentification externe sont isolés. L’installation mobile et le remplacement du service worker sont testés sur le build PWA ordinaire, puis à vérifier sur l’adresse officielle après autorisation de publication.

[Audit et correspondance des anciens menus](PLAN.md) · [Vérifications, procédure de publication et retour arrière](LIVRAISON.md)

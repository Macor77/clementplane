# Facturation formateur · version de recette isolée

Vincent a validé le 10 décembre 2026 la propriété des pièces par entreprise juridique, la série propre à chaque émetteur et la conservation des factures après fermeture du compte. Cette validation porte sur le développement isolé.

## Choisir l’entreprise qui facture · 19 décembre 2026

Quand plusieurs entreprises sont accessibles, le formateur en choisit une avant de consulter ses factures. Le SIREN permet de distinguer deux entreprises du même nom. Le choix reste dans le lien entre les rubriques Factures, Clients et Paramètres de facturation, y compris au rechargement. Un lien qui désigne une entreprise devenue inaccessible affiche « Entreprise indisponible ». Il faut alors revenir à la facturation. Une entreprise unique reste accessible directement.

Depuis une mission personnelle ou une mission d’OF, seules les entreprises qui permettent de facturer sont proposées. Le brouillon de facture finale rattache la mission à son émetteur. La fiche de la mission permet de reprendre directement le brouillon. Une suppression du brouillon ou le retrait de la mission libère le choix tant qu’aucune pièce n’a été émise et qu’aucune référence externe n’a été enregistrée. Un simple brouillon d’acompte ou de facturation partielle ne réserve rien. Après une première émission partielle, la suite de la prestation conserve le même émetteur.

Le [contrôle serveur](../../../tests/billing/test_mission_issuer.py) distingue chaque formateur affecté à la même mission et vérifie aussi les demandes concurrentes. Le [parcours navigateur](../../../tests/billing/issuer_trial.mjs) utilise deux homonymes avec des SIREN fictifs distincts et retire les droits sur la seconde entreprise après la sauvegarde. Ces essais se déroulent sur une base de recette reconstruite, exclusivement avec des données fictives.

## Retirer une session sur une facture groupée · 19 décembre 2026

Le bloc **Missions à facturer** indique le numéro de ligne de chaque session ajoutée. Retirer une session depuis ce bloc ou depuis sa ligne supprime les deux dans le formulaire. Le brouillon enregistré en base reste inchangé tant que le serveur n’a pas confirmé la modification. Les autres sessions conservent leurs données, y compris si plusieurs désignations sont identiques ou si le tarif a été modifié. Les lignes libres et les frais peuvent être supprimés séparément.

Les [liens internes](../../../services/billing/mission-lines.mjs) utilisent le champ numérique `line_number` à partir de 1. La suppression renumérote les liens suivants. Le numéro de ligne ne modifie ni le compteur de l’entreprise ni les champs imprimés. Un passage temporaire sur Avoir ou Facture rectificative puis un retour sur Facture avant enregistrement préserve les liens. L’enregistrement d’un avoir ou d’une rectification ne réserve aucune session.

Le format historique sans aucun numéro de ligne reste accepté par les scripts de recette. L’écran demande une association explicite pour chaque lien ancien avant enregistrement ou émission. Le formateur peut aussi détacher un lien ancien sans supprimer une ligne. Une fois les numéros renseignés, le serveur refuse un mélange des deux formats, une même ligne affectée deux fois ou un numéro inexistant, à la sauvegarde et à l’émission.

| Épreuve | Vérification |
| --- | --- |
| [Formulaire](../../../tests/billing/grouped_sessions.mjs) | Ajouter une mission d’OF à une mission personnelle, rendre les libellés identiques, changer un tarif, enregistrer et rouvrir. Retirer la deuxième depuis chacune des deux sections et vérifier la ligne restante. |
| [Émission](../../../tests/billing/test_mission_issuer.py) | Retirer la première mission du brouillon, émettre la seconde et vérifier que la première reste facturable. Les liens invalides ne doivent ni réserver de mission ni consommer de numéro. |
| [Calcul local](../../../tests/billing/mission-lines.test.mjs) | Contrôler les frais, les acomptes, les champs saisis sans désignation et les choix sur ancien brouillon. |

## Vérifier sa numérotation · 19 décembre 2026

Dans **Paramètres de facturation → Identité**, le propriétaire retrouve le dernier numéro utilisé, sa date et le prochain numéro prévu pour l’entreprise sélectionnée. Pour une première facture, la rubrique indique « Aucun » comme dernier numéro. Le formateur ne peut pas modifier le compteur.

Avant de confirmer l’émission, le propriétaire ou l’éditeur voit le numéro prévu. Un brouillon ne réserve rien. Si une autre pièce est émise entre-temps, la confirmation attribue le numéro disponible en tenant compte de cette émission. Les factures, acomptes, avoirs et rectifications suivent la même série.

Si la vérification échoue, le formateur peut enregistrer son brouillon et réessayer. Une série manquante, une date future, un compteur arrivé à sa limite ou une référence externe incohérente nécessitent une [vérification de la reprise](RECETTE_SOCLE.md#reprise-de-numérotation). Seule la simulation locale est disponible.

## Préparer un avoir depuis une facture · 19 décembre 2026

Le [raccourci](../../../services/billing/credit-draft.mjs) ouvre un nouveau formulaire pour une facture ou une facture rectificative ordinaire en euros, entièrement à régler et dont la fiche client concorde avec l’original. Les prestations datées, les lignes de produits, le lieu, les remises et la référence client sont repris. Les liens de mission, identifiants de routage, coordonnées de paiement et totaux calculés ne sont pas copiés. Le client et la pièce d’origine sont à vérifier avant confirmation. Une ouverture, une prévisualisation ou un abandon ne crée ni avoir ni numéro.

Une mission déjà facturée reste liée à la facture d’origine. Les cas avec acompte déduit, règlement même annulé, avoir antérieur ou données anciennes insuffisantes conservent la saisie manuelle. Le [parcours Chromium](../../../tests/billing/credit_trial.mjs) passe par la fiche, le rechargement, la modification et l’abandon.

Le [contrôle de la base de recette](../../../supabase/operations/billing/007_adjustments.sql) est commun à l’aperçu, au contrôle avant émission et à l’émission. Il compare le TTC à la somme encore disponible et vérifie aussi la base HT et la TVA de chaque régime et taux après déduction des acomptes. Il additionne les montants arrondis des avoirs déjà émis. Un avoir ne doit pas laisser une TVA impossible à imputer sur la base restante. Le contrôle final verrouille la pièce d’origine. Une même facture ne peut pas donner lieu à deux factures de remplacement.

Exemple de [test](../../../tests/billing/test_credit_limits.py) sur une facture de 100 € HT à 20 % et de 90 € HT à 10 %. Après un avoir de 90 € HT à 20 %, un second avoir de 15 € HT au même taux est refusé. Il reste seulement 10 € HT disponibles à 20 %. Ces contrôles internes doivent encore être validés avec les modèles de facture retenus pour le pilote.

## Parcours utilisables

1. Dans **Facturation → Clients**, enregistrer les coordonnées légales, le pays, la catégorie de client, les coordonnées de facturation et, si nécessaire, les conditions propres au client. Les paramètres de l'entreprise restent réservés au propriétaire.
2. Choisir **Nouvelle facture**, ou **Facturer la prestation** dans la fiche d'une mission personnelle confirmée ou d'une affectation OF. Choisir l'émetteur si le compte en gère plusieurs. Le tarif, la désignation et l'unité disponibles sont proposés. Pour grouper des missions, les ajouter au même brouillon. Une mission peut être facturée partiellement puis soldée. Une référence externe la marque « facturée ailleurs ».
3. Modifier les lignes, frais, quantités, prix unitaires, remises, régimes et taux de TVA, références, mentions et destinataire. Prévisualiser ou sauvegarder le brouillon. Le numéro est réservé au moment où le serveur confirme l'émission fictive.
4. Télécharger le PDF depuis l'aperçu. Le navigateur propose aussi l'impression en PDF pour les caractères qui dépassent le jeu typographique du générateur. L'avoir référence une pièce émise. La rectification se fait après un avoir intégral de l'original. Les acomptes entièrement encaissés sont proposés en déduction sur la facture du même client.
5. Dans **Factures**, rechercher un numéro, un client ou une référence de commande. Choisir le numéro pour ouvrir le document, le PDF et les transmissions simulées. Choisir **Suivi** sur la même ligne pour enregistrer un règlement, annuler un encaissement erroné avec un motif ou personnaliser une relance manuelle simulée. La date réelle, le montant, le mode et la référence du paiement restent dans l’historique.
6. **Signaler un litige ou un impayé** suspend les relances de cette seule créance. Selon la procédure, indiquer le mandataire, le jugement et le montant déclaré. Ajouter une note interne ou joindre un justificatif fictif (PDF, PNG ou JPEG de 1 Mo maximum). **Terminer le suivi** conserve les pièces et réautorise les relances manuelles si un solde reste dû. Cette opération ne crée aucun encaissement.
7. En haut de **Factures**, choisir le mois, le trimestre, l’année (en cours ou précédente) ou une plage personnalisée. Les deux dates sont incluses. **Toutes les périodes** est le choix initial et inclut les brouillons sans date d’émission. Le tableau, les compteurs et les totaux portent sur les factures émises pendant la période. La recherche et les filtres par état affinent ensuite la liste sans recalculer la synthèse. Le facturé TTC est net des avoirs liés. Si une facture de novembre est payée en décembre, le filtre de novembre indique son solde à jour. Pour connaître les encaissements reçus pendant une période, il faudrait filtrer sur la date réelle du paiement. Le reste à encaisser additionne les soldes positifs. Les retards commencent le lendemain de l'échéance, à la date de Paris. Les litiges peuvent recouper les retards ou concerner une facture soldée dont le suivi reste ouvert. Ces filtres ne s'additionnent pas. Les brouillons et les avoirs ne proposent aucun encaissement. Les statistiques de réalisation continuent à provenir des bilans de mission. Le propriétaire peut exporter les données de son entreprise avec une session AAL2.

L’ancien lien `/formateur/facturation/paiements` redirige vers la liste unique. Le retour depuis une fiche conserve les filtres tant que l’espace de l’émetteur reste ouvert. La vue de recette `035_invoice_overview.sql` reste soumise aux droits de l’appelant et reprend le nom, la référence, la date et les montants de la pièce figée. Elle ne modifie aucune facture. En dessous de 840 px de largeur disponible, la liste donne la priorité aux montants TTC, encaissés et restants. Le HT demeure dans le document.

## Implémentation et essais

Depuis le 17 décembre 2026, la [sélection du pilote privé](ARCHITECTURE_SECURITE.md#10-accès-au-pilote-privé-en-recette) complète les habilitations habituelles. Hors sélection, le formateur retrouve ses paramètres au même endroit et ne voit ni rubrique de facturation ni raccourci dans ses missions ou ses contacts. Un lien direct le ramène à son agenda. Les participants ne voient que les entreprises qui leur sont accessibles.

La rubrique est conditionnée à `VITE_BILLING_FIXTURE=true`, au navigateur sur loopback et à une URL Supabase sur loopback. Les scripts SQL sont des candidats hors migrations automatiques. Le serveur PostgREST de recette expose `billing_api`. La base vérifie l'habilitation et les affectations à chaque commande, y compris au moment d'émettre. Le rapprochement des pièces n'écrit jamais dans les missions. Le compte applicatif standard ne peut pas modifier la série ou s'attribuer une entreprise.

Les lignes HT sont arrondies au centime, puis la TVA est calculée sur la somme des bases par régime et taux. La base, la TVA et les acomptes déduits sont conservés dans l'instantané. Les paiements et annulations sont des mouvements distincts. Le solde est calculé après déduction des avoirs et encaissements nets. Un avoir peut produire un solde créditeur à traiter. Les dépôts de pièces en recette vérifient taille, signature de format et empreinte. Prévoir quarantaine et analyse de contenu avant des fichiers réels.

Depuis la racine, avec PostgreSQL 17, psycopg 3, PostgREST 14.1, Node et Chromium disponibles :

```sh
npm ci
python -m unittest discover -s tests/billing -v
python tests/billing/browser_trial.py
node --test tests/billing/provider-contract.test.mjs
```

Le parcours navigateur construit la vraie application et une base jetable, raccorde les commandes financières à PostgREST et simule les services Auth et mission adjacents. Il bloque les autres origines. Il part de la fiche de mission à 390 px, enregistre un prix modifié, prévisualise, émet, télécharge et relit le PDF, encaisse partiellement et suspend les relances. Il contrôle ensuite le menu à 1440 px. L'authentification financière utilise des JWT de test signés. Les paramètres facultatifs des binaires sont `BILLING_TEST_PGBIN`, `BILLING_TEST_POSTGREST` et `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

## Limites de cette livraison

Le PDF et l'instantané portent une mention de simulation. Le dû d'un acompte appliqué demande une régularisation dédiée avant l'annulation d'un paiement. Le formulaire de procédure conserve des dates saisies et ne calcule aucun délai judiciaire. Les contrôles fiscaux définitifs, l'identité bancaire vérifiée, une archive longue durée indépendante, la purge conforme et l'essai sur une pile Supabase Auth complète restent des conditions d'ouverture. Aucune relance automatique ou transmission réelle.

## Retours de recette du 10 décembre 2026

Le sélecteur client permet de créer une fiche depuis le brouillon. L’annulation conserve la saisie et l’enregistrement sélectionne le nouveau client. Pour une mission de plusieurs jours, la première et la dernière date alimentent la période. La fin est la date de prestation effective de la facture. Les dates restent modifiables pour une prestation partielle. Pour des interventions discontinues, le formateur peut détailler les journées dans les lignes.

Le délai contractuel en jours et les mentions suivent l’ordre entreprise, client, puis facture. Une échéance automatique est recalculée à l’émission selon le délai en vigueur. Une date saisie manuellement est conservée. La date de départ par défaut du délai légal en l’absence de convention distincte reste à traiter dans les paramètres avant l’ouverture réelle. Les clauses du client ou de la facture doivent respecter les règles applicables, y compris les 40 € de recouvrement en B2B. Le formateur les consulte dans une section repliée de l’éditeur. Les valeurs sont figées sur les pièces émises.

Une facture adressée directement à l’OF peut décrire une sous-traitance avec le circuit ordinaire de services. Les cadres électroniques spéciaux correspondent à un circuit spécifique de validation. Un libellé personnalisé peut être accompagné d’un circuit reconnu. Si une transmission par plateforme est requise et que le circuit reste à préciser, la pièce reste en brouillon. La refonte graphique complète du modèle imprimable reste à valider en recette.

Sources : [Service Public – Facturation](https://entreprendre.service-public.gouv.fr/vosdroits/F23208), [Service Public – Délais de paiement](https://entreprendre.service-public.gouv.fr/vosdroits/F23211), [AFNOR – Cas d’usage](https://fnfe-mpe.org/wp-content/uploads/2025/06/AFNOR-SG2-Cas-dusage-B2B-XP-Z12-014-ANNEXE-A.pdf).

## Recette du 11 décembre 2026

Les paramètres regroupent identité, TVA, règlement et transmission. Un formateur complète la fiche de facturation depuis son carnet ou directement dans le brouillon. Une fiche est liée au contact par son identifiant et à un émetteur. Une ancienne fiche peut être rattachée explicitement. Les liens ne déclenchent aucune invitation. L’acceptation du PDF par e-mail reste facultative à la création du client.

La recherche de sessions accepte un intervalle de dates, un OF et le nom de mission. La sélection persiste entre deux filtres. Un brouillon peut grouper les sessions d’un même destinataire. Une réservation unique par émetteur empêche de réserver deux fois la facturation finale d’une session. La suppression libère la réservation et conserve une trace d’audit. Les factures numérotées restent figées.

Chaque ligne indique produit ou service. La facture et le PDF identifient les opérations mixtes. Les profils ordinaires UBL B1, M1 et S1 et la ventilation des transactions B2C sont couverts par les tests. Les ventes de biens internationales, les circuits contractuels spéciaux de biens et les ventilations d’encaissement incertaines demandent une vérification. La préférence de TVA de l’émetteur sert de défaut. L’exonération de formation est limitée aux opérations éligibles.

La démonstration privée utilise trois sessions et un carnet fictif. Elle conserve localement les anciennes simulations et utilise une navigation basse sur mobile. Les tests navigateur couvrent le carnet, la sélection multiple, le retour au brouillon, la suppression, la vente d’un produit et une émission de services sur plusieurs jours. Les échanges SUPER PDP restent simulés.

## Composition de la facture et destinataires

La navigation de la recette reprend les cinq emplacements mobiles de Clementplane. Factures occupe le dernier, les paramètres du compte sont dans Profil et les onglets du module restent en haut. Les missions à facturer ouvrent l’éditeur. Les filtres et le suivi partiel/final sont des outils de préparation. La carte suivante contient les coordonnées, les lignes, la référence et les mentions imprimées. Les aides et l’annulation de la saisie sont accessibles sans enregistrer. L’annulation conserve toute version du brouillon enregistrée précédemment.

Le carnet de chaque client contient son e-mail de facturation et des contacts nominatifs facultatifs. Lors d’un envoi direct simulé, le serveur vérifie les adresses autorisées de ce client et fige le destinataire et les copies dans l’historique de transmission. Une transmission par plateforme suit son propre routage. Les noms, fonctions et téléphones du carnet restent en dehors du document.

Dans les paramètres de règlement, le propriétaire peut enregistrer un IBAN de recette. Le coffre PostgreSQL utilise le second facteur et le chiffrement existants. L’aperçu reprend le compte courant. L’émission en fixe la valeur sur la pièce et dans son archive, le PDF et les coordonnées de virement UBL. La démo privée propose deux numéros inventés sélectionnables et conserve seulement le choix de l’exemple pour le réglage. Les anciennes pièces gardent leurs coordonnées d’origine.

La validation porte sur données fictives, dans la démo et dans une base jetable. Avant toute utilisation avec des coordonnées bancaires réelles, les exigences d’exploitation, d’archivage et de gestion des clés décrites dans le dossier du sprint restent ouvertes.

### Détail par intervention

Dans « Contenu de la facture », chaque ligne porte ses jours de prestation ou de livraison, le client final et la ville suivie des deux premiers chiffres du code postal. Le donneur d’ordre reste le client facturé. Une mission reprend ses jours réellement planifiés. Les jours distincts et les périodes continues sont éditables. Une nouvelle ligne sans date peut être enregistrée dans un brouillon. Une émission demande des dates complètes. Les anciens originaux conservent leur présentation et leur date commune. Dans un ancien brouillon groupé, les dates ambiguës sont à compléter.

Une référence client ou bon de commande suffit pour le parcours courant. Le circuit prévu par certains contrats reste accessible dans les options particulières. La préférence « Exonéré » conserve les règles du régime de formation. Le serveur conserve les contacts partageant une boîte et vérifie chaque adresse choisie. Le sélecteur et la préparation de l’e-mail regroupent les adresses identiques, y compris si la casse diffère.

La recette couvre les deux origines de mission, la prévisualisation, le PDF, les périodes UBL par ligne et la distinction entre le client facturé et le client final. Les transmissions de la recette sont simulées.

### Choix du client lors de l’ajout de missions

Le formateur coche les missions du même client, puis clique sur « Ajouter les sessions sélectionnées » sous la liste, juste avant « Contenu de la facture ». Si une sélection attend encore, l’enregistrement, l’aperçu et l’émission ramènent le formateur à ce bouton. Il peut aussi effacer sa sélection. Le premier ajout reprend le client de facturation lié à l’OF dans Mes contacts ou, à défaut, une fiche correspondant sans ambiguïté au nom du donneur d’ordre. Le bouton « Choisir un autre client » ouvre le sélecteur. Ce changement est conservé lors d’un ajout ultérieur et à la réouverture du brouillon. Une facture saisie sans mission dispose du sélecteur habituel.

## Relancer un client et suivre un litige ou un impayé

Dans **Factures**, ouvrir **Suivi** sur la ligne de la facture et choisir **Relancer le client**. Le destinataire, l’objet et le message sont modifiables. **Simuler l’envoi maintenant** enregistre immédiatement une relance datée dans l’historique de recette. Annuler laisse l’historique intact.

**Signaler un litige ou un impayé** suspend les relances de cette facture à la confirmation. Pendant le suivi, le formateur peut enregistrer un encaissement, joindre un justificatif ou ajouter une **note interne**. Une note consigne par exemple un appel ou un accord. Elle reste consultable par les personnes habilitées à la facturation de l’entreprise. La saisie de nouvelles échéances de suivi est retirée. Les anciennes dates restent visibles dans l’historique, sans rappel programmé. La date de jugement reste disponible pour les procédures collectives.

**Terminer le suivi** demande un motif. Si un solde reste dû, la confirmation autorise de nouveau les relances manuelles. Pour enregistrer un règlement, utiliser **Enregistrer un paiement**. Les notes et les justificatifs restent accessibles après la fin du suivi.

### Avant une deuxième relance simulée

Dans **Factures → Suivi → Relancer le client**, la dernière simulation de la facture s’affiche avec sa date, son heure de Paris et l’adresse choisie. En l’absence de relance, le formulaire le précise. Le destinataire reste modifiable. Si une autre session a déjà relancé cette facture ou si son solde a changé, recharge la fiche pour vérifier les nouvelles informations. Un litige ouvert ou un solde nul suspend la relance. La simulation ne transmet aucun message.

### Comprendre le suivi de transmission

Dans **Factures**, ouvre une pièce émise puis descends jusqu’à **Transmission**. Le bouton **Actualiser le suivi** relit les informations enregistrées pour cette pièce. Il ne dépose aucune facture. Les étapes les plus récentes apparaissent en premier, à l’heure de Paris.

| Message | Ce que tu peux faire |
| --- | --- |
| Dépôt à vérifier | Attends le rapprochement. Évite de déposer à nouveau la pièce. |
| Dépôt reçu | L’accusé est enregistré. Actualise le suivi pour consulter les prochains contrôles. |
| Dépôt refusé | Vérifie la pièce. La simulation a conservé le refus initial. |
| Pièce rejetée après le dépôt | Consulte l’historique pour distinguer l’accusé de réception du rejet ultérieur. |

Ces informations concernent le parcours de test. L’enregistrement d’un paiement reste indépendant de la transmission.

## Rattachement individuel à SUPER PDP en recette

Dans **Facturation → Paramètres de facturation → Transmission**, le propriétaire d’une entreprise fictive peut répéter le parcours d’autorisation. Le pilote privé doit être ouvert pour ce compte. La session de recette doit avoir validé le second facteur.

Le bouton **?** à côté de **Relier mon entreprise à SUPER PDP** ouvre et referme l’aide sans lancer le rattachement. Elle distingue l’entreprise émettrice de l’OF client. Dans le [parcours réel prévu](https://www.superpdp.tech/documentation/4/#authorization-code), chaque entreprise donne son accord sur une page SUPER PDP avant le retour automatique dans Clementplane. Une nouvelle autorisation peut être nécessaire après expiration ou retrait. Les essais locaux ne déclenchent aucune redirection.

1. Vérifier la dénomination et le SIREN de l’émetteur, puis choisir **Simuler le rattachement**. L’essai se limite à l’émission. Les adresses de réception restent inchangées.
2. Choisir **Annuler la demande**, **Tester un autre SIREN** ou **Simuler mon accord**. Un refus ou un SIREN différent laisse l’entreprise sans lien. Aucune application à créer par le formateur et aucun identifiant à copier.
3. En cas de coupure pendant la confirmation, choisir **Relire le statut**. Une seule confirmation peut aboutir. La page affiche le résultat enregistré pour ce compte et cette entreprise.
4. Pour déconnecter, choisir **Retirer le lien fictif** puis **Confirmer le retrait**. Aucun document n’est supprimé. Pour rattacher de nouveau l’entreprise, simuler un nouvel accord.

La page de recette n’utilise aucun compte SUPER PDP et ne donne aucun droit de transmission. Une demande en cours expire après cinq minutes ou lors d’un changement de session. Le retrait du pilote efface le rattachement fictif. La réinscription ne le réactive pas.

### Démonstration hors ligne du 18 décembre 2026

Générer le fichier dans un emplacement neuf avec `node tests/billing/pilot_demo.mjs Clementplane-Demo-Pilote.html`. Le menu **Mes OF** donne accès aux contacts fictifs depuis les trois profils. Chercher un organisme ou une personne, ouvrir sa fiche puis changer de profil. Le compte hors pilote conserve ses contacts sans voir la facturation. La démonstration se limite à la consultation de ces fiches. Les profils pilotes retrouvent la même aide **?** dans la liste des factures et dans **Transmission**.

## Choisir une plateforme et comprendre la réforme

**Recette privée du 18 décembre 2026.** Les écrans, la déclaration de dépôt et les fichiers sont fictifs. Aucun formateur réel ne doit déposer ces pièces sur une plateforme.

### Accéder au guide

Depuis **Facturation → Paramètres de facturation → Transmission**, le lien **En savoir plus sur la facturation électronique** ouvre directement la question **Facturation électronique · Quelle plateforme choisir ?**. Le retour en haut et en bas de l’article ramène à la même entreprise et au panneau Transmission. Le rattachement reste facultatif. Une saisie non enregistrée reste soumise à la protection habituelle de navigation.

Le guide est aussi accessible par **Mon profil → Paramètres → Aide et découverte → FAQ**. Tester la recherche avec « plateforme agreee », « TVA » ou « UBL ». L’accès à l’article suit l’habilitation au pilote et le contexte formateur. Un lien direct ne déverrouille aucun accès. La FAQ générale reste accessible aux autres comptes.

Le guide suit une prestation fictive de 300 € et propose trois situations à ouvrir, deux circuits de transmission et trois questions avec réponses. Les sources publiques sont accessibles sur demande. Supports à revoir si le calendrier ou les règles évoluent. Consulter le [calendrier](https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation), [TVA](https://www.impots.gouv.fr/professionnel/questions/je-nemets-pas-de-facture-ou-je-facture-sans-tva-suis-je-concerne-par-la), [attestation de formation](https://entreprendre.service-public.gouv.fr/vosdroits/R19113) et [liste des plateformes](https://www.impots.gouv.fr/je-consulte-la-liste-des-plateformes-agreees).

### Essayer une transmission manuelle

Le choix se fait pour chaque pièce relevant du circuit plateforme. L’utilisation des brouillons et des encaissements ne dépend pas du rattachement. Pour comparer les deux parcours, utiliser deux factures distinctes.

1. Sans rattachement, ouvrir une pièce émise éligible. **À transmettre** indique que le dépôt reste à effectuer. Choisir **Gérer ce dépôt moi-même**, puis **Préparer le XML pour ma plateforme**. Vérifier la compatibilité avec les imports de factures de vente avant tout usage futur.
2. Télécharger le XML UBL de test. L’original préparé reste récupérable dans ce parcours jusqu’à la déclaration du dépôt. Le téléchargement ne marque aucune remise. Après une coupure, relire le dépôt avant de poursuivre.
3. Simuler une confirmation en indiquant une date comprise entre l’émission et aujourd’hui et une référence fictive. Vérifier les valeurs avant validation. **Dépôt manuel déclaré** est une indication du formateur, sans preuve de réception ni effet sur le solde. Les retours et les déclarations éventuelles restent à contrôler sur la plateforme choisie.
4. Dans la démo autonome, passer par **Transmission** ou **Mon profil → Paramètres → FAQ**. Elle partage l’article du module. La préparation du XML y est illustrée sans générer un fichier utilisable. L’actualisation réinitialise tous les essais.

### Protections et limites de la recette

Le script isolé 044 exige la base de test. La réservation du circuit et la déclaration manuelle sont conservées séparément des événements de plateforme. Une contrainte unique arbitre aussi deux choix concurrents. Une seconde validation identique relit la première. Une date ou une référence contradictoire est refusée. Le contrôle ne peut pas empêcher un double dépôt effectué en dehors de Clementplane.

Le choix réservé et la déclaration demeurent verrouillés pour cette pièce en recette. Avant ouverture réelle, traiter les corrections et abandons de dépôt, les essais d’import chez les plateformes retenues et les contrôles métier. Aucune nouvelle adresse de réception, délégation ou souscription n’est créée par la lecture du guide.

### Retrouver les pièces hors de Clementplane · 18 décembre 2026

Le script 045 de la base jetable ajoute à l’export du propriétaire authentifié avec un second facteur les fichiers XML réservés et leur état. L’inventaire passe en version 2. Les copies précédentes restent lisibles. Un XML réservé sans dépôt déclaré garde deux champs vides pour la date et la référence. Après déclaration, le même fichier accompagne la date et la référence saisies. Cette déclaration du formateur ne prouve ni la réception ni la lecture par le client.

La copie de transfert contient le XML figé et le fichier `handoff.json` associé au même identifiant de pièce. La vérification contrôle l’entreprise, l’absence de circuit concurrent, la phase, les dates, les références et les empreintes avant la première écriture. L’inventaire sert à détecter une copie incohérente. L’authentification de l’ensemble nécessite toujours le reçu de la sauvegarde indépendante. Aucun dépôt externe ne découle d’un export.

La démo autonome permet aussi de tester le suivi depuis la liste des factures. Le filtre sur la date d’émission recalcule les cinq indicateurs. La recherche, le tri et les filtres de statut modifient seulement la liste. Une relance fictive, une note et la clôture du suivi laissent le reste dû inchangé. Les essais sont effacés à la fermeture ou à la réinitialisation.

### Un nouveau client après le rattachement · 18 décembre 2026

Le rattachement concerne l’entreprise qui émet la facture. Tant que son autorisation est active, ajouter un organisme de formation ne nécessite pas de nouvel accord de l’émetteur. Son client garde sa plateforme de réception. La fiche client, le consentement au PDF par e-mail, la vérification d’une adresse et la remise d’une facture sont des opérations distinctes.

- Dans les paramètres, vérifier la mention « (Plateforme agréée de facturation électronique) » sous le titre et ouvrir l’aide. La FAQ reprend le cas d’un nouvel organisme. [Fonction de l’annuaire selon la DGFiP](https://www.impots.gouv.fr/sites/default/files/media/1_metier/2_professionnel/EV/2_gestion/290_facturation_electronique/fiches_reforme/fiche-1_f.pdf).
- Dans le module intégré, ajouter un client professionnel français après le rattachement fictif. La rubrique Transmission indique les champs à vérifier. L’adresse reste signalée comme non contrôlée dans l’annuaire. Une fiche enregistrée laisse inchangés l’autorisation du vendeur et les dépôts. Les contrôles de la facture restent du ressort du serveur. Aucun appel à l’annuaire réel.
- Dans la démo autonome, passer par Nouvelle facture puis Créer un nouveau client. Pour cet exemple de facturation entre entreprises françaises, essayer une adresse unique, plusieurs services ou aucune adresse. Si un choix manque, le brouillon reste disponible. Modifier le nom du client annule le choix du service. Pour un client ayant plusieurs services, le choix reste propre à chaque facture. La reprise du brouillon retrouve le service choisi. Après émission fictive, la fiche reste disponible pour la mission suivante du même profil, jusqu’à réinitialisation. Les trois résultats proviennent d’exemples locaux choisis par le testeur.
- Dans la base de recette, simuler la perte de la réponse après réservation du fichier puis après déclaration du dépôt manuel. Une lecture du statut est alors proposée avant toute nouvelle action. La relecture récupère le fichier réservé puis la référence déjà enregistrée. Ce scénario ne démontre aucune garantie de dédoublonnage d’un prestataire externe.

### Trouver le destinataire par SIREN · 18 décembre 2026

**Parcours intégré dans la recette isolée.** Dans la fiche d’une entreprise française, saisir un SIREN de test. L’adresse de réception électronique est distincte du contact e-mail. Aucune inscription et aucun envoi ne découlent de la recherche. Les exemples ci-dessous sont chargés par le scénario Chromium dans la base temporaire.

| SIREN fictif | Annuaire fictif | Résultat attendu |
| --- | --- | --- |
| 000000009 | Une adresse active et une ancienne | Le champ vide est complété. La saisie manuelle reste prioritaire si elle a commencé. |
| 000000010 | Deux services actifs et une ancienne adresse | Choisir le service sur chaque facture. Rouvrir le brouillon pour retrouver ce choix. Le service de la facture précédente ne devient pas celui du client. |
| 000000011 | Adresse inactive | Corriger la fiche ou conserver le brouillon. Une panne affiche une proposition de relecture distincte de l’absence de destinataire actif. |

Changer de client efface le service de la facture en cours de saisie. Modifier le SIREN, le pays ou le type du client dans sa fiche réinitialise l’adresse de réception et la vérification fiscale dans le formulaire. L’enregistrement est explicite. Avant l’émission, le serveur vérifie la portée du choix et l’activité de l’adresse. Pour un choix périmé, corriger la destination puis recommencer le contrôle. Aucun numéro n’est consommé en cas de refus. Le XML émis conserve l’adresse retenue dans le champ EndpointID du client.

**Démo autonome.** Depuis Nouvelle facture, choisir Créer un nouveau client, puis Plusieurs services. Après le choix du service, utiliser Simuler une coupure, puis Relire l’annuaire fictif. Vérifier la reprise du choix et l’adresse affichée sur la pièce. Les noms de services de la démo sont fictifs. L’annuaire réel ne fournit pas nécessairement ces libellés.

### Vérifier le client avant de numéroter la facture · 18 décembre 2026

**Module intégré en recette.** Ouvrir une facture liée à une mission, puis cliquer sur « Vérifier avant émission ». La dernière étape rappelle le client, le SIREN disponible, le nom imprimé s’il diffère et l’adresse du service retenu dans l’annuaire fictif. La confirmation fige la pièce de test. Aucune transmission ne suit automatiquement.

- Fermer la fenêtre avec « Continuer l’édition », la croix ou la touche Échap avant de choisir un autre client. Choisir un client ou conserver explicitement le précédent pour réactiver l’aperçu, l’enregistrement et le contrôle. Le choix d’un autre client retire l’adresse propre à l’ancienne facture.
- Une relecture de l’annuaire ferme aussi la confirmation. Si la recherche du service sélectionné est interrompue, conserver le brouillon ou relire l’annuaire. Une fois la lecture réussie, vérifier à nouveau la facture.
- Si une autre session modifie la fiche du client après le contrôle, la numérotation est refusée. Le formulaire recharge les coordonnées et conserve les saisies. Vérifier les coordonnées adaptées à cette facture, le cas échéant, puis recommencer le contrôle.

**Démo autonome.** Avec Camille, ouvrir Missions et garder deux brouillons, un pour le défibrillateur et un pour le SST. Donner à chacun sa référence et choisir des services différents. Reprendre chaque brouillon depuis sa mission ou depuis Facturation. Supprimer l’un requiert une confirmation et libère seulement sa mission. L’autre garde ses données et son destinataire. La démo conserve les brouillons en mémoire par profil jusqu’au rechargement ou à la réinitialisation. Seul le module intégré gère plusieurs missions sur une facture et le contrôle de version côté serveur.

### Quand le service de réception change · 18 décembre 2026

**Essai dans la démo autonome.** Avec Camille, ouvrir Facturation puis Nouvelle facture. Sélectionner « Institut des Deux Services », choisir « Service formation » et émettre en simulation. Dans Transmission, cliquer sur « Simuler une adresse inactive ». La pièce conserve le même numéro et la même adresse. Les deux modes de dépôt restent bloqués.

Créer une seconde facture pour le même institut. Le service formation est indisponible et le service comptable exige un choix explicite. Revenir à la première pièce et cliquer sur « Simuler la réactivation ». Sa destination initiale est de nouveau utilisable. Ce bouton ne modifie que l’exemple en mémoire. Un formateur ne peut pas réactiver l’adresse de son client dans l’annuaire réel.

**Module intégré dans la recette isolée.** L’encadré Transmission affiche l’adresse inscrite sur la facture émise. Si ce service est désactivé avant la première préparation, vérifier la destination avec le client. Modifier sa fiche ne réécrit pas la facture. Une réponse perdue après réservation appelle une relecture du dépôt. Le XML réservé est alors récupérable à l’identique. Aucun accusé de réception ne résulte de ce téléchargement.

### Choisir entre entreprise et établissement · 18 décembre 2026

**Démo autonome.** Avec Camille, ouvrir Facturation → Nouvelle facture et choisir « SUPER PDP · exemple public » en bas de la liste des clients. Sélectionner l’établissement, enregistrer le brouillon, puis le rouvrir. Créer un deuxième brouillon avec l’entreprise et vérifier que chaque brouillon garde son propre choix. Aucun choix n’est imposé. La démo reprend deux adresses observées le 18 décembre et fonctionne hors ligne. Le rechargement du fichier efface les brouillons de cette démo.

**Recette intégrée.** Dans Clients, ouvrir la fiche de l’exemple avec Modifier. Cliquer sur le bouton de consultation pour afficher les adresses disponibles et leur source. La consultation laisse la fiche inchangée. Sur la facture, relancer la consultation puis sélectionner l’adresse convenue avec le client. Le SIRET identifie un établissement, sans préciser quel service traite les factures.

À la réouverture du brouillon, vérifier de nouveau l’adresse. En cas de coupure, elle reste visible avec la mention « à vérifier ». Changer de client retire la sélection de la facture en cours de saisie. L’exemple public est réservé aux brouillons. Pour essayer l’émission fictive, utiliser « Institut des Deux Services » dans la démo autonome.

## Édition et émission du 22 décembre 2026

Le [guide d’essai](GUIDE_FORMATEUR.md) couvre les changements validés dans l’espace privé puis intégrés au module de la branche. La sélection des missions et la saisie des dates restent indépendantes. Les dates reprises sont des copies modifiables. Changer la nature de la ligne efface une copie automatique encore intacte. Aucune reprise automatique de tarif, de texte, de lien de mission ou de lieu.

Le délai est calculé à partir du jour à Paris, en jours civils, y compris au changement d’heure. Le choix du client remplace le délai par défaut quand il est renseigné, y compris pour zéro. Une date manuelle est propre à la pièce. La fenêtre indique le total calculé par la même procédure que l’aperçu. Les erreurs à corriger apparaissent dans le formulaire. Fermer la fenêtre ou interrompre la connexion avant confirmation oblige à refaire la vérification.

Le [script 050](../../../supabase/operations/billing/050_line_notes.sql) ajoute le champ facultatif `line_note` des lignes sur la base de recette. Le texte reste distinct de la désignation. L’émetteur le retrouve sur la facture et l’avoir préparé, dans la note de ligne UBL et dans le PDF. Les pièces archivées gardent leurs octets initiaux. Le script exige une base de recette déjà initialisée, sans migration automatique de déploiement.

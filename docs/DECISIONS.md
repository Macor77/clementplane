# DECISIONS — Clementplane

Version : 0.20  Dernière mise à jour : 27/08/2026

------------------------------------------------------------------------

# Objectif

Ce document recense les décisions d'architecture et de conception qui
structurent durablement Clementplane. Chaque décision est conservée afin
d'expliquer les choix effectués et d'éviter de revenir sur des
arbitrages déjà validés.

------------------------------------------------------------------------

# Sprint 6 --- Moteur de missions

## Décision 1 --- Une mission est indépendante des formateurs

Une mission peut être créée, enregistrée et modifiée avant même qu'un
formateur soit sélectionné.

**Pourquoi ?**

-   préparation en amont ;
-   recherche plus tardive ;
-   meilleure flexibilité.

------------------------------------------------------------------------

## Décision 2 --- Distinction Option / Mission

Le statut **Accepté** représente une **Option**.

Le statut **Affecté** représente une **Mission confirmée**.

Une acceptation ne bloque jamais automatiquement le planning.

------------------------------------------------------------------------

## Décision 3 --- Une Option ne pénalise pas les recommandations

Un formateur ayant accepté une proposition continue :

-   à apparaître dans les recherches ;
-   à recevoir d'autres propositions ;
-   à conserver le même score.

------------------------------------------------------------------------

## Décision 4 --- Une Mission bloque le planning

Une mission affectée rend le formateur indisponible sur les dates
concernées.

Cette indisponibilité est calculée automatiquement.

------------------------------------------------------------------------

## Décision 5 --- Confidentialité entre organismes

Un organisme de formation ne doit jamais connaître :

-   les clients d'un autre OF ;
-   ses missions ;
-   ses propositions ;
-   le nombre d'options concurrentes.

En cas de conflit, seul un statut neutre est affiché.

------------------------------------------------------------------------

## Décision 6 --- Planning calculé

Le planning est construit à partir de :

-   trainer_availability ;
-   mission_formateurs ;
-   mission_dates.

Les états **Option** et **Mission** ne sont jamais enregistrés dans
`trainer_availability`.

------------------------------------------------------------------------

## Décision 7 --- Une seule source de vérité

Chaque donnée est stockée une seule fois.

Les vues de l'application déduisent ensuite les états nécessaires.

------------------------------------------------------------------------

## Décision 8 --- Une seule affectation

Une mission ne peut posséder qu'un seul formateur affecté.

Cette règle est garantie :

-   par la logique métier ;
-   par une contrainte SQL.

------------------------------------------------------------------------

## Décision 9 --- Gestion automatique des conflits

Lorsqu'un formateur est affecté à une mission, toutes les autres
propositions acceptées en conflit deviennent :

`indisponible_affecte_ailleurs`

Si le conflit disparaît, elles reviennent automatiquement à :

`accepte`

------------------------------------------------------------------------

## Décision 10 --- Développement incrémental

Chaque sprint doit produire une fonctionnalité immédiatement
exploitable.

La documentation est mise à jour avant la clôture du sprint.

------------------------------------------------------------------------

# Principes conservés

-   simplicité d'utilisation ;
-   séparation des responsabilités ;
-   architecture modulaire ;
-   confidentialité par défaut ;
-   préparation au SaaS multi-organismes ;
-   priorité à la valeur métier.


------------------------------------------------------------------------

# Décisions Sprints 8 à 10

## Décision 11 — Un compte peut avoir plusieurs espaces

Un même utilisateur peut être membre d'un organisme, formateur, ou cumuler les deux rôles. Le changement d'espace ne nécessite pas plusieurs comptes d'authentification.

## Décision 12 — Profil global et données privées OF sont séparés

Un OF ne doit pas pouvoir imposer à tous les autres organismes les informations privées qu'il conserve sur un formateur. Avant revendication, la localisation peut être propre à la relation OF / formateur. Après revendication, les données globales pilotées par le formateur deviennent la référence.

## Décision 13 — Les compétences et le matériel utilisent des référentiels

Les saisies sont normalisées par des catalogues partagés. Le moteur historique reste compatible afin d'éviter une refonte risquée avant la bêta.

## Décision 14 — Plusieurs options peuvent coexister

Plusieurs formateurs peuvent accepter la même mission. Une acceptation n'est pas une affectation définitive. L'OF conserve le choix final.

## Décision 15 — Affecter un formateur clôt les autres options

Lorsqu'un formateur est affecté, les autres propositions/options encore actives de cette mission passent à **Mission pourvue ailleurs**. Cette opération doit être atomique pour garantir la cohérence de la base.

## Décision 16 — Une modification de mission peut exiger une revalidation

L'OF peut modifier la mission, mais un formateur déjà engagé ne doit pas être considéré comme ayant accepté automatiquement les nouvelles conditions. Si son accord est requis, son état devient **Revalidation en attente** et toute confirmation d'affectation est bloquée jusqu'à sa réponse.

## Décision 17 — Les actions et commentaires métier sont historisés

Acceptation, refus, désistement, affectation, clôture et revalidation doivent rester traçables avec l'auteur et, lorsqu'il existe, le commentaire associé.

## Décision 18 — Les missions annulées restent dans Missions, pas dans le planning

Le planning sert à piloter l'activité opérationnelle. Une mission annulée doit rester retrouvable dans le listing Missions mais ne doit plus encombrer le calendrier.

## Décision 19 — Suppression du statut Brouillon

Une mission créée est immédiatement une mission métier **À pourvoir**. Le statut `brouillon` est supprimé du modèle afin d'éviter un parcours parallèle sans utilité opérationnelle.

# Décisions Sprint 11

## Décision 20 — L'action métier et le canal de communication sont distincts

L'OF doit pouvoir enregistrer une action dans Formaplane tout en choisissant comment le destinataire sera informé. L'E-mail Formaplane est proposé par défaut lorsqu'il est pertinent, mais un canal externe peut être déclaré.

## Décision 21 — Un formateur sans compte peut répondre aux sollicitations prévues pour lui

La création d'un compte ne doit pas être un préalable systématique à l'acceptation ou au refus d'une proposition ou d'une revalidation. Le parcours public reste limité à l'action autorisée.

## Décision 22 — Les e-mails doivent ramener au contexte métier

Lorsqu'un utilisateur possède un espace Formaplane, les boutons d'e-mail doivent viser la mission ou la page utile plutôt qu'un accueil générique.

## Décision 23 — Une mission pourvue ferme les autres engagements concurrents

Dès qu'un formateur est affecté, les autres formateurs ne doivent plus pouvoir accepter ou revalider une place devenue indisponible.

## Décision 24 — Le formateur peut se désister même après affectation

Un formateur doit pouvoir signaler son désistement depuis Formaplane qu'il soit encore en option ou déjà affecté. Un désistement après affectation libère la mission afin que l'OF puisse la réaffecter.

## Décision 25 — Les communications doivent favoriser l'adoption sans bloquer le métier

Lorsqu'un destinataire n'a pas encore de compte, Formaplane peut l'inviter à créer son espace après l'action principale, sans rendre cette inscription obligatoire pour traiter la sollicitation.

------------------------------------------------------------------------

# Décisions Sprints 12 à 20

## Décision 26 — Les disponibilités restent consultables en permanence

Le partage par e-mail sert à signaler une mise à jour. Clementplane reste la source de vérité consultable par les organismes partenaires.

## Décision 27 — Le partage de disponibilités est protégé côté serveur

Le délai anti-spam ne repose pas uniquement sur l’interface. Le contrôle du délai de 20 jours utilise l’historique serveur du couple formateur + destinataire.

## Décision 28 — Les réseaux OF restent privés

Un organisme ne doit jamais disposer d’une vision du réseau interne d’un autre organisme.

## Décision 32 — Les déclarations de disponibilité OF et formateur restent séparées

La disponibilité globale déclarée par le formateur et la disponibilité déclarée localement par un OF sont deux données métier distinctes.

Pour un OF donné, lorsque les deux déclarations existent, la plus récemment modifiée détermine l'état effectif affiché. Une modification du formateur peut donc prendre le dessus sur une déclaration locale de l'OF.

La déclaration locale n'est jamais supprimée par cette priorité. L'OF peut réaffirmer directement sa propre déclaration depuis son interface. Une modification faite par un OF reste limitée à cet OF et ne modifie ni le formateur ni les autres organismes.

Les états calculés liés aux missions et aux conflits de planning restent distincts des déclarations de disponibilité.

## Décision 29 — Les tests automatisés ne doivent jamais détruire la production

Les scénarios nécessitant des écritures destructives doivent utiliser un environnement E2E séparé. La référence Supabase de production est explicitement protégée.

## Décision 30 — L’instrumentation produit reste légère

`product_events` mesure les usages utiles au pilotage sans enregistrer de données matérielles inutiles.

## Décision 31 — Clementplane reste une seule application web

La version mobile installable est une PWA. Il n’est pas créé de second produit natif Android/iOS à maintenir en parallèle.

## Décision 32 — Les données métier ne sont pas synchronisées hors connexion

Le service worker peut conserver le shell et les ressources statiques. Les réponses Supabase ne doivent pas être présentées comme une base métier offline synchronisable.

## Décision 33 — L’installation PWA est liée à l’appareil

L’état d’installation n’est pas stocké comme un attribut global du compte Clementplane. Un utilisateur changeant de téléphone peut recevoir une nouvelle proposition d’installation.

## Décision 34 — Fermer l’invitation ne vaut pas refus définitif

Lorsqu’un utilisateur ferme l’invitation PWA sans installer, Clementplane peut la reproposer après 7 jours.

## Décision 35 — L’adoption PWA se mesure par l’usage réel

L’indicateur principal est le nombre d’utilisateurs ayant effectivement ouvert Clementplane en mode PWA, ainsi que la répartition PWA / navigateur.

## Décision 36 — La documentation fait partie de la définition de terminé

Un sprint ne peut pas être clôturé avant la mise à jour de la documentation, de la roadmap, du changelog, de la version affichée et de la rubrique « Découvrir Clementplane » lorsque le sprint l’exige.


## v0.21.1 — livrée le 6 octobre 2026

Modèle privé distinct retenu pour éviter d’étendre les permissions et triggers du modèle OF. Dates JSON validées serveur pour une mutation atomique ; UUID stable pour les retries ; revision optimiste. L’engagement ne prouve ni réalisation ni paiement. Dernière modification OF/formateur reste la règle de disponibilité déclarée hors engagements. Version cible v0.21.1. Clôture obligatoirement conforme à docs/ROADMAP.md ; production après accord.


## V1.2 — État du 15 octobre 2026

Calendrier séparé « Prénom Nom — Clementplane » confirmé par Vincent ; pas de choix agenda principal dans ce sprint. Ouverture générale autorisée le 14 octobre, après recette réelle et acceptation des réserves PWA installée/droits avancés. Mandat de clôture explicite le 15 octobre. Les anciens refus ou restrictions de recette ne constituent plus des blocages de déploiement. Les justificatifs de gouvernance manquants restent distincts des réserves de recette acceptées.

## Correctif V1.2.1 — 15 octobre 2026

Disponibilités : confirmation serveur, messages de session/réseau et reprise. Aucun changement SQL, RLS, API serveur ou traitement de données. Livraison et preuves : docs/sprints/v1.2.1/CLOSURE.md.


## V1.2.3 — 22 octobre 2026

La notification de réponse doit être enregistrée transactionnellement côté serveur pour les deux parcours. En cas de doute après soumission fournisseur, vérifier avant renvoi pour éviter les doublons. Pas de rattrapage historique ni changement de la règle accepter/affecter.

## V1.2.4 — Confirmation manuelle de revalidation
L’OF peut enregistrer un accord reçu hors Clementplane, même après envoi d’un e-mail. RPC `confirm_mission_change_for_organization` : vérification OF actif, réponse ciblée en attente, journal auteur/canal, conservation de l’affectation. Dossier et preuves : `docs/sprints/manual-revalidation/`. Tests : `node scripts/testing/manual-revalidation-sql.mjs`, scénario navigateur `11-manual-revalidation.spec.js`.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Décision technique de reprise : isoler le stockage et les workers Microsoft pour préserver Google ; mutualiser uniquement projection, identité Clementplane et chiffrement. Réponses de création ambiguës : récupération par propriété puis arrêt sans duplication si absence non établie. Autorisation générale de Vincent le 28 octobre pour développement/livraison, avec gate explicite de recette Microsoft avant ouverture ; aucune réserve auto-acceptée.

## Outlook — pilote restreint autorisé le 28 octobre 2026

Vincent accepte explicitement de reporter le test Microsoft 365 professionnel après mise en production avec une cliente désignée. Pilote limité par liste serveur en mode testing, carte invisible aux autres comptes et promotion publique masquée. PR #19 fusionnée ; configuration et preuve dans `sprints/outlook-calendar-sync/PILOT.md`. Ce mandat ne vaut ni validation professionnelle ni ouverture générale ni clôture. Origine de production canonique avec www, alignée avec la redirection Vercel préexistante. Version stable 1.2.4 conservée jusqu'à livraison finale 1.3.0. Aucun message envoyé.

## V1.3 — 12 novembre 2026 : réalisation déclarative et cloisonnement
Décisions produit validées par Vincent dans le mandat joint : seul le formateur écrit ; partage automatique après sauvegarde pour les missions OF, privé intégral pour les personnelles ; aucune notification. Une session = un groupe multidate, jamais une simple journée. Dates passées ≠ réalisations. Les dépenses restent hors des données partagées au niveau physique/API. Distance Haversine non utilisable comme kilométrage réel. Choix technique : snapshot du tarif source, montant déclaré séparé, deux tables, RPC atomique, révision/idempotence. Périodes et cas limites documentés dans `sprints/v1.3/DESIGN.md`. Version cible 1.3.0, aucune autorisation de production déduite des anciens sprints.

## Décision — Origine officielle des installations et e-mails, 12 novembre 2026

Les nouvelles installations proposées par Clementplane et les liens automatiques des e-mails de nouveautés ciblent `https://app.clementplane.fr`. Le serveur ignore `appBaseUrl`, même envoyé par un ancien client. Les déploiements individuels restent accessibles pour recette, sans proposer leur installation via le bouton intégré. Les anciennes installations figées nécessitent un accompagnement ponctuel ; aucune promesse de migration automatique entre domaines. Pas de nouveau traceur d’origine, ni d’envoi de communication implicite.

## V1.3.2 — Simplification validée le 14 novembre 2026
Vincent remplace le choix de plusieurs groupes par mission : désormais une mission = une session = un groupe. Intitulé non modifiable dans le bilan, retrait effectifs/heures prévus, totaux jours/heures réels sans conversion automatique. Les anciens groupes ne sont ni fusionnés ni supprimés. Production/migration autorisées après recette. Aucun envoi de communication.


## V1.4.0 — dépenses privées, 15 novembre 2026
Vincent valide le candidat puis autorise sa mise en production. Choix technique : lignes JSONB dans la table privée existante, centimes entiers, total serveur et archive immuable des saisies antérieures. Ancien montant inconnu conservé comme null, jamais inventé à zéro ; protection des anciens clients. Aucun changement de Mes statistiques, des autres champs ni du principe une session = un groupe. Aucun envoi implicite. Dossier sprints/v1.4.0/.


## V1.5.0 publiée — 16 novembre 2026

Vincent confirme « Inclus dans le total » le 16 novembre : les lignes de participation partielle sont un sous-ensemble du total existant, jamais additionnées. Jours/heures indépendants, sans conversion ; pas d’heures-stagiaires calculées. Les anciens bilans multigroupes restent modifiables selon leur structure historique ; le nouveau détail vise les bilans à un groupe.

## V1.5.1 — Aide contextuelle du bilan, 16 novembre 2026

Alléger la saisie sans supprimer l’information : boutons « ? » par rubrique et pour le kilométrage, fenêtre modale native, présentation basse sur mobile. Les libellés, unités, mentions de visibilité, comptage des apprenants, erreurs et avertissements liés aux données restent directs. Aucun champ ni règle de calcul ne change ; aucune migration. Le volet des présences partielles et la consultation OF conservent leur fonctionnement.

Publication V1.5.1 autorisée explicitement le 16 novembre : « Vas-y. Tu peux mettre en production. » PR #26 fusionnée ; aucune migration, opération Supabase ou communication externe. Détails de preuve dans sprints/v1.5.1/PRODUCTION.md.

## V1.6.0 — Décision de Vincent, 16 novembre 2026

Les personnes partiellement formées sont exclues du champ principal, renommé Apprenants entièrement formés. Deux décomptes indépendants et total dérivé. Cette décision remplace la demande antérieure d’inclusion. Compatibilité technique : stockage inclusif conservé, projection à la lecture/sauvegarde, aucune migration. Les bilans détaillés sans répartition restent historiques tant que le formateur ne précise pas les effectifs. Les durées individuelles préparent une évolution ultérieure, sans livrer un export BPF. Développement puis production explicitement validés par Vincent le 16 novembre 2026 (« Je valide. Tu peux mettre en production. »). PR #27 fusionnée, Vercel et version officielle vérifiés ; preuves dans sprints/v1.6.0/PRODUCTION.md.

## V1.7.0 — Décision de Vincent, 17 novembre 2026

Vincent valide les améliorations mobiles proposées et autorise leur développement. Le CA représente les formations réalisées, pas les encaissements. HT et TTC restent séparés ; les frais privés sont consultables par catégorie puis mission. Les chiffres manquants sont signalés, la liste des bilans incomplets montre leur date de fin. Périodes/filtres, évolution/comparaison et objectif mensuel facultatif complètent la lecture. Développement V1.7.0 autorisé ; aucune autorisation de production de cette version à ce stade. La décision ne modifie ni une session = un groupe ni la séparation des présences complètes et partielles.

## V1.7.0 — Production autorisée, 17 novembre 2026

Après livraison de la candidate, Vincent confirme : « Je valide. Tu peux mettre en production. » Cette autorisation lève le gel de publication de V1.7.0. PR #28 fusionnée avec SHA attendu b3f3144 ; migration des objectifs appliquée seule sous 20261117142308, droits et contraintes vérifiés. Vercel READY sur le SHA de fusion 0ed5582 ; version officielle et service worker contrôlés. Tag/release/ZIP réalisés depuis le commit documentaire exact après Quality, sans envoi de nouveautés.


## Dossier professionnel · candidate du 18 novembre 2026

Les pièces sont déposées par le propriétaire, jamais par un OF pour le compte du formateur. Accès invités isolés et aucun lien de fichier. [Motifs et limites](sprints/v1.8.0/AUDIT.md).

## Dossier professionnel · hébergement de recette et limite de capacité (18 novembre 2026)

Cible de 8 Go de RAM à conserver en développement et pour préparer la production. La location temporaire OVHcloud d2-8 envisagée pour 48 heures et 5 € TTC est suspendue par décision du 18 novembre. Vérifier le stock du VPS-2 Linux en France le vendredi 20 novembre et rendre compte à Vincent avant toute commande. Avant la mise en production, vérifier les pics et les alertes à 70 % et 90 %, chiffrer le coût récurrent et obtenir l’accord de Vincent. [Seuils, récupération et fin de facturation](sprints/v1.8.0/OPERATIONS.md).

## Espace formateur · décision du 3 décembre 2026

Vincent a validé l’Agenda comme accueil, le bandeau fermable, une synthèse repliable et des compteurs dans les menus. Le partage des disponibilités conserve son fonctionnement. Après la recette, il a autorisé la publication de la V1.9.0. [Bilan de publication](sprints/v1.9.0/CLOSURE.md)

## Facturation · décision du 23 décembre 2026

Les premiers utilisateurs factureront avec leurs coordonnées réelles. Préparer un accès limité sur la base définitive. L’ouverture générale étendra les droits en conservant toutes les pièces et leur historique. Les données de simulation restent isolées.

Le titulaire déclare son entreprise. Une invitation seule ou la connaissance d’un SIREN ne crée aucun droit de facturer. Pour un double profil, la vue personnelle dans son OF reprend le même émetteur, les mêmes pièces et la même série. Cette décision ne vaut pas autorisation de déploiement. [Conditions de mise en service](sprints/facturation/PILOTE_PRIVE.md).

La confirmation d’une pièce, la déclaration d’un dépôt et l’enregistrement d’un règlement sont trois opérations distinctes. Le titulaire sélectionne sa plateforme et y dépose lui-même les fichiers. La déclaration reste identifiée comme telle. Le service de rendu reprend exclusivement les données contrôlées par le serveur. La désactivation de l’émission conserve la consultation des originaux pour les titulaires toujours habilités.

## Site vitrine — décision du 30 décembre 2026

Vincent a validé la proposition de refonte et l’intégration SEO/GEO, puis autorisé la préparation autonome. Une candidate consultable précède la publication. Le positionnement couvre les deux publics, les preuves restent réelles et les modules pilotes explicitement restreints. Version app V1.9.0 préservée pendant cette revue ; pas de tag stable ni de clôture avant publication autorisée et vérifiée.


## Site vitrine — autorisation de publication du 30 décembre 2026

Après la relecture commerciale puis mobile, Vincent a demandé : « OK. Vas-y, tu peux produire et mettre en ligne. » La PR #65 est fusionnée sur `cac45dbe2e2480414c781a5de9afb06412d9c735`. Cette autorisation lève la restriction de publication de la candidate ci-dessus. Elle ne modifie pas les droits Outlook/facturation, ne crée aucun groupe WhatsApp et n’autorise aucun e-mail de nouveautés.

Version de livraison éditoriale : tag daté `site-vitrine-2026-12-30`, distinct de la version métier V1.9.0 conservée et de ses tags historiques. Le complément documentaire d’archivage ne justifie pas une nouvelle version applicative. Le programme partenaires reste volontaire et indépendant des livraisons techniques. [Preuves et clôture](sprints/site-vitrine/CLOSURE.md).


## Navigation OF - candidate du 30 décembre 2026

Vincent valide la proposition de navigation OF le 30 décembre 2026 (« Ça me va. GO ! »). Agenda remplace l’accueil, Planning/Missions deviennent ses onglets ; Formateurs reste en premier niveau ; Configuration regroupe compte et réglages ; Aide et ressources regroupe découverte/contact en bas. Carte retirée. Réalisation sur branche V1.11.0, candidate à valider avant publication. Aucun développement ERP ni envoi de communication inclus.

## 30 décembre 2026 — sprint délivrabilité #53

Vincent autorise le développement autonome du périmètre : protection des notifications essentielles, séparation des envois, suivi incidents, relances manuelles et administration. Le programme Formateurs partenaires reste indépendant du calendrier technique. Livraison sur branche/PR, activation des expéditeurs et envois réels distincte. Les factures et relances ont des pauses séparées ; aucune garantie de lecture humaine.

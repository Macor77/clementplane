## 30 décembre 2026 · Positionnement public publié

Clementplane accompagne le quotidien du formateur indépendant, en priorité depuis son téléphone, et les collaborations de l’OF avec son réseau privé. Le site présente des captures réelles de démonstration, l’accès offert au lancement, la facturation offerte en pilote, des guides et le programme volontaire Formateurs partenaires. Google Agenda et Outlook sont décrits selon les connexions accessibles au compte. Aucun prix futur ni accès pilote général n’est promis. [Bilan](sprints/site-vitrine/CLOSURE.md).

# PRD — Clementplane

## Accueil du formateur · V1.9.0

L’Agenda est la première page de l’espace. Les propositions qui demandent une réponse, les bilans à compléter et les documents à renouveler sont accessibles depuis les menus et la zone **À traiter**. Le formateur peut fermer le bandeau de propositions et relancer le parcours de découverte depuis les paramètres. [Bilan V1.9.0](sprints/v1.9.0/CLOSURE.md)

Version : 0.20
Dernière mise à jour : 27/08/2026
État produit après le Sprint 20 terminé et validé.

---

# Présentation

Clementplane est une plateforme de gestion des formateurs destinée aux organismes de formation.

Son objectif est de réduire drastiquement le temps nécessaire pour :

- trouver un formateur ;
- vérifier ses disponibilités ;
- connaître ses compétences ;
- calculer sa proximité avec une mission ;
- affecter le bon formateur.

Le logiciel est développé en priorité pour Alter Prévention, avec une architecture pensée dès aujourd'hui pour une future commercialisation en SaaS.

---

# Le problème

Aujourd'hui, la majorité des organismes gèrent leurs formateurs avec :

- Excel ;
- Outlook ;
- des agendas papier ;
- des fichiers dispersés ;
- leur mémoire.

Les principales difficultés sont :

- retrouver un formateur compétent ;
- savoir s'il est disponible ;
- connaître sa localisation ;
- éviter les doubles affectations ;
- conserver un historique.

---

# Notre vision

Clementplane doit devenir le point d'entrée unique de la gestion des formateurs.

À terme, un organisme ne devra plus avoir besoin de plusieurs outils.

Le logiciel devra couvrir :

- le réseau de formateurs ;
- les disponibilités ;
- les missions ;
- les documents ;
- les échanges ;
- les statistiques.

---

# Public cible

## Aujourd'hui

- Alter Prévention

## Demain

- Organismes de formation
- Responsables pédagogiques
- Coordinateurs
- Planificateurs
- Assistants administratifs

## Plus tard

- Formateurs indépendants
- Administrateurs de plateforme

---

# Proposition de valeur

Clementplane permet :

- de trouver rapidement le bon formateur ;
- de comparer plusieurs profils ;
- de centraliser les informations ;
- de gagner du temps ;
- de réduire les erreurs de planification.

---

# Fonctionnalités disponibles

## Gestion des formateurs

- création
- modification
- suppression
- consultation

---

## Planning

- disponibilités journalières
- notes
- vue mensuelle
- comparaison des formateurs

---

## Recherche

- recherche multicritères
- tri
- filtres
- calcul des distances
- géolocalisation

---

## Géocodage

Le calcul des distances repose sur une Edge Function Supabase.

Le logiciel indique toujours le lieu réellement reconnu.

---

# Fonctionnalités disponibles

Clementplane dispose notamment de :

- création et suivi des missions ;
- recherche et sélection de formateurs depuis une mission ;
- propositions, acceptations et refus ;
- gestion de plusieurs options concurrentes ;
- affectation définitive et prévention des doubles affectations ;
- espace formateur autonome ;
- authentification et espaces multi-rôles ;
- réseau partagé entre plusieurs organismes avec confidentialité ;
- revendication d'un profil formateur ;
- historiques des disponibilités et des actions mission ;
- désistement et désaffectation ;
- revalidation après modification des conditions d'une mission ;
- référentiels de compétences et de matériel ;
- plannings OF et formateur.


# Principes produit

Chaque fonctionnalité doit répondre à au moins un de ces objectifs :

- faire gagner du temps ;
- réduire les manipulations ;
- améliorer la qualité des décisions ;
- limiter les erreurs ;
- préparer les évolutions futures.

Une fonctionnalité qui n'apporte aucune valeur métier ne doit pas être développée.

---

# Critères de réussite

Clementplane sera considéré comme un succès lorsque :

- un organisme pourra préparer une mission en quelques minutes ;
- la recherche d'un formateur deviendra quasi instantanée ;
- les doubles affectations seront évitées automatiquement ;
- les informations seront centralisées dans un seul outil.

---

# Vision long terme

À terme, Clementplane deviendra une plateforme collaborative reliant :

- les organismes de formation ;
- les formateurs indépendants ;
- les missions.

L'objectif n'est pas uniquement de gérer des données, mais de faciliter l'organisation des formations.

---


---

# État produit — v0.20.0

Après le Sprint 20, Clementplane dispose notamment des fonctionnalités suivantes :

- comptes OF, Formateur et double profil ;
- réseaux privés de formateurs par organisme ;
- profils formateurs revendiqués ;
- disponibilités et planning ;
- recherche par disponibilité, distance, compétences et critères métier ;
- création et suivi des missions ;
- propositions, réponses, options et affectations ;
- gestion des principaux événements du cycle de vie des missions ;
- partage des disponibilités avec protection anti-spam côté serveur ;
- carnet de contacts et invitations OF ;
- e-mails transactionnels ;
- espace Admin, statistiques et mini-CRM ;
- page Découvrir avec FAQ, tutoriels et contact ;
- landing page publique ;
- expérience mobile optimisée ;
- PWA installable sur Android et iPhone/iPad ;
- suivi Admin de l’adoption PWA.

## Principe produit

Clementplane doit réduire les doubles saisies et devenir une source de référence commune entre organismes et formateurs, tout en conservant la confidentialité des données propres à chaque organisme.

## Priorité après v0.20.0

Le Sprint 21 doit permettre au formateur de créer lui-même une mission dans son agenda lorsqu’elle lui est confiée par un organisme qui n’utilise pas Clementplane.

L’objectif est que Clementplane puisse devenir son planning professionnel de référence, même lorsqu’il travaille avec des organismes extérieurs à la plateforme.

Le Sprint 22 est consacré à la synchronisation des missions Clementplane vers Google Agenda.


## V1.2 — État du 15 octobre 2026

Le Sprint 22 est livré : calendrier séparé Google, connexion volontaire, missions OF et personnelles, propositions/options, mises à jour et retraits. Outlook, iCloud, écriture dans l’agenda principal, synchronisation bidirectionnelle, BPF et paiement restent exclus.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

En préparation : choix facultatif Outlook personnel/Microsoft 365 professionnel, coexistence Google, calendrier distinct, mêmes règles métier V1.2. Pas de lecture des rendez-vous personnels, pas de bidirectionnel, pas d’invités. Pas de promesse de disponibilité avant recette Entra réelle. Dossier outlook-calendar-sync fait foi.

## V1.3 — Bilans et premières statistiques (préparation du 12 novembre 2026)
Le formateur suit son activité sans imposer un compte à ses donneurs d’ordre. Missions personnelles et confiées : bilan progressif, une session par groupe, journées réalisées explicitement, durées pédagogiques réelles et effectifs agrégés. Les statistiques séparent réalisé et futur confirmé. Définition et règles : `sprints/v1.3/DESIGN.md`. Aucun BPF, facture, rentabilité, identité d’apprenant ni modification d’agenda. Mise en production non encore autorisée.


## V1.4.0 — frais détaillés livrés le 15 novembre 2026
Objectif : remplacer le montant global libre par des dépenses structurées réservées au formateur, sans complexifier les autres champs du bilan. Migration non destructive, total exact et confidentialité conservée. Aucune analyse financière ou modification de Mes statistiques dans ce sprint ; catégories et centimes préparent la suite. Mise en production explicitement autorisée par Vincent après recette. Dossier sprints/v1.4.0/.


## V1.5.0 publiée — 16 novembre 2026

Les personnes partiellement formées font partie du total effectivement formé. Le formateur peut les détailler par effectif et durée dans un volet replié. Une mission reste une session et un groupe.


## Dossier professionnel · candidate du 18 novembre 2026

Candidate V1.8.0 : tenue de dossier et échéances utiles sans partenaire inscrit. PDF/photo et métadonnées manuelles. Les pièces, versions et notes suivent les droits décrits dans le [guide](sprints/v1.8.0/GUIDE.md)

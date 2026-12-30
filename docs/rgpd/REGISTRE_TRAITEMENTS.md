# Registre des traitements — Clementplane

Responsable de traitement : Alter Prévention. Contact : contact@clementplane.fr. Version : 29/08/2026.

| Traitement | Personnes / données principales | Finalité | Base principale | Destinataires / outils | Conservation |
|---|---|---|---|---|---|
| Comptes et authentification | utilisateurs, identité, e-mail, données Auth | créer/sécuriser le compte | exécution CGU, intérêt légitime sécurité | Supabase | vie du compte + délais nécessaires |
| Réseau OF / formateurs | formateurs, identité pro, coordonnées, relation OF, notes/tarifs privés OF | gérer le réseau professionnel | intérêt légitime / exécution du service | Supabase, membres OF autorisés | durée de la relation/besoin professionnel, revue périodique |
| Missions personnelles du formateur | formateur, nom professionnel du client, lieu, dates/horaires, notes et tarif facultatifs | agenda professionnel autonome | exécution du service | Supabase ; seul le propriétaire accède au détail, OF partenaires : indisponibilité neutre | vie du compte et besoin professionnel ; effacement avec le compte, exercice des droits selon procédure |
| Disponibilités et missions | formateurs, OF, planning, propositions, réponses | planification et collaboration | exécution du service / intérêt légitime | Supabase, parties autorisées | durée utile opérationnelle puis historique nécessaire |
| E-mails opérationnels | destinataire, type, statut, identifiants techniques | délivrance, preuve technique, diagnostic | exécution du service / intérêt légitime | Brevo, Supabase | logs techniques max. 12 mois |
| Support / contact | identité, e-mail, message, suivi interne | répondre et suivre les demandes | mesures précontractuelles / intérêt légitime | Supabase, Google Workspace selon besoin | demandes clôturées max. 3 ans |
| Mesure produit | utilisateur, événement, contexte, métadonnées minimisées | comprendre l’usage et améliorer le service | intérêt légitime | Supabase | max. 12 mois |
| Erreurs techniques | utilisateur éventuel, erreur, chemin, user-agent, stack limitée | sécurité et diagnostic | intérêt légitime | Supabase | max. 6 mois |
| Anti-abus formulaire | empreinte SHA-256 IP/e-mail, compteur, fenêtre | prévenir spam et abus | intérêt légitime | Supabase Edge/DB | purge > 24 h |
| Nouveautés produit | utilisateurs éligibles, statut d’envoi/désabonnement | informer sur les nouveautés | intérêt légitime avec opposition/désabonnement | Brevo, Supabase | pendant relation + preuve d’opposition nécessaire |

## Mesures principales
RLS et contrôles d’autorisation, séparation des rôles, admin plateforme restreint, fonctions serveur pour opérations sensibles, liens publics à jetons et expiration, journalisation ciblée, minimisation des données visibles entre organismes.

## V1.2 — Google Agenda, ouverture du 14 octobre 2026
Transmission facultative des informations de mission accessibles au formateur vers son compte Google choisi ; identification Google sub/e-mail, token d'accès durable chiffré, identifiant calendrier et correspondances événements. Finalité : synchronisation demandée ; base contractuelle du service optionnel à valider dans la revue de publication, autorisation OAuth et choix distincts rémunération/notes. Accès ouvert après autorisation du titulaire. Jeton supprimé à la déconnexion ; correspondances conservées pour reconnexion jusqu'à suppression du compte. Google peut traiter hors EEE selon le compte/conditions applicables : valider la qualification juridique et le cadre exact avant ouverture publique. Aucun élargissement aux notes internes OF, aucun marketing ou entraînement de modèles sur les données Google.


## V1.2.3 — 22 octobre 2026

Les e-mails opérationnels incluent mission_response_outbox : identifiant relation, statut/date de réponse, commentaire temporaire, tentatives et erreur technique générique ; finalité fiabilité des notifications, mêmes bases et prestataires. États terminaux conservés 30 jours maximum lorsque le worker fonctionne.

## V1.2.4 — Accord reçu hors application
Le suivi des missions peut contenir la confirmation d’un accord par l’OF : utilisateur auteur, horodatage, canal déclaré et commentaire facultatif. Même finalité/destinataires/conservation que l’historique métier ; aucun contenu de SMS ou pièce justificative collecté automatiquement.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Flux facultatif Microsoft préparé, non activé : données de mission autorisées vers le compte du formateur, identité OIDC, jeton chiffré et correspondances techniques. Pas de collecte des rendez-vous personnels. Notes/rémunération sur choix séparé. Qualification contractuelle et conditions Microsoft à vérifier avant ouverture (LEGAL_REVIEW du sprint).

## 12 novembre 2026 — secours du géocodage

Localisation du lieu saisi (adresse/ville/code postal) pour calculer les distances à vol d’oiseau : IGN en fournisseur principal ; API publique geo.api.gouv.fr en secours limité aux communes. Seuls le nom de ville et/ou le code postal sont transmis au secours depuis le serveur, sans identité, identifiant métier, jeton ni contenu de mission. Aucune nouvelle conservation applicative. Même finalité de recherche géographique ; les conditions de journalisation propres aux fournisseurs ne sont pas certifiées par cette intervention.

## V1.3 — Bilans et statistiques formateur, 12 novembre 2026
Finalité : suivi professionnel demandé par le formateur, réalisations et premières statistiques. Données : sessions/groupes, dates/états, heures, effectifs agrégés (sans noms), montant déclaré HT/TTC, observations ; dépenses/kilomètres/difficultés privés. Base proposée : exécution du service demandé pour l’espace formateur ; consultation strictement nécessaire de la mission commandée par l’OF. Ne pas recueillir de données sensibles ou nominatives d’apprenants dans les champs libres.
Destinataires : propriétaire ; OF commanditaire membre actif sur les seuls champs partagés des missions OF. Personnelles entièrement privées. RLS et tables séparées, aucun envoi automatique ni copie d’agenda. Hébergeurs existants Supabase/Vercel ; aucun nouveau sous-traitant. Conservation : vie du compte pour l’historique demandé, suppression en cascade compte/mission/formateur. Exercice des droits : procédure complétée. Notice version 2026-11-12. Qualification technique, à rapprocher des obligations du responsable ; pas un avis juridique.

## V1.3.2 — 14 novembre 2026
Le bilan ajoute les jours réels agrégés aux heures réelles déjà collectées ; les champs prévisionnels ne sont plus proposés. Un groupe par nouveau bilan, ancien détail conservé pour les corrections et la traçabilité. Finalités, destinataires, tables, droits et conservation inchangés ; aucune identité d’apprenant ni copie vers un agenda. Notice 2026-11-12 conservée. Revue technique détaillée : sprints/v1.3.2/LEGAL_REVIEW.md.

## Complément V1.4.0 — publié, 15 novembre 2026

Le bilan privé contient des dépenses structurées : catégorie, montant en centimes et précision par ligne, total calculé par le serveur. Les montants globaux et textes antérieurs sont conservés dans une archive privée distincte, exclue des totaux. Même finalité de suivi personnel, même propriétaire, même durée de conservation et mêmes procédures d’accès/effacement que le bilan V1.3. Pas de justificatif ni nouveau destinataire ; aucune transmission OF/Google/Microsoft. Mise en production autorisée par Vincent et effectuée le 15 novembre 2026.


## V1.5.0 publiée — 16 novembre 2026

Les effectifs/durées de participation partielle précisent la réalisation déjà traitée. Aucun nom d’apprenant collecté. Mêmes finalités et destinataires que le bilan : formateur propriétaire, OF commanditaire en lecture seule pour sa mission ; mission personnelle privée. Frais, kilomètres et difficultés toujours privés. Aucune transmission calendrier ni nouveau sous-traitant.

## V1.7.0 candidate — objectif d'activité personnel

Préférence facultative : identifiant du propriétaire, mois, indicateur (sessions/jours/CA HT ou TTC) et cible. Finalité : suivi personnel demandé par le formateur, dans l'exécution du service. Accès réservé au propriétaire disposant d'un profil formateur ; hébergement Supabase existant, aucun nouveau destinataire. Suppression à la demande dans l'interface et en cascade à la suppression du compte. Aucun lien à l'agenda ou à une campagne. La visualisation des dépenses réutilise les données privées existantes, sans collecte de justificatifs ni d'autres données.

### Dossier professionnel facultatif · V1.8.0 candidate
Pièces déposées uniquement par le formateur, notes/dates, anciennes versions et partages explicites. Destinataires habilités de l’OF ou détenteurs de la boîte invitée après code, versions courantes seulement. Finalités distinctes de tenue du dossier, transmission sur instruction et sécurité du service. Les personnes citées dans les pièces peuvent aussi être concernées. Voir [qualification des rôles et actions contractuelles](../sprints/v1.8.0/LEGAL_REVIEW.md) et la politique de conservation. Aucune extraction automatisée ni obligation de déposer un justificatif.

## Préférences de navigation du formateur · V1.9.0

Le navigateur mémorise, par compte, la vue et les filtres de l’Agenda, le repli de la synthèse et la présentation du parcours. Les identifiants des réponses masquées avec le bandeau sont stockés dans la session de l’onglet. Supabase Auth conserve la préférence booléenne `trainer_navigation_tour_v1` dans les métadonnées du compte pour éviter de reproposer le parcours sur chaque appareil.

## Projet de facturation formateurs · recette fictive du 10 décembre 2026

La fiche préparatoire détaille finalités, données, rôles, destinataires, conservation et conditions de réversibilité pour le futur service. Le prototype fonctionne sur données de test. [Projet de traitement et contrats à vérifier](../sprints/facturation/DONNEES_ET_CONTRATS.md).

### Précisions sur les lignes de facture · 22 décembre 2026

En recette fictive, le champ facultatif de 500 caractères décrit la prestation ou les frais au client. Il peut figurer dans le brouillon, l’original, l’avoir, le PDF, le XML, les exports et les sauvegardes. Écarter les informations personnelles superflues et les observations internes. Avant activation, vérifier l’information des utilisateurs, les destinataires des copies, les durées applicables et le traitement des demandes de rectification sur les originaux figés. Aucun nouvel envoi réel, traceur ou destinataire externe de factures n’est activé par ce changement.

## Refonte vitrine — candidate du 30 décembre 2026

Présentation et génération de pages publiques, captures fictives et formulaire Support/contact inchangé. Pas de nouveau suivi d’audience ni de nouvelle donnée métier. Voir la [revue d’impact technique](../sprints/site-vitrine/LEGAL_REVIEW.md).

## Candidatures Formateurs partenaires — candidate vitrine du 30 décembre 2026

Préparé dans la branche de refonte, non activé en production à cette date. Demande volontaire permettant à Vincent Macor / Alter Prévention d’étudier les profils et de recontacter les candidats. Données : prénom, nom, e-mail, téléphone facultatif, types de formations, nombre d’OF clients sans identité de ces clients, outils utilisés, attentes facultatives. Stockage dans le message du circuit Support/contact existant, sans nouvelle table ni fichier partagé. Information au point de collecte, même circuit de conservation et d’exercice des droits que le support. Pas d’inscription à un groupe, de profil créé, de newsletter ou de pilote activé automatiquement. WhatsApp n’est pas destinataire du formulaire. Voir `docs/sprints/site-vitrine/LEGAL_REVIEW.md`.


### Mise en service de la vitrine — 30 décembre 2026

Le formulaire de candidature décrit ci-dessus est désormais publié après accord de Vincent, avec information au point de collecte et confirmation sur reçu serveur. La collecte reste dans le circuit Support/contact existant. Aucun export de candidats, destinataire WhatsApp, compte ou droit pilote automatique. Aucun test de soumission réelle n’a été envoyé pendant la publication. La mention historique « non activé » décrit uniquement la phase de préparation. [Revue et preuve](../sprints/site-vitrine/LEGAL_REVIEW.md).

## 30 décembre 2026 — contrôle des envois

Tentatives par flux, empreinte de déduplication, événements techniques de remise/rejet et liste minimale d’adresses à ne plus solliciter. Finalités : fiabilité et prévention des abus ; mêmes prestataires que les e-mails opérationnels. Synthèse réservée au platform_admin sans adresses ; aucun nouveau pixel ou traceur. Les adresses dans les tentatives/suppressions et empreintes restent des données personnelles.

Les journaux, tentatives, événements associés et changements de réglages suivent le maximum existant de douze mois. La liste de blocage conserve séparément l’adresse normalisée, le périmètre, le motif et la date, uniquement tant que ces données restent nécessaires à la prévention d’un envoi invalide ou au respect de l’opposition. Réexamen lors des droits, d’une correction d’adresse, de la fermeture du compte et de la revue périodique ; levée technique après correction vérifiée, opposition uniquement sur demande explicite du titulaire. Aucune levée automatique à la purge des journaux.

Vincent, administrateur Clementplane, assure la revue manuelle trimestrielle ; prochaine échéance le 31 mars 2027, à avancer si la limite de conservation d’un journal intervient avant. La notice publique comporte des précisions datées du 30 décembre, sans nouvelle finalité ni modification des durées générales. L’identifiant d’information reconnue à l’inscription et les CGU restent inchangés. Voir [PRIVACY.md](../sprints/email-deliverability/PRIVACY.md) et [politique de conservation](POLITIQUE_CONSERVATION.md). Le statut de mise en service est consigné séparément dans le dossier du sprint.

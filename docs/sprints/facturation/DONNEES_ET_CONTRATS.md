# Facturation · données et conditions d'ouverture

État du 10 décembre 2026. Développement sur données inventées. Ce registre préparatoire accompagne le [registre existant](../../rgpd/REGISTRE_TRAITEMENTS.md).

| Traitement prévu | Responsable pressenti | Données et destinataires | Conservation et exercice des droits |
|---|---|---|---|
| Gestion commerciale, créances et facturation | L'entreprise émettrice détermine ses clients, mentions et relances. Clementplane intervient sur ses instructions. Clauses de sous-traitance à signer. | Identités et adresses professionnelles, contacts de facturation, prestations, montants, régime fiscal, encaissements, débiteurs. Accès de l'entreprise émettrice. | Brouillons et contacts actifs jusqu'à la fin du besoin. Prévoir export puis purge des brouillons hors litige et archives. Exercice des droits via l'émetteur, avec assistance de Clementplane. |
| Conservation comptable | Obligation de l'entreprise émettrice. Formaliser la prestation de conservation assumée par Clementplane et sa réversibilité. | Original lisible, données structurées, événements et accusés probants. Accès restreint en archivage intermédiaire. | Les pièces comptables sont à conserver 10 ans à compter de la clôture de l'exercice. Recenser aussi dates fiscales, pièces en litige et obligations spécifiques avant purge. |
| Accès, sécurité, support | Alter Prévention pour la sécurité propre de la plateforme. Documenter les responsabilités distinctes au contrat. | Identifiant pseudonyme de l'acteur, entreprise, action, horodatage, statut. Aucun contenu de facture, RIB ou jeton dans un journal technique. | Durées distinctes des journaux de diagnostic et des journaux probants. Publier les durées, habilitations, procédure de demande et contact avant activation. |
| Transmission électronique ou courriel | Instruction de l'émetteur et obligations propres de la plateforme agréée à qualifier par flux. | Données minimales au destinataire concerné, références techniques et statuts. E-reporting et encaissements limités aux opérations concernées. | Conserver les preuves utiles avec la pièce. Aucun suivi d'ouverture activé. |
| Litiges et pièces justificatives | Émetteur, éventuels mandataires autorisés. | Situation de la créance, chronologie, montant déclaré, échéances et pièces nécessaires. Éviter les renseignements personnels libres et documents d'apprenants. | Gel ciblé et documenté jusqu'à la fin du besoin probatoire. La levée du gel donne lieu à une nouvelle décision de conservation. |

## Risques et décisions

| Risque | Mesure réalisée dans le candidat | Preuve restant nécessaire avant données réelles |
|---|---|---|
| Accès inter-entreprises ou confusion formateur/OF | RLS et autorisation par émetteur, clefs composites, révocation, UUID de pièce vérifié. | Parcours intégré PostgREST et Auth/MFA, contrôle de session et habilitations exceptionnelles. |
| Erreur irréversible de numérotation | Compteur transactionnel, rejeu déterministe, reprise initiale avec date et valeur, essais concurrents. | Revue de l'historique fourni par chaque entreprise et des séries particulières. |
| Exposition de RIB ou pièce privée | L’IBAN fictif est chiffré, la lecture ordinaire masquée et les pièces de procédure privées. Voir la recette finale pour les tests de rotation et de MFA. | Mise en œuvre des coordonnées bancaires dans une enveloppe chiffrée avec rotation, accès masqué et second facteur pour modification. Stockage privé, contrôle serveur au téléchargement, URL à courte durée ou réponse privée no-store. |
| Perte après clôture du compte | Test de suppression Auth, maintien des pièces et export propriétaire avant fermeture. | Prévoir mandat d'archivage, identification du représentant et canal de récupération après fermeture. Attester le transfert des archives avant purge. |
| Altération/perte d'archive | Instantané transactionnel, empreinte SHA-256, comparaison après restauration logique. | Archivage de l'original PDF et/ou XML transmis, accusés, stockage protégé en écriture, copie indépendante chiffrée, clés sauvegardées séparément. Éprouver une restauration indépendante, des objectifs de reprise et une purge en fin de délai. Un superadministrateur de la base peut modifier la base et ses empreintes. |
| Erreur de canal ou régime fiscal | Trois régimes de ligne identifiables, émission marquée simulation. | Vérifier les justificatifs d'exonération du formateur, mentions y compris pénalités/indemnité selon cas, statut du client, date d'application et qualification par opération. Bloquer les cas indéterminés avant transmission. |
| Export excessif ou volumineux | Export réservé au propriétaire avec AAL2, journalisé et borné à l'émetteur par RLS. | Export par lots avec manifeste vérifié, volume maximal, expiration, retrait des habilitations et surveillance d'accès. Aucun export général par agent support. |

**Analyse AIPD.** La combinaison créances, identifiants bancaires, masse de dossiers et documents de procédure justifie une analyse préalable de vraisemblance, gravité et proportionnalité. Le nombre d'utilisateurs, le périmètre des pièces et les sous-traitants réels sont encore à déterminer. Formaliser le résultat et réaliser l'AIPD si un risque élevé subsiste avant le traitement concerné. [CNIL](https://www.cnil.fr/fr/definition/analyse-dimpact-aipd)

## Contrats et fournisseurs

| Prestataire | Vérification disponible | Arbitrage ou document attendu |
|---|---|---|
| Supabase | Région du projet applicatif en Suède. Rôles et catalogue consultés en lecture seule. | DPA accepté, sous-traitants ultérieurs, lieu et durée des sauvegardes, gestion des clés et test de restauration. |
| Vercel | Le registre du dépôt mentionne une question sur l'offre souscrite. Le DPA public et le nom du projet ont été consultés. | Obtenir la preuve de couverture de l'équipe pour le service concerné. Si la formule est insuffisante, comparer offre couverte et hébergement alternatif avant dépense. [DPA](https://vercel.com/legal/dpa) |
| Brevo | Transport transactionnel existant. | DPA, sous-traitants, réglages d'ouverture, durée des traces, identité du donneur d'ordre et mécanisme de réponse. |
| SUPER PDP | OpenAPI et fonctionnement sandbox documentés. Aucune inscription et aucun mandat effectués. | Obtenir par écrit contrat API éditeur, délégations par émetteur, KYC, coût, SLA, gestion des incidents, export des originaux/accusés et sortie. Aucun engagement commercial à ce stade. |
| Hébergement des archives | La recette génère une archive locale PostgreSQL. | Choisir le support à conservation longue et rattacher son DPA. Le contrat du dossier professionnel ne couvre pas automatiquement les nouveaux flux. |

Adapter CGU, notice, annexe de sous-traitance, registre, procédure d'effacement/export, liste des prestataires et consignes de violation de données lors de la mise à disposition réelle. Les pages légales publiées sont celles du service existant.

Sources officielles consultées le 10 décembre 2026 : [mentions des factures](https://entreprendre.service-public.gouv.fr/vosdroits/F31808), [conservation](https://entreprendre.service-public.gouv.fr/vosdroits/F23208), [calendrier](https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation), [TVA et opérations exonérées](https://www.impots.gouv.fr/professionnel/questions/je-nemets-pas-de-facture-ou-je-facture-sans-tva-suis-je-concerne-par-la). La DGFiP distingue la franchise en base et les opérations exonérées des articles 261 à 261 E. Un taux nul ne suffit pas pour décider du routage.

Les essais de reproduction, de contrôle TOTP et de purge de copies ont été complétés dans le [dossier final de recette](VALIDATION_ET_BASCULE.md).

## SUPER PDP et sortie d’une entreprise

### Revue publique du 17 décembre 2026

Les essais de décembre concernent deux entreprises fictives. Aucun mandat de production, engagement tarifaire ou accord de traitement n’est déduit de ces essais. Ce point actualise la ligne SUPER PDP du registre initial.

| Sujet | Ce que publie le fournisseur | Ce qu’il faut obtenir pour Clementplane |
| --- | --- | --- |
| [Offre API pour éditeurs](https://www.superpdp.tech/tarifs/) | En marque grise, le fournisseur apparaît à l’inscription. L’éditeur règle le service et peut le refacturer. | Confirmer le contrat applicable à chaque SIREN, les délégations, leur retrait et la coexistence avec une autre plateforme de réception. |
| [Barème public](https://www.superpdp.tech/tarifs/) | Premier palier API à 0,01 € HT par facture, puis 0,005 et 0,0025 € HT selon le volume. Une vérification d’identité ou d’entreprise coûte 2 € HT. Minimum global affiché de 10 € HT par an. | Demander un devis. Vérifier la mutualisation entre formateurs, les vérifications renouvelées, les achats, les avoirs, rejets, statuts et relevés. Le décompte journalier décrit pour les logiciels de caisse reste à qualifier pour nos prestations. |
| [Fonctionnalités](https://www.superpdp.tech/fonctionnalites/) | Le site annonce dix ans d’archivage des factures, un hébergement en France, des webhooks et une API de portabilité. | Obtenir les garanties par type de pièce, le point de départ du délai, les formats, les preuves d’intégrité, le sort des accusés, les droits après départ, les délais de restauration et l’annexe de sous-traitance. |
| [Conditions générales](https://www.superpdp.tech/legal/11/) | La rubrique « Réversibilité » prévoit sur demande une restitution gratuite dans un format exploitable, avec une limite de trois mois après la fin des relations commerciales. La rubrique « Changement de fournisseur » décrit séparément un préavis, une période d’assistance et des conditions tarifaires. | Faire préciser par écrit quel titulaire doit agir en cas de départ d’un seul client indirect, quel événement déclenche le délai et quels services restent facturés. Demander l’extraction avant la rupture du rattachement. |

À titre de calcul sur le premier palier, 1 000 factures comptabilisées sur un mois représentent 10 € HT hors vérifications et autres flux. Ce calcul ne constitue pas un devis. Le tarif « Compte » n’entre pas dans cette simulation.

### Réponse du support SUPER PDP du 17 décembre 2026

Le support confirme le modèle éditeur. Une seule application OAuth est prévue pour Clementplane. Chaque entreprise cliente effectue elle-même le [parcours de rattachement OAuth 2.1 par code d’autorisation](https://www.superpdp.tech/documentation/4#authorization-code). L’éditeur ne réalise pas la démarche à sa place. Les deux applications fictives des premiers contrôles restent des outils de test distincts de ce futur parcours.

Le fournisseur indique qu’il facture l’éditeur pour les factures émises et reçues de ses clients et pour les contrôles d’identité de chaque entreprise. Il renvoie aux [tarifs](https://www.superpdp.tech/tarifs/) et aux [conditions générales](https://www.superpdp.tech/legal/11/) qui, selon lui, font office de contrat. La création d’une application de production est présentée comme une étape de souscription. Aucun engagement n’a été pris. La mutualisation du minimum et des volumes, le détail des autres frais, les engagements de service et la restitution par entreprise restent à préciser.

**Conséquence pour le pilote privé.** Distinguer l’accès aux écrans accordé par Clementplane, les habilitations dans l’entreprise et l’autorisation donnée par cette entreprise au prestataire. L’inscription sur la liste privée ne vaut ni mandat ni autorisation de transmission. Avant toute connexion réelle, reproduire avec une application unique et des entreprises fictives le rattachement, l’annulation du parcours, la révocation et la reprise. Vérifier la concordance de l’entreprise et du compte avant chaque opération. En cas de retrait du pilote, interrompre les opérations initiées depuis Clementplane et vérifier séparément l’état des délégations chez le fournisseur.

Les modalités de correction d’un encaissement, de cumul des versements et d’authentification des notifications ne sont pas précisées dans ce premier retour. Les essais externes correspondants restent en attente.

### Encaissements · réponse du support du 18 décembre 2026

Le statut `fr:212` porte le montant du versement. Après 75 €, le deuxième versement de 45 € donne lieu à un mouvement de 45 €. Le support indique qu’une erreur de saisie de 75 € peut être corrigée par un montant négatif. La démonstration applique cette réponse aux trois mouvements +75 €, +45 €, −75 €. Le solde dû sur une facture de 300 € reste alors de 255 €. Seule la simulation hors ligne est ouverte. Une réponse incertaine exige un rapprochement et une annulation locale avant déclaration ne crée aucun mouvement négatif à transmettre.

### Cas à faire confirmer avec des exemples d’API

1. Sur une facture de services de 300 €, un premier encaissement de 75 € est représenté par un statut 212. Au versement suivant de 45 €, obtenir le corps de la requête, le détail TVA, les dates et le résultat attendu sur chaque exemplaire. Inclure deux paiements de même montant le même jour.
2. En cas d’erreur sur les 75 €, préciser la régularisation conservant les 45 €, y compris après transmission fiscale. Séparer cette correction d’un remboursement bancaire, d’un avoir et du remboursement d’un acompte. Attendre la validation du format, de la date, de la ventilation et du rattachement à la déclaration initiale avant tout essai externe.
3. Après une réponse perdue, préciser la clé de dédoublonnage, la durée de visibilité et la méthode de recherche. Pour le suivi, demander les limites de lecture et les garanties d’ordre. Pour les notifications, obtenir un exemple signé, les règles de rejeu et la rotation des clés. [Contrôles prévus](TRANSMISSION_RECETTE.md#source-des-événements-et-protection-de-la-lecture--17-décembre-2026).

### Départ d’une entreprise

- Avant la résiliation, identifier le représentant habilité, l’entreprise, les droits et la date de coupure. Récupérer les originaux, accusés, justificatifs et historiques de chaque source. Identifier séparément les pièces hors plateforme.
- Constituer une copie propriétaire avec second facteur et un lot de portabilité. Protéger la copie complète, séparer la clé et le reçu, vérifier les nombres de pièces et rapprocher les statuts. Relever les opérations en attente et les mouvements intervenus depuis l’extraction.
- Effectuer la lecture de contrôle sur un support distinct. Consigner ce qui a été remis, par qui, à qui et quand. Résoudre chaque écart avant de considérer la sortie comme terminée.
- À la date convenue, retirer les droits et les délégations concernés. En cas de perte d’habilitation, révoquer sans délai. Aucun transfert de propriété automatique. Si le compte est déjà fermé, vérifier le mandat du demandeur par un canal indépendant avant toute remise.
- Traiter séparément la conservation, les gels liés aux litiges et le sort des copies de sauvegarde. La fermeture ne déclenche aucune purge. L’[essai de reprise](VALIDATION_ET_BASCULE.md#contrôle-de-restitution) reste limité à la recette.

La revue publique et le premier retour du support laissent ouverts la validation des conditions applicables, l’identité et le mandat du représentant après départ, l’extraction complète chez le prestataire, le coffre indépendant, le transfert sécurisé et les validations comptables et juridiques.

### Rattachement simulé du 17 décembre 2026

Le [guide du prestataire](https://www.superpdp.tech/documentation/4/#authorization-code) décrit une délégation OAuth par code d’autorisation. Le scénario retient une seule application pour les propriétaires fictifs. L’option `superpdp_send_and_receive=send` masque la proposition de nouvelle adresse de réception. Il s’agit d’un choix d’interface, sans restriction de droits présumée. Aucun paramètre de création d’adresse ni préremplissage de l’e-mail. Aucun périmètre OAuth supplémentaire.

Les deux vérifications suivantes sont indépendantes.

- Le module de recette conserve seulement un état simulé par propriétaire et entreprise. La base contrôle le second facteur, la participation au pilote, la session de la demande, le SIREN et la version du dernier état. Les boutons de simulation ne sont jamais une preuve d’autorisation du prestataire. Aucune lecture de ce statut n’est autorisée pour décider d’un envoi.
- Le [banc de test côté serveur](../../../services/billing/providers/superpdp-delegation.mjs) utilise un client OAuth fictif injecté et une adresse de retour réservée aux essais. L’état aléatoire et le vérificateur PKCE restent associés à une seule demande. Les réponses sont contrôlées par entreprise et par environnement. La rotation est sérialisée dans le processus. Un retour perdu interrompt la reprise automatique. L’essai de retrait cible le dernier jeton de renouvellement fictif. Voir les [recommandations de sécurité OAuth](https://www.rfc-editor.org/rfc/rfc9700).

Le contrôle réel nécessitera une application de test commune, une URL de retour déclarée, une bibliothèque OAuth maintenue, un stockage serveur chiffré, une vérification serveur de la correspondance entre entreprise distante et émetteur, et une gestion durable des opérations concurrentes, y compris les révocations incertaines. Aucun secret saisi dans l’interface de facturation. La délégation de chaque entreprise doit être réalisée par son propre représentant. La création d’une application de production reste exclue de la recette.

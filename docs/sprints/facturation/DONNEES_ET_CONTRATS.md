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

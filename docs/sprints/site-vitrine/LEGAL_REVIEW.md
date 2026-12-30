# Revue d’impact de la vitrine publiée

30 décembre 2026. Revue technique des différences, sans nouvelle qualification juridique de l’ensemble du service.

| Document ou procédure | Impact vérifié | Conclusion pour cette candidate |
| --- | --- | --- |
| CGU (`src/pages/LegalPage.jsx`) | Même service et inscriptions existantes. Accès offert pendant le lancement sans promesse permanente. Facturation offerte en pilote ; offre payante seulement envisagée. Outlook : accès selon activation, sans lien avec les tarifs. | Aucune modification nécessaire liée à cette refonte. |
| Confidentialité | Service `submitPublicContact` conservé. Ajout d’une candidature volontaire : prénom, nom, e-mail, téléphone facultatif, types de formations, nombre d’OF sans les nommer, outils et attentes facultatives. | Information contextuelle au formulaire : étude de candidature et recontact par Vincent / Alter Prévention, coordonnées non publiques, contact d’exercice des droits et lien politique. Les champs sont intégrés au message Support/contact. |
| Mentions légales | Éditeur Alter Prévention et Vincent Macor ; aucune utilisation des avis/clients d’Alter Prévention comme références Clementplane. | Identité conservée. |
| Traceurs | Aucun outil publicitaire ou analytique ajouté. Police Google déjà présente dans `index.html`, inchangée. Pas de lecteur vidéo tiers intégré. | Aucune nouvelle catégorie de traceur introduite. |
| Registre RGPD | Candidatures au programme partenaires dans le circuit Support/contact. Textes et captures publics et fictifs. | Collecte spécifique consignée dans le registre, pas de nouveau schéma ni destinataire technique. |
| Sous-traitants et DPA | Hébergement existant Vercel ; formulaire et messagerie existants. | Aucun nouveau prestataire à la production. Les réserves contractuelles historiques restent indépendantes de cette refonte et ne sont pas déclarées résolues. |
| Conservation et exercice des droits | Messages de candidature conservés dans le même circuit que les demandes publiques. Pas de fichier candidat parallèle, d’export ni de modification d’une durée. | Procédures existantes conservées. |
| Incidents | Aucun nouvel accès aux données privées ; aperçus sans API privée ni envoi. | Procédure existante conservée. |

Les fichiers `REGISTRE_TRAITEMENTS.md`, `SOUS_TRAITANTS.md`, `POLITIQUE_CONSERVATION.md`, `PROCEDURE_DROITS.md` et `PROCEDURE_VIOLATION_DONNEES.md` ont été relus pour le périmètre de changement. Aucun texte ne promet une conformité globale ou une certification.

L’aperçu utilise des valeurs de configuration fictives, les formulaires désactivés et des liens explicites vers l’application officielle pour la connexion et l’inscription. Les captures sont produites localement sur la véritable interface à partir de données `Démo` / `example.invalid`. Les scripts de test n’envoient aucun e-mail réel.

Relecture des remarques de Vincent et preuves actualisées : [REVIEW-2026-12-30.md](REVIEW-2026-12-30.md).

## Raccordement de la candidature

La fonction déployée `submit-public-contact` a été relue : ACTIVE, version 22, id `cea653c6-c7d4-45a0-81f6-edc38ec2c173`. Elle crée une ligne `support_requests`, source `public`, tags `landing_page`, puis tente sa notification via le circuit e-mail existant. Le préfixe du message « CANDIDATURE — FORMATEURS PARTENAIRES » permet d’identifier la demande dans le support. La confirmation affichée exige un `requestId`, et ne promet pas la livraison de l’e-mail de notification. Aucun appel de soumission réelle n’a été effectué.

Le groupe WhatsApp est seulement prévu, sans lien ni numéro publié. Une invitation ultérieure sera volontaire ; le site informe de la visibilité des numéros dans le groupe. Aucune donnée du formulaire n’est transmise à WhatsApp. Le déploiement ne crée ni groupe, ni compte, ni habilitation facturation. La participation ne garantit pas le développement d’une suggestion, un tarif, une remise ou un accès perpétuel.

Relecture mobile du 30 décembre : seules les illustrations, leur présentation responsive et les textes associés sont ajustés. Données de démonstration ; aucune nouvelle collecte, permission, fonctionnalité ou intégration. Les conclusions de la revue ci-dessus restent applicables.


Publication du 30 décembre : les conditions et le circuit examinés sont ceux livrés. Aucune modification Supabase, CGU, durée, prestataire ou traceur supplémentaire lors de la mise en ligne. Le formulaire de production a été contrôlé sans soumission ; aucune notification réelle de recette. Les procédures juridiques historiques n’ont pas été certifiées à nouveau.

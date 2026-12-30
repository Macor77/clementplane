# Revue d’impact de la candidate vitrine

30 décembre 2026. Revue technique des différences, sans nouvelle qualification juridique de l’ensemble du service.

| Document ou procédure | Impact vérifié | Conclusion pour cette candidate |
| --- | --- | --- |
| CGU (`src/pages/LegalPage.jsx`) | Même service et inscriptions existantes. Promesse de gratuité retirée de la vitrine. Facturation : option payante à l’étude, pilote actuel. Outlook : accès selon activation, sans lien avec les tarifs. | Aucune modification nécessaire liée à cette refonte. |
| Confidentialité | Formulaire existant : prénom, nom, e-mail, profil, message ; service `submitPublicContact` conservé. Pas de compte créé depuis le site lui-même. | Finalité, destinataires et collecte inchangés. Lien visible vers la politique, rappel de ne pas transmettre de secret. |
| Mentions légales | Éditeur Alter Prévention et Vincent Macor ; aucune utilisation des avis/clients d’Alter Prévention comme références Clementplane. | Identité conservée. |
| Traceurs | Aucun outil publicitaire ou analytique ajouté. Police Google déjà présente dans `index.html`, inchangée. Pas de lecteur vidéo tiers intégré. | Aucune nouvelle catégorie de traceur introduite. |
| Registre RGPD | Traitement Support/contact existant. Les textes et captures sont publics et fictifs ; le rendu statique ne charge ni base, ni identité, ni jeton. | Aucun nouveau traitement de données métier. Renvoi à cette revue ajouté au registre. |
| Sous-traitants et DPA | Hébergement existant Vercel ; formulaire et messagerie existants. | Aucun nouveau prestataire à la production. Les réserves contractuelles historiques restent indépendantes de cette refonte et ne sont pas déclarées résolues. |
| Conservation et exercice des droits | Pas de stockage supplémentaire, d’export ou de modification d’une durée. | Procédures existantes conservées. |
| Incidents | Aucun nouvel accès aux données privées ; aperçus sans API privée ni envoi. | Procédure existante conservée. |

Les fichiers `REGISTRE_TRAITEMENTS.md`, `SOUS_TRAITANTS.md`, `POLITIQUE_CONSERVATION.md`, `PROCEDURE_DROITS.md` et `PROCEDURE_VIOLATION_DONNEES.md` ont été relus pour le périmètre de changement. Aucun texte ne promet une conformité globale ou une certification.

L’aperçu utilise des valeurs de configuration fictives, un formulaire désactivé et des liens explicites vers l’application officielle pour la connexion et l’inscription. Les captures sont produites localement sur la véritable interface à partir de données `Démo` / `example.invalid`. Les scripts de test n’envoient aucun e-mail réel.

Relecture des remarques de Vincent et preuves actualisées : [REVIEW-2026-12-30.md](REVIEW-2026-12-30.md).

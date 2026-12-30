# Revue technique des données et de l’information

30 décembre 2026. Revue technique, pas certification juridique des contrats du prestataire.

| Document / point | Décision et état |
|---|---|
| Registre | Complété : flux, tentatives, événements et suppressions ; finalité fiabilité/diagnostic/protection contre envois indésirables. |
| Confidentialité / information | Notice précisée le 30 décembre : données des tentatives/événements, limite de douze mois et liste de blocage distincte. Version de référence du 18 novembre conservée, sans nouvelle finalité ; notice publiée et relue dans le navigateur. Aucune nouvelle mesure de lecture ni nouveau pixel activé par ce sprint. |
| CGU / mentions légales | Aucun changement d’offre, prix, responsable ou fonctionnalité contractuelle proposé ; aucun engagement de remise en boîte principale. |
| Cookies/traceurs | Aucun nouveau cookie ou traceur ajouté par cette implémentation. Les réglages de suivi Brevo existants restent à vérifier séparément. |
| Sous-traitants / DPA | Brevo, Supabase et Vercel restent les prestataires concernés. Inventaire existant lu ; accords, transferts et conservation fournisseur non recertifiés. |
| Conservation | Douze mois pour journaux, tentatives, événements et historique des réglages. La purge service-only couvre les cascades ; aucun cron ajouté. Vincent, administrateur Clementplane, assure la revue trimestrielle, prochaine le 31 mars 2027, à avancer si un journal arrive à échéance avant cette date. |
| Blocages minimaux | Adresse normalisée, périmètre, motif et date, conservés séparément tant que nécessaires à la finalité. Revue lors des droits, correction d’adresse, fermeture de compte et revue périodique. Aucune réutilisation ni réactivation automatique après purge des journaux. |
| Droits | Vérification identité et recherche limitée au titulaire ; ne pas exposer les autres destinataires. Levée technique après correction vérifiée ; opposition uniquement sur demande explicite du titulaire, rapprochée des préférences Clementplane et du blocage Brevo. |
| Incident | Pause ciblée et rapprochement avec Brevo ; préserver traces minimales sans recopier corps de messages, clés ou jetons dans l’interface admin. |

Le journal d’événements ne conserve pas les corps, objets, raisons brutes du fournisseur, IP ou user agents. L’empreinte de déduplication n’est pas une anonymisation. La synthèse administrateur présente les identifiants techniques, flux, dates et comptes, sans afficher les adresses.

La précision datée de la notice ne change ni `LEGAL_VERSIONS.privacy` (`2026-11-18`) ni les CGU. Le trigger d’inscription accepte cette version et les versions antérieures prévues ; aucune migration de l’acceptation, invalidation des reçus existants ou nouvelle acceptation des CGU n’est introduite. Le titre de la notice distingue sa version de référence des précisions du 30 décembre.

Le cadre de conservation est désormais explicité dans la [politique interne](../../rgpd/POLITIQUE_CONSERVATION.md) et la [procédure opérateur](OPERATIONS.md). Le contrôle préalable de 443 journaux trouve le plus ancien au 19 août 2026 à 08:45:05 UTC, première échéance à douze mois le 19 août 2027, aucun journal hors durée. La revue du 31 mars 2027 est adaptée à ce relevé. Les interventions futures restent à consigner ; aucune purge ou levée de blocage n’est réputée exécutée par cette documentation. Les réglages de suivi et les conditions du fournisseur restent distincts de cette mise à jour.

La mise en service technique et le test unique essential vers `contact@clementplane.fr` sont consignés dans [DEPLOYMENT.md](DEPLOYMENT.md). Le retour `delivered` ne certifie ni lecture humaine ni boîte principale. Aucun autre test, envoi de facture, relance ou campagne n’a été déclenché pour cette recette. Les nouveautés restent en pause et leur DNS demeure en attente ; le SMTP Auth et le service documentaire restent des circuits séparés. Le sprint n’est pas déclaré clôturé en exploitation.

# Revue technique des données et de l’information — 31 décembre 2026

## Complément d’exploitation du 31 décembre

Le domaine Nouveautés et son expéditeur sont maintenant authentifiés. Une recette supplémentaire, explicitement autorisée par Vincent vers son compte administrateur, a été effectuée : une seule tentative, acceptation puis remise, et réception retrouvée en boîte de réception, catégorie Updates. Les métadonnées et le HTML du message synthétique ont été consultés pour contrôler identité, authentification et présence de suivi ; ni adresse privée du destinataire ni MIME brut ne sont conservés dans les documents de clôture. Les en-têtes attestent SPF, DKIM et DMARC réussis, From dédié et Reply-To `contact@clementplane.fr`. Aucune lecture humaine n’est inférée.

`essential` reste ouvert ; `news`, `billing` et `billing_reminders` sont en pause, plafonds inchangés. Le flux Nouveautés a été ouvert uniquement pour la recette autorisée, puis remis en pause. Le transport réel des factures et relances demeure hors du pilote et n’est pas ouvert par cette clôture. Aucune campagne n’a été envoyée.

Le réglage SMTP Auth et l’inventaire documentaire ont été complétés avec les preuves disponibles ; ces circuits restent distincts des compteurs Edge. Ce complément ne crée ni nouveau prestataire ni finalité. L’inspection du HTML du message de recette a toutefois constaté deux images de suivi, dont une de 1 × 1 pixel et une masquée par style ; elles relèvent du dispositif fournisseur existant. Le réglage Brevo a été consulté en lecture seule le 31 décembre : « Anonymous email tracking? » est sur « No », donc le suivi reste associé aux contacts. La rétention affichée s’applique à tous les expéditeurs : journaux et aperçus conservés un mois. Aucun de ces réglages existants n’a été modifié. Cette durée fournisseur est distincte des douze mois du journal technique Clementplane. L’absence de nouveau code de suivi ajouté par le sprint ne doit pas être interprétée comme l’absence de pixels dans le message reçu. Ce contrôle ne change pas la notice, son identifiant de référence ou les CGU. La revue de conservation reste fixée au 31 mars 2027 ; aucune purge, levée de blocage ou réactivation de destinataire n’a été effectuée.

**Non clôturé — configuration et recette de transport finalisées ; correctif de l’écran Communications en préparation.** Les réglages fournisseur ont été lus ; le suivi des conditions contractuelles existantes demeure une action de gouvernance distincte, sans recertification revendiquée. Le défaut d’affichage de l’écran Communications reste à corriger et valider avant clôture ; il n’est pas utilisé comme preuve de livraison. [Bilan courant](CLOSURE.md) · [Preuves de recette](DEPLOYMENT.md).

## Historique de la revue technique du 30 décembre 2026

La revue ci-dessous est conservée à sa date. Ses mentions de DNS en attente et de recette uniquement essentielle sont remplacées, pour l’état courant, par le complément du 31 décembre.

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

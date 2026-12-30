# Revue technique des données et de l’information

30 décembre 2026. Revue technique, pas certification juridique des contrats du prestataire.

| Document / point | Décision et état |
|---|---|
| Registre | Complété : flux, tentatives, événements et suppressions ; finalité fiabilité/diagnostic/protection contre envois indésirables. |
| Confidentialité / information | Vérifier avant activation l’information des utilisateurs sur les événements de livraison et la liste minimale d’opposition ; aucune nouvelle mesure de lecture ni nouveau pixel activé par ce sprint. |
| CGU / mentions légales | Aucun changement d’offre, prix, responsable ou fonctionnalité contractuelle proposé ; aucun engagement de remise en boîte principale. |
| Cookies/traceurs | Aucun nouveau cookie ou traceur ajouté par cette implémentation. Les réglages de suivi Brevo existants restent à vérifier séparément. |
| Sous-traitants / DPA | Brevo, Supabase et Vercel restent les prestataires concernés. Inventaire existant lu ; accords, transferts et conservation fournisseur non recertifiés. |
| Conservation | Appliquer la politique existante des journaux ; événements et tentatives doivent être inclus dans effacement/purge contrôlés. Les suppressions anti-abus sont minimales et nécessitent une revue lors d’une demande de droits ou de réactivation. |
| Droits | Vérification identité et recherche limitée au titulaire ; ne pas exposer les autres destinataires. Supprimer/rectifier via procédure opérateur, sans réactiver automatiquement une adresse en erreur ou ayant signalé un abus. |
| Incident | Pause ciblée et rapprochement avec Brevo ; préserver traces minimales sans recopier corps de messages, clés ou jetons dans l’interface admin. |

Le journal d’événements ne conserve pas les corps, objets, raisons brutes du fournisseur, IP ou user agents. L’empreinte de déduplication n’est pas une anonymisation. La synthèse administrateur présente les identifiants techniques, flux, dates et comptes, sans afficher les adresses.

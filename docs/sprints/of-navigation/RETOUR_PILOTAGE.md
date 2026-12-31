# Retour au pilotage - navigation OF

31 décembre 2026 : **V1.11.0 publiée en production**, après autorisation explicite de Vincent. PR #70 fusionnée, tag `v1.11.0`, archive finale et release vérifiés. Les preuves et limites sont consignées dans [CLOSURE.md](CLOSURE.md) et [DEPLOYMENT.md](DEPLOYMENT.md).

L’OF arrive sur Agenda avec Planning/Missions. Formateurs reste directement accessible. Configuration regroupe profil, organisme et paramètres ; Aide et ressources réunit découverte et contact. Accueil et Carte sont retirés. Les anciens liens et les droits des comptes sont conservés. Les formulaires profil/contact conservent les saisies lors des changements d’onglet de leur rubrique.

Validation finale : 533 tests unitaires/contrats, 138 parcours navigateur et les trois CI Quality, Facturation isolée et Android virtuel réussis. La navigation a aussi été vérifiée en production dans l’espace OF d’Alter Prévention, en consultation uniquement. Une actualisation a suffi pour charger les nouveaux menus. Aucun message envoyé ni opération Supabase.

Réserves de recette : PWA réellement installée sur téléphone et résumé personnel du pilote facturation non testés en réel. Les tests simulés et le banc Android sont distincts. La communication OF est préparée mais ne dispose pas d’un mandat d’envoi. Le sprint navigation n’active aucun nouveau pilote.

Coordination : les changements e-mails du main V1.10.0 `d970d564` sont conservés ; l’exploitation e-mails reste suivie dans son sprint. Le futur périmètre ERP OF dédié à Alter Prévention reste à cadrer. Aucun sprint suivant ni développement ERP n’est lancé automatiquement.

# Pilote privé de facturation · préparation à l’ouverture

État du 23 décembre 2026 · Branche candidate #61. La production, les inscriptions au pilote et les envois restent fermés pour cette fonctionnalité. Ce document décrit la proposition de première ouverture avec conservation des données. Vincent doit encore en approuver le périmètre.

## Ce que le formateur peut essayer

Depuis son espace formateur habituel, il ouvre **Factures**, renseigne ses **Clients**, règle ses **Paramètres de facturation** et prépare une facture à partir d’une mission ou d’une ligne libre. L’enregistrement des paramètres de l’entreprise nécessite le second facteur. Le délai laissé vide sur la fiche client reprend la valeur générale. Zéro jour indique un règlement immédiat.

Le bouton **Enregistrer le brouillon** conserve le travail dans l’entreprise sélectionnée. Le brouillon reste modifiable. Il n’a pas de numéro de facture. Le formateur continue de facturer avec son outil habituel. Aucun envoi, aucune réservation de numéro et aucun dépôt de justificatif ne sont réalisés par ce pilote. Retirer un brouillon le masque dans la liste et libère les missions associées. Ce retrait conserve une ligne en base avec la date de retrait.

La simulation de [l’ancien guide](GUIDE_FORMATEUR.md) reste destinée à l’équipe technique. Les données de simulation ne sont jamais importées dans le pilote.

## Décisions et contrôles

| Point | État au 23 décembre | Preuve et opération restante |
| --- | --- | --- |
| Réunion du code et de la production du 22 décembre | Vérifié en copie, puis sur branche candidate | [Contrôles de l’application](https://github.com/Macor77/clementplane/actions/runs/51334469042), [facturation](https://github.com/Macor77/clementplane/actions/runs/51334469038), [Android virtuel](https://github.com/Macor77/clementplane/actions/runs/51334469193) sur 0b99848. Vérifier de nouveau la dernière révision avant livraison. |
| Accès et données conservées | Préparé sur la branche | Le [parcours navigateur et serveur](../../../tests/billing/durable_site.py) utilise deux entreprises fictives et une base jetable. Le site conserve le stockage de session habituel. Les droits dépendent du compte, de la fiche formateur, de l’entreprise, de la place et du contrôle global. |
| Base de production | Lecture uniquement | PostgreSQL 17, fonction de profil présente. Aucune collision de noms détectée à cette date. L’installation est distincte des anciennes migrations de simulation. |
| Rattachement des pilotes | En attente | Valider chaque entreprise, son SIREN, son adresse de facturation, la personne habilitée et le rôle. Aucune liste nominative ni clé dans Git. La qualité de propriétaire d’un organisme ne vaut jamais autorisation de facturer en tant que formateur. |
| Information des participants | Préparation | Valider la notice ci-dessous et le traitement des données avant activation. |
| Émission et encaissements réels | Fermés | Livrer séparément la reprise des séries et des dates, la validation de la pièce et son archivage durable, les canaux d’émission, le suivi des règlements et la réversibilité. Ne jamais utiliser un numéro ou une pièce de simulation. |

## Préparation côté opérateur

1. Vérifier la révision, le projet de production attendu et l’état de ses sauvegardes. Contrôler la restauration sur une cible indépendante avant la première ouverture. Aucun script ne doit être lancé à partir d’un projet lié par défaut.
2. Depuis la racine de la révision vérifiée, construire hors du dépôt le SQL unique via `python3 supabase/operations/pilot/package.py`. La sortie standard est le SQL et le flux d’erreur contient son empreinte. Comparer à l’empreinte du dernier test de cette révision. Cette commande n’établit aucune connexion.
3. Après autorisation de production, appliquer uniquement cette transaction, avec le rôle habituel d’installation. Ne jamais appliquer le répertoire `supabase/operations/billing`, les fixtures de recette ou un envoi global des migrations. Conserver `trainer_billing` hors des schémas exposés. Les deux appels publics utilisent le schéma déjà en service. Les tables, documents et places sont vides et le contrôle est fermé.
4. Vérifier les droits, les alertes Supabase et l’absence de lecture depuis un compte hors pilote. Vérifier avec les deux identités approuvées, sans emprunter leurs sessions. Le client HTTPS reste fermé à moins que `VITE_BILLING_PILOT_ORIGIN` corresponde exactement à l’origine du site et que `VITE_BILLING_PILOT_API` corresponde à l’origine de l’API utilisée par l’application, sans barre finale. Laisser `VITE_BILLING_FIXTURE` vide. Ces deux variables de sélection ne donnent aucun droit en base. Vérifier le domaine de l’application installée avant de choisir l’origine publique.
5. Pour chaque place approuvée, appeler sous le rôle opérateur `trainer_billing.stage_owner(slot, compte, fiche, siren, raison_sociale, adresse)` avec des paramètres privés. Vérifier le résultat en lecture et conserver la référence de l’entreprise hors de Git. La place créée est désactivée. Un appel identique ne réactive jamais une place. Une entreprise déjà présente ne peut pas être réattribuée par cet outil.
6. Sur accord d’ouverture, appeler `trainer_billing.seat_access(slot, compte, entreprise, true)` pour chaque personne validée. Activer ensuite le contrôle global dans une transaction vérifiée. Valider d’abord sur le compte de l’opérateur dans son espace formateur, puis sur le second compte autorisé. Vérifier également l’absence de menu dans l’espace organisme. L’ajout ultérieur d’un autre volontaire commence à l’étape 5. Une invitation nécessite un accord d’envoi distinct.
7. Suivre les refus et les erreurs par nombre et par type, sans journaliser les paramètres des appels, les noms, les montants, les identifiants de connexion ou le contenu des brouillons.

## Suspension et retour arrière

Pour suspendre une seule personne, utiliser `trainer_billing.seat_access(slot, compte, entreprise, false)`. Pour bloquer tous les accès, l’opérateur exécute la commande suivante sur le projet contrôlé.

```sql
update trainer_billing.pilot_control set enabled=false where singleton;
```

Contrôler le refus serveur avant d’envisager un retour à l’interface précédente. Les écrans actifs revérifient les droits au retour au premier plan et périodiquement. Une désactivation ne peut pas récupérer des informations déjà consultées. Ne supprimer ni schéma, ni tables, ni profils. Une restauration applicative ne restaure pas la base. Pour reprendre, vérifier les places actives et les rattachements avant de rouvrir le contrôle global.

## Information et données personnelles à valider avant ouverture

Projet de notice pour les formateurs

> Tu peux enregistrer tes paramètres, les coordonnées professionnelles de tes clients et des brouillons associés à tes missions. Ton espace organisme ne donne pas accès à ces données. Elles restent rattachées à ton entreprise après une suspension du pilote pour permettre une reprise. Un brouillon retiré disparaît de ta liste et reste enregistré avec sa date de retrait. N’ajoute ni données médicales, ni coordonnées bancaires, ni informations sur les stagiaires dans les champs libres. Pour une demande d’accès, de correction ou d’effacement, écris à contact@clementplane.fr. Continue d’émettre tes factures dans ton logiciel habituel.

Revoir les CGU, la confidentialité, le registre, les délais de conservation, la procédure de droits et le traitement des incidents. Documenter les responsabilités respectives, les instructions des émetteurs, la conservation après retrait d’un brouillon ou fermeture d’un compte et la purge des sauvegardes. Les événements de ce pilote gardent la référence de l’auteur, la commande, la révision et une empreinte de la demande. Les commandes de l’interface ne remplacent pas une demande d’effacement. Le pilote ne crée pas de nouveau prestataire, de traceur ni d’envoi externe. Il reste à vérifier le périmètre des accords existants pour ce traitement. Les conditions publiques et les versions acceptées par les utilisateurs n’ont pas été modifiées.

L’ouverture générale devra conserver les mêmes références d’entreprises, de clients et de brouillons. Toute évolution du modèle devra être additive et répétée sur une copie de contrôle avec vérification des références, des totaux et de l’historique avant mise en production.

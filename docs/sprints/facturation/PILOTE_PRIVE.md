# Pilote privé de facturation · préparation à l’ouverture

**Décision du 23 décembre 2026.** Les premiers utilisateurs veulent facturer réellement. Le service doit conserver les données dans la base définitive au moment d’élargir l’accès. La version limitée aux brouillons ne répond pas à cette demande. La [branche #61](https://github.com/Macor77/clementplane/pull/61) est en développement. L’ouverture, les invitations et les envois restent fermés.

## Parcours prévu et état du développement

1. L’opérateur réserve un accès à partir du compte confirmé et de sa fiche formateur. La personne invitée renseigne elle-même son SIREN, son nom professionnel et son adresse dans **Factures**. Elle peut corriger sa demande. La clé de contrôle du SIREN ne prouve aucune habilitation.
2. La validation porte sur la dernière version de la déclaration. L’accès effectif demande une activation distincte. Un SIREN déjà enregistré nécessite une vérification privée du rattachement. Aucun accès automatique ni second émetteur.
3. Le titulaire gère les clients, les paramètres et les brouillons associés à ses missions. Les paramètres sensibles et la soumission d’une numérotation demandent un second facteur. Le délai client vide reprend le délai général, zéro indique un règlement immédiat.
4. Le volet **Préparer la numérotation** est facultatif. Un utilisateur qui souhaite découvrir les écrans peut conserver son outil actuel et s’abstenir de renseigner la série. Une entreprise déjà équipée coordonnera le changement d’outil au moment du passage effectif. La proposition ne consomme aucun numéro.
5. Pour le double profil habilité, **Mes factures** sur l’accueil OF présente les derniers brouillons et les cinq pièces émises les plus récentes. Les cumuls encaissés et les soldes proviennent des mêmes écritures que dans l’espace formateur. L’ouverture d’un brouillon renvoie au document d’origine. Ce droit est personnel.

**Limite actuelle.** Les données d’archive et de règlement sont alimentées uniquement par les essais sur base jetable. Les contrôles de conservation portent sur un spécimen PDF, un fichier XML de test et un instantané JSON. La présence de ces fichiers ne prouve ni la conformité du rendu ni l’acceptation d’une transmission. Aucun accès d’écriture aux archives ou aux règlements depuis le navigateur. Les formulaires d’émission et d’envoi de la [simulation](GUIDE_FORMATEUR.md) restent séparés.

## Conditions d’ouverture

| Point | État au 23 décembre | Contrôle ou opération restante |
| --- | --- | --- |
| Branche candidate et installation | Hors production | Contrôler les [résultats de la révision](https://github.com/Macor77/clementplane/pull/61/checks), l’empreinte du paquet et le dernier état de main. |
| Identité et confidentialité | À vérifier pour chaque titulaire | [Essais d’admission et des deux espaces](../../../tests/billing/durable_site.py). Validation privée de l’entreprise et de la capacité à agir pour elle. Aucun nom de volontaire dans le dépôt. |
| Première série ou reprise | Préparation | [Cas limites](../../../tests/billing/durable_series.py). Rapprochement individuel de la dernière pièce, de sa date et du prochain numéro. Aucune série issue de la simulation. |
| Originaux, affectations et encaissements | Conservation à l’essai | [Archives de contrôle](../../../tests/billing/durable_archive.py), refus d’écrasement et de double facturation. Une annulation d’encaissement ajoute une écriture inverse et conserve l’original. Valider la chaîne de génération et le contrôle indépendant des originaux. |
| Restauration et élargissement | Répétition sur base jetable | [Comparaison des tables et des droits](../../../tests/billing/durable_continuity.py). La répétition simule six accès sur la copie. Le paquet conserve la limite de cinq. Vérifier séparément les sauvegardes du projet et la restauration en hébergement réel. |
| Émission utilisable | Fermée | Raccorder le contrôle des mentions, le rendu des originaux et la confirmation définitive au serveur. Tester les avoirs, les règlements depuis l’interface et la remise au destinataire, y compris le dépôt manuel. Une liaison à SUPER PDP reste facultative. |
| Information des participants | En préparation | Valider le [traitement des données](DONNEES_ET_CONTRATS.md), les modalités de conservation, la restitution et la notice. |
| Ouverture | Non autorisée | Présenter les preuves et limites à Vincent avant toute intervention sur la production. |

## Préparation côté opérateur

1. Vérifier la révision, le projet de production attendu et l’état de ses sauvegardes. Contrôler la restauration sur une cible indépendante avant la première ouverture. Aucun script ne doit être lancé à partir d’un projet lié par défaut.
2. Depuis la racine de la révision vérifiée, construire hors du dépôt le SQL unique via `python3 supabase/operations/pilot/package.py`. La sortie standard est le SQL et le flux d’erreur contient son empreinte. Comparer à l’empreinte du dernier test de cette révision. Cette commande n’établit aucune connexion.
3. Après autorisation de production, appliquer uniquement cette transaction, avec le rôle habituel d’installation. Ne jamais appliquer le répertoire `supabase/operations/billing`, les fixtures de recette ou un envoi global des migrations. Conserver `trainer_billing` hors des schémas exposés. Les cinq appels publics utilisent le schéma déjà en service. Les tables, documents et places sont vides et le contrôle est fermé.
4. Vérifier les droits, les alertes Supabase et l’absence de lecture depuis un compte hors pilote. Vérifier avec les deux identités approuvées, sans emprunter leurs sessions. Le client HTTPS reste fermé à moins que `VITE_BILLING_PILOT_ORIGIN` corresponde exactement à l’origine du site et que `VITE_BILLING_PILOT_API` corresponde à l’origine de l’API utilisée par l’application, sans barre finale. Laisser `VITE_BILLING_FIXTURE` vide. Ces deux variables de sélection ne donnent aucun droit en base. Vérifier le domaine de l’application installée avant de choisir l’origine publique.
5. Après accord, réserver chaque place avec `trainer_billing.offer_setup(slot, compte, fiche)`. Le contrôle global doit être ouvert pour que le titulaire voie le formulaire. Une invitation par e-mail demande un accord d’envoi distinct. Pour retirer une demande avant son approbation, supprimer uniquement la demande identifiée par les trois clés et la version examinée.
6. Comparer les pièces et l’identité de l’entreprise par un canal privé. Vérifier les droits de la personne. Lire la demande dans `trainer_billing.setup_requests`, puis appeler `trainer_billing.approve_setup(slot, compte, fiche, revision)`. Si la version a changé, vérifier la nouvelle déclaration. En cas d’entreprise existante, interrompre ce rattachement. Ne jamais écraser l’entreprise ni réattribuer ses pièces.
7. Vérifier l’émetteur retourné et la place désactivée. Activer le compte autorisé par `trainer_billing.seat_access(slot, compte, entreprise, true)`. La suite concerne seulement le titulaire concerné.
8. Pour autoriser la consultation OF, vérifier la concordance du SIREN, du SIRET éventuel et du double statut, puis utiliser `trainer_billing.organization_view(compte, entreprise, organisme, true)`. Vérifier le refus pour un autre membre. Passer `false` pour retirer uniquement cette vue. Un changement de compte, de rattachement ou d’identifiant d’entreprise entraîne un nouveau contrôle.
9. Pour un passage à la facturation effective, rapprocher la dernière pièce ailleurs et l’arrêt de la série précédente. Vérifier la révision exacte dans `trainer_billing.series_plans`. L’approbation par `trainer_billing.approve_series(entreprise, revision)` fige l’ouverture et ne doit intervenir qu’au moment convenu. Ne pas l’appliquer pour une simple visite ni avant que la chaîne d’émission soit opérationnelle.
10. Suivre les refus et les erreurs par nombre et par type, sans journaliser les paramètres, les noms, les montants, les identifiants de connexion ou le contenu des pièces.

## Suspension et retour arrière

Pour suspendre une seule personne, utiliser `trainer_billing.seat_access(slot, compte, entreprise, false)`. Pour bloquer tous les accès, l’opérateur exécute la commande suivante sur le projet contrôlé.

```sql
update trainer_billing.pilot_control set enabled=false where singleton;
```

Contrôler le refus serveur avant d’envisager un retour à l’interface précédente. Les écrans actifs revérifient les droits au retour au premier plan et périodiquement. Une désactivation ne peut pas récupérer des informations déjà consultées. Ne supprimer ni schéma, ni tables, ni profils. Une restauration applicative ne restaure pas la base. Pour reprendre, vérifier les places actives et les rattachements avant de rouvrir le contrôle global.

## Information et données personnelles à valider avant ouverture

Projet de notice limité à la version de préparation, à compléter avant toute émission réelle

> Tu peux enregistrer tes paramètres, les coordonnées professionnelles de tes clients et des brouillons associés à tes missions. Si tu diriges aussi un organisme et que le rattachement est validé, tu peux y consulter personnellement le suivi de la même entreprise. Elles restent rattachées à ton entreprise après une suspension du pilote pour permettre une reprise. Un brouillon retiré disparaît de ta liste et reste enregistré avec sa date de retrait. N’ajoute ni données médicales, ni coordonnées bancaires, ni informations sur les stagiaires dans les champs libres. Pour une demande d’accès, de correction ou d’effacement, écris à contact@clementplane.fr. Continue d’émettre tes factures dans ton logiciel habituel.

Revoir les CGU, la confidentialité, le registre, les délais de conservation, la procédure de droits et le traitement des incidents. Documenter les responsabilités respectives, les instructions des émetteurs, la conservation après retrait d’un brouillon ou fermeture d’un compte et la purge des sauvegardes. Les événements de ce pilote gardent la référence de l’auteur, la commande, la révision et une empreinte de la demande. Les commandes de l’interface ne remplacent pas une demande d’effacement. Le pilote ne crée pas de nouveau prestataire, de traceur ni d’envoi externe. Il reste à vérifier le périmètre des accords existants pour ce traitement. Les conditions publiques et les versions acceptées par les utilisateurs n’ont pas été modifiées.

## Continuité

L’ouverture générale étendra les droits sur les mêmes entreprises. Une évolution du schéma devra préserver les identifiants, les liens aux missions, les réglages, les clients, les brouillons y compris retirés, les séries, les pièces, les empreintes des fichiers, les écritures et leurs annulations. Intégrer également les avoirs, justificatifs et accusés dès leur raccordement. Comparer les inventaires, les montants et les autorisations avant et après. En cas d’écart, suspendre les nouvelles écritures et rapprocher les événements avant toute reprise. Ne jamais restaurer une ancienne série sur une entreprise qui a continué d’émettre.

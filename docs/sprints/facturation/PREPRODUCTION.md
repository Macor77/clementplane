# Vérifier l’isolement de la facturation avant le pilote

## Recette Supabase temporaire du 22 décembre 2026

Essai avec les composants de facturation de `899da61` sur une branche Supabase neuve en Europe, sans copie des données de production. Les contrôles portent sur le module isolé, avec PostgreSQL 17.12 et GoTrue 2.200.0. Aucun raccordement de l’application de production, du prestataire de facturation ou d’un service d’envoi.

### Installation et limites

Le service de base de données était disponible. Le rejeu automatique de l’historique de Clementplane a échoué sur l’absence de `public.missions`. Le premier fichier [create_missions](../../../supabase/migrations/20260716180000_create_missions.sql) est vide et le [suivant](../../../supabase/migrations/20260716183000_adjust_missions_schema.sql) modifie immédiatement cette table. L’historique des migrations existantes n’a pas été modifié. Avant un essai du parcours complet, reconstituer le schéma initial à partir d’une référence vérifiée, sans ligne de production, et démontrer le rejeu sur une base vierge.

La branche ne contenait alors aucun utilisateur, objet stocké ou table publique. Les 41 scripts métier jusqu’au 050 ont été assemblés pour ce seul essai. Les sept dépendances minimales des missions et profils ont été isolées dans un schéma privé. Les fonctions d’identité de Supabase sont appelées avec les droits de l’appelant via deux fonctions SQL privées. L’extension pgcrypto existante reste dans son schéma d’origine. Un schéma HTTP temporaire a limité les appels aux opérations testées et à quatre vues, avec les droits de l’appelant. La référence du projet et les secrets sont absents du dépôt. Ces adaptations ne constituent pas une migration de production.

### Résultats

| Épreuve | Observation |
| --- | --- |
| Règles métier en transaction | Quatre factures de 300 € sur la même série. Délais successifs de 0, 30, 5 puis 30 jours. Note de ligne et service destinataire préservés. Annulation de la transaction vérifiée après export. |
| Connexions par mot de passe | Trois comptes fictifs, deux places actives. Les trois identités et seize lectures alternées ont été contrôlées via HTTPS avec les en-têtes de confidentialité. Le troisième compte, membre sans place, ne voit aucune ligne et ne peut pas écrire. |
| Demandes simultanées | Deux enregistrements du même brouillon puis deux confirmations avec la même référence de commande. Chaque entreprise a reçu une seule facture QA-0001. Pour le 22 décembre, échéance le jour même avec zéro jour et le 21 janvier avec le délai par défaut de 30 jours. |
| Transmission simulée | Deux préparations du même XML et une seule réservation. Contrôle du service COMPTA et de la note de ligne. Deux demandes par opération pour les règlements de 75 € et 45 €, puis l’annulation de 75 €. Net de 45 €, solde de 255 €. Aucun envoi au prestataire. |
| Second facteur et archives | Export refusé avec un seul facteur, puis réussi après validation TOTP sur le compte de test. PDF généré par le moteur local depuis la tâche réservée sur le serveur, déposé sur Supabase, relu par le client et retrouvé à l’identique dans l’export paginé. Le XML a passé les contrôles XSD, CEN et FNFE configurés pour le test. |
| Restauration | Deux lots issus du serveur, restaurés dans un second coffre local puis comparés. Le premier contient quatre instantanés avec PDF reconstruits. Le second contient le PDF archivé. Le lecteur refuse une copie altérée. La restauration d’une instance Supabase complète reste à tester. |
| Révocation individuelle | À session inchangée, disparition des données et refus de l’écriture, du PDF et d’une page d’export déjà commencé. L’autre entreprise garde ses droits. À la réactivation, PDF inchangé et prochain numéro QA-0002. |
| Suspension générale | Les trois sessions ont perdu l’accès en lecture et en écriture. Les deux pièces émises et le PDF conservé étaient toujours présents avant la fermeture. |

Supabase a relevé un chevauchement de règles de lecture des coordonnées bancaires. Le script de recette 014 sépare maintenant insertion et mise à jour. Un essai avec deux IBAN fictifs a confirmé la création, le rejeu, la modification et l’isolement entre émetteurs. Après correction, le contrôle des problèmes de niveau avertissement ou supérieur n’a renvoyé aucun élément. Les huit tables signalées à titre informatif avec filtrage actif sans règle de lecture restent fermées aux utilisateurs ordinaires.

**Fin de l’essai.** Le 22 décembre, de 11 h 44 à 11 h 59 à Paris. Les trois sessions ont été déconnectées. Le contrôle final a relevé zéro session, zéro compte étranger au test et zéro coordonnée bancaire enregistrée. Suppression confirmée par Supabase puis vérifiée dans la liste des branches. Aucun changement de la branche principale ou de la branche préexistante. Les essais suivants nécessitent une nouvelle cible. Les contrôles sur téléphone réel et la validation de la transmission avec SUPER PDP restent distincts.

## Essais locaux du 22 décembre 2026

Quatre tests réussis sur une base jetable PostgreSQL 17 avec les scripts jusqu’au 050. Trois utilisateurs fictifs se sont connectés par mot de passe à GoTrue 2.197.0. Les deux titulaires ont chacun enregistré un brouillon via PostgREST 14.1. La répétition de la demande a renvoyé la même révision sans créer de doublon. Le retrait de la deuxième place a pris effet sur la session toujours ouverte. Le deuxième titulaire ne pouvait plus consulter, modifier ni créer de brouillon. Le premier a conservé ses droits. Ces écritures sont réservées au test local jetable. Les lectures SQL directes, le refus d’une cible inconnue et les anomalies de réponse sont également testés.

Dans ces quatre tests locaux, la construction des URL et les anomalies de transport ont été simulées. Le contrôle en lecture seule du dépôt reste sans cible par défaut. La recette hébergée ci-dessus a réutilisé les contrôles d’identité et de vues avec un adaptateur HTTP temporaire.

## Rejouer sans accès externe

Depuis la racine, utiliser le conteneur de [validation](VALIDATION_ET_BASCULE.md) déjà construit.

```sh
docker run --rm --network none --user postgres --entrypoint python3 \
  -v "$PWD:/checkout:ro" -w /checkout clementplane-billing-test \
  -m unittest discover -s tests/billing -p test_preproduction.py -v
```

Attendre quatre réussites. Sans les deux services HTTP installés et indiqués dans `BILLING_TEST_GOTRUE` et `BILLING_TEST_POSTGREST`, le test des connexions est ignoré.

## Préparer la vérification distante

1. Réserver un projet Supabase dédié, vierge de données réelles. Préparer les dépendances du schéma sans copier les comptes, les secrets ou les canaux sortants. Faire relire les scripts candidats sur cette cible. Le générateur de base de test local remplace des services Supabase et doit rester local.
2. Préparer l’accès limité au schéma `billing_api` avec les droits de la recette et les en-têtes de confidentialité attendus. Séparer la configuration de l’hébergement et les journaux. Bloquer les courriels, notifications, tâches externes et transmissions. Le déploiement automatique de la branche demeure désactivé.
3. Vérifier la référence du nouveau projet et la renseigner dans `REHEARSAL_REF` de [preproduction.py](../../../tests/billing/preproduction.py) lors d’une modification revue. Sa valeur initiale `None` provoque un arrêt avant toute lecture de session ou requête. La commande ne reçoit ni adresse libre ni configuration Vite.
4. Préparer les trois comptes fictifs ci-dessous sans émission ni invitation. Garder les identifiants attendus du jeu de données indépendamment du résultat des requêtes testées.

| Compte | Attribution | Résultat attendu |
| --- | --- | --- |
| billing-a@example.invalid | Propriétaire de A, place active | Une entreprise A et son unique brouillon |
| billing-b@example.invalid | Propriétaire de B, place active | Une entreprise B et son unique brouillon |
| billing-outside@example.invalid | Propriétaire de A, sans place | Aucune ligne dans les quatre vues |

## Lancer le contrôle distant après configuration

Depuis un poste de test, alimenter `python3 tests/billing/preproduction.py` par un flux JSON privé sur l’entrée standard. Le flux contient la référence `project`, la clé publique `publishable` et trois objets `a`, `b`, `outside`. Chacun contient l’UUID du compte `account` et un jeton de session court `token`. Pour les deux comptes autorisés, ajouter les UUID `trainer`, `entity` et `document`. N’utiliser aucun mot de passe, jeton de renouvellement ou secret d’administration. Ne rien inscrire dans le dépôt, les arguments, le terminal ou les journaux.

Le contrôle filtre d’abord les erreurs de saisie. Seul le serveur vérifie l’identité. Le contrôle enchaîne trois lectures d’identité et seize lectures financières sans filtre par entreprise, dans l’ordre A, B, hors pilote, A. Il compare le nombre total de lignes, les identifiants, les permissions et les en-têtes de confidentialité. Seuls les identifiants et droits nécessaires sont demandés aux vues financières. Aucune redirection HTTP n’est suivie. Un écart rend le code de sortie non nul et interrompt le parcours.

Le succès concerne uniquement ces lectures. Il reste à vérifier les écritures concurrentes, la restauration indépendante, les accès avec second facteur, l’application installée et les canaux de transmission dans les environnements prévus. En fin de recette, retirer les places fictives, révoquer les sessions et désactiver la cible. Voir les [critères du pilote](VALIDATION_ET_BASCULE.md#pilote-privé-de-facturation).

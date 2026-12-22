# Vérifier l’isolement de la facturation avant le pilote

## Résultat du 22 décembre 2026

Quatre tests réussis sur une base jetable PostgreSQL 17 avec les scripts jusqu’au 050. Trois utilisateurs fictifs se sont connectés par mot de passe à GoTrue 2.197.0. Les deux titulaires ont chacun enregistré un brouillon via PostgREST 14.1. La répétition de la demande a renvoyé la même révision sans créer de doublon. Le retrait de la deuxième place a pris effet sur la session toujours ouverte. Le deuxième titulaire ne pouvait plus consulter, modifier ni créer de brouillon. Le premier a conservé ses droits. Ces écritures sont réservées au test local jetable. Les lectures SQL directes, le refus d’une cible inconnue et les anomalies de réponse sont également testés.

La construction des URL du projet hébergé et les anomalies de transport ont été simulées. Aucun projet distant n’a été raccordé. Le contrôle n’active ni la facturation sur un hôte externe ni les envois.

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

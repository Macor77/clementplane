# Facturation · recette serveur du 15 décembre 2026

**Décision de recette** — poursuivre sur données fictives. Le programme #39 reste ouvert. La démonstration v11, les comptes utilisateurs, les envois et la production restent inchangés.

Le code de référence est [aa786a1](https://github.com/Macor77/clementplane/commit/aa786a1b387924cf72927b8b82a179829585832e). Cette branche part de la PR #51 et reprend les six fichiers de la PR #52, avec un numéro SQL distinct. La nouvelle branche exclut son propre aperçu Vercel. Les scripts sont destinés à une base de recette neuve, hors des migrations automatiques. Ne pas appliquer ces scripts sur une base en service.

## Ce qui a été vérifié

| Exigence | Preuve du 15 décembre | État et suite |
| --- | --- | --- |
| Récupérer un dépôt incertain sans doublon | Tests Node des réponses perdues, recherche sur plusieurs pages, comparaison des octets et refus des doublons | Vérifié en mémoire. Confirmer avec le prestataire. |
| Conserver les statuts sans solder la facture | Tests de reprise après coupure et de refus de page incohérente. Journal PostgreSQL, rejeu, rejet et séparation par entreprise | Vérifié par composant. Relier les deux en sandbox. |
| Calculer sans navigateur | Émission, paiement antidaté, annulation et recalcul du jour initial, panne, deux processus concurrents, résultat périmé, transaction annulée | Vérifié en local. Aucun processus installé en ligne. |
| Protéger les relances manuelles | Contrôles de solde, dernière relance, litige, double clic, destinataire de la facture et annulation | Vérifié sur le composant isolé et en SQL. Envoi réel fermé. |
| Restaurer les pièces et les relevés | Sauvegarde chiffrée, reçu distinct, altérations, export de 120 pièces, restauration sur un autre serveur PostgreSQL local | Vérifié sur données fictives. Choix du coffre externe, clés et conservation à valider. |
| Vérifier le parcours complet en ligne | V11 sur téléphone physique, contrat, avis fiscal, sécurité et essai réel du prestataire | En attente. Aucune décision de déploiement. |

## Reproduire sur base jetable

Les procédures d’installation figurent dans [Validation et bascule](VALIDATION_ET_BASCULE.md). Les tests Python utilisent un serveur local créé à la demande, sans reprendre les paramètres de connexion de l’application. Le lanceur a besoin de Node pour le calcul, de psycopg, de cryptography et des binaires PostgreSQL avec XML et pgcrypto. Les tests de restauration demandent également pg_dump, createdb et pg_restore.

```sh
node --test tests/billing/*.test.mjs tests/billing/portable_trial.mjs
PYTHONPATH=.:tests/billing python3 -m unittest -v test_vault test_foundation
```

- 32 tests Node réussis, avec PDF, contrats, statuts et calculs.
- 34 tests Python réussis avec PostgreSQL 16.13 et le coffre local. Les 30 scénarios SQL indépendants des outils de sauvegarde ont aussi réussi sous PostgreSQL 17.9.
- Chromium sur le composant React de suivi, avec appels remplacés par des données fictives, à 320, 390, 768 et 1 440 pixels. Contrôles du débordement, de l’heure de Paris, de la séparation des entreprises, du double clic et des factures en litige ou soldées. Le scénario complet du dépôt passe par la CI.
- Les essais locaux ne couvrent pas la passerelle HTTP complète, le second facteur GoTrue réel, une PWA installée ou une certification du format par le fournisseur.

Le test `test_server_reporting_rebuilds_after_reversal_and_restart` montre le lancement et l’arrêt de `run_local_worker`. Ce traitement accepte uniquement une connexion de recette sur 127.0.0.1. Une liste d’entreprises explicite limite le travail. Le rôle interne sans connexion dispose seulement des deux fonctions de préparation. Le navigateur n’accède ni aux réservations ni aux brouillons internes. L’export du propriétaire comporte le journal et les versions, sans jeton de réservation.

## Validation restante avant un pilote

1. **Entreprise fictive** — obtenir le compte de test SUPER PDP et ses habilitations. Vérifier la société, les permissions et l’environnement avant toute opération. Garder les secrets hors du dépôt.
2. **Parcours fournisseur** — enregistrer les résultats pour une facture, un avoir, une pièce rejetée, une interruption après dépôt, un paiement partiel et son annulation. Réconcilier la référence, l’original, les statuts et les montants. Vérifier qu’aucune reprise n’émet deux fois la pièce.
3. **Points à confirmer par écrit** — accès multi-émetteurs et révocation, signatures d’événements, délais de visibilité, restitution de l’original, régularisation des périodes, contrôles d’identité, tarification, hébergement, incident et sortie. Aucun contact fournisseur lancé.
4. **Données** — conserver le reçu de la copie séparément de la clé de déchiffrement et du fichier. Valider le coffre indépendant, les habilitations, les délais de restauration, les mesures de purge et la mise à jour du registre et de la notice. Les essais ne valent pas validation réglementaire.
5. **Retour arrière** — arrêter le processus local par son signal d’arrêt et conserver les résultats de recette si nécessaire. Pour abandonner cette version, revenir sur la branche de composition et recréer une base jetable. Aucune modification du site en ligne à annuler.

Le module formateur garde sa simulation manuelle. Aucune campagne, relance réelle, modification DNS ou notification de compte ou de mission. La délivrabilité générale reste distincte du présent lot.

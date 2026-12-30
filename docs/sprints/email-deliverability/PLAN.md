# Fiabiliser les e-mails Clementplane — sprint #53

Mandat du 30 décembre 2026 : développer en autonomie le périmètre confirmé dans la conversation de pilotage. Le programme Formateurs partenaires est indépendant ; sa participation ou son calendrier ne conditionne aucun développement ni aucune recette.

## Résultat attendu

Préserver les messages essentiels lorsque la facturation et les nouveautés prennent de l’ampleur. Conserver les relances manuelles, prévenir doubles envois et relances récentes, suivre rejets et incertitudes sans assimiler acceptation par Brevo, remise au serveur et lecture humaine.

## Architecture retenue

- Quatre flux contrôlés côté serveur : essential (missions, compte), billing (factures), billing_reminders (relances), news (nouveautés). La pause des relances laisse les factures et les messages essentiels indépendants.
- Journal d’événements dédupliqué, séparé du statut courant, contrôles atomiques avant soumission, suppressions pour erreurs définitives/plaintes. Aucune reprise aveugle après résultat incertain.
- Expéditeurs séparés pour news et billing lorsque les contrôles sont activés ; vérification DNS et prestataire indispensable avant activation. Un sous-domaine n’est pas une garantie d’isolation de réputation/IP.
- Tableau réservé à platform_admin : compteurs, incidents, historique et plafonds ; aucune adresse de destinataire dans cette synthèse.
- Contrôles sous drapeau serveur EMAIL_DELIVERY_GUARDS_ENABLED. Désactivés par défaut pour livrer séparément migrations et fonctions. Activés : erreur du contrôle = refus d’envoi, sans contournement.
- Les avis d’accès à la facturation sont des messages de compte, donc essential. Le pilote réel conserve son périmètre ; ce sprint n’active ni transmission de factures ni relances réelles.

## Critères d’acceptation

1. Un non-administrateur ne lit ni ne modifie les contrôles d’envoi.
2. Deux demandes concurrentes ne dépassent pas le quota et ne soumettent pas deux fois le même envoi.
3. Un événement répété n’ajoute pas de doublon ; un événement tardif ne supprime pas l’historique.
4. Hard bounce, invalidité ou plainte bloquent les nouveaux envois concernés ; une ouverture ne lève jamais ce blocage.
5. Une pause facturation/nouveautés laisse essential indépendant ; un échec SQL n’entraîne aucun envoi si le drapeau est actif.
6. Les réponses et décisions métier restent enregistrées même si l’e-mail échoue.
7. Les relances restent explicites ; le destinataire et la dernière tentative sont visibles, avec nouvelle confirmation si la dernière relance a changé.
8. Les écrans distinguent simulation, acceptation prestataire, remise, erreur et incertitude.
9. Tests hors ligne, données fictives, aucune campagne ni message réel déclenché par la recette.

## Exclusions et exploitation

Pas de relances automatiques, pas de garantie de boîte principale ou de lecture, pas de changement de plateforme e-mail, pas de programme partenaires. Le SMTP Supabase Auth et le service documentaire/VPS sont inventoriés comme chemins séparés ; ils ne sont pas assimilés au transport HTTP des fonctions Supabase.

Livraison préparée sur branche dédiée, PR révisable. Pas de modification DNS/Brevo, activation de production ni envoi réel dans le mandat de développement. La clôture de développement ne vaut pas clôture d’exploitation : voir CLOSURE.md.

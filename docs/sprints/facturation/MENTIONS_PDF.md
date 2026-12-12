# Mentions du PDF de facturation formateur

Vérification du 11 décembre 2026. Périmètre étudié : professionnel établi en France métropolitaine facturant une entreprise française en euros. L’OF donneur d’ordre figure dans le bloc « Client ». Le bénéficiaire final et le lieu d’intervention peuvent distinguer deux sessions sur les lignes.

| Rubrique | Informations à porter sur la facture selon la situation |
| --- | --- |
| Entreprise émettrice | SIREN, adresse et identité juridique. Pour une EI, y compris au régime micro, nom et prénom précédés ou suivis de « EI » ou « Entrepreneur individuel ». Pour une société commerciale usuelle, dénomination, siège, forme et capital. Ajouter « RCS » et la ville du greffe pour une entreprise immatriculée au RCS. Indiquer aussi l’adresse de facturation si elle diffère. |
| Acheteur | Nom légal, adresse et adresse de facturation distincte si elle existe. Reprendre le numéro de bon de commande établi préalablement par l’acheteur. |
| Pièce et opérations | Type de pièce, numéro chronologique continu, date d’émission, date de livraison ou d’achèvement de la prestation (date de versement pour l’acompte). Pour les sessions groupées, les dates par ligne permettent d’identifier la prestation. Indiquer désignation, quantité, unité, prix unitaire HT et réductions acquises. |
| Taxe et totaux | Appliquer le taux ou le motif d’exonération à l’opération concernée. Faire apparaître les identifiants TVA applicables, la ventilation de la base et de la taxe par taux, ainsi que les totaux HT et TTC. Pour une facture de solde, identifier les acomptes déduits. |
| Règlement entre professionnels | Date d’échéance, conditions d’escompte, y compris l’absence d’escompte, taux des pénalités de retard et indemnité forfaitaire de recouvrement de 40 €. L’IBAN facilite le virement. Son impression et celle du logo relèvent du choix du formateur. |
| APE / NAF, SIRET | Le code APE est facultatif sur une facture ordinaire. Le SIRET permet d’identifier un établissement si le client ou un circuit le demande. Le SIREN de l’émetteur doit rester identifiable. |

[Service Public Entreprendre, mentions de facturation](https://entreprendre.service-public.gouv.fr/vosdroits/F31808) · [Code de commerce, R. 123-237](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000045710304) · [Service Public Entreprendre, code APE](https://entreprendre.service-public.gouv.fr/vosdroits/F33050).

## Formation et TVA

Le numéro de déclaration d’activité et la région d’enregistrement concernent la formation professionnelle. Le prestataire les indique sur la convention ou, en l’absence de convention, sur le bon de commande, le devis, la facture ou le contrat selon le document utilisé. Le premier contrat ou la première convention bénéficie de l’exception prévue par le texte. Employer la formule de déclaration précisée à l’article R. 6351-6. [Code du travail, R. 6351-6](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000052016252).

En décembre 2026, la franchise en base relève de l’article 293 B du CGI. Pour le prestataire privé titulaire de l’attestation administrative, l’exonération des formations professionnelles continues éligibles relève de l’article 261, 4, 4°, a du CGI. Une prestation de conseil ou une vente indépendante doit être qualifiée séparément. Le seul numéro de déclaration d’activité ne justifie pas l’exonération. [DGFiP, franchise](https://www.impots.gouv.fr/professionnel/questions/en-tant-que-micro-entrepreneur-puis-je-etre-redevable-de-la-tva) · [BOFiP, formation professionnelle, § 190 et suivants](https://bofip.impots.gouv.fr/bofip/943-PGP.html/identifiant%3DBOI-TVA-CHAMP-30-10-20-50-20180404).

La recodification de la TVA prend effet le 1er janvier 2027. La DGFiP accepte les anciennes références sur les factures jusqu’au 30 juin 2028. Pour de nouvelles règles, vérifier la référence selon la date de la pièce et le régime applicable. Conserver les mentions historiques des pièces déjà émises. [BOFiP, rescrit de transition](https://bofip.impots.gouv.fr/bofip/15140-PGP.html/ACTU-2026-00126) · [CIBS, L. 233-3, franchise française](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054524584) · [CIBS, L. 213-93, formation](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054526207).

## Écarts relevés et portée de la recette

Au commit `11bfccae`, le PDF de recette imprimait déjà SIREN, nomenclature des lignes, dates, TVA, totaux et conditions renseignées. Il présentait les régimes sans leur base légale explicite, utilisait une seule adresse par partie et ne proposait aucun champ distinct pour le statut de l’émetteur ou son logo. Pour une émission réelle, vérifier que les clauses libres contiennent bien le taux de pénalités et les conditions applicables au client.

La réforme ajoute selon le calendrier applicable le SIREN du client professionnel, la nature des opérations, l’adresse de livraison des biens si distincte et l’option pour la TVA sur les débits lorsqu’elle s’applique. L’obligation d’émission concerne les grandes entreprises et ETI depuis le 1er septembre 2026, puis les PME et microentreprises à compter du 1er septembre 2027, pour les opérations dans le champ. Tester l’adresse de livraison complète sur une vente de biens et distinguer celle-ci de la ville d’une session. Vérifier les données du PDF et du flux structuré sur les mêmes cas avant tout pilote. [Service Public Entreprendre](https://entreprendre.service-public.gouv.fr/vosdroits/F31808) · [DGFiP, champ des opérations](https://www.impots.gouv.fr/professionnel/questions/je-nemets-pas-de-facture-ou-je-facture-sans-tva-suis-je-concerne-par-la).

## Modèle A4 de recette

Les nouveaux documents regroupent identité, client facturé, interventions, totaux et règlement. Dans les paramètres « Facture et logo », le propriétaire choisit le statut et les mentions qui le concernent. Un logo PNG ou JPEG devient une petite image RVB intégrée à la pièce. L’aperçu A4, le téléchargement et la restitution utilisent le même modèle. L’émission fige le profil de l’émetteur, le logo et les adresses. Les anciens originaux continuent d’utiliser leur modèle précédent. Pour une vente de biens, la facture permet de saisir une adresse de livraison distincte, également reprise dans le XML de recette.

## Vérification avant émission

Un brouillon peut être enregistré sans client, ou avec des lignes incomplètes. « Émettre en simulation » affiche chaque donnée à compléter, sa rubrique et une action « Corriger ». Le formateur revient sur son brouillon après avoir corrigé les paramètres ou la fiche client. La modification des paramètres de l’entreprise reste réservée à son propriétaire.

Le contrôle porte sur les lignes et leurs dates, l’échéance, le client et l’identité de l’émetteur selon son statut. Il tient compte des clauses de règlement applicables au client, du régime de TVA des lignes et du montant HT après remise. Le numéro de commande et la déclaration d’activité sont demandés si le formateur déclare qu’ils doivent figurer sur cette facture. Le logo et le code APE restent facultatifs. Au moment de confirmer, le serveur relit les données et contrôle les mentions avant d’attribuer un numéro ou d’archiver la pièce.

Les clauses libres sont contrôlées pour leur présence. Leur rédaction et les cas fiscaux ou contractuels particuliers demandent une vérification professionnelle avant un pilote réel. La qualification par la plateforme agréée reste à effectuer en sandbox.

## Site public : diagnostic de la livraison du 30 décembre 2026

- Une URL publique doit renvoyer son propre titre et H1 dans le HTML avant JavaScript. Vérifier la réécriture vers `/<route>/index.html`, et le fichier dans `dist`, si elle renvoie l’accueil.
- Les ressources et fichiers pré-rendus proviennent du même build. Ne pas copier une ancienne page HTML sur les nouveaux bundles.
- Un ancien service worker peut renvoyer le HTML d’accueil sur une autre URL : l’entrée publique vérifie le canonical avant d’hydrater et recrée la bonne page si nécessaire.
- Le formulaire est volontairement désactivé sur l’aperçu de cette branche. Sur la production, conserver le texte en cas d’erreur et vérifier la fonction existante `submit-public-contact` sans effectuer d’envoi de test réel non demandé.
- Le basculement vers les espaces utilise `https://app.clementplane.fr`. Il ne crée pas de compte local à l’aperçu.

## Retrouver une action dans la V1.9.0

Après fermeture du bandeau, ouvrir **Missions → Propositions reçues**. Les bilans à compléter se trouvent dans **Missions**, les échéances dans **Mon profil → Mes documents**. Sur un téléphone avec une ancienne version, terminer la saisie en cours puis rouvrir l’application depuis son icône. **Paramètres** indique la version chargée. [Bilan V1.9.0](sprints/v1.9.0/CLOSURE.md)

## V1.7.0 publiée — statistiques

CA incomplet : ouvrir le compteur de montants à renseigner ; seuls les montants déclarés des bilans réalisés, avec HT/TTC connus, sont totalisés. Frais à zéro : aucun frais déclaré, pas une preuve d'absence de frais réels. Erreur de chargement : Réessayer recharge les sources sans afficher un faux zéro. Objectif indisponible : vérifier la migration ciblée et ses politiques ; le reste des statistiques reste lisible. Après échec d'enregistrement d'objectif, corriger ou cliquer de nouveau Enregistrer ; ne pas recharger la page avant d'avoir conservé la saisie.

## V1.6.0 publiée — comprendre les effectifs

Si le champ entièrement formé diminue à l’ouverture d’un ancien bilan simple, les lignes partielles ont été retirées de l’ancien total ; aucune personne n’est supprimée. Vérifier le total des participants et la complétude des lignes partielles. Si un ancien bilan détaillé affiche un effectif complet vide, son total est historique sans répartition : saisir explicitement complet/partiel pour le préciser ; les autres modifications conservent l’ancien total. Une ancienne PWA conserve son interface inclusive : actualiser pour la nouvelle saisie. Aucun SQL de conversion n’est nécessaire.

# Clementplane — Guide de dépannage

Ce document regroupe les procédures de dépannage déjà rencontrées et validées pendant le développement de Clementplane.

L'objectif est d'éviter de recommencer un diagnostic complet lorsqu'un problème connu réapparaît.

---

# GitHub Codespaces — Erreur 404 / Error forwarding port

## Symptômes

Après avoir lancé :

```bash
npm run dev
```

Vite semble fonctionner, mais l'URL Codespaces du type :

```text
https://<codespace>-5173.app.github.dev
```

renvoie notamment :

- `HTTP ERROR 404`
- `Error forwarding port`
- une page inaccessible
- ou l'application ne s'ouvre plus alors qu'elle fonctionnait auparavant.

---

## Procédure courte — à appliquer en priorité

### 1. Vérifier que Vite répond localement

Exécuter :

```bash
curl -I http://localhost:5173
```

### Si la réponse n'est pas `200 OK`

Le problème est local à Vite ou à l'application.

Vérifier si `npm run dev` tourne encore. Si nécessaire, relancer :

```bash
npm run dev -- --host 0.0.0.0
```

Puis retester :

```bash
curl -I http://localhost:5173
```

### Si la réponse est `200 OK`

Vite fonctionne localement. Continuer.

---

### 2. Vérifier que Vite écoute bien sur toutes les interfaces

Exécuter :

```bash
ss -ltnp | grep 5173
```

Le résultat attendu doit notamment montrer :

```text
0.0.0.0:5173
```

Si nécessaire, relancer Vite avec :

```bash
npm run dev -- --host 0.0.0.0
```

---

### 3. Vérifier le port Codespaces

Exécuter :

```bash
gh codespace ports --codespace "$CODESPACE_NAME"
```

Vérifier que le port `5173` est bien présent.

Si le port n'est pas présent, le recréer depuis l'onglet **Ports** de Codespaces.

---

# Cause importante découverte avec Vite 7 : `allowedHosts`

Même si `localhost:5173` répond en `200 OK`, Vite 7 peut refuser la requête lorsqu'elle arrive avec le nom d'hôte Codespaces.

## Test discriminant

Récupérer le nom du Codespace :

```bash
echo "$CODESPACE_NAME"
```

Puis tester la requête avec le Host Codespaces :

```bash
curl -i \
  -H "Host: <NOM_DU_CODESPACE>-5173.app.github.dev" \
  http://localhost:5173
```

### Si la réponse est `403 Forbidden`

Avec un message du type :

```text
Blocked request. This host (...) is not allowed.
```

le problème vient de Vite.

Le fichier `vite.config.js` doit contenir :

```js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/',
  server: {
    host: '0.0.0.0',
    allowedHosts: [
      '.app.github.dev',
    ],
  },
})
```

Après modification, redémarrer Vite :

```bash
npm run dev
```

Puis refaire le test avec le Host Codespaces.

Le résultat attendu devient :

```text
HTTP/1.1 200 OK
```

---

# Si localhost = 200 ET Host Codespaces = 200, mais l'URL reste en 404

À ce stade :

- Formaplane fonctionne ;
- Vite fonctionne ;
- Vite accepte bien le domaine `app.github.dev` ;
- le port est bien déclaré dans Codespaces.

Le problème se situe alors dans la couche GitHub Codespaces / port forwarding.

## Ne pas faire immédiatement

Ne pas perdre de temps à multiplier :

- les changements de port 5173 / 5174 ;
- les passages private / public successifs ;
- les rechargements de fenêtre à répétition ;
- les suppressions / recréations de forwarding ;
- les recréations de Codespace sans diagnostic ;
- les modifications supplémentaires de Vite.

---

## Étape suivante : vérifier GitHub Status

Avant toute autre manipulation, vérifier l'état des services GitHub.

Si GitHub signale un incident ou une dégradation affectant :

- Codespaces ;
- Web ;
- API ;
- networking ;
- ou plusieurs services GitHub simultanément,

considérer que le problème peut être externe à Formaplane.

Dans ce cas :

1. arrêter le diagnostic local ;
2. conserver Vite lancé si nécessaire ;
3. attendre le rétablissement du service GitHub ;
4. retester ensuite l'URL Codespaces.

---

# Arbre de décision rapide

```text
URL Codespaces en 404
        |
        v
curl localhost:5173
        |
   +----+----+
   |         |
 échec      200
   |         |
Relancer     v
 Vite     ss -ltnp
             |
         vérifier
       0.0.0.0:5173
             |
             v
   tester Host Codespaces
             |
       +-----+-----+
       |           |
      403         200
       |           |
allowedHosts     vérifier
vite.config.js  GitHub Status
                   |
             +-----+-----+
             |           |
          incident     aucun incident
             |           |
          attendre    diagnostic
                     forwarding
```

---

# Sauvegarde du travail avant opération lourde

Avant de recréer un Codespace ou d'effectuer une opération pouvant faire perdre le travail local :

```bash
git status
```

Créer une branche de sauvegarde :

```bash
git switch -c <nom-branche-sauvegarde>
```

Ajouter uniquement les fichiers utiles :

```bash
git add README.md docs src supabase
```

Vérifier :

```bash
git status
```

Attention à ne pas ajouter accidentellement :

- les ZIP intermédiaires ;
- les copies temporaires placées à la racine ;
- les fichiers de test non destinés au dépôt.

Puis sauvegarder :

```bash
git commit -m "Sauvegarde travail en cours"
git push -u origin <nom-branche-sauvegarde>
```

---

# Recréer un Codespace — dernier recours

À utiliser uniquement si :

- Vite fonctionne ;
- `allowedHosts` est correctement configuré ;
- aucun incident GitHub n'est en cours ;
- le forwarding reste durablement défectueux.

Sur GitHub :

1. ouvrir le dépôt Formaplane ;
2. cliquer sur `Code` ;
3. ouvrir `Codespaces` ;
4. choisir `New with options...` ;
5. sélectionner la branche de sauvegarde ;
6. créer le nouveau Codespace.

Une fois le nouveau Codespace ouvert :

```bash
npm run dev
```

Puis ouvrir l'application depuis l'onglet **Ports**.

---

# Cas validés — 17 août 2026

Deux causes distinctes ont été rencontrées le même jour.

## Cause 1 — Vite 7 bloquait le domaine Codespaces

Symptômes :

- `curl -I http://localhost:5173` retournait `200 OK` ;
- le port Codespaces était présent ;
- l'URL `app.github.dev` ne fonctionnait pas.

Le test avec le Host Codespaces a retourné :

```text
403 Forbidden
Blocked request. This host (...) is not allowed.
```

La correction durable a été d'ajouter :

```js
server: {
  host: '0.0.0.0',
  allowedHosts: [
    '.app.github.dev',
  ],
}
```

dans `vite.config.js`.

## Cause 2 — Incident / dégradation GitHub

Après correction de Vite :

- localhost retournait `200 OK` ;
- le test avec le Host Codespaces retournait également `200 OK` ;
- l'URL externe Codespaces renvoyait encore une erreur.

Dans ce cas, le diagnostic local ne doit plus être poursuivi inutilement : vérifier immédiatement l'état des services GitHub.

---

# Principe général

Lorsqu'un problème déjà documenté ici réapparaît, appliquer d'abord la procédure existante avant de recommencer un diagnostic complet.

Chaque fois qu'une nouvelle cause réelle est identifiée et validée, mettre ce document à jour afin que la procédure suivante soit plus courte, plus fiable et plus efficace.


---

# Playwright — Chromium ne démarre pas dans Codespaces

## Symptômes

Playwright indique que l’exécutable Chromium est absent, ou Chromium échoue avec une bibliothèque système manquante telle que `libatk-1.0.so.0`.

## Correction validée

```bash
npx playwright install chromium
npx playwright install-deps chromium
```

Puis relancer le test concerné, par exemple :

```bash
npx playwright test tests/e2e/specs/05-pwa-shell.spec.js
```

Les dossiers `test-results/` et `playwright-report/` sont des artefacts temporaires et ne doivent pas être intégrés à une archive de release.


## V1.2 — État du 15 octobre 2026

Google en attente : consulter la dernière synchronisation, puis Relancer ; les missions restent dans Clementplane. Autorisation retirée : reconnecter le même compte. Sur téléphone, conserver le même navigateur pendant OAuth. La déconnexion ne supprime pas les copies Google. Ne pas recréer un calendrier lors d’une création incertaine : demander un contrôle propriétaire au support. Ne jamais joindre de code OAuth, jeton ou capture de consentement aux tickets.

## V1.2.1 — Correctif disponibilités (livré le 15 octobre 2026)

Les statuts ne sont confirmés qu'après réponse du serveur. Les erreurs de réseau et de session sont distinguées, avec reprise manuelle et rechargement au retour du réseau. Aucune synchronisation hors connexion. Dossier : `docs/sprints/v1.2.1/PLAN.md`.


## V1.2.3 — 22 octobre 2026

Pour une réponse sans mail, contrôler mission_response_outbox et email_logs, puis le scheduler clementplane-mission-responses. Ne pas demander au formateur de répondre à nouveau. Ne pas rejouer un état uncertain sans preuve de non-envoi. Procédure : docs/sprints/v1.2.3/OPERATIONS.md.


## Outlook / Microsoft 365 — préparation du 28 octobre 2026

Pour Microsoft, voir docs/sprints/outlook-calendar-sync/OPERATIONS.md : révocation, consentement tenant, throttling, création ambiguë, invités ajoutés, calendrier supprimé et retour arrière. Ne jamais supprimer les mappings ou réinitialiser calendar_pending pour contourner une ambiguïté ; ne jamais coller de jeton dans un ticket.

## Bilan simplifié V1.3.2
REPORT_APP_UPDATE_REQUIRED : conserver/copier les saisies puis actualiser Clementplane. Une ancienne version ne peut ni créer un bilan détaillé ni remplacer les totaux simples. Un ancien bilan à plusieurs groupes reste corrigeable, sans ajout/suppression ; ne pas fusionner les effectifs. Un champ jours vide n’est pas déduit des dates ou des heures. Les totaux simples appartiennent à la première date de référence (première réalisation historique à la conversion). Aucun rollback frontend seul : voir sprints/v1.3.2/OPERATIONS.md.


## V1.4.0 — saisie des frais
Si le bilan demande une mise à jour, conserver/copier le brouillon puis actualiser l’application : une ancienne requête sans expense_items est bloquée pour empêcher la perte de dépenses. Une ligne partielle doit être complétée ou supprimée ; une ligne entièrement vierge est ignorée. Autres frais exige une précision. Le total exclut les montants invalides et les anciennes dépenses sans montant ; celles-ci sont explicitement signalées et peuvent rester lors d’une autre correction. L’archive d’origine ne s’additionne jamais aux lignes. Ne pas restaurer l’ancienne RPC ni supprimer les colonnes pour un rollback ; voir sprints/v1.4.0/OPERATIONS.md.


## V1.5.0 publiée — 16 novembre 2026

Si le détail partiel dépasse le nombre total, corriger l’effectif global ou les lignes : ne pas les additionner au total. Une ligne incomplète bloque la sauvegarde et ouvre le volet. Une ancienne application ne peut plus sauvegarder un bilan contenant ce détail ; conserver les saisies puis actualiser. Ne pas retirer la colonne pour revenir au frontend V1.4.


## V1.5.1 publiée — aides contextuelles, 16 novembre 2026

Les explications sont accessibles via « ? ». Fermer l’aide (bouton, Echap ou fond) conserve le brouillon ; le texte défile dans la fenêtre si nécessaire. La fermeture ne sauvegarde pas : utiliser Enregistrer le bilan puis attendre la confirmation. Aucune migration ou opération Supabase pour ce changement ; retour au frontend V1.5.0 possible sans restaurer les données.


## Dossier professionnel · candidate du 18 novembre 2026

Un refus de scan ou une panne d’analyse bloque le dépôt. Vérifier l’état du scanner et des signatures. Un 409 au remplacement demande une nouvelle vérification des destinataires. [Procédures de reprise](sprints/v1.8.0/OPERATIONS.md).

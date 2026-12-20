# 🏠 Gestion locative

Application web installable sur téléphone (PWA) pour gérer vos locations Airbnb / saisonnières :

- **Planning** mensuel avec jetons de couleur (par appartement ou par zone scolaire) et bandes **vacances scolaires A / B / C**
- **Fiche par appartement** : achat, prêt, travaux, dépenses, locations, rendement brut/net, retour sur investissement
- **Devis et factures** (impression / PDF), numérotation automatique
- **Impôts** : comparaison micro-BIC / réel, **LMNP / LMP / société à l'IS** avec jauges de seuils (15 000 €, 23 000 €, TVA, IS 42 500 €), taxes à prévoir, export CSV pour le comptable
- **Paiements** : acompte, solde, caution et règlements multiples par location ou facture, reste à encaisser
- **Justificatifs** : PDF importés ou photos prises avec le téléphone, rattachés à une dépense, une location ou une facture, synchronisés entre téléphones
- **Graphiques** : revenus, occupation, revenus vs dépenses, cash-flow cumulé
- **Fonctionne hors ligne**, sauvegarde automatique, **synchronisation entre vos deux téléphones**

---

## 1. Mettre l'application en ligne (obligatoire pour l'installer sur un téléphone)

Un téléphone ne peut pas installer un fichier .zip : l'application doit d'abord avoir une **adresse web en https://**.

### Option A — GitHub Pages (sans commande, depuis un ordinateur)
1. Dézippez `gestion-locative.zip` sur l'ordinateur.
2. Sur <https://github.com> : **New repository** → nom `gestion-locative` → **Public** → **Create repository**.
3. Cliquez **uploading an existing file**, puis **glissez le CONTENU du dossier** (pas le zip, pas le dossier lui-même : `index.html` doit être à la racine) avec les dossiers `vendor` et `icons`. Cliquez **Commit changes**.
4. **Settings → Pages → Build and deployment → Source : Deploy from a branch → Branch : `main` / dossier `/ (root)` → Save**.
5. Attendez 1 à 2 minutes : l'adresse `https://VOTRE-NOM.github.io/gestion-locative/` s'affiche en haut de la page Pages.
   > GitHub Pages est public, mais **aucune donnée personnelle n'est dans le code** : vos données restent sur vos téléphones et dans votre compte Firebase privé.

### Option B — Netlify Drop (encore plus rapide)
Sur <https://app.netlify.com/drop>, glissez le dossier dézippé : une adresse https:// est créée immédiatement (créez un compte gratuit pour la conserver).

## 2. Installer sur le téléphone

Ouvrez l'adresse **https://…** (pas un fichier `index.html` enregistré sur le téléphone) :
- **iPhone** : uniquement dans **Safari** → bouton Partager → **Sur l'écran d'accueil** (si l'option manque : faites défiler la liste, ou vérifiez que vous n'êtes pas en navigation privée ni dans Chrome).
- **Android** : dans **Chrome** → menu ⋮ → **Installer l'application** (ou **Ajouter à l'écran d'accueil**).

## 3. Activer la synchronisation entre deux téléphones (Firebase, gratuit)

1. Allez sur <https://console.firebase.google.com> → **Ajouter un projet** (désactivez Google Analytics).
2. **Authentication → Commencer → Méthode de connexion → E-mail/Mot de passe → Activer**.
3. **Firestore Database → Créer une base de données** (mode production, région `eur3` ou `europe-west`).
4. Onglet **Règles** de Firestore : collez le contenu du fichier `firestore.rules` (il couvre aussi les justificatifs) puis **Publier**.
5. **Paramètres du projet (⚙️) → Vos applications → icône Web `</>`** → enregistrez l'app → copiez le bloc `firebaseConfig`.
6. Dans l'application : **⚙️ Réglages → Synchronisation** → collez la configuration → **Enregistrer** → saisissez un e-mail + mot de passe → **Créer le compte**.
7. Sur le **deuxième téléphone** : collez la même configuration, puis **Se connecter** avec le même e-mail et mot de passe.

Ensuite tout est automatique : chaque modification est enregistrée sur le téléphone puis envoyée au cloud, et l'autre téléphone la reçoit. Hors ligne, les modifications sont gardées puis envoyées au retour du réseau. En cas de modifications simultanées, l'élément modifié le plus récemment est conservé.

## 4. Premiers pas

1. **Biens → + Ajouter** : nom, zone scolaire (A/B/C), couleur, prix d'achat, frais, prêt.
2. **Planning** : touchez un jour (ou le bouton **+**) pour ajouter une location ; touchez un jeton pour la modifier ou créer sa facture.
3. **Dépenses** : travaux, mobilier, ménage, taxe foncière… par appartement ou répartis sur tous.
4. **Réglages** : vos coordonnées pour les factures, votre tranche d'imposition (TMI), mode de couleur des jetons.

## Notes importantes

- **Vacances scolaires** : calendrier 2025-2027 embarqué, mis à jour automatiquement depuis l'open data de l'Éducation nationale quand le téléphone est en ligne (bouton dans Réglages). Les dates 2027 des zones B/C en hiver et C au printemps sont déduites de la rotation officielle tant que la mise à jour en ligne n'a pas confirmé.
- **Fiscalité** : estimation indicative (LMNP). Règles utilisées pour les revenus 2026 : micro-BIC plafonné à 15 000 € / abattement 30 % pour un meublé de tourisme **non classé**, 83 600 € / 50 % pour un meublé **classé** (77 700 € pour les revenus 2025). Amortissements simplifiés : bâti 30 ans (85 % du prix + frais), mobilier 7 ans, travaux 15 ans. Les prélèvements sociaux (18,6 % par défaut depuis 2026) sont modifiables. Faites valider votre déclaration par un comptable.
- **Sauvegarde** : Réglages → *Exporter (JSON)* pour garder une copie.
- **Sécurité** : les règles `firestore.rules` limitent chaque compte à ses propres données.

## Développement

Aucune compilation : fichiers statiques (`index.html`, `app.js`, `logic.js`, `files.js`, …). Pour tester en local : `python3 -m http.server` puis <http://localhost:8000>. Chart.js et le SDK Firebase sont fournis dans `vendor/` (fonctionnement hors ligne).

## Justificatifs et synchronisation

Les PDF (5 Mo max) et photos (réduites à 1 800 px) sont stockés sur le téléphone puis envoyés sur votre Firebase privé. Le quota gratuit de Firestore (1 Go) suffit largement à des centaines de justificatifs. Un fichier ajouté sur un téléphone apparaît sur l'autre après quelques secondes (connexion requise pour le premier téléchargement).

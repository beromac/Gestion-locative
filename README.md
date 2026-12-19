# 🏠 Gestion locative

Application web installable sur téléphone (PWA) pour gérer vos locations Airbnb / saisonnières :

- **Planning** mensuel avec jetons de couleur (par appartement ou par zone scolaire) et bandes **vacances scolaires A / B / C**
- **Fiche par appartement** : achat, prêt, travaux, dépenses, locations, rendement brut/net, retour sur investissement
- **Devis et factures** (impression / PDF), numérotation automatique
- **Impôts** : comparaison micro-BIC / régime réel (amortissements, intérêts), taxes à prévoir, export CSV pour le comptable
- **Graphiques** : revenus, occupation, revenus vs dépenses, cash-flow cumulé
- **Fonctionne hors ligne**, sauvegarde automatique, **synchronisation entre vos deux téléphones**

---

## 1. Mettre l'application en ligne (GitHub Pages) — 5 min

1. Créez un compte sur <https://github.com> puis un nouveau dépôt, par exemple `gestion-locative`.
   > ⚠️ GitHub Pages est public : **aucune donnée personnelle n'est dans le code**. Vos données restent sur vos téléphones et dans votre compte Firebase privé.
2. Envoyez tous les fichiers de ce dossier dans le dépôt (bouton **Add file → Upload files**, y compris les dossiers `vendor`, `icons` et `.github`).
3. Dans le dépôt : **Settings → Pages → Build and deployment → Source : GitHub Actions**.
4. L'onglet **Actions** déploie automatiquement. Votre adresse sera `https://VOTRE-NOM.github.io/gestion-locative/`.

## 2. Installer sur le téléphone

- **iPhone** : ouvrez l'adresse dans **Safari** → bouton Partager → **Sur l'écran d'accueil**.
- **Android** : ouvrez dans **Chrome** → menu ⋮ → **Installer l'application**.

## 3. Activer la synchronisation entre deux téléphones (Firebase, gratuit)

1. Allez sur <https://console.firebase.google.com> → **Ajouter un projet** (désactivez Google Analytics).
2. **Authentication → Commencer → Méthode de connexion → E-mail/Mot de passe → Activer**.
3. **Firestore Database → Créer une base de données** (mode production, région `eur3` ou `europe-west`).
4. Onglet **Règles** de Firestore : collez le contenu du fichier `firestore.rules` puis **Publier**.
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
- **Fiscalité** : estimation indicative (LMNP). Règles utilisées pour les revenus 2026 : micro-BIC plafonné à 15 000 € / abattement 30 % pour un meublé de tourisme **non classé**, 83 600 € / 50 % pour un meublé **classé** (77 700 € pour les revenus 2025). Amortissements simplifiés : bâti 30 ans (85 % du prix + frais), mobilier 7 ans, travaux 15 ans. Les prélèvements sociaux (17,2 % par défaut) sont modifiables. Faites valider votre déclaration par un comptable.
- **Sauvegarde** : Réglages → *Exporter (JSON)* pour garder une copie.
- **Sécurité** : les règles `firestore.rules` limitent chaque compte à ses propres données.

## Développement

Aucune compilation : fichiers statiques (`index.html`, `app.js`, `logic.js`, …). Pour tester en local : `python3 -m http.server` puis <http://localhost:8000>. Chart.js et le SDK Firebase sont fournis dans `vendor/` (fonctionnement hors ligne).

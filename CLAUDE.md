# RiderBike — instructions pour Claude

Lire ce fichier, puis `CHANGELOG.md` et `docs/RAPPORT-LOT0.md` avant toute action.

## L'utilisateur
- Travaille uniquement depuis son téléphone (Pixel 8 Pro) et son iPad 9 : il ne peut rien lancer lui-même.
- Réponses en français, concises, sans flatterie. Avant un gros changement : expliquer en quelques lignes, puis faire.
- Il teste sur ses appareils et renvoie des captures : partir de ce qu'elles montrent.
- Matériel : home trainer **Van Rysel D100** (FTMS), Zwift Click v2, MyWhoosh. Il utilise aussi Rouvy et l'appli Cycling Coach (dépôt `Supaklemhub/cycling-coach`).

## Le projet
- Appli web statique (PWA) : Vite + TypeScript + Three.js, publiée sur https://supaklemhub.github.io/RiderBike/ (`base: '/RiderBike/'`) par `.github/workflows/deploy.yml` à chaque push sur `main`.
- Cible principale : **Bluefy sur iPad 9** (A13, 3 Go) — Web Bluetooth, pas d'option plein écran dans Bluefy. Aussi Chrome Android.
- Référence de fluidité : Biketerra tourne bien sur cet iPad dans Bluefy. **Ne copier ni son code, ni ses images, ni ses modèles.**
- Compagnon Android : **RiderBike Control** (dépôt `Supaklemhub/RiderBike-Control`, dossier `riderbike_control/`), relaie le Zwift Click v2 vers MyWhoosh et vers RiderBike (OpenBikeControl en BLE).
- Licence AGPL v3 (réutilisation possible d'Auuki). Crédits dans `docs/CREDITS.md`.

## Règles
- Dépôt **public** : aucun secret, jeton ni identifiant dans le dépôt, les journaux, les commits ou le CHANGELOG.
- Uniquement des ressources gratuites et libres (CC0, Licence Ouverte, ODbL…), créditées dans `docs/CREDITS.md`. Le ciel HDRI (Poly Haven, CC0) est téléchargé au déploiement, pas versionné.
- Version x.y.z dans `package.json` (affichée en bas de l'appli via `__APP_VERSION__`) ; une entrée en français en tête de `CHANGELOG.md` à chaque version.
- On pousse directement sur `main` (accord de l'utilisateur).
- Vérifier : `npm test` et `npm run build` avant chaque push ; puis suivre le déploiement (`gh api repos/Supaklemhub/RiderBike/actions/runs?per_page=3`).
- Toute la logique de protocole reste en fonctions pures testées (`src/ble/ftms-protocol.ts`, `src/ble/obc.ts`, `tests/`).

## Organisation du code
- `src/ble/` : Web Bluetooth (FTMS, cardio, OpenBikeControl), journal.
- `src/app/` : valeurs en direct (`live`) et sortie en cours (`session`).
- `src/platform/` : navigateur, plein écran, anti-veille, stockage.
- `src/scene/` : scène 3D (`world.ts`), niveaux de qualité, bruit.
- `src/sim/` : simulateur (mode Démo).
- `src/main.ts` : interface (onglets Tableau de bord, Capteurs, Tests iPad, Scène 3D, Journal).

## Lots
- **Lot 0 (en cours)** : levée des risques — voir `docs/RAPPORT-LOT0.md`.
- Lot 1 : avant de coder, étudier comment Cycling Coach envoie les séances vers Rouvy via Intervals.icu.
- Lots 2 à 5 : selon le cahier des charges (parcours, séances, mini-carte OSM en bas à droite, etc.).

## Points non vérifiés
- Changement de vitesse effectif dans MyWhoosh via RiderBike Control.
- Comportement de Bluefy : plein écran, anti-veille, persistance du stockage, OpenBikeControl.
- Mesures d'i/s sur l'iPad 9.

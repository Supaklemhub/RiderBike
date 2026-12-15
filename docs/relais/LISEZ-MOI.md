# Archive de relais RiderBike — mode d'emploi

## Contenu de l'archive

| Élément | Rôle |
|---|---|
| `riderbike.bundle` | Le dépôt git complet (historique, toutes les sources). |
| `cache-parcours/` | Altitudes déjà téléchargées des parcours existants (non versionnées), à recopier dans `outils/parcours/.cache/`. |
| `docs/relais/` | Le prompt, la mission et ce fichier (aussi présents dans le dépôt). |

## Reconstituer le dépôt

```bash
# Depuis le dossier RiderBike-relais/ extrait du zip :
git clone riderbike.bundle depot
cd depot
git checkout -b relais
# Recopier le cache des parcours (non versionné, accélère les reconstructions) :
mkdir -p outils/parcours/.cache && cp ../cache-parcours/* outils/parcours/.cache/
npm ci
npm test && npm run build
```

Le dépôt public est aussi sur GitHub : `https://github.com/Supaklemhub/RiderBike`. Si la session a les droits d'écriture dessus, travailler directement dans ce dépôt (voir la section « Livraison » de MISSION.md).

## Lancer et voir l'appli

- `npx vite preview --port 4173` après `npm run build`, puis ouvrir `http://localhost:4173/RiderBike/?debug`.
- Rendus automatiques avec Playwright (Chromium déjà présent dans les sessions cloud).
  - Exemple de script : section « Vérifier visuellement » de MISSION.md.
  - Le parcours choisi est dans `localStorage['riderbike.parcours']`, la qualité dans `localStorage['riderbike.quality']`.
  - `?meteo=jour|soir|aube|nuit|pluie` fixe l'ambiance.

## Ce qui n'est pas dans l'archive

`node_modules/`, `dist/` et `public/textures/` (les textures Poly Haven, téléchargées par `.github/workflows/deploy.yml` au déploiement).

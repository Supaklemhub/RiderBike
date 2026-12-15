# Mission de relais : parcours et réalisme du monde 3D

Écrite le 15/12/2026 par l'agent principal (dernière version publiée : **0.6.22**). Retour prévu **samedi après-midi** : l'utilisateur renverra ton compte rendu à l'agent principal, qui intègrera ton travail.

## 1. Qui est l'utilisateur, ce qu'il attend

- Francophone. Il ne travaille que depuis un **Pixel 8 Pro** et un **iPad 9 (navigateur Bluefy)** : il ne peut lancer ni commande ni build. Il teste l'appli publiée et renvoie des captures.
- Réponses en français, concises, sans flatterie. Avant un gros changement, l'expliquer en quelques lignes, puis le faire.
- Ce qu'il a dit pour ce relais (fidèlement) :
  - « Il me faut au moins entre 5 et 10 nouvelles cartes avec des temps, des dénivelés différents, de manière à ce que l'application ait facilement 15–20 parcours à la sélection. Pour un niveau pas expert : pas que des cols. »
  - « Travailler sur l'environnement graphique : trouver un maximum de textures, retravailler les cartes actuelles qui manquent de détails et d'environnement. »
  - « Les immeubles ont tous le même nombre de fenêtres. Il n'y a pas d'éclairage public, ça manque de réalisme. »
  - « Il n'y a pas de texture au sol, ça passe super bien fait alors que ce sont des routes de montagne ou de campagne : le sol est toujours abîmé. »
  - « L'animation des voitures est très sommaire. Le design est très stylisé. Ça manque cruellement de réalisme. »
  - « L'application tourne très bien sur l'iPad, on peut vraiment pousser les curseurs beaucoup plus. On pourra baisser en qualité si quelque chose prend trop. »
  - « Quitte à changer le moteur graphique : dans le cahier des charges initial on pouvait ajouter de la texture et beaucoup plus d'éléments réalistes, et le résultat final ne me convainc pas. »

## 2. Règles à respecter absolument (reprises de `CLAUDE.md`)

- **Dépôt public** : aucun secret, jeton ni identifiant dans le dépôt, les journaux, les commits ou le CHANGELOG. La clé Intervals.icu de l'utilisateur reste sur son appareil.
- **Ressources libres uniquement**, de préférence **CC0** : Poly Haven, ambientCG, Kenney, Quaternius, textures et modèles CC0. À défaut CC-BY, crédité. Ajouter chaque ressource dans `docs/CREDITS.md` avec sa source et sa licence. Données géographiques IGN sous Licence Ouverte 2.0.
- **Ne rien copier** de Biketerra, Zwift, Rouvy, MyWhoosh ni NCT Ride : ni code, ni images, ni modèles. Leurs idées seulement.
- Toute logique pure (calculs, protocoles, tirages) dans des fonctions testées sous `tests/` (Vitest).
- Avant chaque commit poussé : `npx tsc --noEmit`, `npm test` et `npm run build` doivent passer.
- Ne pas toucher à la partie Bluetooth (`src/ble/`), ni au protocole RiderBike Control, ni aux données de l'utilisateur (IndexedDB `riderbike`, clés `riderbike.*`), sauf nécessité absolue.
- La cible est **l'iPad 9 (A13, 3 Go) dans Bluefy, en WebGL**. WebGPU n'est pas garanti dans Bluefy : si tu l'utilises, garde un repli WebGL.
- **Tout doit rester réglable par niveau de qualité** (`src/scene/quality.ts` : basse / moyenne / haute). Tu peux ajouter un niveau « ultra » et monter fortement « haute ». La qualité « basse » doit continuer de marcher.
- Ne pas inclure d'identifiant de modèle d'IA dans les commits ni dans les fichiers.

## 3. Mission A — 5 à 10 nouveaux parcours (priorité 1)

Aujourd'hui : 10 parcours dans `COURSES` (`src/scene/course.ts`) : la boucle inventée « Collines », Graves, Bordeaux, Aiguebelette, Annecy, Cap Ferrat, Paladru, Ventoux, Alpe d'Huez et île de Ré. Objectif : **15 à 20**.

### Variété demandée (niveau non expert)

Au moins **6 parcours sur 10 doivent être plats ou vallonnés**. Au plus 2 cols, et alors modérés (5 % de moyenne maximum).

| Durée | Distance | Dénivelé |
|---|---|---|
| 20–30 min | 10–15 km | quasi plat |
| 45 min–1 h | 20–30 km | 100 à 400 m de D+ |
| 1 h 30–2 h | 40–60 km | une ou deux côtes |

Varier les régions et les ambiances : bord de mer, vignes, villages de pierre, forêt, lac, rivière, une ville.

Idées, à vérifier et ajuster :
- Bassin d'Arcachon jusqu'à la dune du Pilat
- Saint-Émilion et ses coteaux
- Médoc, route des châteaux (Pauillac, Margaux)
- Lacanau, lac et forêt de pins
- Bords de Loire (Amboise, Chenonceau)
- Luberon (Gordes, Roussillon, vallonné)
- Côte basque (Biarritz–Bidart)
- Route des vins d'Alsace (Riquewihr, Kaysersberg)
- Camargue (plat)
- Vallée de la Dordogne (Beynac, La Roque-Gageac)
- Golfe du Morbihan
- Lac du Bourget

L'utilisateur habite près de Bordeaux : les parcours girondins sont appréciés.

### Méthode (déjà outillée)

1. Créer `outils/parcours/<id>.json` (prendre modèle sur `graves.json`).
   - `waypoints` en [lon, lat], géocodés par `https://data.geopf.fr/geocodage/search?q=<commune>&type=municipality&limit=1`.
   - Une boucle revient au départ. `pas` 10, `marge` 2000, `maille` 25, `masque` 2048, `rayon_bati` 220.
   - `style: 'gironde'` pour les villages girondins.
   - `ville: true` seulement pour une vraie ville dense.
2. `python3 -u outils/parcours/construire_parcours.py outils/parcours/<id>.json`.
   - Hôtes nécessaires : `data.geopf.fr` et `s3.amazonaws.com`.
   - C'est lent (5 à 15 min) : lancer en tâche de fond avec un long délai.
   - Altitudes et réponses WFS sont mises en cache dans `outils/parcours/.cache/`.
3. **Vérifier le tracé** sur l'aperçu, en superposant la route à `apercu.jpg`.
   - Pas d'autoroute (le profil `car` + `shortest` les évite en général ; sinon ajouter des points de passage).
   - Pas d'aller-retour absurde.
4. Ajouter l'entrée dans `COURSES` avec `km`, `dplus` (calculé depuis `route.y`) et `meta`.
5. Faire des rendus 3D à plusieurs distances pour vérifier : décor, ponts, eau, bâtiments.
6. Les anciens parcours ont été construits avant les vignes (0.6.21). Les reconstruire si le temps le permet : leurs vignes sont aujourd'hui dessinées comme de la forêt.

Point technique connu : les épingles très serrées déchirent parfois les accotements (voir 0.5.12 et 0.6.15 dans `CLAUDE.md`).

## 4. Mission B — réalisme du monde 3D (priorité 2, le gros du travail)

L'utilisateur trouve le rendu « très stylisé ». Cible : une impression photo-réaliste. Biketerra sert de **référence de niveau** seulement, sans rien copier.

### État actuel (à lire dans le code)

- `src/scene/world.ts` (3 800 lignes) contient :
  - la construction du monde : route et accotements, terrain, végétation, montagnes, vignes, public ;
  - le ciel et les ambiances (`AMB`, `setAmbiance`, météo) et les ombres ;
  - la caméra, la résolution dynamique (`adapt`) et la boucle de rendu.
- `src/scene/city.ts` :
  - bâtiments BD TOPO : façades en atlas canvas `facadeTexture`, attribut `aStyle`, toits, mansardes de Bordeaux ;
  - eau, ponts.
- Autres fichiers de la scène :
  - `col.ts` : public, barrières, arches ;
  - `traffic.ts` : voitures en InstancedMesh simples ;
  - `animals.ts`, `vines.ts`, `rider.ts` et `avatar.ts` (cycliste MakeHuman) ;
  - `season.ts`, `spray.ts`, `sound.ts`.
- Textures : presque tout est **généré en canvas** (asphalte, façades, herbe, feuilles). Deux photos Poly Haven seulement (herbe, écorce), téléchargées au déploiement par `.github/workflows/deploy.yml`.
- Matériaux surtout `MeshLambertMaterial`, couleurs de sommets, peu de cartes de normales ou de rugosité. Pas de post-traitement.

### Chantiers demandés, par ordre de priorité

1. **Textures PBR libres** (couleur + normale + rugosité, voire AO), en 1K ou 2K selon la qualité, dans un vrai système d'assets.
   - Sources : ambientCG et Poly Haven, en CC0.
   - Deux façons d'obtenir les fichiers :
     - les télécharger au déploiement, comme aujourd'hui, avec une liste d'identifiants en repli ;
     - ou les versionner sous `public/` s'ils restent raisonnables (moins de 25 Mo au total) et compressés (KTX2/Basis si possible, sinon JPEG/WebP).
   - Noter sources et licences dans `docs/CREDITS.md`.
2. **Routes réalistes et abîmées**, selon le type (`World.roadKindAt` : route, petite route, bourg, pont ; et la montagne) :
   - asphalte granuleux, fissures, reprises et rustines de goudron ;
   - nids-de-poule, bords effrités qui mordent sur l'herbe, gravillons ;
   - marquage usé ou absent ;
   - taches d'humidité, terre aux entrées de champs ;
   - matériau PBR avec carte de normales et rugosité, plus brillant quand c'est mouillé (`World.wet`).
   - Voir `asphaltTexture` et `roadPatches` dans `world.ts`.
3. **Façades variées** :
   - nombre, taille et rythme de fenêtres différents ;
   - portes, volets (couleurs régionales), balcons, gouttières, soubassements ;
   - enduits salis, pierre, brique selon la région ;
   - garages et commerces en rez-de-chaussée.
   - Idée : plusieurs tuiles de façade par style dans l'atlas, et une travée ou un étage tirés au sort par bâtiment (`aStyle`).
4. **Éclairage public et mobilier** :
   - lampadaires dans tous les bourgs et villages (aujourd'hui surtout en ville), allumés le soir et la nuit, avec halo et flaque de lumière ;
   - panneaux de signalisation et d'entrée d'agglomération ;
   - poteaux téléphoniques ou électriques, abribus, boîtes aux lettres, poubelles, bancs, bornes.
5. **Voitures plus crédibles** :
   - modèles CC0 (Kenney ou Quaternius en glTF, ou meilleure géométrie générée) ;
   - roues qui tournent, suspension, freinage, clignotants ;
   - feux allumés la nuit, couleurs variées.
   - Garder la logique pure testée `stepCar` (`traffic.ts`, `tests/traffic.test.ts`) et l'enrichir (accélération, distance de sécurité).
6. **Végétation et sol** :
   - arbres plus naturels (modèles CC0 ou meilleures cartes), pins maritimes pour la Gironde et les Landes (aujourd'hui des sapins alpins) ;
   - herbe plus dense et variée, fleurs, cailloux, feuilles mortes ;
   - transitions herbe/terre/gravier au bord des routes.
7. **Lumière et post-traitement** :
   - occlusion ambiante (SSAO/GTAO), léger bloom, étalonnage (ACES déjà ?), perspective aérienne et brume selon la distance ;
   - meilleures ombres (cascades ou zone plus grande en haute qualité), reflets sur l'eau.
   - Contrôler le coût sur iPad : tout doit pouvoir être coupé en basse qualité.
8. **Moteur** : changer de moteur est **permis** (Babylon.js par exemple), mais c'est un très gros chantier.
   - Le monde fait 3 800 lignes et la physique, le HUD, le cycliste et les tests en dépendent.
   - Recommandation : rester sur **Three.js** (r187) et ajouter `postprocessing` ou les passes de `three/examples`, les textures PBR et les modèles glTF.
   - Ne changer de moteur que si tu démontres, rendus à l'appui, un gain net. Dans ce cas, avance en parallèle sans casser l'existant.

### Méthode de travail pour le visuel

- Avancer par **petites étapes publiables**, chacune vérifiée par des rendus avant/après au même endroit (mêmes distance, vue et météo).
- Mesurer le coût : appels de rendu et triangles (`renderer.info`), i/s en Chromium. Pour l'iPad, viser au moins 45 i/s en qualité moyenne. L'utilisateur confirmera sur l'appareil.
- Garder les noms de maillages (`route`, `accot`, `terrain`, `herbe`, `vigne`, `public`…) utilisés par les sondes de débogage.

### Vérifier visuellement (exemple de script Playwright)

```js
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1080, height: 810 } });
  await p.addInitScript(([c]) => { localStorage.setItem('riderbike.parcours', c); localStorage.setItem('riderbike.quality', 'moyenne'); }, [process.env.C || 'graves']);
  await p.goto('http://localhost:4173/RiderBike/?debug&meteo=jour');
  await p.waitForTimeout(2200);
  await p.click('text=Continuer sans capteurs'); await p.waitForTimeout(500);
  await p.click('text=Parcours >> nth=0'); await p.waitForTimeout(400);
  await p.click('text=Rouler sur ce parcours');
  await p.waitForFunction(() => window.rbWorld && !document.querySelector('.loader'), null, { timeout: 240000 });
  await p.addStyleTag({ content: '.w-hud { display:none !important }' });
  for (const [d, v] of JSON.parse(process.env.D || '[[500,0]]')) {
    // Place le cycliste à la distance d (m) avec la vue v (0 = poursuite, 1 = côté, 4 = cockpit).
    await p.evaluate(([d, v]) => { window.rbWorld.state = () => ({ distance: d, cadenceRpm: 70, speedKmh: 0.1 }); window.rbWorld.view = v; window.rbWorld.camInit = false; }, [d, v]);
    await p.waitForTimeout(4000);
    await p.screenshot({ path: `rendu_${d}_${v}.png` });
  }
  await b.close();
})();
```

`?debug` expose aussi `rbMotion`, `rbRide` et `rbSession`, et le mode Démo (bouton « Démo ») simule le home trainer.

## 5. Livraison et documentation (obligatoire)

- **Si la session peut écrire sur GitHub `Supaklemhub/RiderBike`** :
  - travailler sur `main` comme le prévoit `CLAUDE.md` : commits poussés, déploiement GitHub Pages suivi par `gh api repos/Supaklemhub/RiderBike/actions/runs?per_page=3` ;
  - l'utilisateur pourra ainsi tester sur son iPad au fur et à mesure ;
  - ne pousser que des versions qui passent tests et build, et qui ont été vérifiées par des rendus.
- **Sinon** : travailler dans le dépôt reconstitué depuis `riderbike.bundle`, sur la branche `relais`. À la fin, produire :
  - `git bundle create riderbike-relais.bundle main..relais` (ou tout l'historique) ;
  - et livrer un zip contenant ce bundle, `docs/relais/REPRISE-POUR-CLAUDE.md` et quelques rendus avant/après.
- À **chaque version** :
  - monter la version dans `package.json` : continuer à 0.6.23, 0.6.24…, ou passer à 0.7.0 pour le gros chantier visuel ;
  - ajouter une entrée française en tête de `CHANGELOG.md` ;
  - ajouter une note technique dans `CLAUDE.md`, dans la liste du lot 2, juste avant la ligne « Demandes du 13/12 (validées) », au même format que les notes existantes (noms de fonctions, fichiers, constantes) ;
  - mettre à jour `docs/CREDITS.md` pour toute ressource ajoutée.
- **Avant de t'arrêter** (ou dès que ton crédit baisse), écrire `docs/relais/REPRISE-POUR-CLAUDE.md`, le commiter et le livrer. Contenu :
  - **état** : dernière version, dernier commit, où se trouve le code (branche GitHub ou bundle) ;
  - **fait** : liste des versions avec ce qui a changé, fichiers et fonctions clés, ressources ajoutées et licences ;
  - **décisions** : moteur, format des assets, budgets de qualité, et pourquoi ;
  - **non vérifié** : surtout ce qui n'a pas été vu sur l'iPad ;
  - **pas fini** : ce qui reste, avec les pistes ;
  - **pour intégrer** : les commandes exactes si le travail est dans un bundle ;
  - **prompt prêt à coller** pour l'agent principal, en tête du fichier.

Bon courage : l'utilisateur veut du concret qu'il voit sur son iPad. Mieux vaut cinq améliorations visibles et solides qu'un grand chantier inachevé.

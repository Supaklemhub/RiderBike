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
- `src/scene/` : monde 3D (`world.ts`, `course.ts`, `rider.ts`), niveaux de qualité, bruit.
- `src/sim/` : simulateur (mode Démo).
- `src/workout/` : modèle de séance (blocs à % de FTP), lecteurs .zwo, .erg/.mrc, texte Intervals.icu, séances intégrées.
- `src/app/ride.ts` : sortie en cours (déroulé ERG, annonces, enregistrement 1 point/s, sauvegarde IndexedDB `current`, sorties dans `rides`) ; `profile.ts`, `speech.ts`.
- `src/net/intervals.ts` : calendrier Intervals.icu.
- `src/main.ts` : interface (onglets Accueil, Séance, Monde 3D, Capteurs, Réglages, Outils → Tableau de bord, Tests iPad, Journal) ; `src/ui/accueil.ts` : accueil ; `src/ui/brand.ts` : logo et écran de lancement ; `src/ui/seance.ts` : onglets Séance et Réglages.
- Thème : couleurs uniquement via les variables CSS de `src/ui/style.css`. Depuis 0.4.1 thème « Verre » (bloc en fin de `style.css`, demandé d'après la capture d'une autre appli) : fond #0b0b0e avec halo chaud, cartes translucides floutées, accent pêche #ffa477, beurre #f3d37a, rose #f2a3b3, menthe #9fdcb0 ; `THEME` dans `brand.ts` pour les canvas. Même thème dans RiderBike Control (`lib/ui/glass.dart`).

## Lots
- **Lot 0 (terminé)** : levée des risques — voir `docs/RAPPORT-LOT0.md`. Bluefy : pas d'API plein écran, mais glisser le doigt sur la barre la masque ; Wake Lock OK ; stockage persistant refusé ; 60 i/s en qualité moyenne.
- **Lot 1 (en cours)** — mécanisme validé avec l'utilisateur : Cycling Coach dépose ses séances dans le calendrier Intervals.icu (événements `WORKOUT`, texte « - 10m ramp 50-75% ») et Rouvy les y lit ; RiderBike lit le même calendrier (`src/net/intervals.ts`, clé API saisie dans l'appli, stockée en local) et télécharge le `.zwo` (`/events/{id}/download.zwo`), sinon lit le texte. Les sorties remonteront plus tard par Intervals.icu (envoi du .fit), où Cycling Coach les récupère déjà.
  - 0.2.0 : profil, séances (Intervals.icu, .zwo/.erg/.mrc, intégrées), déroulé ERG, annonces vocales, reprise après plantage.
  - 0.5.0 prévue (numéro 0.4.0 pris par les parcours réels) : historique, export .fit, fichier de sauvegarde (export/import), test FTP (rampe, 20 min). (Reportée : l'utilisateur a demandé le monde 3D d'abord.)
- **Lot 2 (en cours, demandé en priorité)** — 0.3.0 : `src/scene/course.ts` (boucle générée 11,4 km, altitude lissée et mise à l'échelle pour 7 % max, partagée par le monde et la physique), `src/app/motion.ts` (vitesse virtuelle, position), `src/app/gears.ts` (2×12, pente envoyée = pente × difficulté + décalage selon le braquet), `src/scene/rider.ts` (cycliste et vélo par le code, IK des jambes), `src/scene/world.ts` (décor par tronçons de 600 m), `src/ui/world-view.ts` (surimpression, profil, mini-carte). Parcours inventé : GPX réels au lot 3, monde réel IGN au lot 4. Biketerra : idées d'ergonomie seulement.
  - 0.3.1 : mouvement fluide (distance interpolée à chaque image), caméra « Vue », cycliste v2. 0.3.2 : relief (fonction `heightAt` unique : fossé, dévers, collines), accotements fins par tronçons, terrain en tuiles, herbes/fleurs, clôtures, ligne électrique, balles de foin.
  - 0.3.4 : cycliste MakeHuman (CC0) — `outils/avatar/construire_avatar.py <makehuman/data> public/avatar/cycliste.bin` (dépôt makehumancommunity/makehuman cloné à part, non versionné ici), `src/scene/avatar.ts` (os, IK jambes/bras, doigts repliés, casque ajusté généré depuis le crâne, couleur du maillot), personnalisation dans Réglages › Cycliste (profil : helmet, helmetColor, jerseyColor), caméra au doigt (glisser/pincer).
  - 0.3.5 : identité « Encre & Ciel » (thème D choisi sur maquettes : variables dans `src/ui/style.css`, `src/ui/brand.ts` logo « R » = cadre du vélo, animation de lancement, `src/ui/accueil.ts` onglet Accueil par défaut, onglet Outils = Tableau de bord / Tests iPad / Journal) ; casque en coque lisse (enveloppe du crâne), pieds à 84 %, coup de cheville, triangles découpés aux limites de la tenue dans `construire_avatar.py`.
  - 0.3.6 : logo « coureur sur R » (`brand.ts` : `heroLogo`, `progressRing`, inspiré de l'idée d'un logo vivant façon MyWhoosh sans rien en reprendre), capteur de cadence (`CadenceSensor`, CSC 0x1816 ou puissance 0x1818, `live.cadenceSensor` : la cadence FTMS est alors ignorée), gestes du cycliste (`Avatar.act` : yaw, pitch, drink ; tirage au sort dans `Rider.gestures`), géométrie du vélo (fourche 37 cm), `stripAt` dans `world.ts` (hauteur exacte des accotements dessinés).
  - 0.3.7 : indicateur de rapport et annonce de changement (`world-view.ts`, `.w-gear`, `.w-shift`), yeux (`Avatar.eyeballs`), lunettes ajustées (`Avatar.glasses`), ligne des cheveux et col dans `construire_avatar.py` (en-tête `eyeL`), `sun.shadow.intensity` 0,6.
  - 0.3.8 : capteurs mémorisés (`BleLink.restore`, clé `riderbike.ble.<nom>`, `getDevices`), données vers RiderBike Control (`telemetryFrames` dans `obc.ts`, caractéristique maison 5242c001-…, 3 trames ≤ 20 octets), résolution dynamique sans oscillation (`World.adapt`, plafond), contexte WebGL perdu noté au Journal ; lunettes à branches, découpage multi-passes dans `construire_avatar.py`.
  - 0.3.9 : envoi des données vers RiderBike Control tolérant aux échecs (`sendTelemetry`, écritures confirmées), `BleLink.reconnect` et bouton « Reconnecter tout » (`reconnectAll` dans `main.ts`, aussi dans `WorldCtx`).
  - 0.3.10 : parcours vers RiderBike Control (`courseFrames`, `COURSE_POINTS` = 120, `ObcRemote.courseData`, renvoyé toutes les minutes).
  - 0.3.11 : annonce de vitesse latérale (`.w-shift`, animation `shift-fx`), jupe des accotements (`W` jusqu'à 64 m, `SKIRT`), enfoncement du terrain entre 32 et 52 m.
  - 0.4.0 (début du lot 3, demandé) : parcours réels. `outils/parcours/construire_parcours.py <config.json> public/parcours/<id>` (itinéraire et altitudes IGN Géoplateforme `data.geopf.fr`, grille de relief Terrarium `s3.amazonaws.com`, masque eau/forêt/bâti tiré de l'ortho) → `parcours.json`, `relief.bin`, `masque.png`, `apercu.jpg`. `course.ts` : `COURSES`, `useCourse(id)`, `savedCourseId()` (clé `riderbike.parcours`), `Course.real`, `surface()`. `world.ts` : `loadOrtho` (WMS IGN en direct, 2048/4096 px), pas de clôtures/foin/ligne sur un parcours réel ; sol : 0.4.0 plaquait la photo (`MeshBasicMaterial`) → flou, étiré, moiré sur l'iPad ; depuis 0.4.2 la photo (2048 px, réduite à 1024, floutée) n'est lue que pour les couleurs des sommets (`photo()` dans `colorAt`, saturation ×1,9), texture de sol habituelle et Lambert. Attention : `scene.environment` éclaire aussi les Lambert en three r187. BLE : `BleLink.all`/`ownerOf` (un appareil par lien), `WrongDeviceError` (cadence refuse un FTMS), arrêt après 5 coupures rapides (`flaps`), `note` affichée dans la carte du capteur. Hôtes nécessaires dans l'environnement cloud « RiderBike carto ». Overpass (OSM) bloqué.
  - 0.4.3 : décor inspiré des captures Biketerra (idées seulement) : `leafCloud` (cartes de feuilles doublées, normales de volume, `leafMat` alphaTest) pour feuillu/cyprès/buisson, `objectGeometry` rend `{ solid, leaves }` ; `detailGround` (onBeforeCompile, texture du sol à deux échelles) ; `dirtEdgeTexture` + bande de bordure (3,24–5,6 m). Chiffres du monde 3D à 1 Hz (`lastNumbers`), rendus en direct de Séance/Tableau limités à 1/s (`renderLive` dans `main.ts`).
  - 0.4.4 : logo « cycliste au pinceau » (`brand.ts` : `svg` avec `.frame`, `.rider` rempli : `head`, `back`, `arm`, `leg` ; animation `rb-brush` dans `style.css`), d'après une image montrée par l'utilisateur (idée seulement) ; icônes `public/icone-*.png` rendues depuis ce SVG (Playwright).
  - 0.4.5 : parcours réels enrichis par la BD TOPO (WFS `data.geopf.fr/wfs/ows`) dans `construire_parcours.py` : `masque_bdtopo` (végétation, eau, bâti exacts, remplace les seuils sur la photo), `batiments.bin` (Int16 : n, puis hauteur dm, genre, nb points, x z au pas de 0,5 m ; lu par `parseBuildings`), `ponts` (altitude 3D de la chaussée BD TOPO sur ponts et tunnels, plages `ponts` dans parcours.json → `Course.bridge`), profil `pedestrian` possible, `ville`. `src/scene/city.ts` : `buildWater` (grille 0,35 m sous le relief, découpée par le masque, normal map animée), `buildBuildings` (murs extrudés avec façade à fenêtres, toit plat en ville, deux pans sinon ; cases de 260 m masquées au-delà de la vue), `buildBridges`, lampadaires (ville), bornes kilométriques, `windSway` (feuilles, herbes). Ville : sol dallé (`pavingTexture`), trottoir à bordure, ni herbe ni balises, platanes seulement dans les parcs. Nouveaux parcours : Bordeaux (quais, ponts Chaban-Delmas et de pierre), lac d'Annecy ; Ventoux (`ventoux.json`) et Alpe d'Huez (`alpe-huez.json`) configurés, à construire (WFS lent : cache d'altitudes `outils/parcours/.cache/`) puis à remettre dans `COURSES`. Cycliste : inclinaison en virage (tan = v²/gR), pied gauche à terre à l'arrêt (`Rider.stop`, `STOP_LEAN`, `Avatar.act.stop/lean`), pieds 64 %, coup de cheville 8°–22°.
    Aussi en 0.4.5 : `World.setAmbiance` (jour/soir/nuit/pluie, `riderbike.ambiance` ; nuit : `flatEnv` PMREM uni, fenêtres allumées via `BuildingSet.glow` + tirage 64×64 par travée/étage, flaques `poolMat` et halos `haloMat` additifs, étoiles, phare SpotLight ; pluie : `LineSegments`), `src/scene/spray.ts` (poussière / gerbe d'eau, points en ShaderMaterial), `src/scene/sound.ts` (WebAudio synthétisé : vent, roue libre, pluie, oiseaux, cloche ; `riderbike.son`, `unlock()` au premier geste), `src/scene/bots.ts` (cyclistes IA, `draftFactor`, `userLane` : dépassement), aspiration (`motion.draft`, CdA × (1 − 0,3·draft), pente envoyée diminuée de `draftGradeRelief` dans `main.ts`), danseuse (`Rider.stand`/`rock`, `Avatar.act.stand` : bassin +21 cm vers l'avant, buste qui compense le roulis).
  - Feuille de route demandée le 12/12 (d'après deux vidéos « NCT Ride » résumées par l'utilisateur ; idées seulement, rien à reprendre de Zwift ni de NCT) :
    - Monde : cycle jour/nuit (éclairage, lampadaires et phares allumés la nuit), météo (pluie, gouttes, route mouillée et reflets), poussière soulevée par la roue arrière (chemins, bas-côtés), saisons (feuilles mortes, neige, vergers en fleurs), sons spatialisés (vent selon la vitesse, roue libre, oiseaux, cloches, vaches), circulation (voitures qui doublent large), animaux et passants, public et barrières à l'arrivée, virages en lacets (Alpe d'Huez : à traiter, accotements qui se chevauchent).
    - Physique : CdA, Crr selon revêtement, vent, masse vélo + cycliste, matériel (cadres, roues 40/55/88 mm, CLM) ; aspiration (barre à l'écran, abri latéral).
    - Cyclistes IA : groupe de coéquipiers à % de FTP réglable au guidon, relais ; courses contre l'IA (80/100/115 % FTP), profils grimpeur/sprinteur/rouleur/baroudeur, jauge d'énergie ; KOM chronométrés avec fantôme ; CLM avec départs décalés et pointages ; tours à étapes (fatigue cumulée, maillots jaune/vert/pois, podium) ; équipes et maillots ; ordres d'équipe ; directeur sportif vocal (consignes de puissance, faits de course).
    - Caméras : cockpit, drone, réalisation TV, libre ; danseuse en côte ; photo automatique au sommet ; écran de fin (distance, durée, kcal, TSS, NP, FC) et .fit (lot 1).
    - Avatars : femme (morphologie, cheveux), personnalisation, garage et progression (XP, déblocages).
  - À venir (demandé) : survol du parcours ; plus de personnalisation (morphologie, peau, cheveux). Référence montrée par l'utilisateur (captures Rouvy, 12/12, idées seulement, rien à reprendre) : choix homme/femme, catalogue de tenues à motifs avec couleurs réglables, casques et lunettes au choix, couleurs du vélo, page profil (niveau, progression, charge de la semaine), calendrier.
- Lots 2 à 5 : selon le cahier des charges (parcours, séances, mini-carte OSM en bas à droite, etc.).

## Points non vérifiés
- Sons dans Bluefy (AudioContext réveillé au premier toucher) ; ambiance nuit/pluie et aspiration (ressenti de la baisse de résistance sur le D100) sur l'iPad.
- Parcours BD TOPO (0.4.5) sur l'iPad : i/s à Bordeaux (≈ 6 400 bâtiments, 400 k triangles en vue de poursuite), mémoire du Ventoux (54 km).
- Pied à terre à l'arrêt : déclenché si cadence < 3 et vitesse < 2,5 km/h ; à confirmer en sortie réelle (le vélo virtuel roule en roue libre avant de s'arrêter).
- Feuillage en cartes (0.4.3) : i/s sur l'iPad (surdessin des feuilles en alphaTest).
- Parcours réel (0.4.0) sur l'iPad : temps de chargement de la photo aérienne IGN dans Bluefy, mémoire (texture 2048/4096).
- Sol : marche au bord des accotements (capture iPad 0.3.10, vue de côté) corrigée en 0.3.11, à confirmer sur l'iPad.
- Reconnexion automatique des capteurs dans Bluefy (`getDevices` disponible ?).
- Téléchargement `.zwo` des événements Intervals.icu (l'appel direct depuis Bluefy fonctionne : séances listées, vérifié le 12/12).
- Synthèse vocale dans Bluefy.
- Changement de vitesse effectif dans MyWhoosh via RiderBike Control.
- Comportement de Bluefy : plein écran, anti-veille, persistance du stockage, OpenBikeControl.
- Mesures d'i/s sur l'iPad 9 avec le monde 0.3.2 (moyenne : ≈ 590 k triangles, ~130 appels de rendu).
- Capteur de cadence de l'utilisateur (sur la pédale) : service exposé (0x1816 ou 0x1818) à confirmer.
- Ressenti de la pente sur le D100 (difficulté, décalage des braquets).

# CAHIER DES CHARGES TECHNIQUE & FONCTIONNEL — SIMULATEUR CYCLISTE 3D PHOTORÉALISTE (TYPE ZWIFT / NCT RIDE)

**Version :** 2.0 (Synthèse complète Épisodes 1 & 2 + Spécifications Photoréalistes)  
**Cible d'exécution :** Navigateur Web Moderne (WebGPU / WebGL2 via Three.js / Babylon.js) + Web Bluetooth API  
**Objectif :** Développer un simulateur de cyclisme indoor connecté, photoréaliste, pilotable par un Home Trainer connecté (FTMS), intégrant une physique à 14 paramètres, des environnements réels issus de données topographiques (DEM/LiDAR + OpenStreetMap), une IA de peloton tactique, un Directeur Sportif vocal et l'export natif au format `.fit` (Strava).

---

## 1. ARCHITECTURE TECHNIQUE & STACK RECOMMANDÉE

### 1.1 Moteur Web & Rendu 3D Photoréaliste
* **Framework Applicatif :** React / TypeScript + Vite (interface HUD en superposition HTML/CSS Glassmorphism).
* **Moteur 3D :** **Three.js** (avec renderer WebGPU / WebGL2) ou **Babylon.js**.
* **Pipeline Graphique Photoréaliste (PBR) :**
  * **Matériaux PBR complets :** Textures *Albedo, Normal Map, Roughness, Metalness, Ambient Occlusion* pour l'asphalte (grain, fissures, marquages au sol, reflets spéculaires dynamiques lorsque la route est mouillée sous la pluie), chemins gravel (graviers, poussière soulevée par les roues), pierre normande, bois des chalets alpins.
  * **Éclairage & Atmosphère :** Ciel procédural dynamique (cycle horaire 24h complet de l'aube à la nuit avec phares de vélos et voitures), éclairage IBL/HDRI réaliste, ombres portées en temps réel (*Cascaded Shadow Maps*), brouillard volumétrique de distance (*Exponential Height Fog*).
  * **Saisons Dynamiques :** Adaptation automatique ou sélectionnable des shaders et textures :
    * *Printemps :* Prairies vertes, pommiers en fleurs.
    * *Été :* Végétation dense, lumière chaude.
    * *Automne :* Feuillage orangé, tapis de feuilles mortes sur les bas-côtés.
    * *Hiver :* Sommets enneigés, givre, végétation dénudée.
  * **Végétation & Foule Instanciées :** Utilisation d'`InstancedMesh` pour afficher des milliers d'arbres, brins d'herbe animés par le vent (vertex shader), barrières et spectateurs sans chute de FPS.

### 1.2 Connectivité Matérielle (Web Bluetooth API)
* **Home Trainer Connecté (Profil FTMS — *Fitness Machine Service*, UUID `0x1826`) :**
  * **Lecture temps réel :** Puissance instantanée (Watts), cadence (RPM), vitesse virtuelle roue.
  * **Contrôle bidirectionnel :**
    * *Mode Simulation (SIM) :* Envoi automatique de la pente virtuelle (`Set Indoor Bike Simulation Parameters`, OpCode `0x11`) au home trainer dès que la route monte ou descend pour durcir/relâcher la résistance physique.
    * *Mode ERG :* Verrouillage de la puissance cible (`Set Target Power`, OpCode `0x05`) lors des entraînements structurés.
* **Ceinture Cardiofréquencemètre (Profil HRS — *Heart Rate Service*, UUID `0x180D`) :**
  * Lecture de la fréquence cardiaque (BPM) avec système de reconnexion automatique résilient en cas de micro-coupure Bluetooth.
* **Commandes au Guidon (Zwift Play / Clavier / Gamepad) :**
  * Support des manettes *Zwift Play* (via Web Bluetooth ou passerelle *Bike Control*) et raccourcis clavier pour : changer de caméra, faire demi-tour (U-Turn), ajuster l'allure du groupe (+/- 5% FTP), et ouvrir le menu d'ordres d'équipe.

### 1.3 Export & Interopérabilité (.FIT / Strava)
* **Encodeur binaire `.fit` natif en JavaScript :** Enregistrement à 1 Hz de toutes les télémétries (Timestamp, Latitude/Longitude GPS du parcours virtuel, Altitude, Distance, Vitesse, Puissance, Cadence, Fréquence Cardiaque) dans un fichier `.fit` valide téléchargeable en fin de séance pour import direct sur **Strava / Garmin Connect**.
* **Capture Photo Automatique :** Déclenchement automatique d'une capture d'écran haute résolution au sommet des cols répertoriés (KOM) et à l'arrivée, sauvegardée avec un bandeau récapitulatif des statistiques de la sortie.

---

## 2. MOTEUR PHYSIQUE CYCLISTE (14 PARAMÈTRES)

La vitesse virtuelle $v$ (en m/s) est calculée à chaque frame (60 Hz) par résolution numérique de l'équilibre des puissances entre la puissance développée par le cycliste $P_{	ext{cycliste}}$ et la somme des forces résistantes :

$$P_{	ext{roue}} = P_{	ext{cycliste}} \cdot (1 - \eta_{	ext{transmission}}) = \left( F_{	ext{gravité}} + F_{	ext{roulement}} + F_{	ext{aéro}} ight) \cdot v + m_{	ext{eff}} \cdot a \cdot v$$

### Les 14 paramètres intégrés au calcul :
1. **Puissance réelle instantanée** (Watts mesurés par le home trainer).
2. **Masse du cycliste** (kg).
3. **Masse du vélo et des roues** (kg, variable selon le cadre et les roues choisis).
4. **Pente réelle de la route** ($	heta$ en %, issue des données altimétriques DEM/LiDAR).
5. **Coefficient de résistance au roulement ($C_{rr}$)** selon le revêtement (Asphalte sec : `0.004`, Asphalte mouillé : `0.005`, Chemin Gravel : `0.012`).
6. **Surface frontale ($A$) et Coefficient de traînée ($C_d$)** combinés ($C_d A$), dépendant de la position du cycliste (mains aux cocottes, mains en bas du cintre, position aéro sur prolongateurs CLM, ou en danseuse).
7. **Profil aérodynamique du cadre** (Route polyvalent, Montagne léger, Aéro, Contre-la-montre, VTT).
8. **Hauteur et profil des jantes** (Alu bas profil, Carbone 40mm, 55mm, 88mm, Roue à bâtons avant, Roue pleine/lenticulaire arrière).
9. **Gains marginaux d'équipement** (Casque aéro, chaussettes hautes aéro apportant une réduction calibrée du $C_d A$).
10. **Densité de l'air ($ho$)** calculée dynamiquement en fonction de l'altitude réelle et de la météo.
11. **Vitesse et direction du vent dynamique** (vent de face, de dos ou latéral).
12. **Coefficient d'aspiration frontale (*Drafting*)** : réduction de la traînée aérodynamique jusqu'à **-35 %** lorsque le joueur est calé directement dans la roue d'un ou plusieurs coureurs (avec jauge visuelle d'économie de watts à l'écran).
13. **Coefficient d'aspiration latérale (Effet bordure / Éventail)** : gain partiel conservé lorsque le cycliste est légèrement décalé sur le côté de la roue avant (selon l'angle du vent latéral).
14. **Inertie rotationnelle & Freinage dynamique** : conservation de l'élan dans les descentes et décélération réaliste dans les virages serrés en épingle.

---

## 3. MONDES VIRTUELS, DONNÉES GÉOGRAPHIQUES & VIE DU DÉCOR

### 3.1 Génération de Terrain Réel (GIS / DEM / OpenStreetMap)
* **Pipeline d'import topographique :**
  * Extraction des altitudes haute précision via tuiles **DEM / LiDAR** (IGN RGE ALTI ou Mapbox Terrain-RGB) pour garantir des pourcentages de pente exacts au mètre près.
  * Extraction vectorielle **OpenStreetMap (Overpass API)** pour tracer les routes (largeur, revêtement asphalte/gravel, courbure spline Catmull-Rom lissée), les bâtiments (églises, maisons, chalets), les cours d'eau et les zones forestières.

### 3.2 Cartes Incluses
1. **Monde 1 — « Normandia » (42 km², inspiré de Watopia) :**
   * *Zone Côtière Nord (Génération procédurale) :* Station balnéaire inspirée de Deauville/Trouville avec promenade des Planches en bois le long de la plage, casino, mini-golf animé, falaises et hippodrome avec chevaux en course.
   * *Zone Bocage & Village Sud (Reproduction réelle) :* Village normand fidèle à la réalité avec son église, son bar de village, ses chaumières, ses routes de bocage, ses secteurs *gravel* (avec particules de poussière derrière les roues) et l'ascension du **Mont Canisy**.
2. **Monde 2 — L'Alpe d'Huez (13,8 km — 1 137 m D+) :**
   * Reproduction fidèle de la montée mythique depuis le village du **Bourg-d'Oisans** jusqu'à la station.
   * Intégration des **21 virages numérotés** avec panneaux officiels, marquages « ALLEZ / KOM » peints sur le bitume, chalets alpins, chapelle de la Garde, et le célèbre **virage des Hollandais** animé avec fumigènes orange et foule en délire.

### 3.3 Circulation, Événements & Audio Spatialisé 3D
* **Trafic routier intelligent :** Voitures, camionnettes, tracteurs agricoles et véhicules officiels de course dotés d'une IA de conduite : ils ralentissent derrière le cycliste s'il y a du trafic en face, clignotent et s'écartent largement sur la voie de gauche pour doubler en sécurité, puis se rabattent.
* **Événements scriptés :** Passage d'un train sur un viaduc/passage à niveau déclenché à l'approche du cycliste, joggeurs sur les bas-côtés, spectateurs brandissant des pancartes d'encouragement dans les cols.
* **Audio Spatialisé 3D (Web Audio API) :**
  * Bruit de roulement des pneus (différencié entre asphalte lisse, route mouillée et gravier).
  * Cliquetis de roue libre lorsque le cycliste arrête de pédaler.
  * Souffle du vent proportionnel à la vitesse apparente.
  * Ambiances locales spatialisées (atténuation avec la distance) : cloches d'église, chants d'oiseaux, meuglements de vaches dans les prés, galop des chevaux près de l'hippodrome, vagues en bord de mer, clameur de la foule dans les derniers hectomètres.

---

## 4. MODES DE JEU & COMPÉTITION

1. **Sortie Solo Libre :** Exploration libre de tous les parcours (route et gravel), météo et heure personnalisables, demi-tour instantané possible.
2. **Sortie en Groupe avec Coéquipiers IA :**
   * Peloton de 4 coéquipiers (ex. : *Marco, Thomas, Julie*) roulant en formation / éventail.
   * Allure indexée sur la FTP du joueur (ex. 75 % FTP) et **modifiable en direct en roulant** (+/- 5 % FTP via les commandes au guidon).
   * **Relais dynamiques :** Si le joueur accélère au-dessus de l'allure cible, il passe devant pour prendre le relais et ses coéquipiers s'abritent dans sa roue ; s'il ralentit, les coéquipiers repassent devant pour l'abriter. Si le joueur les lâche en bosse, il peut faire demi-tour pour aller les rechercher.
3. **Course en Ligne contre l'IA (8 à 40 coureurs) :**
   * **Départ fictif de 1 km** derrière la voiture rouge des commissaires pour s'échauffer et charger la scène, suivi du drapeau baissé pour le **départ réel**.
   * **Moto ardoisière / caméra** roulant devant le peloton avec un panneau affichant en temps réel l'écart chronométrique avec l'échappée.
   * **Calibration de difficulté selon la FTP du joueur :**
     * *Facile (80 %) :* IA entre 70 % et 90 % de la FTP du joueur.
     * *Égalité (100 %) :* IA entre 90 % et 110 % de la FTP du joueur.
     * *Costaud (115 %) :* IA entre 100 % et 120 % de la FTP du joueur.
4. **Contre-la-Montre Individuel (CLM) :**
   * Départ depuis une **rampe de lancement** avec compte à rebours sonore et visuel.
   * Départs décalés des 30 concurrents devant le joueur (possibilité de les rattraper et doubler physiquement sur le parcours).
   * **Pointages chronométriques intermédiaires** avec écart en direct (`-0:04.2` / `+0:03.1`), affichage d'un **fantôme** translucide du meilleur temps, et **puissance cible dynamique** calculée selon le profil du parcours.
5. **Tour à Étapes (ex. Tour de Normandia en 3 étapes) :**
   * Tours prédéfinis ou **créateur de Tour personnalisé** (combinaison libre d'étapes en ligne et de CLM).
   * **Sauvegarde multi-sessions :** Possibilité de jouer une étape par jour.
   * **Fatigue cumulée :** Les efforts intenses d'une étape réduisent la jauge de fraîcheur initiale des coureurs IA sur les étapes suivantes.
   * **Classements & Maillots distinctifs :** Maillot Jaune (Général au temps), Maillot Vert (Sprints intermédiaires), Maillot à Pois (Grand Prix de la Montagne) et cérémonie de **podium 3D** à l'arrivée.
6. **Mode Défi (KOM / Sprints) :** Segments chronométrés avec fantôme de son record personnel à battre.
7. **Mode Entraînement Structuré (ERG) :** Séances ciblées (Seuil, Sweet Spot, Pyramide, Sprint, Récupération active) et **Test FTP** intégré.

---

## 5. INTELLIGENCE ARTIFICIELLE TACTIQUE & DIRECTEUR SPORTIF VOCAL

### 5.1 Moteur d'IA du Peloton & Physique de Groupe
* **Algorithme de déplacement (Steering / Boids cycliste) :** Gestion des collisions entre coureurs (aucun chevauchement), recherche active de l'aspiration derrière un coureur devant soi, et mise en file indienne à haute vitesse ou par vent de côté.
* **Profils de coureurs IA :**
  * *Grimpeur :* Léger, fort rapport W/kg en montée, accélère dès que la pente dépasse 6 %.
  * *Sprinteur :* Économise son énergie dans les roues toute la course, déclenche un sprint massif à 250 m de l'arrivée.
  * *Rouleur :* Maintient un tempo élevé et régulier sur le plat et en CLM.
  * *Baroudeur :* Tente des attaques précoces pour former une échappée.
* **Jauge d'énergie / Stamina (0 à 100 %) :** Chaque attaque ou relais face au vent consomme l'énergie de l'IA. Si elle tombe à 0 %, le coureur subit une défaillance (*fringale*) et plafonne à 60 % de sa FTP.
* **Cohérence d'équipe (Correction du bug de l'épisode 2) :** Si un coéquipier de l'équipe du joueur est devant en échappée, les autres membres de l'équipe ne roulent jamais en tête du peloton pour chasser derrière lui ; s'il est rattrapé par le leader (joueur), il l'attend pour lui passer un relais.

### 5.2 Ordres d'Équipe en Direct & Radio du Directeur Sportif
* **Menu Tactique d'Équipe (HUD bas-gauche, pilotable au guidon) :**
  * Affiche les coéquipiers de l'équipe avec leur jauge d'énergie en %.
  * Commandes attribuables : `[F1] Roule pour moi (Protéger/Abriter)`, `[F2] Attaquer`, `[F3] Protéger le leader`, `[F4] Rester dans les roues`.
* **Radio du Directeur Sportif (Synthèse vocale TTS avec filtre radio passe-bande) :**
  * *En CLM :* Surveille l'écart entre puissance réelle et puissance cible (*« Attention tu t'emballes, 334 W, calme le jeu, 274 W suffisent »*, *« Parfait, reste bien allongé, respire »*, *« 200 mètres à fond jusqu'à la ligne ! »*).
  * *En Course :* Annonce les faits de course (*« Départ réel ! »*, *« Attaque de Moreau, ne réponds pas à tout »*, *« Tu as fait le trou, ne te retourne pas, roule ! »*).

---

## 6. AVATARS, CAMÉRAS & PERSONNALISATION

* **Modèles 3D différenciés & animés :** Modèles masculins et féminins distincts (morphologie, coiffures), animations de pédalage synchronisées sur la cadence réelle (RPM), passage automatique en **danseuse** au-delà d'un seuil de watts (ex. > 350 W), position aéro mains en bas du cintre à haute vitesse.
* **5 Vues Caméra :**
  1. *Cockpit / Action Cam* (vue subjective au niveau du torse/cintre).
  2. *Poursuite* (3e personne dynamique avec bouton pour regarder derrière).
  3. *Drone* (vue aérienne libre autour du coureur).
  4. *Réalisation TV* (plans cinématographiques automatiques type hélicoptère/moto TV).
  5. *Caméra Libre* (exploration de la carte).
* **Système de Progression & Garage :** Gain d'XP et déblocage de trophées permettant de débloquer cadres, roues, maillots d'équipes, casques, chaussettes et chaussures personnalisables.

---

## 7. CAPTURES D'ÉCRAN DE RÉFÉRENCE (MISES EN SITUATION)

Les 5 captures d'écran photoréalistes jointes dans le dossier `captures/` illustrent le rendu visuel et ergonomique cible :
1. `01_menu_accueil_carte_3d.jpg` : Menu d'accueil web avec vue aérienne 3D de l'île de Normandia, sélecteur de parcours (Normandia, Alpe d'Huez), contrôle heure/météo, choix des 6 modes de jeu, statut Bluetooth FTMS et niveau XP.
2. `02_garage_personnalisation_materiel.jpg` : Garage 3D photoréaliste avec sélection de cadre (Aéro, Montagne, CLM, Gravel), hauteur de jantes (88mm), calcul d'impact aérodynamique ($C_d A$ et gain en km/h) et saisie de la FTP.
3. `03_course_peloton_ia_tactique_pluie.jpg` : Course en ligne sous la pluie (reflets PBR sur l'asphalte), peloton IA en maillots d'équipes, voiture des commissaires, moto ardoisière affichant l'écart (`+0:42`), jauge d'aspiration (`DRAFT SAVING: 35%`) et menu d'ordres d'équipe à gauche.
4. `04_contre_la_montre_alpe_dhuez_cockpit.jpg` : Contre-la-montre individuel en vue Cockpit Action Cam dans le virage 21 de l'Alpe d'Huez, foule et drapeaux, panneau de puissance cible (`TARGET: 310 W`), chronomètre intermédiaire (`-0:04.2`) et profil altimétrique.
5. `05_sortie_groupe_relais_vue_tv.jpg` : Vue Réalisation TV hélicoptère lors d'une sortie en groupe au printemps (pommiers en fleurs), 4 coéquipiers en éventail, voiture doublant prudemment sur la gauche, jauge d'autonomie des coéquipiers et bouton d'export `.fit` vers Strava.

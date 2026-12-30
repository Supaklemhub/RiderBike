# Crédits et licences

RiderBike est distribué sous licence **GNU AGPL v3 ou ultérieure** (fichier `LICENSE`).

| Élément | Auteur | Licence | Usage |
|---|---|---|---|
| [three.js](https://threejs.org) (dont `Sky`, `HDRLoader`, `BufferGeometryUtils`) | auteurs de three.js | MIT | moteur 3D |
| Ciel HDRI « Kloofendal 48d Partly Cloudy (Pure Sky) » | Greg Zaal, [Poly Haven](https://polyhaven.com) | CC0 | ciel (téléchargé au déploiement) |
| Textures d'herbe et d'écorce (identifiants dans `textures/sources.txt` du site publié) | [Poly Haven](https://polyhaven.com) | CC0 | sol et troncs (téléchargées au déploiement) |
| Textures PBR de chaussée, murs et toits (asphalt_02, tarred_gravel, forrest_ground_01, gravelly_sand, yellow_stone_wall, plastered_stone_wall, old_stone_wall, brick_wall_02, clay_roof_tiles, roof_slates_02, grass_ground, forrest_ground_03, stacked_stone_wall ; liste dans `public/pbr/SOURCES.txt`) | [Poly Haven](https://polyhaven.com) | CC0 | route abîmée, façades, sol (herbe, aiguilles de pin), murets de pierre sèche (`public/pbr/`, cartes 1K converties en WebP) |
| Panorama « Empty Workshop » (Sergej Majboroda) | [Poly Haven](https://polyhaven.com/a/empty_workshop) | CC0 | décor d'atelier derrière l'aperçu de « Mon cycliste » (`public/decor/atelier.webp`, JPG tonemappé réduit à 2048 px) |
| Itinéraires cyclables (tronçons BD TOPO « itinéraire cyclable » : Scandibérique, voie verte Mios–Bazas, Vélodyssée) | © IGN | Licence Ouverte 2.0 (Etalab) | tracé de la piste Saint-Selve – Arcachon (`outils/parcours/trace_cyclable.py`) |
| Corps humain, squelette et poids de peau [MakeHuman](https://github.com/makehumancommunity/makehuman) (maillage de base, cibles « macrodetails », squelette par défaut) | équipe MakeHuman (Manuel Bastioni, Joel Palmius, Jonas Hauquier et al.) | CC0 | cycliste du monde 3D (`public/avatar/cycliste.bin`, préparé par `outils/avatar/construire_avatar.py`) ; spectateurs du public (`public/avatar/spectateur*.bin`, posés et simplifiés par `outils/avatar/spectateur.cjs` avec [meshoptimizer](https://github.com/zeux/meshoptimizer), MIT, outil non versionné) |
| Itinéraire (BD TOPO, service d'itinéraire), bâtiments, noms des lieux habités, surfaces d'eau, végétation et ponts (BD TOPO, service WFS), altitudes (RGE ALTI) et photo aérienne (BD ORTHO, chargée par l'appli au service WMS, aussi pour la carte de sortie) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | parcours réels (`public/parcours/`, préparés par `outils/parcours/construire_parcours.py`) |
| Modèle numérique de hauteur LiDAR HD (MNH, maille 0,5 m) et photo aérienne BD ORTHO (couleur des toits) — [Géoplateforme IGN](https://geoservices.ign.fr), service WMS-R | © IGN | Licence Ouverte 2.0 (Etalab) | vrais toits, vrais arbres et repères (clochers, mairies, châteaux d'eau, avec la BD TOPO) des Graves, de Saint-Émilion, du Médoc, d'Arcachon, de Lacanau et de la piste d'Arcachon (`public/parcours/<id>/lidar.bin`, `reperes` de parcours.json, préparé par `outils/parcours/lidar.py`) |
| Réseau routier (tronçons de route) et bâtiments de toute la zone (BD TOPO, service WFS) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | Balade libre des Graves (`public/balade/graves/`, préparé par `outils/parcours/reseau.py` et `outils/parcours/balade.py` ; altitude 3D des ponts depuis 0.12.0) |
| Tracé de la butte Montmartre (tronçons BD TOPO, service WFS, plus court chemin calculé hors escaliers et sentiers) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | `outils/parcours/montmartre-trace.json`, parcours `montmartre` (0.18.4) |
| Aperçus des parcours en 2048 px (photo aérienne BD ORTHO, service WMS-R) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | `public/parcours/<id>/apercu-hd.webp`, écran de présentation (`outils/parcours/apercu_hd.py`, 0.13.14) |
| Position du moulin à vent du Cotentin (point « Moulin à Vent du Cotentin » du géocodage data.geopf.fr, vérifié sur la BD ORTHO) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | `outils/parcours/ouvrages.py` (MANUELS), parcours `cotentin-moulin` |
| Sens des rangs de vigne mesuré sur la photo aérienne BD ORTHO (service WMS-R, ~0,5 m/pixel) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | `public/parcours/<id>/masque.png` (pixels de vigne, `outils/parcours/rangs.py`, 0.13.16) |
| Arbres et toits de toute la zone de Balade (LiDAR HD, MNH, et BD ORTHO, service WMS) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | `public/balade/graves/lidar.bin` (`outils/parcours/lidar.py --reseau`, 0.12.0) |
| Constructions ponctuelles (phares, chevalements, cheminées, calvaires), tronçons « Route empierrée » et zones « Mégalithe » (BD TOPO, service WFS) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | ouvrages des parcours (`ouvrages` de parcours.json, `outils/parcours/ouvrages.py`), secteurs pavés d'Arenberg (`paves`, `outils/parcours/paves.py`), chemins des parcours gravel (`terre`, `paves.py --terre` ; tracés par `outils/parcours/trace_gravel.py` sur les tronçons BD TOPO), emplacement des alignements de Carnac (`src/scene/monuments.ts`) |
| Chemins, routes empierrées et routes (BD TOPO `troncon_de_route`, service WFS) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | tracés des parcours gravel : landes, Lente (Vercors), Donon (Vosges), mont Aigoual (Cévennes) (`outils/parcours/trace_gravel.py`), chemins de terre (`terre`, `paves.py --terre`) ; relief, masque, LiDAR, rues et clôtures par les mêmes outils que les autres parcours
| Tronçons de route BD TOPO (rues, chemins, ronds-points voisins) — [Géoplateforme IGN](https://geoservices.ign.fr), service WFS | © IGN | Licence Ouverte 2.0 (Etalab) | rues voisines des parcours de Gironde (`public/parcours/<id>/rues.bin`, préparé par `outils/parcours/rues.py`) |
| Parcellaire Express (PCI), limites des parcelles cadastrales — [Géoplateforme IGN](https://geoservices.ign.fr), service WFS | © IGN, DGFiP | Licence Ouverte 2.0 (Etalab) | clôtures des parcours de Gironde, géométrie seule (`public/parcours/<id>/clotures.bin`, préparé par `outils/parcours/clotures.py`) |
| Modèle numérique de terrain LiDAR HD (MNT) — [Géoplateforme IGN](https://geoservices.ign.fr), service WMS-R | © IGN | Licence Ouverte 2.0 (Etalab) | relief fin près de la route (`public/parcours/<id>/relief-fin.bin.gz`, préparé par `outils/parcours/relief_fin.py`) |
| Haies (BD TOPO, classe « haie »), service WFS — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | haies des champs (`public/parcours/<id>/haies.bin`, préparé par `outils/parcours/haies.py`) |
| Relief éloigné : tuiles « Terrarium » ([Mapzen / Tilezen joerd](https://github.com/tilezen/joerd), données EU-DEM Copernicus) | Mapzen, Copernicus | libre, attribution demandée | grille de relief autour des parcours réels |
| [OpenBikeControl](https://github.com/OpenBikeControl) | projet OpenBikeControl | MIT | protocole de la télécommande |
| [BikeControl](https://github.com/jonasbark/swiftcontrol) | Jonas Bark | GPL v3 (code antérieur à février 2026) | base de RiderBike Control |
| Spécification « Fitness Machine Service » | Bluetooth SIG | spécification publique | protocole du home trainer |
| [Auuki](https://github.com/dvmarinoff/Auuki) | Dimitar Marinov | AGPL v3 | licence AGPL choisie pour pouvoir le réutiliser ; aucun code repris à ce stade |

Arbres, véhicules, casques, lunettes, mobilier de bord de route, relief et icône : générés par le code de RiderBike.
Aucun code, image ni modèle d'une autre appli de vélo n'est repris. Les marques et équipes de `src/app/sponsors.ts` et les marques de vélos de `src/app/garage.ts` (`BIKE_BRANDS`) sont inventées (aucune marque réelle, aucun dessin repris).

## Logo

- Logo RiderBike (cycliste, roues lumineuses, « rider bike ») : dessiné et fourni par l’utilisateur.

## Parcours ajoutés en 0.23.77
Île d’Oléron, monts de Flandre, baie de Somme, Strasbourg, Colmar, Marseille, Nice : itinéraires, altitudes, orthophotos, BD TOPO, LiDAR HD et parcellaire de l’IGN (Licence Ouverte 2.0), relief Terrarium.

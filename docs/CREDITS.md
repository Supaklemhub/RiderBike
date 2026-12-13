# Crédits et licences

RiderBike est distribué sous licence **GNU AGPL v3 ou ultérieure** (fichier `LICENSE`).

| Élément | Auteur | Licence | Usage |
|---|---|---|---|
| [three.js](https://threejs.org) (dont `Sky`, `HDRLoader`, `BufferGeometryUtils`) | auteurs de three.js | MIT | moteur 3D |
| Ciel HDRI « Kloofendal 48d Partly Cloudy (Pure Sky) » | Greg Zaal, [Poly Haven](https://polyhaven.com) | CC0 | ciel (téléchargé au déploiement) |
| Textures d'herbe et d'écorce (identifiants dans `textures/sources.txt` du site publié) | [Poly Haven](https://polyhaven.com) | CC0 | sol et troncs (téléchargées au déploiement) |
| Corps humain, squelette et poids de peau [MakeHuman](https://github.com/makehumancommunity/makehuman) (maillage de base, cibles « macrodetails », squelette par défaut) | équipe MakeHuman (Manuel Bastioni, Joel Palmius, Jonas Hauquier et al.) | CC0 | cycliste du monde 3D (`public/avatar/cycliste.bin`, préparé par `outils/avatar/construire_avatar.py`) |
| Itinéraire (BD TOPO, service d'itinéraire), bâtiments, surfaces d'eau, végétation et ponts (BD TOPO, service WFS), altitudes (RGE ALTI) et photo aérienne (BD ORTHO, chargée par l'appli au service WMS) — [Géoplateforme IGN](https://geoservices.ign.fr) | © IGN | Licence Ouverte 2.0 (Etalab) | parcours réels (`public/parcours/`, préparés par `outils/parcours/construire_parcours.py`) |
| Relief éloigné : tuiles « Terrarium » ([Mapzen / Tilezen joerd](https://github.com/tilezen/joerd), données EU-DEM Copernicus) | Mapzen, Copernicus | libre, attribution demandée | grille de relief autour des parcours réels |
| [OpenBikeControl](https://github.com/OpenBikeControl) | projet OpenBikeControl | MIT | protocole de la télécommande |
| [BikeControl](https://github.com/jonasbark/swiftcontrol) | Jonas Bark | GPL v3 (code antérieur à février 2026) | base de RiderBike Control |
| Spécification « Fitness Machine Service » | Bluetooth SIG | spécification publique | protocole du home trainer |
| [Auuki](https://github.com/dvmarinoff/Auuki) | Dimitar Marinov | AGPL v3 | licence AGPL choisie pour pouvoir le réutiliser ; aucun code repris à ce stade |

Textures de la route et de l'herbe, arbres, relief et icône : générés par le code de RiderBike.
Aucun code, image ni modèle d'une autre appli de vélo n'est repris.

## Logo

- Logo RiderBike (cycliste, roues lumineuses, « rider bike ») : dessiné et fourni par l’utilisateur.

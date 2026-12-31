# Reprise après le relais — RiderBike 0.30.6

## Prompt à coller (agent principal)

```text
Tu reprends RiderBike après un relais assuré par un autre agent pendant ta pause.
Son travail est déjà publié sur main (versions 0.7.0 à 0.30.6, déployées sur GitHub Pages) :
fais `git pull` avant toute chose.

1. Lis docs/relais/REPRISE-POUR-CLAUDE.md en entier : état, ce qui a été fait, décisions,
   ce qui n'est PAS vérifié sur l'iPad, ce qui n'est pas fini.
2. Vérifie : npx tsc --noEmit && npm test && npm run build.
3. Demande à l'utilisateur une sortie de test sur l'iPad 9 (Bluefy) en qualité moyenne sur
   « Piste cyclable de Saint-Selve à Arcachon » et « Les Graves » : i/s, temps de chargement,
   captures. Priorité : les points « Non vérifié » ci-dessous.
4. Garde les règles de CLAUDE.md (français, concis, ressources CC0 créditées, pas de modèle
   d'IA nommé dans les commits).
5. Images d'inspiration envoyées le 15/12 (concepts « NCT Ride » générés par IA : idées
   seulement) : feuillus touffus, murets et herbe haute, route mouillée, brume, puis modes de
   course, équipe et page « Garage ». Voir « Pas fini ». Les notes techniques 0.7.0 à 0.30.6 sont dans CLAUDE.md (lot 2).
6. Demandes du 15/12 faites : coach vocal (0.7.7) et course simulée (0.8.0, onglet « Course »,
   commentateur). À faire tester sur l'iPad : voix du commentateur, i/s avec 12 à 20 coureurs.
```

## État

- Tout est sur `main`, publié et déployé :
  - 0.7.0 : 10 commits (7 étapes, la documentation, le départ de la piste à Saint-Selve) ;
  - 0.7.1 : corrections des allers simples et du terrain, sol PBR, étalonnage ;
  - 0.7.2 : feuillus en rameaux découpés, arbres lointains en masses, herbe sans taches orange ;
  - 0.7.3 : scintillement des toits plats corrigé, murets en pierre sèche, herbe haute et fleurs ;
  - 0.7.4 : brume, route mouillée (flaques, ronds de pluie, bords trempés), reflet de ciel couvert corrigé ;
  - 0.7.5 : motifs du maillot nets (calcul au pixel), couleur libre partout dans « Mon cycliste » ;
  - 0.7.6 : pied pointe vers le bas (l'os du pied était orienté comme la semelle : talon trop bas) ;
  - 0.7.7 : coach vocal (cadence, encouragements, félicitations, soutien, bilan, côtes) ;
  - 0.7.8 : danseuse fluide, ample, en appui sur les jambes ;
  - 0.7.9 : aperçus côtiers sans zone blanche ;
  - 0.8.0 : course simulée (onglet « Course », peloton à profils, classement en direct, commentateur, podium) ;
  - 0.8.1 : bandeau du commentateur en haut (il cachait le cycliste), classement compact sur téléphone en paysage.
  - 0.8.2 : choix des voix (coach et commentateur, débit et ton), dans Réglages et sur la page Course.
  - 0.8.3 : niveau du peloton changeable en course (menu ☰) ; D+ des cartes aligné sur le profil roulé (test `dplus`).
  - 0.8.4 : sprints intermédiaires et sommets à points, maillots vert et à pois (classement, podium, palmarès, commentateur).
  - 0.8.5 : contre-la-montre (départs toutes les 30 s, pointages, reprises, sans aspiration).
  - 0.8.6 : maillots vert et à pois portés par les avatars ; motif « Pois » dans Mon cycliste.
  - 0.8.7 : catalogue de 13 tenues par famille dans Mon cycliste (catégories, coloris en pastilles), motifs Écharpe / Chevrons / Damier / Manches, fiches vélo Aéro/Poids. Captures Rouvy reçues le 15/12 (ergonomie seulement).
  - 0.8.8 : progression (XP = kJ × difficulté + bonus de course, niveaux 1–30, déblocages par niveau), cadres et roues séparés avec effet physique, casque aéro compté, barre d'XP (Accueil, Mon cycliste, Bravo).
  - 0.8.9 : effets de vitesse par temps sec (rayons flous, filets d'air, vibration de caméra, poussière sur petites routes).
  - 0.8.10 : compteur « Images par seconde » visible en mode Démo (il était sous le bandeau).
  - 0.8.11 : niveau en direct pendant la sortie et annonce « Niveau N atteint ! ».
  - 0.8.12 : niveaux de détail des arbres et des forêts (fluidité iPad).
  - 0.8.13 : netteté sur iPad, arbres sans double dessin, façades sans clignotement, couleurs du décor, lunettes refaites, casque CLM à visière.
  - 0.8.14 : façades mouchetées corrigées (tirage des fenêtres et portes au pixel sur l'iPad) ; confirmé sur l'iPad.
  - 0.8.15 : carte satellite (photo IGN autour du cycliste) avec les noms des villages ; toucher = parcours entier.
  - 0.8.16 : en course, les coureurs ne se chevauchent plus (largeur d'épaules, longueur de vélo).
  - 0.8.17 : danseuse plus naturelle (le dos compense le balancement, rythme moins régulier).
  - 0.8.18 : pastille de niveau « Niv. » (le libellé débordait).
  - 0.8.19 : danseuse redressée (coudes souples, tête levée, appui plus marqué).
  - 0.8.20 : public des arrivées et des cols aux volumes arrondis.
  - 0.8.21 : identifiant du parcours envoyé à RiderBike Control (trame 0x08) ; RiderBike Control 0.5.0 affiche la carte satellite et les villages.
  - 0.8.22 : cadres de formes et décors différents, décor des jantes, roues Néon 80 (niveau 26), vraie selle, manivelles remises dans le bon sens, étriers retirés ; « Mon cycliste » : debout à côté du vélo, sans rotation automatique.
  - 0.8.23 : « Mon cycliste » dans un atelier (panorama CC0 projeté au sol), cycliste derrière le vélo, pieds droits.
  - 0.8.24 : « Mon cycliste » en grand, panneau des choix en verre à droite (aperçu recadré).
  - 0.8.25 : casques bicolores, selle reculée, zoom à deux doigts, décor « Studio » par défaut.
  - 0.8.26 : ouverture toujours sur l'Accueil.
  - 0.8.27 : cadres profilés, masse du vélo dans la pente envoyée, mer remplie sur la mini-carte (aussi RiderBike Control 0.5.1).
  - 0.8.28 : danseuse refaite d'après la spécification de l'utilisateur (`src/scene/dance.ts`).
  - 0.8.29 : coupe de la tenue et lunettes comptées dans le CdA (`gearCda`), bande du maillot limitée au buste.
  - 0.8.30 : cadre d'une seule pièce à décor peint (`frameTube`, `frameDecor`), pédales, coupe visible (`Avatar.setCut`), page Capteurs.
  - 0.8.31 : prolongateurs aéro en accessoire (position couchée, `tuckNext`, CdA −0,035), gants, chaussettes, chaussures.
  - 0.8.32 : position couchée refaite (appui sur les coudes, `fitAero`, prolongateurs construits sous le cycliste), tête rentrée (CdA −0,04).
  - 0.8.33 : dos plus plat en position couchée.
  - 0.8.34 : transitions glissées entre onglets et catégories ; relevé de performance au Journal, arbres regroupés.
  - 0.8.35 : filtre « Performance » dans le Journal.
  - 0.8.36 : cadence de l'écran mesurée (plafond 30 i/s en économie d'énergie), qualité automatique et résolution qui en tiennent compte.
  - 0.8.37 : qualité automatique mesurée de 15 à 30 s, sans recharger le monde.
  - 0.8.38 : ×1,2 dès le départ sur iPad, panneaux de village nommés (entrée, sortie barrée), ombres de nuages, sons selon le lieu, carte « Monde 3D » dans Réglages.
  - 0.8.39 : boucle des Graves au départ de l'allée des Postieyres (parcours reconstruit).
  - 0.8.40 : arbres d'hiver (chênes roux, ramure gris-brun, plus de cubes), pins maritimes plus touffus.
  - 0.8.41 : dépassements des autres cyclistes sans tremblement ; peupliers et cyprès d'hiver sans « menhirs ».
  - 0.8.42 : voitures qui doublent en braquant, écart en douceur, dépassement mené au bout.
  - 0.8.43 : essai LiDAR HD sur Les Graves (vrais toits, couleurs, vrais arbres ; `outils/parcours/lidar.py`), départ arrêté en Démo.
  - 0.8.44 : clochers, mairies, châteaux d'eau (Graves) ; Entraînement, Réglages et Outils remis en ordre.
  - 0.8.45 : les cyclistes ne se rentrent plus dedans (sortie libre).
  - 0.8.46 : rues voisines BD TOPO sur Les Graves (`outils/parcours/rues.py`), rapport de vitesse qui ne saute plus.
  - 0.8.47 : Graves, rues de lotissement (bordures, sans ligne médiane), clôtures du cadastre (`outils/parcours/clotures.py`), poteaux et fils, lampadaires LED, STOP et cédez le passage, potelets.
  - 0.8.48 : haies en volume bosselé, feuilles au pixel, rameaux qui dépassent.
  - 0.8.49 : ralentisseurs et panneaux bleus dans les bourgs des Graves (`src/scene/bumps.ts`).
  - 0.8.50 : clocher à dôme et lanternon (Castres-Gironde), châteaux d'eau refaits.
  - 0.8.51 : platanes taillés en alignement dans les bourgs.
  - 0.8.52 : château d'eau de Castres en colonne (photos).
  - 0.8.53 : cœur des bourgs (barrières bleues, trottoirs, lanternes), moellons, îlots hachurés, lampadaires à crosse, pins parasols et cèdres, ronds-points.
  - 0.8.54 : dôme de clocher à La Brède, flèche à Castres (photo).
  - 0.8.55 : catalogue de six casques (forme, aéro, poids, niveaux).
  - 0.8.56 : casques Aéro, Piste et CLM compacts à arrière tronqué (photos).
  - 0.8.57 : casques aéro profilés jusqu'à la nuque (capture iPad).
  - 0.8.58 : ouverture autour de l'oreille du casque CLM (retirée en 0.8.59).
  - 0.8.59 : guidon par le gyroscope du téléphone (RiderBike Control 0.6.0), niveau 1 : place sur la route.
  - 0.9.0 : Balade libre (onglet « Balade ») sur le réseau routier des Graves, direction choisie avant chaque carrefour.
  - 0.9.1 : balade plus fluide (relais sans recompilation, construction découpée, caches entre tronçons).
  - 0.9.2 : données des Graves (LiDAR, rues, clôtures, repères) étendues aux 5 autres parcours de Gironde ; mains sur les cocottes.
  - 0.9.3 : prise des cocottes refaite d'après les photos de l'utilisateur.
  - 0.9.4 : cocotte redessinée avec la corne (`hoodGeometry`), levier courbe.
  - 0.9.5 : prise des cocottes reculée derrière la corne, repli par doigt ; bidon tenu dans le poing.
  - 0.9.6 : mains en bas du cintre en descente rapide et en sprint (`dropsNext`, CdA −0,02).
  - 0.9.7 : effet de vitesse refait (traînées floues de poussières, vignette ; `SpeedFx.group`).
  - 0.9.8 : effet de vitesse centré sur le cycliste, zoom de vitesse et d'accélération (`speedKick`).
  - 0.9.9 : poussières dans le repère du cycliste (cohérentes dans toutes les vues).
  - 0.10.0 : départ lancé (compte à rebours 10 s, élan bridé à vraie puissance, tout commence à la ligne ; `src/app/launch.ts`).
  - 0.11.0 : LiDAR, rues, clôtures et repères sur les 13 parcours hors Gironde ; styles régionaux (`src/scene/regions.ts` : murs, toits, volets, colombages, bardages, essences).
  - 0.12.0 : Balade terminée : demi-tour, ponts du réseau (reseau.bin version 2), altitudes rééchantillonnées, LiDAR de toute la zone (`lidar.py --reseau`), carte du réseau et trace.
  - 0.13.0 : fantôme (meilleure sortie rejouée, écart en direct) et écran de présentation (`src/ui/intro.ts`, conseils propres au parcours). Suite prévue : tour à étapes (0.14.0).
  - 0.13.1 : crochet de départ des boucles retiré (`trimSpur`), public refait (coudes, attitudes, visages, regard vers le cycliste), logo centré dans l'écran de présentation.
  - 0.13.2 : doigts resserrés et refermés sur les cocottes, avancement du chargement continu.
  - 0.13.3 : mains sur le plat du cintre en vue cockpit, avancement du chargement animé par le compositeur.
  - 0.13.4 : roulis de la danseuse divisé par deux.
  - 0.13.5 : « Mon cycliste » sans cycliste en blocs ni double construction, corps préchargé au lancement.
  - 0.13.6 : le coach dit quand boire (rythme selon l'effort, après les efforts, glucides et sels sur sortie longue).
  - 0.13.7 : murs de couleurs variées (`wallTint`), fenêtres et portes tirées par maison (shader façade v6).
  - 0.13.8 : façades (humidité, fenêtres en retrait, reflets, chaînages), toits en tuiles/ardoises, public MakeHuman en tenue de ville (`spectator.ts`).
  - 0.13.9 : sous-bois (fougères, ronces), feuillage nuancé, ciel calculé avec couche de nuages animée (`clouds.ts`), halo du soleil (`sunflare.ts`), effet de roulage selon le revêtement (`rollShake`) et bruit des pneus.
  - 0.13.10 : eau (reflet du ciel, rives, écume), Bordeaux (pierre patinée, vitres, zinc, platanes, dalles), sommets bleutés, champs et lavande, abords des bourgs (`roadside.ts`), brume d'aube, glissières et parapets.
  - 0.13.11 : quais de Bordeaux (pierre blonde, quais, miroir d'eau, place de la Bourse, tram bleu, flèches) ; panneaux vélo sur tous les parcours.
  - 0.13.12 : potelets à chaînes du miroir, public posé sur les quais, Garonne abaissée (arches du pont de pierre), garde-corps effacé au loin.
  - 0.13.13 : traits sombres au loin (garde-corps, chaînes, bittes, candélabres du pont) effacés en fondu.
  - 0.13.14 : aperçus IGN en 2048 px (apercu-hd.webp) pour l'écran de présentation.
  - 0.13.15 : allers-retours de départ retirés (≤ 16 points), abords des lignes dégagés, voitures garées masquées au loin (13,5 → 2,5 M triangles).
  - 0.13.16 : sens des rangs de vigne mesuré sur la photo IGN (rangs.py), voitures garées allégées, arbres allégés.
  - 0.13.17 : brume lointaine à la couleur du ciel (plus d'aplats pâles), arbres écartés des barrières des arches.
  - 0.13.18 : accentuation du relief selon le relief autour du tracé (plus de paroi au bord des lacs de montagne).
  - 0.13.19 : talus à 45° sous les routes qui dominent le terrain de plus de 6 m (plus de ressaut au bord des lacs).
  - 0.13.20 : deux fois moins de voitures garées.
  - 0.13.21 : forêts éclaircies au-delà de 25 m de la route.
  - 0.13.22 : accotements, rues, public et barrières masqués au loin ; ponts maçonnés ; sapins verts ; montagnes plus douces ; arbres écartés des voitures garées.
  - 0.13.23 : vignes plus claires et aérées, nues l'hiver, jaunes à rouges l'automne.
  - 0.13.24 : reflet des rives dans les lacs (miroir, qualités haute et moyenne).
  - 0.13.25 : versants boisés verts au loin, lacs plus sombres, cœur des sapins, feuilles mortes éparses.
  - 0.13.26 : collines à l'horizon hors montagne, ponts en moellons, forêts lointaines fondues, rochers des prés de montagne, roche grise, ramure d'hiver.
  - 0.13.27 : neige sur sapins et toits, neige au sol travaillée, talus rocheux en bancs, prés sans faux rangs, ramure des feuillus, ponts hors ville plus étroits.
  - 0.14.0 : tour à étapes (3, 5 ou 7 étapes, général au temps, maillots jaune/vert/pois, fatigue du peloton).
  - 0.15.0 : 15 parcours de plus (Paris, Bretagne, Nord, Normandie, Champagne, Bourgogne, Pyrénées, Vosges, Lyon, Verdon, Corse), monuments, ouvrages BD TOPO, pavés d'Arenberg, 11 styles régionaux.
  - 0.16.0 : interface d'application : page Parcours (grande image, tri secteur/date/durée/distance, couleurs de secteur), onglets à icônes (en bas sur téléphone), transitions de page et rideau vers le monde 3D.
  - 0.17.0 : en-tête commun (`hero.ts`) sur Accueil, Entraînement, Course et Balade ; tuiles d'accès rapide et nouveaux parcours sur l'Accueil.
  - 0.18.0 : Réglages en liste de sections (icône, état) et panneau ; sur téléphone, liste puis section plein écran.
  - 0.18.1 : quais de Bordeaux (tram avec vraies vitres et pantographe, étages de 4,2 m, pavés plus sobres).
  - 0.18.2 : chargement plus rapide (photo du parcours au lieu du WMS, recherche de route réécrite, données en cache, chronométrage au Journal). Décision du 22/12 : on reste en application web.
  - 0.18.3 : shaders préparés pendant le chargement, reflets retenus jusqu'au départ ; RiderBike Control 0.6.1 (icône).
  - 0.18.4 : niveaux de détail des autres cyclistes, Paris plus parisien, parcours Montmartre (Sacré-Cœur, moulins), pneus et transmissions, marques et équipes fictives.
  - 0.18.5 : équipement (chaussures, gants, selles, cintres), packs par niveau, regard des autres cyclistes.
  - 0.18.6 : public et visages variés, pancartes, enfants ; formes d'arbres multiples ; Accueil et Réglages alignés.
  - 0.18.7 : écran de sortie en « bandeau télé » (sans cadres).
  - 0.19.0 : imposteurs pour les arbres lointains, relief LiDAR HD et vraies haies près de la route, ombre au sol précalculée, toits plus lisibles.
  - 0.19.1 : retour à l'Accueil après une sortie.
  - 0.19.2 : freinage avant les virages (cycliste, voitures, peloton), lanternes murales accrochées aux murs.
  - 0.20.0 : 23 cadres de marques inventées, chaussures/gants/selles, deux parcours gravel à part (revêtement terre, vélo gravel d'office), optimisation des petits objets par cases.
  - 0.21.0 : gravel sur chemins de terre (4 boucles dont Donon et Aigoual), chemin étroit en forêt, optimisation des arbres, bordures et glissières.
  - 0.21.1 : correctif, chargement de Bordeaux bloqué à 47 % (boucle des quais).
  - 0.22.0 : optimisation de toutes les cartes (arbres en lots remplis autour de la caméra, vignes, eau en tuiles, accotements allégés au loin, objets par zones, mairies et cycliste fusionnés) : −25 % d'appels, −44 % de triangles.
  - 0.22.1 : reflets des lacs sans la chaussée ni le mobilier, terrain en tuiles de 6 km, voitures absentes sans coût, cases plus grandes (bâtiments, rues, occlusion) : Cap Ferrat 440 → 335 appels.
  - 0.22.2 : herbes et sous-bois en lots autour de la caméra, forêts lointaines, accotements et bordure en zones plus grandes, ni reflets du soleil ni noms dans l'eau.
  - 0.22.3 : jantes et pneus fixes réunis pour les deux roues, reflet des lacs une image sur trois en haute.
  - 0.22.4 : pas d'herbe verte dans la neige ; bilan 0.22 : −44 % d'appels, −47 % de triangles sur 21 parcours.
  - 0.22.5 : calcul par pixel allégé (sol, route, ombres des feuilles, eau), ordre opaque puis découpés ; environ −15 % par image.
  - 0.22.6 : cyclistes et voitures hors champ non dessinés, voitures lointaines allégées.
  - 0.22.7 : ombres des feuilles lointaines allégées, filtrage des ombres réécrit.
  - 0.22.8 : route : textures du gravillonné et de la terre lues seulement là où elles servent.
  - 0.22.9 : chargement plus rapide (recherche de la route la plus proche réécrite).
  - 0.22.10 : moins de mémoire (clôtures, haies, bas-côtés en formats compacts).
  - 0.22.11 : moins de mémoire (voitures compactes, corps des cyclistes partagés).
  - 0.22.12 : pentes impossibles des données d'altitude corrigées (Verdon, Lyon, cols).
  - 0.22.13 : mesure détaillée du chargement au Journal (shaders comptés à part).
  - 0.22.14 : planche des arbres lointains et reflets du ciel calculés une seule fois au chargement.
  - 0.22.15 : shaders du cycliste préparés tôt, caches (casques, cheveux, bas-côtés, textures des rues, couleurs moyennes).
  - 0.22.16 : ombres, textures et reflets préparés au chargement (plus de compilation en roulant).
  - 0.22.17 : shaders des reflets compilés en tâche de fond après le départ.
  - 0.22.18 : champs cultivés non calculés sur l'herbe (shader du sol).
  - 0.22.19 : shaders de la planche des silhouettes d'arbres soumis dès la plantation.
  - 0.22.20 : moins de shaders au chargement (sol compilé une fois, matériaux unis partagés, une passe pour flou des roues et occlusion) ; Piana : plus de murs ni d'ombres au bord des falaises.
  - 0.22.21 : planche des arbres lointains peinte après la compilation (fin de construction qui n'attend plus) ; flamme rouge sans shader à part.
  - 0.22.22 : Piana, rues au pied de la falaise qui montaient jusqu'à la corniche (poteaux dans le ciel).
  - 0.22.23 : voitures de la circulation allégées d'un tiers ; géométries des vélos partagées entre cyclistes IA de même cadre.
  - 0.22.24 : reflets rendus comme l'écran (50–60 shaders de moins au bord des lacs), fusions de shaders (−6 à −8 partout).
  - 0.22.25 : 4 shaders de moins (panneaux, poteaux de glissière, ombres du casque et des panneaux de carrefour), avertissements de three supprimés.
  - 0.22.26 : menu ☰ refait, ligne de départ peinte et usée, profil moins haut.
  - 0.22.27 : coupe des accotements lissée entre rangées (lame sombre à Hostens).
  - 0.22.28 : sapins plus fournis, deux shaders de moins.
  - 0.22.29 : eau du Tourmalet, pentes de Lyon en pierre.
  - 0.22.30 : bouts de haies arrondis, platanes feuillus.
  - 0.22.31 : herbe des chemins gravel, sapins.
  - 0.22.32 : rues des carrefours devant les bas-côtés.
  - 0.22.33 : herbe des chemins gravel en basse.
  - 0.22.34 : couleurs d'automne des arbres.
  - 0.22.35 : neige des sapins par paquets, public habillé selon la saison.
  - 0.22.36 : ombres allégées sur tablette, pluie dans le shader, neige qui tombe, feuilles mortes, bonnets.
  - 0.22.37 : bruits lus dans une texture (sol, nuages, route, haies), nuance des feuilles aux sommets.
  - 0.22.38 : bouts des haies refermés, lectures de texture sûres sur iPad (textureGrad).
  - 0.22.39 : oiseaux en vol, basse sans aplats blancs au loin, neige de l'horizon selon la saison.
  - 0.22.40 : montgolfières (7 parcours), goélands au bord de la mer.
  - 0.22.41 : fumée des cheminées (hiver, soirs d'automne).
  - 0.22.42 : antennes-relais, puits de pétrole, transformateurs (BD TOPO).
  - 0.22.43 : traînées d'avions.
  - 0.22.44 : balles rondes dans les champs moissonnés.
  - 0.22.45 : plus de bâtiments flottants au-delà des extrémités des parcours ouverts.
  - 0.22.46 : sol : lectures de textures sûres sur l'iPad (textureGrad).
  - 0.22.47 : façades et écorce : textureGrad.
  - 0.22.48 : montagnes lointaines mauves au couchant.
  - 0.22.49 : relief des montagnes lointaines ; voitures garées penchées avec la côte.
  - 0.23.0 : niveau de qualité Ultra pour ordinateur.
  - 0.23.1 : ombres de contact et halo en Ultra.
  - 0.23.2 : rayons de soleil en Ultra.
  - 0.23.3 : mesure graphique sur l'appareil (Tests iPad).
  - 0.23.4 : vitesses du home trainer, flou du guidon, compte à rebours, séance prévue.
  - 0.23.5 : reprise du contrôle du home trainer.
  - 0.23.6 : descentes et vitesses ressenties sur le home trainer.
  - 0.23.7 : aspiration ressentie sur le home trainer.
  - 0.23.8 : audit du home trainer (blocage des commandes, vitesses, test intégré).
  - 0.23.9 : vitesses et pente plus lisibles (palette unique).
  - 0.23.10 : ponts de Bordeaux.
  - 0.23.11 : chaussée en aller-retour.
  - 0.23.12 : fils électriques.
  - 0.23.13 : pays plats.
  - 0.23.14 : haies, clôtures, roues.
  - 0.23.15 : rien sur la chaussée.
  - 0.23.16 : roues des voitures garées.
  - 0.23.17 : ponts, terrasses et halos.
  - 0.23.18 : repartir en côte.
  - 0.23.19 : retours de sortie libre.
  - 0.23.20 : fenêtres des grands bâtiments.
  - 0.23.21 : plafond cardiaque des séances FC.
  - 0.23.22 : nouveautés du niveau.
  - 0.23.23 : vignes d'hiver et vent.
  - 0.23.24 : quais de Bordeaux.
  - 0.23.25 : marquage de zone à l'endroit.
  - 0.23.26 : parois rocheuses.
  - 0.23.27 : voitures garées.
  - 0.23.28 : talus rocheux sans rayures.
  - 0.23.29 : versants sans dents de scie.
  - 0.23.30 : haies d'hiver.
  - 0.23.31 : granite rouge de Piana.
  - 0.23.32 : virages sous la pluie.
  - 0.23.33 : fourrés d'hiver.
  - 0.23.34 : murs de jardin.
  - 0.23.35 : Paris moins sombre.
  - 0.23.36 : cimes des haies.
  - 0.23.37 : haies allégées.
  - 0.23.38 : calories.
  - 0.23.39 : calories en case 6.
  - 0.23.40 : pelouses de Paris.
  - 0.23.41 : clair de lune.
  - 0.23.42 : murs de pierre en Basse.
  - 0.23.43 : epingle de Gravel Donon.
  - 0.23.44 : fil clair sur les allers-retours.
  - 0.23.45 : demi-tours sans talus.
  - 0.23.46 : plus de dalle dans les virages.
  - 0.23.47 : glissière au demi-tour.
  - 0.23.48 : talus rocheux.
  - 0.23.49 : rues latérales dégagées.
  - 0.23.50 : bords des chemins gravel.
  - 0.23.51 : décorations de Noël.
  - 0.23.52 : éclats noirs dans l'herbe.
  - 0.23.53 : graviers et murets.
  - 0.23.54 : grain des chemins adouci.
  - 0.23.55 : toits des immeubles de biais.
  - 0.23.56 : rues et chemins voisins moins lisses.
  - 0.23.57 : chemins enneigés.
  - 0.23.58 : carte de la Balade centrée.
  - 0.23.59 : conseil lisible et guirlandes sur mâts.
  - 0.23.60 : coupure du conseil.
  - 0.23.61 : vignes d'automne.
  - 0.23.62 : haies champêtres.
  - 0.23.63 : peupliers.
  - 0.23.64 : buissons et haies.
  - 0.23.65 : sapins et enseignes.
  - 0.23.66 : cycliste qui s'enfonçait dans la route.
  - 0.23.67 : bande sombre, lampadaire, platanes.
  - 0.23.68 : longues façades, platanes.
  - 0.23.69 : ombres de contact allégées.
  - 0.23.70 : plaques d'ombre sur les chemins.
  - 0.23.71 : Paris : monuments fidèles et devantures.
  - 0.23.72 : Bordeaux : bateaux, stationnement, quais et clochers des villages.
  - 0.23.73 : Bordeaux d'après photos : pont de pierre, Saint-Michel, Bourse, trois-mâts, promenade.
  - 0.23.74 : Bordeaux : immeubles différents les uns des autres.
  - 0.23.75 : Églises des villages refaites.
  - 0.23.76 : Clochers : baies corrigées.
  - 0.23.77 : Sept nouveaux parcours, cathédrale de Strasbourg et Notre-Dame de la Garde.
  - 0.23.78 : Graves : les petites routes comme chez soi.
  - 0.23.79 : Mont-Saint-Michel et Sacré-Cœur.
  - 0.23.80 : La mer sur les parcours côtiers.
  - 0.23.81 : Voitures posées sur le sol, rues voisines.
  - 0.23.82 : Boutiques à Lyon et Strasbourg, carrefours propres.
  - 0.23.83 : Haies, clôtures et pins parasols.
  - 0.23.84 : Quais de pierre à Paris, Lyon et Strasbourg.
  - 0.23.85 : Grands toits, carrefours et haies.
  - 0.23.86 : Fenêtres à mi-distance et roseaux.
  - 0.23.87 : Pneus des voitures visibles.
  - 0.23.88 : Bord de route calcaire retrouvé (Graves).
  - 0.23.89 : Devantures au niveau de la rue.
  - 0.23.90 : Péniches sur la Seine, vitrines de Bordeaux.
  - 0.23.91 : Carrefours : la chaussée reste entière.
  - 0.23.92 : Trottoirs de bourg et accotement des Graves.
  - 0.23.93 : Clôtures selon la région.
  - 0.23.94 : Voitures garées posées au sol.
  - 0.23.95 : Ombre sous les voitures en circulation.
  - 0.23.96 : Toits patinés.
  - 0.23.97 : Pistes des Landes à plat.
  - 0.23.98 : Glissières seulement où le terrain plonge.
  - 0.23.99 : Arc de Triomphe.
  - 0.23.100 : Stores et grilles nets à Bordeaux et Paris.
  - 0.23.101 : Patine dans le bon sens.
  - 0.23.102 : Bas-côtés sans reflets lilas.
  - 0.23.103 : grands immeubles détaillés, pins maritimes et parasols reverdis.
  - 0.23.104 : hiver : vigne taillée, houppiers éclaircis.
  - 0.23.105 : spectateurs : visages et tenues plus naturels.
  - 0.23.106 : Bordeaux et Paris : devantures lisibles.
  - 0.23.107 : fluidité en ville : voitures garées allégées au loin.
  - 0.23.108 : villes vivantes : voitures garées et terrasses.
  - 0.23.109 : Strasbourg : immeubles aux tons de grès.
  - 0.23.110 : Nice : les palmiers du front de mer.
  - 0.23.111 : Camargue : taureaux, chevaux blancs, flamants.
  - 0.23.112 : chaussée : fin des grosses taches noires.
  - 0.23.113 : briques moins vives, neige plus douce sur les sapins.
  - 0.23.114 : quais de Bordeaux : pierre claire à l'ombre, parterres d'hiver.
  - 0.23.115 : cèdres plus naturels.
  - 0.23.116 : grands bâtiments moins aveugles.
  - 0.23.117 : sapins enneigés plus lisibles.
  - 0.23.118 : passants en ville.
  - 0.23.119 : passants masqués au loin.
  - 0.23.120 : vignes moins carrées.
  - 0.23.121 : coteaux de Lyon, passants avec des bras.
  - 0.23.122 : deux parcours : vitesse (Aubisque – Ossau) et Normandie (moulin).
  - 0.23.123 : cadence en couleur, fantôme sans cadre, voitures.
  - 0.23.124 : vue guidon : plus de casque en transparence.
  - 0.23.125 : Cotentin : plantage au lancement corrigé.
  - 0.24.0 : Nouvelle navigation.
  - 0.24.1 : Chargement allégé.
  - 0.24.2 : Mon cycliste plus réactif.
  - 0.24.3 : Mon cycliste : modèles préparés d'avance.
  - 0.25.0 : Parcours VTT et roues qui braquent.
  - 0.26.0 : Le VTT.
  - 0.27.0 : Haute montagne.
  - 0.28.0 : Vrais sommets.
  - 0.28.1 : Objets posés au sol.
  - 0.28.2 : Neige au loin.
  - 0.28.3 : Emparis, montagne sauvage.
  - 0.28.4 : Emparis, finitions.
  - 0.28.5 : Emparis, cailloux posés.
  - 0.29.0 : Vallée de l'Oisans.
  - 0.29.1 : Montagnes plus légères.
  - 0.29.2 : Oisans, bas-côtés.
  - 0.29.3 : Lointains et haies.
  - 0.29.4 : Emparis, sommet.
  - 0.29.5 : Emparis, rochers.
  - 0.29.6 : Parois nettes.
  - 0.29.7 : Emparis, sol d'alpage.
  - 0.29.8 : Emparis, lacets.
  - 0.30.0 : Bagnères et Sarlat.
  - 0.30.1 : Sarlat reconnaissable.
  - 0.30.2 : Accueil d'un seul tenant.
  - 0.30.3 : Sarlat pavé, montagnes nettes.
  - 0.30.4 : Vallée de Campan complétée.
  - 0.30.5 : Image plus nette sur iPad.
  - 0.30.6 : Façades de Sarlat, finitions d'Emparis.
- L'utilisateur a autorisé la publication au fur et à mesure (message du 15/12, d'après les consignes de l'agent principal).
- La version est **0.30.6** (`package.json`). Les entrées sont en tête de `CHANGELOG.md`, les notes techniques dans `CLAUDE.md` (lot 2, juste avant « Demandes du 13/12 ») et les crédits dans `docs/CREDITS.md`.
- `npx tsc --noEmit`, `npm test` (27 fichiers, 133 tests) et `npm run build` passent.
- Les rendus ont été faits avec Playwright et SwiftShader (rendu logiciel, sans GPU). Ils montrent l'aspect, mais **pas les performances**.

## Fait

### 0.8.0 : course simulée (demande du 15/12)

- Onglet « Course » : parcours, tours, 8 à 20 adversaires, niveau facile / moyen / costaud, engagés, palmarès.
- Moteur pur et testé (`src/app/race.ts`) : profils grimpeur, rouleur, sprinteur, puncheur ; réserve d'énergie, attaques, défaillances, aspiration et paquets, sprint final ; classement et écarts.
- Commentateur (`src/app/commentary.ts`) : phrases façon reportage télé, autre voix que le coach, bandeau « EN DIRECT » ; le coach se tait en course.
- Départ arrêté avec compte à rebours, route fermée ; arrivée avec podium, classement complet, puis bilan « Bravo » avec le résultat.
- Détails techniques : CLAUDE.md, note 0.8.0.

### Mission A : parcours

Il y a 11 nouveaux parcours, soit 21 au total. Tous ont été tracés puis vérifiés sur la photo aérienne, avec un rendu 3D.

| id | nom | km | D+ (roulé, 0.8.3) | type |
|---|---|---|---|---|
| arcachon | Arcachon | 10,8 | 85 | aller simple, plat |
| saint-emilion | Saint-Émilion | 17,3 | 135 | boucle, vignes |
| lacanau | Lacanau | 40,5 | 70 | aller simple, pins |
| medoc | Médoc | 58,6 | 205 | boucle, vignes |
| loire | Loire | 28,3 | 265 | boucle |
| alsace | Alsace | 17,6 | 240 | aller simple, vignes |
| luberon | Luberon | 24,1 | 445 | boucle, col modéré |
| cote-basque | Côte basque | 12,8 | 205 | aller simple |
| camargue | Camargue, des Saintes-Maries aux étangs | 16,2 | 5 | aller simple, plat |
| dordogne | Vallée de la Dordogne | 18,4 | 165 | boucle |
| piste-arcachon | Piste cyclable de Saint-Selve à Arcachon | 88,9 | 195 | aller simple, voie verte, sans voitures |

- **Piste** : demandée par l'utilisateur, « de Saint-Selve à Arcachon ».
  - Départ au centre de Saint-Selve (géocodage IGN), 5,1 km de routes (itinéraire IGN, `completer_depart`) jusqu'à la Scandibérique à La Brède.
  - Puis : Scandibérique → Hostens → voie verte Mios–Bazas → Biganos → Vélodyssée → La Teste → Arcachon (77,5 km de piste + 6 km de rues à l'arrivée).
  - Altitudes manquantes (nodata RGE ALTI, ou −1000 sur des tronçons 3D BD TOPO aux ponts) interpolées par `trous_altitude`.
- **Outils** :
  - `construire_parcours.py` accepte `boucle: false`, `trace`, `piste` ;
  - `trace_cyclable.py` est nouveau.
  - Les configurations sont dans `outils/parcours/*.json`.

### Mission B : monde 3D

- **Chaussée PBR** (`road.ts`, textures `public/pbr/`) :
  - grain réel, gravillonné ;
  - pontages, nids-de-poule, bords effrités, marquage usé ;
  - boue, taches d'humidité ;
  - flaques sous la pluie.
- **Façades** (`facade.ts`) :
  - quatre matières PBR ;
  - fenêtres et volets variés, portes, garages ;
  - salissures, gouttières, soubassement, corniche ;
  - fenêtres allumées la nuit.
  - Bordeaux garde son atlas d'origine.
- **Mobilier** (`furniture.ts`) :
  - poteaux bois et fils qui pendent ;
  - panneaux d'agglomération et de virage ;
  - lampadaires des hameaux.
- **Cycliste** (`avatar.ts`, `cycliste.ts`, `profile.ts`) :
  - casque ajouré avec sangles ;
  - trois lunettes au choix et cinq teintes de verres ;
  - cheville (`ankling`) et muscles (`sculptLegs`).
- **Véhicules** (`vehicles.ts`, `traffic.ts`) : 6 modèles (citadine, berline, break, SUV, fourgon, autocar).
  - Formes : caisse arrondie, passages de roue repliés, joints de portes, poignées, rétroviseurs.
  - Matières : peinture vernie (clearcoat), vitres, chromes.
  - Roues : jantes alu ou enjoliveurs, roues qui tournent.
  - Nuit : feux allumés.
- **Arbres** (`world.ts`) : l'utilisateur trouvait « quasiment que des sapins », un graphisme trop sommaire et pas de saisons.
  - Essences : pin maritime (parasol de touffes d'aiguilles, fût roux, chicots), chêne, peuplier, châtaignier/frêne.
  - Mélange selon la région ; sapins seulement en altitude.
  - Couleurs : couleurs d'automne par essence, teinte par arbre.
  - Densité : densité constante quelle que soit la longueur, lisières denses.
  - Coût : masquage à distance.
- **Correction** : sans HDRI (si le téléchargement au déploiement échoue), le ciel devenait noir au-delà de 6,5 km du centre. Il suit maintenant la caméra.

### 0.7.8 : danseuse

- Capture téléphone : saccadée. Cause : hauteur du bassin = limite de la jambe tendue (minimum des deux jambes, change d'un coup). Remplacée par une sinusoïde ; vélo ±9°, périodes plus longues. Vérifié en images fixes (de dos, de profil) ; fluidité à confirmer sur l'appareil.

### 0.7.7 : coach vocal

- `src/app/coach.ts` pur et testé (7 tests), branché dans `ride.ts` ; bulle `.w-coach` ; réglage `profile.coach`.
- Vérifié en rendu (bulle, menu, palier de 5 km déclenché en démo). Non vérifié : voix dans Bluefy, pertinence des seuils de cadence en vraie sortie.

### 0.7.6 : pied

- L'utilisateur a vu le talon trop bas. Cause : `ankling` (angle de semelle) appliqué à l'os du pied, qui descend déjà de 27° au repos. Corrigé par `footPitch` ; vérifié en rendu de profil (avant / après).

### 0.7.5 : maillot

- Capture téléphone du 15/12 : motif « baveux » (calculé aux sommets). Motif au pixel (`aJer`, `jerseyShader`), vérifié en rendu sur rayures et épaules.
- `input type=color` (pastille arc-en-ciel) partout dans « Mon cycliste » : à vérifier dans Bluefy (sélecteur iOS).

### 0.7.4 : route mouillée et brume

- Brume maison (`haze.ts`, morceaux `fog_*` de three remplacés) : exponentielle, plus légère en hauteur.
- Flaques plus nombreuses, ronds de pluie animés, Fresnel de la route calculé sur la normale lisse.
- Grande tache sous la pluie (déjà en 0.7.3) : ce n'était ni une ombre ni un reflet, mais les bords effrités en terre et gravillons restés clairs autour d'une chaussée mouillée très sombre. Ils foncent maintenant une fois trempés.
- `flatEnv` (nuit, pluie) : dégradé équirectangulaire ; l'ancien `fromScene` à fond uni donnait un zénith noir.

### 0.7.3 : murets, herbe haute, toits

- Toits plats (capture téléphone, Côte basque) : la face intérieure de l'acrotère était dans le plan de la façade et scintillait ; rentrée de 0,25 m.
- Murets en pierre sèche PBR (`public/pbr/muret_*`, stacked_stone_wall), herbe haute au pied, touffes redessinées.
- L'utilisateur n'a pas encore regardé tous les parcours (15/12) : attendre ses captures.

### 0.7.2 : arbres

- Texture de feuilles en rameaux (`leafTexture`) avec mipmaps à couverture conservée (`coverageMips`) : les houppiers ne s'éclaircissent plus au loin.
- Cœurs sombres réduits (feuillus, chêne, pin maritime), arbres lointains en plusieurs masses.
- Herbe : détail en luminance compressée, teinte réduite.
- `World.debugCam` pour les rendus de près (`?debug`).
- Coût : environ +20 % de cartes de feuilles sur le chêne, +10 % sur les autres feuillus ; lointains au même nombre de triangles. À mesurer sur l'iPad.

### 0.7.1 : corrections et direction artistique

- **Bug grave corrigé (introduit en 0.7.0)** : les parcours en aller simple étaient fermés par une ligne droite de l'arrivée au départ.
  - Piste : 143 km au lieu de 88,9.
  - Les altitudes étaient étalées sur toute cette longueur, donc décalées : terrain au-dessus de la route, cycliste enterré au km 20, « ciel noir » au km 30 (dessous du terrain).
  - L'arrivée n'était jamais reconnue.
  - Corrigé dans `Course` (`closed`), testé (`tests/course-ouvert.test.ts`).
  - Parcours touchés : piste, Arcachon, Alsace, Camargue, Côte basque, Lacanau.
- **Terrain** :
  - mailles plus fines sur les longs parcours (210 m → 110 m en qualité moyenne sur la piste) ;
  - tuiles invisibles depuis la route non construites ;
  - maille traversée par la route plafonnée sous la chaussée.
- **Relief sans canopée** (`outils/parcours/canopee.py`) : le relief Terrarium compte la cime des pins (≈ 8 à 10 m dans les Landes).
  - Retirée sur piste-arcachon, arcachon, lacanau, graves.
  - Désormais faite aussi par `construire_parcours.py` en pays plat.
- **Sol** :
  - herbe de prairie PBR (couleur et relief), plaques sèches ;
  - aiguilles de pin sous les pinèdes (Landes, Provence), sous-bois ailleurs ;
  - bordure de terre au grain de sable ;
  - terre des bords effrités plus sombre.
- **Étalonnage** (`grade.ts`) : dans la conversion de tonalité, donc sans passe supplémentaire.
- **Feuillage** : translucidité à contre-jour.

## Décisions

- **Moteur** : on garde Three.js (r187). Rien ne justifiait de changer : tout a été obtenu par des shaders (`onBeforeCompile`) et de la géométrie générée.
- **Textures PBR** : versionnées dans `public/pbr/` (environ 6 Mo en WebP) au lieu d'être téléchargées au déploiement. Le site marche même si Poly Haven ne répond pas.
- **Véhicules** : `MeshPhysicalMaterial` avec clearcoat pour les reflets demandés (« reflets sur la carrosserie quand elle brille »). Il est réservé aux qualités moyenne et haute ; la qualité basse garde `MeshStandardMaterial`.
- **Piste** : pas de circulation sur un parcours `piste`, route étroite hors bourgs.
- **Arbres** : les tronçons de végétation détaillée (≈ 600 m) sont masqués au-delà de 0,6 × la distance de vue. Les silhouettes lointaines prennent le relais jusqu'à 1,0 × la distance de vue.
- **Pas de passe de post-traitement** (bloom) : coût non mesurable ici. L'étalonnage passe par `CustomToneMapping` (gratuit).
- **Relief** : correction de canopée par rapport à la route, seulement en pays plat. Saint-Émilion exclu (ses côtes seraient aplaties).
- **Commits** : attribution « Claude », sans identifiant de modèle (règle du projet).

## Non vérifié

- **Course simulée (0.8.0)** :
  - i/s avec 12 à 20 cyclistes 3D proches de la caméra (chaque coureur est un avatar complet) ; en qualité basse, 10 adversaires au plus ;
  - voix du commentateur dans Bluefy (`shout` : autre voix française si l'appareil en a une, sinon la même voix plus aiguë) ;
  - équilibre des niveaux face à une vraie puissance (essais faits en simulation : à 90 % de la FTP sur le plat, milieu de peloton en « moyen ») ;
  - le temps de course suit l'horloge réelle (jusqu'à 2 s rattrapées par image).
- **Choix des voix (0.8.2)** : liste des voix de Bluefy (WKWebView : `getVoices` peut être vide avant le premier toucher, la liste se remplit sur `voiceschanged`) ; hauteur (`pitch`) peut-être ignorée par certaines voix iOS.

- **Rien n'a été testé sur l'iPad 9 / Bluefy.**
  - Les i/s en qualité moyenne sont inconnus.
  - Mesures SwiftShader, avec la passe d'ombres (renderer.info) : environ 3,2 à 3,4 millions de triangles par image sur Graves et sur la piste, 120 à 340 appels de rendu. C'est du même ordre qu'avant le relais : Médoc mesurait 4,6 millions avant les nouveaux arbres.
  - Si c'est trop lourd :
    - réduire `q.trees` ;
    - réduire les touffes du pin maritime (`needleTuft` × 9) ;
    - couper le clearcoat.
- **Chargement des textures** : sept fichiers WebP en plus au démarrage (route, murs), environ 6 Mo. Temps de chargement dans Bluefy inconnu.
- **Mémoire** :
  - la piste fait 88,9 km, avec un masque de 4096 px et environ 2 200 maillages instanciés d'arbres ;
  - l'iPad a 3 Go de RAM.
- **Terrain plus fin (0.7.1)** : sur la piste, la grille passe d'environ 270 × 120 à 520 × 240 sommets (tuiles lointaines non construites). Temps de chargement dans Bluefy à mesurer.
- **Sol PBR (0.7.1)** : 6 fichiers WebP de plus (≈ 2 Mo), normal map sur le terrain : coût GPU à mesurer.
- **Clearcoat des véhicules** sur le GPU de l'A13 : coût et rendu à vérifier.
- **Gros plan des véhicules** : de petits crénelages restent sur le bord des passages de roue. Ils ne se voient qu'à moins de 2 m.
- **Lacanau et la piste** : vérifiés en rendu avec forêt dense après la correction de densité. Le Médoc reste majoritairement en vignes, ce qui est normal.
- **Profil « Mon cycliste »** : choix des lunettes vérifié en rendu, pas sur l'appareil.

## Pas fini

- **Demandes du 15/12** (prochaines, dans cet ordre) :
  - coach vocal : fait en 0.7.7 (à écouter sur l'iPad : voix et rythme des phrases) ;
  - simulation de course : faite en 0.8.0. Suites possibles : contre-la-montre (fait en 0.8.5), équipes et maillots distinctifs (pois, vert), tours à étapes, sprints intermédiaires (faits en 0.8.4, maillots portés en 0.8.6), réglage du niveau en cours de route (fait en 0.8.3).
- **Mon cycliste** (demandé le 15/12) : formes de cadres, décors de roues, Néon 80, selle et aperçu debout faits en 0.8.22, rien de vu sur l'iPad. Reste : autres formes de casques, se pencher vers les roues dans l'aperçu. Gants, chaussettes, chaussures et prolongateurs aéro faits en 0.8.31 (à voir sur l'iPad).
- **Danseuse** (15/12) : reprise en 0.8.17 puis 0.8.19 (« pas du tout » après 0.8.17), avis attendu.
- **Public « en bâton »** (15/12) : refait en 0.8.20, avis attendu.
- **Carte dans RiderBike Control** (15/12) : faite (RiderBike 0.8.21 + RiderBike Control 0.5.0), à vérifier sur le Pixel.
- **Public des arrivées** (capture Saint-Émilion du 15/12) : personnages en blocs grossiers, à affiner.
- **Fluidité iPad** (question du 15/12 sur Biketerra) : mesuré le 15/12 (captures : 19–38 i/s, jusqu'à 4,5 M triangles en qualité haute) ; fait en 0.8.12 : niveaux de détail des arbres et forêts. Reste : résolution de base sur iPad, décor fusionné par zone et imposteurs, matériaux allégés en « moyenne », coureurs lointains simplifiés.
- **Post-traitement** : pas de bloom (l'étalonnage est fait).
- **Public des arrivées** (`col.ts`) : personnages en blocs, à affiner.
- **Inspiration du 15/12** (concepts IA, idées seulement) : murets avec herbe haute et fleurs, feuilles mortes sur la route en automne (route mouillée et brume : faites en 0.7.4) ; ensuite modes (groupe, course IA, contre-la-montre, tour), consignes d'équipe, classement en direct, page « Garage ».
- **Aperçus côtiers** : zones blanches (ortho IGN vide au large) retouchées en 0.7.9 ; l'outil `construire_parcours.py` ne le fait pas encore.
- **Herbe** : quelques taches brunes répétées restent visibles de près (texture prairie en tuile de 1,5 m).
- **Véhicules** :
  - pas de conducteur ni d'intérieur ;
  - pas de camion ni de tracteur ;
  - vitres sans transparence.
- **Arbres** :
  - pas d'imposteurs (cartes) pour les lointains ;
  - les buissons et le sapin d'origine n'ont pas été retouchés.
- **Piste Saint-Selve – Arcachon** : la partie de route de Saint-Selve à La Brède a une route étroite comme la piste (pas de voitures sur tout le parcours).
- **Saint-Émilion, Médoc, Graves** : à reconstruire seulement si on change l'outil. Les vignes sont déjà au format 0.6.21.

## Pour intégrer

Rien à faire : tout est sur `main` (`git pull`). Suivre le déploiement :

```bash
gh api repos/Supaklemhub/RiderBike/actions/runs?per_page=3
```

- **Cache des parcours** : `outils/parcours/.cache/` n'est pas versionné. Les nouvelles altitudes et réponses WFS sont dans le zip de relais si besoin de reconstruire.
- **Rendus avant / après** : dans le zip (`rendus/`).

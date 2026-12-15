# Reprise après le relais — RiderBike 0.7.0

## Prompt à coller (agent principal)

```text
Tu reprends RiderBike après un relais assuré par un autre agent pendant ta pause.
Son travail est sur la branche `relais` (version 0.7.0), livrée dans le paquet git
`riderbike-relais.bundle` (plage main..relais, base 9d8e8dc = origin/main).

1. Lis docs/relais/REPRISE-POUR-CLAUDE.md en entier : état, ce qui a été fait, décisions,
   ce qui n'est PAS vérifié sur l'iPad, ce qui n'est pas fini.
2. Intègre :
     git fetch <chemin>/riderbike-relais.bundle relais:relais
     git checkout main && git merge --ff-only relais    (sinon : git merge relais)
     npx tsc --noEmit && npm test && npm run build
   puis pousse sur main (déploiement GitHub Pages) et suis le déploiement.
3. Demande à l'utilisateur une sortie de test sur l'iPad 9 (Bluefy) en qualité moyenne sur
   « Piste cyclable de La Brède à Arcachon » et « Les Graves » : i/s, temps de chargement,
   captures. Priorité : les points « Non vérifié » ci-dessous.
4. Garde les règles de CLAUDE.md (français, concis, ressources CC0 créditées, pas de modèle
   d'IA nommé dans les commits). La note technique 0.7.0 est déjà dans CLAUDE.md (lot 2).
```

## État

- La branche `relais` contient 8 commits au-dessus de `main` (9d8e8dc) : 7 étapes et la documentation.
- La version est passée à **0.7.0** (`package.json`). L'entrée est en tête de `CHANGELOG.md`, la note technique dans `CLAUDE.md` (lot 2, juste avant « Demandes du 13/12 ») et les crédits dans `docs/CREDITS.md`.
- `npx tsc --noEmit`, `npm test` (22 fichiers, 105 tests) et `npm run build` passent.
- Rien n'a été poussé sur GitHub : l'accès en écriture n'était pas disponible. Tout est dans le paquet.
- Les rendus ont été faits avec Playwright et SwiftShader (rendu logiciel, sans GPU). Ils montrent l'aspect, mais **pas les performances**.

## Fait

### Mission A : parcours

Il y a 11 nouveaux parcours, soit 21 au total. Tous ont été tracés puis vérifiés sur la photo aérienne, avec un rendu 3D.

| id | nom | km | D+ | type |
|---|---|---|---|---|
| arcachon | Arcachon | 10,8 | 100 | aller simple, plat |
| saint-emilion | Saint-Émilion | 17,3 | 145 | boucle, vignes |
| lacanau | Lacanau | 40,5 | 90 | aller simple, pins |
| medoc | Médoc | 58,6 | 235 | boucle, vignes |
| loire | Loire | 28,3 | 280 | boucle |
| alsace | Alsace | 17,6 | 260 | aller simple, vignes |
| luberon | Luberon | 24,1 | 465 | boucle, col modéré |
| cote-basque | Côte basque | 12,8 | 235 | aller simple |
| camargue | Camargue, des Saintes-Maries aux étangs | 16,2 | 16 | aller simple, plat |
| dordogne | Vallée de la Dordogne | 18,4 | 180 | boucle |
| piste-arcachon | Piste cyclable de La Brède à Arcachon | 83,7 | 213 | aller simple, voie verte, sans voitures |

- **Piste** : demandée par l'utilisateur, qui la voulait de « Saint-Selve à Arcachon ».
  - Les itinéraires cyclables BD TOPO partent de La Brède, à 4 km du centre de Saint-Selve.
  - Le tracé suit : Scandibérique → Hostens → voie verte Mios–Bazas → Biganos → Vélodyssée → La Teste → Arcachon. Cela fait 77,5 km de piste et 6 km de rues.
  - Le relief brut contenait un point sans donnée (−99 999) : il est interpolé (`trous_altitude`).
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

## Décisions

- **Moteur** : on garde Three.js (r187). Rien ne justifiait de changer : tout a été obtenu par des shaders (`onBeforeCompile`) et de la géométrie générée.
- **Textures PBR** : versionnées dans `public/pbr/` (environ 6 Mo en WebP) au lieu d'être téléchargées au déploiement. Le site marche même si Poly Haven ne répond pas.
- **Véhicules** : `MeshPhysicalMaterial` avec clearcoat pour les reflets demandés (« reflets sur la carrosserie quand elle brille »). Il est réservé aux qualités moyenne et haute ; la qualité basse garde `MeshStandardMaterial`.
- **Piste** : pas de circulation sur un parcours `piste`, route étroite hors bourgs.
- **Arbres** : les tronçons de végétation détaillée (≈ 600 m) sont masqués au-delà de 0,6 × la distance de vue. Les silhouettes lointaines prennent le relais jusqu'à 1,0 × la distance de vue.
- **Pas de post-traitement** (bloom, étalonnage) : le coût sur l'A13 n'est pas mesurable ici.
- **Commits** : attribution « Claude », sans identifiant de modèle (règle du projet).

## Non vérifié

- **Rien n'a été testé sur l'iPad 9 / Bluefy.**
  - Les i/s en qualité moyenne sont inconnus.
  - Mesures SwiftShader, avec la passe d'ombres (renderer.info) : environ 3,2 à 3,4 millions de triangles par image sur Graves et sur la piste, 120 à 340 appels de rendu. C'est du même ordre qu'avant le relais : Médoc mesurait 4,6 millions avant les nouveaux arbres.
  - Si c'est trop lourd :
    - réduire `q.trees` ;
    - réduire les touffes du pin maritime (`needleTuft` × 9) ;
    - couper le clearcoat.
- **Chargement des textures** : sept fichiers WebP en plus au démarrage (route, murs), environ 6 Mo. Temps de chargement dans Bluefy inconnu.
- **Mémoire** :
  - la piste fait 83,7 km, avec un masque de 4096 px et environ 2 200 maillages instanciés d'arbres ;
  - l'iPad a 3 Go de RAM.
- **Clearcoat des véhicules** sur le GPU de l'A13 : coût et rendu à vérifier.
- **Gros plan des véhicules** : de petits crénelages restent sur le bord des passages de roue. Ils ne se voient qu'à moins de 2 m.
- **Lacanau et la piste** : vérifiés en rendu avec forêt dense après la correction de densité. Le Médoc reste majoritairement en vignes, ce qui est normal.
- **Profil « Mon cycliste »** : choix des lunettes vérifié en rendu, pas sur l'appareil.

## Pas fini

- **Post-traitement** (bloom léger, étalonnage) : pas commencé.
- **Véhicules** :
  - pas de conducteur ni d'intérieur ;
  - pas de camion ni de tracteur ;
  - vitres sans transparence.
- **Arbres** :
  - pas d'imposteurs (cartes) pour les lointains ;
  - les buissons et le sapin d'origine n'ont pas été retouchés.
- **Piste La Brède – Arcachon** : départ à La Brède. Si l'utilisateur veut partir du centre de Saint-Selve, il faut ajouter dans `outils/parcours/piste-arcachon.json` un point de départ avec `completer_depart`, à écrire sur le modèle de `completer_arrivee` dans `trace_cyclable.py`, puis relancer les deux outils.
- **Saint-Émilion, Médoc, Graves** : à reconstruire seulement si on change l'outil. Les vignes sont déjà au format 0.6.21.

## Pour intégrer

```bash
# Dans le dépôt principal (à jour de origin/main = 9d8e8dc) :
git fetch /chemin/riderbike-relais.bundle relais:relais
git log --oneline main..relais          # 8 commits « Relais 0.7.0 … »
git checkout main
git merge --ff-only relais               # main n'a pas bougé depuis 9d8e8dc ; sinon `git merge relais`
npx tsc --noEmit && npm test && npm run build
git push origin main                     # déploiement GitHub Pages
gh api repos/Supaklemhub/RiderBike/actions/runs?per_page=3
```

- **Cache des parcours** : `outils/parcours/.cache/` n'est pas versionné. Les nouvelles altitudes et réponses WFS sont dans le zip de relais si besoin de reconstruire.
- **Rendus avant / après** : dans le zip (`rendus/`).

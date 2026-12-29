import { SNOW_Y } from './snow';
// RiderBike — chaussée réaliste et abîmée (0.7.0), textures PBR CC0 (voir pbr.ts).
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La texture calculée (`asphaltTexture` de world.ts : traces de roues, lignes) reste la carte de
// base ; ce shader y ajoute, en coordonnées métriques (u × largeur, v × 12 m) :
// - le grain photo de l'asphalte (fissures comprises), ou de l'enduit gravillonné sur les petites
//   routes (aNarrow), avec cartes de normales et de rugosité ;
// - des nids-de-poule (plus nombreux sur les petites routes et les tronçons usés), bord en relief ;
// - des bords effrités qui mordent sur la terre, des gravillons projetés le long des rives ;
// - un marquage usé par endroits, des reprises de goudron, des taches d'humidité, de la terre aux
//   entrées de champs (hors bourg : aTown) ;
// - mouillé (rugosité de l'ambiance < 0,9) : route brillante, flaques (trous, ornières, creux,
//   rives) avec ronds de pluie animés (`time`).

import * as THREE from 'three';
import type { PbrSet } from './pbr';
import { noiseTexture } from './noisetex';

export interface RoadSets {
  asphalte: PbrSet;
  gravillon: PbrSet;
  terre: PbrSet;
}

/** Tuile des photos (m). */
const TILE_ASPH = 2.6;
const TILE_GRAV = 1.8;
const TILE_DIRT = 2.2;

export function roadPbr(mat: THREE.MeshStandardMaterial, s: RoadSets, time: { value: number } = { value: 0 }, chalk = 0): void {
  mat.normalMap = s.asphalte.n;
  mat.normalMap.repeat.set(6.5 / TILE_ASPH, 12 / TILE_ASPH);
  mat.normalScale.set(0.9, 0.9);
  mat.roughnessMap = s.asphalte.r;
  mat.roughnessMap.repeat.set(6.5 / TILE_ASPH, 12 / TILE_ASPH);
  const uniforms = {
    uAsC: { value: s.asphalte.c },
    uAsM: { value: s.asphalte.mean },
    uGrC: { value: s.gravillon.c },
    uGrN: { value: s.gravillon.n },
    uGrR: { value: s.gravillon.r },
    uGrM: { value: s.gravillon.mean },
    uDiC: { value: s.terre.c },
    uDiM: { value: s.terre.mean },
    uTime: time,
    uChalk: { value: chalk },
    uRdNz: { value: noiseTexture() },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.uniforms.uSnowY = SNOW_Y;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aNarrow;\nattribute float aTown;\nattribute float aCobble;\nattribute float aOver;\nvarying float vRdY;\nvarying float vNarrow;\nvarying float vTown;\nvarying float vCobble;\nvarying float vOver;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNarrow = aNarrow;\nvTown = aTown;\nvCobble = aCobble;\nvOver = aOver;\nvRdY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
                uniform float uChalk;
varying float vNarrow;
        varying float vTown;
        varying float vOver;
        varying float vCobble;
        uniform sampler2D uAsC; uniform vec3 uAsM;
        uniform sampler2D uGrC; uniform sampler2D uGrN; uniform sampler2D uGrR; uniform vec3 uGrM;
        uniform sampler2D uDiC; uniform vec3 uDiM;
        uniform float uTime;
        uniform float uSnowY;
        varying float vRdY;
        float rdH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        // 0.23.88 : sans sinus (à des kilomètres du départ, sin() de grands nombres aplatissait le grain
        // du bord calcaire en bande beige unie).
        float rdG(vec2 c) { vec3 p3 = fract(vec3(mod(c, 1024.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float rdN(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rdG(i), rdG(i + vec2(1.0, 0.0)), f.x), mix(rdG(i + vec2(0.0, 1.0)), rdG(i + 1.0), f.x), f.y);
        }
        // 0.22.37 : bruits de basse fréquence lus dans la texture partagée (noisetex.ts).
        uniform sampler2D uRdNz;
        #define RDT(p) texture2D(uRdNz, (p) * 0.03125)
        #define RDG(p, s) textureGrad(uRdNz, (p) * 0.03125, rdGx * (s), rdGy * (s))`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // ---- chaussée abîmée (road.ts) ----
        float rdHw = 3.25 - vNarrow * 0.95;
        vec2 rdM = vec2(vMapUv.x * 2.0 * rdHw, vMapUv.y * 12.0);
        // Dérivées prises hors des conditions : une lecture de texture dans une branche qui varie
        // d'un pixel à l'autre a un niveau de mipmap indéfini (points parasites sur le GPU Apple).
        vec2 rdDx = dFdx(rdM), rdDy = dFdy(rdM), rdUx = dFdx(vMapUv), rdUy = dFdy(vMapUv);
        vec2 rdGx = rdDx * 0.03125, rdGy = rdDy * 0.03125;
        #define RDX(t, s) textureGrad(t, rdM * (s), rdDx * (s), rdDy * (s))
        float rdEx = min(vMapUv.x, 1.0 - vMapUv.x) * 2.0 * rdHw;
        float rdSide = step(0.5, vMapUv.x);
        // Deux sens superposés : ni bords effrités, ni terre, ni lignes (0.23.11).
        float rdRural = (1.0 - vTown) * (1.0 - step(0.5, vOver));
        // Usure du tronçon (lente, le long de la route) : petites routes plus abîmées.
        float rdWear = clamp(rdN(vec2(rdM.y / 260.0, 3.7)) * 1.3 - 0.25 + vNarrow * 0.45, 0.0, 1.0) * mix(0.35, 1.0, rdRural);
        // Marquage usé : effacé par plaques sur les tronçons usés (remplacé par l'asphalte voisin).
        float rdLine = step(0.45, sampledDiffuseColor.g) * step(0.6, sampledDiffuseColor.r);
        // Petite route et rue de lotissement (0.8.47) : pas de marquage du tout.
        // Par position (lignes à 0,035–0,055, 0,945–0,965 et 0,4925–0,5075 de la largeur) : les
        // pixels anticrénelés du bord des lignes restaient sinon en pointillé.
        float rdLx = vMapUv.x;
        float rdOnL = step(0.026, rdLx) * step(rdLx, 0.064) + step(0.936, rdLx) * step(rdLx, 0.974) + step(0.484, rdLx) * step(rdLx, 0.516);
        if ((vNarrow > 0.5 || vOver > 0.5) && rdOnL > 0.5) {
          vec4 alt = textureGrad(map, vMapUv + vec2(vMapUv.x < 0.5 ? 0.2 : -0.2, 0.0), rdUx, rdUy);
          diffuseColor.rgb *= alt.rgb / max(sampledDiffuseColor.rgb, vec3(0.02));
          rdLine = 0.0;
        }
        if (rdLine > 0.5 && rdN(rdM * vec2(1.7, 0.35)) < rdWear * 0.75 - 0.05) {
          vec4 alt = textureGrad(map, vMapUv + vec2(vMapUv.x < 0.5 ? 0.06 : -0.06, 0.0), rdUx, rdUy);
          diffuseColor.rgb *= alt.rgb / max(sampledDiffuseColor.rgb, vec3(0.02));
          rdLine = 0.0;
        }
        // Grain photo : asphalte ou enduit gravillonné.
        // Deux échelles décalées et mélangées au bruit : plus de fissures qui se répètent.
        float rdMix = smoothstep(0.3, 0.7, RDT(rdM * 0.21 + 4.0).r);
        vec3 rdAs = mix(texture2D(uAsC, rdM / ${TILE_ASPH.toFixed(2)}).rgb, texture2D(uAsC, rdM.yx / 4.7 + vec2(0.37, 0.61)).rgb, rdMix) / uAsM;
        rdAs = mix(vec3(1.0), rdAs, 0.85);
        // 0.22.8 : textures du gravillonné lues seulement là où il sert (route étroite hors bourg).
        float rdGk = clamp(vNarrow * 1.2, 0.0, 1.0) * rdRural;
        vec3 rdPh = rdGk > 0.0 ? mix(rdAs, RDX(uGrC, ${(1 / TILE_GRAV).toFixed(4)}).rgb / uGrM, rdGk) : rdAs;
        diffuseColor.rgb *= mix(rdPh, vec3(1.0), rdLine * 0.75) * mix(vec3(1.05, 1.0, 0.92), vec3(1.0), rdLine);
        // Joints de goudron (pontage des fissures) : traits noirs sinueux, par endroits.
        // 0.23.112 : joints étirés le long de la route et plus discrets (ils dessinaient des boucles noires).
        float rdTar = (1.0 - smoothstep(0.0, 0.014, abs(RDT(rdM * vec2(0.9, 0.09) + 7.0).g - 0.5))) * smoothstep(0.5, 0.72, RDT(rdM * 0.05 + 2.0).b) * (1.0 - rdLine);
        diffuseColor.rgb *= 1.0 - rdTar * 0.36;
        // Reprises de goudron (plus sombres, bords nets) et variation lente de teinte.
        float rdAlong = rdM.y;
        float rdCell = floor(rdAlong / 23.0);
        float h1 = rdH(vec2(rdCell, 1.3)); float h2 = rdH(vec2(rdCell, 7.1)); float h3 = rdH(vec2(rdCell, 4.9));
        float rdA = rdAlong - rdCell * 23.0;
        float rdA0 = h2 * 9.0;
        float rdInA = smoothstep(rdA0, rdA0 + 0.05, rdA) * (1.0 - smoothstep(rdA0 + 3.0 + h3 * 10.0, rdA0 + 3.05 + h3 * 10.0, rdA));
        float rdX0 = h3 < 0.5 ? 0.06 : 0.5;
        float rdInX = smoothstep(rdX0, rdX0 + 0.004, vMapUv.x) * (1.0 - smoothstep(rdX0 + 0.44, rdX0 + 0.444, vMapUv.x));
        float rdPatch = step(0.62 - rdWear * 0.2, h1) * rdInA * rdInX * (1.0 - rdLine);
        float rdSlow = 0.5 + 0.5 * sin(rdAlong * 0.045 + sin(rdAlong * 0.011) * 3.0);
        diffuseColor.rgb *= mix(0.94 + 0.1 * rdSlow, 1.0, rdLine) * mix(1.0, 0.82, rdPatch);
        // Nids-de-poule : cellules de 3 × 5 m, rares en bourg, nombreux sur les tronçons usés.
        vec2 rdC = floor(rdM / vec2(3.0, 5.0));
        float rdP = rdH(rdC + 0.37);
        float rdPot = 0.0; float rdRim = 0.0; vec2 rdDir = vec2(0.0);
        if (rdP < 0.01 + rdWear * 0.12) {
          vec2 ctr = (rdC + vec2(0.15 + 0.7 * rdH(rdC + 2.1), 0.2 + 0.6 * rdH(rdC + 5.3))) * vec2(3.0, 5.0);
          float r = 0.13 + 0.27 * rdH(rdC + 8.8);
          vec2 dv = (rdM - ctr) * vec2(1.0, 0.75);
          float d = length(dv) + (rdN(rdM * 5.0) - 0.5) * 0.16 * (1.0 + r);
          rdPot = 1.0 - smoothstep(r - 0.04, r, d);
          rdRim = (1.0 - smoothstep(r, r + 0.1, d)) * (1.0 - rdPot);
          rdDir = dv / max(length(dv), 1e-3);
          vec3 grit = RDX(uGrC, 1.1111).rgb / uGrM;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * grit * vec3(0.74, 0.69, 0.62), rdPot);
          diffuseColor.rgb *= 1.0 + rdRim * 0.25;
        }
        // Bords effrités : l'asphalte s'arrête sur une ligne déchiquetée, terre et herbe rase dessous.
        // 0.13.26 : cassure moins large (bande sombre trop marquée en montagne), terre plus claire.
        // 0.22.5 : bruits des rives calculés seulement à moins de 0,95 m du bord (cassure ≤ 0,45 m,
        // gravillons 0,35 m au-delà) : plus de 4 bruits par pixel au milieu de la chaussée.
        float rdBite = 0.0;
        float rdEdge = 0.0;
        float rdCk = 0.0;
        if (rdEx < 0.95 && rdRural > 0.0) {
          rdBite = min(0.45, (0.04 + (0.1 + vNarrow * 0.18) * textureGrad(uRdNz, vec2(rdM.y * 0.55, rdSide * 17.0) * 0.03125, vec2(rdGx.y * 0.55, 0.0), vec2(rdGy.y * 0.55, 0.0)).g + 0.16 * smoothstep(0.75, 0.95, textureGrad(uRdNz, vec2(rdM.y * 2.3, rdSide * 5.0 + 3.0) * 0.03125, vec2(rdGx.y * 2.3, 0.0), vec2(rdGy.y * 2.3, 0.0)).b)) * (0.6 + 0.6 * rdWear)) * rdRural;
          // 0.23.78 : petites routes des Graves (photo) : rives très déchiquetées sur calcaire clair.
          rdCk = uChalk * step(0.5, vNarrow) * step(0.98, rdRural);
          if (rdCk > 0.0) rdBite = 0.14 + 0.3 * smoothstep(0.3, 0.75, rdN(vec2(rdM.y * 0.21, rdSide * 31.0))) + 0.15 * smoothstep(0.55, 0.62, rdN(vec2(rdM.y * 1.3, rdSide * 11.0 + 5.0))) + 0.07 * rdN(vec2(rdM.y * 4.0, rdSide * 7.0));
          rdEdge = 1.0 - smoothstep(rdBite - 0.03, rdBite + 0.03, rdEx + (rdN(rdM * 9.0) - 0.5) * 0.08);
        }
        // Terre sombre et peu saturée (la photo, divisée par sa moyenne, virait au lilas, 0.7.1).
        // 0.22.8 : terre lue à la demande (cassure, boue, pavés), une fois au plus.
        vec3 rdDirt = vec3(0.23, 0.2, 0.155);
        bool rdDF = false;
        #define RD_DIRT if (!rdDF) { vec3 rdDt = RDX(uDiC, ${(1 / TILE_DIRT).toFixed(4)}).rgb / uDiM; rdDirt = mix(vec3(dot(rdDt, vec3(0.333))), rdDt, 0.35) * vec3(0.23, 0.2, 0.155); rdDF = true; }
        if (rdEdge > 0.0) {
          RD_DIRT
          if (rdCk > 0.0) {
            float peb = rdN(rdM * 28.0);
            float fine = 1.0 - smoothstep(0.015, 0.05, length(rdDx) + length(rdDy));
            float stones = rdN(mat2(0.8, -0.6, 0.6, 0.8) * rdM * 17.0 + 1.6 * vec2(rdN(rdM * 9.0), rdN(rdM * 8.0 + 3.0)));
            float near = 1.0 - smoothstep(0.03, 0.12, length(rdDx) + length(rdDy));
            vec3 chalk = vec3(0.4, 0.34, 0.23) * (0.7 + 0.55 * rdN(rdM * vec2(2.0, 0.7)) + 0.2 * rdN(rdM * 8.0)) * (1.0 + (peb - 0.5) * 0.9 * fine) * mix(1.0, 1.0 - 0.5 * (1.0 - smoothstep(0.2, 0.3, stones)) + 0.36 * smoothstep(0.72, 0.8, stones), near);
            // Cailloux sombres et traînées de boue dans le calcaire.
            chalk *= 1.0 - 0.45 * smoothstep(0.68, 0.82, rdN(rdM * 14.0 + 3.0)) * fine - 0.22 * smoothstep(0.5, 0.8, rdN(rdM * vec2(1.1, 0.25) + 9.0));
            // Bord extérieur irrégulier : le calcaire se mêle au gravier gris du bas-côté.
            float outer = 1.0 - smoothstep(0.02, 0.06, rdEx - 0.34 * smoothstep(0.35, 0.75, rdN(rdM * vec2(3.0, 0.9) + 17.0)));
            chalk = mix(chalk, vec3(0.2, 0.18, 0.13) * (0.7 + 0.6 * peb), outer);
            diffuseColor.rgb = mix(diffuseColor.rgb, chalk, rdEdge);
          } else diffuseColor.rgb = mix(diffuseColor.rgb, rdDirt, rdEdge);
        }
        // Gravillons projetés le long des rives.
        // Grains fins (bruit, pas de cases visibles), dans les 35 cm au-delà de la cassure.
        float rdGrv = 0.0;
        if (rdEx < 0.95 && rdRural > 0.0) rdGrv = smoothstep(0.78, 0.9, rdN(rdM * 55.0)) * (1.0 - smoothstep(0.0, 0.35, rdEx - rdBite)) * rdRural * (1.0 - rdEdge);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.28, 0.25), rdGrv * 0.5);
        // Terre aux entrées de champs (traînées depuis un bord, tous les ~140 m selon un tirage).
        float rdFc = floor(rdAlong / 140.0);
        float rdFh = rdH(vec2(rdFc, 9.4));
        float rdMud = 0.0;
        if (rdFh < 0.4 * rdRural) {
          float y0 = rdFc * 140.0 + 20.0 + rdH(vec2(rdFc, 2.2)) * 100.0;
          float sideF = step(0.5, rdH(vec2(rdFc, 6.6)));
          float ex = sideF > 0.5 ? (1.0 - vMapUv.x) * 2.0 * rdHw : vMapUv.x * 2.0 * rdHw;
          float len = 5.0 + rdH(vec2(rdFc, 3.1)) * 6.0;
          float along = abs(rdAlong - y0) / len;
          float reach = (1.0 - along * along) * (1.2 + 1.6 * rdH(vec2(rdFc, 1.9)));
          rdMud = clamp((reach - ex) * 1.5, 0.0, 1.0) * step(along, 1.0) * smoothstep(0.25, 0.65, rdN(rdM * vec2(2.5, 1.2)));
          if (rdMud > 0.0) {
            RD_DIRT
            diffuseColor.rgb = mix(diffuseColor.rgb, rdDirt * 1.25, rdMud * 0.85);
          }
        }
        // Taches d'humidité près des bords (ombre des arbres, ruissellement).
        float rdStain = 0.0;
        if (rdEx < 2.2 && rdRural > 0.0) rdStain = smoothstep(0.55, 0.85, RDG(rdM * 0.18 + 11.0, 0.18).a) * (1.0 - smoothstep(0.3, 2.2, rdEx)) * rdRural;
        diffuseColor.rgb *= 1.0 - rdStain * 0.22;
        // Mouillé : l'ambiance baisse la rugosité (0,93 sec, 0,28 sous la pluie).
        float rdWet = clamp((0.9 - roughness) / 0.55, 0.0, 1.0);
        // Flaques : nids-de-poule, ornières, taches d'humidité, creux larges et eau le long des rives
        // (0.22.5 : rien à calculer sur route sèche).
        float rdPuddle = 0.0;
        float rdLow = 0.0;
        if (rdWet > 0.0 || vCobble > 1.2) rdLow = smoothstep(0.66, 0.8, RDG(rdM * vec2(0.32, 0.09) + 4.0, vec2(0.32, 0.09)).r);
        if (rdWet > 0.0) {
          float rdTrack = 0.0;
          { float u = vMapUv.x; for (int k = 0; k < 4; k++) { float t = k == 0 ? 0.2 : k == 1 ? 0.36 : k == 2 ? 0.64 : 0.8; rdTrack += exp(-pow((u - t) * 26.0, 2.0)); } }
          float rdRiv = smoothstep(0.55, 0.75, rdN(rdM * vec2(1.4, 0.3) + 21.0)) * (1.0 - smoothstep(0.15, 0.9, rdEx - rdBite)) * (1.0 - rdEdge);
          rdPuddle = rdWet * clamp(rdPot + rdStain * 0.6 + smoothstep(0.62, 0.8, rdN(rdM * vec2(0.6, 0.12))) * rdTrack * 0.8 + rdLow * 0.9 + rdRiv, 0.0, 1.0);
          rdPuddle = smoothstep(0.25, 0.6, rdPuddle) * rdWet;
        }
        // La terre et les gravillons des bords foncent davantage une fois trempés (sinon bande claire
        // déchiquetée autour d'une chaussée très sombre).
        diffuseColor.rgb *= (1.0 - rdWet * 0.34 - rdPuddle * 0.3) * (1.0 - rdWet * 0.5 * max(max(rdEdge, rdMud), rdGrv));
        // Ronds de pluie dans les flaques (cellules de 33 cm, un impact par cellule et par période).
        vec2 rdRip = vec2(0.0);
        if (rdPuddle > 0.01) {
          vec2 q = rdM * 3.0;
          vec2 cq = floor(q);
          float ph = fract(uTime * 0.85 + rdH(cq));
          vec2 o = q - cq - 0.5 - (vec2(rdH(cq + 1.3), rdH(cq + 2.7)) - 0.5) * 0.5;
          float d = length(o);
          float ring = sin((d - ph * 0.45) * 70.0) * exp(-pow((d - ph * 0.45) * 14.0, 2.0)) * (1.0 - ph);
          rdRip = normalize(o + 1e-4) * ring * rdPuddle;
        }
        // ---- pavés du Nord (0.15.0) : rangées de 16 cm en travers, pavés de 12–20 cm décalés,
        // bombés, joints de terre et d'herbe, bande de terre au milieu par endroits ----
        vec2 cbDir = vec2(0.0);
        float dtOn = smoothstep(1.2, 1.8, vCobble);
        float cbOn = smoothstep(0.2, 0.8, vCobble) * (1.0 - dtOn);
        if (cbOn > 0.0) {
          float row = floor(rdM.y / 0.16);
          float fy = fract(rdM.y / 0.16);
          float off = rdH(vec2(row, 3.1)) * 0.2;
          float wx = 0.12 + 0.08 * rdH(vec2(row, 7.7));
          float colx = floor((rdM.x + off) / wx);
          float fx = fract((rdM.x + off) / wx);
          vec2 cid = vec2(colx, row);
          float hb = rdH(cid);
          // Pavé arrondi et irrégulier : distance à une super-ellipse déformée par pavé.
          vec2 pc = vec2((fx - 0.5) * wx, (fy - 0.5) * 0.16);
          vec2 hs = vec2(wx, 0.16) * 0.5 * (0.88 + 0.1 * vec2(rdH(cid + 1.7), rdH(cid + 2.9)));
          pc += (vec2(rdN(rdM * 22.0), rdN(rdM * 22.0 + 5.0)) - 0.5) * 0.025;
          vec2 q = abs(pc) / hs;
          float sq = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 1.0 / 3.0);
          float jo = (1.0 - sq) * min(hs.x, hs.y);
          float joint = 1.0 - smoothstep(0.0, 0.012, jo);
          // Grès gris-bleu sombre, quelques roux, usé et poli au milieu des traces de roues.
          vec3 st = mix(vec3(0.11, 0.11, 0.12), vec3(0.15, 0.11, 0.08), step(0.8, hb)) * (0.55 + 0.9 * rdH(cid + 4.4));
          st *= 0.8 + 0.4 * rdN(rdM * 16.0);
          float crown = smoothstep(0.0, 0.045, jo);
          vec3 jc = mix(vec3(0.035, 0.028, 0.02), vec3(0.045, 0.055, 0.025), smoothstep(0.6, 0.85, rdN(rdM * 3.0)) * rdRural * 0.6);
          vec3 cb = mix(st * (0.55 + 0.45 * crown), jc, joint);
          // Terre et boue au centre de la chaussée (partie la plus abîmée).
          float mid = (1.0 - smoothstep(0.25, 0.7, abs(vMapUv.x - 0.5) * 2.0 * rdHw)) * smoothstep(0.5, 0.75, rdN(vec2(rdM.y / 30.0, 9.0)));
          RD_DIRT
          cb = mix(cb, rdDirt * 0.7, mid * 0.7 * smoothstep(0.3, 0.7, rdN(rdM * 2.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, cb, cbOn * (1.0 - rdEdge));
          // Normale : chaque pavé bombé (pente vers ses bords).
          cbDir = clamp(pc / hs, -1.0, 1.0) * (1.0 - crown * 0.5) * cbOn;
          rdLine = mix(rdLine, 0.0, cbOn);
        }
        // ---- chemin de terre et de gravier (0.21.0, parcours gravel ; aCobble = 2) : deux bandes
        // roulées claires et compactées, bande centrale de gravier lâche et d'herbe, ornières,
        // cailloux épars ; plus d'asphalte ni de marquage ----
        if (dtOn > 0.0) {
          float u = vMapUv.x;
          float trk = 0.0;
          for (int k = 0; k < 2; k++) { float t = k == 0 ? 0.3 : 0.7; trk += exp(-pow((u - t + (rdN(vec2(rdM.y * 0.08, float(k) * 3.0)) - 0.5) * 0.06) * 7.5, 2.0)); }
          trk = clamp(trk, 0.0, 1.0);
          vec3 gv = RDX(uGrC, 1.1111).rgb / uGrM;
          vec3 dtc = RDX(uDiC, ${(1 / TILE_DIRT).toFixed(4)}).rgb / uDiM;
          // Couleurs en linéaire. Terre = photo PBR (grain réel) teintée ; bandes roulées : gravier
          // compacté plus clair ; ornière sombre au milieu de chaque bande (0.21.0).
          vec3 soil = dtc * vec3(0.2, 0.155, 0.1) * (0.82 + 0.36 * rdN(rdM * vec2(0.4, 0.07) + 2.0));
          vec3 grit = gv * vec3(0.24, 0.195, 0.135);
          vec3 dc = mix(soil, grit, 0.15 + 0.35 * trk);
          float rut = 0.0;
          for (int k = 0; k < 2; k++) { float t = k == 0 ? 0.3 : 0.7; rut += exp(-pow((u - t + (rdN(vec2(rdM.y * 0.08, float(k) * 3.0)) - 0.5) * 0.06) * 28.0, 2.0)); }
          dc *= 1.0 - 0.22 * clamp(rut, 0.0, 1.0) * (0.6 + 0.4 * rdN(rdM * vec2(1.0, 0.2)));
          float stone = smoothstep(0.76, 0.9, rdN(rdM * 16.0)) * (1.0 - trk * 0.6);
          dc = mix(dc, vec3(0.32, 0.3, 0.26) * (0.6 + 0.6 * rdH(floor(rdM * 16.0))), stone * 0.8);
          float pebble = smoothstep(0.8, 0.9, rdN(rdM * 42.0 + 3.0));
          dc = mix(dc, vec3(0.28, 0.26, 0.22), pebble * 0.5);
          // Herbe : bande centrale par endroits ; bords irréguliers qui mangent le chemin.
          float midG = (1.0 - smoothstep(0.03, 0.14, abs(u - 0.5) + (rdN(rdM * vec2(2.0, 0.6)) - 0.5) * 0.05)) * smoothstep(0.35, 0.65, rdN(vec2(rdM.y / 25.0, 4.0)));
          midG *= smoothstep(0.25, 0.75, 0.6 * rdN(rdM * 1.5 + 1.0) + 0.4 * rdN(rdM * 5.0 + 7.0) + 0.2);
          float edgeG = smoothstep(0.33, 0.47, abs(u - 0.5) + (rdN(rdM * vec2(1.4, 0.45) + 9.0) - 0.5) * 0.14 + (rdN(rdM * 6.0) - 0.5) * 0.04);
          float grass = clamp(max(midG, edgeG), 0.0, 1.0);
          // 0.22.29 : herbe en touffes et brins (la bande centrale faisait une tache sombre floue).
          float blade = rdN(rdM * vec2(34.0, 9.0)) * 0.6 + rdN(rdM * vec2(11.0, 3.5) + 5.0) * 0.4;
          grass *= mix(1.0, smoothstep(0.28, 0.58, rdN(rdM * 7.0 + 2.0) * 0.7 + blade * 0.3), midG * (1.0 - edgeG));
          // Bande centrale : herbe rase et sèche, plus claire que l'herbe des bords (piétinée).
          vec3 gcol = mix(vec3(0.05, 0.075, 0.022), vec3(0.11, 0.15, 0.045), blade) * (0.8 + 0.4 * rdN(rdM * 2.2));
          vec3 gmid = mix(vec3(0.1, 0.12, 0.045), vec3(0.2, 0.22, 0.1), blade) * (0.85 + 0.3 * rdN(rdM * 2.2));
          gcol = mix(gcol, gmid, midG * (1.0 - edgeG));
          dc = mix(dc, gcol * mix(1.0, 0.8, edgeG), grass * mix(0.9, 0.7, midG * (1.0 - edgeG)));
          // Ornières et creux : plus sombres (eau sous la pluie, via rdLow et rdTrack).
          dc *= 1.0 - 0.18 * rdLow * trk;
          // 0.23.57 : en hiver au-dessus de la limite de neige, elle mord sur les bords du chemin.
          if (uSnowY < 1e8) {
            float sn = smoothstep(uSnowY - 20.0, uSnowY + 30.0, vRdY);
            float lip = smoothstep(0.3, 0.45, abs(u - 0.5) + (rdN(rdM * vec2(1.1, 0.5) + 21.0) - 0.5) * 0.2 + (rdN(rdM * 4.0) - 0.5) * 0.06);
            float patchS = smoothstep(0.62, 0.8, rdN(rdM * vec2(1.6, 0.7) + 33.0)) * (1.0 - trk);
            dc = mix(dc, vec3(0.56, 0.6, 0.66) * (0.9 + 0.2 * rdN(rdM * 3.0)), sn * max(lip, patchS * 0.8));
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, dc, dtOn);
          rdLine = mix(rdLine, 0.0, dtOn);
          rdPot *= 1.0 - dtOn;
          rdRim *= 1.0 - dtOn;
          cbDir += ((vec2(rdN(rdM * 6.0), rdN(rdM * 6.0 + 3.0)) - 0.5) * 0.5 * (1.0 - trk) + (vec2(rdN(rdM * 16.0 + 1.0), rdN(rdM * 16.0 + 5.0)) - 0.5) * 0.8 * stone) * dtOn;
        }
        // ---- fin chaussée ----`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = 0.93;
        {
          float ra = texture2D(roughnessMap, vRoughnessMapUv).g;
          float rgK = clamp(vNarrow * 1.2, 0.0, 1.0) * (1.0 - vTown);
          float rg = rgK > 0.0 ? RDX(uGrR, ${(1 / TILE_GRAV).toFixed(4)}).g : 0.0;
          roughnessFactor = mix(0.72 + 0.28 * ra, 0.8 + 0.2 * rg, rgK);
          roughnessFactor = mix(roughnessFactor, 0.95, max(rdEdge, rdMud));
          roughnessFactor = mix(roughnessFactor, 0.78, smoothstep(0.2, 0.8, vCobble));
          roughnessFactor = mix(roughnessFactor, 0.97, smoothstep(1.2, 1.8, vCobble));
          roughnessFactor = mix(roughnessFactor, 0.26, rdWet);
          roughnessFactor = mix(roughnessFactor, 0.03, rdPuddle);
        }`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
        // Mouillé : Fresnel du reflet calculé sur la normale lisse de la chaussée. Avec la normale
        // en relief, la limite entre route sombre (vue plongeante) et route brillante (vue rasante)
        // suivait le grain et dessinait une grande tache déchiquetée devant le cycliste.
        if (rdWet > 0.0) material.dfg = mix(material.dfg, texture2D(dfgLUT, vec2(material.roughness, saturate(dot(normalize(vNormal), geometryViewDir)))).rg, rdWet);`,
      )
      .replace(
        'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
        `float rdNk = clamp(vNarrow * 1.2, 0.0, 1.0) * (1.0 - vTown);
        vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz;
        if (rdNk > 0.0) mapN = mix(mapN, RDX(uGrN, ${(1 / TILE_GRAV).toFixed(4)}).xyz, rdNk);
        mapN = mapN * 2.0 - 1.0;
        mapN.xy *= 1.0 - rdLine * 0.6 - rdPuddle * 0.9;
        mapN.xy += rdRip * 0.6;
        // Bord du nid-de-poule : pente vers le centre ; fond un peu plus rugueux.
        mapN.xy -= rdDir * (rdRim * 0.9 - rdPot * 0.25) * (1.0 - rdPuddle);
        mapN.xy += cbDir * 0.85;`,
      );
  };
  mat.customProgramCacheKey = () => 'road-pbr24';
}

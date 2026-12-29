// RiderBike — façades variées (0.7.0) : fenêtres, portes, garages, volets, descentes d'eau et
// salissures dessinés dans le shader, d'après des réglages tirés au sort par bâtiment.
// Murs en textures PBR CC0 (enduit, pierre, moellon, brique : voir pbr.ts) quand elles sont chargées.
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Attributs par sommet des murs (city.ts, `buildBuildings`) :
// - uv : u en travées depuis le début du contour, v en étages depuis le point bas ;
// - aStyle (x : style hérité, y : v du haut du mur, z : réservé Bordeaux) ;
// - aFac (graine, largeur de fenêtre en m, hauteur de fenêtre en m, type de volets 0 aucun /
//   1 battants / 2 roulants / 3 industriel) ;
// - aFac2 (largeur de travée en m, hauteur d'étage en m, matériau 0 enduit / 1 pierre / 2 moellon /
//   3 brique, 4 colombages aux étages (sur enduit), 5 bardage de bois aux étages (rez-de-chaussée en
//   pierre), couleur des volets 0–7) ;
// - aStyle.z (hors Bordeaux) : 1 = colombages peints de la couleur des volets (Pays basque).

import * as THREE from 'three';
import type { PbrSet } from './pbr';
import { mulberry32 } from './noise';
import { pickWeighted, REGIONS, type RegionId, type RegionLook } from './regions';

export interface WallSets {
  enduit: PbrSet;
  pierre: PbrSet;
  moellon: PbrSet;
  brique: PbrSet;
}

/** Couleurs de volets (sRGB) : bleu charrette, vert, gris clair, rouge basque, blanc, brun, vert d'eau, lavande. */
export const SHUTTERS = [0x4a6f8a, 0x4f6b4a, 0xb9bcb8, 0x8a2f2a, 0xe8e6df, 0x6a4a35, 0x7fa39a, 0x8f8fb0];

/** Enduits d'accent (0.13.7) : quelques maisons d'une autre teinte dans les villages (sRGB). */
export const WALL_ACCENTS = [0xdcab64, 0xdc9f88, 0xaec4a4, 0xa8bacb, 0xe8cf80, 0xc98a62, 0xbdb8ad, 0xe2b0b0];

function toHsl(hex: number): [number, number, number] {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): number {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

/** Écart moyen entre canaux d'une palette (0 = gris ou blanc) : une palette de blancs garde peu d'accents. */
export function paletteSaturation(pal: number[]): number {
  const chroma = (c: number) => {
    const v = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    return (Math.max(...v) - Math.min(...v)) / 255;
  };
  return pal.reduce((t, c) => t + chroma(c), 0) / Math.max(1, pal.length);
}

/**
 * Couleur du mur d'un bâtiment (0.13.7, logique pure, testée) : teinte de la palette régionale,
 * jamais la même que le bâtiment précédent (souvent son voisin), légèrement décalée en teinte,
 * saturation et clarté ; quelques enduits d'accent hors ville (moins dans une région aux murs blancs).
 * `rnd` : tirages propres au bâtiment. Rend la couleur (sRGB) et l'indice choisi dans la palette.
 */
export function wallTint(pal: number[], prev: number, rnd: () => number, opts: { accent: boolean }): { hex: number; index: number } {
  let index = Math.floor(rnd() * pal.length) % pal.length;
  if (index === prev && pal.length > 1) index = (index + 1 + Math.floor(rnd() * (pal.length - 1))) % pal.length;
  let base = pal[index];
  const accentRate = paletteSaturation(pal) < 0.06 ? 0.06 : 0.28;
  if (opts.accent && rnd() < accentRate) {
    base = WALL_ACCENTS[Math.floor(rnd() * WALL_ACCENTS.length) % WALL_ACCENTS.length];
    index = -1;
  }
  const [h, s, l] = toHsl(base);
  const h2 = (h + (rnd() - 0.5) * 0.06 + 1) % 1;
  // Rouges de brique : saturation plafonnée (au-delà, façades vermillon).
  const s2 = Math.min(h < 0.06 || h > 0.95 ? 0.44 : 0.75, s * (0.55 + rnd() * 1.05) + (rnd() < 0.5 ? 0 : 0.04));
  const l2 = Math.max(0.5, Math.min(0.95, l + (rnd() - 0.6) * 0.2));
  return { hex: fromHsl(h2, s2, l2), index };
}

/** Réglages tirés au sort pour un bâtiment (logique pure, testée). */
export interface FacadeLook {
  bay: number;
  floor: number;
  winW: number;
  winH: number;
  shutter: 0 | 1 | 2 | 3;
  shutterColor: number;
  material: 0 | 1 | 2 | 3 | 4 | 5;
}

/** Réglages régionaux d'après le nom de région (« gironde » = Graves, inconnue = tempéré). */
export function facadeRegion(region: string): RegionLook {
  return REGIONS[region as RegionId] ?? (region === 'gironde' ? REGIONS.graves : REGIONS.tempere);
}

/**
 * Tire l'aspect d'une façade. `region` : identifiant de `REGIONS` (regions.ts) ; 'gironde' = Graves,
 * inconnu = tempéré (tout possible).
 */
export function facadeLook(seed: number, opts: { industrial: boolean; monument: boolean; brick: boolean; city: boolean; region: string }): FacadeLook {
  const r = mulberry32(Math.floor(seed * 1e6) + 17);
  if (opts.industrial) return { bay: 5 + r() * 3, floor: 4.5 + r() * 1.5, winW: 2.2 + r() * 1.2, winH: 0.9 + r() * 0.5, shutter: 3, shutterColor: 2, material: 0 };
  const bay = opts.city ? 3 + r() * 0.8 : 2.6 + r() * 1.9;
  const floor = 2.8 + r() * 0.55;
  // Plancher proportionnel à la travée : évite les grands murs percés de fenêtres minuscules.
  const winW = Math.max(bay * 0.34, Math.min(bay * 0.62, 0.75 + r() * 0.5));
  const winH = Math.max(floor * 0.44, Math.min(floor * 0.62, 1.05 + r() * 0.5));
  const R = facadeRegion(opts.region);
  let material: FacadeLook['material'];
  if (opts.monument) material = 1;
  else if (opts.brick) material = 3;
  else {
    material = pickWeighted(R.material.map((w, i) => [i as FacadeLook['material'], w]), r());
    // Colombages et bardages : maisons de village seulement (pas en ville).
    const t = r();
    if (!opts.city && t < R.timber) material = 4;
    else if (!opts.city && t < R.timber + R.boards) material = 5;
  }
  const pal = R.shutters;
  const shutter: FacadeLook['shutter'] = opts.monument ? 0 : opts.city ? (r() < 0.5 ? 2 : 1) : r() < 0.72 ? 1 : r() < 0.6 ? 2 : 0;
  return { bay, floor, winW, winH, shutter, shutterColor: pal[Math.floor(r() * pal.length)], material };
}

export function facadeMaterial(walls: WallSets | null, litTex: THREE.Texture, glow: THREE.Color, sky: THREE.Color = new THREE.Color(0.55, 0.62, 0.7)): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const white = new THREE.Vector3(1, 1, 1);
  const uniforms = {
    uLit: { value: litTex },
    uGlow: { value: glow },
    uSky: { value: sky },
    uW0: { value: walls?.enduit.c ?? null },
    uW1: { value: walls?.pierre.c ?? null },
    uW2: { value: walls?.moellon.c ?? null },
    uW3: { value: walls?.brique.c ?? null },
    uM0: { value: walls?.enduit.mean ?? white },
    uM1: { value: walls?.pierre.mean ?? white },
    uM2: { value: walls?.moellon.mean ?? white },
    uM3: { value: walls?.brique.mean ?? white },
  };
  const shut = SHUTTERS.map((h) => new THREE.Color(h)).map((c) => `vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)})`);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aStyle;\nattribute vec4 aFac;\nattribute vec4 aFac2;\nattribute vec4 aSeg;\nvarying vec3 vStyle;\nvarying vec4 vF;\nvarying vec4 vG;\nvarying vec2 vFUv;\nvarying vec4 vSg;\nvarying vec3 vWp;\nvarying vec3 vWn;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvStyle = aStyle;\nvF = aFac;\nvG = aFac2;\nvFUv = uv;\nvSg = aSeg;\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;\nvWn = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${walls ? '#define FC_RICH' : ''}
        uniform sampler2D uLit; uniform vec3 uGlow; uniform vec3 uSky;
        varying vec4 vSg; varying vec3 vWp; varying vec3 vWn;
        ${walls ? 'uniform sampler2D uW0; uniform sampler2D uW1; uniform sampler2D uW2; uniform sampler2D uW3;' : ''}
        uniform vec3 uM0; uniform vec3 uM1; uniform vec3 uM2; uniform vec3 uM3;
        varying vec3 vStyle; varying vec4 vF; varying vec4 vG; varying vec2 vFUv;
        float fcH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float fcN(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(fcH(i), fcH(i + vec2(1.0, 0.0)), f.x), mix(fcH(i + vec2(0.0, 1.0)), fcH(i + 1.0), f.x), f.y);
        }
        // Lames (volets, garages) sans scintillement au loin : le contraste s'efface quand une lame
        // devient plus fine qu'un pixel (0.8.13).
        float slat(float x, float w, float t) { return mix(step(t, fract(x)), 1.0 - t, smoothstep(0.3, 0.7, w)); }
        float box(vec2 p, vec2 lo, vec2 hi) { return step(lo.x, p.x) * step(p.x, hi.x) * step(lo.y, p.y) * step(p.y, hi.y); }
        vec3 shutCol(float k) {
          ${shut.map((c, i) => `if (k < ${i}.5) return ${c};`).join(' ')}
          return ${shut[0]};
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `float fcPaint = 0.0; // 1 : élément peint (fenêtre, volet, porte) : pas de teinte du mur
        vec3 fcCol = vec3(1.0);
        float fcGlass = 0.0;
        float fcRefl = 0.0; // reflet du ciel dans les vitres (ajouté comme lumière émise)
        float fcAO = 1.0;   // occlusion : pied du mur, sous le débord, angles rentrants
        {
          // Graine du bâtiment arrondie : l'interpolation d'une valeur constante n'est pas exacte sur
          // l'iPad, et le hachage amplifiait l'écart d'un pixel à l'autre (porte, volet ou vitre tirés
          // au pixel : façades mouchetées qui clignotent, capture du 15/12).
          float fcSd = floor(vF.x * 1000.0 + 0.5) * 0.001;
          float fcSw = floor(vG.w + 0.5);
          float fcSh = floor(vF.w + 0.5);
          vec2 cell = floor(vFUv);
          vec2 f = fract(vFUv);
          float bay = vG.x; float flo = vG.y;
          vec2 mw = vec2(vFUv.x * bay, vFUv.y * flo);
          // Taille d'un pixel sur le mur (m) : au-delà de quelques cm, les détails se fondent (0.8.13).
          // 0.23.82 : matériau + 8 = rez-de-chaussée commerçant (immeuble de ville).
          // 0.23.103 : + 16 = immeuble haut (nez de dalle, baies plus grandes, balcons une fois sur deux).
          float fcBlock = step(15.5, vG.z); float fcZ = vG.z - 16.0 * fcBlock;
          float fcShop = step(7.5, fcZ); float fcG = fcZ - 8.0 * fcShop;
          // Immeuble moderne (balcons, volets roulants) ou ancien (hautes fenêtres).
          float fcKb = fcH(vec2(fcSd * 5.9, 1.7));
          float fcMod = fcBlock * step(fcKb, 0.55);
          if (fcMod > 0.5) fcSh = 2.0;
          float fcBal = fcMod * step(mod(cell.x + floor(fcSd * 37.0), 2.0), 0.5);
          vec2 fcW = fwidth(mw);
          float fcFar = smoothstep(0.035, 0.11, max(fcW.x, fcW.y));
          // Colombages (4) et bardage (5) : seulement aux étages ; dessous, enduit ou pierre.
          float fcUp = step(1.0, vFUv.y);
          float fcTim = step(3.5, fcG) * step(fcG, 4.5) * fcUp;
          float fcBrd = step(4.5, fcG) * fcUp;
          float fcM = fcG > 4.5 ? 1.0 - fcUp : (fcG > 3.5 ? 0.0 : fcG);
          // Mur : photo CC0 ramenée à sa moyenne (la teinte vient de la couleur du bâtiment).
          vec3 wall = vec3(1.0);
          ${
            walls
              ? `// 0.22.47 : dérivées prises hors des conditions (matériau par bâtiment ; deux façades voisines
          // dans un même carré de pixels donnaient un mipmap indéfini sur le GPU de l'iPad).
          vec2 fcDx = dFdx(mw), fcDy = dFdy(mw);
          if (fcM < 0.5) wall = textureGrad(uW0, mw / 3.0, fcDx / 3.0, fcDy / 3.0).rgb / uM0;
          else if (fcM < 1.5) wall = textureGrad(uW1, mw / 2.4, fcDx / 2.4, fcDy / 2.4).rgb / uM1;
          else if (fcM < 2.5) wall = textureGrad(uW2, mw / 2.6, fcDx / 2.6, fcDy / 2.6).rgb / uM2;
          else wall = textureGrad(uW3, mw / 1.6, fcDx / 1.6, fcDy / 1.6).rgb / uM3;
          wall = mix(vec3(1.0), wall, fcM < 0.5 ? 0.7 : 0.9);`
              : 'wall = vec3(0.94 + 0.12 * fcN(mw * 1.7));'
          }
          // Salissures : bas des murs, coulures, taches lentes.
          float grime = (1.0 - smoothstep(0.0, 1.1, mw.y)) * 0.22 + smoothstep(0.55, 0.85, fcN(mw * vec2(0.6, 0.15) + fcSd * 9.0)) * 0.12;
          wall *= 1.0 - grime;
          #ifdef FC_RICH
          // 0.13.8 : vieillissement. Remontées d'humidité à bord ondulé (0,45–0,8 m), coulures sous
          // la toiture, patine lente par plaques.
          float fcTopM = (vStyle.y - vFUv.y) * flo;
          float damp = 1.0 - smoothstep(0.0, 0.14, mw.y - (0.42 + 0.38 * fcN(vec2(mw.x * 0.7, fcSd * 11.0))));
          float runs = smoothstep(0.5, 0.82, fcN(vec2(mw.x * 2.3, fcSd * 3.0))) * (1.0 - smoothstep(0.2, 2.8, fcTopM));
          float age = fcN(mw * 0.33 + fcSd * 7.0);
          wall *= (1.0 - 0.15 * damp) * (1.0 - 0.16 * runs * (0.55 + 0.45 * fcN(vec2(mw.x * 11.0, mw.y * 0.5)))) * (0.93 + 0.09 * age);
          wall = mix(wall, wall * vec3(0.9, 0.95, 0.86), damp * 0.55);
          // Occlusion : contact avec le sol, sous le débord du toit (maisons), angles rentrants.
          fcAO *= 0.6 + 0.4 * smoothstep(0.0, 0.55, mw.y);
          if (fcSh < 2.5) fcAO *= 0.7 + 0.3 * smoothstep(0.0, 0.75, fcTopM);
          float dS = vSg.x; float dE = vSg.y - vSg.x;
          if (vSg.z < 0.5) fcAO *= 0.68 + 0.32 * smoothstep(0.0, 1.0, dS);
          if (vSg.w < 0.5) fcAO *= 0.68 + 0.32 * smoothstep(0.0, 1.0, dE);
          #endif
          fcCol = wall;
          float lx = (f.x - 0.5) * bay;
          float ly = f.y * flo;
          float lyW = fwidth(mw.y);
          float pW = max(fwidth(mw.x), lyW); // taille d'un pixel sur le mur (m)
          #ifdef FC_RICH
          // Regard dans le repère du mur (x le long de u, y vertical, z sortant), dérivées hors de
          // toute condition.
          vec3 fcVl;
          {
            vec3 Vw = normalize(cameraPosition - vWp);
            vec3 Nw = normalize(vWn);
            vec3 Tw = normalize(vec3(-Nw.z, 0.0, Nw.x) + 1e-5);
            float tsg = dot(dFdx(vWp), Tw) * dFdx(mw.x) + dot(dFdy(vWp), Tw) * dFdy(mw.x) < 0.0 ? -1.0 : 1.0;
            fcVl = vec3(dot(Vw, Tw) * tsg, Vw.y, max(0.14, dot(Vw, Nw)));
          }
          #endif
          // Bois des colombages : sombre, ou couleur des volets un peu passée (Pays basque).
          vec3 fcBeam = vStyle.z > 0.5 ? shutCol(fcSw) * 0.78 : vec3(0.22, 0.14, 0.09);
          vec3 fcWood = vec3(0.4, 0.27, 0.16);
          if (fcTim > 0.5) {
            // Poteaux en bord de travée, sablières haute et basse, appui ; croix de Saint-André sous
            // les fenêtres (Alsace).
            float bw = 0.1;
            float px = f.x * bay;
            float d = min(px, bay - px);
            d = min(d, min(ly, flo - ly));
            float sillY = fcSh > 2.5 ? flo - vF.z - 0.5 : 0.95;
            d = min(d, abs(ly - sillY + 0.06));
            // Poteaux de part et d'autre de la fenêtre.
            float wx = vF.y * 0.5 + 0.16;
            d = min(d, abs(abs(lx) - wx));
            if (vStyle.z < 0.5) {
              // Croix de Saint-André sous la fenêtre (Alsace), écharpes dans les panneaux latéraux.
              if (ly < sillY - 0.06 && abs(lx) < wx) {
                float k = (sillY - 0.06) / (2.0 * wx);
                float u = lx + wx;
                d = min(d, abs(ly - k * u) / sqrt(1.0 + k * k));
                d = min(d, abs(ly - k * (2.0 * wx - u)) / sqrt(1.0 + k * k));
              }
              float pw = bay * 0.5 - wx;
              if (pw > 0.3 && abs(lx) > wx) {
                float u = bay * 0.5 - abs(lx);
                float k = flo / pw;
                d = min(d, abs(ly - k * u) / sqrt(1.0 + k * k));
              }
            }
            float on = 1.0 - smoothstep(bw - pW, bw + pW, d);
            fcCol = mix(fcCol, fcBeam * (0.9 + 0.2 * fcN(mw * vec2(0.5, 3.0))), on);
            fcPaint = on;
          } else if (fcBrd > 0.5) {
            // Planches verticales de 18 cm, teinte par planche, joints sombres, grisées vers le haut.
            float k = floor(mw.x / 0.18);
            float sh = 0.82 + 0.3 * fcH(vec2(k, fcSd * 31.0));
            float joint = slat(mw.x / 0.18, fwidth(mw.x) / 0.18, 0.08);
            fcCol = fcWood * sh * (0.75 + 0.25 * joint) * (0.92 + 0.12 * fcN(mw * vec2(2.0, 0.3)));
            fcPaint = 1.0;
          }
          float h = fcH(cell + fcSd * 17.0);
          float h2 = fcH(cell.yx + fcSd * 5.0 + 3.1);
          float topV = vStyle.y;
          // assez de mur au-dessus de la fenêtre ; rien sous le niveau de la rue (soubassement, 0.23.89).
          float fits = step(cell.y + 0.78, topV) * step(-0.5, cell.y);
          float ww = vF.y * 0.5; float wh = vF.z; float sill = fcSh > 2.5 ? flo - wh - 0.5 : 0.95;
          // Rez-de-chaussée : porte (1 travée sur 5 environ), garage, ou fenêtre.
          float isGround = (1.0 - step(0.5, cell.y)) * step(-0.5, cell.y);
          float door = isGround * step(h, 0.2) * step(fcSh, 2.5);
          float garage = isGround * step(0.2, h) * step(h, 0.3) * step(2.4, bay) * step(fcSh, 2.5);
          // 0.13.7 : rythme propre au bâtiment. Travées aveugles (même colonne à tous les étages :
          // 0, 22 ou 40 % selon la maison), petite fenêtre (salle d'eau), fenêtres jumelées dans
          // les travées larges, portes-fenêtres à garde-corps aux étages.
          float fcHouse = step(fcSh, 2.5);
          float fcB1 = fcH(vec2(fcSd * 13.7, 2.3));
          float fcB2 = fcH(vec2(fcSd * 7.1, 9.4));
          float blankR = fcB1 < 0.3 ? 0.0 : (fcB1 < 0.7 ? 0.22 : 0.4);
          blankR *= 1.0 - step(15.0, floor(vSg.y + 0.5)); // longue façade : aucune travée aveugle
          // Longue façade de plusieurs étages : bandeau clair et son ombre à chaque plancher.
          if (step(15.0, vSg.y) * step(1.5, topV / flo) > 0.5 && cell.y > 0.5) {
            fcCol = mix(fcCol, fcCol * 1.16, step(f.y, 0.055));
            fcCol *= 1.0 - 0.14 * step(0.055, f.y) * step(f.y, 0.1);
          }
          float colH = fcH(vec2(cell.x, fcSd * 23.0 + 0.7));
          float blankCol = step(colH, blankR) * fcHouse;
          float small = step(0.9, colH) * fcHouse * (1.0 - door);
          float pair = step(fcB2, 0.22) * step(3.2, bay) * fcHouse * (1.0 - small) * (1.0 - door) * (1.0 - garage);
          float tall = step(0.7, fcB2) * step(0.5, cell.y) * fcHouse * (1.0 - small);
          if (small > 0.5) { ww *= 0.42; wh *= 0.45; sill += vF.z * 0.42; }
          float fcSx = pair > 0.5 && lx < 0.0 ? -1.0 : 1.0;
          if (pair > 0.5) { lx = abs(lx) - bay * 0.23; ww = min(ww * 0.6, bay * 0.17); }
          if (tall > 0.5) { wh = sill + wh - 0.12; sill = 0.12; }
          if (fcBlock > 0.5) {
            blankCol *= 1.0 - fcMod;
            if (cell.y > 0.5) {
              small = 0.0; pair = 0.0; lx = (f.x - 0.5) * bay; fcSx = 1.0;
              ww = max(vF.y * 0.5, min(0.75, bay * 0.21)); wh = 1.65; sill = 0.78; tall = 1.0 - fcMod;
              if (tall > 0.5) { wh = 2.25; sill = 0.14; }
              if (fcBal > 0.5) { ww = bay * 0.3; wh = 2.2; sill = 0.1; tall = 0.0; }
            }
          }
          float win = fits * (1.0 - door) * (1.0 - garage) * max(step(0.1, h), fcBlock) * (1.0 - blankCol);
          if (door > 0.5) {
            vec2 lo = vec2(-0.48, 0.0); vec2 hi = vec2(0.48, 2.15);
            float fr = box(vec2(lx, ly), lo - vec2(0.12, 0.0), hi + vec2(0.12, 0.12));
            float in_ = box(vec2(lx, ly), lo, hi);
            vec3 wood = h2 < 0.5 ? shutCol(fcSw) * 0.85 : vec3(0.32, 0.2, 0.12);
            float panel = 1.0 - 0.25 * (box(vec2(lx, ly), vec2(-0.38, 1.2), vec2(-0.04, 2.0)) + box(vec2(lx, ly), vec2(0.04, 1.2), vec2(0.38, 2.0)) + box(vec2(lx, ly), vec2(-0.38, 0.15), vec2(-0.04, 1.0)) + box(vec2(lx, ly), vec2(0.04, 0.15), vec2(0.38, 1.0)));
            if (fr > 0.5) { fcCol = mix(vec3(0.82, 0.8, 0.75), wood * panel, in_); fcPaint = 1.0; }
          } else if (garage > 0.5) {
            float hw = min(1.25, bay * 0.42);
            float in_ = box(vec2(lx, ly), vec2(-hw, 0.0), vec2(hw, 2.2));
            if (in_ > 0.5) { fcCol = (h2 < 0.5 ? vec3(0.62, 0.62, 0.6) : shutCol(fcSw) * 0.9) * (0.88 + 0.12 * slat(ly * 4.0, lyW * 4.0, 0.5)); fcPaint = 1.0; }
          } else if (win > 0.5) {
            vec2 lo = vec2(-ww, sill); vec2 hi = vec2(ww, sill + wh);
            float frame = box(vec2(lx, ly), lo - 0.1, hi + vec2(0.1, 0.1));
            float glass = box(vec2(lx, ly), lo + 0.05, hi - 0.05);
            // Appui saillant (clair) et coulure sous l'appui.
            float sillB = box(vec2(lx, ly), vec2(-ww - 0.16, sill - 0.14), vec2(ww + 0.16, sill - 0.04));
            float streak = box(vec2(lx, ly), vec2(-ww, sill - 1.2), vec2(ww, sill - 0.14)) * fcN(vec2(lx * 6.0, ly * 0.8) + cell * 3.0) * 0.3 * smoothstep(sill - 1.2, sill - 0.14, ly);
            fcCol *= 1.0 - streak * 0.5;
            if (sillB > 0.5) { fcCol = vec3(0.86, 0.84, 0.8) * (fcG > 0.5 && fcG < 1.5 ? 1.0 : 0.95); fcPaint = 1.0; }
            if (frame > 0.5 && fcM < 2.5) { fcCol = mix(fcCol, vec3(0.88, 0.86, 0.82), fcM < 0.5 ? 0.7 : 0.35); fcPaint = max(fcPaint, fcM < 0.5 ? 0.6 : 0.0); }
            float closed = step(h2, 0.18) * step(0.5, fcSh) * step(fcSh, 1.5);
            vec2 gq = vec2(lx, ly);
            float fcRev = 0.0;
            #ifdef FC_RICH
            if (glass > 0.5) {
              // 0.13.8 : fenêtre en creux (vitre 16 cm derrière le nu du mur). Point de la vitre vu à
              // travers ce pixel ; hors de la baie, on voit l'embrasure (tableau, linteau, appui).
              vec3 vl = vec3(fcVl.x * fcSx, fcVl.yz);
              vec2 off = 0.16 * vl.xy / vl.z;
              gq = vec2(lx, ly) - off;
              vec2 oLo = lo + 0.05; vec2 oHi = hi - 0.05;
              if (box(gq, oLo, oHi) < 0.5) {
                fcRev = gq.y > oHi.y ? 0.5 : (gq.y < oLo.y ? 0.92 : 0.7);
              }
              // Reflet : Fresnel, ciel si l'on regarde la vitre d'en dessous, sol plus sombre sinon.
              float fr = 0.1 + 0.55 * pow(1.0 - vl.z, 3.0);
              fcRefl = fr * mix(1.0, 0.35, smoothstep(0.0, 0.45, vl.y)) * (0.75 + 0.25 * smoothstep(0.0, 0.3, oHi.y - gq.y));
            }
            #endif
            if (glass > 0.5 && fcRev > 0.0) {
              fcCol = wall * fcRev; fcPaint = 0.0; fcRefl = 0.0;
            } else if (glass > 0.5) {
              // Vitre : reflet du ciel en haut, intérieur sombre, rideau parfois ; croisée blanche.
              float lx = gq.x; float ly = gq.y;
              float gy = (ly - sill) / wh;
              vec3 gc = mix(vec3(0.05, 0.06, 0.07), vec3(0.42, 0.5, 0.58), smoothstep(0.35, 1.0, gy) * 0.8 + 0.1 * fcN(vec2(lx, ly) * 3.0));
              if (h2 > 0.7) gc = mix(gc, vec3(0.75, 0.72, 0.66), 0.55 * step(0.25, gy));
              float bar = 1.0 - step(0.03, abs(lx)) * step(0.03, abs(gy - 0.62) * wh);
              gc = mix(gc, vec3(0.9, 0.9, 0.88), bar * step(fcSh, 2.5));
              #ifdef FC_RICH
              gc *= 0.62 * (0.7 + 0.3 * smoothstep(0.0, 0.35, hi.y - 0.05 - ly));
              #endif
              fcCol = gc; fcPaint = 1.0; fcGlass = 1.0 - bar;
              fcRefl *= 1.0 - bar;
              // Volet roulant : coffre et lames à moitié baissées.
              if (fcSh > 1.5 && fcSh < 2.5) {
                float down = 0.15 + 0.6 * h2 * h2;
                if (gy > 1.0 - down) { fcCol = vec3(0.78, 0.77, 0.74) * (0.9 + 0.1 * slat(ly * 14.0, lyW * 14.0, 0.5)); fcGlass = 0.0; fcRefl = 0.0; }
              }
              if (closed > 0.5) { fcCol = shutCol(fcSw) * (0.85 + 0.15 * slat(ly * 9.0, lyW * 9.0, 0.5)); fcGlass = 0.0; fcRefl = 0.0; }
            }
            // Volets battants ouverts de part et d'autre.
            if (tall > 0.5 && glass > 0.5 && ly < 1.0) {
              // Garde-corps : lisse haute, barreaux fins (fondus au loin).
              float rail = step(0.92, ly) + slat(lx / 0.11, fwidth(lx) / 0.11, 0.8) * step(0.12, ly);
              fcCol = mix(fcCol, vec3(0.13, 0.13, 0.14), min(1.0, rail) * (1.0 - smoothstep(0.02, 0.05, pW)));
              fcGlass *= 0.6;
              fcRefl *= 0.6;
            }
            if (fcSh > 0.5 && fcSh < 1.5 && closed < 0.5 && pair < 0.5 && small < 0.5) {
              float sh = box(vec2(abs(lx), ly), vec2(ww + 0.1, sill), vec2(2.0 * ww + 0.1, sill + wh));
              if (sh > 0.5) { fcCol = shutCol(fcSw) * (0.82 + 0.18 * slat(ly * 7.0, lyW * 7.0, 0.3)); fcPaint = 1.0; fcRefl = 0.0; }
            }
          }
          if (fcShop > 0.5) {
            // Devantures : une boutique tous les deux pas de travée, chacune sa couleur ; vitrine
            // sombre à reflet, enseigne, store rayé une fois sur trois.
            float shopK = fcH(vec2(floor((cell.x + 0.5) / 2.0), fcSd * 41.0 + 0.3));
            if (isGround > 0.5) {
              vec3 tone = shopK < 0.2 ? vec3(0.62, 0.12, 0.09) : shopK < 0.4 ? vec3(0.1, 0.34, 0.25) : shopK < 0.55 ? vec3(0.11, 0.22, 0.48) : shopK < 0.7 ? vec3(0.8, 0.62, 0.34) : shopK < 0.85 ? vec3(0.34, 0.2, 0.1) : vec3(0.82, 0.8, 0.74);
              fcCol = mix(wall * 0.82, tone, box(vec2(lx, ly), vec2(-bay * 0.47, 0.0), vec2(bay * 0.47, 2.95)));
              fcPaint = 1.0; fcRefl = 0.0; fcGlass = 0.0;
              if (box(vec2(lx, ly), vec2(-bay * 0.39, 0.42), vec2(bay * 0.39, 2.3)) > 0.5) {
                float gy = (ly - 0.42) / 1.88;
                fcCol = mix(vec3(0.11, 0.12, 0.13), vec3(0.5, 0.58, 0.66), smoothstep(0.3, 1.0, gy) * 0.8);
                // 0.23.89 : deux étagères et leurs articles (le bruit faisait des taches de vache).
                for (float sh = 0.0; sh < 2.0; sh += 1.0) {
                  float base = 0.1 + 0.36 * sh;
                  float id = floor(lx / 0.3 + sh * 0.5);
                  float u = fract(lx / 0.3 + sh * 0.5) - 0.5;
                  float ih = fcH(vec2(id + sh * 17.0, shopK * 31.0));
                  if (gy > base && gy < base + 0.06 + 0.14 * ih && abs(u) < 0.14 + 0.2 * fcH(vec2(id, shopK * 9.0 + sh)) * (1.0 - step(base + 0.08, gy)) + 0.08 * ih)
                    fcCol = ih < 0.25 ? vec3(0.62, 0.3, 0.2) : ih < 0.5 ? vec3(0.78, 0.68, 0.42) : ih < 0.75 ? vec3(0.34, 0.46, 0.38) : vec3(0.82, 0.8, 0.74);
                  if (abs(gy - base + 0.012) < 0.014) fcCol = vec3(0.36, 0.24, 0.14);
                }
                fcCol = mix(fcCol, tone, 1.0 - step(0.03, abs(lx))); fcGlass = 0.8;
              }
              // Lettres de l'enseigne (petits pavés clairs).
              if (abs(ly - 2.62) < 0.11 && abs(lx) < bay * 0.3 && fcH(vec2(floor(lx / 0.16), shopK * 57.0)) > 0.25 && fract(lx / 0.16) < 0.7) fcCol = mix(vec3(0.85, 0.8, 0.65), vec3(0.08), step(0.55, tone.r));
              float awn = step(0.45, fcH(vec2(shopK * 13.0, 4.0))) * step(2.05, ly) * step(ly, 2.42) * step(abs(lx), bay * 0.45);
              if (awn > 0.5) { fcCol = mix(tone * 1.7, vec3(0.85, 0.82, 0.74), step(0.5, fract(lx / 0.36))) * (0.75 + 0.6 * (ly - 2.05)); fcGlass = 0.0; }
            }
            // Bandeau au-dessus des boutiques et corniche sous le toit.
            float fcTopW = (vStyle.y - vFUv.y) * flo;
            float band = max(1.0 - step(0.07, abs(mw.y - flo - 0.05)), step(fcTopW, 0.3) * step(0.0, fcTopW));
            if (band > 0.5) { fcCol = vec3(0.8, 0.76, 0.68) * (fcTopW < 0.12 ? 0.62 : 1.0); fcPaint = 1.0; fcRefl = 0.0; fcGlass = 0.0; }
          }
          #ifdef FC_RICH
          // 0.13.8 : chaînages d'angle en pierre (une maison enduite sur deux) : harpes alternées de
          // 32 et 52 cm par assise de 33 cm, joints fins ; descente d'eau près d'un angle saillant.
          float fcQ = step(fcH(vec2(fcSd * 3.3, 5.7)), 0.55) * fcHouse * step(fcM, 0.5) * (1.0 - fcTim) * (1.0 - fcBrd);
          if (fcQ > 0.5) {
            float crs = floor(mw.y / 0.33);
            float qw = mod(crs + fcSd * 7.0, 2.0) < 1.0 ? 0.32 : 0.52;
            float qd = min(vSg.z > 0.5 ? vSg.x : 99.0, vSg.w > 0.5 ? vSg.y - vSg.x : 99.0);
            if (qd < qw && mw.y > 0.05) {
              float jt = max(1.0 - smoothstep(0.0, 0.018 + lyW, abs(fract(mw.y / 0.33) - 0.5) * 0.33 - 0.15), 1.0 - smoothstep(0.0, 0.018 + pW, qw - qd));
              vec3 st = vec3(0.86, 0.82, 0.74) * (0.9 + 0.16 * fcH(vec2(crs, fcSd * 9.0)));
              ${walls ? 'st *= mix(vec3(1.0), texture2D(uW1, mw / 2.4).rgb / uM1, 0.8);' : ''}
              fcCol = st * (1.0 - 0.35 * jt * (1.0 - fcFar)) * (0.9 + 0.1 * (1.0 - smoothstep(0.0, 1.0, mw.y)));
              fcPaint = 1.0;
            }
          }
          float pipeH = fcH(vec2(floor(vSg.y * 3.0), fcSd * 5.3));
          float pd = vSg.z > 0.5 && pipeH < 0.4 && fcHouse > 0.5 ? abs(vSg.x - 0.22) : 99.0;
          if (pd < 0.05 && fcTopM > 0.05) {
            float rnd2 = sqrt(max(0.0, 1.0 - (pd / 0.05) * (pd / 0.05)));
            fcCol = vec3(0.52, 0.5, 0.47) * (0.55 + 0.5 * rnd2); fcPaint = 1.0; fcRefl = 0.0;
          }
          #else
          // Descente d'eau pluviale à un bout de façade (une travée sur six).
          if (mod(cell.x, 6.0) < 0.5 && f.x * bay < 0.1 && vFUv.y < topV - 0.05) { fcCol = vec3(0.45, 0.45, 0.46); fcPaint = 1.0; }
          #endif
          // Au loin : couleur moyenne de la travée (mur assombri par la part de fenêtre), sans
          // détails plus fins qu'un pixel qui clignotent d'une image à l'autre.
          if (fcFar > 0.0) {
            float cov = clamp((2.0 * ww + 0.2) * (wh + 0.2) * (1.0 + pair) / max(0.5, bay * flo), 0.0, 0.55) * fits * (1.0 - blankCol);
            vec3 farWall = fcBrd > 0.5 ? fcWood : wall;
            // 0.23.20 : à mi-distance, les fenêtres restent des rectangles aux bords adoucis (sinon les
            // grands bâtiments paraissent aveugles) ; au-delà, la moyenne.
            vec2 fcPx = fcW; // taille d’un pixel sur le mur (m)
            float fcWx = 1.0 - smoothstep(ww - fcPx.x, ww + fcPx.x, abs(lx));
            float fcWy = smoothstep(sill - fcPx.y, sill + fcPx.y, ly) * (1.0 - smoothstep(sill + wh - fcPx.y, sill + wh + fcPx.y, ly));
            float fcDot = fcWx * fcWy * fits * (1.0 - blankCol) * (1.0 - door) * (1.0 - garage);
            cov = mix(cov, fcDot, 1.0 - smoothstep(0.3, 0.75, max(fcW.x, fcW.y)));
            vec3 farCol = farWall * (1.0 - cov) + vec3(0.22, 0.24, 0.27) * cov;
            if (fcTim > 0.5) farCol = mix(farCol, fcBeam, 0.22);
            // 0.23.86 : à mi-distance, encadrement clair et volets (les fenêtres n'étaient plus que
            // des carrés sombres), fondus avant de scintiller.
            float fcMid = (1.0 - smoothstep(0.12, 0.32, max(fcPx.x, fcPx.y))) * fits * (1.0 - blankCol) * (1.0 - door) * (1.0 - garage) * step(0.1, h);
            float fcTall = smoothstep(sill - 0.16 - fcPx.y, sill - 0.16 + fcPx.y, ly) * (1.0 - smoothstep(sill + wh + 0.14 - fcPx.y, sill + wh + 0.14 + fcPx.y, ly));
            float fcRim = clamp((1.0 - smoothstep(ww + 0.13 - fcPx.x, ww + 0.13 + fcPx.x, abs(lx))) * fcTall - fcDot, 0.0, 1.0) * fcMid * (1.0 - fcTim);
            float fcShu = smoothstep(ww + 0.08 - fcPx.x, ww + 0.08 + fcPx.x, abs(lx)) * (1.0 - smoothstep(ww * 1.85 + 0.08 - fcPx.x, ww * 1.85 + 0.08 + fcPx.x, abs(lx))) * fcWy * fcMid * step(0.5, fcSh) * step(fcSh, 1.5) * (1.0 - pair) * (1.0 - small);
            farCol = mix(farCol, vec3(0.84, 0.82, 0.77), fcRim * 0.7);
            farCol = mix(farCol, shutCol(fcSw) * 0.9, fcShu);
            fcCol = mix(fcCol, farCol, fcFar);
            fcPaint = mix(fcPaint, max(fcBrd + fcTim * 0.22, max(fcShu, fcRim * 0.7)), fcFar);
            fcGlass *= 1.0 - fcFar;
            fcRefl *= 1.0 - fcFar;
          }
          if (fcBlock > 0.5) {
            // 0.23.103 : grands immeubles (Lyon, Nice : blocs nus percés de petits carrés). Nez de
            // dalle à chaque étage, balcons filtrés à la taille du pixel (lisibles de loin).
            float blx = (f.x - 0.5) * bay;
            float fade = 1.0 - smoothstep(0.3, 0.9, max(fcW.x, fcW.y));
            float up = step(0.5, cell.y) * fits;
            float slab = (1.0 - smoothstep(0.09 - lyW, 0.09 + lyW, abs(ly - 0.09))) * up * mix(0.3, 0.85, fade);
            fcCol = mix(fcCol, vec3(0.83, 0.81, 0.77), slab); fcPaint = mix(fcPaint, 1.0, slab);
            if (fcBal > 0.5) {
              float in_ = 1.0 - smoothstep(bay * 0.43 - fcW.x, bay * 0.43 + fcW.x, abs(blx));
              // Ombre portée du balcon du dessus.
              float sh = smoothstep(flo - 0.55 - lyW, flo - 0.55 + lyW, ly) * step(-0.5, cell.y) * step(cell.y + 1.78, topV);
              fcCol *= 1.0 - 0.34 * sh * in_ * mix(0.5, 1.0, fade);
              // Garde-corps : panneau plein clair, verre fumé ou barreaux sombres.
              float g = smoothstep(0.14 - lyW, 0.14 + lyW, ly) * (1.0 - smoothstep(1.02 - lyW, 1.02 + lyW, ly)) * in_ * up;
              float lip = (1.0 - smoothstep(0.04 - lyW, 0.04 + lyW, abs(ly - 1.04))) * in_ * up;
              vec3 gc = fcKb < 0.2 ? vec3(0.8, 0.79, 0.75) : fcKb < 0.38 ? vec3(0.3, 0.4, 0.46) : mix(fcCol, vec3(0.1, 0.1, 0.11), 0.25 + 0.6 * slat(blx / 0.14, fwidth(blx) / 0.14, 0.7));
              fcCol = mix(fcCol, gc, g);
              fcCol = mix(fcCol, vec3(0.2, 0.2, 0.21), lip);
              float cov = max(g, lip);
              fcPaint = mix(fcPaint, 1.0, cov); fcGlass *= 1.0 - cov; fcRefl *= 1.0 - cov;
            }
          }
          // Soubassement plus sombre, filet d'ombre sous la corniche, corniche claire.
          float vv = vFUv.y;
          float tp = topV - vv;
          float plinth = vv < 0.145 && fcPaint < 0.5 ? 0.78 : 1.0;
          float cornice = tp < 0.07 ? 1.12 : (tp < 0.1 ? 0.7 : 1.0);
          fcCol *= plinth * cornice;
          diffuseColor.rgb *= fcCol * fcAO;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#ifdef USE_COLOR
        diffuseColor.rgb *= mix(vColor.rgb, vec3(1.0), fcPaint);
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float on = texture2D(uLit, (floor(vFUv) + 0.5) / 64.0).r;
        totalEmissiveRadiance += uGlow * on * fcGlass + uSky * fcRefl;`,
      );
  };
  mat.customProgramCacheKey = () => (walls ? 'facade-v13t' : 'facade-v13');
  return mat;
}

/**
 * Toits (0.13.8) : tuiles canal ou ardoises dessinées au pixel, sans texture. Rangs horizontaux
 * mesurés le long de la pente (altitude / sinus de la pente), colonnes le long de l'égout ; teinte
 * par tuile, ombre de recouvrement, lichens. Choix tuile / ardoise d'après la couleur du toit (rouge
 * à orangé = tuiles). Toits plats : membrane tachée. En qualité basse (`rich` faux) : aplat.
 */
export function roofMaterial(rich: boolean, zinc = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (!rich) return mat;
  // Bordeaux (0.13.10) : couvertures en zinc à joints debout (bandes de 43 cm) au lieu des ardoises.
  if (zinc) mat.defines = { RB_ZINC: '' };
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRw;\nvarying vec3 vRn;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRw = (modelMatrix * vec4(position, 1.0)).xyz;\nvRn = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRw; varying vec3 vRn;
        float rfH(vec2 p) { return fract(sin(dot(mod(p, 289.0), vec2(127.1, 311.7))) * 43758.5453); }
        float rfN(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rfH(i), rfH(i + vec2(1.0, 0.0)), f.x), mix(rfH(i + vec2(0.0, 1.0)), rfH(i + 1.0), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec3 n = normalize(vRn);
          // Pans à quatre versants (LiDAR) : faces dessinées des deux côtés, normale parfois vers le bas.
          if (n.y < 0.0) n = -n;
          vec3 rc = vec3(1.0);
          #ifdef USE_COLOR
          vec3 base = vColor.rgb;
          #else
          vec3 base = vec3(0.6);
          #endif
          // Taille d'un pixel (m) : détails fondus au loin, sans scintillement.
          float px = length(fwidth(vRw));
          float far = smoothstep(0.012, 0.045, px);
          if (n.y > 0.2 && n.y < 0.992) {
            vec2 hz = normalize(n.xz);
            vec2 tz = vec2(-hz.y, hz.x);
            float sinA = sqrt(max(0.04, 1.0 - n.y * n.y));
            float along = -vRw.y / sinA;
            float across = dot(vRw.xz, tz);
            bool tile = base.r > base.b * 1.22;
            if (tile) {
              // Tuiles canal : 21 cm de large, rangs de 36 cm décalés par colonne. 0.18.8 : colonnes et
              // rangs fondus séparément selon leur taille à l'écran (fwidth) au lieu d'un aplat dès
              // 40 m : les rangs de tuiles restent lisibles jusqu'à ~150 m, toujours sans texture.
              float u = across / 0.21;
              float col = floor(u);
              float v = along / 0.36 + rfH(vec2(col, 3.1)) * 0.35;
              float row = floor(v);
              float fu = fract(u); float fv = fract(v);
              float cF = clamp(fwidth(u) * 1.2 - 0.25, 0.0, 1.0);
              float rF = clamp(fwidth(v) * 1.2 - 0.25, 0.0, 1.0);
              float round_ = 0.72 + 0.36 * sin(fu * 3.14159);
              float lap = (1.0 - 0.42 * smoothstep(0.74, 0.97, fv)) * (0.86 + 0.14 * fv);
              float gap = 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.09, min(fu, 1.0 - fu)));
              float own = mix(0.84 + 0.26 * rfH(vec2(col, row)), 0.97, max(cF, rF));
              vec3 tint = mix(vec3(1.0), vec3(0.86, 0.8, 0.82), step(0.82, rfH(vec2(row, col) + 7.7)) * (1.0 - max(cF, rF)));
              rc = tint * own * mix(round_ * gap, 0.92, cF) * mix(lap, 0.94, rF);
              // Plaques de tuiles plus claires ou plus sombres (réparations, vieillissement), ~1,5 m.
              rc *= 0.9 + 0.2 * rfN(vec2(across, along) * 0.65 + 11.0);
            } else {
              #ifdef RB_ZINC
              float u = across / 0.43;
              float col = floor(u);
              float fu = fract(u);
              float seam = 1.0 - smoothstep(0.0, 0.05, min(fu, 1.0 - fu));
              float lit_ = smoothstep(0.0, 0.05, fu) * (1.0 - smoothstep(0.05, 0.1, fu));
              float own = mix(0.9 + 0.16 * rfH(vec2(col, 2.7)), 0.97, far);
              float stain = rfN(vec2(across * 0.6, along * 0.15));
              rc = vec3(own * mix(1.0 - 0.3 * seam + 0.25 * lit_, 0.94, far) * (0.92 + 0.12 * stain));
              #else
              // Ardoises : 26 × 19 cm, demi-décalage par rang, joints fins ; rangs fondus après les joints.
              float v = along / 0.19;
              float row = floor(v);
              float u = across / 0.26 + 0.5 * mod(row, 2.0);
              float col = floor(u);
              float fu = fract(u); float fv = fract(v);
              float cF = clamp(fwidth(u) * 1.2 - 0.25, 0.0, 1.0);
              float rF = clamp(fwidth(v) * 1.2 - 0.25, 0.0, 1.0);
              // Joints d'au moins un pixel de large, et dégradé par rang (épaisseur de l'ardoise
              // au-dessus) : les rangs restent lisibles de loin au lieu de disparaître en moyenne.
              float jc = 1.0 - smoothstep(0.0, max(0.05, fwidth(u) * 0.8), min(fu, 1.0 - fu));
              float jr = 1.0 - smoothstep(0.0, max(0.12, fwidth(v) * 0.9), 1.0 - fv);
              float own = mix(0.86 + 0.24 * rfH(vec2(col, row)), 0.97, max(cF, rF));
              float grad = 0.82 + 0.18 * fv;
              rc = vec3(own * mix(1.0 - 0.38 * jc, 0.96, cF) * mix((1.0 - 0.42 * jr) * grad, 0.93, rF));
              rc *= 0.9 + 0.2 * rfN(vec2(across, along) * 0.65 + 11.0);
              #endif
            }
            // Lichens et salissures par plaques, plus marqués vers l'égout (bas de pente).
            float lic = smoothstep(0.58, 0.85, rfN(vRw.xz * 0.9 + 3.0)) * 0.5 + smoothstep(0.5, 0.8, rfN(vRw.xz * 0.25)) * 0.35;
            rc = mix(rc, rc * vec3(0.78, 0.82, 0.66), lic);
          } else if (n.y >= 0.992) {
            // Toit plat : membrane ou gravillons, taches lentes, coulures vers les bords.
            float g = mix(0.9 + 0.14 * rfN(vRw.xz * 6.0), 0.96, far);
            rc = vec3(g * (0.86 + 0.18 * rfN(vRw.xz * 0.4 + 9.0)));
            // 0.23.96 : lés d'étanchéité, rustines et auréoles d'eau : lisibles aussi en survol.
            float lay = 1.0 - smoothstep(0.0, 0.07, abs(fract((vRw.x * 0.866 + vRw.z * 0.5) / 1.6) - 0.5) - 0.43);
            rc *= 1.0 + 0.16 * lay * (1.0 - smoothstep(0.1, 0.5, px));
            vec2 cellR = floor(vRw.xz / vec2(3.7, 2.9));
            float fix_ = rfH(cellR + 4.2);
            rc *= fix_ > 0.93 ? 1.17 : fix_ < 0.07 ? 0.84 : 1.0;
            rc *= 1.0 - 0.18 * smoothstep(0.62, 0.8, rfN(vRw.xz * 0.19 + 2.0));
          }
          // 0.23.96 : âge inégal par grandes plaques (les grands toits faisaient un aplat de loin).
          float age = rfN(vRw.xz * 0.13 + 5.0) * 0.65 + rfN(vRw.xz * 0.47 + 1.0) * 0.35;
          rc *= 0.8 + 0.4 * age;
          rc = mix(rc, rc * vec3(1.14, 1.0, 0.86), smoothstep(0.55, 0.78, rfN(vRw.xz * 0.09 + 8.0)));
          diffuseColor.rgb *= rc;
        }`,
      );
  };
  mat.customProgramCacheKey = () => (zinc ? 'roof-v8z' : 'roof-v8');
  return mat;
}

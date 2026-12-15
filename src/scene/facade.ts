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
//   3 brique, couleur des volets 0–7).

import * as THREE from 'three';
import type { PbrSet } from './pbr';
import { mulberry32 } from './noise';

export interface WallSets {
  enduit: PbrSet;
  pierre: PbrSet;
  moellon: PbrSet;
  brique: PbrSet;
}

/** Couleurs de volets (sRGB) : bleu charrette, vert, gris clair, rouge basque, blanc, brun, vert d'eau, lavande. */
export const SHUTTERS = [0x4a6f8a, 0x4f6b4a, 0xb9bcb8, 0x8a2f2a, 0xe8e6df, 0x6a4a35, 0x7fa39a, 0x8f8fb0];

/** Réglages tirés au sort pour un bâtiment (logique pure, testée). */
export interface FacadeLook {
  bay: number;
  floor: number;
  winW: number;
  winH: number;
  shutter: 0 | 1 | 2 | 3;
  shutterColor: number;
  material: 0 | 1 | 2 | 3;
}

/**
 * Tire l'aspect d'une façade. `region` : 'gironde' (pierre blonde, volets clairs ou bleus),
 * 'basque' (volets rouges ou verts sur enduit blanc), autre = village (tout possible).
 */
export function facadeLook(seed: number, opts: { industrial: boolean; monument: boolean; brick: boolean; city: boolean; region: string }): FacadeLook {
  const r = mulberry32(Math.floor(seed * 1e6) + 17);
  if (opts.industrial) return { bay: 5 + r() * 3, floor: 4.5 + r() * 1.5, winW: 2.2 + r() * 1.2, winH: 0.9 + r() * 0.5, shutter: 3, shutterColor: 2, material: 0 };
  const bay = opts.city ? 3 + r() * 0.8 : 2.6 + r() * 1.9;
  const floor = 2.8 + r() * 0.55;
  const winW = Math.min(bay * 0.62, 0.75 + r() * 0.5);
  const winH = Math.min(floor * 0.62, 1.05 + r() * 0.5);
  let material: FacadeLook['material'];
  if (opts.monument) material = 1;
  else if (opts.brick) material = 3;
  else if (opts.region === 'gironde') material = r() < 0.55 ? 1 : 0;
  else if (opts.region === 'basque') material = 0;
  else material = (r() < 0.6 ? 0 : r() < 0.55 ? 1 : 2) as FacadeLook['material'];
  const pal = opts.region === 'basque' ? [3, 3, 1, 1, 4] : opts.region === 'gironde' ? [2, 4, 0, 6, 5] : [0, 1, 2, 4, 5, 6, 7, 3];
  const shutter: FacadeLook['shutter'] = opts.monument ? 0 : opts.city ? (r() < 0.5 ? 2 : 1) : r() < 0.72 ? 1 : r() < 0.6 ? 2 : 0;
  return { bay, floor, winW, winH, shutter, shutterColor: pal[Math.floor(r() * pal.length)], material };
}

export function facadeMaterial(walls: WallSets | null, litTex: THREE.Texture, glow: THREE.Color): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const white = new THREE.Vector3(1, 1, 1);
  const uniforms = {
    uLit: { value: litTex },
    uGlow: { value: glow },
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
      .replace('#include <common>', '#include <common>\nattribute vec3 aStyle;\nattribute vec4 aFac;\nattribute vec4 aFac2;\nvarying vec3 vStyle;\nvarying vec4 vF;\nvarying vec4 vG;\nvarying vec2 vFUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvStyle = aStyle;\nvF = aFac;\nvG = aFac2;\nvFUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uLit; uniform vec3 uGlow;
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
          vec2 fcW = fwidth(mw);
          float fcFar = smoothstep(0.035, 0.11, max(fcW.x, fcW.y));
          // Mur : photo CC0 ramenée à sa moyenne (la teinte vient de la couleur du bâtiment).
          vec3 wall = vec3(1.0);
          ${
            walls
              ? `if (vG.z < 0.5) wall = texture2D(uW0, mw / 3.0).rgb / uM0;
          else if (vG.z < 1.5) wall = texture2D(uW1, mw / 2.4).rgb / uM1;
          else if (vG.z < 2.5) wall = texture2D(uW2, mw / 2.6).rgb / uM2;
          else wall = texture2D(uW3, mw / 1.6).rgb / uM3;
          wall = mix(vec3(1.0), wall, vG.z < 0.5 ? 0.7 : 0.9);`
              : 'wall = vec3(0.94 + 0.12 * fcN(mw * 1.7));'
          }
          // Salissures : bas des murs, coulures, taches lentes.
          float grime = (1.0 - smoothstep(0.0, 1.1, mw.y)) * 0.22 + smoothstep(0.55, 0.85, fcN(mw * vec2(0.6, 0.15) + fcSd * 9.0)) * 0.12;
          wall *= 1.0 - grime;
          fcCol = wall;
          float lx = (f.x - 0.5) * bay;
          float ly = f.y * flo;
          float lyW = fwidth(mw.y);
          float pW = max(fwidth(mw.x), lyW); // taille d'un pixel sur le mur (m)
          float h = fcH(cell + fcSd * 17.0);
          float h2 = fcH(cell.yx + fcSd * 5.0 + 3.1);
          float topV = vStyle.y;
          float fits = step(cell.y + 0.78, topV); // assez de mur au-dessus de la fenêtre
          float ww = vF.y * 0.5; float wh = vF.z; float sill = fcSh > 2.5 ? flo - wh - 0.5 : 0.95;
          // Rez-de-chaussée : porte (1 travée sur 5 environ), garage, ou fenêtre.
          float isGround = 1.0 - step(0.5, cell.y);
          float door = isGround * step(h, 0.2) * step(fcSh, 2.5);
          float garage = isGround * step(0.2, h) * step(h, 0.3) * step(2.4, bay) * step(fcSh, 2.5);
          float win = fits * (1.0 - door) * (1.0 - garage) * step(0.1, h);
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
            if (sillB > 0.5) { fcCol = vec3(0.86, 0.84, 0.8) * (vG.z > 0.5 && vG.z < 1.5 ? 1.0 : 0.95); fcPaint = 1.0; }
            if (frame > 0.5 && vG.z < 2.5) { fcCol = mix(fcCol, vec3(0.88, 0.86, 0.82), vG.z < 0.5 ? 0.7 : 0.35); fcPaint = max(fcPaint, vG.z < 0.5 ? 0.6 : 0.0); }
            float closed = step(h2, 0.18) * step(0.5, fcSh) * step(fcSh, 1.5);
            if (glass > 0.5) {
              // Vitre : reflet du ciel en haut, intérieur sombre, rideau parfois ; croisée blanche.
              float gy = (ly - sill) / wh;
              vec3 gc = mix(vec3(0.05, 0.06, 0.07), vec3(0.42, 0.5, 0.58), smoothstep(0.35, 1.0, gy) * 0.8 + 0.1 * fcN(vec2(lx, ly) * 3.0));
              if (h2 > 0.7) gc = mix(gc, vec3(0.75, 0.72, 0.66), 0.55 * step(0.25, gy));
              float bar = 1.0 - step(0.03, abs(lx)) * step(0.03, abs(gy - 0.62) * wh);
              gc = mix(gc, vec3(0.9, 0.9, 0.88), bar * step(fcSh, 2.5));
              fcCol = gc; fcPaint = 1.0; fcGlass = 1.0 - bar;
              // Volet roulant : coffre et lames à moitié baissées.
              if (fcSh > 1.5 && fcSh < 2.5) {
                float down = 0.15 + 0.6 * h2 * h2;
                if (gy > 1.0 - down) { fcCol = vec3(0.78, 0.77, 0.74) * (0.9 + 0.1 * slat(ly * 14.0, lyW * 14.0, 0.5)); fcGlass = 0.0; }
              }
              if (closed > 0.5) { fcCol = shutCol(fcSw) * (0.85 + 0.15 * slat(ly * 9.0, lyW * 9.0, 0.5)); fcGlass = 0.0; }
            }
            // Volets battants ouverts de part et d'autre.
            if (fcSh > 0.5 && fcSh < 1.5 && closed < 0.5) {
              float sh = box(vec2(abs(lx), ly), vec2(ww + 0.1, sill), vec2(2.0 * ww + 0.1, sill + wh));
              if (sh > 0.5) { fcCol = shutCol(fcSw) * (0.82 + 0.18 * slat(ly * 7.0, lyW * 7.0, 0.3)); fcPaint = 1.0; }
            }
          }
          // Descente d'eau pluviale à un bout de façade (une travée sur six).
          if (mod(cell.x, 6.0) < 0.5 && f.x * bay < 0.1 && vFUv.y < topV - 0.05) { fcCol = vec3(0.45, 0.45, 0.46); fcPaint = 1.0; }
          // Au loin : couleur moyenne de la travée (mur assombri par la part de fenêtre), sans
          // détails plus fins qu'un pixel qui clignotent d'une image à l'autre.
          if (fcFar > 0.0) {
            float cov = clamp((2.0 * ww + 0.2) * (wh + 0.2) / max(0.5, bay * flo), 0.0, 0.55) * fits;
            vec3 farCol = wall * (1.0 - cov) + vec3(0.22, 0.24, 0.27) * cov;
            fcCol = mix(fcCol, farCol, fcFar);
            fcPaint *= 1.0 - fcFar;
            fcGlass *= 1.0 - fcFar;
          }
          // Soubassement plus sombre, filet d'ombre sous la corniche, corniche claire.
          float vv = vFUv.y;
          float tp = topV - vv;
          float plinth = vv < 0.145 && fcPaint < 0.5 ? 0.78 : 1.0;
          float cornice = tp < 0.07 ? 1.12 : (tp < 0.1 ? 0.7 : 1.0);
          fcCol *= plinth * cornice;
          diffuseColor.rgb *= fcCol;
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
        totalEmissiveRadiance += uGlow * on * fcGlass;`,
      );
  };
  mat.customProgramCacheKey = () => (walls ? 'facade-v4t' : 'facade-v4');
  return mat;
}

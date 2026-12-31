// RiderBike — monde 3D (lot 2) : ciel HDRI, relief raccordé à la route, champs, forêts,
// hameaux, balises, montagnes à l'horizon, cycliste et caméra de poursuite.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildPalms } from './palms';
import { benchGpu, type BenchCase } from './gpubench';
import { pickWeighted, regionOf, type TreeKind } from './regions';
import { buildLandmarks } from './landmarks';
import { buildNoel, isNoel, type Fir, type Garland } from './noel';
import { buildMonuments, monumentClaims, monumentClearings } from './monuments';
import { buildStreets, junctionSigns, streetMask, cutAtStreets } from './streets';
import { buildFences, hash01 } from './fences';
import { AoBuilder, aoMaterial } from './ao';
import { bakeImpostors, impostorGeometry, impostorMaterial, type ImpostorAtlas } from './impostor';
import { buildBumps, placeBumps } from './bumps';
import { buildRoundabouts, findRoundabouts, type SignSpot } from './roundabout';
import { STEER_TIMEOUT, stepLane } from '../app/steer';
import { BARRIER_BLUE, BARRIER_LEN, barrierGeometry, groundTextTexture, hatchTexture, wallLanternGeometry } from './bourg';
import { screenRate } from '../platform/display';
import * as THREE from 'three';
import { loadPbr, loadPbrs, type PbrSet } from './pbr';
import { gradeReady } from './grade';
import { installHaze, CLOUD, MIST, SKY_ZEN, SKY_HOR } from './haze';
import { roadPbr } from './road';
import { poleGeometry, sharpBends, signGeometry, signTexture, townSignAtlas, TOWN_SLOT, WIRES } from './furniture';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Roadside, railMeshes, type Parked, type RailPoint } from './roadside';
import { RoadIndex } from './road-index';
import { buildQuays, Trams, type QuayRow, type TramRow } from './quay';
import { buildBoats, buildPromenade, walkerGeometry } from './boats';
import { overlapFlags } from './overlap';
import { BORDEAUX_SPIRES, bourseLantern, fountainGeometry, pediment, spireGeometry } from './spires';
import { buildCycleSigns, platesAt, type CycleSignSpot } from './cyclesigns';
import { pickModel, VEHICLES } from './vehicles';
import { course, type Course, type CoursePoint, type RealCourse } from './course';
import { fbm, mulberry32, valueNoise } from './noise';
import { Spray } from './spray';
import { SpeedFx } from './speedfx';
import { Sounds, shareOf } from './sound';
import { borneGeometry, buildBridges, buildBarges, buildBuildings, buildEmbankments, clipWater, buildWater, crosseLampGeometry, LAMP_HEAD, lampGeometry, MIRROR_HOLD, pavingTexture, QUAY_CITIES, windSway, type Water } from './city';
import { isHigh, type Quality } from './quality';
import { UltraPost } from './post';
import { DEFAULT_COLORS, Rider, STOP_LEAN, type RiderLook } from './rider';
import type { Race } from '../app/race';
import { Bots, type PartnerSetup } from './bots';
import { profile } from '../app/profile';
import { findClimbs, type Climb } from '../app/climbs';
import { buildCols, CROWD_COLD, type ColSet, type FinishMark } from './col';
import { loadSpectators } from './spectator';
import { cloudLayer } from './clouds';
import { SunFlare } from './sunflare';
import { OPEN_START_M } from '../app/launch';
import { addSnow, SNOW_Y } from './snow';
import { NOISE_CELLS, noiseTexture } from './noisetex';
import { BALLOON_COURSES, Balloons } from './balloons';
import { Contrails } from './contrail';
import { buildBales, type BaleSet } from './bales';
import { Traffic } from './traffic';
import { buildHerds } from './animals';
import { currentSeason, SEASON_LOOK, type Season } from './season';
import { buildVines } from './vines';
import type { RoadKind } from '../app/physics';
import { log } from '../ble/log';

export type Progress = (pct: number, step: string) => void;
/** Tache lumineuse radiale (halo, flaque de lumière). */
let glowTextureMemo: THREE.Texture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
function glowTexture(): THREE.Texture {
  return (glowTextureMemo ??= makeGlowTexture());
}
function makeGlowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

import { type Ambiance, type WeatherStep, weatherAt } from './weather';
import { halfAttr, normalAttr, solidColor } from './compact';
export type { Ambiance } from './weather';

const ROAD_WIDTH = 6.5;
/** Rétrécissement maximal de la demi-largeur (route de 4,6 m). */
const NARROW = 0.95;
/** Chemin de terre (0.21.0, parcours gravel) : demi-largeur ramenée à 1,3 m (chemin de 2,6 m). */
const DIRT_NARROW = 1.0;
const BANK_DROP = 2.0;
/** Décalage du cycliste vers la droite du centre de la route. */
const LANE = 1.5;

// ------------------------------------------------------------------ textures

/**
 * Texture découpée (alphaTest) sans liseré noir : le canvas garde ses pixels transparents en
 * noir, que les mipmaps mélangent aux brins et feuilles (carrés sombres au loin, surtout sur
 * l'iPad). On recopie les pixels dans une DataTexture en donnant aux pixels transparents la
 * couleur moyenne du dessin.
 */
function cutoutTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  draw(ctx, size);
  const src = ctx.getImageData(0, 0, size, size).data;
  let r = 0, g = 0, b = 0, w = 0;
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3];
    r += src[i] * a;
    g += src[i + 1] * a;
    b += src[i + 2] * a;
    w += a;
  }
  w = Math.max(1, w);
  const data = new Uint8Array(src.length);
  // Lignes inversées : même sens que CanvasTexture (flipY).
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const o = ((size - 1 - y) * size + x) * 4;
      const a = src[i + 3];
      const k = a / 255;
      data[o] = Math.round(src[i] * k + (r / w) * (1 - k));
      data[o + 1] = Math.round(src[i + 1] * k + (g / w) * (1 - k));
      data[o + 2] = Math.round(src[i + 2] * k + (b / w) * (1 - k));
      data[o + 3] = a;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * Mipmaps calculés sur le CPU en gardant la part de pixels au-dessus du seuil d'alphaTest
 * (sinon un feuillage ajouré s'amincit puis disparaît au loin).
 */
/** Carte d'ombre grossière (n × n, alpha moyen renforcé, sans mipmaps) tirée d'une carte de feuillage. */
const blobMemo = new WeakMap<THREE.Texture, THREE.Texture>();
function shadowBlobs(t: THREE.Texture, n = 8): THREE.Texture {
  let b = blobMemo.get(t);
  if (!b) blobMemo.set(t, (b = makeShadowBlobs(t, n)));
  return b;
}
function makeShadowBlobs(t: THREE.Texture, n = 8): THREE.Texture {
  const img = t.image as { data?: Uint8Array; width: number; height: number };
  if (!img?.data) return t;
  const S = img.width;
  const k = Math.floor(S / n);
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let a = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) a += img.data[((y * k + j) * S + x * k + i) * 4 + 3];
      const o = (y * n + x) * 4;
      out.set([255, 255, 255, Math.min(255, Math.round((a / (k * k)) * 1.5))], o);
    }
  }
  const d = new THREE.DataTexture(out, n, n);
  d.magFilter = THREE.LinearFilter;
  d.minFilter = THREE.LinearFilter;
  d.generateMipmaps = false;
  d.wrapS = t.wrapS;
  d.wrapT = t.wrapT;
  d.needsUpdate = true;
  return d;
}

function coverageMips(t: THREE.Texture, cut: number): void {
  const img = t.image as { data: Uint8Array; width: number; height: number };
  const cover = (d: Uint8Array, sc: number) => {
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] * sc > cut * 255) n++;
    return n / (d.length / 4);
  };
  const target = cover(img.data, 1);
  const mips: { data: Uint8Array; width: number; height: number }[] = [img];
  let src = img;
  while (src.width > 1) {
    const w = src.width >> 1;
    const d = new Uint8Array(w * w * 4);
    for (let y = 0; y < w; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) sum += src.data[((2 * y + oy) * src.width + 2 * x + ox) * 4 + c];
          d[o + c] = sum >> 2;
        }
      }
    }
    // Échelle de l'alpha (dichotomie) pour retrouver la couverture du niveau 0.
    let lo = 0.5;
    let hi = 4;
    for (let it = 0; it < 12; it++) {
      const m = (lo + hi) / 2;
      if (cover(d, m) < target) lo = m;
      else hi = m;
    }
    const sc = (lo + hi) / 2;
    const out = new Uint8Array(d);
    for (let i = 3; i < out.length; i += 4) out[i] = Math.min(255, Math.round(d[i] * sc));
    const lvl = { data: out, width: w, height: w };
    mips.push(lvl);
    src = { data: d, width: w, height: w };
  }
  t.mipmaps = mips as unknown as THREE.Texture['mipmaps'];
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
}

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Texture photo CC0 (Poly Haven, téléchargée au déploiement dans public/textures/) ramenée à une
 * moyenne grise : chaque canal est divisé par sa moyenne, la teinte vient ensuite des couleurs du
 * relief comme pour la texture calculée. Rend null si le fichier manque (repli sur le calcul).
 */
const photoMemo = new Map<string, Promise<THREE.CanvasTexture | null>>();
/** Photo Poly Haven mise en cache entre les mondes (0.9.1). */
function photoTexture(name: string, size: number, mean: number): Promise<THREE.CanvasTexture | null> {
  const key = `${name}:${size}:${mean}`;
  let p = photoMemo.get(key);
  if (!p) photoMemo.set(key, (p = makePhotoTexture(name, size, mean)));
  return p;
}
async function makePhotoTexture(name: string, size: number, mean: number): Promise<THREE.CanvasTexture | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}textures/${name}.jpg`);
    if (!r.ok) return null;
    const img = await createImageBitmap(await r.blob());
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, size, size);
    img.close?.();
    const d = ctx.getImageData(0, 0, size, size);
    const px = d.data;
    const m = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) m[k] += px[i + k];
    const n = px.length / 4;
    for (let k = 0; k < 3; k++) m[k] = Math.max(1, m[k] / n);
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, (px[i + k] / m[k]) * mean);
    ctx.putImageData(d, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  } catch {
    return null;
  }
}

/**
 * Herbe en niveaux de gris légèrement verts (512 px pour 6 m) : fond bruité puis milliers de
 * brins courts clairs et sombres. La teinte vient des couleurs du relief ; le shader du sol
 * mélange deux échelles pour casser la répétition (voir `detailGround`).
 */
let groundTextureMemo: THREE.CanvasTexture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
function groundTexture(): THREE.CanvasTexture {
  return (groundTextureMemo ??= makeGroundTexture());
}
function makeGroundTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(7);
  return canvasTexture(512, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        // Bruit raccordable (la texture se répète) : somme sur un tore.
        const a = (x / s) * Math.PI * 2;
        const b = (y / s) * Math.PI * 2;
        const n = fbm(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + Math.cos(b) * 3, 3) * 0.4 + fbm(Math.sin(b) * 6 + 4, Math.cos(a) * 6, 2) * 0.3 + rnd() * 0.3;
        const v = 92 + n * 70;
        const i = (y * s + x) * 4;
        img.data[i] = v * 0.95;
        img.data[i + 1] = v;
        img.data[i + 2] = v * 0.86;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Brins : dessinés aussi décalés de ±s pour se raccorder aux bords.
    for (let k = 0; k < 9000; k++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const len = 4 + rnd() * 9;
      const ang = -Math.PI / 2 + (rnd() - 0.5) * 1.6;
      const g = rnd() < 0.55 ? 150 + rnd() * 80 : 50 + rnd() * 40;
      ctx.strokeStyle = `rgba(${g * 0.92},${g},${g * 0.78},${0.35 + rnd() * 0.4})`;
      ctx.lineWidth = 0.8 + rnd() * 1.1;
      for (const ox of [0, -s, s]) {
        for (const oy of [0, -s, s]) {
          const x0 = x + ox;
          const y0 = y + oy;
          if (x0 < -16 || x0 > s + 16 || y0 < -16 || y0 > s + 16) continue;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
          ctx.stroke();
        }
      }
    }
  });
}

/**
 * Sol : la texture est lue à deux échelles (6 m et ≈ 44 m) et modulée par une troisième
 * (≈ 300 m) : plus de motif répété visible, ni de près ni de loin.
 */
/**
 * Carte de couleurs du sol (lue par pixel d'après la position) : remplace la couleur des sommets
 * là où l'attribut aBlend vaut 1 (terrain, accotements au-delà de 15 m). Avant 0.6.9 la couleur
 * venait des sommets de la grille (≈ 18 m) : champs en marches d'escalier, « carrés » de teinte
 * et raccord visible avec les accotements.
 */
type ColourMap = {
  value: THREE.Texture | null;
  box: THREE.Vector4;
  /** Photo IGN HD (0.18.8) : détail des parcelles au-delà de 150 m (haies, chemins, bords de champs). */
  ortho?: { value: THREE.Texture | null };
  obox?: THREE.Vector4;
};
/** Herbe et litière PBR du sol (0.7.1). */
type GroundPbr = { g: PbrSet; l: PbrSet };

/** Réglages de saison du sol (0.6.16) : teinte, limite de la neige (hauteur affichée), feuilles mortes. */
const SEASON_U = {
  /** Teinte de la roche (0.23.31) : granite rouge des calanques de Piana. */
  uRockTint: { value: new THREE.Vector3(1, 1, 1) },
  uSeaTint: { value: new THREE.Vector3(1, 1, 1) },
  uSnowY: SNOW_Y,
  uLitter: { value: 0 },
  /** Cultures (0.13.10) : 0 hiver (labours), 1 printemps (jeunes pousses), 2 été (blés mûrs,
   *  lavande en fleur), 3 automne (chaumes). `uLav` : 1 en Provence (champs de lavande). */
  uCrop: { value: 2 },
  uLav: { value: 0 },
};

function detailGround(mat: THREE.MeshLambertMaterial, cm?: ColourMap, pbr?: GroundPbr | null): void {
  if (pbr) {
    // Herbe photo PBR (couleur + relief) ; litière (aiguilles de pin ou sous-bois) sous les arbres,
    // dosée par le canal alpha de la carte de couleurs (0.7.1).
    mat.map = pbr.g.c;
    mat.normalMap = pbr.g.n;
    pbr.g.c.repeat.set(2, 2);
    pbr.g.n.repeat.set(2, 2);
    mat.normalScale.set(0.85, 0.85);
  }
  mat.onBeforeCompile = (sh) => {
    if (pbr) {
      sh.uniforms.uGMean = { value: pbr.g.mean };
      sh.uniforms.uLMean = { value: pbr.l.mean };
      sh.uniforms.uLitC = { value: pbr.l.c };
      sh.uniforms.uLitN = { value: pbr.l.n };
    }
    const useCm = !!cm?.value;
    if (useCm) {
      sh.uniforms.uCm = cm;
      sh.uniforms.uCmBox = { value: cm!.box };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aBlend;\nvarying float vBlend;\nvarying vec2 vCm;\nuniform vec4 uCmBox;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlend = aBlend;\nvec4 cmW = modelMatrix * vec4(position, 1.0);\nvCm = (cmW.xz - uCmBox.xy) / uCmBox.zw;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uCm;\nvarying float vBlend;\nvarying vec2 vCm;');
      if (cm!.ortho?.value) {
        sh.uniforms.uOr = cm!.ortho;
        sh.uniforms.uOrBox = { value: cm!.obox };
        sh.uniforms.uOrPx = { value: (cm!.ortho.value.image as { width?: number })?.width ?? 2048 };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform vec4 uOrBox;\nvarying vec2 vOr;')
          .replace('vCm = (cmW.xz', 'vOr = (cmW.xz - uOrBox.xy) / uOrBox.zw;\nvOr.y = 1.0 - vOr.y;\nvCm = (cmW.xz');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uOr;\nuniform float uOrPx;\nvarying vec2 vOr;');
      }
    }
    const useOr = useCm && !!cm?.ortho?.value;
    if (pbr) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uGMean;\nuniform vec3 uLMean;\nuniform sampler2D uLitC;\nuniform sampler2D uLitN;');
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <color_fragment>',
      `float gLit = 0.0;
      float gNearF = 1.0 - smoothstep(300.0, 420.0, length(vViewPosition));
      // 0.22.38 : bruit de texture avec dérivées prises ici (hors des conditions : sur le GPU Apple,
      // une lecture dans une branche qui varie d'un pixel à l'autre a un mipmap indéfini).
      vec2 gPx = dFdx(vRkP.xz) * ${(1 / NOISE_CELLS).toFixed(6)}, gPy = dFdy(vRkP.xz) * ${(1 / NOISE_CELLS).toFixed(6)};
      #define GNZ(p, s) textureGrad(uNz, (p) * ${(1 / NOISE_CELLS).toFixed(6)}, gPx * (s), gPy * (s))
      #ifdef USE_MAP
        // 0.22.46 : même chose pour l'herbe et la litière, lues seulement de près ou là où il y en a.
        vec2 gMx = dFdx(vMapUv), gMy = dFdy(vMapUv);
      #endif
      #ifdef USE_COLOR
        vec3 gBase = vColor.rgb;
        ${useCm ? 'vec4 gCm = texture2D(uCm, vCm);\n        gBase = mix(gBase, gCm.rgb, vBlend);\n        gLit = gCm.a * vBlend;' : ''}
        ${useOr ? `// Couleurs réelles au loin (0.18.8) : le détail de la photo HD (rapport à sa version floue
        // à ~80 m) module la carte de couleurs au-delà de 150 m : haies, chemins, bords de parcelles.
        {
          float orF = smoothstep(120.0, 260.0, length(vViewPosition)) * vBlend * (1.0 - gLit * 0.6);
          vec2 orG = fwidth(vOr) * uOrPx;
          if (orF > 0.01) {
            // Niveau de mipmap choisi à la main : la vue rasante prend sinon un niveau trop flou.
            float orLod = max(0.0, log2(max(min(orG.x, orG.y) * 1.6, 1e-3)));
            vec3 orH = textureLod(uOr, vOr, orLod).rgb;
            vec3 orL = textureLod(uOr, vOr, max(orLod + 2.5, 4.0)).rgb;
            vec3 orD = clamp((orH + 0.02) / (orL + 0.02), vec3(0.5), vec3(1.7));
            // Plus de contraste de luminance que de teinte (la photo est terne et bleutée).
            float orY = dot(orD, vec3(0.3, 0.59, 0.11));
            orD = pow(mix(vec3(orY), orD, 0.6), vec3(1.35));
            gBase *= mix(vec3(1.0), orD, orF);
          }
        }` : ''}
        ${pbr ? `// Plaques plus sèches (paille) à grande échelle, hors sous-bois.
        // 0.22.37 : bruits lus dans la texture partagée (noisetex.ts) au lieu de 12 hachages.
        vec4 gNz1 = texture2D(uNz, vRkP.xz * ${(0.011 / NOISE_CELLS).toFixed(7)});
        float gDry = smoothstep(0.45, 0.85, gNz1.r) * (1.0 - gLit) * 0.6;
        gBase = mix(gBase, gBase * vec3(1.2, 1.02, 0.62), gDry);
        // Nuances (0.8.13) : vert froid plus sombre ↔ vert jaune, à deux échelles, un peu moins saturé.
        float gV1 = texture2D(uNz, vRkP.xz * ${(0.043 / NOISE_CELLS).toFixed(7)} + vec2(0.31, 0.77)).g;
        float gV2 = texture2D(uNz, vRkP.xz * ${(0.19 / NOISE_CELLS).toFixed(7)} + vec2(0.94, 0.13)).b;
        vec3 gVar = mix(vec3(0.8, 0.9, 0.84), vec3(1.12, 1.05, 0.78), gV1) * (0.86 + 0.28 * gV2);
        gBase *= mix(gVar, vec3(1.0), gLit);
        gBase = mix(vec3(dot(gBase, vec3(0.3, 0.59, 0.11))), gBase, 0.86);
        // Champs cultivés (0.13.10) : parcelles d'environ 170 m (bords ondulés), rangs ou sillons
        // orientés au hasard, seulement sur les teintes de terre ou de culture de la photo, loin de
        // la route ; blés dorés l'été, lavande en Provence. Fondus quand les rangs deviennent trop fins.
        {
          float gFar = ${useCm ? 'vBlend' : '1.0'};
          float ratio = gBase.g / max(0.02, gBase.r);
          // 0.22.18 : facteurs bon marché d'abord (majorant exact de gCrop) : sur l'herbe verte, ni
          // bruit de parcelle ni hachage.
          float gPre = max(1.0 - smoothstep(1.04, 1.2, ratio), step(0.5, uLav)) * gFar * (1.0 - gLit) * smoothstep(0.93, 0.985, vRkN.y);
          float gCrop = 0.0;
          vec2 ci = vec2(0.0);
          float ch = 0.0, lav = 0.0;
          if (gPre > 0.01) {
            vec2 cpP = vRkP.xz / 170.0 + GNZ(vRkP.xz * 0.004, 0.004).rg * 0.8;
            ci = floor(cpP);
            ch = rkH(ci + 0.37);
            lav = step(0.5, uLav) * step(0.6, rkH(ci + 4.4));
            // 0.13.27 : seulement les teintes franchement terre ou paille (des prés clairs de Dordogne
            // se couvraient de rangs) ; une parcelle sur deux au plus.
            float tilled = max(1.0 - smoothstep(1.04, 1.2, ratio), lav);
            gCrop = step(0.5, ch) * tilled * gFar * (1.0 - gLit) * smoothstep(0.93, 0.985, vRkN.y);
          }
          if (gCrop > 0.01) {
            float ang = rkH(ci + 1.7) * 3.14159;
            vec2 dir = vec2(cos(ang), sin(ang));
            float pitch = lav > 0.5 ? 1.5 : (ch > 0.75 ? 0.8 : 0.42);
            float tt = dot(vRkP.xz, dir) / pitch;
            float fade = 1.0 - smoothstep(0.18, 0.5, fwidth(tt));
            float row = 0.5 + 0.5 * cos(6.2832 * tt);
            float kind = rkH(ci + 9.1);
            vec3 col = gBase;
            if (lav > 0.5) {
              // Lavande : touffes gris-vert en rangs, violettes en été, terre claire entre les rangs.
              vec3 bush = mix(vec3(0.3, 0.34, 0.27), vec3(0.36, 0.22, 0.52), step(1.5, uCrop) * step(uCrop, 2.5));
              col = mix(vec3(0.45, 0.38, 0.28), bush, smoothstep(0.35, 0.75, row));
              gBase = mix(gBase, col, gCrop * mix(0.55, 0.95, fade));
            } else {
              if (uCrop > 1.5 && uCrop < 2.5 && kind < 0.45) col = mix(gBase, vec3(0.58, 0.46, 0.22), 0.55);
              else if (uCrop > 0.5 && uCrop < 1.5 && kind < 0.5) col = mix(gBase, vec3(0.3, 0.42, 0.16), 0.4 * row);
              else if (uCrop < 0.5 || uCrop > 2.5) col = mix(gBase, vec3(0.32, 0.25, 0.18), 0.35);
              gBase = mix(gBase, col, gCrop * 0.8);
              gBase *= mix(1.0, 0.8 + 0.28 * row, gCrop * fade);
            }
          }
        }
        float gC = texture2D(map, vMapUv * 0.021 + vec2(0.57, 0.13)).g / uGMean.g;
        // 0.22.5 : au-delà de ~400 m le grain de l'herbe (tuile de 1,5 m) n'est plus que sa
        // moyenne (1 après division) : textures non lues. Litière lue seulement là où il y en a.
        vec3 gDet = vec3(1.0);
        if (gNearF > 0.0) {
          vec3 gA = textureGrad(map, vMapUv, gMx, gMy).rgb / uGMean;
          vec3 gB = textureGrad(map, vMapUv * 0.31 + vec2(0.37, 0.11), gMx * 0.31, gMy * 0.31).rgb / uGMean;
          vec3 gNd = mix(gA, gB, 0.45);
          if (gLit > 0.002) {
            vec3 lA = textureGrad(uLitC, vMapUv * 0.75 + vec2(0.21, 0.63), gMx * 0.75, gMy * 0.75).rgb / uLMean;
            vec3 lB = textureGrad(uLitC, vMapUv * 0.23 + vec2(0.71, 0.29), gMx * 0.23, gMy * 0.23).rgb / uLMean;
            gNd = mix(gNd, mix(lA, lB, 0.4), gLit);
          }
          gDet = mix(vec3(1.0), gNd, gNearF);
        }
        // 0.3 : niveau de l'ancienne texture photo (moyenne 140/255 en sRGB, × macro), sur lequel la palette est réglée.
        // Herbe : luminance bornée et teinte réduite (les zones de terre de la photo d'herbe, divisées par
        // une moyenne verte, faisaient des taches orange) ; litière : teinte 0,5.
        float gL = dot(gDet, vec3(0.333));
        gDet = vec3(clamp(1.0 + (gL - 1.0) * mix(0.6, 1.0, gLit), 0.62, 1.3)) + clamp(gDet - gL, -0.35, 0.35) * mix(0.25, 0.5, gLit);
        gDet *= 0.24 + 0.06 * gC;
        diffuseColor.rgb *= gBase * gDet;` : 'diffuseColor.rgb *= gBase;'}
        ${useCm ? `// Forêt au loin (0.13.25) : le sol des bois (litière) prend la teinte de la canopée, en
        // nappes irrégulières ; les quelques arbres lointains ne suffisent pas à couvrir un versant.
        {
          float gFc = gLit * smoothstep(110.0, 420.0, length(vRkP - cameraPosition)) * smoothstep(0.35, 0.55, vRkN.y);
          if (gFc > 0.01) {
            vec4 cnA = GNZ(vRkP.xz * 0.021, 0.021);
            float cn = cnA.r * 0.6 + GNZ(vRkP.xz * 0.09 + 3.1, 0.09).g * 0.4;
            vec3 can = mix(vec3(0.03, 0.062, 0.022), vec3(0.065, 0.105, 0.035), cn) * (0.75 + 0.5 * smoothstep(0.3, 0.7, GNZ(vRkP.xz * 0.2 + 7.7, 0.2).b));
            // Hiver : feuillus nus (gris-brun) mêlés aux persistants ; automne : touches rousses.
            can = mix(can, vec3(0.07, 0.058, 0.045) * (0.8 + 0.4 * cn), (1.0 - step(0.5, uCrop)) * 0.55 * smoothstep(0.3, 0.6, GNZ(vRkP.xz * 0.033 + 2.7, 0.033).a));
            can = mix(can, vec3(0.13, 0.065, 0.02), step(2.5, uCrop) * 0.5 * smoothstep(0.4, 0.75, cnA.b));
            diffuseColor.rgb = mix(diffuseColor.rgb, can, gFc * 0.9);
          }
        }` : ''}
      #endif`,
    );
    if (pbr) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', '')
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec2 gNx = dFdx(vNormalMapUv), gNy = dFdy(vNormalMapUv);
          vec3 gNg = gNearF > 0.0 ? textureGrad(normalMap, vNormalMapUv, gNx, gNy).xyz * 2.0 - 1.0 : vec3(0.0, 0.0, 1.0);
          if (gLit > 0.002 && gNearF > 0.0) gNg = mix(gNg, textureGrad(uLitN, vNormalMapUv * 0.75 + vec2(0.21, 0.63), gNx * 0.75, gNy * 0.75).xyz * 2.0 - 1.0, gLit);
          vec3 mapN = mix(vec3(0.0, 0.0, 1.0), gNg, gNearF);
          // Herbe projetée de haut : sur les talus raides elle s'étirait en traits verticaux (0.13.27).
          mapN.xy *= normalScale * smoothstep(0.55, 0.85, vRkN.y);
          normal = normalize(tbn * mapN);
          #endif`,
        );
    }
    // Roche sur les fortes pentes (montagne) : projection verticale (pas d'herbe étirée), strates.
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRkN;\nvarying vec3 vRkP;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvRkN = normalize(mat3(modelMatrix) * objectNormal);')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRkP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    Object.assign(sh.uniforms, SEASON_U);
    sh.uniforms.uNz = { value: noiseTexture() };
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uNz;
        uniform vec3 uSeaTint;
        uniform vec3 uRockTint;
        uniform float uSnowY;
        uniform float uLitter;
        uniform float uCrop;
        uniform float uLav;
        varying vec3 vRkN;
        varying vec3 vRkP;
        float rkH(vec2 p) { return fract(sin(dot(mod(p, 289.0), vec2(127.1, 311.7))) * 43758.5453); }
        float rkN(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rkH(i), rkH(i + vec2(1.0, 0.0)), f.x), mix(rkH(i + vec2(0.0, 1.0)), rkH(i + 1.0), f.x), f.y);
        }
        float rkS(vec2 p) { return rkN(vec2(p.x * 0.35, p.y * 2.2)) * 0.55 + rkN(p * 1.3) * 0.3 + rkN(p * 5.1) * 0.15; }`,
      )
      .replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
        diffuseColor.rgb *= uSeaTint;
        // Feuilles mortes (automne) : taches rousses sur le sol plat.
        if (uLitter > 0.0) {
          // 0.13.25 : feuilles éparses (grain fin) brun-roux éteint au lieu de plaques orange vif.
          float lf = smoothstep(0.55, 0.85, rkN(vRkP.xz * 1.9)) * smoothstep(0.45, 0.8, rkN(vRkP.xz * 14.0)) * uLitter * smoothstep(0.85, 0.95, vRkN.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.085, 0.03) * (0.6 + 0.7 * rkN(vRkP.xz * 31.0)), clamp(lf * 1.3, 0.0, 0.6));
        }
        // 0.29.7 : pelouse d'alpage (Emparis) : terre à nu et cailloux dans l'herbe rase, de près.
        #ifdef RB_ALP
        {
          float alNear = (1.0 - smoothstep(14.0, 38.0, length(vRkP - cameraPosition))) * smoothstep(0.85, 0.95, vRkN.y);
          if (alNear > 0.0) {
            float terre = smoothstep(0.56, 0.74, rkN(vRkP.xz * 0.55) * 0.6 + rkN(vRkP.xz * 2.1 + 5.2) * 0.4);
            float grain = rkN(vRkP.xz * 9.0);
            float caillou = smoothstep(0.84, 0.9, rkN(vRkP.xz * 13.0 + 11.0)) * smoothstep(0.4, 0.6, rkN(vRkP.xz * 0.8 + 2.0));
            vec3 al = diffuseColor.rgb * (0.82 + 0.36 * grain);
            al = mix(al, vec3(0.13, 0.095, 0.06) * (0.7 + 0.7 * grain), terre * 0.55);
            al = mix(al, vec3(0.15, 0.14, 0.12), caillou * 0.8);
            diffuseColor.rgb = mix(diffuseColor.rgb, al, alNear);
          }
        }
        #endif
        // 0.30.3 : vieille ville de Sarlat : dalles de pierre blonde en rangs décalés, joints sombres
        // de près, à la place de l'herbe.
        #ifdef RB_DALLES
        {
          float inTown = 1.0 - smoothstep(200.0, 235.0, length(vRkP.xz - vec2(-570.0, -400.0)));
          if (inTown > 0.0) {
            float row = floor(vRkP.z / 0.55);
            vec2 q = vec2(vRkP.x / 0.85 + mod(row, 2.0) * 0.5 + rkN(vec2(row * 3.7, 0.5)), vRkP.z / 0.55);
            vec2 f = fract(q);
            float joint = max(1.0 - smoothstep(0.02, 0.07, min(f.x, 1.0 - f.x) * 1.5), 1.0 - smoothstep(0.02, 0.07, min(f.y, 1.0 - f.y)));
            float near = 1.0 - smoothstep(18.0, 45.0, length(vRkP - cameraPosition));
            float one = fract(sin(dot(floor(q), vec2(12.99, 78.23))) * 437.5);
            vec3 st = vec3(0.3, 0.245, 0.165) * (0.86 + 0.28 * mix(0.5, one, near)) * (0.9 + 0.2 * rkN(vRkP.xz * 1.7));
            diffuseColor.rgb = mix(diffuseColor.rgb, st * (1.0 - 0.45 * joint * near), inTown);
          }
        }
        #endif
        // 0.13.25 : un versant boisé reste boisé (la roche ne prend que les pentes nues ou les falaises).
        // 0.22.5 : bruit de la roche calculé seulement sur les pentes.
        float rk = (1.0 - smoothstep(0.66, 0.84, vRkN.y)) * (1.0 - 0.9 * smoothstep(0.15, 0.45, gLit) * smoothstep(0.35, 0.55, vRkN.y));
        if (rk > 0.0) rk *= 0.75 + 0.5 * GNZ(vRkP.xz * 0.08 + 1.9, 0.08).r;
        if (rk > 0.01) {
          vec3 an = abs(vRkN);
          float r = (rkS(vRkP.xy) * an.z + rkS(vRkP.zy) * an.x) / max(0.001, an.x + an.z);
          // 0.13.26 : calcaire gris (les talus taillés sortaient presque noirs).
          vec3 rc = mix(vec3(0.075, 0.072, 0.066), vec3(0.2, 0.19, 0.17), r) * (0.8 + 0.25 * GNZ(vRkP.xz * 0.03 + 4.3, 0.03).g);
          // 0.13.27 : bancs horizontaux (épaisseurs inégales), fissures verticales et blocs, éboulis
          // clairs au pied des talus (pente moins forte) : fini les grandes dalles lisses.
          // 0.23.28 : un seul axe (le mélange pondéré de x et z, à 2 km de l'origine, rayait les talus
          // courbes).
          float hz = an.z > an.x ? vRkP.x : vRkP.z + 137.0;
          float bank = rkN(vec2(hz * 0.04, vRkP.y * 0.55 + rkN(vec2(hz * 0.02, 1.3)) * 2.0));
          rc *= 0.78 + 0.4 * smoothstep(0.25, 0.75, bank);
          float crack = smoothstep(0.86, 0.95, rkN(vec2(hz * 1.6, vRkP.y * 0.25)));
          float seam = 1.0 - smoothstep(0.0, 0.08, abs(fract(vRkP.y * 0.55 + rkN(vec2(hz * 0.05, 0.0)) * 1.5) - 0.5) - 0.42);
          rc *= 1.0 - 0.4 * max(crack, seam * 0.4);
          float scree = smoothstep(0.62, 0.78, vRkN.y) * smoothstep(0.35, 0.7, rkN(vRkP.xz * 1.8));
          rc = mix(rc, vec3(0.23, 0.22, 0.2) * (0.8 + 0.4 * rkN(vRkP.xz * 6.0)), scree * 0.6);
          // 0.23.26 : coulées ocre et touffes accrochées aux vires (les tranchées étaient des murs gris).
          rc = mix(rc, rc * vec3(1.45, 1.15, 0.78), smoothstep(0.45, 0.75, rkN(vec2(hz * 0.09, vRkP.y * 0.16))) * 0.8);
          float tuft = smoothstep(0.55, 0.72, rkN(vec2(hz * 0.3, vRkP.y * 0.55) + 7.3)) * smoothstep(0.35, 0.65, rkN(vec2(hz * 1.8, vRkP.y * 2.4)));
          rc = mix(rc, vec3(0.045, 0.07, 0.028) * (0.6 + 0.9 * rkN(vec2(hz, vRkP.y) * 6.0)), tuft * 0.9);
          // 0.23.48 : blocs et grain nets, terre et mousse en plaques (les talus ressemblaient à de la tôle).
          float grain = rkN(vec2(hz * 3.7, vRkP.y * 4.3));
          // Facettes irrégulières (deux bruits seuillés), sans lignes droites : la grille faisait mur de briques.
          vec2 bk = vec2(hz * 0.8 + vRkP.y * 0.7, vRkP.y * 1.7 - hz * 0.35);
          float f1 = smoothstep(0.47, 0.53, rkN(bk + rkN(bk * 2.3) * 0.9));
          float f2 = smoothstep(0.47, 0.53, rkN(bk * 1.9 + 4.7 + rkN(bk * 0.8) * 1.4));
          rc *= (0.74 + 0.3 * f1 + 0.24 * f2) * (0.8 + 0.4 * grain);
          float moss = smoothstep(0.5, 0.68, rkN(vec2(hz * 0.35, vRkP.y * 0.6) + 2.1) * 0.65 + rkN(vec2(hz * 2.4, vRkP.y * 2.9)) * 0.35);
          rc = mix(rc, mix(vec3(0.15, 0.1, 0.055), vec3(0.085, 0.135, 0.04), smoothstep(0.35, 0.65, rkN(vec2(hz * 0.8, vRkP.y * 1.1) + 5.3))) * (0.6 + 0.9 * grain), moss * 0.85);
          // 0.29.6 : grain de près (sous 30 m) : cailloux de 8 cm, éclats et fissures fines ; les
          // parois au bord de la piste paraissaient floues (rien sous 30 cm).
          float rkNear = 1.0 - smoothstep(12.0, 30.0, length(vRkP - cameraPosition));
          if (rkNear > 0.0) {
            vec2 fp = vec2(hz + vRkP.y * 0.31, vRkP.y * 1.3 - hz * 0.17);
            float p1 = rkN(fp * 6.5 + rkN(fp * 2.2) * 2.0), p2 = rkN(fp * 19.0 + 3.7);
            float fis = 1.0 - smoothstep(0.0, 0.05, abs(rkN(fp * vec2(2.6, 1.7) + 9.1) - 0.5));
            float det = (0.55 + 0.6 * smoothstep(0.3, 0.7, p1) + 0.45 * p2) * (1.0 - 0.22 * fis * p2);
            rc *= mix(1.0, det, rkNear);
          }
          // 0.23.28 : neige accrochée aux vires au-dessus de la limite (roche noire au milieu du blanc).
          if (uSnowY < 1e8) rc = mix(rc, vec3(0.42, 0.44, 0.48), smoothstep(0.42, 0.7, rkN(vec2(hz * 0.22, vRkP.y * 1.3) + 3.1)) * smoothstep(uSnowY - 20.0, uSnowY + 30.0, vRkP.y) * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, rc * uRockTint, clamp(rk, 0.0, 1.0));
        }
        // Neige au-dessus de la limite (bord irrégulier), seulement là où elle tient (pentes douces).
        // 0.22.3 : rien à calculer sans neige (uSnowY ≥ 1e8 hors hiver).
        float sn = 0.0;
        if (uSnowY < 1e8) sn = smoothstep(uSnowY - 20.0, uSnowY + 30.0, vRkP.y + (rkN(vRkP.xz * 0.02) - 0.5) * 70.0) * smoothstep(0.55, 0.78, vRkN.y);
        // 0.13.27 : neige moins plate : congères (ondulations de 6–20 m), grain, herbes et pierres qui
        // percent en bord de couche, neige tassée et salie près de la route (accotements).
        if (sn > 0.0) {
          float drift = rkN(vRkP.xz * 0.09 + vec2(4.2, 1.7)) * 0.6 + rkN(vRkP.xz * 0.33) * 0.4;
          vec3 snc = vec3(0.46, 0.48, 0.52) * (0.86 + 0.16 * drift) * (0.95 + 0.05 * rkN(vRkP.xz * 7.0));
          snc = mix(snc, snc * vec3(0.86, 0.9, 1.0), (1.0 - smoothstep(0.3, 0.55, drift)) * 0.6);
          float pierce = smoothstep(0.62, 0.8, rkN(vRkP.xz * 2.3)) * (1.0 - smoothstep(0.6, 1.0, sn)) + smoothstep(0.82, 0.95, rkN(vRkP.xz * 4.1)) * 0.35;
          ${useCm ? 'float slush = (1.0 - vBlend) * smoothstep(0.4, 0.8, rkN(vRkP.xz * 0.7));\n          snc = mix(snc, vec3(0.2, 0.19, 0.17), slush * 0.55);' : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, snc, sn * (1.0 - pierce * 0.7));
        }`,
      );
    if (!pbr) sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        vec3 gA = texture2D( map, vMapUv ).rgb;
        vec3 gB = texture2D( map, vMapUv * 0.137 + vec2( 0.31, 0.71 ) ).rgb;
        float gC = texture2D( map, vMapUv * 0.021 + vec2( 0.57, 0.13 ) ).g;
        diffuseColor.rgb *= mix( gA, gB, 0.42 ) * ( 0.72 + gC * 1.6 );
      #endif`,
    );
  };
  mat.customProgramCacheKey = () => (cm?.value ? (cm.ortho?.value ? 'ground-cm-or11' : 'ground-cm-rk17') : 'ground-rk17') + (pbr ? '-pbr' : '');
}

/** Bordure de terre et gravillons, bord extérieur déchiqueté (u : côté route → champ). */
let dirtEdgeTextureMemo: THREE.CanvasTexture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
function dirtEdgeTexture(): THREE.CanvasTexture {
  return (dirtEdgeTextureMemo ??= makeDirtEdgeTexture());
}
function makeDirtEdgeTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(19);
  const W = 128;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const t = (y / H) * Math.PI * 2;
    // Limite extérieure variable le long de la route (raccordée en v), plus des dents fines.
    const outer = 0.5 + (fbm(Math.cos(t) * 5 + 3, Math.sin(t) * 5, 3) - 0.5) * 0.75 + (fbm(Math.cos(t) * 40, Math.sin(t) * 40 + 9, 2) - 0.5) * 0.2;
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const i = (y * W + x) * 4;
      const grit = rnd();
      const n = fbm(x / 9, y / 9, 3);
      // Terre gris-brun, petits cailloux, plus sombre contre l'asphalte (poussière, humidité).
      let r = 96 + n * 34;
      let g = 86 + n * 28;
      let b = 70 + n * 22;
      if (grit > 0.93) { r += 34; g += 32; b += 30; } else if (grit < 0.07) { r -= 22; g -= 20; b -= 16; }
      const shade = 0.8 + Math.min(1, u * 3) * 0.2;
      img.data[i] = r * shade;
      img.data[i + 1] = g * shade;
      img.data[i + 2] = b * shade;
      const edge = 1 - (u - outer) * 7 + (grit - 0.5) * 0.9;
      img.data[i + 3] = u < 0.1 || edge > 0.5 ? 255 : 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Bordure de terre : garde la découpe (alpha) et l'assombrissement de la texture calculée, le grain
 * vient du sable PBR projeté en coordonnées monde (1,7 m), moins saturé (0.7.1).
 */
function sandEdge(mat: THREE.MeshLambertMaterial, sand: PbrSet, chalk = false): void {
  if (chalk) mat.defines = { RB_CHALK: '' };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSaC = { value: sand.c };
    sh.uniforms.uSaM = { value: sand.mean };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSaW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSaW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uSaC;\nuniform vec3 uSaM;\nvarying vec2 vSaW;\nfloat saH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat saN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(saH(i), saH(i + vec2(1.0, 0.0)), f.x), mix(saH(i + vec2(0.0, 1.0)), saH(i + vec2(1.0, 1.0)), f.x), f.y); }')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 saA = texture2D(uSaC, vSaW / 1.7).rgb / uSaM;
        vec3 saB = texture2D(uSaC, vSaW.yx / 5.3 + vec2(0.31, 0.77)).rgb / uSaM;
        vec3 saD = mix(saA, saB, 0.35);
        saD = mix(vec3(dot(saD, vec3(0.333))), saD, 0.6);
        float saL = dot(diffuseColor.rgb, vec3(0.333));
        diffuseColor.rgb = vec3(0.19, 0.16, 0.12) * saD * (0.5 + 0.5 * saL / 0.14);
        #ifdef RB_CHALK
        {
          // Calcaire concassé des petites routes des Graves : cailloux, traînées, fondu vers le gravier.
          float near = 1.0 - smoothstep(0.03, 0.14, length(fwidth(vSaW)));
          // 0.23.88 : cailloux aux contours irréguliers (les cellules carrées faisaient un damier).
          vec2 sq = mat2(0.8, -0.6, 0.6, 0.8) * vSaW * 15.0;
          float st = saN(sq + 1.7 * vec2(saN(sq * 0.61), saN(sq * 0.53 + 7.0)));
          vec3 ck = vec3(0.43, 0.36, 0.23) * saD * (0.72 + 0.4 * saN(vSaW * 1.7) + 0.24 * saN(vSaW * 7.0)) * mix(1.0, 1.0 - 0.5 * (1.0 - smoothstep(0.2, 0.3, st)) + 0.32 * smoothstep(0.72, 0.8, st), near);
          float out_ = smoothstep(0.16, 0.3, vMapUv.x + 0.22 * (saN(vSaW * 2.3 + 11.0) - 0.5) + 0.06 * (saN(vSaW * 11.0) - 0.5));
          diffuseColor.rgb = mix(ck, diffuseColor.rgb * 1.35, out_);
        }
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => (chalk ? 'edge-chalk2' : 'edge-sand1');
}

/**
 * Rameaux feuillus sur fond transparent : 9 grappes (une tige, des feuilles pointues orientées
 * vers l'extérieur) séparées par des jours, contour très découpé. Deux couches : feuilles du fond
 * sombres, feuilles de devant claires, dessus des grappes éclairé. Teinte donnée par les couleurs
 * des sommets.
 */
let leafTextureMemo: THREE.Texture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
export function leafTexture(): THREE.Texture {
  return (leafTextureMemo ??= makeLeafTexture());
}
function makeLeafTexture(): THREE.Texture {
  const rnd = mulberry32(29);
  const t = cutoutTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const leaf = (x: number, y: number, ang: number, L: number, g: number, warm: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.fillStyle = `rgb(${g * 0.84 * warm},${g},${g * 0.58})`;
      // Feuille pointue : pétiole en 0, pointe en L.
      const w = L * (0.3 + rnd() * 0.12);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(L * 0.35, -w, L, 0);
      ctx.quadraticCurveTo(L * 0.35, w, 0, 0);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,225,0.16)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(L * 0.08, 0);
      ctx.lineTo(L * 0.85, 0);
      ctx.stroke();
      ctx.restore();
    };
    const C = s / 2;
    // Fond de grappe : feuilles sombres serrées au centre (pas de trou au milieu).
    for (let k = 0; k < 260; k++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.pow(rnd(), 0.7) * s * 0.3;
      leaf(C + Math.cos(a) * rr, C + Math.sin(a) * rr, rnd() * 6.28, 7 + rnd() * 6, 70 + rnd() * 45, 0.92);
    }
    const sprays: { x: number; y: number; a: number; len: number; tone: number }[] = [];
    for (let k = 0; k < 13; k++) {
      const a = (k / 13) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
      const d = s * (0.03 + rnd() * 0.08);
      sprays.push({ x: C + Math.cos(a) * d, y: C + Math.sin(a) * d, a: a + (rnd() - 0.5) * 0.5, len: s * (0.27 + rnd() * 0.13), tone: 0.85 + rnd() * 0.3 });
    }
    for (const layer of [0, 1]) {
      for (const sp of sprays) {
        const dx = Math.cos(sp.a);
        const dy = Math.sin(sp.a);
        if (layer === 1) {
          ctx.strokeStyle = 'rgba(70,55,35,0.6)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(sp.x + dx * sp.len * 0.9, sp.y + dy * sp.len * 0.9);
          ctx.stroke();
        }
        const n = layer === 0 ? 40 : 62;
        for (let k = 0; k < n; k++) {
          const f = Math.pow(rnd(), 0.75);
          const off = (rnd() - 0.5) * sp.len * 0.5 * (1 - f * 0.45);
          const x = sp.x + dx * sp.len * f - dy * off;
          const y = sp.y + dy * sp.len * f + dx * off;
          // Feuilles vers l'extérieur de la tige, un peu au hasard.
          const ang = sp.a + Math.sign(off || 1) * (0.4 + rnd() * 0.9) + (rnd() - 0.5) * 0.6;
          // Lumière d'en haut (y canvas vers le bas) : grappe plus claire dessus.
          const top = (C - y) / C;
          const base = layer === 0 ? 85 + rnd() * 50 : 135 + rnd() * 105;
          const g = Math.min(250, base * sp.tone * (1 + top * 0.18));
          leaf(x, y, ang, 7 + rnd() * 6, g, rnd() < 0.15 ? 1.1 : 0.92);
        }
      }
    }
  });
  coverageMips(t, 0.45);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * Branche de sapin vue de dessus (découpée) : rameau de la base (u = 0, côté tronc) à la pointe
 * (u = 1), aiguilles courtes de part et d'autre, enveloppe effilée, rameaux secondaires.
 */
let needleTextureMemo: THREE.Texture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
function needleTexture(): THREE.Texture {
  return (needleTextureMemo ??= makeNeedleTexture());
}
function makeNeedleTexture(): THREE.Texture {
  const rnd = mulberry32(53);
  const t = cutoutTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const cy = s / 2;
    const twig = (x0: number, y0: number, len: number, ang: number, width: number, depth: number) => {
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      const n = Math.floor(len / 1.6);
      for (let k = 0; k < n; k++) {
        const f = k / n;
        const x = x0 + dx * len * f;
        const y = y0 + dy * len * f;
        const w = width * (1 - f * 0.75);
        for (const side of [-1, 1]) {
          const a = ang + side * (0.75 + rnd() * 0.5);
          const L = w * (0.7 + rnd() * 0.5);
          const g = 70 + rnd() * 90 + (side < 0 ? 18 : -8) - depth * 20;
          ctx.strokeStyle = `rgb(${g * 0.78},${g},${g * 0.7})`;
          ctx.lineWidth = 1.1 + rnd() * 0.6;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgb(70,55,40)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + dx * len, y0 + dy * len);
      ctx.stroke();
    };
    // Rameaux secondaires d'abord (dessous), puis le rameau principal.
    for (let k = 0; k < 9; k++) {
      const f = 0.12 + k * 0.09;
      const side = k % 2 ? 1 : -1;
      const len = s * (0.5 - f * 0.38) * (0.8 + rnd() * 0.3);
      twig(s * f, cy, len, side * (0.6 + rnd() * 0.25), s * 0.07, 1);
    }
    twig(0, cy, s * 0.98, 0, s * 0.085, 0);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * Branches de sapin : cartes découpées disposées en verticilles autour du tronc, retombantes,
 * plus courtes vers la cime. Couleur : dessous et intérieur sombres, dessus et bout clairs.
 */
function needleBranches(levels: number, height: number, base: number, radius: number, green: THREE.Color, rnd: () => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const out = new THREE.Vector3();
  const side = new THREE.Vector3();
  const nv = new THREE.Vector3();
  for (let i = 0; i < levels; i++) {
    const f = i / (levels - 1);
    const y = base + f * (height - base);
    const r = radius * Math.pow(1 - f, 0.9) + 0.35;
    const count = Math.max(4, Math.round(8 - f * 3.5));
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + rnd() * 0.8 + i * 0.9;
      const droop = -(0.25 + rnd() * 0.25) * (1 - f * 0.6);
      out.set(Math.cos(a), droop, Math.sin(a)).normalize();
      side.set(-Math.sin(a), 0, Math.cos(a));
      // Carte un peu tournée autour du rameau (volume vu de côté).
      // 0.22.28 : inclinée de 25 à 55° (sens alterné) : à plat, vue du vélo, la carte n'était qu'un trait.
      side.applyAxisAngle(out, (k % 2 ? 1 : -1) * (0.45 + rnd() * 0.5));
      const L = r * (0.85 + rnd() * 0.3);
      const W = L * 0.5;
      const y0 = y + (rnd() - 0.5) * 0.3;
      const P = (u: number, v: number) => [out.x * L * u + side.x * W * v, y0 + out.y * L * u + side.y * W * v, out.z * L * u + side.z * W * v];
      const q = [P(0, -1), P(1, -1), P(1, 1), P(0, 1)];
      const quv = [[0, 0], [1, 0], [1, 1], [0, 1]];
      nv.set(out.x, 0.9, out.z).normalize();
      // × 5 (0.13.22) : texture grise (≈ 15 %) × vert sombre donnait ≈ 1 % de réflexion (branches noires).
      const shade = (0.55 + f * 0.45) * (0.9 + rnd() * 0.2) * 5;
      for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
        for (const o of order) {
          pos.push(...q[o]);
          uv.push(quv[o][0], quv[o][1]);
          nrm.push(nv.x, nv.y, nv.z);
          // Bout de branche plus clair que la base (lumière sur l'extérieur).
          const tip = 0.78 + quv[o][0] * 0.35;
          col.push(green.r * shade * tip, green.g * shade * tip, green.b * shade * tip);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/**
 * Enrobé (une tuile = largeur de la route × 12 m) : grain de gravillons clairs, traces de roues
 * plus sombres et lissées dans chaque voie, axe un peu plus clair (poussière), fissures fines,
 * lignes de rive et axe discontinu nets. Les reprises de goudron et les variations de teinte
 * à grande échelle sont ajoutées dans le shader (`roadPatches`), pour ne pas se répéter.
 */
let asphaltTextureMemo: THREE.CanvasTexture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
function asphaltTexture(): THREE.CanvasTexture {
  return (asphaltTextureMemo ??= makeAsphaltTexture());
}
function makeAsphaltTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(11);
  return canvasTexture(512, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    const tracks = [0.2, 0.36, 0.64, 0.8];
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const wear = fbm(x / 60, y / 25, 3);
        let tr = 0;
        for (const t of tracks) tr += Math.exp(-(((u - t) * 26) ** 2));
        const dust = Math.exp(-(((u - 0.5) * 9) ** 2)) + Math.exp(-(((u - 0.07) * 18) ** 2)) + Math.exp(-(((u - 0.93) * 18) ** 2));
        let g = 88 + wear * 20 - tr * 11 + dust * 8 + (rnd() - 0.5) * 24;
        // Gravillons : quelques grains nettement plus clairs ou plus sombres.
        const r = rnd();
        if (r < 0.035) g += 26 + rnd() * 30;
        else if (r < 0.06) g -= 18;
        const i = (y * s + x) * 4;
        img.data[i] = g + 2;
        img.data[i + 1] = g + 1;
        img.data[i + 2] = g;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Fissures : lignes brisées sombres, surtout près des bords et entre les traces.
    ctx.lineCap = 'round';
    for (let k = 0; k < 9; k++) {
      let x = s * (rnd() < 0.5 ? 0.08 + rnd() * 0.15 : 0.4 + rnd() * 0.5);
      let y = rnd() * s;
      ctx.strokeStyle = `rgba(24,24,22,${0.22 + rnd() * 0.18})`;
      ctx.lineWidth = 0.8 + rnd() * 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const steps = 6 + Math.floor(rnd() * 14);
      const dir = rnd() < 0.7 ? 0 : 1; // plutôt dans le sens de la route
      for (let j = 0; j < steps; j++) {
        x += dir ? 6 + rnd() * 8 : (rnd() - 0.5) * 7;
        y += dir ? (rnd() - 0.5) * 7 : 6 + rnd() * 9;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Lignes : rives continues, axe discontinu (3 m sur 12 m de tuile… ici 4,8 m).
    ctx.fillStyle = 'rgba(236,236,228,0.95)';
    ctx.fillRect(s * 0.035, 0, s * 0.02, s);
    ctx.fillRect(s * 0.945, 0, s * 0.02, s);
    ctx.fillRect(s * 0.4925, 0, s * 0.015, s * 0.4);
    // Usure de la peinture : quelques points d'enrobé visibles dans les lignes.
    for (let k = 0; k < 700; k++) {
      const lx = [0.035, 0.945, 0.4925][k % 3];
      const lw = k % 3 === 2 ? 0.015 : 0.02;
      const yy = rnd() * (k % 3 === 2 ? s * 0.4 : s);
      const g = 70 + rnd() * 40;
      ctx.fillStyle = `rgba(${g},${g},${g},0.55)`;
      ctx.fillRect(s * (lx + rnd() * lw), yy, 1.2, 1.2);
    }
  });
}

/**
 * Reprises de goudron (rectangles plus sombres d'une demi-chaussée, tous les ~23 m selon un
 * tirage) et variation lente de teinte le long de la route ; les lignes peintes ne changent pas.
 */
function roadPatches(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSnowY = SEASON_U.uSnowY;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aNarrow;\nattribute float aCobble;\nvarying float vNarrow;\nvarying float vDirt;\nvarying float vRdY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNarrow = aNarrow;\nvDirt = step(1.5, aCobble);\nvRdY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vNarrow;\nvarying float vDirt;\nvarying float vRdY;\nuniform float uSnowY;').replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        // Petite route : pas de marquage (la ligne est remplacée par l'asphalte d'un quart plus loin).
        float onL = step(0.026, vMapUv.x) * step(vMapUv.x, 0.064) + step(0.936, vMapUv.x) * step(vMapUv.x, 0.974) + step(0.484, vMapUv.x) * step(vMapUv.x, 0.516);
        if (vNarrow > 0.5 && (sampledDiffuseColor.g > 0.45 || onL > 0.5)) {
          vec4 alt = texture2D(map, vMapUv + vec2(vMapUv.x < 0.5 ? 0.2 : -0.2, 0.0));
          diffuseColor.rgb *= alt.rgb / max(sampledDiffuseColor.rgb, vec3(0.02));
          sampledDiffuseColor = alt;
        }
        float along = vMapUv.y * 12.0;
        float cell = floor(along / 23.0);
        float h1 = fract(sin(cell * 12.9898) * 43758.5453);
        float h2 = fract(sin(cell * 78.233) * 43758.5453);
        float h3 = fract(sin(cell * 39.425) * 43758.5453);
        float a = along - cell * 23.0;
        float a0 = h2 * 9.0;
        float inA = smoothstep(a0, a0 + 0.05, a) * (1.0 - smoothstep(a0 + 4.0 + h3 * 9.0, a0 + 4.05 + h3 * 9.0, a));
        float x0 = h3 < 0.5 ? 0.06 : 0.5;
        float inX = smoothstep(x0, x0 + 0.004, vMapUv.x) * (1.0 - smoothstep(x0 + 0.44, x0 + 0.444, vMapUv.x));
        float patchK = step(0.6, h1) * inA * inX;
        float slow = 0.5 + 0.5 * sin(along * 0.045 + sin(along * 0.011) * 3.0);
        float isLine = step(0.45, sampledDiffuseColor.g);
        diffuseColor.rgb *= mix(mix(1.0, 0.8, patchK) * (0.93 + 0.12 * slow), 1.0, isLine);
        // Chemin de terre (0.21.0) : beige, bandes roulées plus claires.
        if (vDirt > 0.5) {
          float trk = exp(-pow((vMapUv.x - 0.3) * 7.5, 2.0)) + exp(-pow((vMapUv.x - 0.7) * 7.5, 2.0));
          float gr = dot(sampledDiffuseColor.rgb, vec3(0.333));
          vec3 dc = vec3(0.26, 0.19, 0.11) * mix(0.82, 1.12, clamp(trk, 0.0, 1.0)) * (0.92 + 0.12 * slow) * (0.75 + 0.5 * gr);
          // 0.23.53 : graviers (bruit adouci à deux tailles, sans texture de plus), estompés au loin.
          vec2 gp = mat2(0.8, -0.6, 0.6, 0.8) * vec2(vMapUv.x * 40.0, along * 10.0);
          vec2 gi = floor(gp), gf = fract(gp);
          gf = gf * gf * (3.0 - 2.0 * gf);
          #define GH(c) fract(sin(dot(mod(c, 289.0), vec2(12.9898, 78.233))) * 43758.5453)
          float st = mix(mix(GH(gi), GH(gi + vec2(1.0, 0.0)), gf.x), mix(GH(gi + vec2(0.0, 1.0)), GH(gi + vec2(1.0, 1.0)), gf.x), gf.y);
          #undef GH
          dc *= mix(0.84 + 0.32 * st, 1.0, smoothstep(0.35, 1.0, fwidth(along * 10.0)));
          // Herbe sur les bords et, par endroits, au milieu (sans texture de plus).
          float eg = smoothstep(0.36, 0.48, abs(vMapUv.x - 0.5) + 0.04 * sin(along * 0.9) + 0.03 * sin(along * 0.23));
          float mg = (1.0 - smoothstep(0.04, 0.12, abs(vMapUv.x - 0.5))) * smoothstep(0.45, 0.65, 0.5 + 0.5 * sin(along * 0.037 + 1.3));
          // 0.22.33 : bande centrale en herbe rase claire, comme en haute (tache sombre avant).
          vec3 gm = mix(vec3(0.06, 0.08, 0.025), vec3(0.16, 0.18, 0.08), mg * (1.0 - eg)) * (0.8 + 0.4 * gr);
          diffuseColor.rgb = mix(dc, gm, max(eg, mg * 0.65));
          if (uSnowY < 1e8) {
            float lip = smoothstep(0.3, 0.45, abs(vMapUv.x - 0.5) + 0.05 * sin(along * 2.3 + 1.7 * sin(along * 0.7)) + 0.04 * sin(along * 5.1 + vMapUv.x * 23.0));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.6, 0.66), smoothstep(uSnowY - 20.0, uSnowY + 30.0, vRdY) * lip);
          }
        }
      }`,
    );
  };
  mat.customProgramCacheKey = () => 'road11';
}

/**
 * Touffe d'herbe (et fleurs) : brins clairs presque neutres sur fond transparent ; la teinte
 * vient de la couleur du sol au pied de la touffe (couleur d'instance), pour qu'elle s'y fonde.
 */
const grassMemo = new Map<boolean, THREE.Texture>();
function grassTexture(flowers: boolean): THREE.Texture {
  let t = grassMemo.get(flowers);
  if (!t) grassMemo.set(flowers, (t = makeGrassTexture(flowers)));
  return t;
}
function makeGrassTexture(flowers: boolean): THREE.Texture {
  const rnd = mulberry32(flowers ? 23 : 17);
  return cutoutTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    // Brin effilé (forme pleine, pas un trait) : large au pied, pointe fine, courbé.
    const blade = (x: number, h: number, lean: number, w: number, col: string) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x - w, s);
      ctx.quadraticCurveTo(x - w * 0.6 + lean * 0.3, s - h * 0.6, x + lean, s - h);
      ctx.quadraticCurveTo(x + w * 0.6 + lean * 0.3, s - h * 0.6, x + w, s);
      ctx.fill();
    };
    // Fond : brins courts et sombres ; devant : brins longs, quelques-uns secs (paille).
    for (let i = 0; i < 90; i++) {
      const g = 95 + rnd() * 60;
      blade(s * (0.05 + rnd() * 0.9), s * (0.2 + rnd() * 0.35), (rnd() - 0.5) * s * 0.25, 1.5 + rnd() * 2, `rgb(${g * 0.9},${g},${g * 0.7})`);
    }
    for (let i = 0; i < 150; i++) {
      const dry = rnd() < 0.12;
      const g = 150 + rnd() * 100;
      const col = dry ? `rgb(${g * 1.05},${g * 0.95},${g * 0.62})` : `rgb(${g * 0.9},${g},${g * 0.74})`;
      blade(s * (0.05 + rnd() * 0.9), s * (0.3 + Math.pow(rnd(), 1.8) * 0.68), (rnd() - 0.5) * s * 0.42, 1.2 + rnd() * 2.2, col);
    }
    // Graminées en épi.
    for (let i = 0; i < 9; i++) {
      const x = s * (0.12 + rnd() * 0.76);
      const top = s * (0.02 + rnd() * 0.12);
      const lean = (rnd() - 0.5) * 14;
      ctx.strokeStyle = 'rgb(190,190,140)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, s);
      ctx.quadraticCurveTo(x + lean * 0.5, s * 0.5, x + lean, top + 18);
      ctx.stroke();
      ctx.fillStyle = rnd() < 0.5 ? 'rgb(205,195,140)' : 'rgb(170,175,120)';
      for (let k = 0; k < 7; k++) {
        ctx.beginPath();
        ctx.ellipse(x + lean + (rnd() - 0.5) * 3, top + k * 3, 1.8, 3.2, (rnd() - 0.5) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (flowers) {
      // Pâquerettes, boutons d'or, coquelicots, trèfle violet.
      const kinds = [
        { petal: '#fbfbf6', heart: '#f2c531', r: 4.5 },
        { petal: '#f7d52b', heart: '#d9a514', r: 3.8 },
        { petal: '#e8402c', heart: '#2a1c18', r: 5.5 },
        { petal: '#b98ad6', heart: '#9a6cc0', r: 3.6 },
      ];
      for (let i = 0; i < 18; i++) {
        const kd = kinds[Math.floor(rnd() * kinds.length)];
        const fx = s * (0.1 + rnd() * 0.8);
        const fy = s * (0.1 + rnd() * 0.5);
        ctx.strokeStyle = 'rgb(120,150,90)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.quadraticCurveTo(fx + (rnd() - 0.5) * 10, (fy + s) / 2, fx + (rnd() - 0.5) * 8, s);
        ctx.stroke();
        ctx.fillStyle = kd.petal;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + rnd() * 0.3;
          ctx.beginPath();
          ctx.ellipse(fx + Math.cos(a) * kd.r * 0.6, fy + Math.sin(a) * kd.r * 0.45, kd.r * 0.55, kd.r * 0.32, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = kd.heart;
        ctx.beginPath();
        ctx.arc(fx, fy, kd.r * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

/**
 * Trois plans croisés, chacun doublé (dos dans l'autre sens) : toutes les normales vers le haut,
 * la touffe est éclairée comme le sol des deux côtés. (Avec DoubleSide, le dos avait la normale
 * retournée : touffes noires vues de derrière, les « pavés sombres » de la 0.5.14.)
 * Couleur des sommets : pied plus sombre (ombre au ras du sol), pointes plus claires.
 */
function grassGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    // Plans de tailles et de décalages différents : pas de bord supérieur commun.
    const w = [0.8, 0.66, 0.74][k];
    const h = [0.46, 0.38, 0.52][k];
    const a = new THREE.PlaneGeometry(w, h).translate([0, 0.08, -0.06][k], h / 2 - 0.01, 0).rotateY((k * Math.PI) / 3 + 0.2 * k);
    parts.push(a);
    const b = a.clone();
    const idx = b.index!.array as Uint16Array;
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    parts.push(b);
  }
  const g = mergeGeometries(parts)!;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < nrm.count; i++) {
    nrm.setXYZ(i, 0, 1, 0);
    const k = pos.getY(i) < 0.1 ? 0.62 : 1.12;
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * Sous-bois (0.13.9) : fronde de fougère (0) ou rameau de ronce (1), dessinés debout (pied en bas).
 * Mis en cache entre les mondes.
 */
const underMemo = new Map<number, THREE.Texture>();
function underTexture(kind: number): THREE.Texture {
  let t = underMemo.get(kind);
  if (!t) underMemo.set(kind, (t = makeUnderTexture(kind)));
  return t;
}
function makeUnderTexture(kind: number): THREE.Texture {
  const rnd = mulberry32(kind ? 61 : 59);
  return cutoutTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    if (kind === 0) {
      // Fougère : rachis courbe, pinnules opposées de plus en plus courtes vers la pointe, chacune
      // découpée en lobes.
      const pts: [number, number][] = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        pts.push([s * 0.5 + Math.sin(t * 2.2) * s * 0.05, s * (1 - t * 0.97)]);
      }
      ctx.strokeStyle = 'rgb(110,140,60)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      for (let i = 4; i < 40; i += 2) {
        const t = i / 40;
        const [x, y] = pts[i];
        const L = s * 0.46 * Math.sin(Math.min(1, t * 1.25) * Math.PI) * (0.85 + rnd() * 0.15) * (1 - t * 0.35);
        for (const sd of [-1, 1]) {
          const g = 120 + rnd() * 60;
          ctx.fillStyle = `rgb(${g * 0.62},${g},${g * 0.36})`;
          const lobes = Math.max(3, Math.round(L / 7));
          for (let k = 0; k < lobes; k++) {
            const u = k / lobes;
            const lx = x + sd * (u * L + 3);
            const ly = y - u * L * 0.32;
            ctx.beginPath();
            ctx.ellipse(lx, ly, Math.max(1.5, (1 - u) * 4.2 + 1.2), Math.max(1.6, (1 - u) * 3 + 1.4), sd * -0.35, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else {
      // Ronce : tige arquée rougeâtre, feuilles composées sombres et dentées, quelques mûres.
      for (let st = 0; st < 3; st++) {
        const x0 = s * (0.3 + st * 0.2 + (rnd() - 0.5) * 0.1);
        const bend = (rnd() - 0.5) * s * 0.5;
        ctx.strokeStyle = 'rgb(105,55,50)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x0, s);
        ctx.quadraticCurveTo(x0 + bend * 0.3, s * 0.2, x0 + bend, s * (0.12 + rnd() * 0.2));
        ctx.stroke();
        for (let k = 0; k < 7; k++) {
          const t = 0.2 + k * 0.12;
          const x = x0 + bend * (t * t) + (1 - t) * 0;
          const y = s * (1 - t * 0.8);
          for (let f = 0; f < 3; f++) {
            const a = -Math.PI / 2 + (f - 1) * 0.9 + (rnd() - 0.5) * 0.4;
            const g = 70 + rnd() * 50;
            ctx.fillStyle = `rgb(${g * 0.55},${g},${g * 0.42})`;
            ctx.beginPath();
            ctx.ellipse(x + Math.cos(a) * 11, y + Math.sin(a) * 11, 9, 5.5, a, 0, Math.PI * 2);
            ctx.fill();
          }
          if (rnd() < 0.25) {
            ctx.fillStyle = rnd() < 0.5 ? 'rgb(40,18,40)' : 'rgb(150,40,45)';
            ctx.beginPath();
            ctx.arc(x + (rnd() - 0.5) * 12, y + 8, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  });
}

/**
 * Touffe de sous-bois : frondes en éventail (8 pour la fougère, 5 longues pour la ronce), chacune
 * en ruban de 4 segments qui monte puis retombe ; doublées comme les herbes, normales vers le haut.
 */
function underGeometry(kind: number): THREE.BufferGeometry {
  const rnd = mulberry32(kind ? 7 : 5);
  const parts: THREE.BufferGeometry[] = [];
  const n = kind ? 5 : 8;
  for (let f = 0; f < n; f++) {
    const yaw = (f / n) * Math.PI * 2 + rnd() * 0.5;
    const L = kind ? 0.9 + rnd() * 0.4 : 0.7 + rnd() * 0.35;
    const W = kind ? 0.42 : 0.34;
    const rise = kind ? 0.9 : 1.05 + rnd() * 0.25;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const S = 4;
    let x = 0;
    let y = 0;
    for (let j = 0; j <= S; j++) {
      const t = j / S;
      const a = rise - t * (kind ? 1.6 : 1.5);
      if (j) {
        x += Math.cos(a) * (L / S);
        y += Math.sin(a) * (L / S);
      }
      const w = W * (j === 0 ? 0.35 : 1 - t * 0.25);
      pos.push(x, Math.max(0, y), -w / 2, x, Math.max(0, y), w / 2);
      uv.push(0.5 - 0.5 * (w / W), t, 0.5 + 0.5 * (w / W), t);
      if (j) {
        const b = (j - 1) * 2;
        idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3, b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.rotateZ((rnd() - 0.5) * 0.15).rotateY(yaw);
    parts.push(g);
  }
  const g = mergeGeometries(parts)!;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = new Float32Array(pos.count * 3);
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    nrm.set([0, 1, 0], i * 3);
    const k = 0.55 + 0.6 * Math.min(1, pos.getY(i) / 0.5);
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Paille enroulée. */
/** Pierres sèches : assises irrégulières de moellons calcaires, joints sombres (u : 1,6 m). */
let stoneTextureMemo: THREE.CanvasTexture | null = null;
/** Mise en cache entre les mondes (0.9.1). */
function stoneTexture(): THREE.CanvasTexture {
  return (stoneTextureMemo ??= makeStoneTexture());
}
function makeStoneTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(77);
  return canvasTexture(256, (g, S) => {
    g.fillStyle = '#57524a'; // 0.23.53 : joints moins noirs, moins d'ombre par pierre.
    g.fillRect(0, 0, S, S);
    let y = 0;
    while (y < S) {
      const h = Math.min(S - y, 16 + rnd() * 26);
      let x = -rnd() * 30;
      while (x < S) {
        const w = 18 + rnd() * 58;
        const l = 108 + rnd() * 58;
        const warm = 6 + rnd() * 22;
        const draw = (ox: number) => {
          const x0 = x + ox + 1.5 + rnd() * 2;
          const y0 = y + 1.5 + rnd() * 2;
          const ww = w - 3 - rnd() * 3;
          const hh = h - 3 - rnd() * 3;
          const gr = g.createLinearGradient(0, y0, 0, y0 + hh);
          gr.addColorStop(0, `rgb(${l + warm + 14},${l + warm * 0.7 + 10},${l + 4})`);
          gr.addColorStop(1, `rgb(${l + warm - 14},${l + warm * 0.7 - 15},${l - 18})`);
          g.fillStyle = gr;
          g.beginPath();
          const r = Math.min(ww, hh) * (0.1 + rnd() * 0.22);
          if (g.roundRect) g.roundRect(x0, y0, ww, hh, r);
          else g.rect(x0, y0, ww, hh);
          g.fill();
          // Grain et lichen.
          for (let k = 0; k < 10; k++) {
            g.fillStyle = rnd() < 0.25 ? 'rgba(150,150,90,0.35)' : `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},0.09)`;
            g.fillRect(x0 + rnd() * ww, y0 + rnd() * hh, 2 + rnd() * 6, 1 + rnd() * 3);
          }
        };
        draw(0);
        if (x + w > S) draw(-S); // raccord horizontal
        x += w;
      }
      y += h;
    }
  });
}

function baleTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(31);
  return canvasTexture(128, (ctx, s) => {
    ctx.fillStyle = '#c8a95c';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 500; i++) {
      const g = 150 + rnd() * 80;
      ctx.strokeStyle = `rgba(${g},${g * 0.83},${g * 0.45},0.7)`;
      ctx.lineWidth = 1;
      const x = rnd() * s;
      const y = rnd() * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 6, y + 6 + rnd() * 10);
      ctx.stroke();
    }
  });
}

// ------------------------------------------------------------------ végétation et objets

function paint(g: THREE.BufferGeometry, color: THREE.Color, vary: number, rnd: () => number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // Un peu plus sombre en bas (occlusion approchée).
    const y = g.attributes.position.getY(i);
    const k = (1 + (rnd() - 0.5) * vary) * (0.75 + Math.min(1, Math.max(0, y / 8)) * 0.35);
    col[i * 3] = color.r * k;
    col[i * 3 + 1] = color.g * k;
    col[i * 3 + 2] = color.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function jitter(g: THREE.BufferGeometry, amount: number, rnd: () => number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  // 0.23.83 : les sommets confondus (faces d'un polyèdre) bougent ensemble, sinon le volume s'ouvrait
  // en fentes. Les tirages restent faits pour chaque sommet : le reste de la scène ne change pas.
  const moved = new Map<string, [number, number]>();
  for (let v = 0; v < p.count; v++) {
    const own: [number, number] = [1 + (rnd() - 0.5) * amount, 1 + (rnd() - 0.5) * amount * 0.5];
    const key = `${Math.round(p.getX(v) * 1000)},${Math.round(p.getY(v) * 1000)},${Math.round(p.getZ(v) * 1000)}`;
    let m = moved.get(key);
    if (!m) moved.set(key, (m = own));
    p.setXYZ(v, p.getX(v) * m[0], p.getY(v) * m[1], p.getZ(v) * m[0]);
  }
  return g;
}

/**
 * Normales « de volume » : orientées depuis le centre du feuillage (un peu vers le haut).
 * Le houppier paraît rond et doux au lieu de montrer ses facettes.
 */
function soft(g: THREE.BufferGeometry, center: THREE.Vector3, up = 0.35): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  const nrm = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - center.x, p.getY(i) - center.y, p.getZ(i) - center.z).normalize();
    v.y += up;
    v.normalize();
    nrm.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

/** Tronc lisse. */
function trunk(r0: number, r1: number, h: number, rnd: () => number, bark: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, 6, 1, true).translate(0, h / 2, 0);
  g.computeVertexNormals();
  return barkUv(paint(g.toNonIndexed(), bark, 0.2, rnd), h);
}

/**
 * Coordonnées de l'écorce photo sur un fût (cylindre de three : u autour, v le long) : une tuile
 * pour 1,6 m de haut, deux fois le tour. Les autres parties pleines ont u = -1 (pas d'écorce).
 */
function barkUv(g: THREE.BufferGeometry, h: number): THREE.BufferGeometry {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * (h / 1.6));
  g.userData.bark = true;
  return g;
}

/** Pas d'écorce : u = -1 (lu par le shader de `vegMat`). */
function noBark(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(-1), 2));
  return g;
}

/** Cœur de feuillage d'un feuillu (u = -2) : prend la teinte de la saison (pas les sapins). */
function leafyUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(-2), 2));
  g.userData.bark = true;
  return g;
}

/** Feuillage bosselé : la couleur varie (clair au soleil en haut, sombre dessous). */
function crown(r: number, detail: number, cx: number, cy: number, cz: number, sy: number, green: THREE.Color, rnd: () => number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + (valueNoise(x * 1.7 + cx * 3, y * 1.7 + z * 1.3 + cz) - 0.5) * 0.45;
    p.setXYZ(i, x * k, y * k * sy, z * k);
  }
  g.translate(cx, cy, cz);
  const ng = g.toNonIndexed();
  const q = ng.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i++) {
    const t = (q.getY(i) - cy) / (r * sy); // -1 bas, +1 haut
    const k = (0.72 + (t + 1) * 0.2) * (1 + (rnd() - 0.5) * 0.22);
    col.set([green.r * k * (1 + t * 0.05), green.g * k, green.b * k * (1 - t * 0.08)], i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return soft(ng, new THREE.Vector3(cx, cy - r * 0.3, cz));
}

/**
 * Nuage de cartes de feuilles autour d'un centre (rayon r, aplatissement sy). Chaque carte est
 * doublée (deux faces avec les mêmes normales « de volume ») : éclairage doux des deux côtés
 * sans `DoubleSide`, qui inverserait la normale au dos.
 */
/** Part des cartes de feuilles gardées (0.13.16) ; 1,35 en ultra (posé à la construction du monde). */
let leafCards = 0.75;

function leafCloud(r: number, cx: number, cy: number, cz: number, sy: number, count: number, size: number, green: THREE.Color, rnd: () => number, sp = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const dir = new THREE.Vector3();
  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const nv = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const corners = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
  // 0.13.16 : 25 % de cartes en moins, 15 % plus grandes (même couverture, 794 k → ≈ 600 k
  // triangles de feuilles à Aiguebelette).
  count = Math.max(4, Math.round(count * leafCards));
  size *= 1.15;
  for (let k = 0; k < count; k++) {
    // Direction un peu plus fréquente vers le haut et les côtés.
    dir.set(rnd() * 2 - 1, rnd() * 2 - 0.7, rnd() * 2 - 1);
    if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
    dir.normalize();
    const rr = r * (0.55 + Math.pow(rnd(), 0.5) * 0.5);
    const px = cx + dir.x * rr;
    const py = cy + dir.y * rr * sy;
    const pz = cz + dir.z * rr;
    // Carte à peu près tangente à la surface, tournée au hasard autour de la normale.
    q.setFromAxisAngle(dir, rnd() * Math.PI * 2);
    ax.set(-dir.z, 0, dir.x);
    if (ax.lengthSq() < 0.01) ax.set(1, 0, 0);
    ax.normalize().applyQuaternion(q);
    ay.crossVectors(dir, ax).normalize();
    // Inclinaison aléatoire : vue de profil, la carte ne disparaît pas.
    ay.lerp(dir, (rnd() - 0.5) * 0.9).normalize();
    const h = size * (0.75 + rnd() * 0.5) * 0.5;
    nv.set(px - cx, (py - cy) / sy - r * 0.15, pz - cz).normalize();
    nv.y += 0.35;
    nv.normalize();
    const t = (py - cy) / (r * sy);
    // Ombrage du houppier : dessous et cœur sombres, dessus et bord clairs (relief des masses).
    const kk = (0.6 + (t + 1) * 0.32) * (1 + (rnd() - 0.5) * 0.22) * (0.78 + Math.min(1, rr / r) * 0.3);
    const cr = green.r * kk * (1 + t * 0.06);
    const cg = green.g * kk;
    const cb = green.b * kk * (1 - t * 0.08);
    const quad: number[][] = corners.map(([a, b, u, v]) => [px + (ax.x * a + ay.x * b) * h, py + (ax.y * a + ay.y * b) * h, pz + (ax.z * a + ay.z * b) * h, u, v]);
    for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
      for (const o of order) {
        const v = quad[o];
        pos.push(v[0], v[1], v[2]);
        uv.push(v[3], v[4]);
        nrm.push(nv.x, nv.y, nv.z);
        col.push(cr, cg, cb);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Essence (couleurs d'automne) : 0 feuillu ordinaire, 1 chêne (roux, garde ses feuilles), 2 peuplier (jaune).
  g.setAttribute('aSp', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(sp), 1));
  return g;
}

/** Ajoute des uv nuls (les géométries fusionnées doivent avoir les mêmes attributs). */
function withUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.userData.bark ? g : noBark(g);
}

type Kind = TreeKind;

/** Branche maîtresse (cylindre écorcé) d'un point à un autre. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, rnd: () => number, bark: THREE.Color): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const L = d.length();
  // 0.21.0 : sans bouchons (noyés dans le tronc et le feuillage) : moitié moins de triangles.
  const g = new THREE.CylinderGeometry(r1, r0, L, 5, 1, true).translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(a.x, a.y, a.z);
  g.computeVertexNormals();
  return barkUv(paint(g.toNonIndexed(), bark, 0.2, rnd), L);
}

/**
 * Touffe d'aiguilles de pin maritime : cartes d'aiguilles (texture des sapins) rayonnant depuis
 * l'extrémité d'une branche, surtout vers le haut et l'extérieur (houppier en parasol).
 */
function needleTuft(cx: number, cy: number, cz: number, r: number, count: number, green: THREE.Color, rnd: () => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const out = new THREE.Vector3();
  const side = new THREE.Vector3();
  const nv = new THREE.Vector3();
  const cxz = Math.hypot(cx, cz) || 1;
  for (let k = 0; k < count; k++) {
    out.set(rnd() * 2 - 1, rnd() * 1.3 - 0.35, rnd() * 2 - 1);
    // Penche vers l'extérieur de l'arbre.
    out.x += (cx / cxz) * 0.5;
    out.z += (cz / cxz) * 0.5;
    out.normalize();
    side.set(-out.z, 0, out.x);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize().applyAxisAngle(out, (rnd() - 0.5) * 1.4);
    const L = r * (0.7 + rnd() * 0.5);
    const W = L * 0.5;
    const P = (u: number, v: number) => [cx + out.x * L * u + side.x * W * v, cy + out.y * L * u + side.y * W * v, cz + out.z * L * u + side.z * W * v];
    const q = [P(0, -1), P(1, -1), P(1, 1), P(0, 1)];
    const quv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    nv.set(out.x, out.y + 0.6, out.z).normalize();
    // × 4 (0.23.103) : comme les sapins (0.13.22), la texture grise (≈ 15 %) × vert sombre donnait
    // des houppiers noirs vus d'en dessous.
    const shade = (0.7 + out.y * 0.4) * (0.88 + rnd() * 0.24) * 4;
    for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
      for (const o of order) {
        pos.push(...q[o]);
        uv.push(quv[o][0], quv[o][1]);
        nrm.push(nv.x, nv.y, nv.z);
        const tip = 0.8 + quv[o][0] * 0.35;
        col.push(green.r * shade * tip, green.g * shade * tip, green.b * shade * tip);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

interface ObjectGeo { solid: THREE.BufferGeometry; leaves?: THREE.BufferGeometry; needles?: THREE.BufferGeometry }

/** Objet du décor : partie pleine (tronc, cœur sombre du feuillage) et cartes de feuilles. */
/**
 * Géométries d'arbres gardées entre les mondes (Balade libre : un monde par tronçon ; 0.9.1).
 * Fonctions pures de (essence, graine) : recalculées seulement la première fois.
 */
/** Ciel (PMREM, HDRI) du dernier monde, repris par le suivant s'il partage le moteur de rendu. */
let skyMemo: { renderer: THREE.WebGLRenderer; env: THREE.Texture; hdr: THREE.Texture | null; source: string } | null = null;
const objectCache = new Map<string, ObjectGeo>();
function cachedObject(kind: Kind, seed: number): ObjectGeo {
  const key = `${kind}:${seed}:${leafCards}`;
  let g = objectCache.get(key);
  if (!g) objectCache.set(key, (g = objectGeometry(kind, seed)));
  return g;
}
const farCache = new Map<string, THREE.BufferGeometry>();
function cachedFar(conifer: boolean | 'pinmar', low = false): THREE.BufferGeometry {
  const key = `${conifer}:${low}`;
  let g = farCache.get(key);
  if (!g) farCache.set(key, (g = farTreeGeometry(conifer, low)));
  return g;
}

function objectGeometry(kind: Kind, seed: number): ObjectGeo {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];
  const dark = (c: THREE.Color) => c.clone().multiplyScalar(0.45);
  const bark = new THREE.Color(0x4a3526);
  let needles: THREE.BufferGeometry | undefined;
  if (kind === 'pin') {
    // Sapin : tronc, cœur conique sombre (bouche les trous), branches d'aiguilles en verticilles.
    parts.push(trunk(0.26, 0.08, 8.6, rnd, bark));
    // 0.22.31 : tronc de 9,4 m (10,5 avant : la pointe d'écorce dépassait du dernier verticille).
    // 0.13.10 : un peu plus clair (les sapins sortaient presque noirs, cœur en aplat sombre).
    const green = new THREE.Color(0x36673a);
    const core = new THREE.ConeGeometry(0.46, 5.8, 7, 1, true).translate(0, 5.4, 0).toNonIndexed();
    // 0.13.25 : cœur sans écorce (il recevait la texture d'écorce : cône noir) et moins sombre.
    // 0.22.28 : cœur à 0,62 (ombre de l'intérieur) et 15 verticilles plus fournis : le cône vert
    // vif se voyait entre les branches (Alpe d'Huez).
    // 0.22.31 : × 0,72 (× 0,5 donnait des traînées noires dans les sapinières, Donon, Aigoual).
    // 0.23.65 : cœur plus court et plus mince (cône noir en bas, pointe lisse en haut).
    parts.push(noBark(soft(paint(core, green.clone().multiplyScalar(1.05), 0.25, rnd), new THREE.Vector3(0, 6, 0), 0.4)));
    needles = needleBranches(15, 10.6, 2.0, 2.8, green, rnd);
  } else if (kind === 'cypres') {
    parts.push(trunk(0.18, 0.1, 2, rnd, bark));
    const green = new THREE.Color(0x3d6236);
    // Cœur sombre sans écorce (0.8.41 : il recevait la texture d'écorce), plus mince que le nuage de cartes.
    parts.push(noBark(crown(0.62, 1, 0, 5.2, 0, 4.3, dark(green), rnd)));
    leaves.push(leafCloud(1.05, 0, 5.2, 0, 4.2, 70, 1.3, green, rnd, 3));
  } else if (kind === 'feuillu') {
    parts.push(trunk(0.34, 0.16, 4.6, rnd, bark));
    parts.push(barkUv(paint(new THREE.CylinderGeometry(0.06, 0.12, 2.2, 5, 1, true).rotateZ(0.7).translate(0.7, 4.2, 0).toNonIndexed(), bark, 0.2, rnd), 2.2));
    parts.push(barkUv(paint(new THREE.CylinderGeometry(0.06, 0.12, 2.2, 5, 1, true).rotateZ(-0.6).rotateY(2).translate(-0.4, 4.2, 0.5).toNonIndexed(), bark, 0.2, rnd), 2.2));
    // 0.13.27 : charpentières et rameaux en plus (l'hiver, la ramure n'était qu'un Y de deux bâtons).
    for (let k = 0; k < 5; k++) {
      const ay = (k / 5) * Math.PI * 2 + rnd() * 0.9;
      const tilt = 0.45 + rnd() * 0.5;
      const len = 1.6 + rnd() * 1.2;
      const y0 = 3.6 + rnd() * 1.4;
      const dx = Math.sin(tilt) * Math.cos(ay);
      const dz = Math.sin(tilt) * Math.sin(ay);
      const dy = Math.cos(tilt);
      const br = new THREE.CylinderGeometry(0.035, 0.08, len, 4, 1, true).translate(0, len / 2, 0).rotateZ(-tilt).rotateY(-ay).translate(0, y0, 0);
      parts.push(barkUv(paint(br.toNonIndexed(), bark, 0.2, rnd), len));
      // Deux rameaux au bout, plus redressés.
      for (let j = 0; j < 2; j++) {
        const l2 = 0.8 + rnd() * 0.7;
        const a2 = ay + (j ? 0.6 : -0.6) + (rnd() - 0.5) * 0.4;
        const t2 = tilt * 0.6;
        const tw = new THREE.CylinderGeometry(0.015, 0.035, l2, 3, 1, true).translate(0, l2 / 2, 0).rotateZ(-t2).rotateY(-a2).translate(dx * len * 0.85, y0 + dy * len * 0.85, dz * len * 0.85);
        parts.push(barkUv(paint(tw.toNonIndexed(), bark, 0.2, rnd), l2));
      }
    }
    const tones = [0x43652b, 0x4d7031, 0x3b5a27];
    const green = new THREE.Color(tones[seed % tones.length]);
    const leafy = green.clone().multiplyScalar(1.25);
    // Cœur sombre (bouche les trous), puis grappes de feuilles autour.
    parts.push(leafyUv(crown(1.5, 0, 0, 6.6, 0, 0.85, dark(green), rnd)));
    leaves.push(leafCloud(2.7, 0, 6.7, 0, 0.85, 36, 2.7, leafy, rnd));
    // Masses de feuillage irrégulières (silhouette en chou-fleur, plus haute d'un côté).
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rnd() * 0.8;
      const r = 1.45 + rnd() * 0.8;
      const d = 1.5 + rnd() * 0.8;
      const x = Math.cos(a) * d;
      const y = 5.2 + rnd() * 2.4;
      const z = Math.sin(a) * d;
      leaves.push(leafCloud(r, x, y, z, 0.85, 15, 2.2, leafy, rnd));
    }
  } else if (kind === 'pinmar') {
    // Pin maritime (Landes, Gironde) : long fût nu un peu penché, écorce gris-brun crevassée,
    // chicots de branches mortes, houppier en dôme aplati et irrégulier fait de nombreuses touffes
    // d'aiguilles serrées (trouées par endroits) au bout de branches maîtresses.
    const barkP = new THREE.Color(0x4c3b30);
    const H = 12 + rnd() * 3.5;
    const lean = new THREE.Vector3((rnd() - 0.5) * 1.4, 0, (rnd() - 0.5) * 1.4);
    const mid = new THREE.Vector3(lean.x * 0.3, H * 0.55, lean.z * 0.3);
    const top = new THREE.Vector3(lean.x, H, lean.z);
    parts.push(limb(new THREE.Vector3(0, 0, 0), mid, 0.3, 0.21, rnd, barkP));
    parts.push(limb(mid, top, 0.21, 0.08, rnd, barkP));
    // Chicots (branches mortes élaguées naturellement) le long du fût.
    for (let i = 0; i < 3; i++) {
      const y = H * (0.35 + rnd() * 0.3);
      const a = rnd() * Math.PI * 2;
      const at = new THREE.Vector3(lean.x * (y / H), y, lean.z * (y / H));
      parts.push(limb(at, at.clone().add(new THREE.Vector3(Math.cos(a) * 0.7, 0.15 + rnd() * 0.3, Math.sin(a) * 0.7)), 0.04, 0.015, rnd, barkP));
    }
    const green = new THREE.Color([0x3a5528, 0x40592a, 0x354f26][seed % 3]);
    const needleParts: THREE.BufferGeometry[] = [];
    const crownR = 3.2 + rnd() * 1.2;
    const crownY = H - 0.6;
    const nb = 7;
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2 + rnd() * 0.6;
      const from = mid.clone().lerp(top, 0.45 + rnd() * 0.45);
      const reach = crownR * (0.55 + rnd() * 0.4);
      const to = new THREE.Vector3(top.x + Math.cos(a) * reach, crownY - 0.6 + rnd() * 1.4, top.z + Math.sin(a) * reach);
      parts.push(limb(from, to, 0.09, 0.035, rnd, barkP));
      tips.push(to);
    }
    // Touffes (0.8.40) : nombreuses, plus courtes et serrées, réparties dans un dôme aplati et
    // irrégulier ; avant, 13 grandes étoiles au bout de longues branches faisaient « araucaria ».
    const clumps: THREE.Vector3[] = [...tips.map((t) => t.clone().lerp(top, 0.15)), top.clone().setY(crownY + 0.6)];
    // 0.21.0 : 10 touffes un peu plus grandes au lieu de 14 (forêts de pins : triangles).
    for (let i = 0; i < 10; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = crownR * Math.sqrt(rnd()) * 0.95;
      const hY = (1 - (rr / crownR) ** 2) * 1.2;
      clumps.push(new THREE.Vector3(top.x + Math.cos(a) * rr, crownY - 0.4 + hY + rnd() * 0.5, top.z + Math.sin(a) * rr));
    }
    // Masse sombre sous les touffes : bouche les trous du dôme (pas de disque visible).
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + rnd();
      const rr = crownR * 0.38;
      // 0.23.103 : plus petite, plus haute et moins sombre (vue d'en dessous : « assiette » noire).
      const cg = jitter(new THREE.IcosahedronGeometry(1, 0), 0.4, rnd).scale(crownR * 0.38, 0.6, crownR * 0.38).translate(top.x + Math.cos(a) * rr, crownY + 0.5, top.z + Math.sin(a) * rr);
      parts.push(soft(paint(cg.toNonIndexed(), green.clone().multiplyScalar(0.62), 0.45, rnd), new THREE.Vector3(top.x, crownY - 0.5, top.z), 0.7));
    }
    for (const cl of clumps) {
      const r = 0.85 + rnd() * 0.35;
      needleParts.push(needleTuft(cl.x, cl.y - 0.1, cl.z, r * 1.25, 6, green, rnd));
    }
    needles = mergeGeometries(needleParts)!;
  } else if (kind === 'parasol') {
    // Pin parasol (0.8.53, photos de Beautiran) : fût nu qui se divise vers les 2/3 en charpentières
    // obliques, houppier en ombrelle large et plate, vert sombre dense.
    const barkP = new THREE.Color(0x5a4232);
    const H = 11 + rnd() * 2.5;
    const lean = new THREE.Vector3((rnd() - 0.5) * 1.2, 0, (rnd() - 0.5) * 1.2);
    const fork = new THREE.Vector3(lean.x * 0.5, H * 0.62, lean.z * 0.5);
    parts.push(limb(new THREE.Vector3(0, 0, 0), fork, 0.34, 0.24, rnd, barkP));
    const green = new THREE.Color([0x2e4822, 0x334d25, 0x2b4420][seed % 3]);
    const R = 4.6 + rnd() * 1.2;
    const cy = H - 0.4;
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rnd() * 0.7;
      const reach = R * (0.45 + rnd() * 0.3);
      const to = new THREE.Vector3(lean.x + Math.cos(a) * reach, cy - 0.5 + rnd() * 0.6, lean.z + Math.sin(a) * reach);
      parts.push(limb(fork, to, 0.16, 0.06, rnd, barkP));
      tips.push(to);
    }
    // Dessous sombre et plat de l'ombrelle, puis touffes serrées sur le dessus.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rnd();
      const rr = R * (i ? 0.55 : 0);
      // 0.23.83 : masses plus petites et moins anguleuses (grandes étoiles plates au Cap Ferrat).
      const cg = jitter(new THREE.IcosahedronGeometry(1, 1), 0.24, rnd).scale(R * 0.33, 0.8, R * 0.33).translate(lean.x + Math.cos(a) * rr, cy + 0.2, lean.z + Math.sin(a) * rr);
      // 0.23.103 : éclaircies (les aiguilles sont devenues vertes, le dessous restait noir).
      parts.push(soft(paint(cg.toNonIndexed(), green.clone().multiplyScalar(0.8), 0.45, rnd), new THREE.Vector3(lean.x, cy - 1, lean.z), 0.8));
    }
    const needleParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 22; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = R * Math.sqrt(rnd());
      const hY = (1 - (rr / R) ** 2) * 0.9;
      needleParts.push(needleTuft(lean.x + Math.cos(a) * rr, cy + 0.3 + hY + rnd() * 0.3, lean.z + Math.sin(a) * rr, 1.08 + rnd() * 0.38, 6, green, rnd));
    }
    // Frange de rameaux sur le pourtour : le bord de l'ombrelle n'est plus un polygone.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd() * 0.3;
      const rr = R * (0.88 + rnd() * 0.16);
      needleParts.push(needleTuft(lean.x + Math.cos(a) * rr, cy - 0.1 + rnd() * 0.5, lean.z + Math.sin(a) * rr, 0.85 + rnd() * 0.35, 5, green, rnd));
    }
    // Et quelques rameaux sous l'ombrelle : vue d'en bas, elle n'est plus un disque lisse.
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = R * (0.2 + 0.7 * Math.sqrt(rnd()));
      needleParts.push(needleTuft(lean.x + Math.cos(a) * rr, cy - 0.55 - rnd() * 0.35, lean.z + Math.sin(a) * rr, 0.8 + rnd() * 0.4, 4, green, rnd));
    }
    needles = mergeGeometries(needleParts)!;
  } else if (kind === 'cedre') {
    // Cèdre (0.8.53) : fût massif, étages horizontaux de rameaux en plateaux, plus étroits vers le
    // haut, flèche un peu penchée ; vert bleuté sombre.
    const barkC = new THREE.Color(0x4a4038);
    const H = 15 + rnd() * 4;
    parts.push(trunk(0.55, 0.15, H * 0.92, rnd, barkC));
    const green = new THREE.Color([0x34483a, 0x2f463a, 0x3a4c3c][seed % 3]);
    const needleParts: THREE.BufferGeometry[] = [];
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const y0 = H * (0.22 + 0.72 * f);
      const R = 5.2 * (1 - f) ** 0.8 + 1.1;
      const nb = Math.max(2, Math.round(6 - f * 3));
      for (let k = 0; k < nb; k++) {
        const a = (k / nb) * Math.PI * 2 + rnd() * 0.9 + t;
        const d = R * (0.5 + rnd() * 0.25);
        const px = Math.cos(a) * d, pz = Math.sin(a) * d;
        // Chaque branche à sa hauteur : les étages se mêlent au lieu de former des disques empilés.
        const y = y0 + (rnd() - 0.5) * (f < 0.85 ? 1.7 : 0.5);
        if (f < 0.85) parts.push(limb(new THREE.Vector3(0, y - 0.6, 0), new THREE.Vector3(px * 0.8, y, pz * 0.8), 0.14 * (1 - f) + 0.04, 0.04, rnd, barkC));
        // Plateau : masse aplatie sombre + touffes sur le dessus et le bord.
        const cg = jitter(new THREE.IcosahedronGeometry(1, 1), 0.4, rnd).scale(R * 0.34, 0.42, R * 0.26).rotateY(-a).translate(px * 0.75, y, pz * 0.75);
        parts.push(soft(paint(cg.toNonIndexed(), green.clone().multiplyScalar(0.62), 0.35, rnd), new THREE.Vector3(0, y - 1, 0), 0.7));
        for (let j = 0; j < 5; j++) {
          const b = a + (rnd() - 0.5) * 1.3;
          const e = d * (0.4 + rnd() * 0.85);
          needleParts.push(needleTuft(Math.cos(b) * e, y + (rnd() - 0.35) * 0.7, Math.sin(b) * e, 0.85 + rnd() * 0.3, 6, green, rnd));
        }
      }
    }
    needleParts.push(needleTuft(0.3, H + 0.2, 0.1, 0.7, 6, green, rnd));
    needles = mergeGeometries(needleParts)!;
  } else if (kind === 'chene') {
    // Chêne : fût court et épais, branches maîtresses étalées, houppier large et bosselé, vert sombre.
    const barkC = new THREE.Color(0x4f4436);
    parts.push(trunk(0.5, 0.32, 3.2, rnd, barkC));
    const green = new THREE.Color([0x3b5a24, 0x42612a, 0x37541f][seed % 3]);
    const leafy = green.clone().multiplyScalar(1.22);
    const base = new THREE.Vector3(0, 3.0, 0);
    // Cœurs petits et sombres (ombre intérieure) ; les grappes forment la silhouette.
    const core = green.clone().multiplyScalar(0.42);
    parts.push(leafyUv(crown(1.5, 0, 0, 6.7, 0, 0.62, core, rnd)));
    leaves.push(leafCloud(3.4, 0, 6.9, 0, 0.62, 34, 2.9, leafy, rnd, 1));
    // Dessous du houppier : grappes à plat (vu d'en dessous, pas de cœur lisse apparent).
    leaves.push(leafCloud(2.6, 0, 6.0, 0, 0.35, 16, 2.4, leafy.clone().multiplyScalar(0.8), rnd, 1));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rnd() * 0.7;
      const d = 1.8 + rnd() * 1.9;
      const to = new THREE.Vector3(Math.cos(a) * d, 4.9 + rnd() * 3.2 + (d < 3 ? 0.9 : 0), Math.sin(a) * d);
      if (i % 2 === 0) parts.push(limb(base, to.clone().multiplyScalar(0.75).setY(to.y - 0.6), 0.2, 0.08, rnd, barkC));
      const r = 1.5 + rnd() * 0.9;
      // Pas de cœur par masse (il se voyait à travers les feuilles, lisse et éclairé).
      // 0.21.0 : 17 cartes plus grandes au lieu de 23 (même couverture, ≈ 22 % de triangles en moins).
      leaves.push(leafCloud(r, to.x, to.y, to.z, 0.7 + rnd() * 0.2, 17, 2.65, leafy, rnd, 1));
    }
  } else if (kind === 'peuplier') {
    // Peuplier d'Italie : fût mince, houppier en colonne, feuillage clair (jaune d'or en automne).
    const barkW = new THREE.Color(0x6d6a5e);
    parts.push(trunk(0.26, 0.1, 13, rnd, barkW));
    const green = new THREE.Color(0x587a33);
    const leafy = green.clone().multiplyScalar(1.2);
    // 0.23.63 : cœur plus mince et grappes plus fournies (il se voyait en colonne lisse, Arenberg).
    parts.push(leafyUv(crown(0.65, 1, 0, 8.8, 0, 6.6, dark(green).multiplyScalar(0.55), rnd)));
    for (let i = 0; i < 5; i++) {
      const y = 4.2 + i * 2.3;
      const r = 1.55 - Math.abs(i - 1.6) * 0.18;
      leaves.push(leafCloud(r, (rnd() - 0.5) * 0.4, y, (rnd() - 0.5) * 0.4, 1.5, 30, 1.35, leafy, rnd, 2));
    }
  } else if (kind === 'platane') {
    // Platane taillé en têtes de chat (0.8.51, bourgs) : fût court et droit à l'écorce marbrée
    // (plaques gris-vert et crème), 4–5 charpentières courtes, une « tête » noueuse au bout de chacune
    // d'où partent des rejets fins vers le haut ; petit houppier serré l'été, rejets nus l'hiver.
    const barkP = new THREE.Color(0x7a7560);
    const tr = trunk(0.38, 0.3, 3.6, rnd, barkP);
    const tp = tr.getAttribute('position');
    const tc = tr.getAttribute('color');
    for (let i = 0; i < tp.count; i++) {
      const v = valueNoise(Math.atan2(tp.getZ(i), tp.getX(i)) * 1.6 + seed, tp.getY(i) * 1.7);
      const k = v > 0.58 ? 1.45 : v < 0.3 ? 0.78 : 1;
      tc.setXYZ(i, tc.getX(i) * k, tc.getY(i) * k * (v > 0.58 ? 1.02 : 1), tc.getZ(i) * k * (v > 0.58 ? 0.95 : 1));
    }
    parts.push(tr);
    const green = new THREE.Color([0x4f7230, 0x567a36][seed % 2]);
    const leafy = green.clone().multiplyScalar(1.22);
    const base = new THREE.Vector3(0, 3.4, 0);
    const nb = 4 + Math.floor(rnd() * 2);
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2 + rnd() * 0.5;
      const d = 1.0 + rnd() * 0.7;
      const head = new THREE.Vector3(Math.cos(a) * d, 4.6 + rnd() * 1.0, Math.sin(a) * d);
      parts.push(limb(base, head, 0.2, 0.15, rnd, barkP));
      // Tête noueuse.
      const knob = jitter(new THREE.IcosahedronGeometry(0.2, 1), 0.22, rnd).scale(1, 0.75, 1).translate(head.x, head.y + 0.05, head.z);
      parts.push(barkUv(paint(knob.toNonIndexed(), barkP.clone().multiplyScalar(0.9), 0.15, rnd), 0.5));
      // Rejets de l'année.
      for (let k = 0; k < 6; k++) {
        const b = rnd() * Math.PI * 2;
        const L = 1.1 + rnd() * 1.0;
        const tip = head.clone().add(new THREE.Vector3(Math.cos(b) * L * 0.35 + Math.cos(a) * 0.3, L, Math.sin(b) * L * 0.35 + Math.sin(a) * 0.3));
        parts.push(limb(head, tip, 0.035, 0.012, rnd, barkP.clone().multiplyScalar(0.75)));
      }
      // 0.23.67 : houppier descendu sur la tête (les charpentières finissaient nues, comme des rondins).
      leaves.push(leafCloud(1.45 + rnd() * 0.3, head.x * 1.08, head.y + 0.65, head.z * 1.08, 0.95, 30, 1.5, leafy, rnd));
      // Touffe au ras de la tête : le nuage, creux au centre, laissait le bout de branche à nu.
      leaves.push(leafCloud(0.55, head.x * 1.05, head.y + 0.2, head.z * 1.05, 0.8, 8, 0.9, leafy, rnd));
    }
    // 0.22.29 : cœur plus petit, caché par un nuage central (il se voyait en boule lisse, Champagne).
    parts.push(leafyUv(crown(0.7, 0, 0, 5.8, 0, 0.55, dark(green), rnd)));
    leaves.push(leafCloud(1.3, 0, 6.0, 0, 0.8, 22, 1.5, leafy, rnd));
  } else if (kind === 'feuillu2') {
    // Châtaignier / frêne : fût plus haut, houppier ovale ouvert, branches visibles.
    const barkF = new THREE.Color(0x544637);
    parts.push(trunk(0.32, 0.14, 6.2, rnd, barkF));
    const green = new THREE.Color([0x4a6c2c, 0x527434][seed % 2]);
    const leafy = green.clone().multiplyScalar(1.25);
    const base = new THREE.Vector3(0, 4.0, 0);
    parts.push(leafyUv(crown(1.0, 0, 0, 8.2, 0, 1.15, dark(green).multiplyScalar(0.75), rnd)));
    leaves.push(leafCloud(2.8, 0, 8.4, 0, 1.15, 34, 2.6, leafy, rnd));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rnd() * 0.8;
      const d = 1.3 + rnd() * 0.9;
      const to = new THREE.Vector3(Math.cos(a) * d, 6.2 + rnd() * 4, Math.sin(a) * d);
      if (i < 4) parts.push(limb(base, to.clone().multiplyScalar(0.8), 0.13, 0.05, rnd, barkF));
      const r = 1.3 + rnd() * 0.7;
      leaves.push(leafCloud(r, to.x, to.y, to.z, 0.9, 15, 1.95, leafy, rnd));
    }
  } else if (kind === 'buisson') {
    const green = new THREE.Color(0x4b6a30);
    for (let i = 0; i < 3; i++) {
      const r = 0.7 + rnd() * 0.4;
      const x = (rnd() - 0.5) * 1.4;
      const y = 0.32 + rnd() * 0.25;
      const z = (rnd() - 0.5) * 1.4;
      // Cœur aplati qui descend jusqu'au sol (pas de vide sous le buisson).
      // 0.23.64 : cœur plus petit et plus sombre (buissons en boules lisses vert clair, Carnac).
      parts.push(leafyUv(crown(r * 0.65, 0, x, y, z, 0.7, dark(green).multiplyScalar(0.65), rnd)));
      leaves.push(leafCloud(r, x, y, z, 0.8, 18, 1.05, green.clone().multiplyScalar(1.2), rnd, 3));
    }
  } else {
    const g = jitter(new THREE.DodecahedronGeometry(1, 1), 0.35, rnd).scale(1.2, 0.7, 1).translate(0, 0.2, 0);
    g.computeVertexNormals();
    parts.push(paint(g.toNonIndexed(), new THREE.Color(0x8a8780), 0.3, rnd));
  }
  return { solid: mergeGeometries(parts.map(withUv))!, leaves: leaves.length ? mergeGeometries(leaves)! : undefined, needles };
}

/** Arbres lointains très simples : sapin (deux cônes étagés) ou feuillu (boule bosselée sur un fût). */
/** Case des arbres détaillés (m) : masquées au-delà de `lodNear` + rayon. */
// 0.18.8 : 300 m (200 avant) : moins de lots d'arbres détaillés (chaque essence a maintenant plusieurs formes).
const LOD_CELL = 300;
/** Maillages masqués dans les reflets de l'eau (0.22.0, `World.mirrorHidden`). */
const NO_REFLECT = /^(noel-.*|route|bordure|bordures|bordure-jaune|accot|accot-loin|rues|occlusion|balises|bornes|lampadaires|lampadaires-crosse|lanternes|poteaux|fils|panneaux.*|voitures|roues|voitures-garees|voitures-garees-loin|voitures-garees-ombre|voitures-ombre|roues-garees|mobilier|potelets.*|barrieres.*|glissieres.*|grilles|herbe|sous-bois|haies-feuilles|ralentisseurs|ilots-hachures|zone-20|reperes-route|halos|flaques|soleil|etiquette)$/;
/** Case d'arbres dans le lot d'une essence (0.22.0) : centre, rayon, plage d'instances. */
interface VegCell { cx: number; cz: number; r: number; a: number; b: number }
/** Lot d'arbres proches d'une essence (0.22.0). */
interface VegPool { r: number; p: Float32Array; m: Float32Array; c: Float32Array | null; cells: VegCell[]; lx: number; lz: number; fx: number; fz: number; main: number; shadow: number; order: Uint32Array; d: Float32Array }
/** Accotements : au-delà de cette distance (m), une rangée sur `STRIP_COARSE` (0.22.0). */
const STRIP_NEAR = 450;
const STRIP_COARSE = 3;
/** Déplacement de la caméra (m) après lequel une case d'arbres visible est retriée (0.22.0). */
const VEG_RESORT = 12;
/** Arbres envoyés au passage d'ombre : à moins de ce rayon de la caméra (zone d'ombre de 85 m
 *  centrée 47 m devant, plus l'ombre portée d'un grand arbre au soleil bas). */
const VEG_SHADOW_R = 150;
/** Arbres gardés derrière la caméra (m) ; nouveau tri si elle tourne de plus de ≈ 15° (cos). */
const VEG_BACK = 25;
const VEG_TURN = 0.966;
/** Herbes et sous-bois en lots autour de la caméra (0.22.2) : portée (fondu des touffes à 60 m). */
const GRASS_R = 100;
/** Distance (m, bord du groupe) au-delà de laquelle les arbres lointains passent à une masse unique. */
const FAR_LOW = 450;
/** Silhouette lointaine de chaque essence : 0 feuillu, 1 conifère, 2 pin maritime, −1 aucune. */
const SIMPLE_OF: Record<Kind, number> = { pin: 1, cypres: 1, pinmar: 2, feuillu: 0, chene: 0, peuplier: 0, feuillu2: 0, platane: 0, parasol: 2, cedre: 1, buisson: -1, rocher: -1 };

/** Teinte propre à chaque arbre (même tirage pour tronc, feuilles, aiguilles et silhouette). */
function treeTone(mt: THREE.Matrix4, out: THREE.Color): THREE.Color {
  const h = Math.abs(Math.sin(mt.elements[12] * 12.9898 + mt.elements[14] * 78.233) * 43758.5453) % 1;
  const h2 = Math.abs(Math.sin(mt.elements[12] * 3.17 + mt.elements[14] * 9.71) * 1729.13) % 1;
  const br = 0.82 + h * 0.34;
  return out.setRGB(br * (0.96 + h2 * 0.1), br, br * (1.04 - h2 * 0.12));
}

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function farTreeGeometry(conifer: boolean | 'pinmar', low = false): THREE.BufferGeometry {
  const rnd = mulberry32(conifer ? 99 : 98);
  if (low) {
    // Très loin (0.8.12) : une seule masse à 20 faces ou un cône ouvert, sans fût visible.
    if (conifer === true) {
      const g = new THREE.ConeGeometry(2.4, 11, 5, 1, true).translate(0, 6, 0).toNonIndexed();
      paint(g, new THREE.Color(0x26462a), 0.3, rnd);
      g.computeVertexNormals();
      return noBark(g);
    }
    const pin = conifer === 'pinmar';
    const g = soft(crown(pin ? 2.4 : 2.7, 0, 0, pin ? 11.6 : 6.2, 0, pin ? 0.45 : 0.9, new THREE.Color(pin ? 0x3a5a2c : 0x4a6e34), rnd), V3(0, pin ? 11.2 : 5.6, 0), 0.5);
    const t = new THREE.CylinderGeometry(0.2, 0.3, pin ? 11 : 4.5, 3, 1, true).translate(0, pin ? 5.5 : 2.25, 0).toNonIndexed();
    paint(t, new THREE.Color(0x4f4436), 0.2, rnd);
    t.computeVertexNormals();
    return mergeGeometries([noBark(t), pin ? noBark(g) : leafyUv(g)])!;
  }
  if (conifer === 'pinmar') {
    // Pin maritime lointain : fût fin et parasol aplati.
    const t = new THREE.CylinderGeometry(0.12, 0.25, 11, 5, 1, true).translate(0, 5.5, 0).toNonIndexed();
    paint(t, new THREE.Color(0x5a3d2c), 0.2, rnd);
    t.computeVertexNormals();
    // Parasol en 3 lobes aplatis décalés (silhouette irrégulière), sombre dessous.
    const green = new THREE.Color(0x3a5a2c);
    const lobes = [crown(2.2, 0, 0, 12, 0, 0.42, green, rnd), crown(1.8, 0, 1.6, 11.6, 0.8, 0.45, green, rnd), crown(1.7, 0, -1.3, 11.8, -1.1, 0.45, green, rnd)].map((g, k) => soft(g, V3([0, 1.6, -1.3][k], 11.6, [0, 0.8, -1.1][k]), 0.5));
    return noBark(mergeGeometries([t, ...lobes])!);
  }
  if (conifer) {
    const a = new THREE.ConeGeometry(2.6, 7.5, 6, 1).translate(0, 5.2, 0).toNonIndexed();
    const b = new THREE.ConeGeometry(1.8, 5.5, 6, 1).translate(0, 9.2, 0).toNonIndexed();
    const g = mergeGeometries([a, b])!;
    paint(g, new THREE.Color(0x26462a), 0.3, rnd);
    g.computeVertexNormals();
    return noBark(soft(g, new THREE.Vector3(0, 6, 0), 0.5));
  }
  // Feuillu lointain : fût court et 4 masses (chou-fleur), même budget qu'une sphère détaillée.
  const t = new THREE.CylinderGeometry(0.14, 0.3, 4.5, 5, 1, true).translate(0, 2.25, 0).toNonIndexed();
  paint(t, new THREE.Color(0x4f4436), 0.2, rnd);
  t.computeVertexNormals();
  const green = new THREE.Color(0x4a6e34);
  const lobes = [crown(2.4, 0, 0, 6.9, 0, 0.85, green, rnd), crown(1.9, 0, 1.7, 5.8, 0.6, 0.85, green, rnd), crown(1.8, 0, -1.4, 6.0, 1.2, 0.85, green, rnd), crown(1.7, 0, 0.2, 5.6, -1.7, 0.85, green, rnd)].map((g, k) => soft(g, V3([0, 1.7, -1.4, 0.2][k], [6.9, 5.8, 6, 5.6][k] - 0.6, [0, 0.6, 1.2, -1.7][k]), 0.5));
  return mergeGeometries([noBark(t), ...lobes.map(leafyUv)])!;
}

/**
 * Dôme de ciel calculé (aube, soir) : dégradé horizon → zénith, horizon réchauffé du côté du
 * soleil, disque et halo, voile de nuages en bruit, dessiné derrière tout (test de profondeur,
 * sans écriture). Il suit la caméra ; son opacité suit l'ambiance (fondu avec le ciel HDRI).
 */
function skyDome(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uZen: { value: new THREE.Color(0x3e5d94) },
      uHor: { value: new THREE.Color(0xffaa66) },
      uSunCol: { value: new THREE.Color(0xff9548) },
      uSun: { value: new THREE.Vector3(0, 0.1, 1) },
      uOpacity: { value: 0 },
      uVeil: { value: 1 },
    },
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uSunCol; uniform vec3 uSun; uniform float uOpacity; uniform float uVeil;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 sd3 = normalize(vec3(uSun.x, max(uSun.y, 0.0), uSun.z));
        float sd = max(dot(d, sd3), 0.0);
        vec3 col = mix(uHor, uZen, pow(h, 0.38));
        // Horizon embrasé du côté du soleil.
        col = mix(col, uSunCol, pow(sd, 5.0) * (1.0 - smoothstep(0.0, 0.45, h)) * 0.75);
        // Nuages en voile, éclairés par en dessous côté soleil.
        vec2 q = d.xz / (h + 0.12) * 1.6;
        float n = noise(q) * 0.6 + noise(q * 2.3 + 7.0) * 0.3 + noise(q * 5.1) * 0.1;
        float cl = smoothstep(0.55, 0.85, n) * smoothstep(0.02, 0.18, h) * (1.0 - smoothstep(0.5, 0.9, h));
        vec3 cloud = mix(uZen * 0.75 + uHor * 0.35, uSunCol * 1.25 + vec3(0.12), pow(sd, 3.0));
        col = mix(col, cloud, cl * 0.65 * uVeil);
        // Soleil : disque et halo.
        col += uSunCol * (smoothstep(0.9993, 0.9997, sd) * 4.0 + pow(sd, 60.0) * 0.6 + pow(sd, 8.0) * 0.12);
        if (d.y < 0.0) col = uHor * 0.9;
        gl_FragColor = vec4(col, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(9000, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  m.visible = false;
  m.name = 'dome';
  return m;
}

/** Tache sombre et floue sous le vélo et le cycliste, posée sur la route. */
/**
 * 0.22.24 : matériau d'ombre commun aux objets opaques. three recopie la texture de l'objet dans
 * le matériau d'ombre même sans découpe (`map` sans `alphaTest`), d'où deux programmes d'ombre de
 * plus, identiques (texture lue pour rien) ; ici `map` et `alphaMap` restent toujours nulles.
 */
// 0.22.25 : `toNonIndexed` sur une géométrie déjà sans index (polyèdres de three) rend la même
// géométrie, mais écrit un avertissement à chaque appel (≈ 100 par chargement, 40 ms). Même
// résultat, sans l'avertissement.
const toNonIndexed = THREE.BufferGeometry.prototype.toNonIndexed;
THREE.BufferGeometry.prototype.toNonIndexed = function (this: THREE.BufferGeometry) {
  return this.index ? toNonIndexed.call(this) : this;
};
const OPAQUE_DEPTH = new THREE.MeshDepthMaterial();
for (const k of ['map', 'alphaMap']) Object.defineProperty(OPAQUE_DEPTH, k, { get: () => null, set: () => {} });

function contactShadow(): THREE.Group {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 64, 4, 32, 64, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.setTransform(1, 0, 0, 2, 0, -64);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide, forceSinglePass: true });
  // 0.22.24 : double face en une passe, comme le flou des rayons : même programme.
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 2.1), mat);
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  const grp = new THREE.Group();
  grp.add(m);
  return grp;
}

/** Maison : murs clairs avec fenêtres sombres, toit à deux pans (couleur par instance). */
function houseGeometries(): { walls: THREE.BufferGeometry; roof: THREE.BufferGeometry } {
  const rnd = mulberry32(5);
  const w = 9;
  const d = 7;
  const hgt = 5.2;
  const walls: THREE.BufferGeometry[] = [paint(new THREE.BoxGeometry(w, hgt + 3, d).translate(0, (hgt + 3) / 2 - 3.5, 0).toNonIndexed(), new THREE.Color(1, 1, 1), 0.04, rnd)];
  const dark = new THREE.Color(0.12, 0.13, 0.15);
  for (const z of [-d / 2 - 0.02, d / 2 + 0.02]) {
    for (const x of [-2.6, 0, 2.6]) {
      for (const y of [1.3, 3.6]) {
        if (z > 0 && x === 0 && y === 1.3) {
          walls.push(paint(new THREE.BoxGeometry(1.1, 2.1, 0.06).translate(x, 0.6, z).toNonIndexed(), new THREE.Color(0.32, 0.2, 0.12), 0, rnd));
          continue;
        }
        walls.push(paint(new THREE.BoxGeometry(1.0, 1.25, 0.06).translate(x, y, z).toNonIndexed(), dark, 0, rnd));
      }
    }
  }
  const wallsGeo = mergeGeometries(walls)!;
  // Toit : prisme le long de x, débord léger (0,3 m) : de plus grands débords se voyaient comme
  // des morceaux de toit qui dépassent (capture iPad 0.5.10).
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2 - 0.3, 0);
  shape.lineTo(0, 2.8);
  shape.lineTo(d / 2 + 0.3, 0);
  shape.lineTo(-d / 2 - 0.3, 0);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: w + 0.4, bevelEnabled: false }).translate(0, 0, -(w + 0.4) / 2).rotateY(Math.PI / 2).translate(0, hgt - 0.5, 0).toNonIndexed();
  paint(roof, new THREE.Color(1, 1, 1), 0.08, rnd);
  roof.computeVertexNormals();
  return { walls: wallsGeo, roof };
}

/** Balise de bord de route (blanche, bande noire). */
function postGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(3);
  return mergeGeometries([
    paint(new THREE.BoxGeometry(0.12, 0.8, 0.12).translate(0, 0.4, 0).toNonIndexed(), new THREE.Color(0.95, 0.95, 0.93), 0, rnd),
    paint(new THREE.BoxGeometry(0.125, 0.18, 0.125).translate(0, 0.78, 0).toNonIndexed(), new THREE.Color(0.08, 0.08, 0.08), 0, rnd),
  ])!;
}

// ------------------------------------------------------------------ recherche de la route la plus proche

// ------------------------------------------------------------------ monde

export interface WorldStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  textures: number;
  geometries: number;
  pixelRatio: number;
  heapMo?: number;
}

export interface RideState {
  distance: number;
  cadenceRpm: number;
  speedKmh: number;
  /** Mains en bas du cintre (décidé par la physique, `motion.drops`). */
  drops?: boolean;
}

/** Photo aérienne IGN (BD ORTHO, Licence Ouverte) de l'emprise du parcours, demandée au service WMS. */
/** Couleurs de la dernière photo aérienne lue (réutilisées d'un tronçon de Balade libre à l'autre). */
let orthoPix: { key: string; pix: { w: number; h: number; data: Uint8ClampedArray } } | null = null;

async function loadOrtho(r: RealCourse, size: number, anisotropy: number): Promise<THREE.Texture | null> {
  // 0.18.2 : d'abord la photo livrée avec le parcours (apercu-hd.webp : même emprise, BD ORTHO
  // 2048 px, déjà en cache après l'écran de présentation). Le WMS en direct prenait 7 à 21 s.
  try {
    const tex = await Promise.race([
      new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}parcours/${r.id}/apercu-hd.webp`),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('délai dépassé')), 15000)),
    ]);
    tex.colorSpace = THREE.SRGBColorSpace;
    // 0.22.15 : décodée hors du fil principal (2048 px), pas au premier tracé.
    await (tex.image as HTMLImageElement).decode?.().catch(() => undefined);
    log('Monde 3D : photo aérienne du parcours chargée');
    return tex;
  } catch {
    /* repli : WMS IGN en direct */
  }
  const [lon1, lat1, lon2, lat2] = r.emprise;
  const url =
    'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS&STYLES=' +
    `&CRS=EPSG:4326&BBOX=${lat1},${lon1},${lat2},${lon2}&WIDTH=${size}&HEIGHT=${size}&FORMAT=image/jpeg`;
  try {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const tex = await Promise.race([
      loader.loadAsync(url),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('délai dépassé')), 30000)),
    ]);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, anisotropy);
    log(`Monde 3D : photo aérienne IGN ${size} px chargée`);
    return tex;
  } catch (e) {
    log(`Monde 3D : photo aérienne IGN indisponible (${(e as Error).message ?? e})`);
    return null;
  }
}

/** Ville haussmannienne (Bordeaux, Paris) : pierre de taille, combles à la Mansard en zinc, sol dallé, platanes. */
function haussmann(c: Course): boolean {
  return c.real?.style === 'bordeaux' || c.real?.style === 'paris';
}

/** Générateur PMREM partagé par moteur (0.22.13) : ses shaders ne sont compilés qu'une fois. */
const pmremCache = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();
function pmremOf(r: THREE.WebGLRenderer): THREE.PMREMGenerator {
  let g = pmremCache.get(r);
  if (!g) pmremCache.set(r, (g = new THREE.PMREMGenerator(r)));
  return g;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly course: Course;
  private sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
  private rider = new Rider();
  /** Le cycliste boit une gorgée (conseil du coach, 0.13.6). */
  riderDrink(): void {
    this.rider.drinkSoon();
  }
  private running = false;
  private last = 0;
  private frames = 0;
  private fpsTime = 0;
  /** Relevé de performance (0.8.34), noté au Journal toutes les 30 s pendant la sortie. */
  private perf = { t0: 0, frames: 0, slow: 0, worst: 0, js: 0, gl: 0, calls: 0, tris: 0, n: 0 };
  /** Visibilité des arbres et bâtiments recalculée une image sur trois (0.8.34). */
  private cullTick = 0;
  private scale = 1;
  private slowSince = 0;
  /** Début de l'affichage : pas d'ajustement de résolution pendant la mise en route. */
  private startedAt = 0;
  private fastSince = 0;
  /** Plafond de résolution : une remontée suivie d'une rechute le fixe (sinon ça oscille). */
  private ceiling = 1;
  private raisedAt = 0;
  /** Baisses de résolution déjà faites (2 au plus par ouverture du monde). */
  private drops = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInit = false;
  private pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  private index!: RoadIndex;
  stats: WorldStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0, textures: 0, geometries: 0, pixelRatio: 1 };
  /** État du cycliste (fourni par l'appli). */
  state: () => RideState = () => ({ distance: 0, cadenceRpm: 85, speedKmh: 28 });
  dynamicResolution = true;
  envSource = 'ciel calculé';

  /**
   * `from` (Balade libre, 0.9.0) : monde en cours dont on reprend le moteur de rendu (un seul contexte
   * WebGL) et la taille d'image ; `leg` : parcours de ce monde (sinon le parcours partagé).
   */
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly quality: Quality,
    from?: World,
    leg?: Course,
  ) {
    this.course = leg ?? course();
    this.background = !!from;
    if (from) {
      this.renderer = from.renderer;
      this.allocated = from.allocated;
      this.scale = from.scale;
    } else {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias && quality.name !== 'ultra', powerPreference: 'high-performance' });
      // Diagnostic iPad : une perte du contexte WebGL (mémoire) fait clignoter tout l'écran.
      canvas.addEventListener('webglcontextlost', () => { if (!this.closing) log('Monde 3D : contexte WebGL perdu (mémoire ?)'); });
      canvas.addEventListener('webglcontextrestored', () => log('Monde 3D : contexte WebGL rétabli'));
    }
    // Étalonnage maison (grade.ts) puis ACES ; repli sur ACES seul si three change ses morceaux de shader.
    this.renderer.toneMapping = gradeReady() ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality.shadows > 0;
    // PCFSoftShadowMap n'existe plus en three r187 : remplacé par PCF au premier rendu, alors que
    // les shaders étaient déjà compilés (compileAsync) pour l'ancien mode → aucune ombre portée.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.4, 14000);
    if (quality.name === 'ultra') this.post = new UltraPost(this.renderer);
    this.resize();
  }

  /** Effets d'image (Ultra) ; `null` ailleurs : dessin direct à l'écran. */
  private post: UltraPost | null = null;

  private draw(): void {
    if (this.post) this.post.render(this.scene, this.camera, this.flareDir.copy(this.sunOffset).normalize(), this.flarePower);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Coût des postes sur cet appareil (Réglages › Tests iPad) : écran figé quelques secondes. */
  benchGpu(): string {
    const r = this.renderer;
    const hide = (label: string, list: THREE.Object3D[]): BenchCase => ({
      label,
      apply: () => {
        const was = list.map((o) => o.visible);
        list.forEach((o) => (o.visible = false));
        return () => list.forEach((o, i) => (o.visible = was[i]!));
      },
    });
    const ground: THREE.Object3D[] = [];
    const road: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (/^(terrain|accot)/.test(o.name)) ground.push(o);
      else if (/^(route|bordure|rues)/.test(o.name)) road.push(o);
    });
    const sky = [this.dome, this.skyMesh, this.clouds].filter((o) => !!o) as THREE.Object3D[];
    const cases: BenchCase[] = [
      hide('sol', ground),
      hide('route', road),
      hide('feuillage', this.vegMeshes),
      hide('herbe', this.grassMeshes),
      hide('bâtiments', this.buildingMeshes),
      hide('cycliste', [this.rider.group]),
      hide('ciel', sky),
    ];
    if (r.shadowMap.enabled)
      cases.push({ label: 'recalcul des ombres', apply: () => { r.shadowMap.autoUpdate = false; return () => { r.shadowMap.autoUpdate = true; }; } });
    const size = r.getSize(new THREE.Vector2());
    const pr = r.getPixelRatio();
    cases.push({
      label: 'la moitié des pixels',
      apply: () => {
        r.setPixelRatio(pr * Math.SQRT1_2);
        r.setSize(size.x, size.y, false);
        return () => { r.setPixelRatio(pr); r.setSize(size.x, size.y, false); };
      },
    });
    return benchGpu(r, () => this.draw(), cases, `${this.quality.name}, ${Math.round(size.x * pr)}×${Math.round(size.y * pr)}`);
  }

  get maxPixelRatio(): number {
    // Tablettes et téléphones (0.8.13, iPad 9 à 20 i/s en ×2) : la qualité haute garde ses ombres,
    // son herbe et sa distance de vue, mais l'image est calculée à ×1,2 au plus (0.8.38 : ×1,5 avant,
    // puis baisse automatique à ×1,2 après 20 s, visible comme un saut de netteté).
    const touch = (navigator.maxTouchPoints || 0) > 1 && this.quality.name !== 'ultra';
    // 0.30.5 : iPad fluide avec de la marge (retour utilisateur) : ×1,5 en haute (image plus nette,
    // montagnes comprises). Si les images par seconde chutent, `adapt` redescend à ×1,2.
    const cap = this.quality.name === 'haute' ? 1.5 : 1.2;
    return Math.min(window.devicePixelRatio || 1, touch ? Math.min(cap, this.quality.maxPixelRatio) : this.quality.maxPixelRatio);
  }

  /** Taille de l'image (px) déjà allouée : toute réallocation efface le canevas (flash sur iPad). */
  private allocated = '';
  /** Réallocations de l'image pendant la sortie (diagnostic des flashes, noté au Journal). */
  private reallocs = 0;
  /** Fermeture en cours (`dispose`) : la perte du contexte est voulue. */
  private closing = false;

  resize(reason = 'taille'): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const pr = this.maxPixelRatio * this.scale;
    const key = `${Math.floor(w * pr)}x${Math.floor(h * pr)}`;
    // Bluefy envoie des « resize » sans changement de taille (barre d'outils, rotation annulée) :
    // réécrire la taille du canevas l'efface quand même → image noire d'une trame.
    if (key === this.allocated) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      return;
    }
    const first = !this.allocated;
    this.allocated = key;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    if (!first && this.running) {
      this.reallocs++;
      log(`Monde 3D : image réallouée (${reason}) ${key} px`);
    }
    this.spray.resize(h * this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Redessin tout de suite : sinon le canevas effacé reste affiché jusqu'à la trame suivante.
    if (!first && this.running) {
      try {
        this.draw();
      } catch {
        /* sans gravité */
      }
    }
  }

  /** Construit pendant qu'un autre monde roule (Balade libre) : rendre la main souvent. */
  private readonly background: boolean;
  private sliceAt = 0;
  private sliceLabel = '';
  /** Plus longs calculs d'un seul tenant pendant la construction en arrière-plan (ms, étape). */
  longestSlices: { ms: number; label: string }[] = [];
  /** Durée de chaque étape de `build` (ms), dans l'ordre. */
  buildTimes: { label: string; ms: number }[] = [];
  /** Nombre de programmes et compilation parallèle (Journal, 0.22.13). */
  shaderInfo = '';
  /** Programmes à la fin du chargement (sondes : comparer avec `renderer.info.programs`). */
  loadPrograms = 0;
  /** Rend la main au navigateur si le calcul dure depuis plus de 10 ms (arrière-plan seulement). */
  private async slice(): Promise<void> {
    // Premier plan (0.13.3) : rend aussi la main toutes les 30 ms (écran de présentation fluide).
    const now = performance.now();
    if (now - this.sliceAt < (this.background ? 10 : 30)) return;
    if (this.background) this.noteSlice(now);
    await new Promise((r) => setTimeout(r, 0));
    this.sliceAt = performance.now();
  }
  private noteSlice(now: number): void {
    const ms = now - this.sliceAt;
    if (this.sliceAt <= 0) return;
    const top = this.longestSlices;
    if (top.length < 3 || ms > top[2].ms) {
      top.push({ ms, label: this.sliceLabel });
      top.sort((a, b) => b.ms - a.ms);
      top.length = Math.min(3, top.length);
    }
  }

  async build(progress: Progress): Promise<void> {
    const q = this.quality;
    const c = this.course;
    c.bumps = [];
    this.wallLanterns = []; // remis à zéro à chaque construction (posés plus loin)
    // Chronométrage (0.18.2) : temps passé dans chaque étape, noté au Journal par world-view.
    this.buildTimes = [];
    let stepAt = performance.now();
    let stepLabel = '';
    const lap = (label: string) => {
      const now = performance.now();
      if (stepLabel) {
        const last = this.buildTimes[this.buildTimes.length - 1];
        if (last && last.label === stepLabel) last.ms += now - stepAt;
        else this.buildTimes.push({ label: stepLabel, ms: now - stepAt });
      }
      stepAt = now;
      stepLabel = label;
    };
    // Compilation anticipée (0.18.2) : `compile` ne fait que soumettre les programmes (le pilote
    // les compile dans le processus graphique pendant que la construction continue) ; seuls les
    // nouveaux matériaux sont soumis à chaque fois. Le premier rendu n'attend plus que la fin.
    // 0.22.13 : temps de `compile` compté à part (Journal iPad : sur Safari la compilation bloque,
    // elle était comptée dans l'étape précédente : « Plantation des forêts » 15 s).
    let warmMs = 0;
    // 0.22.20 : matériaux à ne pas encore compiler (sol tant que sa carte de couleurs manque : son
    // shader en dépend, il était compilé deux fois). `compile` saute un objet sans matériau.
    let holdMat = (_m: THREE.Material): boolean => false;
    const warm = () => {
      if (this.background) return;
      const t0 = performance.now();
      const held: [THREE.Mesh, THREE.Material][] = [];
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m && !Array.isArray(m) && holdMat(m)) {
          held.push([o as THREE.Mesh, m]);
          (o as unknown as { material: null }).material = null;
        }
      });
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        /* sans gravité : le rendu compilera */
      }
      for (const [o, m] of held) o.material = m;
      const dt = performance.now() - t0;
      warmMs += dt;
      stepAt += dt;
    };
    const step = async (pct: number, label: string) => {
      if (pct >= 22 && pct < 100 && pct !== 90) warm();
      lap(label);
      progress(pct, label);
      if (this.background) this.noteSlice(performance.now());
      this.sliceLabel = label;
      await new Promise((r) => setTimeout(r, 0));
      this.sliceAt = performance.now();
    };

    // Reflets retenus jusqu'au départ (voir `MIRROR_HOLD`), sauf tronçon de balade construit en roulant.
    if (!this.background) MIRROR_HOLD.until = Infinity;
    // Photo aérienne demandée dès le départ (0.18.2) : elle arrive pendant le ciel et la route.
    const pixKey = c.real ? c.real.emprise.join(',') : '';
    const orthoP = c.real && orthoPix?.key !== pixKey ? loadOrtho(c.real, 2048, 1) : null;

    // ---------------- ciel et lumière
    await step(4, 'Préparation du ciel');
    const fogColor = new THREE.Color(0xbfcddb);
    installHaze();
    this.scene.fog = new THREE.Fog(fogColor, q.viewDistance * 0.75, q.viewDistance);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(210));
    const sky = new Sky();
    sky.scale.setScalar(13000);
    const u = sky.material.uniforms;
    u.turbidity.value = 4;
    u.rayleigh.value = 1.2;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(sunDir);
    const memo = skyMemo?.renderer === this.renderer ? skyMemo : null;
    if (memo) {
      // Balade libre : même moteur de rendu, ciel déjà calculé par le monde précédent (0.9.1).
      this.scene.environment = memo.env;
      this.scene.environmentIntensity = memo.hdr ? 0.8 : 0.35;
      this.envSource = memo.source;
      sky.material.fog = false;
      if (memo.hdr && !this.ownSky) {
        this.scene.background = memo.hdr;
        this.scene.backgroundIntensity = 0.95;
        this.skyMesh = null;
      } else {
        this.scene.add(sky);
        this.skyMesh = sky;
      }
    } else {
      // 0.22.13 : un seul générateur PMREM par moteur (ses trois shaders ne sont compilés qu'une
      // fois) ; le reflet du ciel calculé ne sert plus que si la photo HDR manque.
      const pmrem = pmremOf(this.renderer);
      sky.material.fog = false;
      this.scene.add(sky);
      this.skyMesh = sky;
      try {
        const hdr = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}hdri/ciel.hdr`);
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = pmrem.fromEquirectangular(hdr).texture;
        this.scene.environmentIntensity = 0.8;
        this.envSource = 'HDRI Poly Haven';
        // 0.13.9 : la photo sert aux reflets ; en qualité moyenne et haute, le fond est le ciel
        // calculé (soleil à la place de la lumière) avec des nuages qui bougent (`cloudLayer`).
        if (!this.ownSky) {
          this.scene.background = hdr;
          this.scene.backgroundIntensity = 0.95;
          this.scene.remove(sky);
          this.skyMesh = null;
        }
      } catch {
        const skyScene = new THREE.Scene();
        skyScene.add(sky);
        this.scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 1000).texture;
        // Le ciel calculé est très lumineux : reflets atténués, sinon tout paraît délavé.
        this.scene.environmentIntensity = 0.35;
        this.scene.add(sky);
        this.envSource = 'ciel calculé (HDRI absent)';
      }
      skyMemo = { renderer: this.renderer, env: this.scene.environment as THREE.Texture, hdr: (this.scene.background as THREE.Texture | null) ?? null, source: this.envSource };
    }
    if (this.ownSky) {
      // Dôme dégradé à la place du ciel calculé de three (trop pâle) ; son voile de nuages laisse
      // la place à la couche de nuages.
      if (this.skyMesh === sky) this.scene.remove(sky);
      this.skyMesh = null;
      this.scene.background = null;
      (this.dome.material as THREE.ShaderMaterial).uniforms.uVeil.value = 0;
      this.clouds = cloudLayer();
      this.scene.add(this.clouds);
      this.sunFlare = new SunFlare();
      this.scene.add(this.sunFlare.object);
    }
    this.sunOffset.copy(sunDir).multiplyScalar(150);
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(this.hemi);
    this.scene.add(this.dome);
    this.sunDir.copy(sunDir);
    if (q.shadows > 0) {
      this.sun.castShadow = true;
      // 0.22.36 : sur tablette, carte de 1536 px pour ±64 m (même finesse que 2048 px pour ±85 m,
      // 44 % de pixels d'ombre en moins ; les ombres finissent en fondu, voir haze.ts).
      // Un portable à écran tactile garde les réglages du PC en ultra.
      const touch = (navigator.maxTouchPoints || 0) > 1 && q.name !== 'ultra';
      const mapPx = touch && q.shadows >= 2048 ? 1536 : q.shadows;
      const maxTex = this.renderer.capabilities.maxTextureSize;
      this.sun.shadow.mapSize.set(Math.min(mapPx, maxTex), Math.min(mapPx, maxTex));
      const cam = this.sun.shadow.camera;
      // Zone d'ombres large (≈ 170 m) : les bâtiments ombrent la rue et leurs voisins, pas
      // seulement autour du cycliste (référence : captures Biketerra, idée seulement).
      const span = q.shadows >= 4096 ? 130 : q.shadows >= 2048 ? (touch ? 64 : 85) : 60;
      cam.left = cam.bottom = -span;
      cam.right = cam.top = span;
      this.shadowSpan = span;
      cam.near = 10;
      cam.far = 400;
      // Sans cet appel, la zone d'ombres restait celle par défaut (±5 m) : seul le cycliste
      // avait une ombre, jamais les bâtiments ni les arbres.
      cam.updateProjectionMatrix();
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.4;
      // Ombres adoucies : le ciel éclaire aussi les zones à l'ombre (sinon elles virent au noir).
      this.sun.shadow.intensity = 0.85 * (1 - Math.min(1, this.ambNow.rain / 0.35) * 0.75);
    }

    // ---------------- route
    await step(12, 'Construction de la route');
    this.index = new RoadIndex(c);
    const n = c.n;
    // Parcours non bouclé (départ et arrivée éloignés) : pas de faces entre le dernier et le premier
    // point (avant 0.6.10, une nappe traversait la carte : coin au départ du Cap Ferrat, herbe sur la
    // route au départ de l'île de Ré).
    const closed = c.closed;
    // Lignes de départ et d'arrivée (arches posées plus bas) : rien de superflu autour (0.13.15,
    // capture : glissières doublant les barrières, voitures garées et poubelles près de l'arche).
    /** Voitures garées (0.13.22) : pas d'arbre planté à travers (capture : platane dans une voiture). */
    const parkedSpots: Parked[] = [];
    const nearParked = (x: number, z: number, r: number) =>
      parkedSpots.some((p) => {
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz > 49) return false;
        // Repère de la voiture : long (cap `yaw`, demi-longueur 2,4 m) et travers (demi-largeur 1 m).
        const a = Math.abs(dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw));
        const b = Math.abs(dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw));
        return a < 2.4 + r && b < 1 + r;
      });
    const lineDs = c.real?.ouvert ? [] : closed ? [0] : [OPEN_START_M, c.length - 8];
    const nearLine = (i: number, r = 90) =>
      lineDs.some((m) => {
        let g = Math.abs(i * c.ds - m);
        if (closed) g = Math.min(g, c.length - g);
        return g < r;
      });
    // Largeur de chaussée variable : de 6,5 m à 4,6 m (petite route sans marquage) sur une partie
    // du tracé, tirée au bruit, avec des transitions d'environ 60 m. Pleine largeur en ville et
    // près des ponts. Les accotements, le fossé et la bordure suivent le bord (edgeShift).
    // Bourgs : là où des bâtiments BD TOPO bordent la route (à moins de ~12 m du bord), trottoir pavé
    // à bordure, pas de fossé ni d'herbe au bord, pleine largeur (0.6.10, captures de l'île de Ré).
    const town = new Float32Array(n);
    if (c.real?.buildings && !c.real.ville) {
      const raw = new Float32Array(n);
      const reach = Math.ceil(18 / c.ds);
      await this.slice();
      for (const b of c.real.buildings) {
        const np = b.pts.length / 2;
        if (np < 3) continue;
        let mx = 0;
        let mz = 0;
        await this.slice();
        for (let k = 0; k < np; k++) {
          mx += b.pts[k * 2];
          mz += b.pts[k * 2 + 1];
        }
        mx /= np;
        mz /= np;
        let rad = 0;
        await this.slice();
        for (let k = 0; k < np; k++) rad = Math.max(rad, Math.hypot(b.pts[k * 2] - mx, b.pts[k * 2 + 1] - mz));
        const nr = this.index.nearest(mx, mz, 3);
        if (nr.i < 0 || nr.d - rad > 15) continue;
        await this.slice();
        for (let k = -reach; k <= reach; k++) raw[(nr.i + k + n) % n] += 1;
      }
      const half = Math.max(1, Math.round(40 / c.ds));
      let acc = 0;
      await this.slice();
      for (let k = -half; k <= half; k++) acc += Math.min(1, raw[(k + n) % n] / 2);
      await this.slice();
      for (let i = 0; i < n; i++) {
        // Au moins ~45 % du voisinage (±40 m) bordé de maisons ; jamais sur un pont.
        town[i] = c.bridge[i] ? 0 : THREE.MathUtils.smoothstep(acc / (2 * half + 1), 0.3, 0.55);
        acc += Math.min(1, raw[(i + half + 1) % n] / 2) - Math.min(1, raw[(i - half + n) % n] / 2);
      }
    }
    // Oisans (0.29.2) : pas de bouts de trottoir de moins de 100 m isolés dans la campagne.
    if (c.real?.id === 'oisans' || c.real?.id === 'campan') {
      for (let i = 0, from = -1; i <= n; i++) {
        if (i < n && town[i]! >= 0.5) { if (from < 0) from = i; }
        else if (from >= 0) {
          if ((i - from) * c.ds < 100 && from > 0 && i < n) town.fill(0.45, from, i);
          from = -1;
        }
      }
    }
    this.town = town;
    /** Lotissement (0.8.47, clôtures du cadastre) : rues étroites sans marquage, bordure basse et
     *  accotement d'herbe au lieu du trottoir pavé, clôtures, poteaux et fils (photos de l'utilisateur). */
    const lot = !!c.real?.fences?.length;
    /** Rues de desserte étroites du parcours (BD TOPO, 0.8.47) : la rue principale d'un bourg garde
     *  son marquage et son trottoir. Indices de la route source (même pas que c.ds). */
    const lotRow = new Uint8Array(n);
    if (lot && c.real?.etroit) {
      await this.slice();
      for (const [a, b] of c.real.etroit) for (let i = c.sampleOf(a); i <= c.sampleOf(b) && i < n; i++) lotRow[i] = 1;
    }
    const isLot = (i: number) => lotRow[((i % n) + n) % n] === 1 && town[((i % n) + n) % n] >= 0.5;
    // ---- Cœur de bourg (0.8.53, photos de Castres-Gironde) : distance de la façade la plus proche
    // de chaque côté (frontL côté −1, frontR côté +1), d'après les contours BD TOPO échantillonnés
    // tous les mètres. Rangées « cœur » : bourg, façades à moins de hw + 7,5 m (minimum sur ±8 m),
    // à moins de 700 m d'une église : trottoir jusqu'aux murs, barrières bleues, bordure jaune,
    // lanternes murales au lieu des lampadaires.
    const frontS = [new Float32Array(n).fill(99), new Float32Array(n).fill(99)];
    /** Murs dessinés (case de 1 m → hauteur du mur), pour accrocher les lanternes (0.19.2). */
    const wallCells = new Map<number, number>();
    /** Hauteur du plus haut mur dessiné à moins d'environ 1,5 m de (x, z), 0 si aucun. */
    const wallNear = (x: number, z: number) => {
      const cx = Math.floor(x), cz = Math.floor(z);
      let top = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) top = Math.max(top, wallCells.get((cx + a) * 1e6 + cz + b) ?? 0);
      return top;
    };
    if (c.real?.buildings && !c.real.ville) {
      await this.slice();
      for (const b of c.real.buildings) {
        const np = b.pts.length / 2;
        await this.slice();
        // 0.19.2 : murs réellement dessinés (bâtiment gardé, assez haut) pour accrocher les lanternes.
        let minD = Infinity;
        for (let k = 0; k < np; k++) minD = Math.min(minD, this.index.nearest(b.pts[k * 2], b.pts[k * 2 + 1], 2).d);
        const top = b.eave ?? b.h;
        const holds = minD > ROAD_WIDTH / 2 + 1.5 && top >= 2.9;
        for (let k = 0; k < np; k++) {
          const x0 = b.pts[k * 2], z0 = b.pts[k * 2 + 1];
          const x1 = b.pts[((k + 1) % np) * 2], z1 = b.pts[((k + 1) % np) * 2 + 1];
          const L = Math.hypot(x1 - x0, z1 - z0);
          const m = Math.max(1, Math.ceil(L));
          for (let t = 0; t < m; t++) {
            const x = x0 + ((x1 - x0) * t) / m, z = z0 + ((z1 - z0) * t) / m;
            if (holds) {
              const key = Math.floor(x) * 1e6 + Math.floor(z);
              wallCells.set(key, Math.max(wallCells.get(key) ?? 0, top));
            }
            const nr = this.index.nearest(x, z, 2);
            if (nr.i < 0 || nr.d > 16) continue;
            const i = nr.i;
            const dx = c.x[(i + 1) % n] - c.x[(i - 1 + n) % n], dz = c.z[(i + 1) % n] - c.z[(i - 1 + n) % n];
            const side = (x - c.x[i]) * -dz + (z - c.z[i]) * dx > 0 ? 1 : 0;
            if (nr.d < frontS[side][i]) frontS[side][i] = nr.d;
          }
        }
      }
    }
    const churchPts = (c.real?.reperes ?? []).filter((r) => r[0] === 'eglise').map((r) => [r[2], r[3]] as [number, number]);
    const coreRow = [new Uint8Array(n), new Uint8Array(n)];
    if (churchPts.length && !c.real?.ville) {
      const w = Math.max(1, Math.round(8 / c.ds));
      await this.slice();
      for (let i = 0; i < n; i++) {
        if (town[i] < 0.5 || c.bridge[i]) continue;
        if (!churchPts.some(([x, z]) => Math.hypot(c.x[i] - x, c.z[i] - z) < 700)) continue;
        await this.slice();
        for (let s = 0; s < 2; s++) {
          let mn = 99;
          for (let k = -w; k <= w; k++) mn = Math.min(mn, frontS[s][(i + k + n) % n]);
          if (mn < ROAD_WIDTH / 2 + 7.5) coreRow[s][i] = 1;
        }
      }
    }
    // Une rue de bourg à façades alignées n'est pas une desserte de lotissement : pleine largeur,
    // marquage et trottoirs (la rue principale de Castres était classée « étroite »).
    {
      const w = Math.max(1, Math.round(20 / c.ds));
      await this.slice();
      for (let i = 0; i < n; i++) if (coreRow[0][i] || coreRow[1][i]) for (let k = -w; k <= w; k++) lotRow[(i + k + n) % n] = 0;
    }
    /** Côté sg (−1 | 1) d'une rangée de cœur de bourg. */
    const isCore = (i: number, sg: number) => coreRow[sg > 0 ? 1 : 0][((i % n) + n) % n] === 1;
    /** Façade de ce côté, lissée (min sur ±3 m) ; 99 si aucune. */
    const frontAt = (i: number, sg: number) => {
      const f = frontS[sg > 0 ? 1 : 0];
      let mn = 99;
      for (let k = -3; k <= 3; k++) mn = Math.min(mn, f[(i + k + n) % n]);
      return mn;
    };
    const halfW = new Float32Array(n).fill(ROAD_WIDTH / 2);
    if (!c.real?.ville) {
      const raw = new Float32Array(n);
      const reach = Math.ceil(40 / c.ds);
      const nearBr = new Uint8Array(n);
      await this.slice();
      for (let i = 0; i < n; i++) if (c.bridge[i]) for (let k = -reach; k <= reach; k++) nearBr[(i + k + n) % n] = 1;
      await this.slice();
      for (let i = 0; i < n; i++) {
        const v = valueNoise((i * c.ds) / 900, 51.3);
        // Voie verte : étroite partout, sans marquage (enduit gravillonné), sauf en bourg.
        raw[i] = c.real?.piste ? (town[i] > 0.5 ? 0 : 1) : nearBr[i] ? 0 : town[i] > 0.05 ? (lotRow[i] ? 1 : 0) : 1 - THREE.MathUtils.smoothstep(v, 0.36, 0.44);
      }
      const half = Math.max(1, Math.round(30 / c.ds));
      let acc = 0;
      let dirt = 0;
      const dr = (i: number) => (c.cobbles[(i + n) % n] === 2 ? 1 : 0);
      const hd = Math.max(1, Math.round(12 / c.ds));
      await this.slice();
      for (let k = -half; k <= half; k++) acc += raw[(k + n) % n];
      for (let k = -hd; k <= hd; k++) dirt += dr(k);
      await this.slice();
      for (let i = 0; i < n; i++) {
        halfW[i] = ROAD_WIDTH / 2 - NARROW * (acc / (2 * half + 1)) - DIRT_NARROW * (dirt / (2 * hd + 1));
        acc += raw[(i + half + 1) % n] - raw[(i - half + n) % n];
        dirt += dr(i + hd + 1) - dr(i - hd);
      }
    }
    // 0.25.0 : parcours VTT, un sentier de 2 m (le cycliste roule au milieu, voir `laneBase`).
    if (c.real?.id?.startsWith('vtt-')) halfW.fill(1);
    this.halfW = halfW;
    /** Tronçons parcourus deux fois (aller et retour) : chaussées superposées. */
    const over = overlapFlags(c.x, c.z, halfW, c.ds);
    /** Décalage latéral réel d'une colonne nominale a (≥ 3,25 m, route de 6,5 m) au point i. */
    const edgeShift = (i: number, a: number) => a + (halfW[((i % n) + n) % n] - ROAD_WIDTH / 2) * (1 - THREE.MathUtils.smoothstep(a, ROAD_WIDTH / 2, 12));
    /** Inverse approché : distance nominale (profil du fossé) d'une distance réelle d à l'axe. */
    const nominal = (i: number, d: number) => {
      const sh = halfW[((i % n) + n) % n] - ROAD_WIDTH / 2;
      return sh ? d - sh * (1 - THREE.MathUtils.smoothstep(d, ROAD_WIDTH / 2 + sh, 12)) : d;
    };
    {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const narrow: number[] = [];
      const townA: number[] = [];
      const cob: number[] = [];
      await this.slice();
      for (let k = 0; k <= n; k++) {
        const i = k % n;
        c.at(i * c.ds, this.pt);
        const rx = -this.pt.dz;
        const rz = this.pt.dx;
        const y = c.y[i];
        const along = k * c.ds;
        const hw = halfW[i];
        pos.push(c.x[i] - rx * hw, y + 0.02, c.z[i] - rz * hw, c.x[i] + rx * hw, y + 0.02, c.z[i] + rz * hw);
        uv.push(0, along / 12, 1, along / 12);
        const nar = (ROAD_WIDTH / 2 - hw) / NARROW;
        narrow.push(nar, nar);
        townA.push(town[i], town[i]);
        cob.push(c.cobbles[i], c.cobbles[i]);
        if (k < n && (closed || k < n - 1)) {
          const b = k * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const roadGeo = new THREE.BufferGeometry();
      roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      roadGeo.setAttribute('aNarrow', new THREE.Float32BufferAttribute(narrow, 1));
      roadGeo.setAttribute('aTown', new THREE.Float32BufferAttribute(c.real?.ville ? townA.map(() => 1) : townA, 1));
      roadGeo.setAttribute('aCobble', new THREE.Float32BufferAttribute(cob, 1));
      roadGeo.setAttribute('aOver', new THREE.Float32BufferAttribute(Array.from({ length: (n + 1) * 2 }, (_, v) => over[(v >> 1) % n]!), 1));
      roadGeo.setIndex(idx);
      roadGeo.computeVertexNormals();
      const road = new THREE.Mesh(roadGeo, this.roadMat); road.name = "route";
      this.roadMat.map = asphaltTexture();
      // 0.7.0 : chaussée PBR abîmée (textures CC0 de public/pbr) ; qualité basse : texture calculée seule.
      const roadSets = this.quality.name === 'basse' ? null : await loadPbrs(['asphalte', 'gravillon', 'terre'], isHigh(this.quality) ? 16 : 8);
      const chalk = c.real && regionOf(c.real.id, c.real.style).id === 'graves' ? 1 : 0;
      if (roadSets) roadPbr(this.roadMat, roadSets, this.wind, chalk);
      else roadPatches(this.roadMat);
      road.receiveShadow = true;
      this.scene.add(road);
    }

    // ---------------- relief : une seule fonction de hauteur pour le sol, les accotements et les objets
    await step(18, 'Construction du relief');
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    await this.slice();
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, c.x[i]);
      maxX = Math.max(maxX, c.x[i]);
      minZ = Math.min(minZ, c.z[i]);
      maxZ = Math.max(maxZ, c.z[i]);
    }
    const margin = 1300;
    const sizeX = maxX - minX + 2 * margin;
    const sizeZ = maxZ - minZ + 2 * margin;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const smooth = THREE.MathUtils.smoothstep;
    // Distance à la route au-delà de la grille fine : grandes cases de l'index (0.22.9 ; avant,
    // un point sur dix de tout le tracé était parcouru, 2–3 s du chargement des Graves).
    await this.slice();
    const road = (x: number, z: number): { d: number; i: number } => {
      const near = this.index.nearest(x, z);
      if (near.i >= 0) return near;
      return { d: this.index.far(x, z).d, i: -1 };
    };
    this.roadDistance = (x, z) => road(x, z).d;
    /** Cases occupées par les rues voisines (0.8.46) : rien n'y est planté, le trottoir s'interrompt. */
    const sMask = c.real?.streets?.length ? streetMask(c.real.streets) : null;
    const onStreet = (x: number, z: number) => !!sMask && sMask.has(x, z);
    /** Collines : bosses arrondies et crêtes allongées (entre -0,4 et 1 environ). */
    const hills = (x: number, z: number) => {
      const a = fbm(x / 420 + 3, z / 420 - 7, 4);
      const r = 1 - Math.abs(fbm(x / 950 - 2, z / 950 + 5, 3) * 2 - 1);
      return (a - 0.42) * 1.7 + r * r * 0.7;
    };
    /** Fossé : accotement, creux, puis remontée (profil en travers, m). */
    const ditch = (d: number) => {
      if (d < 3.25) return -0.03;
      if (d < 4.4) return -0.03 - ((d - 3.25) / 1.15) * 0.07;
      if (d < 6) return -0.1 - ((d - 4.4) / 1.6) * 0.45;
      if (d < 8) return -0.55 + ((d - 6) / 2) * 0.25;
      return -0.3;
    };
    /** Profil en travers au point i (distance nominale d) : fossé, ou trottoir plat dans un bourg. */
    const ditchAt = (i: number, d: number) => {
      const t = town[((i % n) + n) % n];
      const f = ditch(d);
      return t ? f + ((d < 3.25 ? -0.03 : 0.1) - f) * t : f;
    };
    const fineGround = !!c.real?.fine;
    const heightAt = (x: number, z: number, near = road(x, z)) => {
      const d = near.d;
      const amp = c.real ? 0 : smooth(d, 14, 300) * 55 + smooth(d, 250, 1200) * 230;
      const hh = hills(x, z) * amp;
      // Sous l'eau, le fond descend (la surface est dessinée à part, au niveau mesuré).
      const wet = c.real ? c.surface(x, z) === 'eau' : false;
      let far = c.terrain(x, z) - (wet ? 2.5 : 0);
      // 0.23.24 : quais de Bordeaux plats. Le relief y compte des toits, et l'exagération des pentes en
      // faisait des pics ; la rive d'en face (coteaux, à plus d'un kilomètre) garde sa hauteur.
      if (c.real?.id === 'bordeaux') far = Math.min(far, (near.i < 0 ? 8 : c.y[near.i] + 2) + smooth(d, 700, 1800) * 200);
      if (near.i < 0) return far + hh;
      const i = near.i;
      // 0.23.97 : pistes des Landes, pays plat : les bosses du relief (cimes des pins), amplifiées à
      // l'affichage, enfermaient la piste entre deux talus nus.
      if (c.real && (c.real.id === 'piste-arcachon' || c.real.id === 'gravel-landes')) far = c.y[i] + (far - c.y[i]) * (0.2 + 0.8 * smooth(d, 60, 260));
      // Sous un pont : le sol (ou la rivière), pas la chaussée.
      if (c.bridge[i]) return far;
      const i0 = (i - 1 + n) % n;
      const i1 = (i + 1) % n;
      let dx = c.x[i1] - c.x[i0];
      let dz = c.z[i1] - c.z[i0];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      // Dévers du terrain : la route est taillée dans le flanc (talus d'un côté, contrebas de l'autre).
      const lat = (x - c.x[i]) * -dz + (z - c.z[i]) * dx;
      const slope = (fbm((i * c.ds) / 380 + 0.5, 4.2, 2) - 0.5) * 1.2;
      const latEff = Math.sign(lat) * Math.min(130, Math.max(0, Math.abs(lat) - 7));
      const latH = c.real ? 0 : slope * latEff * (1 - smooth(d, 150, 235));
      const base = c.y[i] + ditchAt(i, nominal(i, d));
      // Relief fin LiDAR (0.18.8) : le vrai terrain dès 10 m (talus, déblais, berges) ; sans lui, le
      // relief grossier (maille 20–25 m) n'est pris en entier qu'à 235 m de la route.
      const h = base + (far - base) * (wet ? smooth(d, 6, 26) : fineGround ? smooth(d, 9, 40) : smooth(d, 40, 235)) + latH + hh;
      // Route nettement au-dessus du relief (0.13.19, rive d'Aiguebelette : 25 m au-dessus du lac) :
      // talus à 45° depuis le fossé, sinon le sol restait à plat jusqu'au bord de l'eau puis tombait
      // d'un coup (paroi). Sans effet sous 6 m d'écart.
      const drop = c.y[i] - far;
      if (!c.real || drop < 6) return h;
      const talus = Math.max(far, Math.min(h, c.y[i] - 0.3 - Math.max(0, d - 5)));
      return h + (talus - h) * smooth(drop, 6, 12);
    };
    this.heightAt = (x, z) => groundAt(x, z);
    // Occlusion ambiante au pied des murs et sous les arbres (0.18.8), hors qualité basse.
    // Hauteur : le plus haut du sol calculé et de la grille du terrain (entre 40 et 64 m de la route,
    // la grille grossière peut passer au-dessus des accotements).
    let gridAt: ((x: number, z: number) => number) | null = null;
    const aoB = c.real && q.name !== 'basse' ? new AoBuilder((x, z) => Math.max(groundAt(x, z), gridAt ? gridAt(x, z) : -1e9)) : null;

    const forest = (x: number, z: number) => fbm(x / 650 + 40, z / 650 - 12, 3) + hills(x, z) * 0.1;
    const isForest = (x: number, z: number) => (c.real ? c.surface(x, z) === 'foret' : forest(x, z) > 0.58);
    const palette = [
      new THREE.Color(0.44, 0.57, 0.26),
      new THREE.Color(0.55, 0.63, 0.3),
      new THREE.Color(0.76, 0.67, 0.36),
      new THREE.Color(0.5, 0.42, 0.3),
      new THREE.Color(0.37, 0.5, 0.22),
      new THREE.Color(0.66, 0.68, 0.34),
    ];
    const forestCol = new THREE.Color(0.2, 0.3, 0.15);
    const verge = new THREE.Color(0.4, 0.55, 0.16);
    const dirtVerge = new THREE.Color(0.3, 0.26, 0.14);
    const gravel = new THREE.Color(0.4, 0.37, 0.2); // 0.23.102 : terre ; le gris clair virait au lilas sur la texture d'herbe
    const col = new THREE.Color();
    /** Indice de parcelle (champ) au point donné : bords irréguliers. */
    const parcel = (x: number, z: number) => {
      const wx = x + (valueNoise(x / 90, z / 90) - 0.5) * 70;
      const wz = z + (valueNoise(x / 90 + 5, z / 90 + 9) - 0.5) * 70;
      return Math.floor(valueNoise(Math.floor(wx / 140) * 1.7, Math.floor(wz / 110) * 1.3) * palette.length) % palette.length;
    };
    // Parcours réel : photo aérienne IGN plaquée sur le sol (sinon couleurs tirées du masque).
    // Parcours réel : la photo aérienne IGN ne sert qu'à colorer le sol (champs, forêts, villages,
    // à ≈ 8 m près) ; le grain vient de la texture de sol habituelle, éclairée normalement.
    // (Plaquée telle quelle, une photo vue d'avion est floue et étirée au ras du sol.)
    let pix: { w: number; h: number; data: Uint8ClampedArray } | null = null;
    let orthoKeep: THREE.Texture | null = null;
    if (c.real && orthoPix?.key === pixKey) pix = orthoPix.pix; // Balade libre : même zone à chaque tronçon
    else if (c.real) {
      await step(20, 'Photo aérienne IGN');
      const tex = await (orthoP ?? loadOrtho(c.real, 2048, 1));
      if (tex) {
        const n = 1024;
        const cv = document.createElement('canvas');
        cv.width = cv.height = n;
        const g = cv.getContext('2d', { willReadFrequently: true })!;
        g.filter = 'blur(1px)';
        g.drawImage(tex.image as CanvasImageSource, 0, 0, n, n);
        pix = { w: n, h: n, data: g.getImageData(0, 0, n, n).data };
        orthoPix = { key: pixKey, pix };
        // Gardée pour le détail du sol lointain (hors qualité basse et ville).
        if (q.name !== 'basse' && !c.real.ville) {
          tex.anisotropy = 2;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          orthoKeep = tex;
          this.orthoTex = tex;
        } else tex.dispose();
      }
      this.envSource += pix ? ' · couleurs : photo aérienne IGN' : ' · photo aérienne indisponible';
    }
    const water = new THREE.Color(0.16, 0.2, 0.16);
    const built = new THREE.Color(0.62, 0.6, 0.56);
    const orthoU = (x: number) => (c.real ? (x - c.real.relief.x0) / ((c.real.relief.nx - 1) * c.real.relief.maille) : 0);
    const orthoV = (z: number) => (c.real ? (z - c.real.relief.z0) / ((c.real.relief.nz - 1) * c.real.relief.maille) : 0);
    /** Couleur de la photo au point (bilinéaire), en valeurs 0–1. */
    const photo = (x: number, z: number, out: THREE.Color) => {
      const P = pix!;
      const fx = Math.min(P.w - 1.001, Math.max(0, orthoU(x) * (P.w - 1)));
      const fz = Math.min(P.h - 1.001, Math.max(0, orthoV(z) * (P.h - 1)));
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      const u = fx - i;
      const v = fz - j;
      const at = (ii: number, jj: number, k: number) => P.data[(jj * P.w + ii) * 4 + k];
      const ch = (k: number) =>
        ((at(i, j, k) * (1 - u) + at(i + 1, j, k) * u) * (1 - v) + (at(i, j + 1, k) * (1 - u) + at(i + 1, j + 1, k) * u) * v) / 255;
      out.setRGB(ch(0), ch(1), ch(2));
      // Plus de couleur et un peu plus clair : la photo est terne et prise en plein jour.
      const l = (out.r + out.g + out.b) / 3;
      const k = 1.9;
      out.setRGB((l + (out.r - l) * k) * 0.97, (l + (out.g - l) * k) * 1.06, (l + (out.b - l) * k) * 0.78);
      // Prés : vert plus jaune et plus franc (la photo tire sur le bleu-vert).
      if (out.g > out.r && out.g > out.b) out.lerp(verge, 0.3);
      return out;
    };
    const uvAt = (x: number, z: number, out: number[]) => out.push(x / 6, z / 6);
    const city = !!c.real?.ville;
    this.isCity = city;
    // Couleurs linéaires (≈ gris beige moyen en sRGB) : un sol clair éblouit sous le ciel HDRI.
    const pave = new THREE.Color(0.25, 0.235, 0.21);
    const park = new THREE.Color(0.11, 0.2, 0.06);
    /** Part de litière (sous-bois) du dernier point de `colorAt`, rangée dans l'alpha de la carte de couleurs. */
    let litW = 0;
    const parisGreen = c.real?.style === 'paris';
    // 0.23.79 : baie du Mont-Saint-Michel, tangue gris-beige (la grève sortait blanche comme de la neige).
    const bay = c.real?.id === 'mont-saint-michel';
    const bayWet = new THREE.Color(0.2, 0.17, 0.12);
    const baySand = new THREE.Color(0.38, 0.32, 0.22);
    // 0.23.80 : rivages des parcours côtiers, sable ou galets (la plage sortait en pelouse).
    const shore = c.real?.mer ? new THREE.Color(...((['nice', 'etretat'].includes(c.real.id ?? '') ? [0.27, 0.26, 0.24] : [0.46, 0.36, 0.2]) as [number, number, number])) : null;
    const dryGrass = new THREE.Color(0x9a8a52);
    const scree = new THREE.Color(0x8d857a);
    const colorAt = (x: number, z: number, d: number, out: THREE.Color) => {
      litW = 0;
      if (shore && d > 6 && c.terrain(x, z) < 2.2 * c.vis && c.surface(x, z) === 'champ') return out.copy(shore).multiplyScalar(0.85 + fbm(x / 14, z / 14, 2) * 0.3);
      if (bay && d > 30 && c.terrain(x, z) < 3.5 && c.surface(x, z) !== 'eau') {
        return out.copy(baySand).lerp(bayWet, Math.min(1, Math.max(0, fbm(x / 140, z / 90, 3) * 2.4 - 0.7))).multiplyScalar(0.92 + fbm(x / 12, z / 40, 2) * 0.16);
      }
      if (city) {
        const sf = c.surface(x, z);
        if (sf === 'eau') return out.copy(water);
        out.copy(sf === 'foret' && d > 6 ? park : pave);
        // Paris (0.18.4) : terrain libre loin des rues = squares et pelouses (pentes de la butte Montmartre).
        if (parisGreen && sf === 'champ' && d > 12) out.lerp(park, Math.min(1, (d - 12) / 10) * 0.8);
        return out.multiplyScalar(0.9 + fbm(x / 25, z / 25, 2) * 0.2);
      }
      if (pix) {
        if (d < 4.5) return out.copy(gravel);
        const sf = c.surface(x, z);
        if (sf === 'eau') return out.copy(water);
        // Près de la route, la photo montre l'asphalte : on la prend un peu plus loin du bord, et on verdit.
        photo(x, z, out);
        if (sf === 'foret') litW = Math.min(1, Math.max(0, (d - 9) / 8));
        // Haute montagne (0.27.0) : on garde les couleurs de la photo (pelouse rase, terre, pierriers)
        // presque jusqu'au bord, avec des plaques d'herbe sèche et de caillasse.
        if (c.real?.id === 'vtt-emparis') {
          const patch = fbm(x / 9 + 31, z / 9 - 17, 3);
          if (patch > 0.56) out.lerp(dryGrass, Math.min(1, (patch - 0.56) / 0.1) * 0.55);
          else if (patch < 0.42) out.lerp(scree, Math.min(1, (0.42 - patch) / 0.1) * 0.6);
          if (d < 10) out.lerp(verge, (1 - Math.max(0, d - 4.5) / 5.5) * 0.4);
        } else if (d < 22) out.lerp(verge, (1 - Math.max(0, d - 6) / 16) * 0.75);
        return out.multiplyScalar(0.92 + fbm(x / 30, z / 30, 2) * 0.16);
      }
      if (d < 4.5) return out.copy(gravel);
      if (c.real) {
        const sf = c.surface(x, z);
        if (sf === 'eau') return out.copy(water);
        out.copy(sf === 'foret' ? forestCol : sf === 'bati' ? built : palette[parcel(x, z)]);
        if (sf === 'foret') litW = Math.min(1, Math.max(0, (d - 9) / 8));
        if (d < 40 && sf !== 'bati') out.lerp(verge, (1 - Math.max(0, d - 8) / 32) * 0.6);
        return out.multiplyScalar(0.9 + fbm(x / 60, z / 60, 2) * 0.2);
      }
      out.copy(palette[parcel(x, z)]);
      const f = forest(x, z);
      if (f > 0.55) {
        out.lerp(forestCol, Math.min(1, (f - 0.55) / 0.05));
        litW = Math.min(1, (f - 0.55) / 0.08) * Math.min(1, Math.max(0, (d - 9) / 8));
      }
      if (d < 40) out.lerp(verge, 1 - Math.max(0, d - 8) / 32);
      return out.multiplyScalar(0.9 + fbm(x / 60, z / 60, 2) * 0.2);
    };
    // Litière : aiguilles de pin (Landes, Méditerranée), sous-bois feuillu ailleurs.
    SEASON_U.uRockTint.value.set(...((c.real?.id === 'piana' ? [2.1, 0.95, 0.62] : [1, 1, 1]) as [number, number, number]));
    SEASON_U.uLav.value = ['provence'].includes(regionOf(c.real?.id, c.real?.style).id) ? 1 : 0;
    const pineLand = c.real?.style === 'gironde' || ['provence', 'azur', 'camargue', 'charente'].includes(regionOf(c.real?.id, c.real?.style).id);
    const gSets = city || this.quality.name === 'basse' ? null : await loadPbrs(['prairie', pineLand ? 'aiguilles' : 'terre'], isHigh(this.quality) ? 8 : 4);
    const groundPbr = gSets ? { g: gSets.prairie, l: pineLand ? gSets.aiguilles! : gSets.terre! } : null;
    if (groundPbr) this.envSource += ' · sol : PBR Poly Haven';
    // Herbe : photo CC0 si présente (tuile de 3 m), sinon texture calculée.
    const photoGrass = city || groundPbr ? null : await photoTexture('herbe', 1024, 140);
    if (photoGrass) {
      photoGrass.repeat.set(2, 2);
      this.envSource += ' · herbe : photo Poly Haven';
    }
    const ground = city ? pavingTexture(c.real?.style === 'paris' ? 'paris' : haussmann(c)) : photoGrass ?? groundTexture();
    // Deux faces : dans les virages serrés, l'accotement intérieur se replie (triangles retournés).
    const groundMat = new THREE.MeshLambertMaterial({ map: ground, vertexColors: true, side: THREE.DoubleSide });
    if (city) {
      ground.repeat.set(1.6, 1.6);
      // 0.23.35 : à Paris, l'asphalte sombre couvrait tout le sol (trottoirs et pelouses presque noirs).
      if (c.real?.style === 'paris') groundMat.color.setScalar(1.6);
      // 0.22.29 : dallage seulement sur le plat (Lyon, Fourvière : falaises carrelées). Au-delà de
      // ≈ 25° de pente, roche et terre en grain aux couleurs des sommets.
      groundMat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCsN;\nvarying vec3 vCsP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCsN = normalize(mat3(modelMatrix) * objectNormal);\nvCsP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCsN;\nvarying vec3 vCsP;\nfloat csH(vec2 p) { return fract(sin(dot(mod(floor(p), 289.0), vec2(12.9898, 78.233))) * 43758.5453); }\nfloat csN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(csH(i), csH(i + vec2(1, 0)), f.x), mix(csH(i + vec2(0, 1)), csH(i + vec2(1, 1)), f.x), f.y); }')
          .replace('#include <map_fragment>', `#include <map_fragment>
          {
            // 0.23.40 : pelouses et bois (sommets verts) sans la texture de ville : elle grisait Paris
            // et, à Lyon, dessinait une grille de briques vertes sur les coteaux.
            float grs = smoothstep(1.06, 1.3, vColor.g / max(vColor.r, 0.01));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * (0.42 + 0.3 * csN(vCsP.xz * 2.3) + 0.14 * csN(vCsP.xz * 0.31)), grs);
            vec3 fN = normalize(cross(dFdx(vCsP), dFdy(vCsP)));
            float up = abs(fN.y);
            float k = 1.0 - smoothstep(0.82, 0.92, up);
            if (k > 0.0) {
              vec2 q = vec2(abs(fN.x) > abs(fN.z) ? vCsP.z : vCsP.x, vCsP.y);
              float g = csN(q * 0.9) * 0.55 + csN(q * 3.1) * 0.3 + csN(vCsP.xz * 0.15) * 0.15;
              vec3 rock = vec3(0.5, 0.47, 0.41) * (0.75 + 0.5 * g);
              vec3 soil = mix(rock, vec3(0.34, 0.4, 0.22) * (0.8 + 0.4 * g), smoothstep(0.55, 0.78, up) * 0.7);
              // Presque vertical : mur de soutènement en moellons (assises de 45 cm, pierres décalées).
              float row = floor(vCsP.y / 0.45);
              vec2 st = vec2(q.x / 0.85 + csH(vec2(row, 3.0)) + row * 0.5, vCsP.y / 0.45);
              vec2 fs = fract(st);
              float joint = smoothstep(0.0, 0.06, fs.x) * smoothstep(1.0, 0.94, fs.x) * smoothstep(0.0, 0.1, fs.y) * smoothstep(1.0, 0.9, fs.y);
              float stone = csH(floor(st) + 7.0);
              vec3 wall = vec3(0.62, 0.57, 0.48) * (0.82 + 0.3 * stone) * mix(0.55, 1.0, joint) * (0.9 + 0.2 * g);
              soil = mix(soil, wall, 1.0 - smoothstep(0.45, 0.6, up));
              soil = mix(soil, vec3(0.45 + 0.55 * g), grs);
              diffuseColor.rgb = mix(diffuseColor.rgb, soil, k);
            }
          }`);
      };
      if (c.real?.style === 'paris') groundMat.defines = { RB_PARIS: '' };
      groundMat.customProgramCacheKey = () => (c.real?.style === 'paris' ? 'city-slope3p' : 'city-slope3');
    }
    // Carte de couleurs : remplie après la grille du terrain (hors ville).
    const colourMap: ColourMap = { value: null, box: new THREE.Vector4() };
    if (orthoKeep && c.real) {
      const R = c.real.relief;
      colourMap.ortho = { value: orthoKeep };
      colourMap.obox = new THREE.Vector4(R.x0, R.z0, (R.nx - 1) * R.maille, (R.nz - 1) * R.maille);
    }
    if (!city) {
      detailGround(groundMat, colourMap, groundPbr);
      if (c.real?.id === 'vtt-emparis') {
        groundMat.defines = { RB_ALP: '' };
        const key = groundMat.customProgramCacheKey.bind(groundMat);
        groundMat.customProgramCacheKey = () => `${key()}-alp`;
      }
      if (c.real?.id === 'sarlat') {
        groundMat.defines = { RB_DALLES: '' };
        const key = groundMat.customProgramCacheKey.bind(groundMat);
        groundMat.customProgramCacheKey = () => `${key()}-dalles`;
      }
      groundMat.userData.waitCm = true;
      holdMat = (m) => !colourMap.value && m.userData.waitCm === true;
    }
    // 0.23.52 : le dos d'une face repliée ou verticale du bas-côté gardait sa normale retournée :
    // éclats noirs dans l'herbe. Le sol est toujours éclairé par sa normale.
    const lit = groundMat.onBeforeCompile;
    groundMat.onBeforeCompile = (sh, r) => {
      lit.call(groundMat, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
    };
    if (QUAY_CITIES.includes(c.real?.id ?? '')) clipWater(groundMat, c); // villes à quais (0.23.84)
    // 0.22.15 : cycliste, poussière et effet de vitesse ajoutés tôt : leurs shaders (les plus lourds)
    // partent avec le premier `warm()` et se compilent pendant la construction (iPad).
    this.scene.add(this.rider.group, this.contact, this.spray.points, this.speedFx.group);
    await step(22, 'Bas-côtés et talus');

    /**
     * Point plus proche d'un autre passage de la route (lacets, aller-retour, port) : l'accotement
     * de ce tronçon s'arrête là, sinon il recouvre l'autre chaussée (herbe sur la route).
     */
    const foreign = (i: number, x: number, z: number, w: number) => {
      const nr = road(x, z);
      if (nr.i < 0 || nr.d > Math.abs(w) - 0.5) return false;
      const gap = Math.abs(nr.i - i);
      const gm = Math.min(gap, n - gap) * c.ds;
      // Autre passage de la route, ou intérieur d'un virage serré (le point est passé de l'autre côté :
      // bien plus près de la suite du tracé que de sa propre rangée, 0.6.10).
      // 0.23.66 : en épingle, l'accotement de la branche haute débordait sur la chaussée d'en
      // dessous (talus sur la route, Alpe d'Huez km 32,3).
      return gm > 60 || (gm > 10 && (nr.d < 0.6 * Math.abs(w) || (nr.d < 3.8 && c.y[i] - c.y[nr.i] > 0.2))) || (gm > 4 && nr.d < 3 && c.y[i] - c.y[nr.i] > 0.35);
    };

    // Talus et murets de pierre (hors ville) : par côté de la route, tronçons tirés au bruit le
    // long du tracé. Le talus (1,2–2,1 m, de 8 à 15 m de l'axe) fait partie des accotements :
    // les objets le suivent (groundAt). Le muret (≈ 1 m, à 8,6 m) est construit plus loin.
    const bankH = [new Float32Array(n), new Float32Array(n)];
    const wallOn = [new Uint8Array(n), new Uint8Array(n)];
    /** Pieds des murets (x, z, sol) : herbe haute plantée plus loin. */
    const wallFeet: number[] = [];
    // Pays de sable et de marais : pas de murets de pierre sèche (0.23.13).
    const land = c.real ? regionOf(c.real.id, c.real.style).id : '';
    // Haute montagne (0.27.0, Emparis) : ni murets ni arbres en altitude, des rochers partout.
    const high = c.real?.id === 'vtt-emparis';
    /** Limite des arbres (m d'altitude réelle), à l'échelle de l'affichage. */
    const treeline = high ? 2050 * c.vis : Infinity;
    const noStone = high || land === 'landes' || land === 'camargue';
    // 0.23.97 : ni talus ni murets le long des pistes des Landes (elles filaient dans une tranchée).
    const flatPath = high || c.real?.id === 'piste-arcachon' || c.real?.id === 'gravel-landes';
    if (!city && !flatPath) {
      const nearBridge = new Uint8Array(n);
      const reach = Math.ceil(25 / c.ds);
      await this.slice();
      for (let i = 0; i < n; i++) if (c.bridge[i]) for (let k = -reach; k <= reach; k++) nearBridge[(i + k + n) % n] = 1;
      const raw = [new Float32Array(n), new Float32Array(n)];
      const fenceAt = (along: number) => (c.real || valueNoise(along / 260, 9.1) <= 0.58 ? 0 : valueNoise(along / 900, 2.3) > 0.5 ? 1 : -1);
      const probe = Math.max(1, Math.round(4 / c.ds));
      const okPrev = [true, true];
      await this.slice();
      for (let i = 0; i < n; i++) {
        const along = i * c.ds;
        const fence = fenceAt(along);
        await this.slice();
        for (let sd = 0; sd < 2; sd++) {
          const sg = sd === 0 ? -1 : 1;
          // Les sondes coûtent (road()) : une tous les ~4 m, valeur reprise entre deux.
          if (i % probe === 0) {
            c.at(along, this.pt);
            let ok = !nearBridge[i] && town[i] < 0.05;
            for (const w of [9, 15]) {
              if (!ok) break;
              const x = c.x[i] - this.pt.dz * w * sg;
              const z = c.z[i] + this.pt.dx * w * sg;
              if (foreign(i, x, z, w * sg)) ok = false;
              const sf = c.surface(x, z);
              if (sf === 'eau' || sf === 'bati') ok = false;
            }
            okPrev[sd] = ok;
          }
          if (!okPrev[sd]) continue;
          const t = along / 330 + sd * 17.3;
          const bank = valueNoise(t, 3.7 + sd);
          const wall = valueNoise(along / 410 + sd * 9.1, 12.2 + sd);
          // Pays plat (Ré, Landes, Camargue…) : aucun talus, il n'y en a pas sur place (0.23.13).
          if (bank > 0.6 && fence !== sg && !c.flat) raw[sd][i] = smooth(bank, 0.6, 0.68);
          else if (wall > 0.63 && bank < 0.5 && fence !== sg && !noStone) wallOn[sd][i] = 1;
        }
      }
      // Lissage le long du tracé (montée et descente du talus sur ~25 m), puis hauteur.
      const half = Math.max(1, Math.round(12 / c.ds));
      await this.slice();
      for (let sd = 0; sd < 2; sd++) {
        let acc = 0;
        await this.slice();
        for (let k = -half; k <= half; k++) acc += raw[sd][(k + n) % n];
        await this.slice();
        for (let i = 0; i < n; i++) {
          const h = 1.2 + 0.9 * valueNoise((i * c.ds) / 70, 21.5 + sd);
          bankH[sd][i] = (acc / (2 * half + 1)) * h;
          acc += raw[sd][(i + half + 1) % n] - raw[sd][(i - half + n) % n];
        }
      }
    }
    /** Surélévation du talus au décalage latéral w (profil : bosse de 8 à 15 m de l'axe). */
    const bankAt = (i: number, w: number) => {
      const a = Math.abs(w);
      if (a <= 8 || a >= 15) return 0;
      const h = bankH[w < 0 ? 0 : 1][((i % n) + n) % n];
      return h ? h * smooth(a, 8, 9.6) * (1 - smooth(a, 11.2, 15)) : 0;
    };
    // Bordure de terre de part et d'autre de la route : bord extérieur déchiqueté qui
    // mord sur l'herbe, au lieu d'une limite droite entre l'asphalte et l'accotement.
    // En ville et dans les bourgs : bordure de trottoir (marche de 15 cm) et trottoir dallé ; ailleurs
    // bande de terre. Deux maillages, chacun sur ses rangées (bourg : town ≥ 0,5).
    const buildEdge = (paved: boolean) => {
      // 0.23.92 : un retour sous la chaussée (3,05 m) ferme le jour où le terrain vert apparaissait.
      // Sommets doublés entre les trois faces : arêtes nettes, sans ombrage en dents de scie.
      const D = paved ? [3.05, 3.25, 3.25, 3.25, 3.25, 5.4] : [3.24, 3.3, 4.4, 5.6];
      const lift = paved ? [-0.02, 0.008, 0.008, 0.17, 0.17, 0.17] : [0.028, 0.03, 0.03, 0.04];
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const offE: boolean[] = [];
      const step = q.name === 'basse' ? 3 : 2;
      const want = (i: number) => city || (paved ? town[i] >= 0.5 && !isLot(i) : town[i] < 0.5 && c.cobbles[i] !== 2);
      for (const sg of [-1, 1]) {
        const base0 = pos.length / 3;
        let rowsDone = 0;
        let prevOk = false;
        for (let k = 0; k <= n; k += step) {
          const i = Math.min(k, n) % n;
          c.at(i * c.ds, this.pt);
          const rx = -this.pt.dz;
          const rz = this.pt.dx;
          // Décalage de v par côté : les deux bords ne sont pas identiques.
          const v = (k * c.ds) / 48 + (sg > 0 ? 0.37 : 0);
          // Carrefour (0.8.46) : pas de trottoir en travers d'une rue voisine.
          // 0.23.44 : pas de bande de terre sur les chaussées superposées (elle barrait l'autre sens
          // d'un fil clair, Champagne).
          const ok = want(i) && !(!paved && over[i]) && !(!city && onStreet(c.x[i] + rx * 4.3 * sg, c.z[i] + rz * 4.3 * sg));
          // 0.8.53 : au cœur du bourg, le trottoir va jusqu'aux façades (au plus 9 m de l'axe).
          const fr = paved && !city && isCore(i, sg) ? frontAt(i, sg) : 99;
          D.forEach((d0, j) => {
            const d = j === D.length - 1 && fr < 9.4 ? Math.max(d0, fr - (halfW[i] - ROAD_WIDTH / 2) + 0.4) : d0;
            const y = c.y[i] + (city ? 0 : d < 3.25 ? 0.02 : ditchAt(i, d)) + lift[j]! - (paved && !city && d < 3.25 ? 0.02 : 0);
            const da = edgeShift(i, d);
            pos.push(c.x[i] + rx * da * sg, y, c.z[i] + rz * da * sg);
            offE.push(foreign(i, c.x[i] + rx * da * sg, c.z[i] + rz * da * sg, da + 0.4));
            // Dalles en mètres en ville aussi (0.13.10 : v sur 48 m étirait les dalles en « planches »).
            uv.push(paved ? (d - D[0]) * 0.9 : (d - D[0]) / (D[D.length - 1] - D[0]), paved ? (k * c.ds) / 2.2 : v);
          });
          if (rowsDone > 0 && ok && prevOk && (closed || k < n) && !c.bridge[i] && !c.bridge[Math.max(0, k - step) % n]) {
            const a = base0 + (rowsDone - 1) * D.length;
            const b = a + D.length;
            for (let j = 0; j < D.length - 1; j++) {
              if (offE[a + j] || offE[a + j + 1] || offE[b + j] || offE[b + j + 1]) continue;
              // Faces vers le haut des deux côtés (l'ordre des colonnes s'inverse à gauche).
              if (sg > 0) idx.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j);
              else idx.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
            }
          }
          prevOk = ok;
          rowsDone++;
        }
      }
      if (!idx.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      // 0.21.0 : bordure découpée en cases de 800 m (1 200 m depuis 0.22.2) (mêmes sommets, index par case) masquées au-delà
      // du brouillard comme les accotements : elle était dessinée en entier (jusqu'à 157 k triangles).
      const cells = new Map<string, number[]>();
      for (let t = 0; t < idx.length; t += 3) {
        const v = idx[t] * 3;
        const key = `${Math.floor(pos[v] / 1200)},${Math.floor(pos[v + 2] / 1200)}`;
        let l = cells.get(key);
        if (!l) cells.set(key, (l = []));
        l.push(idx[t], idx[t + 1], idx[t + 2]);
      }
      const parts: THREE.BufferGeometry[] = [];
      for (const l of cells.values()) {
        const pg = new THREE.BufferGeometry();
        for (const k of ['position', 'uv', 'normal']) pg.setAttribute(k, g.getAttribute(k));
        pg.setIndex(l);
        const box = new THREE.Box3();
        const pv = new THREE.Vector3();
        for (const vi of l) box.expandByPoint(pv.set(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]));
        pg.boundingBox = box;
        pg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        parts.push(pg);
      }
      const mat = paved
        ? new THREE.MeshLambertMaterial({ map: pavingTexture(c.real?.style === 'paris' ? 'paris' : haussmann(c)), color: c.real?.style === 'paris' ? 0xe0ddd7 : haussmann(c) ? 0x9a8f7e : 0x8f8a82, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })
        : new THREE.MeshLambertMaterial({ map: dirtEdgeTexture(), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
      const chalky = !paved && !!c.real && regionOf(c.real.id, c.real.style).id === 'graves';
      if (!paved && edgeSand) sandEdge(mat as THREE.MeshLambertMaterial, edgeSand, chalky);
      else if (chalky) (mat as THREE.MeshLambertMaterial).color.setRGB(1.55, 1.58, 1.6);
      for (const pg of parts) {
        const edge = new THREE.Mesh(pg, mat); edge.name = "bordure";
        edge.receiveShadow = true;
        this.scene.add(edge);
        this.stripMeshes.push(edge);
      }
    };
    // Grain de la bordure : sable gravillonneux PBR en mètres (la texture calculée seule est floue de près).
    const edgeSand = city || this.quality.name === 'basse' ? null : (await loadPbrs(['sable'], 4))?.sable ?? null;
    buildEdge(city);
    if (!city && town.some((t) => t >= 0.5)) buildEdge(true);
    if (lot) {
      // Bordure basse en béton au bord de la chaussée des rues de lotissement (coupée aux carrefours).
      const pos: number[] = [];
      const col: number[] = [];
      const cc = new THREE.Color(0x7d786f);
      await this.slice();
      for (const sg of [-1, 1]) {
        let prev: number[] | null = null;
        await this.slice();
        for (let k = 0; k <= n; k += 2) {
          const i = Math.min(k, n) % n;
          c.at(i * c.ds, this.pt);
          const rx = -this.pt.dz * sg;
          const rz = this.pt.dx * sg;
          const hw = halfW[i];
          const y = c.y[i];
          const ok = isLot(i) && !c.bridge[i] && !onStreet(c.x[i] + rx * (hw + 1.2), c.z[i] + rz * (hw + 1.2)) && (closed || k < n);
          // Profil : pied côté route, dessus (14 cm), dos.
          const prof = [[hw - 0.02, -0.01], [hw - 0.02, 0.12], [hw + 0.14, 0.13], [hw + 0.16, 0.03]].map(([d, h]) => [c.x[i] + rx * d, y + h, c.z[i] + rz * d]);
          const cur = prof.flat();
          if (ok && prev) {
            for (let j = 0; j < 3; j++) {
              const a0 = prev.slice(j * 3, j * 3 + 3), a1 = prev.slice(j * 3 + 3, j * 3 + 6);
              const b0 = cur.slice(j * 3, j * 3 + 3), b1 = cur.slice(j * 3 + 3, j * 3 + 6);
              const tri = sg > 0 ? [a0, b0, a1, a1, b0, b1] : [a0, a1, b0, a1, b1, b0];
              const sh = j === 1 ? 1.08 : 0.92;
              for (const v of tri) {
                pos.push(...v);
                col.push(cc.r * sh, cc.g * sh, cc.b * sh);
              }
            }
          }
          prev = ok ? cur : null;
        }
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeVertexNormals();
        const curb = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        curb.name = 'bordures';
        curb.receiveShadow = true;
        this.scene.add(curb);
      }
    }
    if (lot) {
      // 0.8.47 : potelets en bois sur l'accotement en herbe des rues de bourg plus larges (photo de
      // l'utilisateur à La Brède), par séries tirées le long du tracé, tous les 3,5 m environ.
      const step = Math.max(1, Math.round(3.5 / c.ds));
      const list: THREE.Matrix4[] = [];
      const pm = new THREE.Matrix4(), pq = new THREE.Quaternion(), pp = new THREE.Vector3(), ps = new THREE.Vector3();
      await this.slice();
      for (const sg of [-1, 1]) {
        await this.slice();
        for (let i = 0; i < n; i += step) {
          if (city || town[i] < 0.5 || isLot(i) || c.bridge[i]) continue;
          if (valueNoise(i * c.ds / 120, 17.3 + sg) < 0.58) continue;
          c.at(i * c.ds, this.pt);
          const off = halfW[i] + 1.3;
          const x = c.x[i] - this.pt.dz * off * sg, z = c.z[i] + this.pt.dx * off * sg;
          if (onStreet(x, z)) continue;
          const h = 0.85 + 0.25 * hash01(i * 7 + (sg > 0 ? 3 : 0));
          pq.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (hash01(i * 13) - 0.5) * 0.08);
          list.push(pm.compose(pp.set(x, c.y[i] - 0.02, z), pq, ps.set(1, h, 1)).clone());
        }
      }
      if (list.length) {
        const g = solidColor(new THREE.CylinderGeometry(0.06, 0.065, 1, 7).translate(0, 0.5, 0), 0x7a6e60);
        this.cellInstances(list, g, new THREE.MeshLambertMaterial({ vertexColors: true }), 'potelets', 220, q.shadows > 0);
      }
    }

    if (coreRow[0].some((v) => v) || coreRow[1].some((v) => v)) {
      // 0.8.53 : cœur de bourg (photos de Castres-Gironde). Barrières à croisillons (bleues en Gironde,
      // vert sombre ailleurs depuis 0.11.0) à 0,4 m
      // de la bordure, par séries interrompues aux rues et de loin en loin (portes, passages).
      const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), bp = new THREE.Vector3(), bs = new THREE.Vector3(1, 1, 1);
      const yA = new THREE.Vector3(0, 1, 0);
      const bars: THREE.Matrix4[] = [];
      await this.slice();
      for (const sg of [-1, 1]) {
        // Séries d'au moins 3 éléments (un élément isolé faisait « oublié »).
        let run: THREE.Matrix4[] = [];
        const flushRun = () => {
          if (run.length >= 3) bars.push(...run);
          run = [];
        };
        await this.slice();
        for (let d = 0; d + BARRIER_LEN < c.length; d += BARRIER_LEN + 0.05) {
          const i = Math.round(d / c.ds) % n;
          if (!isCore(i, sg) || !isCore(i + Math.ceil(BARRIER_LEN / c.ds), sg)) { flushRun(); continue; }
          if (hash01(Math.floor(d / 13) * 7 + (sg > 0 ? 5 : 0)) < 0.17) { flushRun(); continue; }
          c.at(d, this.pt);
          const off = edgeShift(i, 3.65);
          const x = c.x[i] - this.pt.dz * off * sg, z = c.z[i] + this.pt.dx * off * sg;
          if (onStreet(x, z) || onStreet(x + this.pt.dx * BARRIER_LEN, z + this.pt.dz * BARRIER_LEN) || frontAt(i, sg) < off + 0.7) { flushRun(); continue; }
          bq.setFromAxisAngle(yA, Math.atan2(this.pt.dx, this.pt.dz));
          run.push(bm.compose(bp.set(this.pt.x - this.pt.dz * off * sg, c.y[i] + 0.19, this.pt.z + this.pt.dx * off * sg), bq, bs).clone());
        }
        flushRun();
      }
      if (bars.length) {
        this.cellInstances(bars, solidColor(barrierGeometry(), c.real?.style === 'gironde' ? BARRIER_BLUE : 0x2f4638), new THREE.MeshLambertMaterial({ vertexColors: true }), 'barrieres', 260, q.shadows > 0);
      }
      // Bordure peinte en jaune (stationnement interdit) au pied du trottoir.
      const pos: number[] = [];
      await this.slice();
      for (const sg of [-1, 1]) {
        let prev: number[] | null = null;
        await this.slice();
        for (let k = 0; k <= n; k += 2) {
          const i = Math.min(k, n) % n;
          const ok = isCore(i, sg) && (closed || k < n) && c.cobbles[i] !== 1;
          c.at(i * c.ds, this.pt);
          const cur = [3.06, 3.18].flatMap((a) => {
            const da = edgeShift(i, a) * sg;
            return [c.x[i] - this.pt.dz * da, c.y[i] + 0.035, c.z[i] + this.pt.dx * da];
          });
          if (ok && prev) {
            const [a0, a1, b0, b1] = [prev.slice(0, 3), prev.slice(3, 6), cur.slice(0, 3), cur.slice(3, 6)];
            pos.push(...(sg > 0 ? [...a0, ...a1, ...b0, ...a1, ...b1, ...b0] : [...a0, ...b0, ...a1, ...a1, ...b0, ...b1]));
          }
          prev = ok ? cur : null;
        }
      }
      if (pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        // 0.22.28 : couleur en sommets, même programme que les clôtures (un shader de moins).
        const yc = new THREE.Color(0xc9a83c);
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(0).flatMap(() => [yc.r, yc.g, yc.b]), 3));
        const yl = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }));
        yl.name = 'bordure-jaune';
        yl.receiveShadow = true;
        this.scene.add(yl);
      }
      // Lanternes murales sur les façades proches, tous les 24 m en quinconce.
      const every = Math.max(1, Math.round(24 / c.ds));
      const lan: THREE.Matrix4[] = [];
      await this.slice();
      for (let i = 0, k = 0; i < n; i += every, k++) {
        const sg = k % 2 ? 1 : -1;
        if (!isCore(i, sg)) continue;
        const f = frontAt(i, sg);
        if (f > halfW[i] + 6) continue;
        c.at(i * c.ds, this.pt);
        const off = f - 0.02;
        // 0.19.2 : pas de lanterne sans mur derrière (trou entre deux maisons, annexe basse, bâtiment
        // retiré car trop près de la route) : elle flottait en l'air.
        // Sous l'avant-toit des maisons basses (elle dépassait au-dessus du mur).
        const wall = wallNear(c.x[i] - this.pt.dz * (off + 0.3) * sg, c.z[i] + this.pt.dx * (off + 0.3) * sg);
        if (wall < 2.9) continue;
        const ly = Math.min(3.7, wall - 0.55);
        bq.setFromAxisAngle(yA, Math.atan2(this.pt.dx, this.pt.dz) + (sg > 0 ? Math.PI / 2 : -Math.PI / 2));
        lan.push(bm.compose(bp.set(c.x[i] - this.pt.dz * off * sg, c.y[i] + ly, c.z[i] + this.pt.dx * off * sg), bq, bs).clone());
      }
      if (lan.length) {
        const im = new THREE.InstancedMesh(wallLanternGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), lan.length);
        lan.forEach((mt, j) => im.setMatrixAt(j, mt));
        im.computeBoundingSphere();
        im.name = 'lanternes';
        this.scene.add(im);
        this.wallLanterns = lan;
      }
    }

    if (!city && c.real && town.some((t) => t >= 0.5)) {
      // 0.8.53 : marquage aux portes des bourgs (photos de Beautiran) : îlot central hachuré en
      // chevrons de 45 m avant l'entrée et après la sortie ; « ZONE 20 » à l'entrée du cœur de bourg.
      const hp: number[] = [], hu: number[] = [];
      let lastD = -1e9;
      const island = (d0: number, L: number) => {
        for (let k = 0; k < L; k++) {
          const i0 = Math.round((d0 + k) / c.ds), i1 = Math.round((d0 + k + 1) / c.ds);
          if (i0 < 0 || i1 >= n && !closed) return;
          const ia = ((i0 % n) + n) % n, ib = ((i1 % n) + n) % n;
          if (c.bridge[ia] || isLot(ia) || halfW[ia] < 3.05) return;
        }
        const P = new THREE.Vector3();
        const row = (t: number, d: number) => {
          c.at(d, this.pt);
          const w = 0.85 * Math.pow(Math.sin(Math.PI * t), 0.6);
          const y = this.pt.y + 0.03;
          P.set(this.pt.x, y, this.pt.z);
          return [P.x - this.pt.dz * w, y, P.z + this.pt.dx * w, P.x + this.pt.dz * w, y, P.z - this.pt.dx * w];
        };
        let prev = row(0, d0);
        for (let k = 1; k <= L; k++) {
          const cur = row(k / L, d0 + k);
          const v0 = (k - 1) / 2.4, v1 = k / 2.4;
          hp.push(...prev.slice(0, 3), ...cur.slice(0, 3), ...prev.slice(3), ...prev.slice(3), ...cur.slice(0, 3), ...cur.slice(3));
          hu.push(0, v0, 0, v1, 1, v0, 1, v0, 0, v1, 1, v1);
          prev = cur;
        }
      };
      await this.slice();
      for (let i = 1; i < n; i++) {
        const into = town[i] >= 0.5 && town[i - 1] < 0.5, out = town[i] < 0.5 && town[i - 1] >= 0.5;
        if (!into && !out) continue;
        // Vraie porte de bourg : au moins 250 m hors bourg du côté de la campagne.
        const span = Math.round(250 / c.ds);
        let rural = true;
        await this.slice();
        for (let k = 1; k <= span && rural; k++) {
          const j = into ? i - k : i - 1 + k;
          if (!closed && (j < 0 || j >= n)) break;
          if (town[((j % n) + n) % n] >= 0.5) rural = false;
        }
        if (!rural) continue;
        const d = i * c.ds;
        if (d - lastD < 150) continue;
        lastD = d;
        if (onStreet(c.x[i], c.z[i])) continue;
        island(into ? d - 95 : d + 50, 45);
      }
      if (hp.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(hu, 2));
        g.computeVertexNormals();
        const mk = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: hatchTexture(), alphaTest: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }));
        mk.name = 'ilots-hachures';
        mk.receiveShadow = true;
        this.scene.add(mk);
      }
      // ZONE 20 : sur la voie de droite en entrant dans le cœur, dans chaque sens.
      const tp: number[] = [], tu: number[] = [];
      const core = (i: number) => isCore(i, 1) || isCore(i, -1);
      const write = (d: number, dir: number) => {
        if (c.cobbles[Math.round(d / c.ds) % n] === 1) return; // pas de peinture sur les pavés
        c.at(d, this.pt);
        const fx = this.pt.dx * dir, fz = this.pt.dz * dir;
        const rx = -fz, rz = fx; // droite du sens de marche (0.23.25 : c’était la gauche, texte à l’envers)
        const cx = this.pt.x + rx * 1.6, cz = this.pt.z + rz * 1.6, y = this.pt.y + 0.032;
        const C = (a: number, f: number) => [cx + rx * a + fx * f, y, cz + rz * a + fz * f];
        const [bl, br, tl, tr] = [C(-1.35, -0.9), C(1.35, -0.9), C(-1.35, 0.9), C(1.35, 0.9)];
        tp.push(...bl, ...br, ...tr, ...bl, ...tr, ...tl);
        tu.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      };
      let runStart = -1;
      await this.slice();
      for (let i = 0; i <= n; i++) {
        const on = i < n && core(i);
        if (on && runStart < 0) runStart = i;
        if (!on && runStart >= 0) {
          if ((i - runStart) * c.ds > 120) {
            write(runStart * c.ds + 6, 1);
            write((i - 1) * c.ds - 6, -1);
          }
          runStart = -1;
        }
      }
      if (tp.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2));
        g.computeVertexNormals();
        const mk = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: groundTextTexture('ZONE 20'), alphaTest: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }));
        mk.name = 'zone-20';
        this.scene.add(mk);
      }
    }

    /** Géométries des accotements et décalage latéral de chaque sommet (normales raccordées plus loin). */
    const stripGeos: [THREE.BufferGeometry, number[]][] = [];
    // Accotements fins de part et d'autre de la route (jusqu'à 58 m), par tronçons.
    // Dernière colonne (64 m) : jupe qui plonge sous le terrain général, pour ne laisser
    // aucune marche ni fente visible entre les accotements et les collines.
    const W = [3.25, 4.4, 6, 8, 9.6, 11.2, 13, 15, 20, 27, 35, 45, 58, 64];
    const SKIRT = 1.2;
    const rowStep = q.name === 'basse' ? 3 : 2;
    /** Hauteur d'un sommet des accotements (rangée i, décalage latéral w). */
    const bankCol = new THREE.Color(0x46612a);
    const townGround = new THREE.Color(0.2, 0.19, 0.15);
    const stripPt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
    // Emparis (0.28.3) : pente des bas-côtés bornée ; dans les lacets serrés ils se dressaient en pan de mur.
    const capBank = c.real?.id === 'vtt-emparis';
    const capped = (y: number, x: number, z: number, i: number, w: number): number => {
      if (!capBank) return y;
      // Borné aussi par la route la plus proche : la rive d'un lacet du dessus surplombait celui du dessous.
      const nr = road(x, z);
      const cap = (j: number, d: number) => c.y[j]! + 0.4 + 0.45 * Math.max(0, d - 3);
      const h = Math.min(y, cap(i, Math.abs(w)), nr.i >= 0 ? cap(nr.i, nr.d) : y);
      // 0.29.4 : au large, jamais au-dessus du vrai relief (la bande enjambait le vide, en arche).
      return Math.abs(w) > 9 && (nr.i < 0 || nr.d > 9) ? Math.min(h, c.terrain(x, z) + 1.5) : h;
    };
    const stripVertex = (i: number, w: number): number => {
      const y = rawStripVertex(i, w);
      if (!capBank) return y;
      const k = ((i % n) + n) % n;
      c.at(k * c.ds, stripPt);
      const wa = Math.sign(w) * edgeShift(k, Math.abs(w));
      return capped(y, c.x[k]! - stripPt.dz * wa, c.z[k]! + stripPt.dx * wa, k, w);
    };
    const rawStripVertex = (i: number, w: number) => {
      i = ((i % n) + n) % n;
      if (Math.abs(w) < 9) return c.y[i] + ditchAt(i, Math.abs(w)) + bankAt(i, w);
      c.at(i * c.ds, stripPt);
      const wa = Math.sign(w) * edgeShift(i, Math.abs(w));
      return heightAt(c.x[i] - stripPt.dz * wa, c.z[i] + stripPt.dx * wa) - (Math.abs(w) > 60 ? SKIRT : 0) + bankAt(i, w);
    };
    /**
     * Hauteur des accotements telle qu'elle est dessinée : mêmes sommets et même découpage
     * en triangles que le maillage (les objets posés dessus ne flottent plus).
     */
    // 0.22.15 : sommets des accotements gardés (chaque objet posé en recalculait quatre, avec
    // recherche de la route la plus proche : 0,3 s par chargement).
    const svRows = Math.ceil(n / rowStep) + 1;
    const svCache = new Float64Array(svRows * W.length * 2).fill(NaN);
    const stripCached = (i: number, k: number, sg: number) => {
      const im = ((i % n) + n) % n;
      if (im % rowStep !== 0) return stripVertex(im, W[k] * sg);
      const at = ((im / rowStep) * W.length + k) * 2 + (sg < 0 ? 1 : 0);
      let h = svCache[at];
      if (h !== h) svCache[at] = h = stripVertex(im, W[k] * sg);
      return h;
    };
    // 0.28.1 : largeur réellement dessinée des accotements (coupés près d'un autre passage).
    let stripLim: Float64Array | null = null;
    const pastStrip = (x: number, z: number, i0: number) => {
      if (!stripLim) return false;
      c.at(i0 * c.ds, stripPt);
      const ddx = x - c.x[i0], ddz = z - c.z[i0];
      const w = -ddx * stripPt.dz + ddz * stripPt.dx;
      const rows = stripLim.length / 2;
      const r = Math.round((i0 + (ddx * stripPt.dx + ddz * stripPt.dz) / c.ds) / rowStep);
      const rr = ((r % rows) + rows) % rows;
      return Math.abs(w) > stripLim[rr * 2 + (w < 0 ? 0 : 1)]! + 0.5;
    };
    const stripAt = (x: number, z: number, near: { d: number; i: number }) => {
      const i0 = near.i;
      c.at(i0 * c.ds, stripPt);
      const ddx = x - c.x[i0];
      const ddz = z - c.z[i0];
      const w = -ddx * stripPt.dz + ddz * stripPt.dx;
      const t = (ddx * stripPt.dx + ddz * stripPt.dz) / c.ds;
      const fr = (i0 + t) / rowStep;
      const r = Math.floor(fr);
      const v = fr - r;
      const ia = r * rowStep;
      const ib = ia + rowStep;
      // Colonnes réelles de la rangée (bord de chaussée variable).
      const col0 = edgeShift(ia, W[0]);
      const aw = Math.min(W[W.length - 1] - 1e-6, Math.max(col0, Math.abs(w)));
      let k = 0;
      while (k < W.length - 2 && aw > edgeShift(ia, W[k + 1])) k++;
      const c0 = edgeShift(ia, W[k]);
      let u = Math.min(1, Math.max(0, (aw - c0) / (edgeShift(ia, W[k + 1]) - c0)));
      const sg = w < 0 ? -1 : 1;
      // Côté gauche, les colonnes vont de l'extérieur vers la route : sens inversé.
      let wa = W[k] * sg;
      let wb = W[k + 1] * sg;
      if (sg < 0) {
        [wa, wb] = [wb, wa];
        u = 1 - u;
      }
      const ka = sg < 0 ? k + 1 : k;
      const kb = sg < 0 ? k : k + 1;
      const h00 = stripCached(ia, ka, sg);
      const h10 = stripCached(ia, kb, sg);
      const h01 = stripCached(ib, ka, sg);
      const h11 = stripCached(ib, kb, sg);
      if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
      return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    };
    {
      const cols = W.length * 2;
      // 0.22.2 : 220 rangées par morceau (150 avant) : un tiers d'appels en moins pour les accotements.
      const rowsPerChunk = 220;
      const rows: number[] = [];
      await this.slice();
      for (let i = 0; i < n; i += rowStep) rows.push(i);
      rows.push(n); // fermeture de la boucle
      // Près d'un autre passage de la route, l'accotement s'arrête à mi-chemin (là où
      // l'autre tronçon devient le plus proche) : les deux accotements se rejoignent,
      // sans trou sur le terrain enfoncé dessous. Les colonnes suivantes s'y replient.
      // 0.22.27 : limites calculées d'abord pour toutes les rangées, puis lissées (au plus
      // l'écart entre rangées de plus d'une rangée à la suivante) : une rangée coupée à 16 m à
      // côté d'une rangée entière à 64 m donnait une longue lame en pente (Hostens km 24,3).
      const limAll = new Float64Array(rows.length * 2).fill(Infinity);
      const firstAll: boolean[] = new Array(rows.length * 2).fill(false);
      for (let r = 0; r < rows.length; r++) {
        if (r % 400 === 0) await this.slice();
        const i = rows[r] % n;
        c.at(i * c.ds, this.pt);
        const rx = -this.pt.dz;
        const rz = this.pt.dx;
        const lim = [Infinity, Infinity];
        const first = [false, false];
        for (let sd = 0; sd < 2; sd++) {
          const sg = sd === 0 ? -1 : 1;
          let prev = 0;
          for (let k = 0; k < W.length; k++) {
            const w = W[k] * sg;
            if (!foreign(i, c.x[i] + rx * w, c.z[i] + rz * w, w)) {
              prev = W[k];
              continue;
            }
            if (k === 0) first[sd] = true; // l'autre chaussée touche celle-ci
            let lo = prev;
            let hi = W[k];
            for (let it = 0; it < 9; it++) {
              const m = (lo + hi) / 2;
              if (foreign(i, c.x[i] + rx * m * sg, c.z[i] + rz * m * sg, Math.max(m, W[0]) * sg)) hi = m;
              else lo = m;
            }
            lim[sd] = Math.max(lo, W[0]);
            break;
          }
        }
        limAll[r * 2] = lim[0];
        limAll[r * 2 + 1] = lim[1];
        firstAll[r * 2] = first[0];
        firstAll[r * 2 + 1] = first[1];
      }
      {
        const gapM = rowStep * c.ds;
        const K = Math.ceil(W[W.length - 1] / Math.max(1, gapM));
        const src = limAll.slice();
        for (let r = 0; r < rows.length; r++) {
          for (let sd = 0; sd < 2; sd++) {
            let m = src[r * 2 + sd];
            for (let j = Math.max(0, r - K); j <= Math.min(rows.length - 1, r + K); j++) {
              const v = src[j * 2 + sd];
              if (v < Infinity) m = Math.min(m, Math.max(v, W[0]) + Math.abs(j - r) * gapM);
            }
            limAll[r * 2 + sd] = m;
          }
        }
      }
      // Emparis (0.29.8) : bas-côtés étroits près des lacets (la piste se retourne à moins de 80 m) ;
      // larges, ils se croisaient en pans de mur et en arches. Le terrain général couvre le reste.
      if (capBank) {
        const span = Math.max(1, Math.round(80 / c.ds));
        const q1: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
        for (let r = 0; r < rows.length; r++) {
          const i = rows[r]! % n;
          c.at(i * c.ds, this.pt);
          let tight = false;
          for (let k = -span; k <= span && !tight; k += 4) {
            c.at((((i + k) % n) + n) % n * c.ds, q1);
            tight = q1.dx * this.pt.dx + q1.dz * this.pt.dz < -0.2;
          }
          if (tight) for (const sd of [0, 1]) limAll[r * 2 + sd] = Math.min(limAll[r * 2 + sd]!, 12);
        }
      }
      stripLim = limAll;
      // 0.23.43 : épingles serrées (Gravel Donon) : quand les deux branches se touchent, le côté
      // intérieur n'a plus d'accotement et on voyait à travers. Nappe de sol par mailles de 1 m,
      // posée sous la chaussée : visible seulement là où il n'y avait rien.
      // 0.23.45 : demi-tour instantané (cul-de-sac) : d'une rangée à la suivante le sens s'inverse,
      // la bande se vrillait et dressait un talus en travers de la route (Champagne, île de Ré).
      const flip = rows.map((row, r) => {
        if (r + 1 >= rows.length) return false;
        c.at((row % n) * c.ds, this.pt);
        const ax = this.pt.dx, az = this.pt.dz;
        c.at((rows[r + 1]! % n) * c.ds, this.pt);
        return ax * this.pt.dx + az * this.pt.dz < 0;
      });
      const CELL = 1;
      const REACH = 7;
      const cells = new Set<string>();
      await this.slice();
      for (let r = 0; r < rows.length; r++) {
        const i = rows[r] % n;
        if (c.bridge[i] || !(flip[r] || flip[r - 1] || firstAll[r * 2] || firstAll[r * 2 + 1] || limAll[r * 2] < 7 || limAll[r * 2 + 1] < 7)) continue;
        for (let dx = -REACH; dx <= REACH; dx += CELL)
          for (let dz = -REACH; dz <= REACH; dz += CELL)
            if (dx * dx + dz * dz <= REACH * REACH) cells.add(`${Math.floor((c.x[i] + dx) / CELL)},${Math.floor((c.z[i] + dz) / CELL)}`);
      }
      /** Hauteur de chaque sommet de la nappe : le point le plus bas du chemin à moins de 8 m. */
      const low = new Map<string, number>();
      for (const key of cells) {
        const [gx, gz] = key.split(',').map(Number);
        for (const v of [`${gx},${gz}`, `${gx + 1},${gz}`, `${gx},${gz + 1}`, `${gx + 1},${gz + 1}`]) low.set(v, Infinity);
      }
      if (cells.size) {
        for (let k = 0; k < n; k++) {
          if (k % 2000 === 0) await this.slice();
          if (c.bridge[k]) continue;
          for (let gx = Math.ceil((c.x[k] - 8) / CELL); gx <= (c.x[k] + 8) / CELL; gx++)
            for (let gz = Math.ceil((c.z[k] - 8) / CELL); gz <= (c.z[k] + 8) / CELL; gz++) {
              const key = `${gx},${gz}`;
              const h = low.get(key);
              if (h !== undefined && c.y[k] < h && (gx * CELL - c.x[k]) ** 2 + (gz * CELL - c.z[k]) ** 2 <= 64) low.set(key, c.y[k]);
            }
        }
      }
      /** Triangle replié (retourné) au-dessus de la nappe : on le retire, il dépassait de la chaussée. */
      const folded = (sp: number[], a: number, b: number, d: number) => {
        if (!cells.size) return false;
        const ax = sp[a * 3], az = sp[a * 3 + 2], bx = sp[b * 3], bz = sp[b * 3 + 2], dx = sp[d * 3], dz = sp[d * 3 + 2];
        if ((bz - az) * (dx - ax) - (bx - ax) * (dz - az) > -1e-3) return false;
        const has = (x: number, z: number) => cells.has(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
        // Les trois sommets sur la nappe : un grand triangle qui en sort laisserait un jour.
        return has(ax, az) && has(bx, bz) && has(dx, dz);
      };
      /**
       * 0.23.46 : un triangle retourné (intérieur d'un virage) est éclairé comme un dos : dalle sombre
       * « métallique » dans l'herbe (Landes). Il est remis à l'endroit.
       */
      const face = (out: number[], sp: number[], a: number, b: number, d: number) => {
        if (folded(sp, a, b, d)) return;
        const up = (sp[b * 3 + 2]! - sp[a * 3 + 2]!) * (sp[d * 3]! - sp[a * 3]!) - (sp[b * 3]! - sp[a * 3]!) * (sp[d * 3 + 2]! - sp[a * 3 + 2]!);
        if (up < 0) out.push(a, d, b);
        else out.push(a, b, d);
      };
      for (let r0 = 0; r0 < rows.length - 1; r0 += rowsPerChunk) {
        const r1 = Math.min(rows.length - 1, r0 + rowsPerChunk);
        const sp: number[] = [];
        const sc: number[] = [];
        const sb: number[] = [];
        const sw: number[] = [];
        const su: number[] = [];
        const si: number[] = [];
        const off: boolean[] = [];
        await this.slice();
        for (let r = r0; r <= r1; r++) {
          const i = rows[r] % n;
          c.at(i * c.ds, this.pt);
          const rx = -this.pt.dz;
          const rz = this.pt.dx;
          const lim = [limAll[r * 2], limAll[r * 2 + 1]];
          const first = [firstAll[r * 2], firstAll[r * 2 + 1]];
          for (let k = 0; k < cols; k++) {
            // Colonnes de gauche (de loin vers la route), puis de droite.
            const sd = k < W.length ? 0 : 1;
            const w0 = k < W.length ? -W[W.length - 1 - k] : W[k - W.length];
            const wA = Math.sign(w0) * edgeShift(i, Math.abs(w0)); // bord de chaussée variable
            const cut = Math.abs(wA) > lim[sd];
            const w = cut ? Math.sign(w0) * lim[sd] : wA;
            const x = c.x[i] + rx * w;
            const z = c.z[i] + rz * w;
            const y = capped(cut
              ? heightAt(x, z)
              : (Math.abs(w0) < 9
                  ? c.y[i] + ditchAt(i, Math.abs(w0))
                  : heightAt(x, z) - (Math.abs(w0) > 60 ? SKIRT : 0)) + bankAt(i, w0), x, z, i, Math.abs(w));
            sp.push(x, y, z);
            off.push(first[sd]);
            // Chemin de terre (0.21.0) : pas d'accotement gravillonné gris, l'herbe et le sous-bois
            // viennent jusqu'au chemin, avec une lisière de terre battue au ras du bord.
            const dirtRow = c.cobbles[i] === 2;
            colorAt(x, z, cut ? Math.abs(w) : dirtRow ? Math.max(4.6, Math.abs(w0) + 3) : Math.abs(w0), col);
            if (dirtRow && Math.abs(w0) < 5) col.lerp(dirtVerge, 0.45 * (1 - smooth(Math.abs(w0), 3.3, 5)));
            const bk = cut ? 0 : bankAt(i, w0);
            if (bk > 0) col.lerp(bankCol, Math.min(0.45, bk * 0.3));
            // Bourg : sol de cour et de jardin (terre battue, gravier) entre le trottoir et les maisons.
            if (town[i] > 0 && Math.abs(w0) < 16) col.lerp(townGround, town[i] * (lotRow[i] ? 0.2 : 0.7) * (1 - smooth(Math.abs(w0), 9, 16)));
            sc.push(col.r, col.g, col.b);
            sb.push(smooth(Math.abs(w), 15, 24));
            sw.push(Math.abs(w));
            uvAt(x, z, su);
          }
        }
        // Faces une fois toutes les rangées posées (il faut connaître la rangée suivante).
        for (let r = r0; r < r1; r++) {
          if (flip[r] || c.bridge[rows[r] % n] || c.bridge[rows[r + 1] % n]) continue;
          if (!closed && rows[r + 1] >= n) continue;
          const b = (r - r0) * cols;
          for (let k = 0; k < cols - 1; k++) {
            if (k === W.length - 1) continue; // la route est entre les deux côtés
            const a = b + k;
            if (off[a] || off[a + 1] || off[a + cols] || off[a + cols + 1]) continue;
            // Sens antihoraire vu du dessus (normales vers le haut) : avant 0.6.2 les faces
            // regardaient vers le bas et l'accotement n'était pas dessiné (terrain enfoncé visible).
            face(si, sp, a, a + 1, a + cols);
            face(si, sp, a + 1, a + cols + 1, a + cols);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
        g.setAttribute('aBlend', new THREE.Float32BufferAttribute(sb, 1));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
        g.setIndex(si);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        stripGeos.push([g, sw]);
        const mesh = new THREE.Mesh(g, groundMat); mesh.name = "accot";
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        // 0.22.0 : version allégée pour le lointain (une rangée sur `STRIP_COARSE`, mêmes sommets) :
        // au-delà de `STRIP_NEAR` m, les accotements des lacets et des boucles vues de loin
        // faisaient jusqu'à 130 k triangles.
        const ci: number[] = [];
        for (let r = r0; r < r1; r += STRIP_COARSE) {
          const r2 = Math.min(r1, r + STRIP_COARSE);
          let skip = false;
          for (let t = r; t <= r2 && !skip; t++) if (c.bridge[rows[t] % n] || (t < r2 && flip[t])) skip = true;
          if (skip || (!closed && rows[r2] >= n)) continue;
          const b0 = (r - r0) * cols;
          const b2 = (r2 - r0) * cols;
          for (let k = 0; k < cols - 1; k++) {
            if (k === W.length - 1) continue;
            const a0 = b0 + k;
            const a2 = b2 + k;
            if (off[a0] || off[a0 + 1] || off[a2] || off[a2 + 1]) continue;
            face(ci, sp, a0, a0 + 1, a2);
            face(ci, sp, a0 + 1, a2 + 1, a2);
          }
        }
        if (ci.length && ci.length < si.length * 0.7) {
          const g2 = new THREE.BufferGeometry();
          for (const k of ['position', 'color', 'aBlend', 'uv', 'normal']) g2.setAttribute(k, g.getAttribute(k));
          g2.setIndex(ci);
          g2.boundingSphere = g.boundingSphere!.clone();
          const far = new THREE.Mesh(g2, groundMat);
          far.name = 'accot-loin';
          far.visible = false;
          this.scene.add(far);
          this.stripLods.push({ near: mesh, far });
        } else this.stripMeshes.push(mesh);
      }

      if (cells.size) {
        const pos: number[] = [];
        const cl: number[] = [];
        const uv: number[] = [];
        const ix: number[] = [];
        const at = new Map<string, number>();
        const vertex = (gx: number, gz: number) => {
          const key = `${gx},${gz}`;
          let v = at.get(key);
          if (v !== undefined) return v;
          const x = gx * CELL;
          const z = gz * CELL;
          const h = low.get(key)!;
          const y = (h < Infinity ? h : heightAt(x, z)) - 0.45;
          v = pos.length / 3;
          at.set(key, v);
          pos.push(x, y, z);
          colorAt(x, z, 5, col);
          cl.push(col.r, col.g, col.b);
          uvAt(x, z, uv);
          return v;
        };
        let done = 0;
        for (const key of cells) {
          if (++done % 500 === 0) await this.slice();
          const [gx, gz] = key.split(',').map(Number);
          const a = vertex(gx, gz);
          const b = vertex(gx + 1, gz);
          const d = vertex(gx, gz + 1);
          const e = vertex(gx + 1, gz + 1);
          ix.push(a, d, b, b, d, e);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
        g.setAttribute('aBlend', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(ix);
        // Normales vers le haut : entre deux branches de hauteurs différentes, les marches restaient noires.
        const up = new Float32Array(pos.length);
        for (let k = 1; k < up.length; k += 3) up[k] = 1;
        g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
        // 0.30.6 : à Emparis, vraies normales : les marches raides prennent la roche au lieu d'une
        // texture d'herbe étirée en rayures.
        if (capBank) g.computeVertexNormals();
        g.computeBoundingSphere();
        const fill = new THREE.Mesh(g, groundMat);
        fill.name = 'accot';
        fill.receiveShadow = true;
        this.scene.add(fill);
        this.stripMeshes.push(fill);
      }
    }

    // Terrain général : hauteurs calculées une fois sur une grille, puis découpé en tuiles
    // (seules les tuiles dans le champ de la caméra sont dessinées).
    await step(28, 'Collines et vallons');
    /** Hauteur du sol tel qu'il est dessiné (les objets y sont posés, sans flotter). */
    let groundAt = (x: number, z: number, near = road(x, z)) => heightAt(x, z, near);

    {
      // Mailles de 80 à 160 m au plus selon la qualité (0.7.1) : sur un long parcours (piste
      // d'Arcachon, 57 km de large) elles faisaient 210 m et le terrain passait sur la chaussée.
      const big = Math.max(sizeX, sizeZ);
      const cellMax = q.name === 'basse' ? 160 : q.name === 'ultra' ? 55 : q.name === 'haute' ? 80 : 110;
      const segMain = Math.max(q.terrainSegments * 1.4, Math.min(big / cellMax, 900));
      const segX = Math.round(segMain * (sizeX / big));
      const segZ = Math.round(segMain * (sizeZ / big));
      const nx = segX + 1;
      const nz = segZ + 1;
      const hx = sizeX / segX;
      const hz = sizeZ / segZ;
      const x0 = cx - sizeX / 2;
      const z0 = cz - sizeZ / 2;
      const H = new Float32Array(nx * nz);
      const Cc = new Float32Array(nx * nz * 3);
      const Dd = new Float32Array(nx * nz); // distance à la route (carte de couleurs)
      // 0.22.9 : point de route le plus proche propagé sur la grille (deux passes, chaque sommet
      // garde le meilleur des points de ses voisins, distance exacte à ce point). Recherche exacte
      // seulement à moins de 300 m ; au-delà, cette distance (piste d'Arcachon : 12 s → < 1 s).
      const seed = new Int32Array(nx * nz).fill(-1);
      const sd = new Float32Array(nx * nz).fill(Infinity);
      {
        const tryAt = (v: number, i: number, j: number, k: number) => {
          const dx = x0 + i * hx - c.x[k];
          const dz = z0 + j * hz - c.z[k];
          const d = dx * dx + dz * dz;
          if (d < sd[v]) {
            sd[v] = d;
            seed[v] = k;
          }
        };
        for (let k = 0; k < n; k += 2) {
          const i = Math.round((c.x[k] - x0) / hx);
          const j = Math.round((c.z[k] - z0) / hz);
          if (i >= 0 && i < nx && j >= 0 && j < nz) tryAt(j * nx + i, i, j, k);
        }
        await this.slice();
        const pull = (v: number, i: number, j: number, u: number) => {
          const k = seed[u];
          if (k >= 0) tryAt(v, i, j, k);
        };
        for (let j = 0; j < nz; j++) {
          for (let i = 0; i < nx; i++) {
            const v = j * nx + i;
            if (i > 0) pull(v, i, j, v - 1);
            if (j > 0) {
              pull(v, i, j, v - nx);
              if (i > 0) pull(v, i, j, v - nx - 1);
              if (i < nx - 1) pull(v, i, j, v - nx + 1);
            }
          }
          for (let i = nx - 2; i >= 0; i--) pull(j * nx + i, i, j, j * nx + i + 1);
        }
        await this.slice();
        for (let j = nz - 1; j >= 0; j--) {
          for (let i = nx - 1; i >= 0; i--) {
            const v = j * nx + i;
            if (i < nx - 1) pull(v, i, j, v + 1);
            if (j < nz - 1) {
              pull(v, i, j, v + nx);
              if (i < nx - 1) pull(v, i, j, v + nx + 1);
              if (i > 0) pull(v, i, j, v + nx - 1);
            }
          }
          for (let i = 1; i < nx; i++) pull(j * nx + i, i, j, j * nx + i - 1);
        }
      }
      for (let j = 0; j < nz; j++) {
        await this.slice();
        for (let i = 0; i < nx; i++) {
          const x = x0 + i * hx;
          const z = z0 + j * hz;
          const far = Math.sqrt(sd[j * nx + i]);
          const near = far < 300 ? road(x, z) : { d: far, i: -1 };
          // Sous les accotements fins, le terrain général s'efface (enfoncé).
          // Nul dès 52 m : au bord des accotements (58 m), le terrain est à sa vraie hauteur.
          // Sous un pont, pas d'accotement : le terrain reste à sa hauteur et garde sa couleur.
          const deck = near.i >= 0 && c.bridge[near.i];
          const sink = deck ? 0 : (1 - (fineGround ? smooth(near.d, 46, 62) : smooth(near.d, 32, 52))) * 3;
          let hh = heightAt(x, z, near) - sink;
          // …mais toujours sous le tablier (petits ponts presque au niveau du sol).
          if (deck) hh = Math.min(hh, c.y[near.i] - 1.6 + smooth(near.d, 8, 30) * 200);
          H[j * nx + i] = hh;
          Dd[j * nx + i] = deck ? Math.max(near.d, 60) : near.d;
          if (city) {
            colorAt(x, z, Dd[j * nx + i], col);
            Cc.set([col.r, col.g, col.b], (j * nx + i) * 3);
          } else Cc.fill(1, (j * nx + i) * 3, (j * nx + i) * 3 + 3);
        }
        if (j % 40 === 0) await step(28 + (j / nz) * 16, 'Collines et vallons');
      }
      // Lacets : un sommet de la grille (mailles de plusieurs mètres) pris sur la branche du haut
      // ferait passer le terrain au-dessus de la chaussée du bas. Autour de chaque point de la route,
      // le terrain (caché par les accotements) reste sous la chaussée.
      {
        const rr = Math.max(hx, hz) * 1.5;
        await this.slice();
        for (let k = 0; k < n; k++) {
          if (c.bridge[k]) continue;
          const lim = c.y[k] - 1.2;
          const i0 = Math.max(0, Math.floor((c.x[k] - rr - x0) / hx));
          const i1 = Math.min(nx - 1, Math.ceil((c.x[k] + rr - x0) / hx));
          const j0 = Math.max(0, Math.floor((c.z[k] - rr - z0) / hz));
          const j1 = Math.min(nz - 1, Math.ceil((c.z[k] + rr - z0) / hz));
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              const v = j * nx + i;
              if (H[v] > lim && Dd[v] < 40) H[v] = lim;
            }
          }
          // Les quatre sommets de la maille où passe la route, quelle que soit leur distance : sinon
          // l'interpolation d'un sommet lointain (plus haut) recouvre la chaussée.
          const ci = Math.min(nx - 2, Math.max(0, Math.floor((c.x[k] - x0) / hx)));
          const cj = Math.min(nz - 2, Math.max(0, Math.floor((c.z[k] - z0) / hz)));
          for (const v of [cj * nx + ci, cj * nx + ci + 1, (cj + 1) * nx + ci, (cj + 1) * nx + ci + 1]) if (H[v] > lim) H[v] = lim;
        }
      }
      gridAt = (x, z) => {
        const gx = Math.min(segX - 1e-6, Math.max(0, (x - x0) / hx));
        const gz = Math.min(segZ - 1e-6, Math.max(0, (z - z0) / hz));
        const i = Math.floor(gx);
        const j = Math.floor(gz);
        const fx = gx - i;
        const fz = gz - j;
        const h00 = H[j * nx + i];
        const h10 = H[j * nx + i + 1];
        const h01 = H[(j + 1) * nx + i];
        const h11 = H[(j + 1) * nx + i + 1];
        // Même découpage en triangles que le maillage.
        if (Math.abs(h00 - h11) < Math.abs(h10 - h01)) {
          return fz >= fx ? h00 + (h01 - h00) * fz + (h11 - h01) * fx : h00 + (h10 - h00) * fx + (h11 - h10) * fz;
        }
        if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
        return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
      };
      const grid = gridAt;
      // 0.22.45 : au-delà des extrémités d'un parcours ouvert, pas d'accotement : le terrain dessiné
      // (Bourgogne, arrivée : bâtiments posés sur le relief brut, 80 m au-dessus de la rue).
      const pastEnd = (x: number, z: number, i: number) => {
        if (closed || (i > 1 && i < n - 2)) return false;
        const a = i <= 1 ? 0 : n - 1, b = i <= 1 ? 1 : n - 2;
        return (x - c.x[a]) * (c.x[a] - c.x[b]) + (z - c.z[a]) * (c.z[a] - c.z[b]) > 0;
      };
      groundAt = (x, z, near = road(x, z)) => {
        if (near.d < 58 && near.i >= 0 && !pastEnd(x, z, near.i)) {
          if (pastStrip(x, z, near.i)) return grid(x, z);
          const s = stripAt(x, z, near); // accotements fins
          // 0.27.1 : dans les épingles, les rangées s'ouvrent en éventail et le calcul par rangée se
          // trompe loin du bord (Alpe d'Huez : sapins à 30 m en l'air) : on revient alors au plus bas.
          if (near.d > 15) {
            const h = heightAt(x, z, near);
            if (s > h + 4) return Math.min(h, grid(x, z));
          }
          return s;
        }
        return grid(x, z);
      };
      // Normale du terrain (différences centrées, interpolée) : les accotements lointains et leur jupe
      // la reprennent, sinon leur bord se voit (éclairage différent du terrain qui suit).
      const normalAt = (x: number, z: number, out: THREE.Vector3) => {
        const gx = Math.min(nx - 2, Math.max(1, (x - x0) / hx));
        const gz = Math.min(nz - 2, Math.max(1, (z - z0) / hz));
        const i = Math.floor(gx);
        const j = Math.floor(gz);
        const fx = gx - i;
        const fz = gz - j;
        const at = (ii: number, jj: number) => H[jj * nx + ii];
        const sx = (ii: number, jj: number) => (at(ii + 1, jj) - at(ii - 1, jj)) / (2 * hx);
        const sz = (ii: number, jj: number) => (at(ii, jj + 1) - at(ii, jj - 1)) / (2 * hz);
        const lerp2 = (f: (a: number, b: number) => number) =>
          (f(i, j) * (1 - fx) + f(i + 1, j) * fx) * (1 - fz) + (f(i, j + 1) * (1 - fx) + f(i + 1, j + 1) * fx) * fz;
        return out.set(-lerp2(sx), 1, -lerp2(sz)).normalize();
      };
      {
        const nv = new THREE.Vector3();
        await this.slice();
        for (const [g, sw] of stripGeos) {
          const pos = g.attributes.position;
          const nor = g.attributes.normal;
          for (let k = 0; k < pos.count; k++) {
            const t = smooth(sw[k], 30, 56);
            if (t <= 0) continue;
            normalAt(pos.getX(k), pos.getZ(k), nv);
            const ax = nor.getX(k) + (nv.x - nor.getX(k)) * t;
            const ay = nor.getY(k) + (nv.y - nor.getY(k)) * t;
            const az = nor.getZ(k) + (nv.z - nor.getZ(k)) * t;
            const l = Math.hypot(ax, ay, az) || 1;
            nor.setXYZ(k, ax / l, ay / l, az / l);
          }
          nor.needsUpdate = true;
        }
      }
      // 0.22.10 : bas-côtés en formats compacts (normales en octets, couleurs et mélange en
      // demi-flottants) ; la version lointaine partage les mêmes attributs.
      for (const [g] of stripGeos) {
        g.setAttribute('normal', normalAttr(g.attributes.normal.array));
        g.setAttribute('color', halfAttr(g.attributes.color.array, 3));
        g.setAttribute('aBlend', halfAttr(g.attributes.aBlend.array, 1));
      }
      for (const { near, far } of this.stripLods) for (const k of ['normal', 'color', 'aBlend']) far.geometry.setAttribute(k, near.geometry.getAttribute(k));
      if (!city) {
        // Carte de couleurs du sol, de 5 à 8 m par pixel, filtrée (bords des champs adoucis).
        await step(44, 'Couleurs des champs');
        const R = q.name === 'basse' ? 512 : isHigh(q) ? 1024 : 768;
        const mw = Math.max(64, Math.round((R * sizeX) / Math.max(sizeX, sizeZ)));
        const mh = Math.max(64, Math.round((R * sizeZ) / Math.max(sizeX, sizeZ)));
        const px = new Uint8Array(mw * mh * 4);
        const enc = (v: number) => {
          v = Math.min(1, Math.max(0, v));
          return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255);
        };
        await this.slice();
        for (let j = 0; j < mh; j++) {
          const z = z0 + ((j + 0.5) / mh) * sizeZ;
          const gz = Math.min(segZ - 1e-6, Math.max(0, (z - z0) / hz));
          const jj = Math.floor(gz);
          const fz = gz - jj;
          for (let i = 0; i < mw; i++) {
            const x = x0 + ((i + 0.5) / mw) * sizeX;
            const gx = Math.min(segX - 1e-6, Math.max(0, (x - x0) / hx));
            const ii = Math.floor(gx);
            const fx = gx - ii;
            const o = jj * nx + ii;
            const d = (Dd[o] * (1 - fx) + Dd[o + 1] * fx) * (1 - fz) + (Dd[o + nx] * (1 - fx) + Dd[o + nx + 1] * fx) * fz;
            colorAt(x, z, d, col);
            const k = (j * mw + i) * 4;
            px[k] = enc(col.r);
            px[k + 1] = enc(col.g);
            px[k + 2] = enc(col.b);
            px[k + 3] = Math.round(litW * 255);
          }
          if (j % 96 === 0) await step(44 + (j / mh) * 1.5, 'Couleurs des champs');
        }
        const tex = new THREE.DataTexture(px, mw, mh, THREE.RGBAFormat);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.generateMipmaps = true;
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        colourMap.value = tex;
        colourMap.box.set(x0, z0, sizeX, sizeZ);
      }
      // Tuiles d'environ 6 km (3 km avant 0.22.0 : à 80 m la maille, une tuile ne fait que ≈ 5 k
      // triangles et le champ en voyait presque toutes, 16 appels à Cap Ferrat pour 72 k
      // triangles) ; celles qu'on ne peut voir depuis la route (au-delà du brouillard) ne sont pas
      // construites.
      const T = Math.max(3, Math.ceil(big / 6000));
      const reach = q.viewDistance * 1.15 + 300;
      const every = Math.max(1, Math.round(60 / c.ds));
      const seen = (xa: number, xb: number, za: number, zb: number) => {
        for (let k = 0; k < n; k += every) {
          const dx = Math.max(xa - c.x[k], 0, c.x[k] - xb);
          const dz = Math.max(za - c.z[k], 0, c.z[k] - zb);
          if (dx * dx + dz * dz < reach * reach) return true;
        }
        return false;
      };
      await this.slice();
      for (let tj = 0; tj < T; tj++) {
        await this.slice();
        for (let ti = 0; ti < T; ti++) {
          const ia = Math.floor((ti * segX) / T);
          const ib = Math.floor(((ti + 1) * segX) / T);
          const ja = Math.floor((tj * segZ) / T);
          const jb = Math.floor(((tj + 1) * segZ) / T);
          if (!seen(x0 + ia * hx, x0 + ib * hx, z0 + ja * hz, z0 + jb * hz)) continue;
          const w = ib - ia + 1;
          const tp: number[] = [];
          const tn: number[] = [];
          const tc: number[] = [];
          const tu: number[] = [];
          const ti2: number[] = [];
          for (let j = ja; j <= jb; j++) {
            for (let i = ia; i <= ib; i++) {
              const x = x0 + i * hx;
              const z = z0 + j * hz;
              const h = H[j * nx + i];
              tp.push(x, h, z);
              // Normale par différences centrées sur la grille : pas de couture entre tuiles.
              const hl = H[j * nx + Math.max(0, i - 1)];
              const hr = H[j * nx + Math.min(nx - 1, i + 1)];
              const hd = H[Math.max(0, j - 1) * nx + i];
              const hu = H[Math.min(nz - 1, j + 1) * nx + i];
              const v = new THREE.Vector3(-(hr - hl) / (2 * hx), 1, -(hu - hd) / (2 * hz)).normalize();
              tn.push(v.x, v.y, v.z);
              const o = (j * nx + i) * 3;
              tc.push(Cc[o], Cc[o + 1], Cc[o + 2]);
              uvAt(x, z, tu);
              if (i < ib && j < jb) {
                const a = (j - ja) * w + (i - ia);
                // 0.23.29 : chaque carré coupé selon sa diagonale la plus plate : les crêtes en biais
                // sortaient en dents de scie (Vercors).
                const q0 = j * nx + i;
                if (Math.abs(H[q0] - H[q0 + nx + 1]) < Math.abs(H[q0 + 1] - H[q0 + nx])) ti2.push(a, a + w, a + w + 1, a, a + w + 1, a + 1);
                else ti2.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
              }
            }
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
          g.setAttribute('normal', new THREE.Float32BufferAttribute(tn, 3));
          g.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
          if (!city) g.setAttribute('aBlend', new THREE.Float32BufferAttribute(new Float32Array(tp.length / 3).fill(1), 1));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2));
          g.setIndex(ti2);
          g.computeBoundingSphere();
          const mesh = new THREE.Mesh(g, groundMat); mesh.name = "terrain";
          mesh.receiveShadow = true;
          this.scene.add(mesh);
        }
      }
    }
    /** Sol le plus bas sous un objet de rayon r (en pente, l'objet ne flotte d'aucun côté). */
    const lowest = (x: number, z: number, r: number) =>
      Math.min(groundAt(x, z), groundAt(x + r, z), groundAt(x - r, z), groundAt(x, z + r), groundAt(x, z - r));
    // ---------------- murets de pierre sèche (tronçons tirés plus haut, à 8,6 m de l'axe)
    if (!city) {
      // Pierre sèche photo (Poly Haven, CC0) avec relief ; texture calculée en qualité basse.
      const wallPbr = this.quality.name === 'basse' ? null : await loadPbr('muret', 4);
      const stoneMat = new THREE.MeshLambertMaterial({ map: wallPbr ? wallPbr.c : stoneTexture(), vertexColors: true, side: THREE.DoubleSide });
      if (wallPbr) {
        stoneMat.normalMap = wallPbr.n;
        stoneMat.normalScale.set(1.1, 1.1);
        const meanL = (wallPbr.mean.x + wallPbr.mean.y + wallPbr.mean.z) / 3;
        stoneMat.onBeforeCompile = (sh) => {
          sh.uniforms.uWallL = { value: meanL };
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uWallL;')
            .replace(
              '#include <map_fragment>',
              `// Pierre photo ramenée à la teinte des sommets (calcaire gris-beige, mousse au pied).
              vec3 wT = texture2D(map, vMapUv).rgb;
              float wL = dot(wT, vec3(0.333));
              // 0,26 : niveau de l'ancienne texture calculée (moyenne ≈ 0,22 en linéaire).
              diffuseColor.rgb *= mix(vec3(wL), wT, 0.3) / uWallL * 0.26;`,
            );
        };
        stoneMat.customProgramCacheKey = () => 'wall-pbr2';
      }
      const every = Math.max(1, Math.round(2 / c.ds));
      const wr = mulberry32(611);
      // Profil en travers (décalage depuis le milieu du muret, hauteur relative au haut) : pied
      // intérieur, haut intérieur, faîte, haut extérieur, pied extérieur.
      const prof: [number, number][] = [[-0.3, -1], [-0.22, 0], [0, 0.07], [0.22, 0], [0.3, -1]];
      const wp: number[] = [];
      const wc: number[] = [];
      const wu: number[] = [];
      const wi: number[] = [];
      const flush = () => {
        if (!wi.length) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(wu, 2));
        g.setIndex(wi.slice());
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, stoneMat);
        mesh.name = 'muret';
        mesh.castShadow = q.shadows > 0;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        wp.length = wc.length = wu.length = wi.length = 0;
      };
      await this.slice();
      for (let sd = 0; sd < 2; sd++) {
        const sg = sd === 0 ? -1 : 1;
        const run: { pts: number[][]; u: number }[] = [];
        let cur: number[][] = [];
        const close = () => {
          if (cur.length >= 3) run.push({ pts: cur, u: 0 });
          cur = [];
        };
        await this.slice();
        for (let i = 0; i < n; i += every) {
          if (!wallOn[sd][i]) {
            close();
            continue;
          }
          c.at(i * c.ds, this.pt);
          const rx = -this.pt.dz * sg;
          const rz = this.pt.dx * sg;
          const mx = c.x[i] + rx * 8.6;
          const mz = c.z[i] + rz * 8.6;
          const nr = road(mx, mz);
          if (nr.d < 7.5) {
            close(); // virage serré : le muret mordrait sur la chaussée
            continue;
          }
          let g0 = Infinity;
          for (const o of [-0.35, 0, 0.35]) g0 = Math.min(g0, groundAt(mx + rx * o, mz + rz * o));
          // Faîte irrégulier (pierres de couronnement de tailles différentes).
          const top = g0 + 0.78 + 0.24 * valueNoise((i * c.ds) / 9, 40.3 + sd) + (wr() - 0.5) * 0.09;
          cur.push([mx, mz, rx, rz, g0 - 0.35, top, (i * c.ds) / 1.6]);
          // Herbe haute au pied, des deux côtés.
          for (const o of [-0.45, -0.42, 0.42, 0.45]) if (wr() < 0.85) wallFeet.push(mx + rx * o + (wr() - 0.5) * 0.4 + this.pt.dx * (wr() - 0.5) * 2, mz + rz * o + (wr() - 0.5) * 0.4 + this.pt.dz * (wr() - 0.5) * 2, g0);
        }
        close();
        await this.slice();
        for (const { pts } of run) {
          // Une bande par côté du profil, sommets propres (arêtes vives entre faces).
          for (let b = 0; b < prof.length - 1; b++) {
            const base = wp.length / 3;
            for (const [mx, mz, rx, rz, bot, top, u] of pts) {
              for (const k of [b, b + 1]) {
                const [o, hy] = prof[k];
                const y = hy < 0 ? bot : top + hy;
                wp.push(mx + rx * o, y, mz + rz * o);
                // v : hauteur sur les faces, largeur sur le dessus.
                wu.push(u, b === 0 || b === 3 ? (y - bot) / 1.6 : o / 1.6 + 0.3);
                // Dessus clair, faces plus sombres et verdies (mousse) vers le pied.
                if (b === 1 || b === 2) wc.push(0.74, 0.71, 0.63);
                else if (hy < 0) wc.push(0.36, 0.4, 0.29);
                else wc.push(0.64, 0.61, 0.53);
              }
            }
            for (let k = 0; k < pts.length - 1; k++) {
              const a = base + k * 2;
              wi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
          }
          // Bouts du muret.
          for (const [mx, mz, rx, rz, bot, top] of [pts[0], pts[pts.length - 1]]) {
            const base = wp.length / 3;
            for (const [o, hy] of prof) {
              const y = hy < 0 ? bot : top + hy;
              wp.push(mx + rx * o, y, mz + rz * o);
              wu.push(o / 1.6, (y - bot) / 1.6);
              wc.push(0.7, 0.7, 0.7);
            }
            wi.push(base, base + 1, base + 4, base + 1, base + 3, base + 4, base + 1, base + 2, base + 3);
          }
          if (wp.length > 30000) flush();
        }
      }
      flush();
    }
    // ---------------- parcours réel : eau, ponts, bâtiments BD TOPO
    if (c.real) {
      await step(45.5, 'Lacs et rivières');
      // Bordeaux : Garonne à niveau fixe sous les quais (le relief grossier y fait un talus).
      let flat: number | undefined;
      if (haussmann(c)) {
        const ys: number[] = [];
        for (let i = 0; i < n; i += 5) {
          if (c.bridge[i]) continue;
          c.at(i * c.ds, this.pt);
          for (const sg of [-1, 1]) for (const d of [40, 80, 120]) if (c.surface(this.pt.x - this.pt.dz * d * sg, this.pt.z + this.pt.dx * d * sg) === 'eau') { ys.push(c.y[i]); break; }
        }
        ys.sort((a, b) => a - b);
        if (ys.length > 10) flat = ys[Math.floor(ys.length * 0.3)] - 4.2;
      }
      this.riverLevel = flat;
      // Reflet des rives dans les lacs (0.13.24) : image miroir de 512 px une image sur deux en
      // haute, 256 px une sur trois en moyenne, rien en basse ; sans herbes ni voitures garées.
      const mirrorOpts = q.name === 'basse' ? null : {
        size: q.name === 'ultra' ? 1024 : q.name === 'haute' ? 512 : 256,
        // 0.22.3 : une image sur 3 en haute (2 avant) : ≈ 8 % du temps de rendu à Cap Ferrat, et
        // le décalage ne se voit pas sous les vaguelettes.
        every: q.name === 'ultra' ? 2 : q.name === 'haute' ? 3 : 4,
        hide: () => [...this.mirrorHidden(), ...this.grassMeshes, ...this.parkedMeshes],
      };
      // 0.22.29 : torrent le long de la route (Tourmalet) : à moins de 30 m, le sol affiché reste au
      // niveau de la chaussée ; une nappe presque à ce niveau flottait sur l'herbe du talus. Ces
      // mailles d'eau sont retirées (les lacs, plus bas que la route, ne sont pas touchés).
      const capWater = (x: number, z: number, y: number) => {
        const nr = road(x, z);
        if (nr.i < 0 || nr.d > 30 || c.bridge[nr.i] || y < c.y[nr.i] - 1.5) return y;
        return Math.min(y, groundAt(x, z, nr) - 0.4);
      };
      if (QUAY_CITIES.includes(c.real?.id ?? '')) {
        for (const m of buildEmbankments(c, (x, z) => groundAt(x, z), (x, z) => { const nr = road(x, z); return nr.i >= 0 && nr.d < this.halfW[nr.i]! + 3; })) {
          m.receiveShadow = true;
          this.scene.add(m);
          this.stripMeshes.push(m);
        }
      }
      const w = buildWater(c, flat, mirrorOpts, capWater);
      if (w) {
        this.water = w;
        this.scene.add(w.mesh);
        // Tuiles au-delà de la brume masquées, comme les accotements (0.22.0).
        this.stripMeshes.push(...w.tiles);
        if (w.mirror) this.scene.add(w.mirror);
      }
      const br = buildBridges(c, ROAD_WIDTH, city, (x, z) => c.terrain(x, z) - (c.surface(x, z) === 'eau' ? 2.5 : 0));
      if (br) {
        br.castShadow = q.shadows > 0;
        this.scene.add(br);
      }
      if (c.real.buildings?.length) {
        await step(46, 'Bâtiments');
        // 0.7.0 : murs en textures CC0 (enduit, pierre, moellon, brique) sauf en qualité basse.
        const walls = this.quality.name === 'basse' ? null : await loadPbrs(['enduit', 'pierre', 'moellon', 'brique'], 4);
        const clear = monumentClearings(c.real.id, c.real.origine);
        const claimed = monumentClaims(c.real.id, c.real.origine);
        const placed = clear.length ? c.real.buildings.filter((b) => {
          if (claimed(b)) return false;
          const m = b.pts.length / 2;
          let sx = 0, sz = 0;
          for (let k = 0; k < m; k++) { sx += b.pts[2 * k]; sz += b.pts[2 * k + 1]; }
          sx /= m; sz /= m;
          return !clear.some(([x, z, r]) => Math.hypot(sx - x, sz - z) < r);
        }) : c.real.buildings;
        // Paris : les édicules étroits et hauts de la BD TOPO (piédestaux, colonnes) devenaient des tours à fenêtres.
        const kept = c.real.style === 'paris' ? placed.filter((b) => {
          const m = b.pts.length / 2;
          let a = 0;
          for (let k = 0; k < m; k++) { const j = (k + 1) % m; a += b.pts[2 * k] * b.pts[2 * j + 1] - b.pts[2 * j] * b.pts[2 * k + 1]; }
          return b.h < 8 || Math.abs(a) / 2 >= 60;
        }) : placed;
        // Villes à quais : les constructions basses posées sur l'eau deviennent des péniches (0.23.90).
        if (QUAY_CITIES.includes(c.real.id ?? '')) {
          const afloat: typeof kept = [];
          for (let q = kept.length - 1; q >= 0; q--) {
            const b = kept[q]!;
            const m = b.pts.length / 2;
            let sx = 0, sz = 0;
            for (let k = 0; k < m; k++) { sx += b.pts[2 * k]! / m; sz += b.pts[2 * k + 1]! / m; }
            if (b.h <= 7 && c.surface(sx, sz) === 'eau') { afloat.push(b); kept.splice(q, 1); }
          }
          const barges = buildBarges(afloat, (x, z) => Math.max(this.riverLevel ?? -1e9, c.terrain(x, z) - 0.35));
          if (barges) { this.scene.add(barges); this.stripMeshes.push(barges); }
        }
        if (aoB && !city) {
          for (const b of kept) {
            const m = b.pts.length / 2;
            let sx = 0, sz = 0, rad = 0;
            for (let k = 0; k < m; k++) { sx += b.pts[2 * k]; sz += b.pts[2 * k + 1]; }
            sx /= m; sz /= m;
            for (let k = 0; k < m; k++) rad = Math.max(rad, Math.hypot(b.pts[2 * k] - sx, b.pts[2 * k + 1] - sz));
            const dr = road(sx, sz).d;
            if (dr > 160 || dr - rad < ROAD_WIDTH / 2 + 3) continue;
            aoB.footprint(b.pts);
          }
        }
        if (c.real.style === 'bordeaux' && c.real.origine) {
          const o = c.real.origine;
          const bx = (-0.57085 - o.lon) * (Math.PI / 180) * 6378137 * Math.cos((o.lat * Math.PI) / 180);
          const bz = -(44.84126 - o.lat) * (Math.PI / 180) * 6378137;
          for (const b of kept) b.stately = Math.hypot(b.pts[0] - bx, b.pts[1] - bz) < 120;
        }
        for (const r of c.real.reperes ?? []) {
          const b = r[0] === 'eglise' ? c.real.buildings?.[r[1] as number] : undefined;
          if (b) b.church = true;
        }
        if (c.real.id === 'cote-basque' && c.real.origine) {
          const o = c.real.origine;
          const px = ((-1.55634 - o.lon) * Math.PI * 6378137 * Math.cos((o.lat * Math.PI) / 180)) / 180;
          const pz = (-(43.48673 - o.lat) * Math.PI * 6378137) / 180;
          for (const b of kept) {
            const m = b.pts.length / 2;
            let x = 0, z = 0;
            for (let k = 0; k < m; k++) (x += b.pts[2 * k] / m), (z += b.pts[2 * k + 1] / m);
            if (Math.hypot(x - px, z - pz) < 50) b.palace = true;
          }
        }
        const set = buildBuildings(kept, (x, z) => groundAt(x, z), city, (x, z) => road(x, z).d, ROAD_WIDTH / 2 + 1, haussmann(c) ? (c.real.style === 'paris' ? 'paris' : 'bordeaux') : regionOf(c.real.id, c.real.style).id, walls);
        await this.slice();
        for (const mesh of set.meshes) {
          mesh.castShadow = q.shadows > 0;
          mesh.receiveShadow = true;
          this.scene.add(mesh);
        }
        this.buildingMeshes = set.meshes;
        // 0.22.41 : cheminées qui fument (hiver, soirs d'automne) : maisons à moins de 160 m de la
        // route, une sur quatre, au faîtage (LiDAR) ou à la hauteur des murs + 2,5 m.
        if (!city) {
          const spots: [number, number, number, number][] = [];
          for (const b of kept) {
            if (b.kind !== 0 || b.flat) continue;
            const m = b.pts.length / 2;
            if (m < 3) continue;
            let sx = 0, sz = 0;
            for (let k = 0; k < m; k++) { sx += b.pts[2 * k]; sz += b.pts[2 * k + 1]; }
            sx /= m; sz /= m;
            if (hash01(Math.round(sx * 3.1) * 13 + Math.round(sz * 1.7)) > 0.25) continue;
            const dr = road(sx, sz).d;
            if (dr < 12 || dr > 160) continue;
            const top = groundAt(sx, sz) + (b.ridge ?? b.h + 2.5) + 0.6;
            spots.push([sx + 1.2, top, sz + 0.8, dr]);
          }
          // Au plus 400 (un sur deux s'il y en a trop) : 9 points chacun, un seul appel.
          const step = Math.max(1, Math.ceil(spots.length / 400));
          this.smokeSpots = spots.filter((_, k) => k % step === 0).map(([x, y, z]) => [x, y, z]);
        }
        this.windowGlow = set.glow;
        this.windowSky = set.sky;
        this.buildingCount = set.count;
      }
      // Rien du cadastre ni des haies sur la chaussée du parcours (0.23.14 : une haie mordait la route).
      const offRoad = (f: { x1: number; z1: number; x2: number; z2: number }, margin: number) => {
        const steps = Math.max(1, Math.ceil(Math.hypot(f.x2 - f.x1, f.z2 - f.z1) / 1.5));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          const x = f.x1 + (f.x2 - f.x1) * t, z = f.z1 + (f.z2 - f.z1) * t;
          const nr = road(x, z);
          // Sur un pont, seul ce qui passe nettement en dessous reste (0.23.17).
          if (nr.i >= 0 && nr.d < this.halfW[nr.i]! + margin && !(c.bridge[nr.i] && groundAt(x, z) < c.y[nr.i]! - 3)) return false;
        }
        return true;
      };
      if (c.real.fences?.length) {
        // Clôtures des terrains bâtis (0.8.47, cadastre) : murs, haies, plaques, grilles, portails.
        // 0.23.83 : en bourg, une clôture en travers s'arrête au fond du trottoir (son bout de haie ou de
        // mur dépassait sur les dalles).
        const trimmed = c.real.fences.filter((f) => offRoad(f, f.kind === 1 ? 0.8 : 0.35)).flatMap((f) => {
          const L = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
          if (L < 0.3) return [];
          const at = (t: number) => ({ x: f.x1 + (f.x2 - f.x1) * t, z: f.z1 + (f.z2 - f.z1) * t });
          const free = (t: number) => {
            const p = at(t), nr = road(p.x, p.z);
            if (nr.i < 0 || town[nr.i]! < 0.5 || nr.d >= this.halfW[nr.i]! + 2.4) return true;
            const a = (nr.i + n - 1) % n, b = (nr.i + 1) % n, tx = c.x[b]! - c.x[a]!, tz = c.z[b]! - c.z[a]!;
            return Math.abs((f.x2 - f.x1) * tx + (f.z2 - f.z1) * tz) > 0.7 * L * Math.hypot(tx, tz); // le long de la route : gardée
          };
          const steps = Math.max(1, Math.ceil(L / 0.5));
          let t0 = 0, t1 = 1;
          for (let k = 0; k <= steps && !free(t0); k++) t0 = k / steps;
          for (let k = steps; k >= 0 && !free(t1); k--) t1 = k / steps;
          if ((t1 - t0) * L < 0.8) return [];
          // Le long de la route mais au milieu du trottoir : reculée au fond (le mur coupait les dalles en deux).
          const back = (p: { x: number; z: number }) => {
            const nr = road(p.x, p.z);
            if (nr.i < 0 || town[nr.i]! < 0.5 || isLot(nr.i)) return p;
            const want = this.halfW[nr.i]! + 2.2, dx = p.x - c.x[nr.i]!, dz = p.z - c.z[nr.i]!, d = Math.hypot(dx, dz);
            return d < 0.5 || nr.d >= want ? p : { x: p.x + (dx / d) * (want - nr.d), z: p.z + (dz / d) * (want - nr.d) };
          };
          const a = back(at(t0)), b = back(at(t1));
          return [{ ...f, x1: a.x, z1: a.z, x2: b.x, z2: b.z }];
        });
        // 0.23.93 : les plaques de béton sont une clôture de Gironde et du Nord ; ailleurs, haie le plus
        // souvent, sinon muret surmonté d'une grille.
        const reg = regionOf(c.real.id, c.real.style).id;
        if (!['gironde', 'graves', 'landes', 'nord'].includes(reg)) {
          for (const f of trimmed) if (f.kind === 2) f.kind = hash01(f.seed, 17) < 0.65 ? 1 : 3;
        }
        const kept = cutAtStreets(trimmed, c.real.streets ?? []);
        for (const m of buildFences(kept, (x, z) => groundAt(x, z), { near: (f) => road((f.x1 + f.x2) / 2, (f.z1 + f.z2) / 2).d < 45, leaf: leafTexture(), bare: this.bare, detail: q.name !== 'basse', stone: q.name === 'basse' ? null : await loadPbr('moellon', 4), stoneLow: q.name === 'basse' ? stoneTexture() : null })) {
          m.castShadow = q.shadows > 0 && m.name !== 'haies-feuilles';
          m.receiveShadow = true;
          this.scene.add(m);
          this.fenceMeshes.push(m);
        }
      }
      if (c.real.hedges?.length) {
        // Haies champêtres (0.18.8, BD TOPO) : bocage, haies entre les champs. Pas dans les rues, ni
        // sur l'eau ou le bâti.
        const keep = c.real.hedges.filter((f) => {
          const x = (f.x1 + f.x2) / 2, z = (f.z1 + f.z2) / 2;
          const sf = c.surface(x, z);
          return sf !== 'eau' && sf !== 'bati' && !onStreet(x, z) && offRoad(f, 2.4);
        });
        const near = (f: { x1: number; z1: number; x2: number; z2: number }) => road((f.x1 + f.x2) / 2, (f.z1 + f.z2) / 2).d < 45;
        for (const m of buildFences(keep, (x, z) => groundAt(x, z), { near, leaf: leafTexture(), bare: this.bare, detail: q.name !== 'basse' })) {
          m.castShadow = q.shadows > 0 && !m.name.endsWith('feuilles');
          m.receiveShadow = true;
          this.scene.add(m);
          this.fenceMeshes.push(m);
        }
      }
      if (c.real.reperes?.length) {
        // Clochers, mairies, châteaux d'eau (0.8.44) : vus de loin, reconnaissables.
        // Grands édifices découpés en plusieurs blocs par la BD TOPO : un clocher par bloc donnait des tours en
        // double. Strasbourg, la Garde et le Sacré-Cœur ont leur modèle dans `monuments.ts`.
        const big: Record<string, [number, number, number, number]> = { strasbourg: [-560, 690, 70, 999], marseille: [825, -3195, 60, 999], montmartre: [213, -230, 70, 999] };
        const cut = c.real.id ? big[c.real.id] : undefined;
        const reperes = cut ? c.real.reperes.filter((r) => !(r[0] === 'eglise' && Math.hypot((r[2] as number) - cut[0], (r[3] as number) - cut[1]) < cut[2] && (r[7] as number) > 10 && (r[7] as number) < cut[3])) : c.real.reperes;
        // Sarlat (0.30.1) : la tour de la cathédrale (bulbe d'ardoise) remplace les deux clochers
        // standard de son emprise. Hauteurs : mur à 28 m, sommet à 47 m (relevé : 46,8 m).
        const shown = c.real.id !== 'sarlat' ? reperes : reperes.filter((r) => !(r[0] === 'eglise' && r[9] === 'dome')).map((r) => (r[0] === 'eglise' ? [...r.slice(0, 7), 28, 47, 'bulbe'] : r));
        for (const o of buildLandmarks(shown, c.real.buildings, (x, z) => groundAt(x, z))) {
          o.castShadow = q.shadows > 0 && !o.userData.noShadow;
          o.receiveShadow = true;
          this.scene.add(o);
        }
      }
      if (this.season === 'hiver' && isNoel(new Date())) {
        // Noël (0.23.51) : guirlandes d'une façade à l'autre au cœur des villages, sapin à la mairie.
        const garlands: Garland[] = [];
        const firs: Fir[] = [];
        const gap = Math.max(1, Math.round(38 / c.ds));
        for (let i = 0, last = -gap; i < n; i++) {
          if (i - last < gap || c.bridge[i] || !(isCore(i, 1) || isCore(i, -1))) continue;
          const left = frontAt(i, -1), right = frontAt(i, 1);
          if (left > halfW[i] + 9 || right > halfW[i] + 9) continue;
          c.at(i * c.ds, this.pt);
          const rx = -this.pt.dz, rz = this.pt.dx;
          garlands.push({ ax: c.x[i] - rx * (left - 0.2), az: c.z[i] - rz * (left - 0.2), bx: c.x[i] + rx * (right - 0.2), bz: c.z[i] + rz * (right - 0.2), y: c.y[i] + 5.6 });
          last = i;
        }
        for (const l of c.real.reperes ?? []) {
          if (l[0] !== 'mairie') continue;
          const [, , x, z, nx, nz] = l as [string, number, number, number, number, number];
          const fx = x + nx * 1.7 + nz * 2.5, fz = z + nz * 1.7 - nx * 2.5;
          const near = road(fx, fz);
          if ((near.i >= 0 && near.d < halfW[near.i] + 1.3) || onStreet(fx, fz)) continue;
          firs.push({ x: fx, y: groundAt(fx, fz), z: fz });
        }
        for (const mesh of buildNoel(garlands, firs)) {
          this.scene.add(mesh);
          this.fenceMeshes.push(mesh);
        }
        if (garlands.length || firs.length) log(`Monde 3D : Noël, ${garlands.length} guirlandes, ${firs.length} sapins`);
      }
      {
        // Monuments et ouvrages (0.15.0) : Arc de Triomphe, tour Eiffel, Fourvière, phares, chevalements…
        const mons = buildMonuments({
          id: c.real.id, origine: c.real.origine, buildings: c.real.buildings, ouvrages: c.real.ouvrages,
          groundAt: (x, z) => groundAt(x, z),
          nearRoad: (x, z, m) => road(x, z).d < ROAD_WIDTH / 2 + m,
          free: (x, z) => { const s = c.surface(x, z); return s !== 'eau' && s !== 'bati'; },
        });
        for (const o of mons) {
          if (q.shadows <= 0) o.castShadow = false;
          this.scene.add(o);
          if ((o as THREE.InstancedMesh).isInstancedMesh && o.userData.far) this.nearMeshes.push({ m: o as THREE.InstancedMesh, far: o.userData.far });
        }
      }
      // Emparis (0.28.4) : en altitude, les « rues » sont des bouts de pistes qui flottaient sur les pentes.
      const streets = c.real.id === 'vtt-emparis' ? [] : c.real.streets;
      if (streets?.length) {
        // Rues voisines (0.8.46) : carrefours, lotissements, ronds-points reconnaissables.
        await step(46.5, 'Rues');
        // 0.22.15 : mêmes textures que la route (même filtrage : sinon chargées et envoyées deux fois).
        const sets = this.quality.name === 'basse' ? null : await loadPbrs(['asphalte', 'gravillon'], isHigh(this.quality) ? 16 : 8);
        const st = buildStreets(streets, {
          ground: (x, z) => groundAt(x, z),
          course: (x, z) => {
            const nr = road(x, z);
            // 0.23.91 : distance à l'axe (segments voisins) et non au point le plus proche, sinon la rue
            // mordait sur la chaussée entre deux points du tracé.
            let d = nr.d;
            if (nr.i >= 0 && d < 14) for (const o of [-1, 1]) {
              const j = c.closed ? (nr.i + o + c.n) % c.n : Math.max(0, Math.min(c.n - 1, nr.i + o));
              const ax = c.x[nr.i]!, az = c.z[nr.i]!, bx = c.x[j]! - ax, bz = c.z[j]! - az;
              const l2 = bx * bx + bz * bz;
              const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l2)) : 0;
              d = Math.min(d, Math.hypot(x - ax - bx * t, z - az - bz * t));
            }
            return { d, y: nr.i >= 0 ? c.y[nr.i] : -1e4, half: nr.i >= 0 ? this.halfW[nr.i] : ROAD_WIDTH / 2 };
          },
          sets: sets ? { asphalte: sets.asphalte, gravillon: sets.gravillon } : null,
        });
        await this.slice();
        for (const m of st) this.scene.add(m);
        this.streetMeshes.push(...st);
        if (lot) {
          // Stop et « Cédez le passage » au débouché des rues voisines sur le parcours (0.8.47).
          const js = junctionSigns(streets, (x, z) => {
            const nr = road(x, z);
            return { d: nr.d, half: nr.i >= 0 ? this.halfW[nr.i] : ROAD_WIDTH / 2 };
          }, (x, z) => groundAt(x, z));
          if (js) {
            js.castShadow = q.shadows > 0;
            this.scene.add(js);
          }
        }
        {
          // Ronds-points (0.8.53) : îlot central et panneaux, d'après les anneaux de rues BD TOPO.
          const items: { rb: { x: number; z: number; r: number }; inner: number }[] = [];
          const spots: SignSpot[] = [];
          const P0 = new THREE.Vector3();
          for (const rb of findRoundabouts(streets)) {
            const nr = road(rb.x, rb.z);
            if (nr.i < 0 || nr.d > rb.r + 6) continue;
            items.push({ rb, inner: Math.min(rb.r - 4.2, nr.d - this.halfW[nr.i] - 0.6) });
            const win = Math.round(120 / c.ds);
            let ie = -1, il = -1;
            for (let k = -win; k <= win; k++) {
              const i = nr.i + k;
              if (!closed && (i < 0 || i >= n)) continue;
              const j = ((i % n) + n) % n;
              if (Math.hypot(c.x[j] - rb.x, c.z[j] - rb.z) < rb.r + 2) {
                if (ie < 0) ie = i;
                il = i;
              }
            }
            if (ie < 0) ie = il = nr.i;
            // dir = +1 : arrivée dans le sens du parcours (avant ie) ; −1 : à contresens (après il).
            for (const [at, dir] of [[ie, 1], [il, -1]] as [number, number][]) {
              for (const [back, slot] of [[4, 0], [110, 2]] as [number, number][]) {
                const d = at * c.ds - dir * back;
                if (!closed && (d < 0 || d > c.length)) continue;
                c.at(d, this.pt);
                const fx = this.pt.dx * dir, fz = this.pt.dz * dir;
                const j = ((Math.round(d / c.ds) % n) + n) % n;
                const off = this.halfW[j] + 1.0;
                const x = this.pt.x + fz * off, z = this.pt.z - fx * off;
                if (onStreet(x, z)) continue;
                spots.push({ x, z, fx: -fx, fz: -fz, slot, h: slot === 2 ? 2.1 : 1.9 });
              }
              const inner = items[items.length - 1].inner;
              if (inner >= 1.2) {
                c.at((at - dir * Math.round(6 / c.ds)) * c.ds, this.pt);
                P0.set(this.pt.x - rb.x, 0, this.pt.z - rb.z).normalize();
                spots.push({ x: rb.x + P0.x * (inner - 0.45), z: rb.z + P0.z * (inner - 0.45), fx: P0.x, fz: P0.z, slot: 1, h: 1.25 });
              }
            }
          }
          for (const o of buildRoundabouts(items, spots, (x, z) => groundAt(x, z))) {
            o.castShadow = q.shadows > 0;
            this.scene.add(o);
          }
          this.roundabouts = items.map((it) => it.rb);
        }
        if (lot) {
          // Ralentisseurs (0.8.49) : dos d'âne et panneau bleu, dans les bourgs, loin des carrefours,
          // des ponts, des virages et de la ligne d'arrivée. Ils ne sont pas dans la BD TOPO : tirés au sort.
          const hw = this.halfW;
          const okRow = (k: number) => {
            if (k < 0 || k >= n) return false;
            if (town[k] < 0.5 || c.bridge[k]) return false;
            const d = k * c.ds;
            if (d < 200 || d > c.length - 200) return false;
            const a = c.at(d - 8), b = c.at(d + 8);
            if (a.dx * b.dx + a.dz * b.dz < 0.985) return false;
            const p = c.at(d);
            const o = hw[k] + 2;
            return !onStreet(p.x - p.dz * o, p.z + p.dx * o) && !onStreet(p.x + p.dz * o, p.z - p.dx * o);
          };
          const at = placeBumps(n, c.ds, okRow, (k) => hash01(k, 77));
          const meshes = buildBumps(at.map((d) => ({ d, half: hw[Math.round(d / c.ds) % n] })), (d) => c.at(d), (x, z) => groundAt(x, z));
          for (const m of meshes) {
            m.castShadow = q.shadows > 0 && m.name !== 'ralentisseurs';
            this.scene.add(m);
          }
          c.bumps = at;
        }
      }
    }

    // ---------------- vie au bord de la route (0.13.10) : boîtes aux lettres, poubelles, voitures
    // garées à cheval sur le trottoir hors cœur de bourg, terrasses de café au cœur des bourgs.
    if (!city && c.real && town.some((v) => v >= 0.5)) {
      await this.slice();
      const rm = new THREE.Matrix4(), rq = new THREE.Quaternion(), rp = new THREE.Vector3(), rs = new THREE.Vector3(1, 1, 1);
      const yA = new THREE.Vector3(0, 1, 0);
      const items = { letter: [[], [], [], []] as THREE.Matrix4[][], bin: [[], [], []] as THREE.Matrix4[][], terrace: [[], [], [], []] as THREE.Matrix4[][] };
      const cars: Parked[] = [];
      const low = q.name === 'basse';
      // Points des clôtures du cadastre tous les 0,5 m, en cases de 1 m : rien dans une haie ou un mur.
      const fenceCells = new Set<number>();
      for (const f of c.real.fences ?? []) {
        const L = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
        for (let t = 0; t <= L; t += 0.5) {
          const k = t / Math.max(L, 1e-6);
          fenceCells.add(Math.floor(f.x1 + (f.x2 - f.x1) * k) * 65536 + Math.floor(f.z1 + (f.z2 - f.z1) * k));
        }
      }
      const nearFence = (x: number, z: number, r: number) => {
        for (let a = Math.floor(x - r); a <= Math.floor(x + r); a++) for (let b = Math.floor(z - r); b <= Math.floor(z + r); b++) if (fenceCells.has(a * 65536 + b)) return true;
        return false;
      };
      const ok = (i: number) => (closed || (i > 10 && i < n - 10)) && !c.bridge[i] && town[i] >= 0.5 && !nearLine(i);
      // Orientation : x local vers l'extérieur (dos à la route).
      const face = (sg: number) => Math.atan2(-this.pt.dx * sg, -this.pt.dz * sg);
      const put = (list: THREE.Matrix4[], off: number, along: number, y: number, yaw: number, sg: number) => {
        const x = this.pt.x - this.pt.dz * off * sg + this.pt.dx * along;
        const z = this.pt.z + this.pt.dx * off * sg + this.pt.dz * along;
        list.push(rm.compose(rp.set(x, y ?? groundAt(x, z), z), rq.setFromAxisAngle(yA, yaw), rs).clone());
      };
      for (const sg of [-1, 1]) {
        await this.slice();
        // Boîtes aux lettres et poubelles devant les maisons (lotissements et rues de bourg).
        if (!low) for (let d = 6; d < c.length - 6; d += 17) {
          const i = Math.round(d / c.ds) % n;
          if (!ok(i) || isCore(i, sg) || hash01(Math.floor(d) * 3 + (sg > 0 ? 1 : 0)) > 0.42) continue;
          const off = this.halfW[i] + (isLot(i) ? 1.75 : 2.35);
          if (frontAt(i, sg) < off + 1.2) continue;
          c.at(d, this.pt);
          const x = this.pt.x - this.pt.dz * off * sg, z = this.pt.z + this.pt.dx * off * sg;
          if (onStreet(x, z) || c.surface(x, z) === 'eau' || nearFence(x, z, 0.6)) continue;
          const h = hash01(Math.floor(d) * 7 + 11);
          const y = isLot(i) ? groundAt(x, z) : c.y[i] + 0.17;
          put(items.letter[Math.floor(h * 4)], off, 0, y, face(sg), sg);
          if (h < 0.6) put(items.bin[Math.floor(hash01(Math.floor(d) * 5 + 2) * 3)], off + 0.15, 0.85 + h * 0.6, y, face(sg) + (h - 0.3), sg);
        }
        // Voitures garées à cheval sur le trottoir, par séries.
        for (let d = 8; d < c.length - 8; d += 5.8) {
          const i = Math.round(d / c.ds) % n;
          if (!ok(i) || isCore(i, sg) || isLot(i) || this.halfW[i] < ROAD_WIDTH / 2 - 0.05) continue;
          if (valueNoise(d / 90, 23.7 + sg) < (low ? 0.72 : 0.64) || hash01(Math.floor(d / 5.8) * 9 + (sg > 0 ? 4 : 0)) < 0.45) continue;
          const off = edgeShift(i, 4.15);
          if (frontAt(i, sg) < off + 1.6) continue;
          c.at(d, this.pt);
          const bad = [-2.4, 0, 2.4].some((a) => {
            const x = this.pt.x - this.pt.dz * off * sg + this.pt.dx * a, z = this.pt.z + this.pt.dx * off * sg + this.pt.dz * a;
            return onStreet(x, z) || c.surface(x, z) === 'eau' || c.surface(x, z) === 'bati' || nearFence(x, z, 1.4);
          });
          if (bad) continue;
          const gap = [-4, -2, 0, 2, 4].some((a) => {
            const j = (i + Math.round(a / c.ds) + n) % n;
            const rx = -(c.z[(j + 1) % n] - c.z[(j + n - 1) % n]) / (2 * c.ds), rz = (c.x[(j + 1) % n] - c.x[(j + n - 1) % n]) / (2 * c.ds);
            if (c.bridge[j] || (!city && (town[j]! < 0.5 || isLot(j) || onStreet(c.x[j] + rx * 4.3 * sg, c.z[j] + rz * 4.3 * sg)))) return true;
            return [3.25, 4.3, 5.4].some((v) => { const da = edgeShift(j, v); return foreign(j, c.x[j] + rx * da * sg, c.z[j] + rz * da * sg, da + 0.4); });
          });
          if (gap) continue;
          // Dans une courbe, une roue mordait la chaussée et flottait au-dessus d'elle.
          const dirAt = (j: number) => { const a = (j + n - 1) % n, b = (j + 1) % n; return Math.atan2(c.x[b] - c.x[a], c.z[b] - c.z[a]); };
          const turn = dirAt((i + 2) % n) - dirAt((i + n - 2) % n);
          if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.14) continue;
          const r = hash01(Math.floor(d) * 13 + (sg > 0 ? 7 : 3));
          const kind = pickModel(r, false);
          const md = VEHICLES[kind];
          if (md.length > 5) continue;
          // 0.22.49 : voiture penchée selon la côte (à plat dans 8 %, un bout flottait de 17 cm).
          const rise = Math.atan2(c.y[(i + 2) % n] - c.y[(i + n - 2) % n], 4 * c.ds) * (sg > 0 ? 1 : -1);
          // Sur le trottoir tel qu'il est dessiné (bordure à 3,25 m, fond à 5,4 m) : posée à hauteur
          // fixe, la voiture avait les roues enfoncées dans les dalles (0.23.81). +x de la voiture : côté route.
          const h0 = city ? 0 : ditchAt(i, 3.25), h1 = city ? 0 : ditchAt(i, 5.4);
          const walk = (d: number) => this.pt.y + 0.17 + h0 + (h1 - h0) * Math.max(0, Math.min(1, (d - 3.25) / 2.15));
          cars.push({
            pitch: Math.abs(rise) < 0.25 ? rise : 0,
            roll: Math.atan((walk(4.15 - md.track) - walk(4.15 + md.track)) / (2 * md.track)),
            x: this.pt.x - this.pt.dz * off * sg, y: (walk(4.15 - md.track) + walk(4.15 + md.track)) / 2, z: this.pt.z + this.pt.dx * off * sg,
            yaw: Math.atan2(this.pt.dx, this.pt.dz) + (sg > 0 ? 0 : Math.PI) + (r - 0.5) * 0.06,
            kind, color: md.colors[Math.floor(hash01(Math.floor(d) * 17) * md.colors.length)],
          });
        }
        // Vieille ville de Sarlat (0.30.3) : terrasses serrées des deux côtés, partout où la place
        // le permet entre la chaussée et les façades.
        const oldTown = c.real.id === 'sarlat';
        if (!low && oldTown) for (let d = 20; d < c.length - 20; d += 9) {
          const i = Math.round(d / c.ds) % n;
          if (c.bridge[i] || Math.hypot(c.x[i]! + 570, c.z[i]! + 400) > 260) continue;
          const f = frontAt(i, sg), near = edgeShift(i, 3.65);
          if (f - near < 2.2) continue;
          const off = Math.max(near + 0.7, Math.min(f - 1.55, near + 2.4));
          c.at(d, this.pt);
          const bad = [-2, 0, 2].some((a) => nearFence(this.pt.x - this.pt.dz * off * sg + this.pt.dx * a, this.pt.z + this.pt.dx * off * sg + this.pt.dz * a, 1.2) || onStreet(this.pt.x - this.pt.dz * off * sg + this.pt.dx * a, this.pt.z + this.pt.dx * off * sg + this.pt.dz * a));
          if (bad) continue;
          put(items.terrace[Math.floor(hash01(Math.floor(d) * 29 + (sg > 0 ? 1 : 0)) * 4)]!, off, 0, c.y[i]! + 0.17, face(sg), sg);
        }
        // Terrasses de café : une par série de cœur de bourg d'au moins 60 m, là où le trottoir est large.
        if (!low && !oldTown) for (let d = 30; d < c.length - 30; d += 6) {
          const i = Math.round(d / c.ds) % n;
          if (!ok(i) || !isCore(i, sg) || hash01(Math.floor(d / 6) * 19 + (sg > 0 ? 2 : 0)) > 0.12) continue;
          const f = frontAt(i, sg);
          if (f - edgeShift(i, 3.65) < 3.6) continue;
          const off = f - 1.55;
          c.at(d, this.pt);
          const bad = [-3, 0, 3].some((a) => nearFence(this.pt.x - this.pt.dz * off * sg + this.pt.dx * a, this.pt.z + this.pt.dx * off * sg + this.pt.dz * a, 1.6) || onStreet(this.pt.x - this.pt.dz * off * sg + this.pt.dx * a, this.pt.z + this.pt.dx * off * sg + this.pt.dz * a));
          if (bad) continue;
          put(items.terrace[Math.floor(hash01(Math.floor(d) * 29) * 4)], off, 0, c.y[i] + 0.17, face(sg), sg);
          d += 140;
        }
      }
      // Mobilier fusionné par cases : filtré ici (clearRoad ne voit que les instances).
      for (const lists of [items.letter, items.bin, items.terrace])
        for (const l of lists) for (let k = l.length - 1; k >= 0; k--) {
          const e = l[k]!.elements, nr = road(e[12]!, e[14]!);
          if (nr.i >= 0 && nr.d < this.halfW[nr.i]! + (lists === items.terrace ? 1.4 : 0.7)) l.splice(k, 1);
        }
      // Voiture entière retirée seulement si elle est au milieu d'un autre passage (0.23.16).
      for (let k = cars.length - 1; k >= 0; k--) {
        const nr = road(cars[k]!.x, cars[k]!.z);
        if (nr.i >= 0 && nr.d < this.halfW[nr.i]! - 0.6) cars.splice(k, 1);
      }
      parkedSpots.push(...cars);
      const rs2 = new Roadside(items, cars, { shadows: q.shadows > 0, gloss: !low });
      this.parked = rs2;
      this.roadsides.push(rs2);
      for (const m of rs2.meshes) this.scene.add(m);
      this.parkedMeshes.push(...rs2.farMeshes);
    }

    // ---------------- 0.23.108 : en ville (Paris, Montmartre, Lyon, Strasbourg), files de voitures
    // garées contre la bordure et terrasses de café devant les façades (les rues étaient vides).
    if (city && c.real && c.real.style !== 'bordeaux') {
      await this.slice();
      const rm = new THREE.Matrix4(), rq = new THREE.Quaternion(), rp = new THREE.Vector3(), rs = new THREE.Vector3(1, 1, 1);
      const yA = new THREE.Vector3(0, 1, 0);
      const cars: Parked[] = [];
      const terrace: THREE.Matrix4[][] = [[], [], [], []];
      const low = q.name === 'basse';
      // Trois modèles seulement : chaque modèle ajoute des appels de rendu par case.
      const kinds = VEHICLES.map((_, k) => k).filter((k) => VEHICLES[k]!.length <= 5).slice(0, 3);
      const free = (x: number, z: number) => !onStreet(x, z) && c.surface(x, z) !== 'eau' && c.surface(x, z) !== 'bati';
      const walkers = new Map<string, THREE.BufferGeometry[]>();
      let people = 0;
      for (const sg of [-1, 1]) {
        await this.slice();
        const cap = cars.length + (low ? 150 : 350);
        for (let d = 14; d < c.length - 14 && cars.length < cap; d += 5.8) {
          const i = Math.round(d / c.ds) % n;
          if (c.bridge[i] || nearLine(i)) continue;
          if (valueNoise(d / 70, 31.3 + sg) < 0.45 || hash01(Math.floor(d / 5.8) * 9 + (sg > 0 ? 4 : 0)) < (low ? 0.55 : 0.35)) continue;
          const off = edgeShift(i, 4.15);
          if (frontAt(i, sg) < off + 1.1) continue;
          c.at(d, this.pt);
          if ([-2.4, 0, 2.4].some((a) => !free(this.pt.x - this.pt.dz * off * sg + this.pt.dx * a, this.pt.z + this.pt.dx * off * sg + this.pt.dz * a))) continue;
          const x = this.pt.x - this.pt.dz * off * sg, z = this.pt.z + this.pt.dx * off * sg;
          const nr = road(x, z);
          if (nr.i >= 0 && nr.d < this.halfW[nr.i]! + 0.4) continue;
          // Dans une courbe, une roue mordait la chaussée.
          const dirAt = (j: number) => Math.atan2(c.x[(j + 1) % n]! - c.x[(j + n - 1) % n]!, c.z[(j + 1) % n]! - c.z[(j + n - 1) % n]!);
          const turn = dirAt((i + 2) % n) - dirAt((i + n - 2) % n);
          if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.14) continue;
          const r = hash01(Math.floor(d) * 13 + (sg > 0 ? 7 : 3));
          const kind = kinds[Math.floor(r * kinds.length)]!;
          const md = VEHICLES[kind]!;
          const rise = Math.atan2(c.y[(i + 2) % n]! - c.y[(i + n - 2) % n]!, 4 * c.ds) * (sg > 0 ? 1 : -1);
          cars.push({ x, y: this.pt.y + 0.17, z, pitch: Math.abs(rise) < 0.25 ? rise : 0, roll: 0,
            yaw: Math.atan2(this.pt.dx, this.pt.dz) + (sg > 0 ? 0 : Math.PI) + (r - 0.5) * 0.05,
            kind, color: md.colors[Math.floor(hash01(Math.floor(d) * 17) * md.colors.length)]! });
        }
        if (!low) for (let d = 30; d < c.length - 30; d += 6) {
          const i = Math.round(d / c.ds) % n;
          if (c.bridge[i] || nearLine(i) || hash01(Math.floor(d / 6) * 19 + (sg > 0 ? 2 : 0)) > 0.2) continue;
          const f = frontAt(i, sg);
          if (f > 14 || f - edgeShift(i, 3.65) < 3.4) continue;
          const off = f - 1.55;
          c.at(d, this.pt);
          const x = this.pt.x - this.pt.dz * off * sg, z = this.pt.z + this.pt.dx * off * sg;
          if ([-3, 0, 3].some((a) => !free(x + this.pt.dx * a, z + this.pt.dz * a))) continue;
          terrace[Math.floor(hash01(Math.floor(d) * 29) * 4)]!.push(
            rm.compose(rp.set(x, this.pt.y + 0.17, z), rq.setFromAxisAngle(yA, Math.atan2(-this.pt.dx * sg, -this.pt.dz * sg)), rs).clone());
          d += 90;
        }
        // Passants sur les trottoirs (0.23.118), entre les voitures garées et les façades.
        if (!low) for (let d = 20; d < c.length - 20 && people < 260 * (sg > 0 ? 2 : 1); d += 8) {
          const i = Math.round(d / c.ds) % n;
          const h = hash01(Math.floor(d / 8) * 31 + (sg > 0 ? 11 : 5));
          if (h > 0.45 || c.bridge[i] || nearLine(i)) continue;
          const f = frontAt(i, sg);
          const near = edgeShift(i, 5.6);
          if (f < near + 0.6) continue;
          const off = near + Math.min(2.5, f - 0.6 - near) * ((h * 7) % 1);
          c.at(d, this.pt);
          const x = this.pt.x - this.pt.dz * off * sg, z = this.pt.z + this.pt.dx * off * sg;
          if (!free(x, z)) continue;
          const nr = road(x, z);
          if (nr.i >= 0 && nr.d < this.halfW[nr.i]! + 1.5) continue;
          const g = walkerGeometry(Math.floor(d) * 7 + (sg > 0 ? 3 : 0)).rotateY(Math.atan2(this.pt.dx, this.pt.dz) + (h < 0.22 ? Math.PI : 0)).translate(x, this.pt.y + 0.17, z);
          const key = `${Math.floor(x / 250)},${Math.floor(z / 250)}`;
          if (!walkers.has(key)) walkers.set(key, []);
          walkers.get(key)!.push(g);
          people++;
        }
      }
      const walkerMat = new THREE.MeshLambertMaterial({ vertexColors: true });
      for (const list of walkers.values()) {
        const mesh = new THREE.Mesh(mergeGeometries(list)!, walkerMat);
        mesh.name = 'promenade';
        mesh.geometry.computeBoundingSphere();
        this.scene.add(mesh);
        // Masqués au-delà de 220 m (la liste attend une sphère englobante sur l'objet).
        this.nearMeshes.push({ m: Object.assign(mesh, { boundingSphere: mesh.geometry.boundingSphere! }) as unknown as THREE.InstancedMesh, far: 220 });
        list.forEach((g) => g.dispose());
      }
      parkedSpots.push(...cars);
      const rc = new Roadside({ letter: [], bin: [], terrace }, cars, { shadows: q.shadows > 0, gloss: !low });
      for (const m of rc.meshes) this.scene.add(m);
      this.parkedMeshes.push(...rc.farMeshes);
      this.roadsides.push(rc);
    }

    // ---------------- 0.23.110 : palmiers du front de mer à Nice, tous les 14 m côté mer.
    if (c.real?.id === 'nice') {
      const spots: { x: number; y: number; z: number; turn: number; s: number }[] = [];
      for (let d = 20; d < c.length - 20; d += 14) {
        const i = Math.round(d / c.ds) % n;
        if (c.bridge[i]) continue;
        c.at(d, this.pt);
        if (this.pt.y > 14) continue;
        // La mer d'un côté ou de l'autre à moins de 250 m : alignement côté mer d'abord.
        const wet = (sg: number) => [30, 60, 100, 150, 200, 250].some((o) => {
          const x = this.pt.x - this.pt.dz * o * sg, z = this.pt.z + this.pt.dx * o * sg;
          return c.surface(x, z) === 'eau' || c.terrain(x, z) < 0.6;
        });
        const sea = wet(1) ? 1 : wet(-1) ? -1 : 0;
        if (!sea) continue;
        for (const sg of [sea, -sea]) {
          if (sg !== sea && Math.round(d / 14) % 2) continue;
          // Au-delà d'une voie ou d'une piste parallèle quand elle occupe le premier emplacement.
          const o = [2.6, 5.5, 8.5, 12].map((e) => this.halfW[i]! + e).find((e) => {
            const px = this.pt.x - this.pt.dz * e * sg, pz = this.pt.z + this.pt.dx * e * sg;
            const nr = road(px, pz);
            return !onStreet(px, pz) && c.surface(px, pz) !== 'eau' && c.surface(px, pz) !== 'bati' && !(nr.i >= 0 && nr.d < this.halfW[nr.i]! + 1.6);
          });
          if (o === undefined) continue;
          const x = this.pt.x - this.pt.dz * o * sg, z = this.pt.z + this.pt.dx * o * sg;
          const y = groundAt(x, z);
          if (Math.abs(y - this.pt.y) > 2.5) continue;
          spots.push({ x, y, z, turn: hash01(Math.floor(d) * 3 + sg) * 6.28, s: 0.85 + hash01(Math.floor(d) * 7 + sg) * 0.3 });
        }
      }
      for (const m of buildPalms(spots, q.shadows > 0)) this.scene.add(m);
    }

    // ---------------- rochers dans les prés de montagne (0.13.26) : blocs épars à demi enterrés,
    // entre 6 et 70 m du bord, dans les régions de montagne et de garrigue ; cases de 400 m.
    if (c.real && !city && ['alpes', 'provence', 'azur', 'basque', 'pyrenees', 'corse', 'bretagne', 'vosges'].includes(regionOf(c.real.id, c.real.style).id)) {
      await this.slice();
      const rr = mulberry32(977);
      const rockGeo = new THREE.IcosahedronGeometry(1, 1);
      const rp = rockGeo.getAttribute('position');
      const rc: number[] = [];
      for (let k = 0; k < rp.count; k++) {
        const x = rp.getX(k), y = rp.getY(k), z = rp.getZ(k);
        const f = 0.75 + 0.5 * valueNoise(x * 1.7 + 3.1, z * 1.7 + y * 2.3);
        rp.setXYZ(k, x * f * 1.15, Math.max(-0.4, y) * f * (high ? 0.95 : 0.62), z * f);
        const g = (high ? 0.09 : 0.36) + 0.12 * valueNoise(x * 3.1, y * 3.1 + z) + (y > 0.5 ? 0.04 : 0);
        // Emparis (0.29.5) : mousse et terre par plaques (blocs gris unis : des plaques de plastique).
        const moss = high ? THREE.MathUtils.smoothstep(valueNoise(x * 2.3 + 7, z * 2.3 - y * 1.7), 0.45, 0.7) : 0;
        rc.push(g * (1.02 - 0.28 * moss), g * (1 - 0.05 * moss), g * (0.94 - 0.42 * moss));
      }
      rockGeo.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
      rockGeo.computeVertexNormals();
      const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      const cells = new Map<string, THREE.Matrix4[]>();
      const mt = new THREE.Matrix4();
      const qq = new THREE.Quaternion();
      const sc = new THREE.Vector3();
      const ps = new THREE.Vector3();
      const eu = new THREE.Euler();
      const budget = high ? (q.name === 'basse' ? 1600 : 5000) : q.name === 'basse' ? 250 : 700;
      let placed = 0;
      // Haute montagne : pierres jusqu'au bord de la piste, gros blocs plus loin.
      for (let d = 20; d < c.length - 20 && placed < budget; d += high ? (q.name === 'basse' ? 36 : 12) : 9) {
        const i = Math.round(d / c.ds) % n;
        if (c.bridge[i] || nearLine(i, 60)) continue;
        c.at(d, this.pt);
        for (const sg of [-1, 1]) {
          if (rr() > (high ? 0.75 : 0.55)) continue;
          const w = halfW[i] + (high ? 1 + Math.pow(rr(), 3) * 70 : 6 + Math.pow(rr(), 0.7) * 64);
          const x = this.pt.x - this.pt.dz * w * sg + this.pt.dx * (rr() - 0.5) * 8;
          const z = this.pt.z + this.pt.dx * w * sg + this.pt.dz * (rr() - 0.5) * 8;
          const sf = c.surface(x, z);
          if ((high ? sf === 'eau' || sf === 'bati' : sf !== 'champ') || onStreet(x, z) || nearParked(x, z, 1.5) || road(x, z).d < halfW[i] + (high ? 0.9 : 4)) continue;
          // Près de la piste : cailloux ; les blocs de plus d'un mètre restent à distance.
          const s0 = high ? Math.min(0.24 + Math.pow(rr(), 2.6) * 1.5, 0.26 + (w - halfW[i]) * 0.11) : 0.25 + Math.pow(rr(), 2.2) * 1.3;
          // Petits groupes : un gros bloc et parfois deux ou trois cailloux autour.
          const group = rr() < 0.35 ? 3 : 1;
          for (let g = 0; g < group; g++) {
            const gx = x + (g ? (rr() - 0.5) * 3 : 0);
            const gz = z + (g ? (rr() - 0.5) * 3 : 0);
            const sz = g ? s0 * (0.3 + rr() * 0.4) : s0;
            eu.set((rr() - 0.5) * 0.4, rr() * 6.28, (rr() - 0.5) * 0.4);
            qq.setFromEuler(eu);
            sc.set(sz * (0.8 + rr() * 0.5), sz * (0.7 + rr() * 0.5), sz * (0.8 + rr() * 0.5));
            mt.compose(ps.set(gx, groundAt(gx, gz) - sz * 0.22, gz), qq, sc);
            const key = `${Math.floor(gx / 400)},${Math.floor(gz / 400)}`;
            let list = cells.get(key);
            if (!list) cells.set(key, (list = []));
            list.push(mt.clone());
            placed++;
          }
        }
      }
      for (const list of cells.values()) {
        const mesh = new THREE.InstancedMesh(rockGeo, rockMat, list.length);
        list.forEach((x, j) => mesh.setMatrixAt(j, x));
        mesh.computeBoundingSphere();
        mesh.castShadow = q.shadows > 0;
        mesh.receiveShadow = true;
        mesh.name = 'rochers';
        this.scene.add(mesh);
        this.rockMeshes.push(mesh);
      }
      if (placed) log(`Monde 3D : ${placed} rochers`);
      // Cailloux au ras de la piste (0.28.4, Emparis) : cases de 100 m, dessinées à moins de 70 m.
      if (c.real.id === 'vtt-emparis' && q.name !== 'basse') {
        const pebGeo = new THREE.IcosahedronGeometry(1, 0);
        pebGeo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: pebGeo.getAttribute('position').count }, (_, k) => 0.15 + 0.1 * hash01(Math.floor(k / 3) * 3.7)).flatMap((g) => [g * 1.03, g, g * 0.92]), 3));
        const pr = mulberry32(4211);
        const peb = new Map<string, THREE.Matrix4[]>();
        for (let d = 10, k = 0; d < c.length - 10; d += 1.5, k++) {
          if (!(k % 1500)) await this.slice();
          const i = Math.round(d / c.ds) % n;
          c.at(d, this.pt);
          for (const sg of [-1, 1]) {
            if (pr() > 0.75) continue;
            const w = halfW[i] - 0.15 + Math.pow(pr(), 1.7) * 1.5;
            const x = this.pt.x - this.pt.dz * w * sg + this.pt.dx * (pr() - 0.5) * 2;
            const z = this.pt.z + this.pt.dx * w * sg + this.pt.dz * (pr() - 0.5) * 2;
            const sz = 0.05 + Math.pow(pr(), 2) * 0.13;
            // Au niveau de la piste seulement : ailleurs (talus, autre branche d'un lacet) ils flottaient.
            const nr = road(x, z);
            if (nr.i < 0 || Math.abs(c.y[nr.i]! - this.pt.y) > 0.4) continue;
            eu.set(pr() * 3, pr() * 6.28, pr() * 3);
            mt.compose(ps.set(x, this.pt.y + Math.min(0, ditchAt(i, w)) + sz * 0.15, z), qq.setFromEuler(eu), sc.set(sz * (0.8 + pr() * 0.6), sz * 0.6, sz));
            const key = `${Math.floor(x / 100)},${Math.floor(z / 100)}`;
            let list = peb.get(key);
            if (!list) peb.set(key, (list = []));
            list.push(mt.clone());
          }
        }
        for (const list of peb.values()) {
          const mesh = new THREE.InstancedMesh(pebGeo, rockMat, list.length);
          list.forEach((x, j) => mesh.setMatrixAt(j, x));
          mesh.computeBoundingSphere();
          mesh.receiveShadow = true;
          mesh.name = 'rochers';
          mesh.userData.range = 70;
          this.scene.add(mesh);
          this.rockMeshes.push(mesh);
        }
      }
    }

    // ---------------- quais de Bordeaux (0.13.11) : profil des quais côté Garonne, plateforme et
    // rames du tram côté façades, miroir d'eau devant la Bourse, flèches de l'horizon.
    /** Rangées (indice) et côté de la plateforme du tram : pas de platanes dessus. */
    const tramSide = new Map<number, number>();
    /** Centre du miroir d'eau : pas de platanes devant la place de la Bourse. */
    let mirrorXZ: [number, number] | null = null;
    if (c.real?.style === 'bordeaux') {
      await this.slice();
      const o0 = c.real.origine ?? { lon: -0.5601155, lat: 44.84862 };
      const kx = (Math.PI / 180) * 6378137 * Math.cos((o0.lat * Math.PI) / 180);
      const toXZ = (lon: number, lat: number) => [(lon - o0.lon) * kx, -(lat - o0.lat) * (Math.PI / 180) * 6378137] as const;
      const stepQ = Math.max(1, Math.round(4 / c.ds));
      const quays: QuayRow[][] = [[], []];
      const tramRows: TramRow[] = [];
      const nearBridge = (i: number) => { for (let k = -8; k <= 8; k++) if (c.bridge[(i + k + n) % n]) return true; return false; };
      for (const sg of [-1, 1]) {
        await this.slice();
        const raw: (QuayRow | null)[] = [];
        for (let i = 0; i < n; i += stepQ) {
          raw.push(null);
          if (nearBridge(i)) continue;
          c.at(i * c.ds, this.pt);
          const ox = -this.pt.dz * sg, oz = this.pt.dx * sg;
          const a = halfW[i] + 2.15;
          let w = -1;
          let edge = -1;
          for (let d = a; d < 230; d += 1) {
            const sf = c.surface(this.pt.x + ox * d, this.pt.z + oz * d);
            if (sf === 'bati') break;
            if (sf === 'eau') { w = d - 0.6; edge = d; break; }
          }
          if (w < a + 10) continue;
          let wl = 1e9;
          for (let d = edge; d < edge + 60; d += 6) wl = Math.min(wl, c.terrain(this.pt.x + ox * d, this.pt.z + oz * d) - 0.35);
          // Le relief grossier descend en talus vers l'eau : le mur est posé là où le sol passe sous
          // le niveau fixe de la Garonne (le quai recouvre le talus), à 40 m du masque au plus.
          if (this.riverLevel !== undefined) {
            // 0.21.1 : borne fixe (avant, `w = d` repoussait la fin de la boucle : chargement bloqué à
            // 47 % si le relief ne passait jamais sous le niveau du fleuve).
            const w0 = w;
            for (let d = Math.max(a + 10, w0 - 30); d < w0 + 40; d += 1) {
              w = d;
              if (c.terrain(this.pt.x + ox * d, this.pt.z + oz * d) < this.riverLevel - 0.3) break;
            }
          }
          raw[raw.length - 1] = { x: this.pt.x, z: this.pt.z, ox, oz, a, w, y: c.y[i] + 0.17, s: i * c.ds, edge, wl: this.riverLevel ?? Math.min(wl, c.y[i] - 3) };
        }
        // Bord de l'eau lissé (médiane sur ± 5 rangées) : le masque est en pixels de 2,3 m.
        for (let k = 0; k < raw.length; k++) {
          const r = raw[k];
          if (!r) continue;
          const ws: number[] = [];
          for (let j = -5; j <= 5; j++) { const o = raw[k + j]; if (o) ws.push(o.w); }
          ws.sort((p1, p2) => p1 - p2);
          // 0.23.10 : le quai s'arrête avant de traverser une autre portion du parcours (accès des
          // ponts) : sa dalle coupait le tablier d'une bande verte.
          let w = ws[ws.length >> 1]!;
          const i = Math.round(r.s / c.ds);
          for (let d = r.a; d <= w; d += 2) {
            const nr = road(r.x + r.ox * d, r.z + r.oz * d);
            if (nr.i < 0 || nr.d > halfW[nr.i]! + 4) continue;
            const gap = Math.min(Math.abs(nr.i - i), n - Math.abs(nr.i - i)) * c.ds;
            if (c.bridge[nr.i] || gap > d + 30) { w = d - 3; break; }
          }
          if (w > r.a + 6) quays[sg > 0 ? 1 : 0].push({ ...r, w });
        }
      }
      // Tram : côté opposé au fleuve, s'il y a 6 m libres après le trottoir.
      const quayAt = new Map<number, number>();
      quays.forEach((side, k) => side.forEach((r) => quayAt.set(Math.round(r.s), k ? 1 : -1)));
      for (let i = 0; i < n; i += stepQ) {
        const sgW = quayAt.get(Math.round(i * c.ds));
        if (!sgW) continue;
        const sg = -sgW;
        c.at(i * c.ds, this.pt);
        const ox = -this.pt.dz * sg, oz = this.pt.dx * sg;
        const a = halfW[i] + 2.4;
        let free = true;
        for (let d = a; d <= a + 7; d += 1) {
          const sf = c.surface(this.pt.x + ox * d, this.pt.z + oz * d);
          if (sf === 'bati' || sf === 'eau' || onStreet(this.pt.x + ox * d, this.pt.z + oz * d)) { free = false; break; }
        }
        if (free) for (let k = -stepQ; k <= stepQ; k++) tramSide.set(i + k, sg);
        if (free) tramRows.push({ x: this.pt.x, z: this.pt.z, ox, oz, a, y: c.y[i] + 0.17, s: i * c.ds });
      }
      // Miroir d'eau : au plus près du centre réel, sur le quai s'il est assez large.
      let mirror: { x: number; z: number; y: number; hl: number; hw: number; yaw: number } | null = null;
      {
        const [mx, mz] = toXZ(-0.56885, 44.84135);
        let best: QuayRow | null = null, bd = 160;
        for (const side of quays) for (const r of side) {
          const d = Math.hypot(r.x - mx, r.z - mz);
          if (d < bd && r.w - r.a > 44) { bd = d; best = r; }
        }
        if (best) {
          const hw = Math.min(21, (best.w - best.a - 12) / 2);
          const lat = best.a + 4 + hw;
          const mx2 = best.x + best.ox * lat, mz2 = best.z + best.oz * lat;
          // Hauteur : au-dessus du sol du quai le plus haut sous la dalle (le sol suit le relief).
          let gy = best.y;
          for (const u of [-60, 0, 60]) for (const v of [-hw, 0, hw]) gy = Math.max(gy, groundAt(mx2 + best.oz * u + best.ox * v, mz2 - best.ox * u + best.oz * v) + 0.04);
          for (const side of quays) for (const r of side) if (Math.abs(r.s - best.s) < 72 && r.ox * best.ox + r.oz * best.oz > 0) gy = Math.max(gy, r.y);
          mirror = { x: mx2, z: mz2, y: gy, hl: 65, hw, yaw: Math.atan2(best.ox, best.oz) };
          mirrorXZ = [mx2, mz2];
          // Pas de parterres autour du miroir (largeur ramenée sous le seuil des jardins).
          for (const side of quays) for (const r of side) if (Math.abs(r.s - best.s) < 90 && Math.sign(r.ox * best.ox + r.oz * best.oz) > 0) r.gardens = false;
        }
      }
      // Le sol des quais (ruban) est plus haut que le relief : tout ce qui est posé ensuite
      // (public, barrières, arche) lit sa hauteur ici.
      {
        const byI = new Map<number, QuayRow[]>();
        for (const side of quays) for (const r of side) {
          const k = Math.round(r.s / c.ds / stepQ);
          const l = byI.get(k);
          if (l) l.push(r); else byI.set(k, [r]);
        }
        const base = groundAt;
        groundAt = (x, z, near = road(x, z)) => {
          const g = base(x, z, near);
          if (near.i < 0) return g;
          const l = byI.get(Math.round(near.i / stepQ));
          if (!l) return g;
          for (const r of l) {
            const d = (x - r.x) * r.ox + (z - r.z) * r.oz;
            if (d >= r.a - 0.3 && d <= r.w) return Math.max(g, r.y);
          }
          return g;
        };
      }
      const qs = buildQuays(quays, tramRows, { step: stepQ * c.ds, ground: (x, z) => groundAt(x, z), terrain: (x, z) => c.terrain(x, z), water: c.real.eau === 'limon' ? 0x6b5536 : 0x3f5a66, shadows: q.shadows > 0, winter: this.season === 'hiver', mirror, reflect: q.name === 'basse' ? 0 : q.name === 'ultra' ? 1024 : q.name === 'haute' ? 768 : 512 });
      for (const m of qs) this.scene.add(m);
      // Bateaux amarrés le long des quais, et voitures en stationnement entre la chaussée et la promenade.
      const boats = buildBoats(quays, (x, z, wl) => c.surface(x, z) === 'eau' && c.terrain(x, z) < wl - 0.2, toXZ(-0.5693, 44.8425));
      for (const m of buildPromenade(quays, (x, z) => groundAt(x, z))) this.scene.add(m);
      if (boats) this.scene.add(boats);
      {
        const cars: Parked[] = [];
        const tint = [0xd9d9d6, 0x2b2d31, 0x8b9096, 0x9a2a24, 0x2e4d7a, 0xf1f1ee, 0x4a4f55];
        const hs = (k: number) => { const v = Math.sin(k * 127.1) * 43758.5453; return v - Math.floor(v); };
        let k = 0, lastS = -1e9;
        for (const side of quays) for (const r of side) {
          k++;
          if (Math.abs(r.s - lastS) < 6.5 || r.gardens === false || r.w - r.a < 14 || hs(k) < 0.4) continue;
          const x = r.x + r.ox * (r.a + 1.3), z = r.z + r.oz * (r.a + 1.3);
          if (onStreet(x, z) || (mirrorXZ && Math.hypot(x - mirrorXZ[0], z - mirrorXZ[1]) < 100)) continue;
          lastS = r.s;
          // Posée sur la dalle du quai, comme les passants (0.23.81 : elle s'y enfonçait).
          // Hauteur prise sous les quatre roues (la dalle est en pente le long et en travers).
          const fx = -r.oz, fz = r.ox; // avant de la voiture (yaw = atan2(fx, fz))
          const at = (f: number, s: number) => Math.max(r.y, groundAt(x + fx * f + fz * s, z + fz * f - fx * s) + 0.04); // comme la dalle (quay.ts)
          const fl = at(1.35, 0.78), fr = at(1.35, -0.78), bl = at(-1.35, 0.78), br = at(-1.35, -0.78);
          cars.push({ x, y: (fl + fr + bl + br) / 4, z, pitch: Math.atan((fl + fr - bl - br) / 5.4), roll: Math.atan((fl + bl - fr - br) / 3.12), yaw: Math.atan2(fx, fz), kind: Math.floor(hs(k + 3) * VEHICLES.length), color: tint[Math.floor(hs(k + 9) * tint.length)]! });
          if (cars.length >= 220) break;
        }
        const rs = new Roadside({ letter: [], bin: [], terrace: [] }, cars, { shadows: q.shadows > 0, gloss: q.name !== 'basse' });
        for (const m of rs.meshes) this.scene.add(m);
        this.parkedMeshes.push(...rs.farMeshes);
        this.roadsides.push(rs);
      }
      // Voies du tram : suites d'au moins 300 m, deux voies à 1,6 et 4,6 m du bord de la plateforme.
      const tracks: THREE.Vector3[][] = [];
      {
        let cur: TramRow[] = [];
        const flush = () => {
          if (cur.length * stepQ * c.ds >= 300) for (const off of [1.4, 4.6]) tracks.push(cur.map((r) => new THREE.Vector3(r.x + r.ox * (r.a + off), r.y, r.z + r.oz * (r.a + off))));
          cur = [];
        };
        for (const r of tramRows) {
          if (cur.length && (r.s - cur[cur.length - 1].s > stepQ * c.ds * 2.5 || Math.sign(r.ox * cur[cur.length - 1].ox + r.oz * cur[cur.length - 1].oz) < 0)) flush();
          cur.push(r);
        }
        flush();
      }
      if (tracks.length) {
        this.trams = new Trams(tracks.slice(0, 4), q.shadows > 0);
        for (const m of this.trams.meshes) this.scene.add(m);
      }
      // Flèches et tour Pey-Berland.
      const spires: THREE.BufferGeometry[] = [];
      for (const sp of BORDEAUX_SPIRES) {
        const [x, z] = toXZ(sp.lon, sp.lat);
        spires.push(spireGeometry(sp).translate(x, c.terrain(x, z) - 0.5, z));
      }
      // Place de la Bourse, en face du miroir d'eau : lanternon sur le pavillon central (bâtiment
      // BD TOPO le plus proche du point visé), fontaine des Trois Grâces au milieu de la place.
      {
        const [px, pz] = toXZ(-0.57085, 44.84126);
        let best: { x: number; z: number; h: number } | null = null, bd = 40;
        for (const b of c.real.buildings ?? []) {
          const m = b.pts.length / 2;
          let sx = 0, sz = 0;
          for (let k = 0; k < m; k++) { sx += b.pts[2 * k]; sz += b.pts[2 * k + 1]; }
          sx /= m; sz /= m;
          const d = Math.hypot(sx - px, sz - pz);
          if (d < bd && b.h > 12) { bd = d; best = { x: sx, z: sz, h: b.h }; }
        }
        if (best) spires.push(bourseLantern().scale(1.35, 1.35, 1.35).translate(best.x, groundAt(best.x, best.z) + best.h + 3.4, best.z));
        const [fx, fz] = toXZ(-0.57018, 44.84141);
        // Frontons des pavillons : les plus longues façades de la place tournées vers le fleuve.
        const [wx, wz] = toXZ(-0.56885, 44.84135);
        const fronts: { x: number; z: number; nx: number; nz: number; L: number; y: number }[] = [];
        for (const b of c.real.buildings ?? []) {
          const m = b.pts.length / 2;
          if (b.h <= 12) continue;
          let cx = 0, cz = 0;
          for (let k = 0; k < m; k++) { cx += b.pts[2 * k] / m; cz += b.pts[2 * k + 1] / m; }
          if (Math.hypot(cx - px, cz - pz) > 110) continue;
          for (let k = 0; k < m; k++) {
            const j = (k + 1) % m;
            const x0 = b.pts[2 * k], z0 = b.pts[2 * k + 1], x1 = b.pts[2 * j], z1 = b.pts[2 * j + 1];
            const L = Math.hypot(x1 - x0, z1 - z0);
            if (L < 14) continue;
            const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
            let nx = (z1 - z0) / L, nz = -(x1 - x0) / L;
            if (nx * (x - cx) + nz * (z - cz) < 0) { nx = -nx; nz = -nz; }
            const d = Math.hypot(wx - x, wz - z);
            if ((nx * (wx - x) + nz * (wz - z)) / d > 0.75) fronts.push({ x, z, nx, nz, L, y: groundAt(x, z) + b.h - 1.6 });
          }
        }
        fronts.sort((a, b) => b.L - a.L);
        const done: typeof fronts = [];
        for (const f of fronts) {
          if (done.length >= 3 || done.some((o) => Math.hypot(o.x - f.x, o.z - f.z) < 40)) continue;
          done.push(f);
          spires.push(pediment().rotateY(Math.atan2(f.nx, f.nz)).translate(f.x + f.nx * 0.1, f.y, f.z + f.nz * 0.1));
          if (done.length > 1) spires.push(bourseLantern().translate(f.x - f.nx * 7, f.y + 4.6, f.z - f.nz * 7));
        }
        spires.push(fountainGeometry().translate(fx, groundAt(fx, fz) - 0.05, fz));
      }
      const sm = new THREE.Mesh(mergeGeometries(spires)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
      sm.name = 'fleches';
      sm.castShadow = false;
      this.scene.add(sm);
    }

    // 0.23.78 : Graves, clôtures de vigne au bord de la route (piquets de bois et trois fils, photo).
    if (c.real && regionOf(c.real.id, c.real.style).id === 'graves') {
      await this.slice();
      const cells = new Map<string, THREE.BufferGeometry[]>();
      const post = new THREE.BoxGeometry(0.1, 1.5, 0.1).translate(0, 0.7, 0).toNonIndexed();
      const step = Math.max(1, Math.round(3.5 / c.ds));
      for (const sg of [-1, 1]) {
        let prev: [number, number, number] | null = null;
        for (let i = 0; i < n; i += step) {
          c.at(i * c.ds, this.pt);
          const at = (off: number): [number, number] => [c.x[i] - this.pt.dz * off * sg, c.z[i] + this.pt.dx * off * sg];
          const [vx, vz] = at(halfW[i]! + 6);
          const [x, z] = at(halfW[i]! + 2.6);
          if (c.surface(vx, vz) !== 'vigne' || c.surface(x, z) === 'bati' || c.bridge[i] || town[i]! > 0.2 || road(x, z).d < halfW[i]! + 1.8 || onStreet(x, z)) {
            prev = null;
            continue;
          }
          const p: [number, number, number] = [x, groundAt(x, z), z];
          const key = `${Math.floor(x / 400)},${Math.floor(z / 400)}`;
          let l = cells.get(key);
          if (!l) cells.set(key, (l = []));
          l.push(post.clone().translate(p[0], p[1], p[2]));
          if (prev) {
            const d = new THREE.Vector3(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
            for (const h of [0.55, 0.95, 1.35]) {
              const w = new THREE.BoxGeometry(d.length(), 0.014, 0.014).toNonIndexed();
              w.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.clone().normalize()));
              l.push(w.translate((p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2 + h, (p[2] + prev[2]) / 2));
            }
          }
          prev = p;
        }
      }
      const wood = new THREE.MeshLambertMaterial({ color: 0x8a7a62 });
      for (const list of cells.values()) {
        const mesh = new THREE.Mesh(mergeGeometries(list)!, wood);
        mesh.name = 'piquets';
        mesh.geometry.computeBoundingSphere();
        list.forEach((g) => g.dispose());
        this.scene.add(mesh);
        this.stripMeshes.push(mesh);
      }
    }
    // ---------------- panneaux d'itinéraire cyclable (0.13.11) : tous les 1,8–2,6 km, à droite.
    if (c.real?.lieux?.length && !c.real.ouvert) {
      await this.slice();
      const L = c.real.lieux.filter((l) => !/^(ch[aâ]teau|domaine)\b/i.test(l[0]));
      const reach = L.map((l) => {
        let bi = -1, bd = 1500;
        for (let i = 0; i < n; i += 2) {
          const d = Math.hypot(c.x[i] - l[1], c.z[i] - l[2]);
          if (d < bd) { bd = d; bi = i; }
        }
        return bi;
      });
      const spots: CycleSignSpot[] = [];
      let next = Math.round(500 / c.ds);
      const endI = closed ? n - Math.round(400 / c.ds) : n - Math.round(900 / c.ds);
      while (next < endI) {
        let placed = false;
        for (let k = 0; k < Math.round(200 / c.ds) && next + k < endI; k++) {
          const i = next + k;
          if (c.bridge[i] || isLot(i)) continue;
          c.at(i * c.ds, this.pt);
          const off = halfW[i] + (city ? 2.6 : 1.7);
          const x = this.pt.x - this.pt.dz * off, z = this.pt.z + this.pt.dx * off;
          if (foreign(i, x, z, off) || onStreet(x, z)) continue;
          const sf = c.surface(x, z);
          if (sf === 'eau' || sf === 'bati') continue;
          const plates = platesAt(i, n, c.ds, closed, L.map((l) => l[0]), reach, L.map((l) => l[3]));
          if (!plates.length) break;
          spots.push({ x, y: groundAt(x, z), z, dx: this.pt.dx, dz: this.pt.dz, plates });
          placed = true;
          break;
        }
        next += Math.round((1800 + hash01(next * 0.37) * 800) / c.ds);
        if (!placed) next -= Math.round(1200 / c.ds);
      }
      const cs = buildCycleSigns(spots, q.shadows > 0);
      if (cs) this.scene.add(cs);
    }

    // ---------------- glissières et parapets (0.13.10) : là où le terrain plonge à côté de la
    // route (relief ≥ 5 m sous la chaussée à 12 m du bord), hors bourg et ponts ; parapet de pierre
    // dans les épingles des régions de montagne, sinon glissière.
    if (c.real && !city) {
      await this.slice();
      const dxs = new Float32Array(n), dzs = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        c.at(i * c.ds, this.pt);
        dxs[i] = this.pt.dx;
        dzs[i] = this.pt.dz;
      }
      const bends = sharpBends(dxs, dzs, c.ds, 40, 70, 60);
      const nearBend = new Uint8Array(n);
      for (const b of bends) for (let k = -Math.round(20 / c.ds); k <= Math.round(70 / c.ds); k++) nearBend[(b + k + n) % n] = 1;
      const look = regionOf(c.real.id, c.real.style);
      const stoneLand = ['alpes', 'provence', 'azur', 'basque', 'perigord', 'sarlat', 'pyrenees', 'corse', 'vosges', 'bretagne'].includes(look.id);
      const runs: { pts: RailPoint[]; stone: boolean }[] = [];
      const step2 = Math.max(1, Math.round(2 / c.ds));
      for (const sg of [-1, 1]) {
        await this.slice();
        // Rangées « à protéger », lissées : on comble les trous de moins de 16 m.
        const want = new Uint8Array(n);
        for (let i = 0; i < n; i += step2) {
          if (town[i] > 0.3 || c.bridge[i] || c.bridge[(i + 8) % n] || c.bridge[(i - 8 + n) % n] || nearLine(i) || c.cobbles[i] === 2) continue;
          if (!closed && (i < 15 || i > n - 15)) continue;
          c.at(i * c.ds, this.pt);
          const o = halfW[i] + 12;
          const x = this.pt.x - this.pt.dz * o * sg, z = this.pt.z + this.pt.dx * o * sg;
          if (c.y[i] - c.terrain(x, z) > Math.max(5, 3.5 * c.vis) && !onStreet(x, z) && !foreign(i, x, z, o)) for (let k = 0; k < step2; k++) want[(i + k) % n] = 1;
        }
        const gapMax = Math.round(16 / c.ds);
        for (let i = 0, last = -1; i < n; i++) {
          if (!want[i]) continue;
          if (last >= 0 && i - last > 1 && i - last <= gapMax) for (let k = last + 1; k < i; k++) want[k] = 1;
          last = i;
        }
        let cur: RailPoint[] = [];
        let stone = false;
        let turned = false;
        const flush = () => {
          // Tronçon coupé par un demi-tour : gardé même court (chaque sens n'en a qu'un bout).
          if (cur.length * step2 * c.ds >= (turned ? 8 : 24)) runs.push({ pts: cur, stone });
          turned = false;
          cur = [];
        };
        for (let i = 0; i < n; i += step2) {
          if (!want[i]) { flush(); continue; }
          if (!cur.length) stone = stoneLand && nearBend[i] === 1 && hash01(i * 3 + (sg > 0 ? 1 : 0)) < 0.7;
          c.at(i * c.ds, this.pt);
          const o = halfW[i] + 0.75;
          const x = this.pt.x - this.pt.dz * o * sg, z = this.pt.z + this.pt.dx * o * sg;
          // Pas de glissière en travers d'un autre passage du parcours (0.23.15).
          const other = road(x, z);
          if (other.i >= 0 && other.d < halfW[other.i] + 0.3) { flush(); continue; }
          // 0.23.47 : au demi-tour, le côté change : on coupe, sinon la glissière barre la route.
          const prev = cur[cur.length - 1];
          if (prev && prev.ox * -this.pt.dz * sg + prev.oz * this.pt.dx * sg < 0) {
            turned = true;
            flush();
            turned = true;
          }
          cur.push({ x, y: c.y[i], z, ground: groundAt(x, z), ox: -this.pt.dz * sg, oz: this.pt.dx * sg });
        }
        flush();
      }
      // 0.21.0 : glissières par cases de 800 m (selon leur premier point), masquées au-delà de 500 m.
      const byCell = new Map<string, typeof runs>();
      for (const r of runs) {
        if (!r.pts.length) continue;
        const k = `${Math.floor(r.pts[0].x / 800)},${Math.floor(r.pts[0].z / 800)}`;
        let l = byCell.get(k);
        if (!l) byCell.set(k, (l = []));
        l.push(r);
      }
      for (const group of byCell.values()) {
        for (const m of railMeshes(group, q.shadows > 0)) {
          this.scene.add(m);
          const mesh = m as THREE.Mesh;
          if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
            const im = mesh as THREE.InstancedMesh;
            if (!im.boundingSphere) im.computeBoundingSphere();
            this.nearMeshes.push({ m: im, far: 500 });
          } else if (mesh.isMesh) {
            mesh.geometry.computeBoundingSphere();
            this.railMeshes.push(mesh);
          }
        }
      }
    }

    // ---------------- montagnes à l'horizon (sans brouillard, teinte de lointain)
    await step(47, 'Montagnes');
    if (c.real?.horizon && c.real.horizonHeights) {
      // Vrai horizon (0.27.0) : sommets et glaciers réels, photo aérienne ombrée. Les cases
      // entièrement couvertes par le terrain proche sont omises, les bords passent dessous.
      const h = c.real.horizon;
      const H = c.real.horizonHeights;
      const inX = (x: number) => x > cx - sizeX / 2 && x < cx + sizeX / 2;
      const inZ = (z: number) => z > cz - sizeZ / 2 && z < cz + sizeZ / 2;
      // Sol proche assuré à moins de 1,5 km de la route : ailleurs, le lointain reste dessiné dessous.
      const covered = new Uint8Array(h.n * h.n);
      const every = Math.max(1, Math.round(100 / c.ds));
      const near = (x: number, z: number) => {
        for (let k = 0; k < n; k += every) if ((x - c.x[k]) ** 2 + (z - c.z[k]) ** 2 < 1500 ** 2) return true;
        return false;
      };
      const pos = new Float32Array(h.n * h.n * 3);
      const uv = new Float32Array(h.n * h.n * 2);
      for (let j = 0; j < h.n; j++) {
        if (!(j % 40)) await this.slice();
        for (let i = 0; i < h.n; i++) {
          const k = j * h.n + i;
          const x = h.x0 + i * h.maille, z = h.z0 + j * h.maille;
          const y = (h.base + H[k] / 10) * c.vis;
          const inside = inX(x) && inZ(z);
          covered[k] = inside && near(x, z) ? 1 : 0;
          pos.set([x, inside ? y - 80 : y, z], k * 3);
          uv.set([i / (h.n - 1), 1 - j / (h.n - 1)], k * 2);
        }
      }
      // En 5 × 5 tuiles (0.29.1) : seules celles devant la caméra sont dessinées. Positions
      // communes, un index et une boîte par tuile.
      const full: number[] = [];
      const tiles: number[][] = Array.from({ length: 25 }, () => []);
      for (let j = 0; j < h.n - 1; j++) {
        for (let i = 0; i < h.n - 1; i++) {
          const a = j * h.n + i;
          if (covered[a] && covered[a + 1] && covered[a + h.n] && covered[a + h.n + 1]) continue;
          const q = [a, a + h.n, a + 1, a + 1, a + h.n, a + h.n + 1];
          full.push(...q);
          tiles[Math.floor((j * 5) / (h.n - 1)) * 5 + Math.floor((i * 5) / (h.n - 1))]!.push(...q);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(full);
      const tex = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}parcours/${c.real.id}/horizon.jpg`);
      // La photo date de l'été : la neige descend selon la saison (0.28.2), sauf sur les parois.
      const line = this.season === 'hiver' ? 1200 : this.season === 'printemps' ? 1900 : this.season === 'automne' ? 2300 : 0;
      if (line) {
        await this.slice();
        const T = 1024;
        const cv = document.createElement('canvas');
        cv.width = cv.height = T;
        const g2 = cv.getContext('2d', { willReadFrequently: true })!;
        g2.drawImage(tex.image as CanvasImageSource, 0, 0, T, T);
        const img = g2.getImageData(0, 0, T, T);
        const px = img.data;
        const at = (i: number, j: number) => h.base + H[j * h.n + i]! / 10;
        // Pente aux points de la grille, puis interpolée (par case, les parois sortaient en damier).
        const sl = new Float32Array(h.n * h.n);
        for (let j = 0; j < h.n; j++) {
          for (let i = 0; i < h.n; i++) {
            const i0 = Math.max(0, i - 1), i1 = Math.min(h.n - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(h.n - 1, j + 1);
            sl[j * h.n + i] = Math.hypot((at(i1, j) - at(i0, j)) / ((i1 - i0) * h.maille), (at(i, j1) - at(i, j0)) / ((j1 - j0) * h.maille));
          }
        }
        for (let y = 0; y < T; y++) {
          if (!(y % 128)) await this.slice();
          const gz = (y / T) * (h.n - 1), j = Math.min(h.n - 2, Math.floor(gz)), fz = gz - j;
          for (let x = 0; x < T; x++) {
            const gx = (x / T) * (h.n - 1), i = Math.min(h.n - 2, Math.floor(gx)), fx = gx - i;
            const a = at(i, j), b = at(i + 1, j), d = at(i, j + 1), e = at(i + 1, j + 1);
            const alt = (a + (b - a) * fx) * (1 - fz) + (d + (e - d) * fx) * fz;
            if (alt <= line - 150) continue;
            const s0 = j * h.n + i, s1 = s0 + h.n;
            const slope = (sl[s0]! + (sl[s0 + 1]! - sl[s0]!) * fx) * (1 - fz) + (sl[s1]! + (sl[s1 + 1]! - sl[s1]!) * fx) * fz;
            const k = THREE.MathUtils.smoothstep(alt, line - 150, line + 300) * (1 - 0.75 * THREE.MathUtils.smoothstep(slope, 0.7, 1.3));
            const o = (y * T + x) * 4;
            // Le relief de la photo reste lisible sous la neige.
            const shade = 0.72 + 0.28 * Math.min(1, (px[o]! + px[o + 1]! + px[o + 2]!) / 330);
            px[o] = px[o]! + (228 * shade - px[o]!) * k;
            px[o + 1] = px[o + 1]! + (234 * shade - px[o + 1]!) * k;
            px[o + 2] = px[o + 2]! + (242 * shade - px[o + 2]!) * k;
          }
        }
        g2.putImageData(img, 0, 0);
        tex.image = cv as unknown as HTMLImageElement;
        tex.needsUpdate = true;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      this.mountainMat.vertexColors = false;
      this.mountainMat.map = tex;
      // 0.30.3 : la photo (≈ 13 m par pixel) sortait floue. Netteté renforcée, grain de forêt là où
      // la photo est verte, stries et cassures là où elle est rocheuse ; le grain s'efface au loin
      // (sinon il scintille). Aucune texture de plus.
      this.mountainMat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vMnt;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMnt = (modelMatrix * vec4(position, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
varying vec3 vMnt;
float mh(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float mn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mh(i), mh(i + vec2(1.0, 0.0)), f.x), mix(mh(i + vec2(0.0, 1.0)), mh(i + vec2(1.0, 1.0)), f.x), f.y); }`)
          .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 soft = texture2D(map, vMapUv, 2.0).rgb;
  vec3 c = clamp(diffuseColor.rgb + (diffuseColor.rgb - soft * diffuse) * 0.7, 0.0, 1.0);
  float d = distance(vMnt, cameraPosition);
  float green = smoothstep(0.0, 0.03, c.g - max(c.r, c.b * 0.9));
  float near = 1.0 - smoothstep(1800.0, 4500.0, d);
  float mid = 1.0 - smoothstep(5000.0, 12000.0, d);
  vec2 q = vMnt.xz + vMnt.y * vec2(0.7, 0.4);
  float forest = (mn(q / 11.0) - 0.5) * 0.7 * near + (mn(q / 34.0) - 0.5) * 0.45 * mid;
  float rock = (mn(vec2((vMnt.x + vMnt.z) / 17.0, vMnt.y / 95.0)) - 0.5) * 0.45 * mid
    + (mn(vec2((vMnt.x - vMnt.z) / 60.0, vMnt.y / 14.0)) - 0.5) * 0.3 * mid + (mn(q / 8.0) - 0.5) * 0.25 * near;
  float lum = dot(c, vec3(0.3, 0.6, 0.1));
  // La neige reste claire et lisse.
  float k = 1.0 - smoothstep(0.55, 0.75, lum);
  diffuseColor.rgb = c * (1.0 + mix(rock, forest, green) * k);
}`);
      };
      this.mountainMat.customProgramCacheKey = () => 'mnt-detail1';
      this.mountainMat.needsUpdate = true;
      const v = new THREE.Vector3();
      for (const t of tiles) {
        if (!t.length) continue;
        const tg = new THREE.BufferGeometry();
        for (const name of ['position', 'uv']) tg.setAttribute(name, g.getAttribute(name));
        tg.setIndex(t);
        const box = new THREE.Box3();
        for (const k of t) box.expandByPoint(v.fromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute, k));
        tg.boundingBox = box;
        tg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        const tile = new THREE.Mesh(tg, this.mountainMat);
        tile.name = 'horizon';
        this.scene.add(tile);
      }
    } else {
      // Relief détaillé (crêtes, ravines), forêts en bas, roche puis neige sur les plus hauts
      // sommets, et ombrage selon le soleil : plus de silhouette blanche toute plate.
      const segs = 420;
      // 12 anneaux de 325 m (0.13.22 : 6 de 650 m, sommets en triangles pointus).
      const rings = 12;
      const mpos: number[] = [];
      const midx: number[] = [];
      const hgts: number[] = [];
      const haze = new THREE.Color(0x9fb2c8);
      const forestC = new THREE.Color(0x35503a);
      const meadow = new THREE.Color(0x667a48);
      const rock = new THREE.Color(0x7a746a);
      const snow = new THREE.Color(0xf1f4f7);
      const R = Math.max(sizeX, sizeZ) / 2 + 2600;
      // 0.22.39 : neige des montagnes de l'horizon selon la saison (toujours au-dessus de 1 500 avant :
      // grands aplats blancs l'été, visibles surtout en basse où les collines proches manquent).
      const snowLine = this.season === 'hiver' ? 1000 : this.season === 'printemps' ? 1500 : this.season === 'automne' ? 1750 : 2050;
      // Pays plat (Graves, île de Ré…) : pas de montagnes inventées, une ligne de bois à l'horizon.
      let flat = false;
      // Pays de collines (Dordogne, Loire…) : collines douces boisées, ni pics, ni roche, ni neige
      // (0.13.26 : des pics alpins apparaissaient derrière les collines du Périgord).
      let hills = false;
      let span = 0;
      if (c.real) {
        let lo = Infinity;
        let hi = -Infinity;
        await this.slice();
        for (const h of c.real.heights) {
          if (h < lo) lo = h;
          if (h > hi) hi = h;
        }
        span = (hi - lo) / 10;
        flat = span < 160;
        hills = !flat && span < 900;
      }
      await this.slice();
      for (let r = 0; r <= rings; r++) {
        await this.slice();
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const rad = R + r * 325;
          // Bruits indexés sur la profondeur (et non sur le numéro d'anneau) : profils continus.
          const rr = (r / rings) * 6;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          // 0.22.6 : crête qui varie aussi avec la profondeur (indexée sur l'angle seul, chaque sommet
          // était un coin rayonnant, vu de face comme une pyramide pâle isolée) ; pics adoucis.
          const ridge = fbm(ca * 6 + 50 + rr * 0.3, sa * 6 + 50 - rr * 0.22, 4);
          // Détail : crêtes et ravines (bruit plus fin, différent pour chaque anneau).
          const fine = fbm(ca * 40 + rr * 0.9, sa * 40 - rr * 0.6, 4);
          const crest = 1 - Math.abs(fbm(ca * 18 + rr * 0.35 + 9, sa * 18 - rr * 0.45, 3) * 2 - 1);
          const hmax = city ? 25 + ridge * 90 : flat ? 12 + ridge * 45 : hills ? 40 + ridge * (60 + span * 0.55) : 250 + ridge * (0.35 + 0.65 * ridge) * 1900;
          const prof = r === 0 ? 0 : r === rings ? 0.3 : Math.sin((r / rings) * Math.PI * 0.92);
          const det = city || flat ? 1 : hills ? 0.85 + fine * 0.3 : 0.7 + fine * 0.35 + crest * crest * 0.35;
          const hgt = hmax * prof * det + (r === 0 ? -30 : 0);
          hgts.push(hgt);
          mpos.push(cx + ca * rad, hgt, cz + sa * rad);
        }
      }
      await this.slice();
      for (let r = 0; r < rings; r++) {
        await this.slice();
        for (let s = 0; s < segs; s++) {
          const a = r * (segs + 1) + s;
          const b = a + segs + 1;
          midx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.Float32BufferAttribute(mpos, 3));
      mg.setIndex(midx);
      mg.computeVertexNormals();
      const nrm = mg.getAttribute('normal');
      const mcol: number[] = [];
      const sd = this.sunDir.clone().normalize();
      const nv = new THREE.Vector3();
      await this.slice();
      for (let k = 0; k < hgts.length; k++) {
        const r = Math.floor(k / (segs + 1));
        const hgt = hgts[k];
        nv.set(nrm.getX(k), nrm.getY(k), nrm.getZ(k));
        // Faces tournées vers l'intérieur (vers le cycliste) : la normale calculée peut pointer dehors.
        const steep = 1 - Math.abs(nv.y);
        const n = fbm(k * 0.37, r * 2.3, 2);
        let base: THREE.Color;
        if (city) base = meadow;
        else if (flat) base = forestC;
        else if (hills) base = n > 0.55 && steep < 0.5 ? meadow : forestC;
        else if (hgt > snowLine + n * 500 && steep < 0.75) base = snow;
        else if (hgt > 700 + n * 300 || steep > 0.8) base = rock;
        else if (hgt > 350 + n * 200) base = meadow;
        else base = forestC;
        const light = 0.6 + 0.7 * Math.max(0, Math.abs(nv.dot(sd)));
        col.copy(base).multiplyScalar(Math.min(1.25, light));
        const k2 = 0.28 + (r / rings) * 0.45;
        col.lerp(haze, k2);
        mcol.push(col.r, col.g, col.b);
      }
      mg.setAttribute('color', new THREE.Float32BufferAttribute(mcol, 3));
      const mountains = new THREE.Mesh(mg, this.mountainMat);
      this.scene.add(mountains);
    }

    // ---------------- végétation par tronçons (seuls les tronçons visibles sont dessinés)
    await step(48, 'Plantation des forêts');
    this.vegMeshes = [];
    this.farMeshes = [];
    this.grassMeshes = [];
    const vegMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // Écorce photo (Poly Haven, CC0) sur les fûts et les branches seulement (u >= 0).
    const barkTex = await photoTexture('ecorce', 512, 188);
    // Cœurs de feuillage des feuillus (u = -2) : teinte de la saison, comme les cartes de feuilles.
    vegMat.onBeforeCompile = (sh) => {
      sh.uniforms.uBark = { value: barkTex };
      sh.uniforms.uLeafTint = this.leafTint;
      sh.uniforms.uBloom = this.bloom;
      sh.uniforms.uBare = this.bare;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBarkUv;\nvarying float vTreeH;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vBarkUv = uv;
          #ifdef USE_INSTANCING
            vTreeH = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          #else
            vTreeH = 0.5;
          #endif`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uBark;\nuniform vec3 uLeafTint;\nuniform float uBloom;\nuniform float uBare;\nvarying vec2 vBarkUv;\nvarying float vTreeH;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          ${barkTex ? 'vec2 bkDx = dFdx(vBarkUv), bkDy = dFdy(vBarkUv);\n          if (vBarkUv.x > -0.5) diffuseColor.rgb *= textureGrad(uBark, vBarkUv, bkDx, bkDy).rgb * 2.0;' : ''}
          // Écorce plus ou moins grise, rousse ou sombre d'un arbre à l'autre (0.8.13).
          if (vBarkUv.x > -0.5) {
            float bH = fract(vTreeH * 7.31);
            diffuseColor.rgb *= mix(vec3(0.78, 0.8, 0.84), vec3(1.18, 0.98, 0.82), bH) * (0.8 + 0.4 * fract(vTreeH * 3.17));
          }
          if (vBarkUv.x < -1.5) {
            diffuseColor.rgb *= max(vec3(0.0), mix(vec3(1.0), uLeafTint, 0.5 + 0.8 * vTreeH));
            float lu = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.48) * clamp(lu * 4.0, 0.45, 1.0), uBloom * step(0.875, vTreeH) * 0.8);
            // Hiver (0.8.41) : de près, pas de cœur plein (le peuplier faisait un « menhir » gris lisse),
            // la ramure en cartes et les branches suffisent ; de loin, masse de ramure sombre.
            #ifdef RB_NEAR
            if (uBare > 0.5) discard;
            #else
            if (uBare > 0.5) diffuseColor.rgb = mix(vec3(0.17, 0.14, 0.12), vec3(0.24, 0.18, 0.13), vTreeH) * clamp(lu * 5.0, 0.6, 1.2);
            #endif
          }`,
        );
    };
    vegMat.customProgramCacheKey = () => `veg-season4-${barkTex ? 1 : 0}`;
    const leafMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTexture(), alphaTest: 0.45 });
    this.leafMats.push(leafMat);
    windSway(leafMat, this.wind, 0.012, 1.5);
    {
      // Saison : teinte du feuillage variable d'un arbre à l'autre (automne : verts, jaunes, roux).
      const sway = leafMat.onBeforeCompile.bind(leafMat);
      leafMat.onBeforeCompile = (sh, r) => {
        sway(sh, r);
        sh.uniforms.uLeafTint = this.leafTint;
        sh.uniforms.uBloom = this.bloom;
        sh.uniforms.uBare = this.bare;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vTreeH;\nattribute float aSp;\nvarying float vSp;\nvarying vec3 vLfW;\nvarying vec3 vLfTone;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vSp = aSp;
            #ifdef USE_INSTANCING
              vLfW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
            #else
              vLfW = (modelMatrix * vec4(transformed, 1.0)).xyz;
            #endif
            #ifdef USE_INSTANCING
              vTreeH = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
            #else
              vTreeH = 0.5;
            #endif
            // Bouquets (0.13.9) : nuance par cellule de 60 cm, tirée aux sommets depuis 0.22.37 (un
            // hachage par sommet au lieu d'un par pixel ; fondu d'une carte à l'autre).
            {
              float lfC = fract(sin(dot(floor(vLfW * 1.65), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
              vLfTone = (0.84 + 0.3 * lfC) * mix(vec3(1.07, 1.05, 0.86), vec3(0.93, 0.99, 1.07), fract(lfC * 7.31));
            }`,
          );
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uLeafTint;\nuniform float uBloom;\nuniform float uBare;\nvarying float vTreeH;\nvarying float vSp;\nvarying vec3 vLfW;\nvarying vec3 vLfTone;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            // 0.22.5 : découpe avant tout calcul (la plupart des pixels d'une carte sont vides).
            #ifdef USE_ALPHATEST
            if (diffuseColor.a < alphaTest) discard;
            #endif
            // Automne (uLeafTint.r > 1,5) : chaque essence a ses couleurs (chêne roux, peuplier or).
            float autumn = step(1.5, uLeafTint.r);
            vec3 tint = uLeafTint;
            if (vSp > 2.5) tint = vec3(1.0); // persistants (cyprès, buissons) : verts toute l'année
            else if (vSp > 1.5) tint = mix(uLeafTint, vec3(1.8, 1.5, 0.38), autumn);
            else if (vSp > 0.5) tint = mix(uLeafTint, mix(vec3(1.55, 0.92, 0.4), vec3(1.25, 1.05, 0.55), vTreeH), autumn);
            diffuseColor.rgb *= max(vec3(0.0), mix(vec3(1.0), autumn > 0.5 ? vec3(1.0) : tint, 0.5 + 0.8 * vTreeH));
            // 0.22.34 : automne recoloré d'après la clarté (multiplier un vert saturé restait vert-olive) :
            // un quart des arbres encore verts, puis jaune, orange, roux ; chêne roux, peuplier or.
            if (autumn > 0.5 && vSp < 2.5) {
              float lw = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
              vec3 ac = vTreeH < 0.25 ? diffuseColor.rgb * vec3(1.25, 1.05, 0.7) / max(lw * 2.4, 1e-3)
                : vTreeH < 0.55 ? vec3(1.0, 0.78, 0.16) : vTreeH < 0.8 ? vec3(1.0, 0.48, 0.1) : vec3(0.78, 0.27, 0.08);
              if (vSp > 1.5) ac = vec3(1.0, 0.82, 0.2);
              else if (vSp > 0.5) ac = mix(vec3(0.72, 0.38, 0.13), vec3(0.85, 0.55, 0.2), vTreeH);
              float cell = fract(sin(dot(floor(vLfW * 0.9), vec3(7.13, 157.1, 113.7))) * 43758.5);
              diffuseColor.rgb = mix(diffuseColor.rgb, ac * lw * 3.1, 0.8 + 0.2 * cell);
            }
            // Bouquets de feuilles (0.13.9) : clarté et teinte par cellule de 60 cm (jeunes pousses
            // jaune-vert, feuilles anciennes bleu-vert), le houppier n'est plus d'un seul vert.
            diffuseColor.rgb *= vLfTone;
            // Printemps : un arbre sur huit en fleurs (blanc rosé), ombré d'après le feuillage.
            float bl = uBloom * step(0.875, vTreeH);
            float lu = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.48) * clamp(lu * 4.0, 0.45, 1.0), bl * 0.8);
            // Hiver : chênes aux feuilles sèches rousses (marcescentes) ; autres feuillus réduits à
            // une ramure fine gris-brun (seuil plus haut : seules les tiges et le cœur des rameaux).
            if (uBare > 0.5 && vSp < 2.5) {
              float lw = clamp(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) * 3.4, 0.4, 1.15);
              bool oak = vSp > 0.5 && vSp < 1.5;
              diffuseColor.rgb = (oak ? mix(vec3(0.27, 0.19, 0.13), vec3(0.36, 0.26, 0.18), vTreeH) : mix(vec3(0.21, 0.18, 0.16), vec3(0.31, 0.27, 0.23), vTreeH)) * lw;
              // 0.13.26 : relief de la ramure (rameaux plus sombres vers l'intérieur, par paquets de 70 cm),
              // la ramure sortait en cartes plates gris uni, surtout en qualité basse (sans ombres).
              vec3 rmC = floor(vLfW / 0.7);
              diffuseColor.rgb *= 0.72 + 0.45 * fract(sin(dot(rmC, vec3(12.99, 78.23, 37.71))) * 43758.55);
              // 0.23.104 : houppiers encore pleins (un air d'automne en plein hiver) : paquets de 45 cm
              // retirés (six sur dix, un sur deux pour les chênes) pour laisser voir les branches.
              float gap = fract(sin(dot(floor(vLfW * 2.2), vec3(17.31, 41.77, 89.13))) * 24634.6345);
              if (!oak && (diffuseColor.a < 0.8 || gap < 0.62)) discard;
              if (oak && (diffuseColor.a < 0.62 || gap < 0.45)) discard;
            }`,
          )
          // Translucidité (0.7.1) : à contre-jour, le soleil traverse les feuilles (vert-jaune), plus
          // fort au bord des houppiers ; atténuée dans l'ombre portée (lumière directe reçue).
          .replace(
            '#include <opaque_fragment>',
            `#if NUM_DIR_LIGHTS > 0
            {
              vec3 lfV = normalize(vViewPosition);
              float lfBack = pow(max(0.0, dot(-lfV, directionalLights[0].direction)), 3.0);
              float lfRim = 1.0 - abs(dot(normalize(normal), lfV));
              float lfLit = clamp(dot(reflectedLight.directDiffuse, vec3(0.333)) / max(1e-3, dot(diffuseColor.rgb * directionalLights[0].color, vec3(0.333))) * 1.6, 0.25, 1.0);
              outgoingLight += diffuseColor.rgb * vec3(1.05, 1.15, 0.45) * directionalLights[0].color * lfBack * (0.25 + 0.45 * lfRim) * lfLit;
              // Reflet cireux des feuilles au soleil (0.13.9).
              vec3 lfH = normalize(directionalLights[0].direction - lfV);
              float lfSp = pow(max(0.0, dot(normalize(normal), lfH)), 14.0);
              outgoingLight += directionalLights[0].color * vec3(0.85, 0.95, 0.75) * lfSp * 0.07 * lfLit * (uBare > 0.5 ? 0.3 : 1.0);
            }
            #endif
            #include <opaque_fragment>`,
          );
      };
      leafMat.customProgramCacheKey = () => 'leaf-season10';
    }
    const needleTex = needleTexture();
    const needleMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: needleTex, alphaTest: 0.4 });
    windSway(needleMat, this.wind, 0.008, 2);
    // Neige sur les branches des sapins au-dessus de la limite (0.13.27).
    addSnow(needleMat, 0.6, 0.45, 0.05);
    // Ombres découpées (sinon chaque carte projette un carré).
    // Ombres des feuilles en taches (0.8.13) : une version 8 × 8 de la carte, sinon chaque brin fait
    // un grain de 4 cm qui scintille sur les façades et la route en roulant.
    const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: shadowBlobs(leafMat.map!), alphaTest: 0.4 });
    this.leafMats.push(leafDepth);
    // 0.22.5 : une carte de feuilles sur deux dans la carte d'ombres (12 sommets par carte, deux
    // faces ; tirage par carte et par arbre). Les houppiers en ont 6 à 10 épaisseurs : l'ombre reste
    // pleine au cœur, et le remplissage de la carte d'ombres (2048², cinq fois l'écran) est divisé par
    // deux pour les feuilles, de loin le premier poste des ombres.
    // 0.22.7 : une sur quatre au-delà de 60 m de la caméra (`uEye` : dans la passe d'ombre,
    // `cameraPosition` est celle de la lumière) ; ces ombres-là sont petites à l'écran.
    const eyeU = this.eyeU;
    leafDepth.onBeforeCompile = (sh) => {
      sh.uniforms.uEye = eyeU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uEye;').replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          float lfCard = float(gl_VertexID / 12);
          float lfKeep = 0.5;
          #ifdef USE_INSTANCING
            lfCard += dot(instanceMatrix[3].xz, vec2(0.37, 0.71));
            vec3 lfP = (modelMatrix * instanceMatrix[3]).xyz;
            if (distance(lfP.xz, uEye.xz) > 60.0) lfKeep = 0.25;
          #endif
          if (fract(sin(lfCard * 12.9898) * 43758.5453) >= lfKeep) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      );
    };
    leafDepth.customProgramCacheKey = () => 'leaf-depth-half2';
    const needleDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: shadowBlobs(needleTex), alphaTest: 0.4, side: THREE.DoubleSide });
    const kinds: Kind[] = ['pin', 'feuillu', 'cypres', 'buisson', 'rocher', 'pinmar', 'chene', 'peuplier', 'feuillu2', 'platane', 'parasol', 'cedre'];
    const tone = new THREE.Color();
    const vegCells = new Map<string, Map<number, THREE.Matrix4[]>>();
    const scl2 = new THREE.Matrix4();
    // Essences selon la région (0.7.0) : pins maritimes et chênes en Gironde, pins et chênes verts
    // au sud-est, feuillus mêlés ailleurs ; sapins seulement en montagne, d'autant plus qu'on monte.
    // 0.8.47 : Graves, Saint-Émilion et Médoc : bois de chênes mêlés de grands pins maritimes (photos de
    // l'utilisateur) ; la forêt landaise (surtout des pins) reste aux parcours du bassin et du littoral.
    // 0.11.0 : mélanges par région dans regions.ts (Graves, Landes, Pays basque, Provence, Côte d'Azur,
    // Camargue, Charente, Alpes, Alsace, Val de Loire, Périgord, tempéré).
    const look = regionOf(c.real?.id, c.real?.style);
    const region = look.id;
    const mountain = (c.maxY - c.minY) / c.vis > 450;
    const alpine = (y: number) => (mountain ? Math.min(1, Math.max(0, (y - c.minY) / Math.max(1, c.maxY - c.minY) - 0.15) * 1.6) : 0);
    const forestKind = (y: number, r: number): Kind => {
      if (r < alpine(y) * 0.9) return 'pin';
      return pickWeighted(look.forest, rnd());
    };
    // En haute montagne (0.27.0), les arbres isolés sont des résineux (pas de peupliers d'alignement).
    const lonelyKind = (): Kind => (high ? 'pin' : pickWeighted(look.lonely, rnd()));
    leafCards = q.name === 'ultra' ? 1.35 : 0.75;
    const geos = Object.fromEntries(kinds.map((k, i) => [k, cachedObject(k, 10 + i)])) as Record<Kind, ObjectGeo>;
    // 0.18.6 (capture iPad : « toujours les mêmes arbres ») : plusieurs formes par essence (autre tirage
    // des branches et des masses), choisies d'après la position ; 3 pour les platanes d'alignement.
    const VARIANTS: Partial<Record<Kind, number>> = { platane: 3, feuillu: 2, feuillu2: 2, chene: 2, peuplier: 2, pinmar: 2, parasol: 2, cedre: 2, pin: 2 };
    const geoOf = (k: Kind, v: number): ObjectGeo => (v === 0 ? geos[k] : cachedObject(k, 10 + kinds.indexOf(k) + 101 * v));
    // Silhouettes simples des arbres détaillés lointains (0.8.12) : même matériau que les troncs,
    // instances à moins de `lodNear` repliées hors de l'écran (les arbres détaillés y sont).
    const lodNear = { value: q.name === 'basse' ? 160 : q.name === 'moyenne' ? 190 : q.name === 'ultra' ? 340 : 205 };
    this.lodNear = lodNear.value;
    // Chaque arbre n'a qu'une version à l'écran (0.8.13) : les détaillés sont repliés au-delà de
    // `lodNear`, les silhouettes en deçà (avant, les deux se superposaient entre 200 et 300 m).
    const lodCull = (mat: THREE.Material, keepNear: boolean, base: THREE.Material = mat) => {
      const prev = base.onBeforeCompile.bind(base);
      const key = base.customProgramCacheKey.bind(base);
      mat.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        sh.uniforms.uLodNear = lodNear;
        if (keepNear) sh.fragmentShader = '#define RB_NEAR\n' + sh.fragmentShader;
        // Silhouettes lointaines (0.13.26) : fondues vers la teinte de la canopée au loin, pour que les
        // versants ne soient plus semés de « pois » (surtout l'hiver, feuillus nus gris-brun).
        else
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <alphamap_fragment>',
            '#include <alphamap_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.068, 0.038), smoothstep(220.0, 750.0, length(vViewPosition)) * 0.6);',
          );
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uLodNear;').replace(
          /}\s*$/,
          `#ifdef USE_INSTANCING
            if (distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition) ${keepNear ? '>' : '<'} uLodNear) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          #endif
          }`,
        );
      };
      mat.customProgramCacheKey = () => `${key()}-lod${keepNear ? 'n' : 'f'}`;
    };
    const lodMat = vegMat.clone();
    lodCull(lodMat, false, vegMat);
    // Masses uniques des forêts lointaines : même fondu vers la canopée que les silhouettes.
    const farMat = vegMat.clone();
    {
      const prev = vegMat.onBeforeCompile.bind(vegMat);
      const key = vegMat.customProgramCacheKey.bind(vegMat);
      farMat.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <alphamap_fragment>',
          '#include <alphamap_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.068, 0.038), smoothstep(220.0, 750.0, length(vViewPosition)) * 0.6);',
        );
      };
      farMat.customProgramCacheKey = () => `${key()}-farfade`;
    }
    const vegNear = vegMat.clone();
    lodCull(vegNear, true, vegMat);
    lodCull(leafMat, true);
    lodCull(needleMat, true);
    // Neige sur les silhouettes et les cœurs (sapins lointains blancs en haut, 0.13.27).
    addSnow(lodMat, 0.35, 0.4);
    addSnow(farMat, 0.35, 0.4);
    addSnow(vegNear, 0.7, 0.35);
    // Arbres lointains en images (0.18.8) : une planche par monde, repeinte au changement de saison.
    const IMP_KINDS = kinds.filter((k) => SIMPLE_OF[k] >= 0);
    const impOf = (k: Kind) => Math.max(0, IMP_KINDS.indexOf(k));
    this.impAtlas?.dispose();
    this.impAtlas = bakeImpostors(this.renderer, IMP_KINDS.map((k) => geos[k]), { solid: vegMat, leaves: leafMat, needles: needleMat }, q.name === 'basse' ? 64 : 128, true);
    if (!this.background) this.impAtlas.warm();
    const impGeo = impostorGeometry();
    const impNear = impostorMaterial(this.impAtlas, lodNear, 'near');
    const impFar = impostorMaterial(this.impAtlas, null, 'far');
    const impMesh = (list: { mt: THREE.Matrix4; k: Kind }[], mat: THREE.Material, name: string) => {
      const g = impGeo.clone();
      g.setAttribute('aImp', new THREE.InstancedBufferAttribute(new Float32Array(list.map((e) => impOf(e.k))), 1));
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((e, j) => {
        mesh.setMatrixAt(j, e.mt);
        mesh.setColorAt(j, treeTone(e.mt, tone));
      });
      mesh.computeBoundingSphere();
      // La sphère du rectangle unité ne couvre pas l'arbre : marge de la plus grande essence.
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 30;
      mesh.userData.imp = true;
      mesh.name = name;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    };
    const rnd = mulberry32(42);
    const tilt = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    const chunkLen = 300; // échantillons (≈ 600 m)
    const m = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const p = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const treeBudget = q.trees;
    // Densité de la boucle de 11 km d'origine (≈ 19 tronçons), quelle que soit la longueur : les
    // tronçons lointains sont masqués (`vegMeshes`), le coût par image ne dépend pas de la longueur.
    const perChunk = Math.ceil(treeBudget / Math.min(19, Math.ceil(n / chunkLen)));
    let placedTotal = 0;
    // LiDAR HD (0.8.43) : arbres réels (position, hauteur, houppier) jusqu'à LIDAR_R de la route,
    // rangés par tronçon ; au-delà, plantation tirée au hasard comme avant. Pas de lisières ni de
    // haies inventées là où le relevé existe.
    const LIDAR_R = c.real?.lidarR ?? 165;
    // Forêt éclaircie (0.13.21, demandé) : au-delà de FOREST_KEEP m de la route, un arbre de forêt
    // sur deux seulement (le sol de forêt et les silhouettes lointaines gardent l'effet de masse).
    const FOREST_KEEP = 25;
    const FOREST_THIN = 0.5;
    const churches = (c.real?.reperes ?? []).filter((r) => r[0] === 'eglise').map((r) => [r[2], r[3]] as [number, number]);
    // 0.8.50 : pas d'« arbre » LiDAR sur les châteaux d'eau (le fût, hors bâtiments, était pris pour un arbre).
    const towers = (c.real?.reperes ?? []).filter((r) => r[0] === 'eau') as [string, number, number, number, number][];
    const lt0 = !city && c.real?.trees?.length ? c.real.trees : null;
    const lt = lt0 && towers.length
      ? lt0.filter((_, k, arr) => {
          const t = k - (k % 4);
          return !towers.some(([, x, z, r]) => Math.hypot(arr[t] - x, arr[t + 1] - z) < r + 3);
        })
      : lt0;
    const lidarBy = new Map<number, number[]>();
    const lidarD = lt ? new Float32Array(lt.length / 4) : null;
    if (lt && lidarD) {
      await this.slice();
      for (let k = 0; k < lt.length / 4; k++) {
        const nr = road(lt[k * 4], lt[k * 4 + 1]);
        lidarD[k] = nr.d;
        if (nr.d < ROAD_WIDTH / 2 + 1.5 || c.bridge[nr.i] === 1) continue;
        const ck = Math.floor(nr.i / chunkLen);
        let l = lidarBy.get(ck);
        if (!l) lidarBy.set(ck, (l = []));
        l.push(k);
      }
    }
    // Taille de chaque modèle (hauteur, rayon du feuillage) pour le mettre à l'échelle mesurée.
    const dims = Object.fromEntries(
      kinds.map((k) => {
        const g = geos[k].leaves ?? geos[k].needles ?? geos[k].solid;
        g.computeBoundingBox();
        geos[k].solid.computeBoundingBox();
        const b = g.boundingBox!;
        const top = Math.max(b.max.y, geos[k].solid.boundingBox!.max.y);
        return [k, { h: top, r: Math.max(0.5, Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)) }];
      }),
    ) as Record<Kind, { h: number; r: number }>;
    await this.slice();
    // 0.22.0 : silhouettes lointaines regroupées par trois tronçons (≈ 1,8 km) : 2 triangles par
    // arbre, l'appel de dessin coûtait plus que les triangles.
    let simpleAcc: { mt: THREE.Matrix4; k: Kind }[] = [];
    for (let start = 0; start < n; start += chunkLen) {
      const lists = Object.fromEntries(kinds.map((k) => [k, [] as THREE.Matrix4[]])) as Record<Kind, THREE.Matrix4[]>;
      let guard = 0;
      let placed = 0;
      if (lt && lidarD) {
        const ids = lidarBy.get(start / chunkLen) ?? [];
        // Les plus proches de la route d'abord ; au-delà du budget, les plus lointains sont omis.
        ids.sort((a, b) => lidarD[a] - lidarD[b]);
        const cap = Math.min(ids.length, Math.ceil(perChunk * 1.5));
        await this.slice();
        for (let q = 0; q < cap; q++) {
          const k = ids[q];
          const x = lt[k * 4];
          const z = lt[k * 4 + 1];
          const h = lt[k * 4 + 2];
          const cr = lt[k * 4 + 3];
          if (c.surface(x, z) === 'eau' || onStreet(x, z) || (lidarD[k] < 14 && nearParked(x, z, Math.min(2, cr * 0.4)))) continue;
          if (lidarD[k] > FOREST_KEEP && hash01(k * 7.31 + 0.5) < FOREST_THIN && h >= 3.2 && isForest(x, z)) continue;
          const near = road(x, z);
          // Près des arches : pas de couronne dans les barrières (capture : sapin à travers).
          if (nearLine(near.i, 70) && near.d < halfW[near.i] + 3 + cr) continue;
          const g0 = groundAt(x, z, near);
          let kind: Kind;
          if (h < 3.2) kind = 'buisson';
          else if (isForest(x, z)) {
            kind = (region === 'landes' && h > 14 && rnd() < 0.8) || (region === 'graves' && h > 16 && rnd() < 0.35) ? 'pinmar' : forestKind(g0, rnd());
            if (look.farConKind === 'pinmar' && region !== 'landes' && region !== 'graves' && h > 15 && rnd() < look.farConifer * 0.5) kind = 'pinmar';
            if (kind === 'buisson') kind = 'chene';
          } else kind = h > 11 && cr < h * 0.2 ? look.slender : lonelyKind();
          // 0.8.53 : jardins et bourgs de Gironde : pins parasols (houppier large pour leur hauteur)
          // et cèdres (grands, houppier moyen), d'après les photos de l'utilisateur.
          if (!isForest(x, z) && look.gardenPines && h > 8) {
            if (cr > h * 0.34 && rnd() < 0.3) kind = 'parasol';
            else if (h > 13 && cr > h * 0.18 && cr < h * 0.32 && rnd() < 0.35) kind = 'cedre';
          }
          const dm = dims[kind];
          const sy = Math.max(0.3, Math.min(2.4, h / dm.h));
          let sxz = Math.max(0.4, Math.min(2.2, sy * 1.8, cr / dm.r));
          // 0.22.5 : branches basses (sapin, cèdre, cyprès, buisson) jamais au-dessus de la chaussée
          // (capture gravel de l'Aigoual : sapin à hauteur du cycliste).
          if (kind === 'pin' || kind === 'cedre' || kind === 'cypres' || kind === 'buisson') {
            const room = near.d - halfW[near.i] - 0.6;
            if (room < dm.r * sxz) {
              if (room < dm.r * 0.4) continue;
              sxz = room / dm.r;
            }
          }
          let y = g0;
          for (const [ox, oz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) y = Math.min(y, groundAt(x + ox, z + oz));
          quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
          if (kind !== 'buisson') {
            const a = rnd() * Math.PI * 2;
            quat.premultiply(tilt.setFromAxisAngle(axis.set(Math.cos(a), 0, Math.sin(a)), (rnd() - 0.5) * 0.08));
          }
          lists[kind].push(m.compose(p.set(x, y - (kind === 'buisson' ? 0.3 : 0.25), z), quat, scl.set(sxz, sy, sxz)).clone());
          placed++;
        }
      }
      const randomBudget = lt ? placed + Math.ceil(perChunk * (LIDAR_R < 100 ? 0.6 : 0.35)) : perChunk;
      await this.slice();
      while (placed < randomBudget && guard++ < perChunk * 12) {
        const i = start + Math.floor(rnd() * Math.min(chunkLen, n - start));
        c.at(i * c.ds, this.pt);
        const side = rnd() < 0.5 ? -1 : 1;
        const off = ROAD_WIDTH / 2 + 7 + Math.pow(rnd(), 1.6) * 230;
        if (lt && off < LIDAR_R) continue;
        const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5) * 8;
        const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5) * 8;
        const near = road(x, z);
        if (near.d < ROAD_WIDTH / 2 + 6) continue;
        const sf = c.surface(x, z);
        if (sf === 'eau' || sf === 'bati' || sf === 'vigne' || c.bridge[near.i] === 1 || onStreet(x, z)) continue;
        const inForest = isForest(x, z);
        if (city && !inForest) continue; // en ville : arbres des parcs et des alignements seulement
        if (city) {
          // Platanes et tilleuls, quelques massifs.
          lists[rnd() < 0.8 ? (rnd() < 0.5 ? 'feuillu' : 'feuillu2') : 'buisson'].push(m.compose(p.set(x, groundAt(x, z, near) - 0.25, z), quat.setFromAxisAngle(yAxis, rnd() * 6.28), scl.setScalar(0.9 + rnd() * 0.5)).clone());
          placed++;
          continue;
        }
        // Forêt éclaircie : la place est comptée, sans arbre (sinon le budget serait rempli ailleurs).
        if (inForest && near.d > FOREST_KEEP && rnd() < FOREST_THIN) {
          placed++;
          continue;
        }
        let kind: Kind;
        if (inForest) kind = forestKind(groundAt(x, z, near), rnd());
        else {
          // Hors forêt : haies, arbres isolés et alignements, plus serrés près de la route.
          const hedge = valueNoise(x / 40, z / 40) > 0.68;
          const r = rnd();
          if (hedge && r < 0.75) kind = r < 0.38 ? lonelyKind() : 'buisson';
          else if (r < 0.08) kind = lonelyKind();
          else if (r < 0.09 && look.cypress) kind = 'cypres';
          else if (r < 0.1 && near.d < 40) kind = 'rocher';
          else continue;
        }
        const s = kind === 'rocher' ? 0.4 + rnd() * 1.1 : kind === 'buisson' ? 0.7 + rnd() * 0.8 : 0.75 + rnd() * 0.65;
        // Posé au point le plus bas de son emprise (en pente, rien ne flotte côté aval).
        const fr = kind === 'buisson' || kind === 'rocher' ? 1.1 * s : 0.5;
        let y = groundAt(x, z, near);
        await this.slice();
        for (const [ox, oz] of [[fr, 0], [-fr, 0], [0, fr], [0, -fr]]) y = Math.min(y, groundAt(x + ox, z + oz));
        y -= kind === 'buisson' ? 0.3 : 0.25;
        quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
        const tree = kind !== 'buisson' && kind !== 'rocher';
        if (tree) {
          // Variété (0.8.13) : port un peu penché, hauteur et largeur tirées à part (forêt moins « en peigne »).
          const a = rnd() * Math.PI * 2;
          quat.premultiply(tilt.setFromAxisAngle(axis.set(Math.cos(a), 0, Math.sin(a)), (rnd() - 0.5) * 0.12));
          const wd = s * (0.82 + rnd() * 0.36);
          lists[kind].push(m.compose(p.set(x, y, z), quat, scl.set(wd, s * (0.78 + rnd() * 0.5), wd)).clone());
        } else lists[kind].push(m.compose(p.set(x, y, z), quat, scl.set(s, s * (0.85 + rnd() * 0.3), s)).clone());
        placed++;
        // Sous-bois : un buisson bas près d'un arbre de forêt sur cinq.
        if (inForest && tree && rnd() < 0.2) {
          const bx = x + (rnd() - 0.5) * 6;
          const bz = z + (rnd() - 0.5) * 6;
          const bs = 0.45 + rnd() * 0.45;
          quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
          lists.buisson.push(m.compose(p.set(bx, groundAt(bx, bz) - 0.3, bz), quat, scl.set(bs, bs * (0.7 + rnd() * 0.3), bs)).clone());
        }
      }
      // Lisières : le long de la route, là où commence la forêt, une rangée serrée d'arbres
      // (sapins et feuillus), quelques buissons devant, puis un sous-bois plus clairsemé.
      if (!city && !lt) {
        let edge = 0;
        const edgeMax = Math.ceil(perChunk * 1.2);
        await this.slice();
        for (let i = start; i < Math.min(n, start + chunkLen) && edge < edgeMax; i += 2) {
          c.at(i * c.ds, this.pt);
          for (const side of [-1, 1]) {
            for (let off = 12; off < 75 && edge < edgeMax; off += 4 + rnd() * 3) {
              const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5) * 3;
              const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5) * 3;
              if (!isForest(x, z) || onStreet(x, z)) continue;
              const near = road(x, z);
              if (near.d < ROAD_WIDTH / 2 + 7 || c.bridge[near.i] === 1) continue;
              // Au bord (le point 6 m plus près de la route n'est pas en forêt) : rangée dense.
              const bx = c.x[i] - this.pt.dz * (off - 6) * side;
              const bz = c.z[i] + this.pt.dx * (off - 6) * side;
              const border = !isForest(bx, bz);
              if (rnd() > (border ? 0.88 : 0.3)) continue;
              const kind: Kind = border && rnd() < 0.25 ? 'buisson' : forestKind(groundAt(x, z, near), rnd());
              const sc = kind === 'buisson' ? 0.8 + rnd() * 0.7 : 0.85 + rnd() * 0.6;
              let y = groundAt(x, z, near);
              for (const [ox, oz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) y = Math.min(y, groundAt(x + ox, z + oz));
              quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
              lists[kind].push(m.compose(p.set(x, y - 0.25, z), quat, scl.set(sc, sc * (0.85 + rnd() * 0.3), sc)).clone());
              edge++;
            }
          }
          i += Math.floor(rnd() * 3);
        }
        placed += edge;
      }
      // Haies plantées sur une partie des talus (bocage) : buissons serrés, un arbre de temps en temps.
      if (!lt) {
        const every = Math.max(1, Math.round(3.2 / c.ds));
        await this.slice();
        for (let i = start; i < Math.min(n, start + chunkLen); i += every) {
          for (let sd = 0; sd < 2; sd++) {
            if (bankH[sd][i] < 0.9 || valueNoise((i * c.ds) / 160 + sd * 5.1, 31.7) < 0.42 || rnd() > 0.8) continue;
            const sg = sd === 0 ? -1 : 1;
            c.at(i * c.ds, this.pt);
            const w = (10.4 + (rnd() - 0.5) * 1.2) * sg;
            const x = c.x[i] - this.pt.dz * w;
            const z = c.z[i] + this.pt.dx * w;
            if (isForest(x, z) || onStreet(x, z)) continue;
            const tree = rnd() < 0.08;
            const s = tree ? 0.8 + rnd() * 0.5 : 0.75 + rnd() * 0.6;
            quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
            lists[tree ? lonelyKind() : 'buisson'].push(m.compose(p.set(x, Math.min(groundAt(x, z), lowest(x, z, 0.8 * s)) - 0.25, z), quat, scl.set(s, s * (0.8 + rnd() * 0.35), s)).clone());
            placed++;
          }
        }
      }
      // Platanes taillés en alignement dans les bourgs (0.8.51) : par séries le long du tracé, sur
      // le trottoir (un côté, parfois les deux), et toujours près des églises ; pas en lotissement.
      if (!city) {
        const step = Math.max(1, Math.round(9 / c.ds));
        const lampEvery = Math.round(28 / c.ds);
        await this.slice();
        for (let i = start - (start % step); i < Math.min(n, start + chunkLen); i += step) {
          if (i < start || town[i] < 0.5 || isLot(i) || c.bridge[i]) continue;
          const d = i * c.ds;
          const nearChurch = churches.some(([x, z]) => Math.hypot(c.x[i] - x, c.z[i] - z) < 230);
          const run = valueNoise(d / 260, 44.1);
          if (!nearChurch && run < 0.55) continue;
          if (Math.abs(((i % lampEvery) + lampEvery) % lampEvery) * c.ds < 3) continue;
          c.at(d, this.pt);
          for (const sg of run > 0.75 || nearChurch ? [-1, 1] : [valueNoise(d / 900, 7.7) > 0.5 ? 1 : -1]) {
            const off = (this.halfW[i] + 2.1) * sg;
            const x = c.x[i] - this.pt.dz * off;
            const z = c.z[i] + this.pt.dx * off;
            if (onStreet(x, z) || c.surface(x, z) === 'bati' || c.surface(x, z) === 'eau' || nearParked(x, z, 1.2)) continue;
            const s = 0.9 + rnd() * 0.25;
            quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
            lists.platane.push(m.compose(p.set(x, groundAt(x, z) - 0.2, z), quat, scl.set(s, s * (0.92 + rnd() * 0.16), s)).clone());
            placed++;
          }
        }
      } else if (haussmann(c)) {
        // Bordeaux (0.13.10) : alignements de platanes le long des quais et des cours, à 7,5 m de
        // l'axe (au-delà du trottoir), par séries ; jamais sur l'eau, un bâtiment ou une rue.
        const step = Math.max(1, Math.round(11 / c.ds));
        await this.slice();
        for (let i = start - (start % step); i < Math.min(n, start + chunkLen); i += step) {
          if (i < start || c.bridge[i] || c.bridge[(i + 6) % n] || c.bridge[(i - 6 + n) % n]) continue;
          const d = i * c.ds;
          if (valueNoise(d / 420, 12.9) < 0.32) continue;
          c.at(d, this.pt);
          for (const sg of [-1, 1]) {
            const off = 7.5 * sg;
            const x = c.x[i] - this.pt.dz * off;
            const z = c.z[i] + this.pt.dx * off;
            const x2 = c.x[i] - this.pt.dz * off * 1.6;
            const z2 = c.z[i] + this.pt.dx * off * 1.6;
            if (tramSide.get(i) === sg || (mirrorXZ && Math.hypot(x - mirrorXZ[0], z - mirrorXZ[1]) < 150) || onStreet(x, z) || c.surface(x, z) !== 'champ' || c.surface(x2, z2) === 'bati') continue;
            const s = 1 + rnd() * 0.25;
            quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
            lists.platane.push(m.compose(p.set(x, groundAt(x, z) - 0.2, z), quat, scl.set(s, s * (0.95 + rnd() * 0.2), s)).clone());
            placed++;
          }
        }
      }
      placedTotal += placed;
      // Niveaux de détail (0.8.12, iPad) : arbres détaillés par cases de 200 m, montrés seulement
      // près de la caméra (`vegCells`) ; au-delà, une silhouette simple par arbre pour tout le
      // tronçon (`lodMat` masque dans le shader celles qui sont à moins de `lodNear`).
      const simple: { mt: THREE.Matrix4; k: Kind }[] = [];
      await this.slice();
      for (const k of kinds) {
        const list = k === 'rocher' || !high ? lists[k] : lists[k].filter((mt) => mt.elements[13] < treeline);
        if (!list.length) continue;
        // 0.18.6 : silhouette propre à chaque arbre (largeurs x/z et hauteur légèrement différentes,
        // ±8 % en hauteur pour ne pas fausser les arbres mesurés par le LiDAR).
        if (k !== 'rocher') {
          for (const mt of list) {
            const e = mt.elements;
            const h1 = hash01(e[12] * 0.37 + e[14] * 1.13);
            const h2 = hash01(e[12] * 1.71 - e[14] * 0.29);
            const h3 = hash01(e[12] * 0.53 + e[14] * 0.77 + 3.1);
            mt.multiply(scl2.makeScale(0.86 + 0.28 * h1, 0.92 + 0.16 * h3, 0.86 + 0.28 * h2));
          }
        }
        if (SIMPLE_OF[k] >= 0) for (const mt of list) simple.push({ mt, k });
        // Cases communes à tout le parcours (0.8.34) : une case touchée par plusieurs tronçons
        // (lacets, retour de boucle) ne donne plus qu'un lot par essence.
        const nv = VARIANTS[k] ?? 1;
        await this.slice();
        for (const mt of list) {
          const v = nv > 1 ? Math.min(nv - 1, Math.floor(hash01(mt.elements[12] * 0.61 + mt.elements[14] * 0.43 + 7.7) * nv)) : 0;
          const vk = `${k}:${v}`;
          let cells = vegCells.get(vk);
          if (!cells) vegCells.set(vk, (cells = new Map()));
          const key = Math.floor(mt.elements[12] / LOD_CELL) * 4096 + Math.floor(mt.elements[14] / LOD_CELL);
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key)!.push(mt);
        }
      }
      for (const e of simple) simpleAcc.push(e);
      if (simpleAcc.length && ((start / chunkLen) % 3 === 2 || start + chunkLen >= n)) {
        const mesh = impMesh(simpleAcc, impNear, 'arbres-loin');
        this.scene.add(mesh);
        this.farMeshes.push(mesh);
        simpleAcc = [];
      }
      if (start % (chunkLen * 4) === 0) await step(48 + (start / n) * 20, 'Plantation des forêts');
    }
    this.treeCount = placedTotal;
    await this.slice();
    if (aoB) {
      // Sous chaque arbre détaillé : disque d'occlusion à la taille du houppier.
      const crown = new Map<Kind, number>();
      const crownOf = (k: Kind) => {
        let r = crown.get(k);
        if (r === undefined) {
          const g = geos[k].leaves ?? geos[k].needles ?? geos[k].solid;
          g?.computeBoundingBox();
          const b = g?.boundingBox;
          r = b ? Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * 0.5 : 2;
          crown.set(k, r);
        }
        return r;
      };
      for (const [vk, cells] of vegCells) {
        const k = vk.split(':')[0] as Kind;
        if (k === 'rocher') continue;
        for (const cell of cells.values()) {
          for (const mt of cell) {
            const e = mt.elements;
            const sx = Math.hypot(e[0], e[1], e[2]);
            aoB.disc(e[12], e[14], Math.min(9, crownOf(k) * sx * 1.25));
          }
        }
      }
      await this.slice();
      const aoMat = aoMaterial();
      for (const mesh of aoB.meshes(aoMat)) {
        this.scene.add(mesh);
        this.fenceMeshes.push(mesh);
      }
    }
    for (const [vk, cells] of vegCells) {
      await this.slice();
      const [k, vs] = vk.split(':') as [Kind, string];
      const g = geoOf(k, Number(vs));
      // 0.22.0 : un seul lot par essence et par partie pour tout le parcours (au lieu d'un par case
      // de 300 m) : il est rempli autour de la caméra par `compactVeg`, qui ne parcourt que les cases
      // à portée. Cap-Ferrat : ≈ 8 cases × 2 parties par essence → 1 appel par partie, au rendu et
      // à l'ombre.
      const list: THREE.Matrix4[] = [];
      const ranges: VegCell[] = [];
      for (const cell of cells.values()) {
        if (!cell.length) continue;
        let cx = 0;
        let cz = 0;
        for (const mt of cell) (cx += mt.elements[12], cz += mt.elements[14]);
        cx /= cell.length;
        cz /= cell.length;
        let r = 0;
        for (const mt of cell) r = Math.max(r, Math.hypot(mt.elements[12] - cx, mt.elements[14] - cz));
        ranges.push({ cx, cz, r, a: list.length, b: list.length + cell.length });
        list.push(...cell);
      }
      if (!list.length) continue;
      await this.slice();
      for (const [geo, mat, depth] of [[g.solid, vegNear, null], [g.leaves, leafMat, leafDepth], [g.needles, needleMat, needleDepth]] as const) {
        if (!geo) continue;
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        if (depth) mesh.customDepthMaterial = depth;
        list.forEach((mt, j) => {
          mesh.setMatrixAt(j, mt);
          mesh.setColorAt(j, treeTone(mt, tone));
        });
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // Ombres des arbres seulement en qualité haute.
        mesh.castShadow = q.shadows >= 2048 && k !== 'rocher';
        mesh.receiveShadow = false;
        mesh.name = `arbres-${k}-${geo === g.solid ? 'bois' : 'feuilles'}`;
        this.scene.add(mesh);
        this.vegMeshes.push(mesh);
        this.trackVeg(mesh, ranges);
      }
    }

    // ---------------- forêts lointaines (cônes simples)
    await step(70, 'Forêts lointaines');
    {
      // Le long du tracé (au-delà des arbres détaillés, jusqu'à la distance de vue), regroupées par
      // cases de 1,2 km masquées selon la distance (`farMeshes`).
      const groups = new Map<number, [THREE.Matrix4[], THREE.Matrix4[]]>();
      const want = Math.round(q.trees * 3 * Math.min(8, Math.max(1, c.length / 11400)));
      const vd = q.viewDistance;
      let placedFar = 0;
      let guard = 0;
      await this.slice();
      while (placedFar < want && guard++ < want * 30) {
        const i = Math.floor(rnd() * n);
        c.at(i * c.ds, this.pt);
        const side = rnd() < 0.5 ? -1 : 1;
        const off = 85 + Math.pow(rnd(), 1.3) * vd;
        const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5) * 60;
        const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5) * 60;
        if (c.real ? c.surface(x, z) !== 'foret' : forest(x, z) < 0.57) continue;
        const near = road(x, z);
        // Au-delà des arbres détaillés (≈ 75 m en forêt) : silhouettes simples, serrées.
        if (near.d < 85 || (high && groundAt(x, z, near) > treeline)) continue;
        const s = 0.8 + rnd() * 0.6;
        quat.setFromAxisAngle(yAxis, rnd() * Math.PI);
        // Cases de 1 200 m (600 avant 0.22.2) : ce sont des imposteurs de 2 triangles, une seule
        // version ; des cases plus petites ne faisaient que multiplier les appels (12 à Annecy).
        const gk = Math.floor(x / 1200) * 8192 + Math.floor(z / 1200);
        if (!groups.has(gk)) groups.set(gk, [[], []]);
        const g = groups.get(gk)!;
        g[rnd() < (mountain && look.farConKind === 'sapin' ? 0.55 : look.farConifer) ? 0 : 1].push(m.compose(p.set(x, groundAt(x, z, near) - 0.5, z), quat, scl.set(s, s, s)).clone());
        placedFar++;
      }
      const conK: Kind = look.farConKind === 'pinmar' && !mountain ? 'pinmar' : 'pin';
      // Feuillus des forêts lointaines : essences de la région (sans les conifères, comptés à part).
      const broad = (h: number): Kind => {
        const k = pickWeighted(look.forest, h);
        return k === 'pin' || k === 'cypres' || k === 'pinmar' || SIMPLE_OF[k] < 0 ? 'feuillu' : k;
      };
      await this.slice();
      for (const g of groups.values()) {
        const list: { mt: THREE.Matrix4; k: Kind }[] = [];
        g[0].forEach((mt) => list.push({ mt, k: conK }));
        g[1].forEach((mt) => list.push({ mt, k: broad(hash01(mt.elements[12] * 0.71 + mt.elements[14] * 0.37)) }));
        if (!list.length) continue;
        const mesh = impMesh(list, impFar, 'forets-loin');
        this.scene.add(mesh);
        this.farMeshes.push(mesh);
      }
    }

    // ---------------- hameaux (parcours inventé, ou parcours réel sans bâtiments BD TOPO)
    await step(78, 'Construction des hameaux');
    if (!c.real?.buildings?.length) {
      const { walls, roof } = houseGeometries();
      const houses: { m: THREE.Matrix4; wall: THREE.Color; roof: THREE.Color }[] = [];
      const wallCols = [0xf1e6d2, 0xe9dcc0, 0xf4efe6, 0xd9c7a6, 0xe8d5bd];
      const roofCols = [0xa8482e, 0xb85a36, 0x8f3d29, 0x5a5f66];
      // Parcours réel : maisons là où la photo aérienne montre du bâti, près de la route.
      const spots: number[] = [];
      if (c.real) for (let k = 0; k < n * 3 && spots.length < 600; k++) spots.push(Math.floor(rnd() * n));
      const groups = c.real ? [{ frac: 0, count: spots.length }] : [0.05, 0.12, 0.27, 0.43, 0.58, 0.71, 0.82, 0.9].map((frac) => ({ frac, count: 3 + Math.floor(rnd() * 6) }));
      await this.slice();
      for (const { frac, count } of groups) {
        const base = Math.floor(frac * n);
        await this.slice();
        for (let h = 0; h < count; h++) {
          const i = c.real ? spots[h] : (base + Math.floor((rnd() - 0.5) * 120) + n) % n;
          c.at(i * c.ds, this.pt);
          const side = rnd() < 0.5 ? -1 : 1;
          const off = ROAD_WIDTH / 2 + 16 + rnd() * 30;
          const x = c.x[i] - this.pt.dz * off * side;
          const z = c.z[i] + this.pt.dx * off * side;
          const near = road(x, z);
          if (near.d < ROAD_WIDTH / 2 + 12) continue;
          if (c.real && c.surface(x, z) !== 'bati') continue;
          if (houses.some((o) => new THREE.Vector3().setFromMatrixPosition(o.m).distanceTo(p.set(x, 0, z)) < 16)) continue;
          // Façade tournée vers la route.
          const yaw = Math.atan2(this.pt.dx, this.pt.dz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + (rnd() - 0.5) * 0.3;
          quat.setFromAxisAngle(yAxis, yaw);
          const s = 0.85 + rnd() * 0.35;
          // Pas de maison sur une pente trop forte ; posée sur le coin le plus bas (soubassement enterré).
          const hs = [groundAt(x + 5, z + 5), groundAt(x - 5, z + 5), groundAt(x + 5, z - 5), groundAt(x - 5, z - 5), groundAt(x, z)];
          if (Math.max(...hs) - Math.min(...hs) > 3.5) continue;
          const barn = rnd() < 0.25;
          houses.push({
            m: m.compose(p.set(x, Math.min(...hs) + 0.3, z), quat, scl.set(s * (barn ? 1.7 : 1), 0.9 + rnd() * 0.3, s)).clone(),
            wall: new THREE.Color(barn ? [0x8a7a66, 0x9a948a, 0x7b5d44][Math.floor(rnd() * 3)] : wallCols[Math.floor(rnd() * wallCols.length)]),
            roof: new THREE.Color(barn ? 0x6a6e73 : roofCols[Math.floor(rnd() * roofCols.length)]),
          });
        }
      }
      const hmat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const wm = new THREE.InstancedMesh(walls, hmat, houses.length);
      const rm = new THREE.InstancedMesh(roof, hmat, houses.length);
      houses.forEach((hh, j) => {
        wm.setMatrixAt(j, hh.m);
        rm.setMatrixAt(j, hh.m);
        wm.setColorAt(j, hh.wall);
        rm.setColorAt(j, hh.roof);
      });
      await this.slice();
      wm.name = 'hameaux-murs';
      rm.name = 'hameaux-toits';
      for (const mesh of [wm, rm]) {
        mesh.computeBoundingSphere();
        mesh.castShadow = q.shadows > 0;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
      }
    }

    // ---------------- ville : lampadaires (tous les 28 m, des deux côtés, aussi sur les ponts)
    if (city || town.some((t) => t >= 0.2)) {
      // Lampadaires : en ville, dans les bourgs (des deux côtés) et, depuis 0.7.0, dans les hameaux
      // (un seul côté, en quinconce, tous les 34 m). Allumés le soir, à l'aube et la nuit.
      const every = Math.round(28 / c.ds);
      const list: THREE.Matrix4[] = [];
      // 0.8.53 : en Gironde, lampadaires à crosse bordeaux dans les bourgs (hors lotissements).
      const crosseList: THREE.Matrix4[] = [];
      const gir = c.real?.style === 'gironde';
      await this.slice();
      for (let i = 0, k = 0; i < n; i += every, k++) {
        if (!city && town[i] < 0.2) continue;
        const hamlet = !city && town[i] < 0.5;
        if (hamlet && k % 2) continue;
        c.at(i * c.ds, this.pt);
        // 0.8.46 : dans un bourg, un seul côté en quinconce (deux côtés tous les 28 m faisaient une
        // forêt de poteaux noirs) ; deux côtés en ville.
        for (const s of hamlet ? [k % 4 ? 1 : -1] : city ? [-1, 1] : [k % 2 ? 1 : -1]) {
          // Ponts à arches (pont de pierre) : ils ont leurs propres candélabres.
          if (c.bridge[i] && c.real?.style === 'bordeaux') {
            let run = 0;
            for (let k = 0; k < i; k++) if (c.bridge[k] && !c.bridge[(k + 1) % n]) run++;
            if (c.real.ponts_type?.[run] === 'arches') continue;
          }
          const off = halfW[i] + (c.bridge[i] ? 1.5 : 1.1);
          if (onStreet(c.x[i] - this.pt.dz * off * s, c.z[i] + this.pt.dx * off * s)) continue;
          // 0.8.53 : au cœur du bourg, lanternes murales au lieu des lampadaires.
          if (isCore(i, s) || isCore(i, -s)) continue;
          // 0.23.67 : pas à travers une voiture garée.
          if (nearParked(c.x[i] - this.pt.dz * off * s, c.z[i] + this.pt.dx * off * s, 0.35)) continue;
          // Pas au milieu d'un autre passage (le halo de nuit resterait).
          const other = road(c.x[i] - this.pt.dz * off * s, c.z[i] + this.pt.dx * off * s);
          if (other.i >= 0 && other.d < halfW[other.i] + 0.2 && Math.abs(c.y[i] - c.y[other.i]) < 4) continue;
          // Lanterne tournée vers la route.
          quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dx, this.pt.dz) + (s > 0 ? Math.PI / 2 : -Math.PI / 2));
          const mt = m.compose(p.set(c.x[i] - this.pt.dz * off * s, c.y[i] + 0.15, c.z[i] + this.pt.dx * off * s), quat, scl.set(1, 1, 1)).clone();
          (gir && !hamlet && !isLot(i) ? crosseList : list).push(mt);
        }
      }
      if (crosseList.length) {
        // 0.22.0 : par cases de 500 m masquées au-delà de 650 m (un seul lot avant : 60 k triangles
        // dans le Médoc, dessinés en entier dès qu'un lampadaire était en vue).
        this.cellInstances(crosseList, crosseLampGeometry(), this.lampMat, 'lampadaires-crosse', 650, q.shadows > 0, 500);
        const pl = new THREE.InstancedMesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2).translate(2.2, 0.06, 0), this.poolMat, crosseList.length);
        crosseList.forEach((mt, j) => pl.setMatrixAt(j, mt));
        pl.computeBoundingSphere();
        pl.renderOrder = 2;
        this.scene.add(pl);
        this.nightGlow.push(pl);
      }
      if (list.length) this.cellInstances(list, lampGeometry(lot), this.lampMat, 'lampadaires', 650, q.shadows > 0, 500);
      // Nuit : flaque de lumière au sol et halo de la lanterne (additifs, sans vraie lumière).
      const pool = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(1.6, 0.06, 0);
      const pools = new THREE.InstancedMesh(pool, this.poolMat, list.length);
      list.forEach((mt, j) => pools.setMatrixAt(j, mt));
      pools.computeBoundingSphere();
      pools.renderOrder = 2;
      this.scene.add(pools);
      this.nightGlow.push(pools);
      let hp = new Float32Array(list.length * 3);
      const v = new THREE.Vector3();
      list.forEach((mt, j) => v.set(0.85, lot ? 5.8 : 4.75, 0).applyMatrix4(mt).toArray(hp, j * 3));
      if (crosseList.length) {
        const hp2 = new Float32Array(hp.length + crosseList.length * 3);
        hp2.set(hp);
        crosseList.forEach((mt, j) => v.set(1.95, LAMP_HEAD.crosse, 0).applyMatrix4(mt).toArray(hp2, hp.length + j * 3));
        hp = hp2;
      }
      if (this.wallLanterns.length) {
        // Lanternes murales : halo et flaque de lumière aussi.
        const hp2 = new Float32Array(hp.length + this.wallLanterns.length * 3);
        hp2.set(hp);
        this.wallLanterns.forEach((mt, j) => v.set(0.45, -0.22, 0).applyMatrix4(mt).toArray(hp2, hp.length + j * 3));
        hp = hp2;
        const pools2 = new THREE.InstancedMesh(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2).translate(1.4, -3.6, 0), this.poolMat, this.wallLanterns.length);
        this.wallLanterns.forEach((mt, j) => pools2.setMatrixAt(j, mt));
        pools2.computeBoundingSphere();
        pools2.renderOrder = 2;
        this.scene.add(pools2);
        this.nightGlow.push(pools2);
      }
      const hg = new THREE.BufferGeometry();
      hg.setAttribute('position', new THREE.BufferAttribute(hp, 3));
      const halos = new THREE.Points(hg, this.haloMat);
      halos.renderOrder = 3;
      this.scene.add(halos);
      this.nightGlow.push(halos);
    }
    // ---------------- bornes kilométriques (tous les kilomètres, à droite)
    if (!city) {
      const list: THREE.Matrix4[] = [];
      await this.slice();
      for (let d = 1000; d < c.length - 200; d += 1000) {
        const i = Math.round(d / c.ds) % n;
        if (c.bridge[i] || c.cobbles[i] === 2) continue;
        c.at(i * c.ds, this.pt);
        const off = halfW[i] + (town[i] >= 0.5 ? 1.2 : 1.6);
        quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dx, this.pt.dz) + Math.PI / 2);
        const bx = c.x[i] + this.pt.dz * off * -1;
        const bz = c.z[i] + this.pt.dx * off;
        if (nearParked(bx, bz, 0.6)) continue; // 0.22.49 : borne dans une voiture garée (Alpe d'Huez)
        list.push(m.compose(p.set(bx, lowest(bx, bz, 0.3) - 0.12, bz), quat, scl.set(1, 1, 1)).clone());
      }
      if (list.length) {
        this.cellInstances(list, borneGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), 'bornes', 450, false, 500);
      }
    }
    // ---------------- mobilier (0.7.0) : poteaux et fils, panneaux d'agglomération et de virage
    if (!city && q.name !== 'basse') {
      const right = (i: number, off: number, side: number) => {
        c.at(i * c.ds, this.pt);
        return [c.x[i] - this.pt.dz * off * side, c.z[i] + this.pt.dx * off * side] as const;
      };
      // Poteaux tous les 45 m d'un côté (le côté change par tronçons de ~1,5 km), hors bourg et ponts.
      const poles: THREE.Matrix4[] = [];
      const wires: number[] = [];
      let prev: THREE.Vector3[] | null = null;
      let prevSide = 0;
      const step = Math.max(1, Math.round(45 / c.ds));
      await this.slice();
      for (let i = 0; i < n; i += step) {
        const side = valueNoise((i * c.ds) / 1500, 7.7) < 0.5 ? -1 : 1;
        // Lotissement (0.8.47) : poteaux sur l'accotement, devant les clôtures.
        const inLot = isLot(i);
        const off = halfW[i] + (inLot ? 1.15 : 4.6);
        const [x, z] = right(i, off, side);
        const bad = (town[i] >= 0.5 && !inLot) || c.bridge[i] || c.real?.piste || foreign(i, x, z, off * side) || c.surface(x, z) === 'eau' || (!inLot && c.surface(x, z) === 'bati') || onStreet(x, z);
        if (bad || nearParked(x, z, 0.3) || (!inLot && valueNoise((i * c.ds) / 2600, 3.1) < 0.3)) {
          prev = null;
          continue;
        }
        const y = lowest(x, z, 0.3) - 0.2;
        // Traverse (z local) en travers de la route : les fils suivent la route.
        quat.setFromAxisAngle(yAxis, Math.atan2(-this.pt.dz, this.pt.dx));
        const mt = m.compose(p.set(x, y, z), quat, scl.set(1, 0.92 + ((i * 7919) % 17) / 100, 1)).clone();
        poles.push(mt);
        const tips = WIRES.map(([dz, h]) => new THREE.Vector3(0, h, dz).applyMatrix4(mt));
        // Pas de fils en travers de la route quand la ligne change de côté (0.23.12).
        if (prev && side === prevSide && prev[0].distanceTo(tips[0]) < 80) {
          for (let w = 0; w < tips.length; w++) {
            const a = prev[w];
            const b = tips[w];
            // Chaînette approchée : 4 segments, flèche de 0,6 m.
            for (let k = 0; k < 4; k++) {
              const t0 = k / 4;
              const t1 = (k + 1) / 4;
              const sag = (t: number) => 0.6 * 4 * t * (1 - t);
              wires.push(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0 - sag(t0), a.z + (b.z - a.z) * t0, a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1 - sag(t1), a.z + (b.z - a.z) * t1);
            }
          }
        }
        prev = tips;
        prevSide = side;
      }
      if (poles.length) {
        this.cellInstances(poles, poleGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), 'poteaux', 700, q.shadows > 0, 500);
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
        const wireMat = new THREE.LineBasicMaterial({ color: 0x1c1c1c, transparent: true, opacity: 0.75 });
        // 0.23.67 : les fils s'effacent au loin (trois fils d'un pixel formaient une barre noire sur
        // l'horizon à Arenberg).
        wireMat.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
  gl_FragColor.a *= 1.0 - smoothstep(70.0, 240.0, 1.0 / gl_FragCoord.w);`);
        };
        wireMat.customProgramCacheKey = () => 'wire-fade1';
        const wl = new THREE.LineSegments(wg, wireMat);
        wl.name = 'fils';
        this.scene.add(wl);
      }
      // Panneaux : entrée de bourg (à droite, 25 m avant) et virage dangereux (80 m avant).
      // 0.8.38 : nom réel du bourg (lieu BD TOPO le plus proche du milieu de la traversée) et panneau
      // de sortie barré à la fin de la traversée.
      const signs: { m: THREE.Matrix4; kind: 'agglo' | 'virage'; name?: string | null; exit?: boolean }[] = [];
      // Châteaux (vignobles) écartés : pas de panneau d'agglomération à leur nom.
      const lieux = (c.real?.lieux ?? []).filter(([nom]) => !/^ch[âa]teau\b/i.test(nom));
      // Nom : lieu le plus proche de la traversée (les chefs-lieux de commune sont favorisés).
      const nameOf = (a: number, b: number): string | null => {
        const end = b >= a ? b : b + n;
        const stepI = Math.max(1, Math.round(20 / c.ds));
        let best: string | null = null;
        let score = 900;
        for (const [nom, lx, lz, imp] of lieux) {
          let dmin = Infinity;
          for (let k = a; k <= end; k += stepI) dmin = Math.min(dmin, Math.hypot(lx - c.x[k % n], lz - c.z[k % n]));
          const sc = dmin + 180 * (imp - 1);
          if (sc < score) {
            score = sc;
            best = nom;
          }
        }
        return best;
      };
      const plant = (i: number, name: string | null, exit: boolean) => {
        const j = ((i % n) + n) % n;
        if (!closed && (i < 0 || i >= n)) return;
        const off = halfW[j] + 1.4;
        const [x, z] = right(j, off, 1);
        if (c.bridge[j] || foreign(j, x, z, off)) return;
        quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dz, -this.pt.dx)); // plaque face au cycliste
        signs.push({ m: m.compose(p.set(x, lowest(x, z, 0.4) - 0.1, z), quat, scl.set(1, 1, 1)).clone(), kind: 'agglo', name, exit });
      };
      // Traversées de bourg [début, fin[ ; deux traversées à moins de 300 m n'en font qu'une
      // (sinon sortie puis nouvelle entrée du même village).
      const runs: [number, number][] = [];
      await this.slice();
      for (let i = 1; i < n; i++) {
        if (!(town[i] >= 0.5 && town[i - 1] < 0.5)) continue;
        let e = -1;
        await this.slice();
        for (let k = 1; k < n; k++) {
          const j = i + k;
          if (!closed && j >= n) break;
          if (town[j % n] < 0.5) {
            e = j;
            break;
          }
        }
        runs.push([i, e]);
      }
      const names = runs.map(([a, e]) => nameOf(a, e >= 0 ? e % n : a));
      const gap = Math.round(300 / c.ds);
      await this.slice();
      for (let r = runs.length - 1; r > 0; r--) {
        const prev = runs[r - 1];
        if (prev[1] >= 0 && runs[r][0] - prev[1] < gap && names[r] === names[r - 1]) {
          prev[1] = runs[r][1];
          runs.splice(r, 1);
          names.splice(r, 1);
        }
      }
      runs.forEach(([a, e], r) => {
        // Moins de 120 m de bourg : pas de panneau (hameau effleuré).
        if (e >= 0 && (e - a) * c.ds < 120) return;
        plant(a - Math.round(25 / c.ds), names[r], false);
        if (e >= 0) plant(e + Math.round(12 / c.ds), names[r], true);
      });
      const dxs = new Float32Array(n);
      const dzs = new Float32Array(n);
      await this.slice();
      for (let i = 0; i < n; i++) {
        c.at(i * c.ds, this.pt);
        dxs[i] = this.pt.dx;
        dzs[i] = this.pt.dz;
      }
      await this.slice();
      for (const b of sharpBends(dxs, dzs, c.ds)) {
        const j = b - Math.round(30 / c.ds);
        if (j < 0 || town[j] >= 0.5 || c.bridge[j]) continue;
        const off = halfW[j] + 1.3;
        const [x, z] = right(j, off, 1);
        if (foreign(j, x, z, off) || onStreet(x, z)) continue;
        quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dz, -this.pt.dx));
        signs.push({ m: m.compose(p.set(x, lowest(x, z, 0.4) - 0.1, z), quat, scl.set(1, 1, 1)).clone(), kind: 'virage' });
      }
      const named = townSignAtlas(signs.filter((sg) => sg.kind === 'agglo' && sg.name).map((sg) => sg.name!));
      await this.slice();
      for (const kind of ['agglo', 'virage'] as const) {
        const list = signs.filter((sg) => sg.kind === kind);
        if (!list.length) continue;
        const geo = kind === 'agglo' ? signGeometry(1.3, 0.65, 1.9) : signGeometry(0.9, 0.9, 2.1);
        const mat = new THREE.MeshLambertMaterial({ map: kind === 'agglo' ? named.tex : signTexture(kind), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide });
        // La texture ne s'applique qu'à la plaque (uv ≥ 0), le reste garde sa couleur.
        // 0.22.25 : un seul programme pour les deux sortes : planche des noms en uniformes (une case
        // de 1 × 1 pour les virages, où le calcul rend les coordonnées telles quelles).
        const cols = kind === 'agglo' ? TOWN_SLOT.cols : 1;
        const rows = kind === 'agglo' ? named.rows : 1;
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uSCols = { value: cols };
          sh.uniforms.uSRows = { value: rows };
          sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\nif (vMapUv.x >= 0.0) { vec4 sc = texture2D(map, vMapUv); diffuseColor *= sc; }\n#endif');
          // Case de la planche des noms (attribut d'instance `aSlot`).
          sh.vertexShader = 'attribute float aSlot;\nuniform float uSCols;\nuniform float uSRows;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
  if (vMapUv.x >= 0.0) {
    float sCol = mod(aSlot, uSCols);
    float sRow = floor(aSlot / uSCols + 0.01);
    vMapUv = vec2((vMapUv.x + sCol) / uSCols, 1.0 - (sRow + 1.0 - vMapUv.y) / uSRows);
  }
#endif`);
        };
        mat.customProgramCacheKey = () => 'sign2';
        geo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(Float32Array.from(list, (sg) => (kind === 'agglo' ? named.slot(sg.name ?? null, !!sg.exit) : 0)), 1));
        const sm = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((sg, j) => sm.setMatrixAt(j, sg.m));
        sm.computeBoundingSphere();
        sm.castShadow = q.shadows > 0;
        sm.name = 'panneaux';
        this.scene.add(sm);
      }
    }
    // ---------------- ambiance de col : public, barrières, inscriptions, arche au sommet (0.6.15)
    this.climbs = findClimbs(Float32Array.from(c.y, (v) => v / c.vis), c.ds, closed);
    // Ligne d'arrivée (0.6.22) : sur une boucle, au départ ; sinon 8 m avant la fin du tracé.
    this.loop = closed;
    this.finishD = closed ? 0 : c.length - 8;
    const name = c.name.toUpperCase();
    // Balade libre (0.9.0) : ni départ ni arrivée, ni public de col (le tronçon change à chaque carrefour).
    if (c.real?.ouvert) this.climbs = [];
    const marks: FinishMark[] = c.real?.ouvert
      ? []
      : closed
      ? [{ d: 0, front: ['ARRIVÉE', c.name], back: ['DÉPART', c.name] }]
      : [
          // Départ lancé (0.10.0) : arche à 60 m, l'élan se fait sur les premiers mètres du tracé.
          { d: OPEN_START_M, front: ['DÉPART', c.name], back: ['DÉPART', c.name] },
          { d: this.finishD, front: ['ARRIVÉE', c.name], back: [name] },
        ];
    {
      await step(80, 'Public des cols');
      const people = await loadSpectators();
      const cols = buildCols(
        {
          c,
          halfW,
          ground: (x, z) => groundAt(x, z),
          blocked: (i, x, z, w) => {
            // Pas le masque « bâti » (mailles de ~10 m : il couvre toute une station) ; le public
            // reste à moins de 4 m du bord, en deçà des façades.
            if (foreign(i, x, z, w)) return true;
            return c.surface(x, z) === 'eau';
          },
          density: q.name === 'basse' ? 0.35 : q.name === 'moyenne' ? 0.65 : 1,
          shadows: q.shadows > 0,
          time: this.wind,
          rider: this.colRider,
          people,
          detail: q.detail,
        },
        // Emparis (0.28.3) : montagne sauvage, ni public, ni barrières, ni arches de col.
        city || c.real?.id === 'vtt-emparis' ? [] : this.climbs,
        marks,
      );
      if (cols) {
        this.scene.add(cols.group);
        this.cols = cols;
        log(`Cols : ${this.climbs.map((k) => `${Math.round(k.gain)} m à ${k.avg.toFixed(1)} %`).join(', ')} ; ${cols.spectators} spectateurs`);
      }
    }
    // ---------------- animaux dans les prés (0.6.16)
    if (!city) {
      const herds = buildHerds({
        c,
        ground: (x, z) => groundAt(x, z),
        pasture: (x, z) => {
          const nr = road(x, z);
          if (nr.d < 16 || (nr.i >= 0 && town[nr.i] > 0.2)) return false;
          if (c.real) return (c.surface(x, z) ?? 'champ') === 'champ';
          return forest(x, z) <= 0.5;
        },
        shadows: q.shadows > 0,
        time: this.wind,
        density: q.name === 'basse' ? 0.5 : q.name === 'moyenne' ? 0.8 : 1,
        camargue: c.real?.id === 'camargue',
        water: c.real?.id === 'camargue' ? (x, z) => (c.surface(x, z) === 'eau' && road(x, z).d > 9 ? groundAt(x, z) : null) : undefined,
      });
      if (herds) {
        this.scene.add(herds.group);
        this.herdCenters = herds.centers;
      }
    }
    // ---------------- balles rondes dans les champs moissonnés (0.22.44), d'après la photo aérienne
    if (!city && c.real && pix) {
      const raw = new THREE.Color();
      const P = pix;
      const bales = buildBales({
        xs: c.x, zs: c.z, ds: c.ds,
        ground: (x, z) => groundAt(x, z),
        field: (x, z) => {
          const nr = road(x, z);
          if (nr.d < 30 || (nr.i >= 0 && town[nr.i] > 0.2)) return false;
          return c.surface(x, z) === "champ" && !onStreet(x, z);
        },
        photo: (x, z) => {
          const fx = Math.min(P.w - 1, Math.max(0, Math.round(orthoU(x) * (P.w - 1))));
          const fz = Math.min(P.h - 1, Math.max(0, Math.round(orthoV(z) * (P.h - 1))));
          const o = (fz * P.w + fx) * 4;
          raw.setRGB(P.data[o] / 255, P.data[o + 1] / 255, P.data[o + 2] / 255);
          return [raw.r, raw.g, raw.b];
        },
        density: q.name === 'basse' ? 0.4 : q.name === 'moyenne' ? 0.7 : 1,
      });
      if (bales) {
        this.bales = bales;
        bales.setSeason(this.season);
        for (const im of bales.meshes) {
          if (q.shadows <= 0) im.castShadow = false;
          this.scene.add(im);
          this.nearMeshes.push({ m: im, far: im.userData.far });
        }
      }
    }
    // ---------------- balises de bord de route (tous les 50 m, des deux côtés)
    if (!city) {
      const every = Math.round(50 / c.ds);
      const count = Math.floor(n / every) * 2;
      // 0.22.0 : par cases de 400 m masquées au-delà de 450 m (un seul lot de tout le parcours avant :
      // 1 656 balises, 40 k triangles dans le Médoc, toujours dessinés).
      const list: THREE.Matrix4[] = [];
      let j = 0;
      for (let i = 0; i < n && j < count; i += every) {
        c.at(i * c.ds, this.pt);
        if (c.bridge[i] || town[i] > 0.3 || c.cobbles[i] === 2) continue;
        for (const s of [-1, 1]) {
          const off = halfW[i] + 1.0;
          quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dx, this.pt.dz));
          const bx = c.x[i] - this.pt.dz * off * s;
          const bz = c.z[i] + this.pt.dx * off * s;
          list.push(m.compose(p.set(bx, lowest(bx, bz, 0.15) - 0.1, bz), quat, scl.set(1, 1, 1)).clone());
          j++;
        }
      }
      if (list.length) this.cellInstances(list, postGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), 'balises', 450, false, 400);
    }

    // ---------------- rangs de vigne (parcelles BD TOPO, 0.6.21)
    if (c.real && !city) {
      await step(81, 'Vignes');
      const maxD = q.name === 'basse' ? 40 : q.name === 'moyenne' ? 65 : 90 * q.detail;
      const vines = buildVines(c, road, (x, z) => groundAt(x, z), maxD, ROAD_WIDTH / 2 + 3.5, this.leafTint, this.bare, q.name === 'basse' ? 380 : q.name === 'moyenne' ? 500 : 650 * q.detail);
      for (const mesh of vines.meshes) this.scene.add(mesh);
      this.vineUpdate = vines.update;
      for (const mt of vines.mats) this.leafMats.push(mt);
      if (vines.count) log(`Monde 3D : ${vines.count} tronçons de vigne`);
    }

    // ---------------- herbes hautes et fleurs au bord de la route (par tronçons)
    // Retirées en 0.5.15 (« flottantes ») : c'était l'accotement sous elles qui n'était pas
    // dessiné (corrigé en 0.6.2). Teinte = couleur du sol au pied, plus dense près de la bordure.
    if (q.grass > 0 && !city) {
      await step(82, 'Herbes et fleurs');
      const tuft = grassGeometry();
      const mats = [false, true].map(
        (flowers) => new THREE.MeshLambertMaterial({ map: grassTexture(flowers), alphaTest: 0.5, vertexColors: true }),
      );
      this.grassMats = mats;
      // 0.22.24 : herbes, fougères et ronces partagent un seul programme (balancement et teinte
      // d'hiver en uniformes) : trois programmes compilés au chargement avant.
      const tuftShader = (mt: THREE.MeshLambertMaterial, amount: number, from: number, fern: number) => {
        const u = { uSwA: { value: amount }, uSwF: { value: from }, uFern: { value: fern } };
        mt.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, u);
          sh.uniforms.uWind = this.wind;
          sh.uniforms.uBare = this.bare;
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;\nuniform float uSwA;\nuniform float uSwF;').replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec3 ip = instanceMatrix[3].xyz;
            float hk = max(0.0, transformed.y - uSwF);
            float ph = ip.x * 0.23 + ip.z * 0.17;
            transformed.x += (sin(uWind * 1.3 + ph) * 0.7 + sin(uWind * 3.1 + ph * 2.0 + transformed.y) * 0.3) * uSwA * hk;
            transformed.z += cos(uWind * 1.1 + ph * 1.3) * uSwA * 0.6 * hk;`,
          );
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uBare;\nuniform float uFern;')
            .replace(
              '#include <alphatest_fragment>',
              `if (diffuseColor.a < 0.5 + 0.4 * smoothstep(14.0, 60.0, length(vViewPosition))) discard;
              if (uFern > 0.5 && uBare > 0.5) diffuseColor.rgb = vec3(0.62, 0.36, 0.17) * dot(diffuseColor.rgb, vec3(0.5, 0.9, 0.2));`,
            );
        };
        mt.customProgramCacheKey = () => 'tuft3';
      };
      for (const mt of mats) tuftShader(mt, 0.07, 0.05, 0);
      // Sous-bois (0.13.9) : fougères et ronces en forêt et en lisière, mêmes règles d'affichage que
      // les herbes. Fougères rousses en hiver, ronces vertes toute l'année.
      const unders = [0, 1].map((kd) => {
        const mt = new THREE.MeshLambertMaterial({ map: underTexture(kd), alphaTest: 0.5, vertexColors: true });
        tuftShader(mt, 0.05, 0.08, kd === 0 ? 1 : 0);
        return { mat: mt, geo: underGeometry(kd) };
      });
            const chunk = 300;
      const per = Math.ceil(q.grass / Math.ceil(n / chunk));
      const tint = new THREE.Color();
      for (let start = 0; start < n; start += chunk) {
        const ul: THREE.Matrix4[][] = [[], []];
        const ut: THREE.Color[][] = [[], []];
        const lists: THREE.Matrix4[][] = [[], []];
        const tints: THREE.Color[][] = [[], []];
        // 0.23.50 : bords des chemins gravel : herbes folles au ras de la trace, fougères et ronces
        // en forêt (l'herbe tondue jusqu'aux arbres faisait golf).
        const every = Math.max(1, Math.round((q.name === 'basse' ? 2.4 : 1) / c.ds));
        for (let i = start; i < Math.min(start + chunk, n); i += every) {
          if (c.cobbles[i] !== 2 || c.bridge[i] || town[i] > 0.3) continue;
          c.at(i * c.ds, this.pt);
          for (const side of [-1, 1]) {
            const off = halfW[i] + 0.45 + Math.pow(rnd(), 1.7) * 2.6;
            const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5);
            const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5);
            const near = road(x, z);
            if (near.i < 0 || near.d < halfW[i] + 0.3 || c.surface(x, z) === 'eau' || c.surface(x, z) === 'bati') continue;
            const fern = off > halfW[i] + 1.3 && rnd() < 0.35 && isForest(x, z);
            const sc = fern ? 0.5 + rnd() * 0.6 : 0.55 + rnd() * 0.6;
            const y = Math.min(groundAt(x, z, near), lowest(x, z, 0.35 * sc));
            quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
            const mat = m.compose(p.set(x, y - 0.03, z), quat, scl.set(sc, sc * (0.7 + rnd() * 0.6), sc)).clone();
            colorAt(x, z, near.d, tint);
            if (fern) {
              const lu = (tint.r + tint.g + tint.b) / 3;
              tint.setRGB(0.55 + lu * 0.6, 0.62 + lu * 0.6, 0.5 + lu * 0.5).multiplyScalar(0.75 + rnd() * 0.25);
              ul[0].push(mat);
              ut[0].push(tint.clone());
            } else {
              tint.multiplyScalar(0.55 + (rnd() - 0.5) * 0.2);
              // Une touffe sur deux en herbe sèche (paille), sinon le bord reste d'un vert uni.
              if (rnd() < 0.5) tint.setRGB(tint.r * 1.5, tint.g * 1.2, tint.b * 0.85);
              lists[0].push(mat);
              tints[0].push(tint.clone());
            }
          }
        }
        for (let k = 0; k < per * 0.45; k++) {
          const i = start + Math.floor(rnd() * Math.min(chunk, n - start));
          c.at(i * c.ds, this.pt);
          const side = rnd() < 0.5 ? -1 : 1;
          const off = 4.6 + Math.pow(rnd(), 1.4) * 20;
          const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5) * 2;
          const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5) * 2;
          const near = road(x, z);
          if (near.d < 4.6 || near.i < 0 || c.bridge[near.i] === 1 || town[near.i] > 0.3) continue;
          const wood = isForest(x, z);
          // Hors forêt : quelques ronces seulement, au pied des haies et des clôtures (bord de champ).
          if (!wood && (near.d > 9 || rnd() > 0.12)) continue;
          if (c.real && !wood && c.surface(x, z) !== 'champ') continue;
          if (onStreet(x, z)) continue;
          const kd = wood ? (rnd() < 0.78 ? 0 : 1) : 1;
          const sc = (kd ? 0.7 : 0.75) + rnd() * 0.55;
          const y = Math.min(groundAt(x, z, near), lowest(x, z, 0.4 * sc));
          // 0.30.6 : à Emparis, des touffes restaient en l'air au-dessus d'un remblai retiré.
          if (c.real?.id === 'vtt-emparis' && near.d > 6 && y > c.terrain(x, z) + 1.5) continue;
          quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
          ul[kd].push(m.compose(p.set(x, y - 0.03, z), quat, scl.set(sc, sc * (0.8 + rnd() * 0.4), sc)).clone());
          colorAt(x, z, near.d, tint);
          const lu = (tint.r + tint.g + tint.b) / 3;
          tint.setRGB(0.55 + lu * 0.6, 0.62 + lu * 0.6, 0.5 + lu * 0.5).multiplyScalar(0.75 + rnd() * 0.25);
          ut[kd].push(tint.clone());
        }
        for (const kd of [0, 1]) {
          if (!ul[kd].length) continue;
          const mesh = new THREE.InstancedMesh(unders[kd].geo, unders[kd].mat, ul[kd].length);
          ul[kd].forEach((mt, j) => {
            mesh.setMatrixAt(j, mt);
            mesh.setColorAt(j, ut[kd][j]);
          });
          mesh.computeBoundingSphere();
          mesh.name = 'sous-bois';
          this.scene.add(mesh);
          this.grassMeshes.push(mesh);
        }
        for (let k = 0; k < per; k++) {
          const i = start + Math.floor(rnd() * Math.min(chunk, n - start));
          c.at(i * c.ds, this.pt);
          const side = rnd() < 0.5 ? -1 : 1;
          // Une moitié en lisière de la bordure de terre (5–8 m), le reste jusqu'à 30 m.
          const off = rnd() < 0.65 ? 5.2 + rnd() * 3.5 : 6 + Math.pow(rnd(), 1.6) * 24;
          const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5) * 2;
          const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5) * 2;
          const near = road(x, z);
          if (near.d < 5 || near.i < 0) continue;
          if (c.real && c.surface(x, z) !== 'champ' && c.surface(x, z) !== 'foret') continue;
          if (c.bridge[near.i] === 1) continue;
          if (town[near.i] > 0.3 && near.d < 18) continue; // bourg : cours et trottoirs
          const s = 0.75 + rnd() * 1.0;
          const y = Math.min(groundAt(x, z, near), lowest(x, z, 0.35 * s));
          // 0.30.6 : à Emparis, des touffes restaient en l'air au-dessus d'un remblai retiré.
          if (c.real?.id === 'vtt-emparis' && near.d > 6 && y > c.terrain(x, z) + 1.5) continue;
          quat.setFromAxisAngle(yAxis, rnd() * Math.PI);
          const f = rnd() < 0.14 ? 1 : 0;
          lists[f].push(m.compose(p.set(x, y - 0.04, z), quat, scl.set(s, s * (0.75 + rnd() * 0.7), s)).clone());
          colorAt(x, z, near.d, tint);
          tint.multiplyScalar(0.5 + (rnd() - 0.5) * 0.16);
          tints[f].push(tint.clone());
        }
        for (const f of [0, 1]) {
          if (!lists[f].length) continue;
          const mesh = new THREE.InstancedMesh(tuft, mats[f], lists[f].length);
          lists[f].forEach((mt, j) => {
            mesh.setMatrixAt(j, mt);
            mesh.setColorAt(j, tints[f][j]);
          });
          mesh.computeBoundingSphere();
          mesh.name = 'herbe';
          this.scene.add(mesh);
          this.grassMeshes.push(mesh);
        }
      }
      // Herbe haute et fleurs au pied des murets (fauchée moins souvent), par paquets de 400.
      const tall: THREE.Matrix4[][] = [[], []];
      const tallT: THREE.Color[][] = [[], []];
      const flushTall = () => {
        for (const f of [0, 1]) {
          if (!tall[f].length) continue;
          const mesh = new THREE.InstancedMesh(tuft, mats[f], tall[f].length);
          tall[f].forEach((mt, j) => {
            mesh.setMatrixAt(j, mt);
            mesh.setColorAt(j, tallT[f][j]);
          });
          mesh.computeBoundingSphere();
          mesh.name = 'herbe';
          this.scene.add(mesh);
          this.grassMeshes.push(mesh);
          tall[f].length = tallT[f].length = 0;
        }
      };
      for (let k = 0; k < wallFeet.length; k += 3) {
        const x = wallFeet[k];
        const z = wallFeet[k + 1];
        const s = 0.9 + rnd() * 0.5;
        quat.setFromAxisAngle(yAxis, rnd() * Math.PI);
        const f = rnd() < 0.3 ? 1 : 0;
        tall[f].push(m.compose(p.set(x, wallFeet[k + 2] - 0.05, z), quat, scl.set(s, s * (1.5 + rnd() * 0.9), s)).clone());
        colorAt(x, z, 9, tint);
        tint.multiplyScalar(0.5 + (rnd() - 0.5) * 0.2);
        tallT[f].push(tint.clone());
        if (tall[0].length + tall[1].length >= 400) flushTall();
      }
      flushTall();
      // Roseaux (0.23.86) : au bord de l'eau vue de la route (marais, étangs, Loire).
      if (['camargue', 'baie-somme', 'loire', 'paladru'].includes(c.real?.id ?? '')) {
        let reeds = 0;
        for (let i = 0; i < n && reeds < 7000; i += Math.max(1, Math.round(4 / c.ds))) {
          c.at(i * c.ds, this.pt);
          if (c.bridge[i] || town[i] > 0.3 || valueNoise((i * c.ds) / 110, 71.3) < 0.48) continue;
          for (const side of [-1, 1]) {
            let edge = -1;
            for (let w = 5; w <= 42 && edge < 0; w += 1.5) if (c.surface(c.x[i]! - this.pt.dz * w * side, c.z[i]! + this.pt.dx * w * side) === 'eau') edge = w;
            if (edge < 0) continue;
            for (let k = 0; k < 3; k++) {
              const w = edge - 0.3 - rnd() * 2.2, along = (rnd() - 0.5) * 2.5;
              const x = c.x[i]! - this.pt.dz * w * side + this.pt.dx * along;
              const z = c.z[i]! + this.pt.dx * w * side + this.pt.dz * along;
              if (w < 4.5 || road(x, z).d < 4.5 || onStreet(x, z)) continue;
              const h = 0.8 + rnd() * 0.5;
              quat.setFromAxisAngle(yAxis, rnd() * Math.PI);
              const f = rnd() < 0.1 ? 1 : 0;
              tall[f].push(m.compose(p.set(x, groundAt(x, z) - 0.1, z), quat, scl.set(h, h * (2.4 + rnd() * 1.2), h)).clone());
              // Vert paille, plus clair que le pré : les tiges sèches de l'année passée.
              tallT[f].push(tint.setRGB(0.3, 0.27, 0.11).multiplyScalar(0.8 + rnd() * 0.5).clone());
              reeds++;
              if (tall[0].length + tall[1].length >= 400) flushTall();
            }
          }
        }
        flushTall();
      }
    }

    // ---------------- clôtures de pâture, poteaux électriques, balles de foin
    this.poolGrass();
    await step(84, 'Clôtures et lignes électriques');
    if (!c.real) {
      const wood = new THREE.MeshLambertMaterial({ color: 0x6b5440 });
      const fencePosts: THREE.Matrix4[] = [];
      const rails: THREE.Matrix4[] = [];
      const poles: THREE.Matrix4[] = [];
      const wires: number[] = [];
      const step = Math.round(3 / c.ds);
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i < n; i += step) {
        const along = i * c.ds;
        const on = valueNoise(along / 260, 9.1) > 0.58;
        if (!on) {
          prev = null;
          continue;
        }
        const side = valueNoise(along / 900, 2.3) > 0.5 ? 1 : -1;
        c.at(along, this.pt);
        const off = 9.5;
        const x = c.x[i] - this.pt.dz * off * side;
        const z = c.z[i] + this.pt.dx * off * side;
        const y = groundAt(x, z) - 0.05;
        const cur = new THREE.Vector3(x, y, z);
        quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dx, this.pt.dz));
        fencePosts.push(m.compose(p.set(x, y, z), quat, scl.set(1, 1, 1)).clone());
        if (prev && prev.distanceTo(cur) < 6) {
          const mid = prev.clone().add(cur).multiplyScalar(0.5);
          const dir = cur.clone().sub(prev);
          const len = dir.length();
          const qr = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
          for (const h of [0.55, 1.0]) rails.push(m.compose(p.set(mid.x, mid.y + h, mid.z), qr, scl.set(len, 1, 1)).clone());
        }
        prev = cur;
      }
      // Ligne électrique : un poteau tous les 48 m sur une partie du tour, câbles en chaînette.
      const every = Math.round(48 / c.ds);
      let last: THREE.Vector3 | null = null;
      for (let i = 0; i < n; i += every) {
        const along = i * c.ds;
        if (valueNoise(along / 1400, 5.5) < 0.42) {
          last = null;
          continue;
        }
        c.at(along, this.pt);
        const off = -14;
        const x = c.x[i] - this.pt.dz * off;
        const z = c.z[i] + this.pt.dx * off;
        const y = groundAt(x, z) - 0.1;
        const yaw = Math.atan2(this.pt.dx, this.pt.dz);
        quat.setFromAxisAngle(yAxis, yaw);
        poles.push(m.compose(p.set(x, y, z), quat, scl.set(1, 1, 1)).clone());
        const top = new THREE.Vector3(x, y + 8.6, z);
        const ox = Math.cos(yaw) * 0.7;
        const oz = -Math.sin(yaw) * 0.7;
        if (last) {
          for (const sgn of [-1, 0, 1]) {
            const a = last.clone().add(new THREE.Vector3(ox * sgn, sgn === 0 ? 0.35 : 0, oz * sgn));
            const b = top.clone().add(new THREE.Vector3(ox * sgn, sgn === 0 ? 0.35 : 0, oz * sgn));
            const segs = 8;
            for (let k = 0; k < segs; k++) {
              for (const t of [k / segs, (k + 1) / segs]) {
                const sag = 4 * t * (1 - t) * 0.9;
                wires.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag, a.z + (b.z - a.z) * t);
              }
            }
          }
        }
        last = top;
      }
      const postGeo = new THREE.BoxGeometry(0.12, 1.25, 0.12).translate(0, 0.55, 0);
      const railGeo = new THREE.BoxGeometry(1, 0.09, 0.04);
      const poleGeo = mergeGeometries([
        new THREE.CylinderGeometry(0.11, 0.15, 9, 6).translate(0, 4.5, 0),
        new THREE.BoxGeometry(1.8, 0.12, 0.12).translate(0, 8.5, 0).rotateY(Math.PI / 2),
      ])!;
      for (const [geo, list, shadow] of [
        [postGeo, fencePosts, true],
        [railGeo, rails, true],
        [poleGeo, poles, true],
      ] as [THREE.BufferGeometry, THREE.Matrix4[], boolean][]) {
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(geo, wood, list.length);
        list.forEach((mt, j) => mesh.setMatrixAt(j, mt));
        mesh.computeBoundingSphere();
        mesh.castShadow = shadow && q.shadows > 0;
        this.scene.add(mesh);
      }
      if (wires.length) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
        this.scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2c2e })));
      }
      // Balles de foin rondes dans les champs moissonnés (parcelles blondes).
      const bales: THREE.Matrix4[] = [];
      let guard = 0;
      while (bales.length < 260 && guard++ < 20000) {
        const i = Math.floor(rnd() * n);
        c.at(i * c.ds, this.pt);
        const side = rnd() < 0.5 ? -1 : 1;
        const off = 18 + rnd() * 160;
        const x = c.x[i] - this.pt.dz * off * side;
        const z = c.z[i] + this.pt.dx * off * side;
        if (parcel(x, z) !== 2 || isForest(x, z)) continue;
        const near = road(x, z);
        if (near.d < 14) continue;
        const qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * Math.PI, Math.PI / 2));
        bales.push(m.compose(p.set(x, groundAt(x, z, near) + 0.68, z), qq, scl.set(1, 1, 1)).clone());
      }
      if (bales.length) {
        const bg = new THREE.CylinderGeometry(0.75, 0.75, 1.2, 14, 1);
        const mesh = new THREE.InstancedMesh(bg, new THREE.MeshLambertMaterial({ map: baleTexture(), color: 0xffffff }), bales.length);
        bales.forEach((mt, j) => mesh.setMatrixAt(j, mt));
        mesh.computeBoundingSphere();
        mesh.castShadow = q.shadows > 0;
        this.scene.add(mesh);
      }
    }

    // ---------------- cycliste
    await step(86, 'Préparation du cycliste');
    lap('Cyclistes IA');
    this.scene.add(this.rider.group);
    this.scene.add(this.contact);
    this.scene.add(this.spray.points, this.speedFx.group);
    // Cyclistes IA sur la route.
    const traffic = Math.min(this.botCount, q.name === 'basse' ? 3 : 8);
    const race = this.race;
    if (race) {
      // Course : tenues variées (motifs, couleurs), puis le peloton avance d'un bloc à chaque image.
      const PATS = ['uni', 'bande', 'rayures', 'epaules', 'cotes', 'degrade', 'echarpe', 'chevrons', 'manches'];
      const looks: RiderLook[] = race.racers.map((b, k) => ({ jersey: b.jersey, helmet: k % 5 === 2 ? 'aero' : 'route', helmetColor: k % 3 === 0 && b.jersey2 ? b.jersey2 : b.helmetColor, jerseyPattern: PATS[Math.floor(k / 2) % PATS.length], jersey2: b.jersey2 ?? (k % 2 ? '#f4f4f4' : '#15171b') }));
      for (const b of race.racers) b.distance = this.racePos(b.raced);
      this.bots = new Bots(c, this.scene, 0, 0, undefined, { states: race.racers, looks });
      // Horloge réelle (comme la vitesse de l'utilisateur) : une image lente ne ralentit pas la course ;
      // pas de 0,1 s au plus, jusqu'à 2 s rattrapées.
      let lastReal = performance.now();
      this.bots.stepper = () => {
        const now = performance.now();
        let left = Math.min(2, (now - lastReal) / 1000);
        lastReal = now;
        const u = this.raceUser?.() ?? { raced: 0, speedKmh: 0, kg: 85 };
        while (left > 1e-4) {
          const dt = Math.min(0.1, left);
          left -= dt;
          race.step(dt, { gradeAt: (r) => c.at(this.racePos(r)).grade, limitAt: (r) => c.bendLimit(this.racePos(r), 1, 'bike') * 3.6, user: { raced: u.raced, speedKmh: u.speedKmh, lane: this.uLane, finishT: null }, ftp: profile.ftp, userKg: u.kg });
        }
        for (const b of race.racers) b.distance = this.racePos(b.raced);
      };
    } else if (traffic + this.partners.count > 0) this.bots = new Bots(c, this.scene, traffic, this.state().distance, this.partners);
    lap('Voitures');
    // Voitures : plus nombreuses en ville, rares en montagne.
    const carRate = city ? 1.6 : (c.maxY - c.minY) / c.vis > 500 ? 0.35 : 0.6;
    // Voie verte (0.7.0) : aucune voiture.
    // Course simulée : route fermée.
    if (!c.real?.piste && !race) this.traffic = new Traffic(c, this.scene, carRate * (q.name === 'basse' ? 0.6 : 1), q.shadows > 0, true, q.name !== 'basse');

    // Rien de planté sur la chaussée (0.23.15) : là où le parcours repasse près de lui-même, un
    // objet posé au bord d'un sens se retrouvait au milieu de l'autre (lampadaire, potelets, arbres).
    this.clearRoad(road, c);
    lap('Ambiance et saison');
    this.setAmbiance(this.ambiance);
    // 0.22.21 : planche des arbres lointains peinte après `compileAsync` (son rendu attend toutes
    // les compilations en file : la fin de la construction attendait au lieu d'avancer).
    this.setSeason(this.season, true);
    await step(90, 'Compilation des shaders');
    // 0.22.5 : opaque d'abord, découpés (feuilles, aiguilles, herbes) ensuite. Recommandation des
    // GPU Apple : un objet découpé dessiné avant l'opaque qu'il cache empêche d'éliminer ses pixels.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !Array.isArray(m) && m.alphaTest > 0 && !m.transparent && o.renderOrder === 0) o.renderOrder = 1;
    });
    this.place(0);
    this.warmShadows();
    const progs0 = this.renderer.info.programs?.length ?? 0;
    // La cible est lue au début de la compilation : remise aussitôt (un autre monde peut dessiner).
    if (this.post) this.renderer.setRenderTarget(this.post.target);
    const compiled = this.renderer.compileAsync(this.scene, this.camera);
    if (this.post) this.renderer.setRenderTarget(null);
    await compiled;
    this.impAtlas?.rebake();
    lap('Premier rendu');
    this.draw();
    await step(100, 'Prêt');
    lap('');
    if (warmMs > 0) this.buildTimes.push({ label: 'Shaders pendant la construction', ms: warmMs });
    const gl = this.renderer.getContext();
    this.loadPrograms = (this.renderer.info.programs ?? []).length;
    this.shaderInfo = `${this.renderer.info.programs?.length ?? 0} programmes (${progs0} avant la compilation finale), compilation parallèle ${gl.getExtension('KHR_parallel_shader_compile') ? 'oui' : 'non'}`;
  }

  /**
   * 0.22.15 : shaders d'ombre de tous les objets qui projettent une ombre (cases cachées comprises)
   * et textures envoyées pendant le chargement. Sans cela, un objet qui entre dans la carte d'ombres
   * en roulant compile son programme d'ombre (à-coup de plusieurs centaines de ms sur l'iPad).
   * Reproduit le choix de `WebGLShadowMap.getDepthMaterial` (r187) : matériau d'ombre propre,
   * sinon `MeshDepthMaterial` ; face opposée, carte et seuil alpha copiés du matériau ; rendu dans
   * une cible (pas de tonalité, espace linéaire).
   */
  private warmShadows(): void {
    if (this.background || !this.renderer.shadowMap.enabled) return;
    const SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
    const tmp = new THREE.Scene();
    const made: THREE.Object3D[] = [];
    const seen = new Set<string>();
    const textures = new Set<THREE.Texture>();
    const depthOf = new Map<string, THREE.MeshDepthMaterial>();
    // La carte d'ombres est rendue sans scène (ni brouillard) mais avec les lumières de la scène.
    const fog = this.scene.fog;
    const list: THREE.Object3D[] = [];
    this.scene.traverse((o) => list.push(o));
    this.scene.fog = null;
    for (const o of list) {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) continue;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'alphaMap', 'emissiveMap'] as const) {
          const t = (m as THREE.MeshStandardMaterial)[k];
          if (t && t.isTexture && !(t as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) textures.add(t);
        }
      }
      if (!mesh.castShadow || (mesh as THREE.SkinnedMesh).isSkinnedMesh) continue;
      const m = mats[0];
      if (!m) continue;
      // 0.22.24 : objets opaques : un seul matériau d'ombre, sans texture (voir `OPAQUE_DEPTH`).
      if (!mesh.customDepthMaterial && mats.length === 1 && !((m.alphaToCoverage ? 0.5 : m.alphaTest) > 0) && !(m as THREE.MeshStandardMaterial).displacementMap) mesh.customDepthMaterial = OPAQUE_DEPTH;
      const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
      const side = m.shadowSide !== null ? m.shadowSide : SIDE[m.side];
      const cut = (m.alphaToCoverage ? 0.5 : m.alphaTest) > 0;
      const map = (m as THREE.MeshLambertMaterial).map ?? null;
      const custom = mesh.customDepthMaterial ?? null;
      const key = [custom ? custom.uuid : 'd', inst ? 1 : 0, inst?.instanceColor ? 1 : 0, inst?.morphTexture ? 1 : 0, mesh.geometry.morphAttributes.position ? 1 : 0, side, cut ? 1 : 0, map ? 1 : 0, cut && !custom ? m.uuid : ''].join(':');
      if (seen.has(key)) continue;
      seen.add(key);
      let dm: THREE.Material;
      if (custom) dm = custom;
      else {
        const dk = `${side}:${cut ? m.uuid : map ? 'm' : '-'}`;
        let d = depthOf.get(dk);
        if (!d) depthOf.set(dk, (d = new THREE.MeshDepthMaterial()));
        dm = d;
      }
      dm.side = side;
      dm.alphaTest = m.alphaToCoverage ? 0.5 : m.alphaTest;
      (dm as THREE.MeshDepthMaterial).map = map;
      (dm as THREE.MeshDepthMaterial).alphaMap = (m as THREE.MeshLambertMaterial).alphaMap ?? null;
      let proxy: THREE.Mesh;
      if (inst) {
        const pi = new THREE.InstancedMesh(mesh.geometry, dm, 1);
        if (inst.instanceColor) pi.instanceColor = inst.instanceColor;
        if (inst.morphTexture) pi.morphTexture = inst.morphTexture;
        proxy = pi;
      } else proxy = new THREE.Mesh(mesh.geometry, dm);
      if (mesh.morphTargetInfluences) proxy.morphTargetInfluences = mesh.morphTargetInfluences.slice();
      tmp.add(proxy);
      made.push(proxy);
      // Compilé tout de suite : le matériau partagé change de réglages pour la variante suivante.
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.warmTarget);
      try {
        this.renderer.compile(proxy, this.camera, this.scene);
      } catch {
        /* sans gravité : compilé au besoin */
      }
      this.renderer.setRenderTarget(prev);
    }
    this.scene.fog = fog;
    for (const t of textures) {
      try {
        this.renderer.initTexture(t);
      } catch {
        /* sans gravité */
      }
    }
    // Les matériaux d'ombre restent : les libérer libérerait aussi leurs programmes.
    this.warmMats.push(...depthOf.values());
    tmp.clear();
    made.length = 0;
  }
  private warmTarget = new THREE.WebGLRenderTarget(1, 1);
  private warmMats: THREE.Material[] = [];

  treeCount = 0;
  buildingCount = 0;
  private lean = 0;
  /** Ombre de contact sous le vélo (les ombres portées des tubes fins se voient à peine). */
  private contact = contactShadow();
  // ---------------- ambiance : jour, soir, nuit, pluie (sans reconstruire le monde)
  private hemi = new THREE.HemisphereLight(0xd6e6ff, 0x6b7a4a, 0.75);
  private sunDir = new THREE.Vector3();
  private roadMat = new THREE.MeshStandardMaterial({ color: 0x8b8985, roughness: 0.93, metalness: 0 });
  private mountainMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  private lampMat = (() => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 });
    // Seule la lanterne (sommets clairs) s'allume, pas le fût.
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= step(0.8, vColor.r);');
    };
    return m;
  })();
  private poolMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2 });
  private haloMat = new THREE.PointsMaterial({ map: glowTexture(), color: 0x000000, size: 2.6, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  private nightGlow: THREE.Object3D[] = [];
  /** Lanternes murales du cœur de bourg (0.8.53), pour les halos de nuit. */
  private wallLanterns: THREE.Matrix4[] = [];
  /** Ronds-points du parcours (0.8.53, essais). */
  roundabouts: { x: number; z: number; r: number }[] = [];
  private stars: THREE.Points | null = null;
  private rain: THREE.LineSegments | null = null;
  /** Flocons (pluie au-dessus de la limite de la neige, 0.22.36). */
  private snow: THREE.Points | null = null;
  private rainAmt = 0;
  private precipU = { fall: { value: 0 }, snowFall: { value: 0 }, t: { value: 0 }, cam: { value: new THREE.Vector3() } };
  private headlight: THREE.SpotLight | null = null;
  ambiance: Ambiance = 'jour';
  private skyBg: THREE.Color | THREE.Texture | null | undefined = undefined;
  private skyEnv: THREE.Texture | null = null;
  private skyMesh: THREE.Object3D | null = null;
  /** Ciel d'aube et de soir : horizon chaud côté soleil, halo, nuages en voile (0.6.7). */
  private dome = skyDome();
  /** Ciel calculé et nuages animés (0.13.9) : hors qualité basse, sauf `?ciel=photo`. */
  private get ownSky(): boolean {
    return this.quality.name !== 'basse' && !location.search.includes('ciel=photo');
  }
  private clouds: THREE.Mesh | null = null;
  private sunFlare: SunFlare | null = null;
  private flarePower = 0;
  /** Objets des abords (0.13.10), feux des voitures garées éteints. */
  private parked: Roadside | null = null;
  /** Rames du tram de Bordeaux (0.13.11). */
  private trams: Trams | null = null;
  /** Niveau fixe de la Garonne (Bordeaux), sinon indéfini. */
  private riverLevel: number | undefined;
  private skyZen = new THREE.Color();
  private skyHor = new THREE.Color();
  private flareDir = new THREE.Vector3();
  private windowGlow: THREE.Color | null = null;
  private windowSky: THREE.Color | null = null;
  private envs: Partial<Record<Ambiance, THREE.Texture>> = {};

  /**
   * Reflet d'un ciel couvert ou nocturne : dégradé (zénith, horizon un peu plus clair, sol sombre)
   * passé au PMREM depuis une image équirectangulaire. `fromScene` avec un fond uni donnait un
   * zénith noir (0.7.4) : la route mouillée proche, qui reflète le haut du ciel, restait sombre.
   */
  private flatEnv(a: Ambiance, color: number): THREE.Texture {
    if (!this.envs[a]) {
      const W = 64, H = 32;
      const zen = new THREE.Color(color), hor = zen.clone().multiplyScalar(1.12), low = zen.clone().multiplyScalar(0.35);
      const px = new Float32Array(W * H * 4), c = new THREE.Color();
      for (let y = 0; y < H; y++) {
        const el = (y + 0.5) / H - 0.5; // rangée 0 = bas de l'image (v = 0) : −0,5 en bas, +0,5 en haut
        if (el >= 0) c.copy(hor).lerp(zen, Math.min(1, el * 4));
        else c.copy(hor).lerp(low, Math.min(1, -el * 10));
        for (let x = 0; x < W; x++) px.set([c.r, c.g, c.b, 1], (y * W + x) * 4);
      }
      const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.FloatType);
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.flipY = false;
      t.magFilter = t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      this.envs[a] = pmremOf(this.renderer).fromEquirectangular(t).texture;
      t.dispose();
    }
    return this.envs[a]!;
  }

  /** Réglages chiffrés de chaque ambiance (mélangés pendant les transitions). */
  private static readonly AMB: Record<Ambiance, AmbParams> = {
    jour: { sun: 3.1, sunCol: 0xffe6c2, elev: 64, hemi: 0.55, sky: 0xe2e8ee, bg: 0.95, bgCol: 0xa9c2dc, env: 0.6, fog: 0xbfcddb, near: 0.3, far: 1, exp: 0.95, mnt: 1, road: 0.93, roadCol: 0x8b8985, metal: 0, win: 0x000000, pool: 0x000000, halo: 0x000000, lamp: 0x000000, stars: 0, rain: 0, head: 0 , dome: 0, zen: 0x2f6cc4, hor: 0xbfd5ea, mist: 0 },
    soir: { sun: 3.4, sunCol: 0xff9548, elev: 79, hemi: 0.3, sky: 0xffb98a, bg: 0.5, bgCol: 0xc89a7a, env: 0.25, fog: 0xe6aa80, near: 0.2, far: 0.85, exp: 1.1, mnt: 0.75, road: 0.9, roadCol: 0x8b8985, metal: 0, win: 0x2a1a0a, pool: 0x1a120a, halo: 0x40301c, lamp: 0x553a20, stars: 0, rain: 0, head: 0 , dome: 1, zen: 0x3e5d94, hor: 0xffaa66, mist: 0.4 },
    nuit: { sun: 0.95, sunCol: 0x9db4ff, elev: 40, hemi: 0.85, sky: 0x3d518a, bg: 0.035, bgCol: 0x05070d, env: 0.5, fog: 0x0a0e1a, near: 0.15, far: 0.75, exp: 1.35, mnt: 0.12, road: 0.8, roadCol: 0x8b8985, metal: 0, win: 0xffc278, pool: 0x8a6a40, halo: 0xffc890, lamp: 0xffd9a0, stars: 0.85, rain: 0, head: 60 , dome: 0, zen: 0x0a1020, hor: 0x1a2030, mist: 0.5 },
    // Lever du jour : soleil bas et doré, brume rosée qui s'étire au loin.
    aube: { sun: 3.0, sunCol: 0xffb685, elev: 79, hemi: 0.36, sky: 0xcfd6f2, bg: 0.7, bgCol: 0xb9b2cc, env: 0.3, fog: 0xe8c6bc, near: 0.08, far: 0.72, exp: 1.05, mnt: 0.8, road: 0.93, roadCol: 0x8b8985, metal: 0, win: 0x000000, pool: 0x000000, halo: 0x000000, lamp: 0x000000, stars: 0, rain: 0, head: 0 , dome: 1, zen: 0x6d84bf, hor: 0xffc4a0, mist: 1 },
    pluie: { sun: 0.55, sunCol: 0xe8eef5, elev: 50, hemi: 0.95, sky: 0xc9d2dc, bg: 0.32, bgCol: 0x8a939c, env: 0.6, fog: 0x8f99a3, near: 0.05, far: 0.5, exp: 1.0, mnt: 0.55, road: 0.28, roadCol: 0x5c5f63, metal: 0.15, win: 0x000000, pool: 0x000000, halo: 0x000000, lamp: 0x000000, stars: 0, rain: 0.35, head: 0 , dome: 0, zen: 0x8a939c, hor: 0xa0a8b0, mist: 0.25 },
  };
  private ambNow: AmbParams = { ...World.AMB.jour };
  private trans: { from: AmbParams; to: Ambiance; t: number; dur: number; swapped: boolean } | null = null;
  /** Plan de météo automatique (null : ambiance fixe). */
  weather: WeatherStep[] | null = null;
  private weatherClock = 0;
  /** Durée d’une transition de météo (s). */
  weatherFade = 40;
  /** Appelé quand la météo change d'elle-même (annonce à l'écran). */
  onWeather?: (a: Ambiance) => void;
  /** Photo prise en arrivant au sommet d'un col (JPEG en data URL). */
  onPhoto?: (img: string, climb: Climb) => void;
  private photoPrev = NaN;
  private photoClimb: Climb | null = null;
  /** Repère le passage juste avant un sommet (12 m avant l'arche, cycliste dessous à l'image). */
  private watchSummit(): void {
    const d = this.shown;
    const prev = this.photoPrev;
    this.photoPrev = d;
    if (!Number.isFinite(prev) || !this.onPhoto || this.fly) return;
    const L = this.course.length;
    const moved = (((d - prev) % L) + L) % L;
    if (moved <= 0 || moved > 50) return;
    for (const k of this.climbs) {
      const at = (((k.top - 12 - prev) % L) + L) % L;
      if (at > 0 && at <= moved) this.photoClimb = k;
    }
  }
  /** Copie de l'image qui vient d'être rendue (à appeler juste après le rendu). */
  private capture(k: Climb): string {
    const src = this.renderer.domElement;
    const w = 960;
    const h = Math.round((w * src.height) / Math.max(1, src.width));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d')!;
    g.drawImage(src, 0, 0, w, h);
    // Légende : sommet, altitude, date.
    const grad = g.createLinearGradient(0, h - 80, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = grad;
    g.fillRect(0, h - 80, w, 80);
    g.fillStyle = '#fff';
    g.font = '700 26px Arial, sans-serif';
    g.fillText(`${this.course.name} · sommet ${Math.round(k.topAlt).toLocaleString('fr-FR')} m`, 20, h - 38);
    g.font = '500 18px Arial, sans-serif';
    g.fillText(`${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} · RiderBike`, 20, h - 14);
    return cv.toDataURL('image/jpeg', 0.82);
  }

  /** Change l'éclairage et la météo tout de suite. */
  setAmbiance(a: Ambiance): void {
    this.trans = null;
    this.ambiance = a;
    this.ambNow = { ...World.AMB[a] };
    this.applyKind(a);
    this.applyNumbers(this.ambNow);
  }

  /** Passe progressivement à une autre ambiance (dur secondes). */
  fadeTo(a: Ambiance, dur = 40): void {
    if (a === this.ambiance && !this.trans) return;
    this.trans = { from: { ...this.ambNow }, to: a, t: 0, dur, swapped: false };
  }

  private stepWeather(dt: number): void {
    if (this.weather) {
      this.weatherClock += dt;
      const want = weatherAt(this.weather, this.weatherClock);
      const target = this.trans ? this.trans.to : this.ambiance;
      if (want !== target) {
        this.fadeTo(want, this.weatherFade);
        this.onWeather?.(want);
      }
    }
    const tr = this.trans;
    if (!tr) return;
    tr.t += dt;
    const k = Math.min(1, tr.t / tr.dur);
    const e = k * k * (3 - 2 * k);
    this.ambNow = mixAmb(tr.from, World.AMB[tr.to], e);
    // Ciel, lumières, gouttes : basculent à mi-chemin.
    if (!tr.swapped && k >= 0.5) {
      tr.swapped = true;
      this.ambiance = tr.to;
      this.applyKind(tr.to);
    }
    this.applyNumbers(this.ambNow);
    if (k >= 1) this.trans = null;
  }

  private applyNumbers(P: AmbParams): void {
    const fog = this.scene.fog as THREE.Fog | null;
    const vd = this.quality.viewDistance;
    this.sun.intensity = P.sun;
    // Ciel couvert sous la pluie : ombres presque effacées (0,85 → 0,21).
    if (this.sun.castShadow) this.sun.shadow.intensity = 0.85 * (1 - Math.min(1, P.rain / 0.35) * 0.75);
    this.sun.color.setHex(P.sunCol);
    // Ombres de nuages (0.8.38) : seulement avec un vrai soleil, effacées par la pluie.
    MIST.x = P.mist * 0.8;
    CLOUD.z = Math.min(1, Math.max(0, (P.sun - 1.2) / 1.5)) * (1 - Math.min(1, P.rain / 0.35)) * 0.75;
    this.sunOffset.setFromSphericalCoords(150, THREE.MathUtils.degToRad(P.elev), THREE.MathUtils.degToRad(210));
    this.hemi.intensity = P.hemi;
    this.hemi.color.setHex(P.sky);
    this.scene.backgroundIntensity = P.bg;
    if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(P.bgCol);
    this.scene.environmentIntensity = P.env;
    if (fog) {
      fog.color.setHex(P.fog);
      // Brume (haze.ts) : `near` = distance caractéristique de la brume exponentielle.
      // 0.22.39 : basse : la brume suivait la vue (900 m) et noyait les collines à 700 m en aplat
      // pâle ; même brume qu'en moyenne, et coupure finale reculée (le terrain est construit jusqu'à
      // 1,15 × la vue + 300 m : 1 335 m ; la coupure des sommets s'arrête à 1,12 × 1,3 × 900 = 1 310 m).
      // Pixels déjà calculés : presque sans coût.
      const low = this.quality.name === 'basse';
      fog.near = (low ? Math.max(vd, 1400) : vd) * P.near * 1.8;
      // Vrai relief lointain (0.29.3) : voile trois fois plus loin, sinon les versants à 5 km viraient
      // à l'aplat bleu devant des sommets restés nets.
      fog.far = vd * P.far * (low ? 1.3 : 1);
      if (this.course.real?.horizon) fog.far = Math.max(fog.far * 3, 14000 * P.far);
    }
    this.renderer.toneMappingExposure = P.exp;
    if (this.dome) {
      const u = (this.dome.material as THREE.ShaderMaterial).uniforms;
      // Ciel propre (0.13.9) : dôme plein de jour, effacé par la pluie et la nuit.
      u.uOpacity.value = this.ownSky ? (1 - Math.min(1, P.rain / 0.35)) * (1 - Math.min(1, P.stars / 0.85)) : P.dome;
      u.uZen.value.setHex(P.zen);
      u.uHor.value.setHex(P.hor);
      u.uSunCol.value.setHex(P.sunCol);
      u.uSun.value.copy(this.sunOffset).normalize();
      this.dome.visible = u.uOpacity.value > 0.01;
      // Brume lointaine à la couleur du ciel (0.13.17), seulement avec le ciel propre.
      const zc = u.uZen.value as THREE.Color, hc = u.uHor.value as THREE.Color;
      Object.assign(SKY_ZEN, { x: zc.r, y: zc.g, z: zc.b, w: this.ownSky && this.dome.visible ? u.uOpacity.value : 0 });
      Object.assign(SKY_HOR, { x: hc.r, y: hc.g, z: hc.b });
    } else SKY_ZEN.w = 0;
    if (this.clouds) {
      const u = (this.clouds.material as THREE.ShaderMaterial).uniforms;
      u.uSun.value.copy(this.sunOffset).normalize();
      u.uSunCol.value.setHex(P.sunCol);
      u.uZen.value.setHex(P.zen);
      u.uHor.value.setHex(P.hor);
      u.uLight.value = Math.min(1.2, P.sun / 2.6);
    }
    this.flarePower = (1 - Math.min(1, P.rain / 0.35)) * (1 - Math.min(1, P.stars / 0.85)) * Math.min(1, P.sun / 3);
    this.water?.sky?.(this.skyZen.setHex(P.zen), this.skyHor.setHex(P.hor), Math.min(1, P.sun / 3));
    this.mountainMat.color.setScalar(P.mnt);
    // Route mouillée : plus lisse (reflets du ciel), plus sombre.
    this.roadMat.roughness = P.road;
    this.roadMat.color.setHex(P.roadCol);
    this.roadMat.metalness = P.metal;
    this.windowGlow?.setHex(P.win);
    // Reflet du ciel dans les vitres (0.13.8) : entre horizon et zénith, selon la lumière du jour.
    if (this.windowSky) this.windowSky.setHex(P.hor).lerp(new THREE.Color(P.zen), 0.35).multiplyScalar(0.55 * Math.min(1, 0.25 + P.sun / 3.2));
    this.traffic?.setNight(Math.min(1, P.head / 60));
    this.poolMat.color.setHex(P.pool);
    this.haloMat.color.setHex(P.halo);
    this.lampMat.emissive.setHex(P.lamp);
    if (this.stars) {
      (this.stars.material as THREE.PointsMaterial).opacity = P.stars;
      this.stars.visible = P.stars > 0.01;
    }
    this.rainAmt = P.rain;
    if (this.rain) (this.rain.material as THREE.LineBasicMaterial).opacity = P.rain;
    if (this.snow) (this.snow.material as THREE.PointsMaterial).opacity = Math.min(0.95, P.rain * 2.7);
    if (this.headlight) {
      this.headlight.intensity = P.head;
      this.headlight.visible = P.head > 0.5;
    }
  }

  /** Ce qui ne se mélange pas : ciel, reflets, objets créés à la demande. */
  private applyKind(a: Ambiance): void {
    if (this.skyBg === undefined) {
      this.skyBg = this.scene.background;
      this.skyEnv = this.scene.environment;
    }
    // La nuit, plus de reflet du ciel (les Lambert l'ignorent dans environmentIntensity).
    this.scene.environment = a === 'nuit' ? this.flatEnv('nuit', 0x0c1428) : a === 'pluie' ? this.flatEnv('pluie', 0x9aa3ab) : this.skyEnv ?? null;
    if (this.skyMesh) this.skyMesh.visible = a === 'jour' || a === 'soir' || a === 'aube';
    if (this.clouds) this.clouds.visible = a === 'jour' || a === 'soir' || a === 'aube';
    this.scene.background = a === 'pluie' || a === 'nuit' ? new THREE.Color(this.ambNow.bgCol) : this.skyBg;
    this.spray.setKind(a === 'pluie' ? 'water' : this.isCity ? 'none' : 'dust');
    for (const o of this.nightGlow) o.visible = a === 'nuit' || a === 'soir';
    if (a === 'nuit' && !this.stars) {
      const rnd = mulberry32(9);
      const pos: number[] = [];
      for (let k = 0; k < 1800; k++) {
        const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 0.9 + 0.08, rnd() * 2 - 1).normalize().multiplyScalar(9000);
        pos.push(v.x, v.y, v.z);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 }));
      this.stars.frustumCulled = false;
      this.scene.add(this.stars);
    }
    if (a === 'nuit' && !this.headlight) {
      const l = new THREE.SpotLight(0xfff4e0, 0, 45, 0.42, 0.5, 1.6);
      this.rider.group.add(l, l.target);
      l.position.set(0, 1.0, 0.6);
      l.target.position.set(0, 0, 14);
      this.headlight = l;
    }
    // Pluie : gouttes en traits autour de la caméra. 0.22.36 : chute calculée dans le shader (plus
    // de mise à jour ni d'envoi du tampon à chaque image), gouttes fixes dans le monde en plan (on les
    // traverse) ; au-dessus de la limite de la neige, flocons (points ronds qui ondulent).
    if (a === 'pluie' && !this.rain) {
      const low = this.quality.name === 'basse';
      const n = low ? 1500 : 4000;
      const pos = new Float32Array(n * 6);
      const tail = new Float32Array(n * 2);
      const rnd = mulberry32(4);
      for (let k = 0; k < n; k++) {
        const x = rnd() * 60;
        const y = rnd() * 30;
        const z = rnd() * 60;
        pos.set([x, y, z, x, y, z], k * 6);
        tail[k * 2 + 1] = 1;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aTail', new THREE.BufferAttribute(tail, 1));
      const U = this.precipU;
      const rm = new THREE.LineBasicMaterial({ color: 0xc8d2dc, transparent: true, opacity: 0, fog: false });
      rm.onBeforeCompile = (sh) => {
        sh.uniforms.uFall = U.fall;
        sh.uniforms.uCam = U.cam;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aTail;\nuniform float uFall;\nuniform vec3 uCam;')
          .replace(
            '#include <begin_vertex>',
            `vec3 transformed = vec3(mod(position.x - uCam.x, 60.0) - 30.0, mod(position.y - uFall, 30.0), mod(position.z - uCam.z, 60.0) - 30.0);
            transformed += vec3(0.03, -0.55, 0.0) * aTail;`,
          );
      };
      rm.customProgramCacheKey = () => 'rain2';
      this.rain = new THREE.LineSegments(g, rm);
      this.rain.frustumCulled = false;
      this.rain.visible = false;
      this.rain.name = 'pluie';
      this.scene.add(this.rain);
      const ns = low ? 1200 : 3000;
      const sp = new Float32Array(ns * 3);
      for (let k = 0; k < ns; k++) sp.set([rnd() * 40, rnd() * 24, rnd() * 40], k * 3);
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
      const sm = new THREE.PointsMaterial({ color: 0xf4f7fb, size: 0.12, sizeAttenuation: true, transparent: true, opacity: 0, fog: false, depthWrite: false });
      sm.onBeforeCompile = (sh) => {
        sh.uniforms.uFall = U.snowFall;
        sh.uniforms.uCam = U.cam;
        sh.uniforms.uT = U.t;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uFall;\nuniform float uT;\nuniform vec3 uCam;')
          .replace(
            '#include <begin_vertex>',
            `float ph = position.y * 1.7 + position.x * 0.31;
            vec3 transformed = vec3(mod(position.x - uCam.x, 40.0) - 20.0 + sin(uT * 0.9 + ph) * 0.35,
              mod(position.y - uFall, 24.0), mod(position.z - uCam.z, 40.0) - 20.0 + cos(uT * 0.7 + ph * 1.3) * 0.3);`,
          );
        // Flocons tout près de l'objectif : 7 px au plus (sinon de grosses taches blanches).
        sh.vertexShader = sh.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = min(gl_PointSize, 7.0);\n#include <logdepthbuf_vertex>');
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nvec2 pc = gl_PointCoord - 0.5;\nif (dot(pc, pc) > 0.25) discard;',
        );
      };
      sm.customProgramCacheKey = () => 'snowfall2';
      this.snow = new THREE.Points(sg, sm);
      this.snow.frustumCulled = false;
      this.snow.visible = false;
      this.snow.name = 'flocons';
      this.scene.add(this.snow);
    }
  }

  private spray = new Spray();
  private speedFx = new SpeedFx();
  /** Zoom d'accélération (0–1) et vitesse de l'image précédente. */
  private speedKick = 0;
  private lastKmh = 0;
  private fxDir = new THREE.Vector3();
  /** Sons d'ambiance (créés par la vue, réveillés au premier geste). */
  sound: Sounds | null = null;
  private isCity = false;
  private sprayAt = new THREE.Vector3();
  private sprayBack = new THREE.Vector3();
  private moveSpray(dt: number): void {
    if (this.spray.kind === 'none') return;
    const g = this.rider.group;
    this.sprayAt.set(0, 0, -0.5).applyMatrix4(g.matrixWorld);
    this.sprayBack.set(0, 0, -1).applyQuaternion(g.quaternion).setY(0).normalize();
    const st = this.state();
    // Par temps sec : poussière nette sur les petites routes gravillonnées, à peine visible sur l'enrobé.
    if (this.spray.kind === 'dust') this.spray.setDust((this.roadKindAt(this.shown) === 'terre' ? 1.6 : this.roadKindAt(this.shown) === 'petite' ? 1 : 0.35));
    this.spray.update(dt, this.rider.stop > 0.5 ? 0 : st.speedKmh, this.sprayAt, this.sprayBack);
  }
  /**
   * Feuilles mortes (0.22.36) : en automne, losanges qui tombent en tournoyant dans une boîte de
   * 36 × 12 × 36 m autour de la caméra (chute, dérive et rotation dans le shader ; rien à envoyer
   * par image). Plus nombreuses près des bois ; ni en ville ni en qualité basse.
   */
  private leaves: THREE.Mesh | null = null;
  private leafU = { t: { value: 0 }, cam: { value: new THREE.Vector3() } };
  private static LEAF_N = 320;
  private moveLeaves(dt: number): void {
    const want = this.season === 'automne' && this.quality.name !== 'basse' && !this.isCity && !this.fly;
    if (!want) {
      if (this.leaves) this.leaves.visible = false;
      return;
    }
    if (!this.leaves) {
      const N = World.LEAF_N;
      const pos = new Float32Array(N * 4 * 3);
      const seed = new Float32Array(N * 4 * 3);
      const cor = new Float32Array(N * 4 * 2);
      const col = new Float32Array(N * 4 * 3);
      const idx: number[] = [];
      const rnd = mulberry32(77);
      const C = [[0.62, 0.28, 0.05], [0.7, 0.45, 0.08], [0.45, 0.18, 0.05], [0.55, 0.5, 0.12], [0.36, 0.2, 0.08]];
      const corner = [[0, 1], [0.45, 0], [0, -1], [-0.45, 0]];
      for (let k = 0; k < N; k++) {
        const bx = rnd() * 36, by = rnd() * 12, bz = rnd() * 36;
        const sx = rnd(), sy = rnd(), sz = rnd();
        const c = C[Math.floor(rnd() * C.length)];
        const f = 0.8 + rnd() * 0.4;
        for (let j = 0; j < 4; j++) {
          const v = k * 4 + j;
          pos.set([bx, by, bz], v * 3);
          seed.set([sx, sy, sz], v * 3);
          cor.set(corner[j], v * 2);
          col.set([c[0] * f, c[1] * f, c[2] * f], v * 3);
        }
        idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
      g.setAttribute('aCorner', new THREE.BufferAttribute(cor, 2));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 12), 3));
      g.setIndex(idx);
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      const U = this.leafU;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uT = U.t;
        sh.uniforms.uCam = U.cam;
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute vec3 aSeed;
            attribute vec2 aCorner;
            uniform float uT;
            uniform vec3 uCam;
            vec3 lfRot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }`,
          )
          .replace(
            '#include <beginnormal_vertex>',
            `vec2 lfC = aCorner;
            vec3 lfS = aSeed;
            vec3 lfK = normalize(vec3(sin(lfS.z * 6.3), 0.6, cos(lfS.z * 6.3)));
            float lfA = uT * (1.2 + lfS.x * 2.5) + lfS.y * 6.3;
            vec3 objectNormal = lfRot(vec3(0.0, 0.0, 1.0), lfK, lfA);`,
          )
          .replace(
            '#include <begin_vertex>',
            `float lfF = uT * (0.75 + lfS.x * 0.5);
            vec3 transformed = vec3(
              mod(position.x - uCam.x + sin(uT * 0.7 + lfS.y * 6.3) * 1.1 + uT * 0.4, 36.0) - 18.0,
              mod(position.y - lfF, 12.0),
              mod(position.z - uCam.z + cos(uT * 0.55 + lfS.x * 6.3) * 1.1, 36.0) - 18.0);
            transformed += lfRot(vec3(lfC.x, lfC.y, 0.0) * 0.08, lfK, lfA);`,
          );
      };
      m.customProgramCacheKey = () => 'leaf-fall1';
      this.leaves = new THREE.Mesh(g, m);
      this.leaves.frustumCulled = false;
      this.leaves.name = 'feuilles-mortes';
      this.scene.add(this.leaves);
    }
    const share = 0.45 + 0.55 * this.spot.forest;
    const n = Math.round(World.LEAF_N * share);
    this.leaves.geometry.setDrawRange(0, n * 6);
    this.leaves.visible = n > 0;
    this.leafU.t.value = (this.leafU.t.value + dt) % 10000;
    const cp = this.camera.position;
    this.leafU.cam.value.copy(cp);
    this.leaves.position.set(cp.x, cp.y - 4, cp.z);
  }
  // 0.22.39 : volée d'oiseaux (18 × 2 triangles, un seul appel) qui tourne au-dessus et devant le
  // cycliste ; battement et vol plané calculés dans le shader. Le jour, à l'aube et le soir.
  private birds: THREE.Mesh | null = null;
  private birdU = { t: { value: 0 }, fc: { value: new THREE.Vector3() }, fd: { value: new THREE.Vector2(1, 0) }, gull: { value: 0 } };
  /** Parcours au bord de la mer : goélands (plus grands, clairs, battements lents, planent plus). */
  private static COAST = ['cap-ferrat', 'cote-basque', 'ile-de-re', 'granit-rose', 'carnac', 'cote-opale', 'mont-saint-michel', 'etretat', 'cotentin-moulin', 'piana', 'arcachon', 'lacanau', 'camargue', 'piste-arcachon'];
  private flock = { ax: NaN, az: NaN, th: 0, y: 0, r: 55, dir: 1 };
  private static BIRD_N = 18;
  private moveBirds(dt: number): void {
    const want = this.ambiance === 'jour' || this.ambiance === 'aube' || this.ambiance === 'soir';
    if (!want) {
      if (this.birds) this.birds.visible = false;
      return;
    }
    if (!this.birds) {
      const U0 = this.birdU;
      const N = World.BIRD_N;
      const off = new Float32Array(N * 4 * 3);
      const b = new Float32Array(N * 4 * 4);
      const idx: number[] = [];
      const rnd = mulberry32(91);
      // Corps (avant, arrière) et bouts d'ailes : x en demi-envergure, z le long du corps.
      const V = [[0, 0.22], [0, -0.16], [-1, -0.06], [1, -0.06]];
      for (let k = 0; k < N; k++) {
        // Volée lâche : un peu en V vers l'arrière, dispersée.
        const row = Math.floor(k / 2), side = k % 2 ? 1 : -1;
        const ox = side * (row * 1.6 + rnd() * 2.5) + (rnd() - 0.5) * 3, oz = -row * 2.2 + (rnd() - 0.5) * 4, oy = (rnd() - 0.5) * 3;
        const seed = rnd(), span = 0.36 + rnd() * 0.12;
        for (let j = 0; j < 4; j++) {
          const v = k * 4 + j;
          off.set([ox, oy, oz], v * 3);
          b.set([V[j][0] * span, V[j][1], seed, Math.abs(V[j][0])], v * 4);
        }
        idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 3, k * 4 + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 12), 3));
      g.setAttribute('aOff', new THREE.BufferAttribute(off, 3));
      g.setAttribute('aB', new THREE.BufferAttribute(b, 4));
      g.setIndex(idx);
      const gull = World.COAST.includes(this.course.real?.id ?? '');
      U0.gull.value = gull ? 1 : 0;
      const m = new THREE.MeshBasicMaterial({ color: gull ? 0x7e8287 : 0x1c1d20, side: THREE.DoubleSide });
      const U = this.birdU;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uT = U.t;
        sh.uniforms.uFc = U.fc;
        sh.uniforms.uFd = U.fd;
        sh.uniforms.uGull = U.gull;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 aOff;\nattribute vec4 aB;\nuniform float uT;\nuniform vec3 uFc;\nuniform vec2 uFd;\nuniform float uGull;')
          .replace(
            '#include <begin_vertex>',
            `float bdS = aB.z;
            float bdFl = sin(uT * mix(8.0 + bdS * 3.0, 4.2 + bdS * 1.5, uGull) + bdS * 40.0);
            float bdGl = smoothstep(mix(0.2, -0.3, uGull), mix(0.6, 0.1, uGull), sin(uT * 0.35 + bdS * 9.0));
            float bdWy = mix(bdFl * 0.38, 0.06, bdGl) * aB.w;
            vec3 bdO = aOff + vec3(sin(uT * 0.6 + bdS * 20.0) * 1.4, sin(uT * 0.9 + bdS * 13.0) * 0.7 + bdFl * 0.04 * (1.0 - bdGl), cos(uT * 0.5 + bdS * 7.0) * 1.4);
            vec3 bdP = bdO * (1.0 + uGull * 0.8) + vec3(aB.x, bdWy, aB.y) * (1.0 + uGull * 0.5);
            vec3 bdF = vec3(uFd.x, 0.0, uFd.y), bdR = vec3(-uFd.y, 0.0, uFd.x);
            vec3 transformed = uFc + bdR * bdP.x + vec3(0.0, bdP.y, 0.0) + bdF * bdP.z;`,
          );
      };
      m.customProgramCacheKey = () => 'birds2';
      this.birds = new THREE.Mesh(g, m);
      this.birds.frustumCulled = false;
      this.birds.name = 'oiseaux';
      this.scene.add(this.birds);
    }
    this.birds.visible = true;
    const F = this.flock, cp = this.camera.position;
    // Point d'ancrage 90 m devant la caméra, rejoint à 7 m/s au plus (la volée suit sans sauter).
    const dx = this.pt.dx, dz = this.pt.dz;
    const tx = cp.x + dx * 90, tz = cp.z + dz * 90;
    if (!Number.isFinite(F.ax) || Math.hypot(F.ax - cp.x, F.az - cp.z) > 900) {
      F.ax = tx; F.az = tz; F.th = Math.random() * 6.28; F.y = cp.y + 30;
    }
    const ex = tx - F.ax, ez = tz - F.az, el = Math.hypot(ex, ez);
    const st = Math.min(el, 7 * dt);
    if (el > 1e-3) { F.ax += (ex / el) * st; F.az += (ez / el) * st; }
    F.y += (cp.y + 28 + 8 * Math.sin(F.th * 0.5) - F.y) * Math.min(1, dt * 0.2);
    F.th += (F.dir * 10.5 / F.r) * dt;
    const c = Math.cos(F.th), sn = Math.sin(F.th);
    this.birdU.fc.value.set(F.ax + c * F.r, F.y, F.az + sn * F.r);
    this.birdU.fd.value.set(-sn * F.dir, c * F.dir);
    this.birdU.t.value = (this.birdU.t.value + dt) % 10000;
  }
  // 0.22.40 : montgolfières (balloons.ts) au-dessus de quelques régions, le matin et le jour.
  private balloons: Balloons | null = null;
  private moveBalloons(dt: number): void {
    const want = BALLOON_COURSES.includes(this.course.real?.id ?? '') && (this.ambiance === 'jour' || this.ambiance === 'aube');
    if (!want) {
      if (this.balloons) this.balloons.group.visible = false;
      return;
    }
    if (!this.balloons) {
      this.balloons = new Balloons();
      this.scene.add(this.balloons.group);
    }
    this.balloons.group.visible = true;
    this.balloons.update(dt, this.camera.position, this.pt.dx, this.pt.dz, this.heightAt);
  }
  // 0.22.41 : fumée des cheminées (points doux qui montent, grossissent et s'effacent, poussés par
  // le vent), un seul appel ; hiver (sauf pluie) et soirs/aubes d'automne, hors basse.
  private smokeSpots: [number, number, number][] = [];
  private smoke: THREE.Points | null = null;
  private smokeU = { t: { value: 0 } };
  private static SMOKE_WHITE = new THREE.Color(0x6c7078);
  private moveSmoke(dt: number): void {
    const a = this.ambiance;
    const want = this.smokeSpots.length > 0 && this.quality.name !== 'basse' && a !== 'pluie' &&
      (this.season === 'hiver' || (this.season === 'automne' && (a === 'soir' || a === 'aube' || a === 'nuit')));
    if (!want) {
      if (this.smoke) this.smoke.visible = false;
      return;
    }
    if (!this.smoke) {
      const P = 9;
      const n = this.smokeSpots.length * P;
      const pos = new Float32Array(n * 3), sm = new Float32Array(n * 2);
      this.smokeSpots.forEach(([x, y, z], i) => {
        const seed = hash01(i * 17 + 5);
        for (let k = 0; k < P; k++) {
          pos.set([x, y, z], (i * P + k) * 3);
          sm.set([k / P, seed], (i * P + k) * 2);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSm', new THREE.BufferAttribute(sm, 2));
      const m = new THREE.PointsMaterial({ color: 0xcfd0d0, size: 2.4, sizeAttenuation: true, transparent: true, opacity: 0.78, fog: false, depthWrite: false });
      const U = this.smokeU;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uT = U.t;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec2 aSm;\nuniform float uT;\nvarying float vSmA;')
          .replace(
            '#include <begin_vertex>',
            `float smL = fract(uT * (0.075 + aSm.y * 0.03) + aSm.x + aSm.y * 7.0);
            vec3 transformed = position + vec3(0.9, 0.0, 0.45) * smL * smL * 3.2
              + vec3(sin(uT * 0.5 + aSm.y * 30.0) * 0.4, smL * 11.0, cos(uT * 0.4 + aSm.y * 20.0) * 0.4) * smL;
            float smS = 0.5 + smL * 2.6;
            vSmA = (1.0 - smL) * smoothstep(0.0, 0.12, smL);`,
          )
          .replace('gl_PointSize = size;', 'gl_PointSize = size * smS;')
          .replace('#include <logdepthbuf_vertex>', 'vSmA *= 1.0 - smoothstep(260.0, 460.0, -mvPosition.z);\ngl_PointSize = min(gl_PointSize, 96.0);\n#include <logdepthbuf_vertex>');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vSmA;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec2 smP = gl_PointCoord - 0.5;
            float smD = dot(smP, smP) * 4.0;
            if (smD > 1.0 || vSmA < 0.01) discard;
            diffuseColor.a *= vSmA * (1.0 - smD);`,
          );
      };
      m.customProgramCacheKey = () => 'chimney-smoke1';
      this.smoke = new THREE.Points(g, m);
      this.smoke.frustumCulled = false;
      this.smoke.name = 'fumees';
      this.scene.add(this.smoke);
    }
    this.smoke.visible = true;
    // Couleur : gris clair teinté par l'ambiance (orangée le soir, sombre la nuit).
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) (this.smoke.material as THREE.PointsMaterial).color.copy(fog.color).lerp(World.SMOKE_WHITE, a === "nuit" ? 0.15 : 0.72);
    this.smokeU.t.value = (this.smokeU.t.value + dt) % 10000;
  }
  // 0.22.43 : traînées d'avions (contrail.ts), ciel calculé seulement (pas en basse).
  private contrails: Contrails | null = null;
  private static TRAIL_WHITE = new THREE.Color(0xf4f6f8);
  private trailCol = new THREE.Color();
  private moveContrails(dt: number): void {
    if (this.quality.name === 'basse' || !this.clouds) return;
    if (!this.contrails) {
      this.contrails = new Contrails(Math.round(this.course.length) + 3);
      this.scene.add(this.contrails.mesh);
    }
    const a = this.ambiance;
    const on = a === 'jour' || a === 'aube' || a === 'soir' ? 1 : 0;
    const fog = this.scene.fog as THREE.Fog | null;
    this.trailCol.copy(World.TRAIL_WHITE);
    if (fog && a !== 'jour') this.trailCol.lerp(fog.color, 0.45);
    this.contrails.update(dt, this.camera.position, on, this.trailCol);
  }
  private moveRain(dt: number): void {
    const r = this.rain;
    if (!r) return;
    const cp = this.camera.position;
    // Neige au-dessus de la limite (avec 60 m de marge : il neige un peu plus bas qu'il n'en reste).
    const snowing = cp.y > SNOW_Y.value - 60;
    const on = this.rainAmt > 0.01;
    r.visible = on && !snowing;
    if (this.snow) this.snow.visible = on && snowing;
    if (!on) return;
    const U = this.precipU;
    U.fall.value = (U.fall.value + 9 * dt) % 3000;
    U.snowFall.value = (U.snowFall.value + 1.1 * dt) % 2400;
    U.t.value = (U.t.value + dt) % 10000;
    U.cam.value.copy(cp);
    // Le nuage de gouttes est centré sur la caméra (au sol) ; le shader le replie autour d'elle.
    r.position.set(cp.x, cp.y - 12, cp.z);
    this.snow?.position.set(cp.x, cp.y - 8, cp.z);
  }
  /** Voie du cycliste (m à droite de l'axe) et aspiration (0–1) derrière un cycliste IA. */
  private uLane = LANE;
  /** Voie de repos du cycliste (0.21.0) : 1,5 m à droite, plus près du milieu sur un chemin étroit. */
  private laneBase(): number {
    const c = this.course;
    if (!this.halfW.length) return LANE;
    const i = Math.round(this.shown / c.ds) % c.n;
    return Math.min(LANE, Math.max(0.3, this.halfW[i] - 0.85));
  }
  /** Guidon (0.8.59) : angle reçu de RiderBike Control (degrés, positif à droite), heure de réception. */
  private steerDeg = 0;
  private steerAt = -1e9;
  /** Vitesse latérale du cycliste (m/s), pour orienter le vélo dans le sens du déplacement. */
  private latV = 0;
  setSteer(deg: number): void {
    this.steerDeg = deg;
    this.steerAt = performance.now();
  }
  /** Angle du guidon (degrés, positif à droite) s'il est actif, sinon null (Balade libre, 0.9.0). */
  steerNow(): number | null {
    return this.steering() ? this.steerDeg : null;
  }
  /** Guidon actif : une valeur reçue récemment (sinon placement automatique dans le peloton). */
  steering(): boolean {
    return performance.now() - this.steerAt < STEER_TIMEOUT;
  }
  /** Demi-largeur de la chaussée par échantillon (m). */
  halfW = new Float32Array(0);
  /** Traversée de bourg (0 à 1) : maisons au bord de la route, trottoir pavé. */
  town = new Float32Array(0);
  draft = 0;
  /** Montées repérées sur le parcours (public, arche, distance au sommet). */
  climbs: Climb[] = [];
  /** Position du cycliste pour l'animation du public. */
  private colRider = { value: new THREE.Vector3(1e9, 0, 0) };
  private cols: ColSet | null = null;
  /** Montée en cours : distance au sommet (m), ou null. */
  climbAt(distance: number): { toTop: number; climb: Climb } | null {
    const L = this.course.length;
    for (const k of this.climbs) {
      const len = (((k.top - k.start) % L) + L) % L;
      const off = (((distance - k.start) % L) + L) % L;
      if (off <= len) return { toTop: len - off, climb: k };
    }
    return null;
  }
  /** Saison affichée (0.6.16) : feuillage, herbe, sol, neige, feuilles mortes. */
  /** Boucle fermée (arrivée = départ) et position de la ligne d'arrivée (m). */
  loop = true;
  finishD = 0;
  season: Season = currentSeason();
  private leafMats: (THREE.MeshLambertMaterial | THREE.MeshDepthMaterial)[] = [];
  private grassMats: THREE.MeshLambertMaterial[] = [];
  private leafTint = { value: new THREE.Vector3(1, 1, 1) };
  private bloom = { value: 0 };
  /** Hiver (0.8.40) : feuillus dénudés (ramure gris-brun), chênes aux feuilles sèches. */
  private bare = { value: 0 };
  setSeason(s: Season, noBake = false): void {
    this.season = s;
    const L = SEASON_LOOK[s];
    for (const m of this.leafMats) {
      m.alphaTest = L.leafCut;
    }
    for (const m of this.grassMats) m.color.setRGB(...L.grass);
    this.leafTint.value.set(...L.leaf);
    this.bloom.value = L.bloom > 0.5 ? 1 : 0;
    this.bare.value = s === 'hiver' ? 1 : 0;
    CROWD_COLD.value = s === 'hiver' ? 1 : s === 'ete' ? 0 : 0.5;
    SEASON_U.uSeaTint.value.set(...L.ground);
    SEASON_U.uSnowY.value = Number.isFinite(L.snow) ? L.snow * this.course.vis : 1e9;
    SEASON_U.uLitter.value = L.litter;
    SEASON_U.uCrop.value = s === 'hiver' ? 0 : s === 'printemps' ? 1 : s === 'ete' ? 2 : 3;
    this.bales?.setSeason(s);
    if (!noBake) this.impAtlas?.rebake();
  }
  /** Lieu autour du cycliste pour les sons (0.8.38), relevé deux fois par seconde. */
  private spot = { sea: 0, forest: 0, town: 0, bridge: 0, t: 0 };
  private static readonly PLACE_R = [[0, 0], [45, 0], [-45, 0], [0, 45], [0, -45], [90, 90], [-90, 90], [90, -90], [-90, -90], [150, 0], [-150, 0], [0, 150], [0, -150]] as const;
  private static readonly PLACE_W = [3, 2, 2, 2, 2, 1, 1, 1, 1, 0.6, 0.6, 0.6, 0.6];
  private placeAt(distance: number, dt: number): typeof this.spot {
    const P = this.spot;
    P.t -= dt;
    if (P.t > 0) return P;
    P.t = 0.5;
    const c = this.course;
    const pos = this.rider.group.position;
    const kinds = World.PLACE_R.map(([dx, dz]) => c.surface(pos.x + dx, pos.z + dz));
    P.sea = Math.min(1, shareOf(kinds, World.PLACE_W, 'eau') * 2.2);
    P.forest = Math.min(1, shareOf(kinds, World.PLACE_W, 'foret') * 1.6);
    const n = c.x.length;
    const i = ((Math.round(distance / c.ds) % n) + n) % n;
    P.town = this.isCity ? 1 : this.town.length ? Math.min(1, this.town[i] ?? 0) : 0;
    P.bridge = c.bridge[i] ? 1 : 0;
    return P;
  }
  /** Distance (m) au troupeau le plus proche du cycliste. */
  private herdNear(): number {
    let best = Infinity;
    const p = this.rider.group.position;
    for (const h of this.herdCenters) best = Math.min(best, Math.hypot(h.x - p.x, h.z - p.z));
    return best;
  }
  /** Densité du public autour du cycliste (0–1) : haut des cols, comme le décor de `col.ts`. */
  crowdLevel(distance: number): number {
    const at = this.climbAt(distance);
    const L = this.course.length;
    // Juste après le sommet (barrières, arche) : encore du monde.
    for (const k of this.climbs) {
      const past = (((distance - k.top) % L) + L) % L;
      if (past < 60) return 1 - past / 120;
    }
    if (!at || this.course.real?.id === 'vtt-emparis') return 0;
    const len = (((at.climb.top - at.climb.start) % L) + L) % L;
    const crowdLen = Math.min(1500, len * 0.6);
    if (at.toTop > crowdLen) return 0.05;
    const t = 1 - at.toTop / crowdLen;
    return 0.15 + 0.85 * t * t;
  }
  /** Revêtement sous le cycliste (résistance au roulement) : bourg, petite route, pont ou route. */
  roadKindAt(distance: number): RoadKind {
    const c = this.course;
    if (!this.halfW.length) return this.isCity ? 'bourg' : 'route';
    const i = ((Math.round(distance / c.ds) % c.n) + c.n) % c.n;
    if (c.bridge[i]) return 'pont';
    if (c.cobbles[i] === 2) return 'terre';
    if (c.cobbles[i]) return 'paves';
    if (this.isCity || this.town[i] >= 0.5) return 'bourg';
    if (this.halfW[i] < 3) return 'petite';
    return 'route';
  }
  /** Chaussée mouillée (pluie). */
  get wet(): boolean {
    return this.ambiance === 'pluie';
  }
  /** Nombre de cyclistes IA (réglé avant `build`). */
  botCount = 6;
  /** Partenaires choisis avant de rouler (0 à 3). */
  partners: PartnerSetup = { count: 0, pace: 0.7 };
  bots: Bots | null = null;
  /** Fantôme (0.13.0) : position (m sur le parcours), vitesse et cadence de la meilleure sortie, ou null. */
  ghostAt: (() => { d: number; kmh: number; cad: number } | null) | null = null;
  private ghost: Rider | null = null;
  private headTmp = new THREE.Vector3();
  private ghostMeshes = -1;
  private ghostLean = 0;
  /**
   * Course simulée (0.8.0), réglée avant `build` : le peloton remplace les cyclistes de passage.
   * `raceStart` = position sur le parcours de la ligne de départ ; `raceUser` = l'utilisateur.
   */
  race: Race | null = null;
  raceStart = 0;
  raceUser: (() => { raced: number; speedKmh: number; kg: number }) | null = null;
  /** Porteurs actuels des maillots (0.8.6). */
  private jerseyHolders = new Map<string, number | 'user'>();
  /**
   * Maillots distinctifs de course : vert (sprints) et à pois (sommets) portés par les avatars,
   * l'utilisateur compris. Un coureur qui a les deux porte le vert.
   */
  setRaceJerseys(green: number | 'user' | null, kom: number | 'user' | null, yellow: number | 'user' | null = null): void {
    const want = new Map<number | 'user', { color: string; pattern: string; color2: string }>();
    // Ordre de priorité : jaune, puis vert, puis à pois (un coureur ne porte qu'un maillot).
    if (kom !== null) want.set(kom, { color: '#f6f6f2', pattern: 'pois', color2: '#d4202a' });
    if (green !== null) want.set(green, { color: '#22a84a', pattern: 'uni', color2: '#f2f2f2' });
    if (yellow !== null) want.set(yellow, { color: '#f5c518', pattern: 'uni', color2: '#f2f2f2' });
    const key = (id: number | 'user') => String(id);
    const riderOf = (id: number | 'user') => (id === 'user' ? this.rider : this.bots?.riders[id] ?? null);
    // Rendre leur tenue à ceux qui ne portent plus de maillot ou en changent.
    for (const [k, id] of this.jerseyHolders) {
      const w = want.get(id);
      if (!w || JSON.stringify(w) !== k.split('|')[1]) {
        riderOf(id)?.setJersey(null);
        this.jerseyHolders.delete(k);
      }
    }
    for (const [id, w] of want) {
      const k = `${key(id)}|${JSON.stringify(w)}`;
      if (this.jerseyHolders.has(k)) continue;
      riderOf(id)?.setJersey(w);
      this.jerseyHolders.set(k, id);
    }
  }

  /** Position sur le parcours d'une distance de course (tours enchaînés sur une boucle). */
  racePos(raced: number): number {
    const L = this.course.length;
    const d = this.raceStart + raced;
    return this.course.closed ? ((d % L) + L) % L : Math.max(0, Math.min(L - 0.5, d));
  }
  /** Voitures (0.6.16). */
  traffic: Traffic | null = null;
  private carFrustum = new THREE.Frustum();
  /** Position de la caméra pour le shader d'ombre des feuilles (0.22.7). */
  private eyeU = { value: new THREE.Vector3() };
  private carPv = new THREE.Matrix4();
  /** Centres des troupeaux (cloches). */
  private herdCenters: THREE.Vector3[] = [];
  private water: Water | null = null;
  private buildingMeshes: THREE.Mesh[] = [];
  /** Tronçons d'arbres détaillés et lointains, masqués selon la distance (0.7.0). */
  private vegMeshes: THREE.InstancedMesh[] = [];
  /** Remplissage des rangs de vigne autour de la caméra (0.22.0, `buildVines`). */
  private vineUpdate: ((cam: THREE.Vector3) => void) | null = null;
  /** Objets absents des reflets de l'eau (0.22.0), relevés une fois le monde construit. */
  private noRefl: THREE.Object3D[] | null = null;
  /**
   * 0.22.0 : le reflet des lacs et du bassin redessinait toute la scène une image sur deux (Cap
   * Ferrat : ≈ 200 appels par reflet). Masqués pendant le reflet : ce qui est au ras de la route et
   * ne se voit pas dans l'eau (chaussée, bordures, accotements, rues, mobilier, voitures, herbes).
   * Gardés : relief, bâtiments, arbres, rochers, monuments, cycliste. Aussi masqués : les reflets
   * d'objectif du soleil (`soleil`, calculés pour la caméra principale) et les noms des cyclistes.
   */
  private mirrorHidden(): THREE.Object3D[] {
    if (!this.noRefl) {
      const list: THREE.Object3D[] = [];
      this.scene.traverse((o) => {
        if (((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite || o.name === 'soleil') && NO_REFLECT.test(o.name)) list.push(o);
      });
      this.noRefl = list;
    }
    return this.noRefl;
  }
  /**
   * 0.22.0 : un lot par essence et par partie (`VegPool`), instances gardées à part par case de
   * 300 m et recopiées triées par distance à la caméra : seules celles devant (`VEG_BACK`) et à
   * moins de `lodNear` + 20 m sont dessinées (`count`), et pour l'ombre seulement celles à moins de
   * `VEG_SHADOW_R`. Avant, un lot par case, envoyé en entier (jusqu'à ≈ 600 m, replié dans le
   * shader au-delà de `lodNear`) dans les deux passages.
   */
  private vegData = new Map<THREE.InstancedMesh, VegPool>();
  /** Direction horizontale de la caméra (tri des arbres, 0.22.0). */
  private vegFwd = new THREE.Vector3(0, 0, -1);

  private trackVeg(mesh: THREE.InstancedMesh, cells: VegCell[], r = 0): void {
    const n = mesh.count;
    const m = (mesh.instanceMatrix.array as Float32Array).slice(0, n * 16);
    const c = mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice(0, n * 3) : null;
    const p = new Float32Array(n * 3);
    for (let j = 0; j < n; j++) (p[j * 3] = m[j * 16 + 12], p[j * 3 + 1] = m[j * 16 + 13], p[j * 3 + 2] = m[j * 16 + 14]);
    const data: VegPool = { r, p, m, c, cells, lx: Infinity, lz: Infinity, fx: 0, fz: 0, main: 0, shadow: 0, order: new Uint32Array(n), d: new Float32Array(n) };
    this.vegData.set(mesh, data);
    mesh.count = 0;
    mesh.visible = false;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    mesh.onBeforeShadow = () => { mesh.count = data.shadow; };
    mesh.onAfterShadow = () => { mesh.count = data.main; };
  }

  /**
   * Remplit le lot d'une essence (0.22.0) quand la caméra a bougé de `VEG_RESORT` m : instances des
   * cases à portée, à moins de `lodNear` + marge, triées par distance ; l'ombre ne reçoit que
   * celles à moins de `VEG_SHADOW_R` (le début du tampon).
   */
  /**
   * 0.22.2 : herbes, fleurs et sous-bois réunis en un lot par géométrie et matériau (au lieu d'un
   * par tronçon de ≈ 600 m, 8 à 10 appels), remplis autour de la caméra comme les arbres
   * (`compactVeg`, portée `GRASS_R`) ; chaque ancien lot devient une case.
   */
  private poolGrass(): void {
    const groups = new Map<string, THREE.InstancedMesh[]>();
    for (const g of this.grassMeshes) {
      const key = g.geometry.uuid + (g.material as THREE.Material).uuid;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(g);
    }
    const out: THREE.InstancedMesh[] = [];
    const mt = new THREE.Matrix4();
    const col = new THREE.Color();
    for (const list of groups.values()) {
      const total = list.reduce((a, g) => a + g.count, 0);
      if (!total) continue;
      const first = list[0];
      const mesh = new THREE.InstancedMesh(first.geometry, first.material, total);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const cells: VegCell[] = [];
      let at = 0;
      for (const g of list) {
        const bs = g.boundingSphere ?? (g.computeBoundingSphere(), g.boundingSphere!);
        cells.push({ cx: bs.center.x, cz: bs.center.z, r: bs.radius, a: at, b: at + g.count });
        for (let j = 0; j < g.count; j++, at++) {
          g.getMatrixAt(j, mt);
          mesh.setMatrixAt(at, mt);
          if (g.instanceColor) {
            g.getColorAt(j, col);
            mesh.setColorAt(at, col);
          }
        }
        this.scene.remove(g);
        g.dispose();
      }
      mesh.name = first.name;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.customDepthMaterial = first.customDepthMaterial;
      this.scene.add(mesh);
      this.trackVeg(mesh, cells, GRASS_R * this.quality.detail);
      out.push(mesh);
    }
    this.grassMeshes = out;
  }

  private compactVeg(mesh: THREE.InstancedMesh, cam: THREE.Vector3): void {
    const v = this.vegData.get(mesh);
    if (!v) return;
    const f = this.vegFwd;
    if ((cam.x - v.lx) ** 2 + (cam.z - v.lz) ** 2 < VEG_RESORT * VEG_RESORT && f.x * v.fx + f.z * v.fz > VEG_TURN) return;
    v.lx = cam.x;
    v.lz = cam.z;
    v.fx = f.x;
    v.fz = f.z;
    const R = v.r || this.lodNear + VEG_RESORT + 8;
    const keep = R * R;
    const shadowR = (VEG_SHADOW_R * this.quality.detail) ** 2;
    // Herbes (0.22.3) : pas de touffes vertes en pleine neige (bord de la couche ≈ ±35 m).
    const snowCut = v.r ? SEASON_U.uSnowY.value + 15 : Infinity;
    let k = 0;
    for (const cl of v.cells) {
      if (Math.hypot(cl.cx - cam.x, cl.cz - cam.z) - cl.r > R) continue;
      for (let j = cl.a; j < cl.b; j++) {
        const rx = v.p[j * 3] - cam.x;
        const rz = v.p[j * 3 + 2] - cam.z;
        // Derrière la caméra (au-delà de `VEG_BACK` m) : ni vu, ni dans la zone d'ombre (centrée devant).
        if (rx * f.x + rz * f.z < -VEG_BACK || v.p[j * 3 + 1] > snowCut) continue;
        const dd = rx * rx + (v.p[j * 3 + 1] - cam.y) ** 2 + rz * rz;
        if (dd < keep) { v.d[j] = dd; v.order[k++] = j; }
      }
    }
    const ord = v.order.subarray(0, k).sort((a, b) => v.d[a] - v.d[b]);
    const dst = mesh.instanceMatrix.array as Float32Array;
    const dc = mesh.instanceColor?.array as Float32Array | undefined;
    let sh = 0;
    for (let q = 0; q < k; q++) {
      const j = ord[q];
      dst.set(v.m.subarray(j * 16, j * 16 + 16), q * 16);
      if (dc && v.c) dc.set(v.c.subarray(j * 3, j * 3 + 3), q * 3);
      if (v.d[j] < shadowR) sh = q + 1;
    }
    v.main = k;
    v.shadow = sh;
    mesh.count = k;
    mesh.visible = k > 0;
    // Sphère englobante = disque gardé autour de la caméra (test du champ par three).
    mesh.boundingSphere!.center.set(cam.x, cam.y, cam.z);
    mesh.boundingSphere!.radius = R + 30;
    if (k) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, k * 16);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, k * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  private farMeshes: THREE.InstancedMesh[] = [];
  /** Planche des arbres lointains (0.18.8). */
  private impAtlas: ImpostorAtlas | null = null;
  /** Photo IGN HD gardée pour le sol lointain (0.18.8). */
  private orthoTex: THREE.Texture | null = null;
  /** Accotements (0.13.22) : masqués au-delà du brouillard (une ligne droite les dessinait sur 14 km). */
  private stripMeshes: THREE.Mesh[] = [];
  /** Accotements en deux versions (0.22.0) : détaillée près, allégée au loin. */
  private stripLods: { near: THREE.Mesh; far: THREE.Mesh }[] = [];
  /** Rues voisines (0.13.22) : masquées au-delà de 600 m. */
  private streetMeshes: THREE.Mesh[] = [];
  private rockMeshes: THREE.InstancedMesh[] = [];
  private grassMeshes: THREE.InstancedMesh[] = [];
  /** Clôtures (0.8.47) : cachées au-delà de 260 m. */
  private fenceMeshes: THREE.Mesh[] = [];
  /** Voitures garées par cases (0.13.15) : cachées au-delà de `PARKED_FAR`. */
  private parkedMeshes: THREE.Mesh[] = [];
  private roadsides: Roadside[] = [];
  /** Petits objets par cases (0.21.0) : maillage et distance au-delà de laquelle il est masqué. */
  private nearMeshes: { m: THREE.InstancedMesh; far: number }[] = [];
  private bales: BaleSet | null = null;
  /** Glissières et parapets (0.21.0), masqués au-delà de 500 m. */
  private railMeshes: THREE.Mesh[] = [];

  /**
   * Instances réparties en cases de `cell` m (0.21.0) : un objet posé sur tout le parcours dans un
   * seul InstancedMesh était dessiné en entier (et dans la carte d'ombre) à chaque image.
   */
  private cellInstances(list: THREE.Matrix4[], geo: THREE.BufferGeometry, mat: THREE.Material, name: string, far: number, shadow: boolean, cell = 300): void {
    const groups = new Map<string, THREE.Matrix4[]>();
    const e = new THREE.Vector3();
    for (const mt of list) {
      e.setFromMatrixPosition(mt);
      const k = `${Math.floor(e.x / cell)},${Math.floor(e.z / cell)}`;
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      g.push(mt);
    }
    for (const g of groups.values()) {
      const im = new THREE.InstancedMesh(geo, mat, g.length);
      g.forEach((mt, j) => im.setMatrixAt(j, mt));
      im.computeBoundingSphere();
      im.name = name;
      im.castShadow = shadow;
      this.scene.add(im);
      this.nearMeshes.push({ m: im, far });
    }
  }
  private clearRoad(road: (x: number, z: number) => { d: number; i: number }, c: Course): void {
    const on = (x: number, y: number, z: number, margin = 0.2) => {
      const nr = road(x, z);
      return nr.i >= 0 && nr.d < this.halfW[nr.i]! + margin && Math.abs(y - c.y[nr.i]!) < 4;
    };
    // Voitures en circulation et peinture au sol : sur la chaussée, c'est voulu.
    // Voitures garées et leurs roues : à cheval sur le bord exprès, filtrées entières à la source.
    const keep = /^(voitures|roues|ralentisseurs|zone-20|reperes-route|public)/;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const mt = new THREE.Matrix4();
    this.scene.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh || !m.name || keep.test(m.name)) return;
      const veg = this.vegData.get(m);
      if (veg) {
        // Arbres et herbes : position rejetée à l'infini, jamais retenue par `compactVeg`.
        for (let j = 0; j * 3 < veg.p.length; j++) if (on(veg.p[j * 3]!, veg.p[j * 3 + 1]!, veg.p[j * 3 + 2]!, /^arbres/.test(m.name) ? 0.6 : 0.2)) veg.p[j * 3 + 1] = 1e9;
        return;
      }
      for (let k = 0; k < m.count; k++) {
        m.getMatrixAt(k, mt);
        const e = mt.elements;
        if (on(e[12]!, e[13]!, e[14]!)) m.setMatrixAt(k, zero);
      }
    });
  }
  private lodNear = 240;
  /** Temps commun des animations (vent, eau). */
  private wind = { value: 0 };
  /** Caméra : 0 derrière, 1 côté, 2 face, 3 haute, 4 cockpit (yeux du cycliste). */
  view = 0;
  /** Survol du parcours (caméra drone, sans cycliste) : position, vitesse (m/s), pause. */
  fly: { d: number; speed: number; paused: boolean } | null = null;
  private flyPos = new THREE.Vector3();
  private flyLook = new THREE.Vector3();
  private flyInit = false;

  /** Fin du survol : le cycliste revient, caméra de poursuite. */
  endFly(): void {
    this.fly = null;
    this.rider.group.visible = true;
    this.camInit = false;
    this.shown = NaN;
    this.resetOrbit();
  }

  /** Caméra du survol : en hauteur derrière le point survolé, regard vers l'avant du tracé. */
  private placeFly(dt: number): void {
    const f = this.fly!;
    const c = this.course;
    const L = c.length;
    const closed = Math.hypot(c.x[0] - c.x[c.n - 1], c.z[0] - c.z[c.n - 1]) < 4 * c.ds;
    if (!f.paused && dt > 0) {
      f.d += f.speed * dt;
      if (closed) f.d = ((f.d % L) + L) % L;
      else if (f.d >= L - 1) {
        f.d = L - 1;
        f.paused = true;
      }
    }
    f.d = Math.max(0, Math.min(L - 0.01, f.d));
    this.shown = f.d;
    const p = c.at(f.d, this.pt);
    const r = this.rider.group;
    r.visible = false;
    r.position.set(p.x, p.y, p.z);
    this.contact.visible = false;
    this.colRider.value.copy(r.position);
    // Direction moyenne du tracé sur ±80 m (la caméra ne suit pas chaque lacet).
    const a = c.at(closed ? f.d - 80 : Math.max(0, f.d - 80));
    const b = c.at(closed ? f.d + 80 : Math.min(L - 0.01, f.d + 80));
    let hx = b.x - a.x;
    let hz = b.z - a.z;
    const hl = Math.hypot(hx, hz);
    if (hl < 1) {
      hx = p.dx;
      hz = p.dz;
    } else {
      hx /= hl;
      hz /= hl;
    }
    const dist = 85 * this.zoom;
    const yaw = this.orbitYaw;
    const ox = -(hx * Math.cos(yaw) - hz * Math.sin(yaw)) * dist;
    const oz = -(hz * Math.cos(yaw) + hx * Math.sin(yaw)) * dist;
    const height = (44 + this.orbitPitch * 40) * this.zoom;
    const want = new THREE.Vector3(p.x + ox, 0, p.z + oz);
    want.y = Math.max(p.y + height, this.heightAt(want.x, want.z) + 14);
    // Ni derrière une crête.
    for (const t of [0.25, 0.5, 0.75]) {
      const g = this.heightAt(want.x + (p.x - want.x) * t, want.z + (p.z - want.z) * t) + 6;
      const py = want.y + (p.y - want.y) * t;
      if (py < g) want.y += (g - py) / (1 - t);
    }
    const ahead = c.at(closed ? f.d + 45 : Math.min(L - 0.01, f.d + 45));
    const look = new THREE.Vector3(ahead.x, ahead.y, ahead.z);
    if (!this.flyInit || dt === 0) {
      this.flyPos.copy(want);
      this.flyLook.copy(look);
      this.flyInit = true;
    } else {
      // Grands sauts (curseur) : on suit tout de suite.
      const jump = this.flyPos.distanceTo(want) > 400;
      const k = jump ? 1 : 1 - Math.exp(-dt * 1.6);
      this.flyPos.lerp(want, k);
      this.flyLook.lerp(look, jump ? 1 : 1 - Math.exp(-dt * 2.5));
    }
    this.camera.position.copy(this.flyPos);
    this.camera.lookAt(this.flyLook);
    if (Math.abs(this.camera.fov - 60) > 0.01 || this.camera.near !== 0.4) {
      this.camera.fov = 60;
      this.camera.near = 0.4;
      this.camera.updateProjectionMatrix();
    }
    this.camera.getWorldDirection(this.shadowAhead);
    this.shadowAhead.y = 0;
    if (this.shadowAhead.lengthSq() > 1e-4) this.shadowAhead.normalize().multiplyScalar(this.shadowSpan * 0.55);
    const sx = Math.round((p.x + this.shadowAhead.x) / 4) * 4;
    const sz = Math.round((p.z + this.shadowAhead.z) / 4) * 4;
    this.sun.target.position.set(sx, p.y, sz);
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
  }

  /** Écran du compteur GPS sur le cintre (une mise à jour par seconde suffit). */
  setComputer(lines: string[]): void {
    this.rider.setComputer(lines);
  }

  nextView(): void {
    this.view = (this.view + 1) % 5;
    this.cullTick = 0;
    this.camInit = false;
    this.resetOrbit();
  }

  /** Caméra pilotée au doigt : rotation autour du cycliste et zoom. */
  orbitYaw = 0;
  orbitPitch = 0;
  zoom = 1;

  orbit(dYaw: number, dPitch: number): void {
    this.orbitYaw += dYaw;
    this.orbitPitch = Math.max(-0.5, Math.min(1.2, this.orbitPitch + dPitch));
  }

  zoomBy(f: number): void {
    this.zoom = Math.max(0.12, Math.min(4, this.zoom * f));
  }

  resetOrbit(): void {
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoom = 1;
  }

  private get orbiting(): boolean {
    return this.orbitYaw !== 0 || this.orbitPitch !== 0 || this.zoom !== 1;
  }
  private sunOffset = new THREE.Vector3();
  /** Essais seulement (`?debug`) : caméra fixe. */
  debugCam: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  private shadowAhead = new THREE.Vector3();
  private shadowSpan = 45;
  heightAt: (x: number, z: number) => number = () => 0;
  roadDistance: (x: number, z: number) => number = () => 0;

  /** Distance affichée : avance à chaque image et rejoint en douceur la distance calculée (10 fois par seconde). */
  private shown = NaN;

  private place(dt: number): void {
    if (this.fly) {
      this.placeFly(dt);
      return;
    }
    this.flyInit = false;
    const st = this.state();
    const c = this.course;
    if (Number.isNaN(this.shown) || dt === 0) this.shown = st.distance;
    else {
      this.shown += (st.speedKmh / 3.6) * dt;
      let err = st.distance - this.shown;
      if (err > c.length / 2) err -= c.length;
      if (err < -c.length / 2) err += c.length;
      if (Math.abs(err) > 30) this.shown = st.distance;
      else this.shown += err * Math.min(1, dt * 1.5);
      this.shown = ((this.shown % c.length) + c.length) % c.length;
    }
    const dist = this.shown;
    c.at(dist, this.pt);
    const rx = -this.pt.dz;
    const rz = this.pt.dx;
    const r = this.rider.group;
    r.position.set(this.pt.x + rx * this.uLane, this.pt.y + 0.02, this.pt.z + rz * this.uLane);
    r.rotation.order = 'YXZ';
    // Cap suivi par le déplacement latéral (guidon, dépassements) : vers +lane = vers la droite.
    r.rotation.y = Math.atan2(this.pt.dx, this.pt.dz) - Math.atan2(this.latV, Math.max(2, st.speedKmh / 3.6));
    r.rotation.x = -Math.atan((this.pt.grade * this.course.vis) / 100);
    // Inclinaison dans les virages : tan(angle) = v² / (g · R), courbure mesurée sur ±6 m.
    {
      const h0 = c.at(dist - 10);
      const h1 = c.at(dist + 10);
      let dpsi = Math.atan2(h1.dx, h1.dz) - Math.atan2(h0.dx, h0.dz);
      if (dpsi > Math.PI) dpsi -= Math.PI * 2;
      if (dpsi < -Math.PI) dpsi += Math.PI * 2;
      const v = st.speedKmh / 3.6;
      // Accentuée (× 1,8) pour qu'elle se voie à l'écran, comme le relief.
      const want = -Math.max(-0.6, Math.min(0.6, 1.8 * Math.atan(((v * v) * (dpsi / 20)) / 9.81)));
      this.lean += (want - this.lean) * Math.min(1, dt * 3);
      // À l'arrêt, le vélo penche à gauche (côté du pied posé).
      // + léger roulis assis à chaque coup de pédale (≈ 0,8°).
      r.rotation.z = this.lean * (1 - this.rider.stop) - STOP_LEAN * this.rider.stop + this.rider.rock + this.rider.pedalSway * 0.014 * (1 - 0.45 * this.rider.tuck); // couché : roulis ≤ 0,5°
      this.rider.grade = this.pt.grade;
    }
    this.contact.position.set(r.position.x, r.position.y + 0.015, r.position.z);
    this.contact.rotation.set(r.rotation.x, r.rotation.y, 0, 'YXZ');
    this.contact.visible = r.visible;
    this.rider.drops = !!st.drops;
    this.rider.update(dt, st.cadenceRpm, st.speedKmh);
    this.colRider.value.copy(r.position);
    // Caméra de poursuite : derrière et au-dessus, regard un peu devant le cycliste.
    const back = c.at(dist - 5.5);
    const ahead = c.at(dist + 8);
    let wantPos: THREE.Vector3;
    let wantLook: THREE.Vector3;
    const rp = r.position;
    if (this.view === 1) {
      // De côté (côté droit, transmission visible).
      wantPos = new THREE.Vector3(rp.x + rx * 3.2 + this.pt.dx * 0.6, rp.y + 1.1, rp.z + rz * 3.2 + this.pt.dz * 0.6);
      wantLook = new THREE.Vector3(rp.x, rp.y + 0.75, rp.z);
    } else if (this.view === 2) {
      // De face, trois quarts.
      wantPos = new THREE.Vector3(rp.x + this.pt.dx * 3.6 + rx * 1.2, rp.y + 1.35, rp.z + this.pt.dz * 3.6 + rz * 1.2);
      wantLook = new THREE.Vector3(rp.x, rp.y + 0.9, rp.z);
    } else if (this.view === 4) {
      // Cockpit : aux yeux du cycliste, pour voir les bras, le guidon et le compteur en bas de l'écran.
      const eye = this.rider.eyeWorld(new THREE.Vector3());
      const fx = this.pt.dx;
      const fz = this.pt.dz;
      const fy = (this.pt.grade * c.vis) / 100;
      // Comme une caméra sur le casque : 10 cm au-dessus des yeux et 15 cm en arrière (le guidon est
      // presque à l'aplomb du visage), regard à ~31° sous l'horizon.
      wantPos = eye.addScaledVector(new THREE.Vector3(fx, 0, fz), -0.15);
      wantPos.y += 0.1;
      // La tête compense le roulis du vélo (elle reste plus au centre que le cintre) : guidon et
      // bras oscillent à l'écran au rythme du pédalage.
      wantPos.addScaledVector(new THREE.Vector3(-fz, 0, fx), this.rider.pedalSway * 0.03);
      wantLook = wantPos.clone().add(new THREE.Vector3(fx * 10, fy * 10 - 6.0, fz * 10));
    } else if (this.view === 3) {
      // Vue haute, loin derrière.
      const far = c.at(dist - 22);
      wantPos = new THREE.Vector3(far.x + rx * this.uLane, far.y + 11, far.z + rz * this.uLane);
      wantLook = new THREE.Vector3(ahead.x + rx * this.uLane, ahead.y, ahead.z + rz * this.uLane);
    } else {
      // Regard presque à l'horizontale (il ne suit qu'un dixième de la pente) et caméra posée sur la
      // route derrière : en montée la route se dresse devant, en descente elle plonge.
      // Plus on va vite, plus la caméra se rapproche et s'abaisse (effet de vitesse).
      const fast = Math.min(1, Math.max(0, (st.speedKmh - 25) / 35));
      // Coup d'accélérateur (0.9.8) : la caméra prend un peu de retard (jusqu'à 0,9 m).
      const b2 = c.at(dist - 5.5 + fast * 1.2 - this.speedKick * 0.9);
      wantPos = new THREE.Vector3(b2.x + rx * (this.uLane - 0.3), Math.max(b2.y, this.pt.y - 1.2) + 2.0 - fast * 0.45, b2.z + rz * (this.uLane - 0.3));
      wantLook = new THREE.Vector3(ahead.x + rx * this.uLane, this.pt.y + (ahead.y - this.pt.y) * 0.1 + 1.0, ahead.z + rz * this.uLane);
      // Épingles : le tracé derrière et devant part de côté ; la caméra se remet dans l'axe du vélo.
      const bx = rp.x - wantPos.x;
      const bz = rp.z - wantPos.z;
      const bl = Math.hypot(bx, bz) || 1;
      const turn = Math.acos(Math.max(-1, Math.min(1, (bx * this.pt.dx + bz * this.pt.dz) / bl)));
      const tight = THREE.MathUtils.smoothstep(turn, 0.3, 0.8);
      if (tight > 0) {
        const d0 = 5.5 - fast * 1.2;
        wantPos.x += (rp.x - this.pt.dx * d0 - wantPos.x) * tight;
        wantPos.z += (rp.z - this.pt.dz * d0 - wantPos.z) * tight;
        wantLook.x += (rp.x + this.pt.dx * 8 - wantLook.x) * tight;
        wantLook.z += (rp.z + this.pt.dz * 8 - wantLook.z) * tight;
      }
    }
    // Jamais sous le terrain (talus, vue de côté).
    wantPos.y = Math.max(wantPos.y, this.heightAt(wantPos.x, wantPos.z) + 0.8);
    // Ni derrière une butte : si le relief coupe la ligne caméra → cycliste, on monte la caméra.
    if (!this.orbiting && this.view !== 4) {
      const tx = rp.x;
      const ty = rp.y + 1.0;
      const tz = rp.z;
      for (const t of [0.2, 0.4, 0.6, 0.8]) {
        const px = wantPos.x + (tx - wantPos.x) * t;
        const pz = wantPos.z + (tz - wantPos.z) * t;
        const py = wantPos.y + (ty - wantPos.y) * t;
        const g = this.heightAt(px, pz) + 0.4;
        if (py < g) wantPos.y += (g - py) / (1 - t);
      }
    }
    // Lissage des décalages par rapport au cycliste (pas des positions absolues) :
    // la caméra suit sans retard et sans à-coups.
    wantPos.sub(rp);
    wantLook.sub(rp);
    if (this.orbiting) {
      // Autour d'un pivot au niveau du buste (il monte vers la tête quand on zoome fort) :
      // rotation horizontale, élévation, distance.
      const near = 1 - Math.min(1, Math.max(0, (this.zoom - 0.15) / 0.5));
      const pivot = new THREE.Vector3(0, 0.95 + near * 0.38, 0);
      const v = wantPos.clone().sub(pivot);
      const dist = v.length() * this.zoom;
      const yaw = Math.atan2(v.x, v.z) + this.orbitYaw;
      const el = Math.max(-0.15, Math.min(1.45, Math.asin(Math.max(-1, Math.min(1, v.y / (v.length() || 1)))) + this.orbitPitch));
      wantPos.set(Math.sin(yaw) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(yaw) * Math.cos(el) * dist).add(pivot);
      wantLook.copy(pivot);
      wantPos.add(rp);
      wantPos.y = Math.max(wantPos.y, this.heightAt(wantPos.x, wantPos.z) + 0.3);
      wantPos.sub(rp);
    }
    if (!this.camInit || dt === 0) {
      this.camPos.copy(wantPos);
      this.camLook.copy(wantLook);
      this.camInit = true;
    } else {
      // Cockpit : suivi presque immédiat (sinon la caméra traverse la tête dans les virages).
      const k = 1 - Math.exp(-dt * (this.view === 4 && !this.orbiting ? 30 : 4));
      this.camPos.lerp(wantPos, k);
      this.camLook.lerp(wantLook, k);
    }
    this.camera.position.copy(this.camPos).add(rp);
    this.camera.lookAt(wantLook.copy(this.camLook).add(rp));
    // Champ de vision : s'ouvre avec la vitesse (le décor défile plus vite sur les côtés).
    {
      const cockpit = this.view === 4 && !this.orbiting;
      // En quittant la vue guidon, la tête reste masquée tant que la caméra n'en est pas sortie
      // (sinon on traversait son propre casque pendant le mouvement).
      this.rider.setFirstPerson(cockpit || this.camera.position.distanceTo(this.rider.eyeWorld(this.headTmp)) < 0.7);
      // Zoom de vitesse (0.9.8, comme dans les jeux de voiture) : le champ s'ouvre avec la vitesse
      // (58° → 76° de 15 à 65 km/h ; cockpit 82° → 87°, au-delà on voit l'avant du vélo) et un peu plus quand on accélère fort.
      if (dt > 0) {
        // Vitesse lissée (≈ 0,5 s) : les vitesses reçues par à-coups ne déclenchent rien.
        const sm = this.lastKmh + (st.speedKmh - this.lastKmh) * Math.min(1, dt * 2);
        const acc = (sm - this.lastKmh) / dt;
        this.lastKmh = sm;
        const want = Math.min(1, Math.max(0, (acc - 1.5) / 6)) * Math.min(1, st.speedKmh / 25);
        // Monte vite (0,25 s), redescend lentement (≈ 1,5 s).
        this.speedKick += (want - this.speedKick) * Math.min(1, dt * (want > this.speedKick ? 4 : 0.7));
      }
      const fastF = THREE.MathUtils.smoothstep(st.speedKmh, 15, 65);
      const fov = (cockpit ? 82 + 5 * fastF : 58 + 18 * fastF) + (cockpit ? 3 : 7) * this.speedKick;
      const f = this.camera.fov + (fov - this.camera.fov) * Math.min(1, dt * 2.5);
      // Plan proche à 12 cm en cockpit (les mains sont à ~50 cm), 40 cm sinon (précision au loin).
      const near = cockpit ? 0.12 : 0.4;
      if (Math.abs(f - this.camera.fov) > 0.01 || this.camera.near !== near) {
        this.camera.near = near;
        this.camera.fov = f;
        this.camera.updateProjectionMatrix();
      }
    }
    // L'ombre suit le cycliste, décalée vers l'avant de la caméra (c'est là qu'on regarde),
    // par pas de 4 m pour éviter le scintillement des bords d'ombre.
    this.camera.getWorldDirection(this.shadowAhead);
    this.shadowAhead.y = 0;
    if (this.shadowAhead.lengthSq() > 1e-4) this.shadowAhead.normalize().multiplyScalar(this.shadowSpan * 0.55);
    const sx = Math.round((r.position.x + this.shadowAhead.x) / 4) * 4;
    const sz = Math.round((r.position.z + this.shadowAhead.z) / 4) * 4;
    this.sun.target.position.set(sx, r.position.y, sz);
    this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
  }

  start(onStats?: (s: WorldStats) => void): void {
    if (!this.background) {
      // 0.22.24 : les images miroir sont rendues comme l'écran (`screenLike`) : mêmes programmes,
      // plus rien à préparer (`warmMirrors` compilait 60 programmes de plus au bord d'un lac).
      MIRROR_HOLD.until = performance.now() + 1500;
    }
    this.running = true;
    this.startedAt = performance.now();
    // Shaders compilés tout de suite (sinon saccades des premières secondes).
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch {
      /* sans gravité */
    }
    this.last = performance.now();
    this.fpsTime = this.last;
    const loop = (now: number) => {
      if (!this.running) return;
      if (now - this.last > 400 && now - this.last < 10000 && document.visibilityState === "visible" && now - this.startedAt > 12000) log(`Monde 3D : image figée ${Math.round(now - this.last)} ms`);
      const gap = now - this.last;
      const t0 = performance.now();
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.place(dt);
      // Essais (?debug) : caméra posée à la main.
      if (this.debugCam) {
        this.camera.position.copy(this.debugCam.pos);
        this.camera.lookAt(this.debugCam.look);
      }
      // Effets de vitesse (0.8.9) : vibration de la caméra et filets d'air.
      {
        const st = this.state();
        const kind = this.roadKindAt(this.shown);
        this.speedFx.update(dt, this.camera, this.rider.stop > 0.5 ? 0 : st.speedKmh, this.course.at(this.shown).grade, this.ambiance === 'pluie' ? 1 : 0, kind === 'petite' || kind === 'paves' || kind === 'terre', !!this.fly || !!this.debugCam, now / 1000, this.renderer.domElement.height, this.rider.group.position, this.fxDir.set(this.pt.dx, 0, this.pt.dz), this.shown, kind);
      }
      this.stepWeather(dt);
      const lane0 = this.uLane;
      if (this.steering() && !this.fly) {
        // Guidon : le cycliste se place lui-même sur toute la largeur de la chaussée.
        const c = this.course;
        const i = Math.round(this.shown / c.ds) % c.n;
        const hw = this.halfW.length ? this.halfW[i] : ROAD_WIDTH / 2;
        this.uLane = stepLane(this.uLane, this.steerDeg, this.state().speedKmh / 3.6, dt, -(hw - 0.45), hw - 0.45);
      }
      if (this.bots) {
        const me = { distance: this.shown, lane: this.uLane, speedKmh: this.state().speedKmh };
        this.bots.update(dt, profile.ftp, me, this.camera.position);
        if (!this.steering()) {
          const want = this.bots.userLane(me, this.laneBase(), 0.15);
          this.uLane += (want - this.uLane) * Math.min(1, dt * 0.9);
        }
        this.draft = this.bots.draftFor(me);
        this.rider.draft = this.draft;
      } else if (!this.steering()) this.uLane += (this.laneBase() - this.uLane) * Math.min(1, dt * 0.9);
      if (!this.steering() && this.halfW.length) {
        // Chemin étroit (0.21.0) : jamais hors de la bande roulable.
        const hw = this.halfW[Math.round(this.shown / this.course.ds) % this.course.n];
        this.uLane = Math.max(-(hw - 0.45), Math.min(hw - 0.45, this.uLane));
      }
      this.placeGhost(dt);
      this.trams?.update(dt);
      this.latV += ((dt > 0 ? (this.uLane - lane0) / dt : 0) - this.latV) * Math.min(1, dt * 6);
      if (this.traffic) {
        const st = this.state();
        // Volume de vue de l'image précédente (0.22.6 : voitures hors champ non envoyées).
        this.carFrustum.setFromProjectionMatrix(this.carPv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
        this.traffic.update(dt, { d: this.shown, lane: this.uLane, v: st.speedKmh / 3.6 }, { pos: this.camera.position, frustum: this.carFrustum });
      }
      this.animate(now / 1000);
      this.moveRain(dt);
      this.moveLeaves(dt);
      this.moveBirds(dt);
      this.moveBalloons(dt);
      this.moveContrails(dt);
      this.moveSmoke(dt);
      this.moveSpray(dt);
      if (this.sound) {
        const st = this.state();
        this.sound.update(dt, { speedKmh: st.speedKmh, cadenceRpm: st.cadenceRpm, ambiance: this.ambiance, city: this.isCity, surface: this.roadKindAt(st.distance), crowd: this.crowdLevel(st.distance), car: this.traffic?.nearest ?? Infinity, herd: this.herdNear(), ...this.placeAt(st.distance, dt) });
      }
      this.dome.position.copy(this.camera.position);
      // Ciel calculé (sans HDRI) : boîte de 13 km qui suit la caméra (parcours de plus de 6 km de rayon).
      if (this.skyMesh) this.skyMesh.position.copy(this.camera.position);
      if (this.clouds) {
        this.clouds.position.copy(this.camera.position);
        (this.clouds.material as THREE.ShaderMaterial).uniforms.uCam.value.copy(this.camera.position);
      }
      this.sunFlare?.update(this.camera, this.flareDir.copy(this.sunOffset).normalize(), this.flarePower);
      this.watchSummit();
      const t1 = performance.now();
      this.draw();
      this.notePerf(now, gap, t1 - t0, performance.now() - t1);
      if (this.photoClimb) {
        const k = this.photoClimb;
        this.photoClimb = null;
        try {
          this.onPhoto?.(this.capture(k), k);
        } catch (e) {
          log(`Photo au sommet impossible (${(e as Error).message})`);
        }
      }
      this.frames++;
      if (now - this.fpsTime >= 1000) {
        const fps = (this.frames * 1000) / (now - this.fpsTime);
        this.frames = 0;
        this.fpsTime = now;
        this.adapt(fps, now);
        const info = this.renderer.info;
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        this.stats = {
          fps,
          frameMs: 1000 / Math.max(1, fps),
          calls: info.render.calls,
          triangles: info.render.triangles,
          textures: info.memory.textures,
          geometries: info.memory.geometries,
          pixelRatio: this.renderer.getPixelRatio(),
          heapMo: mem ? mem.usedJSHeapSize / 1e6 : undefined,
        };
        onStats?.(this.stats);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /**
   * Relevé de performance : i/s, images lentes (> 25 ms, ressenties comme des à-coups), pire
   * image, temps de calcul (JS) et d'envoi du rendu par image, appels de rendu, triangles.
   * Si les i/s sont bas alors que JS + envoi restent petits, c'est la carte graphique qui limite.
   */
  private notePerf(now: number, gap: number, js: number, gl: number): void {
    const p = this.perf;
    if (now - this.startedAt < 12000) {
      p.t0 = now;
      return;
    }
    if (!p.t0) p.t0 = now;
    p.frames++;
    if (gap > 25 && gap < 400) p.slow++;
    if (gap < 400) p.worst = Math.max(p.worst, gap);
    p.js += js;
    p.gl += gl;
    const info = this.renderer.info.render;
    p.calls += info.calls;
    p.tris += info.triangles;
    p.n++;
    const span = now - p.t0;
    if (span < 30000) return;
    const fps = (p.frames * 1000) / span;
    const f = (x: number) => (x / Math.max(1, p.n)).toFixed(1).replace('.', ',');
    log(
      `Perf 30 s (${this.quality.name}) : ${Math.round(fps)} i/s, ${p.slow} images > 25 ms (pire ${Math.round(p.worst)} ms), ` +
        `calcul ${f(p.js)} ms + rendu ${f(p.gl)} ms par image, ${Math.round(p.calls / Math.max(1, p.n))} appels, ` +
        `${(p.tris / Math.max(1, p.n) / 1e6).toFixed(2).replace('.', ',')} M triangles, résolution ${Math.round(this.scale * 100)} % × ${this.renderer.getPixelRatio().toFixed(2).replace('.', ',')}`,
    );
    this.perf = { t0: now, frames: 0, slow: 0, worst: 0, js: 0, gl: 0, calls: 0, tris: 0, n: 0 };
  }

  /** Vent et eau ; bâtiments lointains masqués (au-delà de la distance de vue). */
  private animate(t: number): void {
    this.eyeU.value.copy(this.camera.position);
    this.wind.value = t;
    // Les nuages glissent avec le vent (≈ 18 km/h, direction fixe).
    CLOUD.x = (t * 4.4) % 1e5;
    CLOUD.y = (t * 1.9) % 1e5;
    MIST.y = (t * 0.02) % 1e4;
    this.water?.tick(t);
    this.cols?.update?.(this.camera.position, t);
    // Les distances changent peu d'une image à l'autre : une image sur trois suffit
    // (≈ 4 000 objets parcourus sinon à chaque image).
    if (this.cullTick++ % 3 !== 0) return;
    const cam = this.camera.position;
    const far = this.quality.viewDistance * 0.85;
    const detail = this.quality.detail;
    for (const m of this.buildingMeshes) {
      const bs = m.geometry.boundingSphere!;
      m.visible = cam.distanceTo(bs.center) - bs.radius < far;
    }
    // Arbres détaillés jusqu'à ≈ 0,6 × la distance de vue (relais des silhouettes lointaines).
    {
      this.camera.getWorldDirection(this.vegFwd);
      const h = Math.hypot(this.vegFwd.x, this.vegFwd.z) || 1;
      this.vegFwd.set(this.vegFwd.x / h, 0, this.vegFwd.z / h);
    }
    for (const m of this.vegMeshes) this.compactVeg(m, cam);
    this.vineUpdate?.(cam);
    for (const m of this.grassMeshes) this.compactVeg(m, cam);
    for (const m of this.fenceMeshes) {
      const bs = m.geometry.boundingSphere!;
      m.visible = cam.distanceTo(bs.center) - bs.radius < (m.name === 'haies-champetres' ? 480 : 260) * detail;
    }
    for (const m of this.railMeshes) {
      const bs = m.geometry.boundingSphere!;
      m.visible = cam.distanceTo(bs.center) - bs.radius < 500 * detail;
    }
    for (const { m, far: f } of this.nearMeshes) m.visible = cam.distanceTo(m.boundingSphere!.center) - m.boundingSphere!.radius < f * detail;
    for (const m of this.parkedMeshes) {
      const bs = (m as THREE.InstancedMesh).boundingSphere ?? m.geometry.boundingSphere;
      if (bs) m.visible = cam.distanceTo(bs.center) - bs.radius < 220 * detail;
    }
    const fogFar = this.scene.fog instanceof THREE.Fog ? this.scene.fog.far * 1.05 : far * 1.3;
    for (const m of this.stripMeshes) {
      const bs = m.geometry.boundingSphere!;
      m.visible = cam.distanceTo(bs.center) - bs.radius < fogFar;
    }
    for (const l of this.stripLods) {
      const bs = l.near.geometry.boundingSphere!;
      const d = cam.distanceTo(bs.center) - bs.radius;
      l.near.visible = d < STRIP_NEAR * detail;
      l.far.visible = d >= STRIP_NEAR * detail && d < fogFar;
    }
    for (const m of this.rockMeshes) {
      const bs = m.boundingSphere;
      if (bs) m.visible = cam.distanceTo(bs.center) - bs.radius < ((m.userData.range as number | undefined) ?? 450) * detail;
    }
    for (const r of this.roadsides) r.lod(cam.x, cam.z, 55 * detail);
    for (const m of this.streetMeshes) {
      const bs = m.geometry.boundingSphere;
      if (bs) m.visible = cam.distanceTo(bs.center) - bs.radius < 600 * detail;
    }
    // Silhouettes jusqu'à `FAR_LOW` (bord de la sphère du groupe), masses uniques au-delà.
    for (const m of this.farMeshes) {
      const bs = m.boundingSphere;
      if (!bs) continue;
      const d = cam.distanceTo(bs.center) - bs.radius;
      m.visible = d < far * 1.1 && (m.userData.imp || (m.userData.low ? d >= FAR_LOW * detail : d < FAR_LOW * detail));
    }
  }

  /**
   * Résolution dynamique : baisse si les i/s chutent nettement, remonte rarement.
   * Chaque changement réalloue l'image (bref clignotement sur iPad) : on évite d'osciller.
   */
  private adapt(fps: number, now: number): void {
    if (!this.dynamicResolution) return;
    // Mise en route (chargement des textures, premières compilations) : les i/s ne veulent rien dire.
    // Les baisses de résolution de ces secondes-là faisaient les flashes du lancement (iPad 0.5.11).
    if (now - this.startedAt < 12000) return;
    // Écran plafonné (économie d'énergie : 30 i/s, 0.8.36) : seuils relatifs à ce plafond, sinon
    // la résolution baissait pour rien (iPad, qualité haute à 28 i/s sur un écran à 30).
    const top = Number.isFinite(screenRate) ? Math.min(60, Math.max(20, screenRate)) : 60;
    if (fps < top * 0.75) {
      this.fastSince = 0;
      if (!this.slowSince) this.slowSince = now;
      // Plancher (0.8.13) : jamais sous ×1,2 réel, en dessous l'image devient floue (« baveuse »).
      const floor = Math.min(1, 1.2 / this.maxPixelRatio);
      if (now - this.slowSince > 8000 && this.scale > floor + 0.01 && this.drops < 2) {
        // Un seul changement, directement au niveau qui devrait tenir (le coût suit le nombre de
        // pixels, donc le carré de l'échelle) : chaque changement fait clignoter l'image.
        const want = Math.floor(this.scale * Math.sqrt(Math.max(0.25, fps / (top * 0.92))) * 10) / 10;
        this.scale = Math.max(floor, Math.min(this.scale - 0.1, want));
        this.ceiling = this.scale;
        this.slowSince = now;
        this.raisedAt = 0;
        this.drops++;
        this.resize('i/s');
        log(`Monde 3D : résolution ${Math.round(this.scale * 100)} % (${Math.round(fps)} i/s)`);
      }
    } else if (fps > top * 0.97) {
      this.slowSince = 0;
      if (!this.fastSince) this.fastSince = now;
      // Plus de remontée : chaque changement de résolution fait clignoter l'image.
      if (false && now - this.fastSince > 20000 && this.scale < this.ceiling - 0.05) {
        this.scale = Math.min(this.ceiling, Math.round((this.scale + 0.1) * 10) / 10);
        this.fastSince = now;
        this.raisedAt = now;
        this.resize();
        log(`Monde 3D : résolution ${Math.round(this.scale * 100)} %`);
      }
    } else {
      this.slowSince = this.fastSince = 0;
    }
  }

  stop(): void {
    this.running = false;
  }

  /**
   * Relais d'un monde à l'autre (Balade libre) : caméra, voie, guidon et vue repris de `old`, qui est
   * arrêté et libéré sans toucher au moteur de rendu ni au son partagés.
   */
  takeOver(old: World): void {
    this.camera.position.copy(old.camera.position);
    this.camera.quaternion.copy(old.camera.quaternion);
    this.camInit = old.camInit;
    this.uLane = old.uLane;
    this.steerDeg = old.steerDeg;
    this.steerAt = old.steerAt;
    this.latV = old.latV;
    this.view = old.view;
    this.orbitYaw = old.orbitYaw;
    this.orbitPitch = old.orbitPitch;
    this.zoom = old.zoom;
    this.scale = old.scale;
    old.sound = null;
    old.dispose(true, this);
  }

  /**
   * Libère le monde. `keep` (relais de la Balade libre) : géométries, matériaux et textures que ce
   * monde-là utilise aussi (caches du module) sont gardés, sinon le GPU recompile les shaders et
   * renvoie les textures d'un coup (gros à-coup à chaque relais, 0.9.1).
   */
  /** Fantôme : cycliste translucide, à gauche de la voie du cycliste, sans ombre ni aspiration. */
  private placeGhost(dt: number): void {
    const g = this.ghostAt?.() ?? null;
    if (!g || this.fly) {
      if (this.ghost) this.ghost.group.visible = false;
      return;
    }
    if (!this.ghost) {
      this.ghost = new Rider({ ...DEFAULT_COLORS }, { jersey: '#cfe8ff', helmet: 'route', helmetColor: '#cfe8ff' });
      this.scene.add(this.ghost.group);
    }
    const r = this.ghost;
    // Le corps arrive après le chargement de l'avatar : matériau du fantôme posé à chaque changement.
    let n = 0;
    r.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) n++;
    });
    if (n !== this.ghostMeshes) {
      this.ghostMeshes = n;
      r.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.material = ghostMaterial();
        m.castShadow = false;
        m.receiveShadow = false;
      });
    }
    const c = this.course;
    const d = c.closed ? ((g.d % c.length) + c.length) % c.length : Math.min(c.length - 1, Math.max(0, g.d));
    c.at(d, this.ghostPt);
    const lane = LANE - 1.15;
    const x = this.ghostPt.x - this.ghostPt.dz * lane;
    const z = this.ghostPt.z + this.ghostPt.dx * lane;
    // Vue guidon : un fantôme au coude à coude passait à travers la caméra (on voyait l'intérieur
    // de son casque en transparence) ; il est masqué à moins de 4 m.
    const camD = Math.hypot(x - this.camera.position.x, z - this.camera.position.z);
    r.group.visible = camD < 400 && !(this.view === 4 && camD < 4);
    if (!r.group.visible) return;
    r.group.position.set(x, this.ghostPt.y + 0.02, z);
    r.group.rotation.order = 'YXZ';
    r.group.rotation.y = Math.atan2(this.ghostPt.dx, this.ghostPt.dz);
    r.group.rotation.x = -Math.atan((this.ghostPt.grade * c.vis) / 100);
    const h0 = c.at(d - 6);
    const h1 = c.at(d + 6);
    let dpsi = Math.atan2(h1.dx, h1.dz) - Math.atan2(h0.dx, h0.dz);
    if (dpsi > Math.PI) dpsi -= Math.PI * 2;
    if (dpsi < -Math.PI) dpsi += Math.PI * 2;
    const v = g.kmh / 3.6;
    const want = -Math.max(-0.55, Math.min(0.55, Math.atan((v * v * (dpsi / 12)) / 9.81)));
    this.ghostLean += (want - this.ghostLean) * Math.min(1, dt * 3);
    r.group.rotation.z = this.ghostLean;
    r.update(dt, g.cad, g.kmh);
  }
  private ghostPt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };

  dispose(keepRenderer = false, keep?: World): void {
    this.stop();
    for (const m of this.warmMats) m.dispose();
    this.warmMats = [];
    this.warmTarget.dispose();
    this.post?.dispose();
    this.post = null;
    this.impAtlas?.dispose();
    this.impAtlas = null;
    this.orthoTex?.dispose();
    this.orthoTex = null;
    this.sound?.dispose();
    const kept = new Set<object>();
    if (keep) {
      const keepTex = (v: unknown) => {
        if (v instanceof THREE.Texture) kept.add(v);
      };
      keepTex(keep.scene.environment);
      keepTex(keep.scene.background);
      keepTex(keep.skyEnv);
      keep.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) kept.add(mesh.geometry);
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        for (const mt of Array.isArray(mat) ? mat : mat ? [mat] : []) {
          kept.add(mt);
          for (const v of Object.values(mt)) keepTex(v);
          const un = (mt as THREE.ShaderMaterial).uniforms;
          if (un) for (const u of Object.values(un)) keepTex(u?.value);
        }
        const dm = (o as THREE.Mesh).customDepthMaterial;
        if (dm) kept.add(dm);
      });
    }
    const free = (x: { dispose(): void } | null | undefined) => {
      if (x && !kept.has(x)) x.dispose();
    };
    if (keep) {
      // Éclairages d'ambiance propres à ce monde (PMREM du ciel, nuit, pluie).
      free(this.skyEnv);
      if (this.scene.environment instanceof THREE.Texture) free(this.scene.environment);
      for (const t of Object.values(this.envs)) free(t);
    }
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      // Miroirs (lacs 0.13.24, miroir d'eau) : leur image (render target) en plus.
      if ((o as { isReflector?: boolean }).isReflector) (o as unknown as { dispose(): void }).dispose();
      free(mesh.geometry);
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      for (const mt of Array.isArray(mat) ? mat : mat ? [mat] : []) {
        if (kept.has(mt)) continue;
        for (const v of Object.values(mt)) if (v instanceof THREE.Texture) free(v);
        const un = (mt as THREE.ShaderMaterial).uniforms;
        if (un) for (const u of Object.values(un)) if (u?.value instanceof THREE.Texture) free(u.value);
        mt.dispose();
      }
      free(mesh.customDepthMaterial);
    });
    if (keepRenderer) return;
    if (skyMemo?.renderer === this.renderer) skyMemo = null;
    this.renderer.dispose();
    this.closing = true; // libération voulue : rien à noter au Journal
    this.renderer.forceContextLoss();
  }
}

interface AmbParams {
  sun: number; sunCol: number; elev: number; hemi: number; sky: number; bg: number; bgCol: number; env: number;
  fog: number; near: number; far: number; exp: number; mnt: number; road: number; roadCol: number; metal: number;
  win: number; pool: number; halo: number; lamp: number; stars: number; rain: number; head: number;
  /** Dôme de ciel calculé (0 : ciel HDRI) ; couleurs du zénith et de l'horizon. */
  dome: number; zen: number; hor: number;
  /** Brume au ras du sol, plus dense dans les creux (0.13.10) : 1 à l'aube. */
  mist: number;
}
const AMB_COLORS = new Set(['sunCol', 'sky', 'bgCol', 'fog', 'roadCol', 'win', 'pool', 'halo', 'lamp', 'zen', 'hor']);
const cA = new THREE.Color();
const cB = new THREE.Color();
/** Mélange de deux ambiances (couleurs mélangées composante par composante). */
function mixAmb(a: AmbParams, b: AmbParams, k: number): AmbParams {
  const o = { ...a };
  for (const key of Object.keys(a) as (keyof AmbParams)[]) {
    o[key] = AMB_COLORS.has(key) ? cA.setHex(a[key]).lerp(cB.setHex(b[key]), k).getHex() : a[key] + (b[key] - a[key]) * k;
  }
  return o;
}

/** Matériau du fantôme : bleu pâle translucide, légèrement lumineux (partagé). */
let ghostMat: THREE.MeshLambertMaterial | null = null;
function ghostMaterial(): THREE.MeshLambertMaterial {
  return (ghostMat ??= new THREE.MeshLambertMaterial({ color: 0x2f9fe0, emissive: 0x1670b8, transparent: true, opacity: 0.8, depthWrite: true }));
}

// RiderBike — éléments des parcours réels : bâtiments BD TOPO (emprise et hauteur réelles),
// plans d'eau (masque BD TOPO, reflets du ciel, vaguelettes animées), ponts, lampadaires, bornes.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { facadeLook, facadeMaterial, facadeRegion, roofMaterial, wallTint, type WallSets } from './facade';
import type { Building, Course } from './course';
import { fbm, mulberry32 } from './noise';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { addSnow } from './snow';

function canvas(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ textures

/**
 * Façades : atlas de trois tuiles d'une travée × un étage, en niveaux de gris teintés par la couleur
 * du bâtiment : enduit (ou pierre de taille à Bordeaux) | brique | rez-de-chaussée bordelais
 * (bossages, arcade vitrée). Fenêtre à encadrement, tableau ombré, châssis, appui ; ville : garde-corps.
 */
/** Bordeaux et Paris : étages XVIIIe et haussmanniens hauts (fenêtres en hauteur, rez-de-chaussée
 *  à arcades plus haut) ; à 3,6 m les quais comptaient 6 à 7 étages au lieu de 4 à 5. */
const BDX_FLOOR = 4.2;
const BDX_BAY = 3.3;

/**
 * 0.22.24 : image miroir rendue avec la tonalité et l'espace de couleur de l'écran. three rend
 * une cible ordinaire sans tonalité et en linéaire, donc avec une seconde série de programmes
 * (60 de plus au bord d'un lac, compilés juste après le départ) ; une cible marquée « XR » prend
 * les réglages de l'écran. La texture est en demi-flottants : rien n'est décodé à la lecture, le
 * shader qui la lit appelle `sRGBTransferEOTF` et mélange l'image après sa propre tonalité.
 */
export function screenLike(rt: THREE.WebGLRenderTarget): void {
  (rt as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  rt.texture.colorSpace = THREE.SRGBColorSpace;
}

export function facadeTexture(city: boolean, bdx = false): THREE.CanvasTexture {
  const rnd = mulberry32(city ? 31 : 37);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S * 3;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S * 3, S);
  // Briques : rangs de 8 px (≈ 10 cm), briques de 26 px, joints clairs, nuance par brique.
  const shade = new Float32Array(32 * 40);
  for (let k = 0; k < shade.length; k++) shade[k] = (rnd() - 0.5) * 30;
  // Pierre de taille (Bordeaux) : assises de 26 px (≈ 35 cm), blocs de 70 px décalés, nuance par bloc.
  const stone = new Float32Array(16 * 16);
  for (let k = 0; k < stone.length; k++) stone[k] = (rnd() - 0.5) * 14;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S * 3; x++) {
      let g: number;
      if (x < S || x >= S * 2) {
        const lx = x % S;
        if (bdx) {
          const course = x >= S * 2 ? 32 : 26;
          const row = Math.floor(y / course);
          const off = (row % 2) * 35;
          const blk = Math.floor((lx + off) / 70);
          // Rez-de-chaussée : bossages (joints creux plus marqués), étages : joints fins.
          const joint = y % course < (x >= S * 2 ? 3 : 1.5) ? (x >= S * 2 ? -34 : -16) : (lx + off) % 70 < 1.5 && x < S * 2 ? -12 : 0;
          g = 206 + stone[(row % 16) * 16 + (blk % 16)] + (fbm(x / 14, y / 14, 3) - 0.5) * 26 + (rnd() - 0.5) * 7 + joint;
          // Patine : coulures plus sombres sous les appuis (bas de tuile → haut de la suivante).
          g -= Math.max(0, fbm(lx / 40, y / 90, 2) - 0.6) * 40;
        } else {
          const joint = city && (y % 32 < 2 || ((lx + (Math.floor(y / 32) % 2) * 32) % 64 < 2 && y > 8)) ? -14 : 0;
          g = 224 + (fbm(x / 18, y / 18, 3) - 0.5) * 22 + (rnd() - 0.5) * 8 + joint;
        }
      } else {
        const bx = x - S;
        const row = Math.floor(y / 8);
        const off = (row % 2) * 13;
        const col = Math.floor((bx + off) / 26);
        const mortar = y % 8 < 1.5 || (bx + off) % 26 < 2;
        g = mortar ? 232 : 194 + shade[(row % 32) * 40 + (col % 40)] + (rnd() - 0.5) * 12;
      }
      const i = (y * S * 3 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const bayAt = (ox: number, w: number, y0r: number, y1r: number, balcony: boolean, keystone: boolean) => {
    const s = S;
    const x0 = ox + Math.round(s * (0.5 - w / 2));
    const x1 = ox + Math.round(s * (0.5 + w / 2));
    const y0 = Math.round(s * y0r);
    const y1 = Math.round(s * y1r);
    // Encadrement clair, vitre (ciel en haut, sombre en bas), tableau ombré en haut et à gauche.
    ctx.fillStyle = ox === S ? 'rgba(245,245,245,0.92)' : bdx ? 'rgba(255,250,238,0.45)' : 'rgba(255,255,255,0.6)';
    ctx.fillRect(x0 - 8, y0 - 8, x1 - x0 + 16, y1 - y0 + 12);
    if (keystone) {
      // Clé sculptée (agrafe) au-dessus de la baie et linteau légèrement cintré.
      ctx.fillStyle = 'rgba(255,248,232,0.55)';
      ctx.beginPath();
      ctx.moveTo((x0 + x1) / 2 - 10, y0 - 8);
      ctx.lineTo((x0 + x1) / 2 + 10, y0 - 8);
      ctx.lineTo((x0 + x1) / 2 + 14, y0 - 26);
      ctx.lineTo((x0 + x1) / 2 - 14, y0 - 26);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(x0 - 8, y0 - 10, x1 - x0 + 16, 2);
    }
    const gl = ctx.createLinearGradient(0, y0, 0, y1);
    gl.addColorStop(0, '#8ea3b6');
    gl.addColorStop(0.4, '#43505e');
    gl.addColorStop(1, '#232930');
    ctx.fillStyle = gl;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x0, y0, x1 - x0, 7);
    ctx.fillRect(x0, y0, 6, y1 - y0);
    // Châssis et croisillons (petits bois à Bordeaux).
    ctx.fillStyle = bdx ? '#e4e1d8' : '#ecebe6';
    const fx0 = x0 + 6;
    const fy0 = y0 + 7;
    ctx.fillRect(fx0, fy0, x1 - fx0, 4);
    ctx.fillRect(fx0, y1 - 4, x1 - fx0, 4);
    ctx.fillRect(fx0, fy0, 4, y1 - fy0);
    ctx.fillRect(x1 - 4, fy0, 4, y1 - fy0);
    ctx.fillRect((fx0 + x1) / 2 - 2, fy0, 5, y1 - fy0);
    const bars = bdx ? 4 : 1;
    for (let k = 1; k <= bars; k++) ctx.fillRect(fx0, fy0 + (y1 - fy0) * (bdx ? k / (bars + 1) : 0.36), x1 - fx0, 3);
    // Appui saillant et son ombre.
    ctx.fillStyle = '#f2f1ec';
    ctx.fillRect(x0 - 12, y1 + 1, x1 - x0 + 24, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x0 - 10, y1 + 7, x1 - x0 + 20, 5);
    if (balcony) {
      // Garde-corps en fer forgé : main courante, barreaux, volutes suggérées.
      ctx.strokeStyle = 'rgba(20,20,22,0.88)';
      ctx.lineWidth = 3;
      const by = y1 - (y1 - y0) * 0.24;
      ctx.strokeRect(x0 - 2, by, x1 - x0 + 4, y1 - by - 2);
      ctx.lineWidth = 2;
      for (let x = x0 + 7; x < x1; x += 9) {
        ctx.beginPath();
        ctx.moveTo(x, by);
        ctx.lineTo(x, y1 - 2);
        ctx.stroke();
      }
      if (bdx) {
        for (let x = x0 + 12; x < x1 - 6; x += 18) {
          ctx.beginPath();
          ctx.arc(x, by + (y1 - by) * 0.5, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  };
  for (const ox of [0, S]) {
    // Bandeau d'étage (bas de la tuile = plancher).
    ctx.fillStyle = ox ? 'rgba(255,255,255,0.2)' : bdx ? 'rgba(255,248,230,0.22)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(ox, S - 9, S, 9);
    if (bdx && !ox) {
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(ox, S - 11, S, 2);
    }
    // Bordeaux : hautes portes-fenêtres (du plancher presque au plafond).
    bayAt(ox, bdx && !ox ? 0.4 : city ? 0.42 : 0.38, bdx && !ox ? 0.14 : city ? 0.12 : 0.2, bdx && !ox ? 0.93 : city ? 0.86 : 0.76, city, bdx && !ox);
  }
  // Rez-de-chaussée bordelais : arcade cintrée vitrée (commerce, porte cochère), imposte à rayons.
  {
    const ox = S * 2;
    if (bdx) {
      const x0 = ox + Math.round(S * 0.2);
      const x1 = ox + Math.round(S * 0.8);
      const r = (x1 - x0) / 2;
      const cx = (x0 + x1) / 2;
      const top = Math.round(S * 0.08) + r;
      // Claveaux (arc clair), puis vitrine sombre.
      ctx.fillStyle = 'rgba(255,248,232,0.5)';
      ctx.beginPath();
      ctx.arc(cx, top, r + 9, Math.PI, 0);
      ctx.lineTo(x1 + 9, S);
      ctx.lineTo(x0 - 9, S);
      ctx.fill();
      const gl = ctx.createLinearGradient(0, top - r, 0, S);
      gl.addColorStop(0, '#55606a');
      gl.addColorStop(0.35, '#2c333b');
      gl.addColorStop(1, '#1a1e23');
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(cx, top, r, Math.PI, 0);
      ctx.lineTo(x1, S);
      ctx.lineTo(x0, S);
      ctx.fill();
      // Imposte : traverse et rayons.
      ctx.strokeStyle = 'rgba(210,205,195,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x0, top);
      ctx.lineTo(x1, top);
      ctx.stroke();
      for (let k = 1; k < 6; k++) {
        const a = Math.PI + (k / 6) * Math.PI;
        ctx.beginPath();
        ctx.moveTo(cx, top);
        ctx.lineTo(cx + Math.cos(a) * r, top + Math.sin(a) * r);
        ctx.stroke();
      }
      // Menuiserie de la vitrine.
      ctx.fillStyle = 'rgba(200,195,185,0.8)';
      ctx.fillRect(cx - 2, top, 4, S - top);
      ctx.fillRect(x0, S - 34, x1 - x0, 4);
      // Clé de l'arcade.
      ctx.fillStyle = 'rgba(255,248,232,0.6)';
      ctx.fillRect(cx - 9, top - r - 12, 18, 16);
    } else {
      ctx.drawImage(c, 0, 0, S, S, ox, 0, S, S);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Dalles de trottoir et pavés clairs (niveaux de gris, teinte par les couleurs du sol). */
export function pavingTexture(warm: boolean | 'paris' = false): THREE.CanvasTexture {
  const rnd = mulberry32(41);
  if (warm === 'paris') return parisWalkTexture(rnd);
  return canvas(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const tile = (Math.floor(x / 64) * 7 + Math.floor(y / 32) * 13) % 5;
        const edge = x % 64 < 2 || y % 32 < 2 ? -38 : 0;
        const g = 196 + tile * 6 + (fbm(x / 22, y / 22, 3) - 0.5) * 30 + (rnd() - 0.5) * 22 + edge;
        const i = (y * s + x) * 4;
        // Bordeaux : pierre calcaire blonde (quais, places), plutôt que le gris.
        img.data[i] = warm ? g + 4 : g;
        img.data[i + 1] = warm ? g - 4 : g;
        img.data[i + 2] = warm ? g - 20 : g - 3;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

/** Trottoir parisien (0.18.4) : asphalte coulé gris (grain fin, reprises plus sombres en bandes,
 *  taches), au lieu des dalles de pierre blonde de Bordeaux. Même tuile de 256 px. */
function parisWalkTexture(rnd: () => number): THREE.CanvasTexture {
  return canvas(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        // Reprises : bandes rectangulaires un peu plus sombres ou plus claires (raccordables).
        const band = (Math.floor(x / 128) * 3 + Math.floor((y + (x < 128 ? 40 : 0)) / 96) * 5) % 4;
        const patch = band === 1 ? -9 : band === 3 ? 6 : 0;
        const grain = (rnd() - 0.5) * 26 + (rnd() < 0.04 ? 22 : 0);
        const g = 132 + patch + (fbm(x / 18, y / 18, 3) - 0.5) * 18 + grain - Math.max(0, fbm(x / 9 + 30, y / 9, 2) - 0.68) * 70;
        const i = (y * s + x) * 4;
        img.data[i] = g;
        img.data[i + 1] = g + 1;
        img.data[i + 2] = g + 4;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

/** Carte de normales de vaguelettes, raccordable (bruit calculé sur un tore). */
export function waterNormalTexture(): THREE.CanvasTexture {
  const S = 256;
  const h = new Float32Array(S * S);
  const T = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const a = (x / S) * T;
      const b = (y / S) * T;
      let v = 0;
      // Somme d'ondes de directions variées, nombres d'onde entiers (raccord parfait).
      const waves = [
        [3, 1, 0.5], [1, 4, 1.3], [5, -2, 2.1], [-3, 5, 0.7], [7, 3, 2.9], [2, -7, 4.2], [9, 5, 1.1], [-6, 9, 3.3], [11, -4, 5.0], [4, 12, 0.2],
      ];
      for (const [kx, ky, ph] of waves) v += Math.sin(kx * a + ky * b + ph) / Math.hypot(kx, ky);
      v += (fbm(Math.cos(a) * 3 + 5, Math.sin(a) * 3 + Math.cos(b) * 3, 3) - 0.5) * 0.6 * Math.sin(b * 2 + 1);
      h[y * S + x] = v;
    }
  }
  return canvas(
    S,
    (ctx) => {
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x - 1 + S) % S)];
          const dy = h[((y + 1) % S) * S + x] - h[((y - 1 + S) % S) * S + x];
          const n = new THREE.Vector3(-dx * 2.2, -dy * 2.2, 1).normalize();
          const i = (y * S + x) * 4;
          img.data[i] = (n.x * 0.5 + 0.5) * 255;
          img.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
          img.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
          img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    false,
  );
}

// ------------------------------------------------------------------ eau

export interface Water {
  /** Groupe des tuiles de la nappe (0.22.0). */
  mesh: THREE.Object3D;
  /** Tuiles (à masquer au-delà de la brume). */
  tiles: THREE.Mesh[];
  tick(t: number): void;
  /** Reflet des rives (0.13.24) : sonde invisible à ajouter à la scène, ou null (pas de lac). */
  mirror?: THREE.Mesh | null;
  /** Couleurs du ciel (zénith, horizon) et force du soleil, posées par l'ambiance (0.13.10). */
  sky?(zen: THREE.Color, hor: THREE.Color, sun: number): void;
}

/**
 * Plans d'eau d'un parcours réel : grille posée 0,35 m sous le relief mesuré (plat sur les lacs),
 * limitée aux cases qui touchent de l'eau, découpée au pixel près par le masque (bord adouci).
 */
/** `flat` : niveau fixe de l'eau (Bordeaux : Garonne 4,2 m sous les quais). */
/** Reflets (lacs, miroir d'eau) retenus jusqu'à cette date (ms, `performance.now`) : le rendu
 *  dans une image à part (sans tonalité) compile une seconde série de shaders ; World la pose
 *  quelques secondes après le départ pour que l'écran de chargement n'attende pas (0.18.2). */
export const MIRROR_HOLD = { until: 0 };

/** Options du reflet des lacs : taille de l'image (px), une image sur `every`, objets à masquer. */
export interface MirrorOpts {
  size: number;
  every: number;
  hide: () => THREE.Object3D[];
}

/** Villes dont le fleuve coule entre des quais de pierre (0.23.84). */
export const QUAY_CITIES = ['paris', 'lyon', 'strasbourg'];

/** Eau du masque, adoucie en ville à quais : le même bord pour le mur, le sol découpé et le fleuve. */
function waterMask(c: Course): Uint8Array {
  const { w, h, data } = c.real!.mask!;
  let cur = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) cur[k] = data[k * 4 + 1]!;
  if (!QUAY_CITIES.includes(c.real!.id ?? '')) return cur;
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let sum = 0;
      for (let u = -2; u <= 2; u++) sum += cur[j * w + Math.max(0, Math.min(w - 1, i + u))]!;
      tmp[j * w + i] = sum / 5;
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let sum = 0;
      for (let v = -2; v <= 2; v++) sum += tmp[Math.max(0, Math.min(h - 1, j + v)) * w + i]!;
      out[j * w + i] = sum / 5;
    }
    cur = out;
  }
  return cur;
}

export function buildWater(c: Course, flat?: number, mirrorOpts?: MirrorOpts | null, cap?: (x: number, z: number, y: number) => number): Water | null {
  const r = c.real;
  if (!r?.mask) return null;
  const { w, h } = r.mask;
  const g = r.relief;
  const W = (g.nx - 1) * g.maille;
  const H = (g.nz - 1) * g.maille;
  const red = waterMask(c);
  let any = 0;
  for (let k = 0; k < w * h; k++) if (red[k]! > 127) any++;
  if (any < 20) return null;
  const sp = Math.max(12, g.maille);
  const cx = Math.ceil(W / sp);
  const cz = Math.ceil(H / sp);
  const flag = new Uint8Array(cx * cz);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (red[j * w + i] < 128) continue;
      const a = Math.min(cx - 1, Math.floor(((i + 0.5) / w) * cx));
      const b = Math.min(cz - 1, Math.floor(((j + 0.5) / h) * cz));
      for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) {
        const aa = a + da;
        const bb = b + db;
        if (aa >= 0 && bb >= 0 && aa < cx && bb < cz) flag[bb * cx + aa] = 1;
      }
    }
  }
  const vid = new Int32Array((cx + 1) * (cz + 1)).fill(-1);
  // Points de route sur un pont : l'eau reste sous le tablier (le relief grossier, lui, remonte
  // près des culées et la faisait passer par-dessus : capture iPad 0.5.10).
  const deck: number[] = [];
  for (let i = 0; i < c.n; i += 2) if (c.bridge[i]) deck.push(c.x[i], c.y[i], c.z[i]);
  const level = (x: number, z: number) => {
    // Surface plane : le plus bas du relief alentour (pas de nappe qui grimpe sur les berges).
    let y = Math.min(c.terrain(x, z), c.terrain(x + sp, z), c.terrain(x - sp, z), c.terrain(x, z + sp), c.terrain(x, z - sp)) - 0.35;
    for (let k = 0; k < deck.length; k += 3) {
      const d = Math.hypot(deck[k] - x, deck[k + 2] - z);
      if (d < 40) y = Math.min(y, deck[k + 1] - 2.5);
    }
    // Mer (0.23.80) : le relief descend sous l'eau (fonds marins), la surface reste au niveau zéro.
    if (r.mer) y = Math.max(y, 0.12);
    return flat !== undefined ? Math.max(y, flat) : y;
  };
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const dropped = new Set<number>();
  const vert = (i: number, j: number) => {
    const k = j * (cx + 1) + i;
    if (vid[k] < 0) {
      vid[k] = pos.length / 3;
      const x = g.x0 + Math.min(W, i * sp);
      const z = g.z0 + Math.min(H, j * sp);
      const y0 = level(x, z);
      const y1 = cap ? cap(x, z, y0) : y0;
      // 0.22.29 : sommet qui flotterait sur le sol affiché : maille d'eau retirée.
      // Ville à quais : maille abaissée plutôt que retirée (le sol y est découpé, on verrait un trou).
      const quays = QUAY_CITIES.includes(r.id ?? '');
      if (!quays && y1 < y0 - 0.01) dropped.add(vid[k]);
      pos.push(x, quays ? y1 : y0, z);
      uv.push(x / 9, z / 9);
    }
    return vid[k];
  };
  for (let j = 0; j < cz; j++) {
    for (let i = 0; i < cx; i++) {
      if (!flag[j * cx + i]) continue;
      const a = vert(i, j);
      const b = vert(i + 1, j);
      const d = vert(i, j + 1);
      const e = vert(i + 1, j + 1);
      if (dropped.has(a) || dropped.has(b) || dropped.has(d) || dropped.has(e)) continue;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const maskTex = new THREE.DataTexture(red, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter;
  maskTex.needsUpdate = true;
  // Fleuve chargé de limon (Garonne) : brun « café au lait », moins de reflets, clapot plus doux.
  const muddy = r.eau === 'limon';
  // Seine (0.18.4) : vert-de-gris, plutôt que le bleu des lacs.
  const seine = r.style === 'paris';
  const mat = new THREE.MeshStandardMaterial({
    color: muddy ? 0x6b5536 : seine ? 0x34443a : ['nice', 'marseille', 'cap-ferrat', 'piana'].includes(r.id ?? '') ? 0x0b6488 : 0x1b4450,
    roughness: muddy ? 0.22 : 0.06,
    metalness: 0.05,
    envMapIntensity: muddy ? 0.55 : seine ? 0.75 : 1,
    normalMap: waterNormalTexture(),
    normalScale: muddy ? new THREE.Vector2(0.14, 0.14) : new THREE.Vector2(0.22, 0.22),
  });
  const uniforms = {
    uTime: { value: 0 },
    uMask: { value: maskTex },
    uMaskO: { value: new THREE.Vector2(g.x0, g.z0) },
    uMaskS: { value: new THREE.Vector2(W, H) },
    uZen: { value: new THREE.Color(0x2f6cc4) },
    uHor: { value: new THREE.Color(0xbfd5ea) },
    uSunK: { value: 1 },
    uMuddy: { value: muddy ? 1 : 0 },
    uRefl: { value: null as THREE.Texture | null },
    uReflM: { value: new THREE.Matrix4() },
    uReflY: { value: 0 },
    uReflOn: { value: 0 },
    // Fleuve de ville (Seine) : clapot, l'image des rives s'y devine seulement (un miroir avant 0.23.84).
    uReflK: { value: seine ? 0.4 : 1 },
    // Eau bordée de quais (0.23.84) : ni haut-fond clair ni écume au pied des murs.
    uShoreK: { value: QUAY_CITIES.includes(r.id ?? '') ? 0 : 1 },
  };
  // Reflet des rives (0.13.24) : niveau le plus fréquent de la nappe (le lac ou la mer ; un fleuve
  // à un autre niveau garde le seul reflet du ciel). Sonde = `Reflector` de three dont le matériau
  // n'écrit rien : son rendu miroir (sans recalcul des ombres) sert de texture à l'eau.
  let mirror: THREE.Mesh | null = null;
  if (mirrorOpts && !muddy && pos.length >= 600) {
    const bins = new Map<number, number>();
    for (let k = 1; k < pos.length; k += 3) {
      const b = Math.round(pos[k] * 2);
      bins.set(b, (bins.get(b) ?? 0) + 1);
    }
    let best = 0;
    let bestN = 0;
    for (const [b, nb] of bins) if (nb > bestN) [best, bestN] = [b, nb];
    if (bestN >= (pos.length / 3) * 0.25) {
      // Niveau : moyenne des sommets de la classe et de ses voisines (±0,5 m).
      let sy = 0;
      let ny = 0;
      for (let k = 1; k < pos.length; k += 3) if (Math.abs(pos[k] * 2 - best) <= 1) (sy += pos[k], ny++);
      const yL = sy / ny;
      const probe = new Reflector(new THREE.PlaneGeometry(1, 1), {
        textureWidth: mirrorOpts.size,
        textureHeight: mirrorOpts.size,
        clipBias: 0.02,
        multisample: 0,
      });
      screenLike(probe.getRenderTarget());
      probe.rotation.x = -Math.PI / 2;
      probe.position.set(g.x0 + W / 2, yL, g.z0 + H / 2);
      probe.updateMatrixWorld();
      const pm = probe.material as THREE.ShaderMaterial;
      pm.colorWrite = false;
      pm.depthWrite = false;
      pm.depthTest = false;
      probe.frustumCulled = false;
      probe.renderOrder = -1000;
      probe.name = 'reflet-lac';
      const inv = probe.matrixWorld.clone().invert();
      const texM = pm.uniforms.textureMatrix.value as THREE.Matrix4;
      const draw = probe.onBeforeRender.bind(probe);
      let frame = 0;
      const fr = new THREE.Frustum();
      const pv = new THREE.Matrix4();
      probe.onBeforeRender = (renderer, scene, camera, ...rest) => {
        // Caméra au-dessus de la nappe, et pas trop haut (survol) : sinon rien. Pas de reflet
        // avant `MIRROR_HOLD.until` (0.18.2 : le premier reflet compile ses propres shaders).
        if (performance.now() < MIRROR_HOLD.until || camera.position.y < yL + 0.3 || camera.position.y > yL + 900) {
          uniforms.uReflOn.value = 0;
          return;
        }
        // Lac hors du champ : pas de rendu miroir (le décor serait dessiné deux fois pour rien).
        fr.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        if (!fr.intersectsSphere(geo.boundingSphere!)) {
          uniforms.uReflOn.value = 0;
          return;
        }
        if (frame++ % mirrorOpts.every === 0) {
          const hidden = mirrorOpts.hide().filter((o) => o.visible);
          mesh.visible = false;
          for (const o of hidden) o.visible = false;
          draw(renderer, scene, camera, ...rest);
          mesh.visible = true;
          for (const o of hidden) o.visible = true;
          uniforms.uReflM.value.copy(texM).multiply(inv);
        }
        uniforms.uReflOn.value = 1;
      };
      uniforms.uRefl.value = probe.getRenderTarget().texture;
      uniforms.uReflY.value = yL;
      mirror = probe;
    }
  }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uMaskO;\nuniform vec2 uMaskS;\nuniform mat4 uReflM;\nvarying vec2 vMaskUv;\nvarying vec4 vReflP;\nvarying float vWy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMaskUv = (position.xz - uMaskO) / uMaskS;\nvReflP = uReflM * modelMatrix * vec4(position, 1.0);\nvWy = (modelMatrix * vec4(position, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMask;\nuniform float uTime;\nuniform vec3 uZen;\nuniform vec3 uHor;\nuniform float uSunK;\nuniform float uMuddy;\nuniform sampler2D uRefl;\nuniform float uReflY;\nuniform float uReflOn;\nuniform float uReflK;\nuniform float uShoreK;\nvarying vec2 vMaskUv;\nvarying vec4 vReflP;\nvarying float vWy;\nfloat wHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat wNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y); }')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat wM = texture2D(uMask, vMaskUv).r;\nif (wM < 0.5) discard;')
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 n1 = texture2D(normalMap, vNormalMapUv + vec2(uTime * 0.013, uTime * 0.006)).xyz * 2.0 - 1.0;
         vec3 n2 = texture2D(normalMap, vNormalMapUv * 0.31 + vec2(-uTime * 0.006, uTime * 0.009)).xyz * 2.0 - 1.0;
         vec3 mapN = normalize(vec3((n1.xy + n2.xy) * normalScale, 1.0));
         normal = normalize(tbn * mapN);`,
      )
      // Eau vivante (0.13.10) : reflet du ciel selon l'angle (Fresnel), eau claire près des
      // rives (turquoise sur le sable, brune dans un fleuve), écume qui bat sur la rive.
      .replace(
        '#include <opaque_fragment>',
        `vec3 wRefC = vec3(0.0);
        float wRefK = 0.0;
        {
          vec3 wV = normalize(vViewPosition);
          float wCos = clamp(dot(normalize(normal), -wV), 0.0, 1.0);
          float wF = 0.02 + 0.98 * pow(1.0 - wCos, 5.0);
          // Reflet du ciel : plutôt le bleu du zénith (l'horizon pur fait une nappe blanche
          // qu'on confond avec la brume), avec des risées plus sombres qui gardent l'eau lisible au loin.
          vec3 wSky = mix(uZen * 0.8, uHor * 0.7, pow(1.0 - wCos, 6.0) * 0.6) * (0.5 + 0.45 * uSunK);
          vec2 wQ = vMaskUv * vec2(5200.0, 5200.0);
          float wRip = wNoise(wQ * 0.08 + vec2(uTime * 0.05, -uTime * 0.03)) * 0.6 + wNoise(wQ * 0.3 - uTime * 0.11) * 0.4;
          float wK = wF * (1.0 - 0.5 * uMuddy) * 0.78 * (0.55 + 0.7 * wRip);
          outgoingLight = mix(outgoingLight, wSky, clamp(wK * 0.8, 0.0, 0.7));
          // Reflet des rives (0.13.24) : image miroir déformée par les vaguelettes, d'autant plus
          // forte que le regard est rasant ; seulement sur la nappe au niveau du miroir.
          // 0.22.24 : l'image miroir est rendue comme l'écran (tonalité et sRGB, screenLike) :
          // décodée ici, mélangée après la tonalité (plus bas).
          if (uReflOn > 0.5 && abs(vWy - uReflY) < 1.2) {
            vec2 wRuv = vReflP.xy / vReflP.w + mapN.xy * 0.035;
            vec3 wRef = sRGBTransferEOTF(texture2D(uRefl, clamp(wRuv, 0.002, 0.998))).rgb;
            // 0.13.25 : reflet un peu assombri (l'eau absorbe) : le lac sortait laiteux.
            wRefK = mix(0.38, 0.85, pow(1.0 - wCos, 2.0)) * (0.75 + 0.25 * wRip) * uReflK;
            wRefC = wRef * vec3(0.66, 0.74, 0.78);
          }
          float wShallow = (1.0 - smoothstep(0.5, 0.86, wM)) * uShoreK;
          vec3 wClear = mix(vec3(0.16, 0.42, 0.40), vec3(0.42, 0.34, 0.22), uMuddy) * (0.5 + 0.5 * uSunK);
          outgoingLight = mix(outgoingLight, wClear, wShallow * 0.55);
          wRefK *= 1.0 - wShallow * 0.55;
          // 0.22.5 : écume calculée seulement sur la bande de rive (masque < 0,74).
          if (wM < 0.74 && uShoreK > 0.5) {
            vec2 wP = vMaskUv * 900.0;
            float wWave = sin(uTime * 1.3 + wNoise(wP * 0.7) * 6.0);
            float wBand = smoothstep(0.5, 0.56, wM) * (1.0 - smoothstep(0.56 + 0.05 * wWave, 0.68 + 0.05 * wWave, wM));
            float wFoam = wBand * smoothstep(0.35, 0.75, wNoise(wP * 3.0 + vec2(uTime * 0.4, 0.0))) * (1.0 - 0.7 * uMuddy);
            outgoingLight = mix(outgoingLight, vec3(0.92, 0.94, 0.95) * (0.45 + 0.55 * uSunK), wFoam * 0.8);
            wRefK *= 1.0 - wFoam * 0.8;
          }
        }
        #include <opaque_fragment>`,
      )
      .replace('#include <tonemapping_fragment>', '#include <tonemapping_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, wRefC, wRefK);');
  };
  mat.customProgramCacheKey = () => 'water8';
  // 0.22.0 : nappe découpée en tuiles de 1,5 km (mêmes sommets, index par tuile) : seules les
  // tuiles dans le champ sont dessinées, et le monde masque celles au-delà de la brume. Avant,
  // un seul maillage (235 k triangles pour l'estuaire du Médoc) était toujours dessiné en entier.
  const mesh = new THREE.Group();
  const tiles: THREE.Mesh[] = [];
  {
    const TILE = 1500;
    const cells = new Map<string, number[]>();
    for (let t = 0; t < idx.length; t += 3) {
      const v = idx[t] * 3;
      const key = `${Math.floor(pos[v] / TILE)},${Math.floor(pos[v + 2] / TILE)}`;
      let l = cells.get(key);
      if (!l) cells.set(key, (l = []));
      l.push(idx[t], idx[t + 1], idx[t + 2]);
    }
    const box = new THREE.Box3();
    const pv = new THREE.Vector3();
    for (const l of cells.values()) {
      const tg = new THREE.BufferGeometry();
      for (const k of ['position', 'uv', 'normal']) tg.setAttribute(k, geo.getAttribute(k));
      tg.setIndex(l);
      box.makeEmpty();
      for (const vi of l) box.expandByPoint(pv.set(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]));
      tg.boundingBox = box.clone();
      tg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const tm = new THREE.Mesh(tg, mat);
      tm.receiveShadow = true;
      tm.name = 'eau';
      mesh.add(tm);
      tiles.push(tm);
    }
  }
  return {
    mesh,
    tiles,
    mirror,
    tick: (t) => (uniforms.uTime.value = t),
    sky: (zen, hor, sun) => {
      uniforms.uZen.value.copy(zen);
      uniforms.uHor.value.copy(hor);
      uniforms.uSunK.value = sun;
    },
  };
}

// ------------------------------------------------------------------ bâtiments

export interface BuildingSet {
  meshes: THREE.Mesh[];
  count: number;
  /** Couleur des fenêtres allumées (noir le jour). */
  glow: THREE.Color;
  /** Reflet du ciel dans les vitres (0.13.8), posé selon l'ambiance. */
  sky: THREE.Color;
}

// Enduits de ville (pierre claire). Villages : couleurs par région dans regions.ts.
const CITY_WALLS = [0xeee2c8, 0xe6d6b8, 0xf2eadb, 0xdccbab, 0xe9dcc6, 0xd8cfc2];
// Briques (du rouge au brun).
const BRICKS = [0xa66856, 0x95594b, 0x805046, 0x765248, 0x9c725e];
const CITY_ROOFS = [0x6d7177, 0x7a7e84, 0x5f6368, 0x9a5a40, 0x8c4f38];
// Bordeaux : pierre blonde (plus ou moins patinée), toits mansardés en zinc ou ardoise.
// 0.13.11 : pierre blonde de Bordeaux, claire et peu saturée (façades des quais quasi uniformes).
const BDX_WALLS = [0xe0d2b3, 0xd9c9a7, 0xe6dbc2, 0xd2c19e, 0xdccdb0, 0xcfc3a8, 0xd8caa9];
const BDX_ZINC = [0x5d6670, 0x67717b, 0x535b65, 0x6f7781, 0x4d5560];
// 0.23.74 : Bordeaux intra-muros, un immeuble ne ressemble pas au voisin (pierre ravalée, miel,
// patinée, noircie, enduit blanc, ocre, rosée) et les couvertures mêlent ardoise, zinc et tuiles.
const BDX_STONE = [0xe8d8ae, 0xdcc28e, 0xece4cf, 0xc7b28c, 0xb2a58a, 0x9d937f, 0xf2ede0, 0xd8b483, 0xc5bdac, 0xdfbfa3, 0xe3cf9f, 0xb8a684];
const BDX_COVER = [0x4a525d, 0x5d6670, 0x747d86, 0x3f454d, 0xb0674a, 0x9a5a40, 0x8a6450, 0xbc7d55, 0x6e564a];
// Toits plats : gris.
const FLAT_ROOFS = [0x8f9193, 0x9b9b97, 0x7f8286, 0xa3a39e];

/**
 * Bâtiments réels : murs extrudés depuis l'emprise BD TOPO (façades à fenêtres, une travée par
 * 3,4 m et un étage par 3,1 m), toit plat en ville, toit à deux pans pour les maisons simples
 * hors ville. Regroupés par cases de 600 m (seules les cases visibles sont dessinées).
 */
const WHITE = new THREE.Color(0xffffff);

/** Point dans un polygone (x, z entrelacés). */
function inside(p: Float32Array, x: number, z: number): boolean {
  const np = p.length / 2;
  let c = false;
  for (let i = 0, j = np - 1; i < np; j = i++) {
    const xi = p[i * 2];
    const zi = p[i * 2 + 1];
    const xj = p[j * 2];
    const zj = p[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Caisson aligné sur les axes (quatre côtés et dessus) ; le matériau des toits est double face. */
function pushBox(out: number[], oc: number[], cx: number, cz: number, w: number, d: number, y0: number, y1: number, col: THREE.Color): void {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const z0 = cz - d / 2;
  const z1 = cz + d / 2;
  const quads = [
    [x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0],
    [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1],
    [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0],
    [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1],
    [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0],
  ];
  quads.forEach((q, k) => {
    out.push(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], q[8], q[0], q[1], q[2], q[6], q[7], q[8], q[9], q[10], q[11]);
    const f = k === 0 ? 1.05 : 0.95;
    for (let t = 0; t < 6; t++) oc.push(col.r * f, col.g * f, col.b * f);
  });
}

/** Caisson orienté (u = axe de la longueur), quatre côtés et dessus. */
/** Vrai si au moins 85 % du contour suit les axes (u, v) à 8° près. */
export function squareish(p: Float32Array, ux: number, uz: number): boolean {
  const np = p.length / 2;
  let along = 0;
  let all = 0;
  for (let k = 0; k < np; k++) {
    const j = (k + 1) % np;
    const dx = p[j * 2] - p[k * 2];
    const dz = p[j * 2 + 1] - p[k * 2 + 1];
    const l = Math.hypot(dx, dz);
    all += l;
    if (Math.max(Math.abs(dx * ux + dz * uz), Math.abs(dz * ux - dx * uz)) >= 0.99 * l) along += l;
  }
  return along >= 0.85 * all;
}

/**
 * Emprise découpée en rectangles (0.8.43, toits LiDAR) dans le repère (u, v) du bâtiment : grille
 * de 0,5 m, plus grand rectangle de cases non couvertes, puis élargi tant qu'il reste dans
 * l'emprise (les ailes passent sous le toit principal). Au plus 4 rectangles de 2,5 m de large.
 * Renvoie [a0, a1, b0, b1] par rectangle (coordonnées u, v depuis le centre).
 */
export function footprintRects(p: Float32Array, mx: number, mz: number, ux: number, uz: number): [number, number, number, number][] {
  const np = p.length / 2;
  const vx = -uz;
  const vz = ux;
  let a0 = Infinity;
  let a1 = -Infinity;
  let b0 = Infinity;
  let b1 = -Infinity;
  for (let k = 0; k < np; k++) {
    const a = (p[k * 2] - mx) * ux + (p[k * 2 + 1] - mz) * uz;
    const b = (p[k * 2] - mx) * vx + (p[k * 2 + 1] - mz) * vz;
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    b0 = Math.min(b0, b);
    b1 = Math.max(b1, b);
  }
  const S = 0.5;
  const W = Math.max(1, Math.min(160, Math.round((a1 - a0) / S)));
  const H = Math.max(1, Math.min(160, Math.round((b1 - b0) / S)));
  const inn = new Uint8Array(W * H);
  let total = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const a = a0 + (i + 0.5) * S;
      const b = b0 + (j + 0.5) * S;
      if (inside(p, mx + ux * a + vx * b, mz + uz * a + vz * b)) {
        inn[j * W + i] = 1;
        total++;
      }
    }
  }
  const cov = new Uint8Array(W * H);
  const out: [number, number, number, number][] = [];
  let covered = 0;
  const hist = new Int32Array(W);
  while (out.length < 4 && covered < total * 0.92) {
    // Plus grand rectangle de cases dans l'emprise et non couvertes (histogrammes par ligne).
    hist.fill(0);
    let best = 0;
    let bi0 = 0;
    let bi1 = 0;
    let bj0 = 0;
    let bj1 = 0;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) hist[i] = inn[j * W + i] && !cov[j * W + i] ? hist[i] + 1 : 0;
      const st: number[] = [];
      for (let i = 0; i <= W; i++) {
        const h = i < W ? hist[i] : 0;
        while (st.length && hist[st[st.length - 1]] >= h) {
          const top = st.pop()!;
          const hh = hist[top];
          const left = st.length ? st[st.length - 1] + 1 : 0;
          const area = hh * (i - left);
          if (area > best) {
            best = area;
            bi0 = left;
            bi1 = i - 1;
            bj0 = j - hh + 1;
            bj1 = j;
          }
        }
        st.push(i);
      }
    }
    if (best * S * S < 6 || Math.min(bi1 - bi0 + 1, bj1 - bj0 + 1) * S < 2.5) break;
    // Élargi dans l'emprise (cases déjà couvertes permises) : une aile rejoint le corps principal.
    const full = (i0: number, i1: number, j0: number, j1: number) => {
      if (i0 < 0 || j0 < 0 || i1 >= W || j1 >= H) return false;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!inn[j * W + i]) return false;
      return true;
    };
    let grow = true;
    while (grow) {
      grow = false;
      if (full(bi0 - 1, bi0 - 1, bj0, bj1)) (bi0--, (grow = true));
      if (full(bi1 + 1, bi1 + 1, bj0, bj1)) (bi1++, (grow = true));
      if (full(bi0, bi1, bj0 - 1, bj0 - 1)) (bj0--, (grow = true));
      if (full(bi0, bi1, bj1 + 1, bj1 + 1)) (bj1++, (grow = true));
    }
    for (let j = bj0; j <= bj1; j++) {
      for (let i = bi0; i <= bi1; i++) {
        if (!cov[j * W + i]) covered++;
        cov[j * W + i] = 1;
      }
    }
    out.push([a0 + bi0 * S, a0 + (bi1 + 1) * S, b0 + bj0 * S, b0 + (bj1 + 1) * S]);
  }
  return out;
}

/**
 * Toit à quatre pans sur un rectangle [a0, a1] × [b0, b1] du repère (u, v) : gouttière à `eave`,
 * pente `slope` (m/m), débord `oh`. Plusieurs rectangles du même bâtiment se recoupent : on voit le
 * plus haut, ce qui dessine les noues des maisons en L ou en T.
 */
function hipRoof(r: [number, number, number, number], mx: number, mz: number, ux: number, uz: number, eave: number, slope: number, oh: number, rc: THREE.Color, out: number[], oc: number[]): void {
  const vx = -uz;
  const vz = ux;
  let [a0, a1, b0, b1] = r;
  // Faîtage dans le sens le plus long du rectangle.
  const alongU = a1 - a0 >= b1 - b0;
  a0 -= oh;
  a1 += oh;
  b0 -= oh;
  b1 += oh;
  const half = (alongU ? b1 - b0 : a1 - a0) / 2;
  const rise = half * slope;
  const y0 = eave - oh * slope;
  const yr = y0 + rise;
  const P = (a: number, b: number, y: number): [number, number, number] => [mx + ux * a + vx * b, y, mz + uz * a + vz * b];
  const am = (a0 + a1) / 2;
  const bm = (b0 + b1) / 2;
  const e00 = P(a0, b0, y0);
  const e10 = P(a1, b0, y0);
  const e11 = P(a1, b1, y0);
  const e01 = P(a0, b1, y0);
  const r0 = alongU ? P(Math.min(am, a0 + half), bm, yr) : P(am, Math.min(bm, b0 + half), yr);
  const r1 = alongU ? P(Math.max(am, a1 - half), bm, yr) : P(am, Math.max(bm, b1 - half), yr);
  const tri = (q0: [number, number, number], q1: [number, number, number], q2: [number, number, number], c: THREE.Color) => {
    const ny = (q1[2] - q0[2]) * (q2[0] - q0[0]) - (q1[0] - q0[0]) * (q2[2] - q0[2]);
    const seq = ny >= 0 ? [q0, q1, q2] : [q0, q2, q1];
    for (const v of seq) out.push(v[0], v[1], v[2]);
    for (let i = 0; i < 3; i++) oc.push(c.r, c.g, c.b);
  };
  if (alongU) {
    tri(e00, e10, r1, rc);
    tri(e00, r1, r0, rc);
    tri(e11, e01, r0, rc);
    tri(e11, r0, r1, rc);
    tri(e01, e00, r0, rc);
    tri(e10, e11, r1, rc);
  } else {
    tri(e10, e11, r1, rc);
    tri(e10, r1, r0, rc);
    tri(e01, e00, r0, rc);
    tri(e01, r0, r1, rc);
    tri(e00, e10, r0, rc);
    tri(e11, e01, r1, rc);
  }
  // Dessous du débord (vu d'en bas) : deux triangles sombres, tournés vers le bas.
  const under = rc.clone().multiplyScalar(0.55);
  for (const [q0, q1, q2] of [[e00, e11, e10], [e00, e01, e11]] as [number, number, number][][]) {
    const ny = (q1[2] - q0[2]) * (q2[0] - q0[0]) - (q1[0] - q0[0]) * (q2[2] - q0[2]);
    for (const v of ny <= 0 ? [q0, q1, q2] : [q0, q2, q1]) out.push(v[0], v[1] - 0.02, v[2]);
    for (let i = 0; i < 3; i++) oc.push(under.r, under.g, under.b);
  }
}

function pushOBox(out: number[], oc: number[], cx: number, cz: number, ux: number, uz: number, len: number, wid: number, y0: number, y1: number, col: THREE.Color): void {
  const vx = -uz;
  const vz = ux;
  const P = (a: number, b: number): [number, number] => [cx + ux * a * len * 0.5 + vx * b * wid * 0.5, cz + uz * a * len * 0.5 + vz * b * wid * 0.5];
  const c = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
  for (let k = 0; k < 4; k++) {
    const p0 = c[k];
    const p1 = c[(k + 1) % 4];
    out.push(p0[0], y0, p0[1], p1[0], y0, p1[1], p1[0], y1, p1[1], p0[0], y0, p0[1], p1[0], y1, p1[1], p0[0], y1, p0[1]);
    const f = k % 2 ? 0.92 : 1;
    for (let t = 0; t < 6; t++) oc.push(col.r * f, col.g * f, col.b * f);
  }
  out.push(c[0][0], y1, c[0][1], c[1][0], y1, c[1][1], c[2][0], y1, c[2][1], c[0][0], y1, c[0][1], c[2][0], y1, c[2][1], c[3][0], y1, c[3][1]);
  for (let t = 0; t < 6; t++) oc.push(col.r * 1.05, col.g * 1.05, col.b * 1.05);
}

/**
 * Toit mansardé (Bordeaux) : brisis en zinc incliné depuis le haut des murs, rentré de `d`, terrasson
 * plat au-dessus ; lucarnes (une par travée) sur les façades proches du parcours. Renvoie faux si le
 * contour rentré n'est pas valable (bâtiment trop étroit ou trop découpé).
 */
function mansard(p: Float32Array, top: number, d: number, H: number, wall: THREE.Color, zinc: THREE.Color, dormers: boolean, bay: number, rp: number[], rc: number[]): boolean {
  const np = p.length / 2;
  // Normales intérieures, orientées une fois pour toutes d'après un point d'essai.
  let sgn = 1;
  {
    let best = 0;
    let bk = 0;
    for (let k = 0; k < np; k++) {
      const j = (k + 1) % np;
      const l = Math.hypot(p[j * 2] - p[k * 2], p[j * 2 + 1] - p[k * 2 + 1]);
      if (l > best) {
        best = l;
        bk = k;
      }
    }
    const j = (bk + 1) % np;
    const dx = (p[j * 2] - p[bk * 2]) / best;
    const dz = (p[j * 2 + 1] - p[bk * 2 + 1]) / best;
    const mx = (p[j * 2] + p[bk * 2]) / 2;
    const mz = (p[j * 2 + 1] + p[bk * 2 + 1]) / 2;
    if (!inside(p, mx - dz * 0.3, mz + dx * 0.3)) sgn = -1;
  }
  const nrm: number[] = [];
  for (let k = 0; k < np; k++) {
    const j = (k + 1) % np;
    const dx = p[j * 2] - p[k * 2];
    const dz = p[j * 2 + 1] - p[k * 2 + 1];
    const l = Math.hypot(dx, dz) || 1;
    nrm.push((-dz / l) * sgn, (dx / l) * sgn);
  }
  const q = new Float32Array(np * 2);
  for (let k = 0; k < np; k++) {
    const i = (k - 1 + np) % np;
    const n1x = nrm[i * 2];
    const n1z = nrm[i * 2 + 1];
    const n2x = nrm[k * 2];
    const n2z = nrm[k * 2 + 1];
    const den = Math.max(0.35, 1 + n1x * n2x + n1z * n2z);
    q[k * 2] = p[k * 2] + (d * (n1x + n2x)) / den;
    q[k * 2 + 1] = p[k * 2 + 1] + (d * (n1z + n2z)) / den;
    if (!inside(p, q[k * 2], q[k * 2 + 1])) return false;
  }
  // Le contour rentré doit garder le même sens (sinon il s'est retourné : bâtiment trop étroit).
  let a0 = 0;
  let a1 = 0;
  for (let k = 0; k < np; k++) {
    const j = (k + 1) % np;
    a0 += p[k * 2] * p[j * 2 + 1] - p[j * 2] * p[k * 2 + 1];
    a1 += q[k * 2] * q[j * 2 + 1] - q[j * 2] * q[k * 2 + 1];
  }
  if (a0 * a1 <= 0 || Math.abs(a1) < Math.abs(a0) * 0.25) return false;
  const yT = top + H;
  // Brisis.
  for (let k = 0; k < np; k++) {
    const j = (k + 1) % np;
    rp.push(p[k * 2], top, p[k * 2 + 1], p[j * 2], top, p[j * 2 + 1], q[j * 2], yT, q[j * 2 + 1], p[k * 2], top, p[k * 2 + 1], q[j * 2], yT, q[j * 2 + 1], q[k * 2], yT, q[k * 2 + 1]);
    for (let t = 0; t < 6; t++) rc.push(zinc.r, zinc.g, zinc.b);
  }
  // Terrasson (plus sombre).
  const contour: THREE.Vector2[] = [];
  for (let k = 0; k < np; k++) contour.push(new THREE.Vector2(q[k * 2], q[k * 2 + 1]));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const dk = zinc.clone().multiplyScalar(0.82);
  for (const t of tris) for (const i of t) {
    rp.push(q[i * 2], yT, q[i * 2 + 1]);
    rc.push(dk.r, dk.g, dk.b);
  }
  // Lucarnes : façade en pierre, fenêtre sombre, petit toit à deux pans en zinc.
  if (dormers) {
    const win = new THREE.Color(0x262c33);
    for (let k = 0; k < np; k++) {
      const j = (k + 1) % np;
      const ex = p[j * 2] - p[k * 2];
      const ez = p[j * 2 + 1] - p[k * 2 + 1];
      const len = Math.hypot(ex, ez);
      if (len < 4.5) continue;
      const ux = ex / len;
      const uz = ez / len;
      const nx = nrm[k * 2];
      const nz = nrm[k * 2 + 1];
      const count = Math.floor((len - 1.2) / bay);
      const start = (len - (count - 1) * bay) / 2;
      for (let m = 0; m < count; m++) {
        const t = start + m * bay;
        // Pied de la lucarne : au tiers bas du brisis.
        const fx = p[k * 2] + ux * t + nx * d * 0.3;
        const fz = p[k * 2 + 1] + uz * t + nz * d * 0.3;
        const y0 = top + H * 0.15;
        const y1 = top + H * 0.72;
        const w = 0.6;
        const depth = d * 1.1;
        const L = (s: number, back: number): [number, number] => [fx + ux * s + nx * back, fz + uz * s + nz * back];
        const fl = L(-w, 0);
        const fr = L(w, 0);
        const bl = L(-w, depth);
        const br = L(w, depth);
        const quad = (a: number[], b: number[], c: number[], e: number[], col: THREE.Color) => {
          rp.push(...a, ...b, ...c, ...a, ...c, ...e);
          for (let t2 = 0; t2 < 6; t2++) rc.push(col.r, col.g, col.b);
        };
        // Façade, jouées, fenêtre (légèrement en avant).
        quad([fl[0], y0, fl[1]], [fr[0], y0, fr[1]], [fr[0], y1, fr[1]], [fl[0], y1, fl[1]], wall);
        quad([fl[0], y0, fl[1]], [fl[0], y1, fl[1]], [bl[0], y1, bl[1]], [bl[0], y0, bl[1]], wall.clone().multiplyScalar(0.85));
        quad([fr[0], y0, fr[1]], [br[0], y0, br[1]], [br[0], y1, br[1]], [fr[0], y1, fr[1]], wall.clone().multiplyScalar(0.85));
        const wl = L(-w * 0.62, -0.03);
        const wr = L(w * 0.62, -0.03);
        quad([wl[0], y0 + 0.15, wl[1]], [wr[0], y0 + 0.15, wr[1]], [wr[0], y1 - 0.15, wr[1]], [wl[0], y1 - 0.15, wl[1]], win);
        // Petit toit et fronton.
        const rf = L(0, -0.1);
        const rb = L(0, depth);
        const ry = y1 + 0.55;
        const el = L(-w - 0.1, -0.1);
        const er = L(w + 0.1, -0.1);
        const ebl = L(-w - 0.1, depth);
        const ebr = L(w + 0.1, depth);
        quad([el[0], y1, el[1]], [rf[0], ry, rf[1]], [rb[0], ry, rb[1]], [ebl[0], y1, ebl[1]], zinc);
        quad([rf[0], ry, rf[1]], [er[0], y1, er[1]], [ebr[0], y1, ebr[1]], [rb[0], ry, rb[1]], zinc);
        rp.push(fl[0], y1, fl[1], fr[0], y1, fr[1], rf[0], ry - 0.05, rf[1]);
        for (let t2 = 0; t2 < 3; t2++) rc.push(wall.r, wall.g, wall.b);
      }
    }
  }
  return true;
}

/** Un coin ou un point des murs (tous les 2 m) sur la chaussée : bâtiment écarté (sinon mur en travers de la route). */
function touchesRoad(p: Float32Array, onRoad: (x: number, z: number) => boolean): boolean {
  const np = p.length / 2;
  for (let k = 0; k < np; k++) {
    const j = (k + 1) % np;
    const ax = p[k * 2], az = p[k * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let t = 0; t < steps; t++) if (onRoad(ax + ((bx - ax) * t) / steps, az + ((bz - az) * t) / steps)) return true;
  }
  return false;
}

export function buildBuildings(list: Building[], groundAt: (x: number, z: number) => number, city: boolean, roadDist: (x: number, z: number) => number, margin: number, style = '', walls: WallSets | null = null): BuildingSet {
  // Paris (0.18.4) : même immeuble en pierre que Bordeaux, avec balcons filants et devantures.
  const paris = style === 'paris';
  const bdx = style === 'bordeaux' || paris;
  // Style régional (0.11.0, regions.ts) : couleurs des murs et des toits, pente, brique, colombages.
  // `style` : 'bordeaux' ou identifiant de région ('gironde' = Graves).
  const R = facadeRegion(style);
  const avoid = (x: number, z: number) => roadDist(x, z) < margin;
  const rnd = mulberry32(77);
  // 0.18.8 : 400 m (260 avant) ; 0.22.0 : 600 m (Cap Ferrat : 14 cases de murs et 14 de toits
  // dans le champ, ≈ 2 000 triangles chacune).
  const cell = 600;
  type Acc = { wp: number[]; wu: number[]; wc: number[]; ws: number[]; wf: number[]; wg: number[]; wq: number[]; rp: number[]; rc: number[] };
  const cells = new Map<string, Acc>();
  const col = new THREE.Color();
  const rcol = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  let count = 0;
  let prevWall = -1;
  for (const b of list) {
    const p = b.pts;
    const np = p.length / 2;
    if (np < 3) continue;
    let mx = 0;
    let mz = 0;
    let area = 0;
    for (let k = 0; k < np; k++) {
      const j = (k + 1) % np;
      mx += p[k * 2];
      mz += p[k * 2 + 1];
      area += p[k * 2] * p[j * 2 + 1] - p[j * 2] * p[k * 2 + 1];
    }
    mx /= np;
    mz /= np;
    if (Math.abs(area) < 8) continue;
    // Contour vérifié seulement si le bâtiment est assez près de la route pour la toucher.
    let rad = 0;
    for (let k = 0; k < np; k++) rad = Math.max(rad, Math.hypot(p[k * 2] - mx, p[k * 2 + 1] - mz));
    const dc = roadDist(mx, mz);
    if (dc < margin || (dc - rad < margin && touchesRoad(p, avoid))) continue;
    // Sens des sommets : normales des murs vers l'extérieur.
    const ccw = area < 0;
    // Sur une pente, les murs descendent jusqu'au point le plus bas et la hauteur se compte depuis
    // le point le plus haut : plus de bâtiment à moitié enterré côté amont (captures du Cap Ferrat).
    let base = groundAt(mx, mz);
    let high = base;
    for (let k = 0; k < np; k += Math.max(1, Math.floor(np / 8))) {
      const g = groundAt(p[k * 2], p[k * 2 + 1]);
      base = Math.min(base, g);
      high = Math.max(high, g);
    }
    const y0 = base - 1.2;
    // LiDAR HD (0.8.43) : vraie hauteur de gouttière, toit à pans ou plat mesuré.
    // 0.22.45 : gouttière LiDAR invraisemblable devant la hauteur BD TOPO (arbre au-dessus du toit,
    // Bourgogne : 16,8 m pour 6 m → mur de 30 m sur la pente) : on garde la BD TOPO.
    const lid = b.eave !== undefined && b.ridge !== undefined && !(b.h > 0 && b.eave > Math.max(b.h * 1.8, b.h + 6));
    // Sarlat (0.30.0) : maisons de pierre à toits de lauze très pentus, jamais plats ni « immeubles ».
    const sarlat = style === 'sarlat';
    const lidPitched = lid && (!b.flat || sarlat);
    let top = Math.min(high, base + 12) + (lid ? Math.max(2.2, b.eave!) : b.h);
    if (sarlat && b.kind !== 2) top -= Math.max(0, (lid ? b.eave! : b.h) - 10);
    const key = `${Math.floor(mx / cell)},${Math.floor(mz / cell)}`;
    let A = cells.get(key);
    if (!A) cells.set(key, (A = { wp: [], wu: [], wc: [], ws: [], wf: [], wg: [], wq: [], rp: [], rc: [] }));
    // Bordeaux : les bâtiments « commerciaux » du centre sont aussi des immeubles en pierre.
    // 0.23.20 : un « commercial » haut (hôtel, résidence) garde des fenêtres ; l'habillage entrepôt,
    // presque aveugle, faisait de grands blocs gris (Biarritz).
    const ind = b.kind === 1 && !bdx && (lid ? b.eave! : b.h) <= 8 && !(sarlat && Math.abs(area) / 2 < 500);
    const mon = b.kind === 2;
    const brick = !bdx && !ind && !mon && ((R.brick > 0 && rnd() < (city ? 0.1 : R.brick)) || !!b.palace);
    // 0.23.109 : les grands immeubles d'Alsace en grès rose, crème et ocre (le vert menthe et le bleu
    // pâle sont des couleurs de maisons de village).
    const tall = city && R.id === 'alsace' && Math.max(b.eave ?? 0, b.h) >= 7;
    const walls = style === 'bordeaux' ? BDX_STONE : bdx ? BDX_WALLS : city && R.id === 'tempere' ? CITY_WALLS : tall ? [0xd9a894, 0xece0c6, 0xdcc9a4, 0xf0e8d8, 0xc99a86, 0xe2c08c] : R.walls;
    col.setHex(ind ? [0x9ea3a6, 0xb5b0a4, 0x8d949a][Math.floor(rnd() * 3)] : mon ? 0xd9ccb0 : brick ? BRICKS[Math.floor(rnd() * BRICKS.length)] : walls[Math.floor(rnd() * walls.length)]);
    col.multiplyScalar(0.94 + rnd() * 0.08);
    rcol.setHex(ind ? 0x6c7378 : (city && R.id === 'tempere' ? CITY_ROOFS : R.roofs)[Math.floor(rnd() * 5)]);
    rcol.multiplyScalar(0.9 + rnd() * 0.15);
    // 0.23.80 : Hôtel du Palais (Biarritz), brique rouge et ardoise.
    if (b.palace) col.setHex(0xa85240), rcol.setHex(0x4a525d);
    // Couleur du toit lue sur la photo aérienne, ravivée (la photo IGN est voilée et terne :
    // médiane 148/133/131 sur les Graves pour des tuiles orangées).
    if (lid && b.roof !== undefined && !b.palace && !sarlat) {
      rcol.setHex(b.roof).getHSL(hsl);
      // Tuiles (rouge à orangé) ravivées et ramenées vers l'orangé ; le reste (ardoise, zinc,
      // bac acier, panneaux) reste gris : ravivé, son léger reflet virait au rose ou au violet.
      const tile = hsl.h < 0.12 || hsl.h > 0.9;
      if (tile) rcol.setHSL(hsl.h > 0.5 ? 0.02 : Math.max(0.02, hsl.h), Math.min(0.7, hsl.s * 2.1), hsl.l * 0.92);
      else rcol.setHSL(hsl.h, hsl.s * 0.45, hsl.l * 0.92);
    }
    // 0.7.0 : aspect tiré par bâtiment (travées, fenêtres, volets, matériau) hors Bordeaux.
    // 0.23.80 : grands bâtiments (hôtels, résidences) sans colombages ni bardage de maison de village.
    let surf2 = 0;
    for (let k = 0, m = b.pts.length / 2; k < m; k++) surf2 += b.pts[2 * k] * b.pts[(2 * k + 3) % (2 * m)] - b.pts[(2 * k + 2) % (2 * m)] * b.pts[2 * k + 1];
    const large = Math.abs(surf2) / 2 > 320 || (lid ? b.eave! : b.h) > 10;
    const look = facadeLook(rnd(), { industrial: ind, monument: mon, brick, city: city || large, region: style });
    // Grands immeubles : baies hautes (avec de petites fenêtres de maison, la façade semblait aveugle).
    if (large && !ind && !mon && !b.church) (look.winW = Math.max(look.winW, Math.min(look.bay * 0.5, 1.45))), (look.winH = Math.max(look.winH, Math.min(look.floor * 0.6, 1.7)));
    // 0.13.7 : couleur propre à chaque maison (pas deux voisines pareilles, teinte, saturation et
    // clarté décalées, quelques enduits d'accent) ; tirages à part, d'après la position.
    if (bdx && !ind) {
      // Bordeaux : même pierre d'un immeuble à l'autre, à peine plus claire ou plus patinée.
      col.setHex(walls[Math.floor(rnd() * walls.length)]).multiplyScalar(style === 'bordeaux' ? 0.86 + rnd() * 0.18 : 0.95 + rnd() * 0.06);
      if (b.stately) col.setHex(0xe4d3ac);
    } else if (!ind && !mon && !brick) {
      const own = mulberry32((Math.round(mx * 7) * 73856093) ^ (Math.round(mz * 7) * 19349663));
      const t = wallTint(walls, prevWall, own, { accent: !city && !bdx && look.material === 0 });
      prevWall = t.index;
      col.setHex(t.hex);
    }
    // 0.23.82 : en ville (Lyon, Strasbourg), boutiques au rez-de-chaussée, bandeau et corniche : sans
    // eux, les immeubles sortaient en barres uniformes. Tirage d'après la position.
    const shops = city && !bdx && !ind && !mon && !b.church && Math.abs(Math.sin(mx * 12.9898 + mz * 78.233) * 43758.5453) % 1 < 0.8;
    // 0.23.103 : immeuble haut (5 étages et plus) : enduit (un moellon de 9 étages n'existe pas),
    // nez de dalle, baies hautes, balcons (facade.ts).
    const block = !sarlat && !bdx && !ind && !mon && !b.church && !b.stately && (lid ? b.eave! : b.h) >= 14 && Math.abs(area) / 2 > 120;
    if (block && look.material !== 3) look.material = 0;
    const bay = bdx ? BDX_BAY : look.bay;
    const floor = bdx ? BDX_FLOOR : look.floor;
    const fseed = rnd();
    // Bordeaux : toit mansardé (brisis de 2,6 m rentré de 1,1 m) sur les immeubles d'habitation.
    const mans = bdx && !ind && !mon && b.h >= 7 && Math.abs(area) / 2 > 50;
    // Repère du toit à deux pans : rectangle orienté selon la plus longue arête, faîtage dans le
    // sens de la longueur. Seulement si l'emprise remplit ce rectangle (pas de maison en L, dont le
    // rectangle englobant débordait jusqu'au-dessus de la route : toit « flottant », 0.6.10).
    let ux = 1;
    let uz = 0;
    {
      let best = 0;
      for (let k = 0; k < np; k++) {
        const j = (k + 1) % np;
        const dx = p[j * 2] - p[k * 2];
        const dz = p[j * 2 + 1] - p[k * 2 + 1];
        const l = Math.hypot(dx, dz);
        if (l > best) {
          best = l;
          ux = dx / l;
          uz = dz / l;
        }
      }
    }
    const ext = (ax: number, az: number) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < np; k++) {
        const v = (p[k * 2] - mx) * ax + (p[k * 2 + 1] - mz) * az;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return [lo, hi];
    };
    if (ext(ux, uz)[1] - ext(ux, uz)[0] < ext(-uz, ux)[1] - ext(-uz, ux)[0]) [ux, uz] = [-uz, ux];
    const [a0, a1] = ext(ux, uz);
    const [b0, b1] = ext(-uz, ux);
    const fill = Math.abs(area) / 2 / Math.max(1, (a1 - a0) * (b1 - b0));
    let simple = !lid && !city && !ind && !mon && np <= 8 && b.h < 13 && Math.abs(area) / 2 < 450 && fill > 0.86;
    if (simple) {
      // Débord du toit (0,4 m) : aucun coin au-dessus de la chaussée.
      for (const [a, bb] of [[a0 - 0.4, b0 - 0.4], [a1 + 0.4, b0 - 0.4], [a0 - 0.4, b1 + 0.4], [a1 + 0.4, b1 + 0.4]]) {
        if (avoid(mx + ux * a - uz * bb, mz + uz * a + ux * bb)) simple = false;
      }
    }
    // Toit plat : acrotère de 0,7 m (le mur dépasse du toit), corniche et couvertine.
    const para = simple || lidPitched ? 0 : mans ? 0.25 : 0.7;
    const wallTop = top + para;
    // Murs : une bande par arête, u le long du périmètre (travées), v en étages depuis le point bas.
    let per = Math.floor(rnd() * 3) * bay;
    // 0.13.8 : coin saillant ou rentrant à chaque sommet (chaînages d'angle, ombre des angles
    // rentrants) ; sens du contour parcouru donné par l'aire signée.
    const ord = (k: number) => (ccw ? k : (np - k) % np);
    let turn = 0;
    for (let k = 0; k < np; k++) {
      const a = ord(k);
      const b2 = ord((k + 1) % np);
      turn += p[a * 2] * p[b2 * 2 + 1] - p[b2 * 2] * p[a * 2 + 1];
    }
    const convexAt = (k: number): number => {
      const a = ord((k - 1 + np) % np);
      const b2 = ord(k);
      const c3 = ord((k + 1) % np);
      const cr = (p[b2 * 2] - p[a * 2]) * (p[c3 * 2 + 1] - p[b2 * 2 + 1]) - (p[b2 * 2 + 1] - p[a * 2 + 1]) * (p[c3 * 2] - p[b2 * 2]);
      return cr * turn >= 0 ? 1 : 0;
    };
    for (let k = 0; k < np; k++) {
      const a = ccw ? k : (np - k) % np;
      const c2 = ccw ? (k + 1) % np : (np - k - 1 + np) % np;
      const ax = p[a * 2];
      const az = p[a * 2 + 1];
      const bx = p[c2 * 2];
      const bz = p[c2 * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      // Arêtes courtes : pas de fenêtre coupée (u entier ramené).
      const u0 = per / bay;
      const u1 = (per + len) / bay;
      per += len;
      // 0.23.89 : étages comptés depuis le sol devant ce mur (sur une pente, la devanture partait du
      // point le plus bas du bâtiment et se retrouvait à moitié enterrée). Bordeaux garde son atlas.
      let gw = base;
      if (!bdx) {
        const g0 = groundAt(ax, az), g1 = groundAt(bx, bz);
        gw = Math.max(base, Math.min((g0 + g1) / 2 + 0.25 * Math.abs(g1 - g0), wallTop - 2 * floor));
      }
      // Sarlat (0.30.6) : une longue façade d'un seul tenant faisait caserne ; elle est découpée en
      // maisons d'environ 7 m, chacune avec sa pierre, ses volets et ses étages un peu décalés.
      const ns = sarlat && !b.church && !mon && !ind && len > 11 ? Math.round(len / 7) : 1;
      const c0 = convexAt(k);
      const c1 = convexAt((k + 1) % np);
      for (let sn = 0; sn < ns; sn++) {
        const t0 = sn / ns, t1 = (sn + 1) / ns, sl = len / ns;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        const h = ns > 1 ? Math.abs(Math.sin((x0 + x1) * 12.9898 + (z0 + z1) * 78.233) * 43758.5453) % 1 : 0;
        const wc = ns > 1 ? new THREE.Color(walls[Math.floor(h * 997) % walls.length]!).multiplyScalar(0.8 + 0.3 * ((h * 131) % 1)) : col;
        const shift = ns > 1 ? ((h * 53) % 1) * 0.55 : 0;
        const v0 = (y0 - gw) / floor + shift;
        const v1 = (wallTop - gw) / floor + shift;
        const s0 = u0 + (u1 - u0) * t0, s1 = u0 + (u1 - u0) * t1;
        A.wp.push(x0, y0, z0, x1, y0, z1, x1, wallTop, z1, x0, y0, z0, x1, wallTop, z1, x0, wallTop, z0);
        A.wu.push(s0, v0, s1, v0, s1, v1, s0, v0, s1, v1, s0, v1);
        for (let q = 0; q < 6; q++) A.wc.push(wc.r, wc.g, wc.b);
        // Style (0 enduit, 1 brique), v du haut du mur (corniche), v du terrain côté amont (soubassement).
        for (let q = 0; q < 6; q++) A.ws.push(brick ? 1 : 0, v1, bdx ? (ind ? 0 : 1) : R.timberPainted ? 1 : 0);
        for (let q = 0; q < 6; q++) A.wf.push(b.stately ? 0 : ns > 1 ? h : fseed, b.church ? -1 : look.winW, b.church ? -1 : look.winH, b.church ? 3 : look.shutter);
        for (let q = 0; q < 6; q++) A.wg.push(bay, floor, look.material + (shops ? 8 : 0) + (block ? 16 : 0), ns > 1 && h > 0.5 ? (h > 0.75 ? 2 : 4) : look.shutterColor);
        const e0 = sn === 0 ? c0 : 1, e1 = sn === ns - 1 ? c1 : 1;
        for (const t of [0, 1, 1, 0, 1, 0]) A.wq.push(t * sl, sl, e0, e1);
      }
      if (para > 0) {
        // Face intérieure de l'acrotère (vue depuis le toit), plus sombre, et couvertine claire.
        const l = len || 1;
        let ix = (-(bz - az) / l) * 0.3;
        let iz = ((bx - ax) / l) * 0.3;
        if (!inside(p, (ax + bx) / 2 + ix, (az + bz) / 2 + iz)) {
          ix = -ix;
          iz = -iz;
        }
        // Face intérieure rentrée de 0,25 m (épaisseur du mur) : dans le plan de la façade, elle
        // scintillait avec elle (double face) sur toute la longueur du toit.
        const ic = col.clone().multiplyScalar(0.78);
        const jx = ix * (0.25 / 0.3);
        const jz = iz * (0.25 / 0.3);
        A.rp.push(bx + jx, top, bz + jz, ax + jx, top, az + jz, ax + jx, wallTop, az + jz, bx + jx, top, bz + jz, ax + jx, wallTop, az + jz, bx + jx, wallTop, bz + jz);
        for (let t = 0; t < 6; t++) A.rc.push(ic.r, ic.g, ic.b);
        const cc = col.clone().lerp(WHITE, 0.4);
        A.rp.push(ax, wallTop, az, bx, wallTop, bz, bx + ix, wallTop, bz + iz, ax, wallTop, az, bx + ix, wallTop, bz + iz, ax + ix, wallTop, az + iz);
        for (let t = 0; t < 6; t++) A.rc.push(cc.r, cc.g, cc.b);
      }
    }
    // Toit.
    // 0.23.55 : emprise de biais (îlots d'angle, maisons de travers) : des rectangles la couvraient
    // en escalier, pans débordants et murs ouverts. Le toit suit alors le contour.
    const skew = lidPitched && !squareish(p, ux, uz) && !sarlat;
    const rects = lidPitched && !skew ? footprintRects(p, mx, mz, ux, uz) : [];
    const slant = skew ? Math.max(0.25, Math.min(1, (b.ridge! - b.eave!) / 4)) : 0;
    if (rects.length) {
      // Pente mesurée : (faîtage − gouttière) sur la demi-largeur du plus grand rectangle.
      const [r0a, r0b, r0c, r0d] = rects[0];
      const half0 = Math.min(r0b - r0a, r0d - r0c) / 2 + 0.4;
      // 0.23.85 : montée de 7 m au plus (grande halle : une pyramide de 25 m dominait le quartier).
      const slope = sarlat ? Math.min(1.35, 6 / half0) : Math.min(Math.max(0.18, Math.min(1.1, (b.ridge! - b.eave!) / half0)), 7 / half0);
      for (const r of rects) hipRoof(r, mx, mz, ux, uz, top, slope, 0.4, rcol, A.rp, A.rc);
      // Vieille ville de Sarlat (0.30.1, d'après les photos de l'utilisateur) : hautes souches de
      // pierre, lucarnes à fronton et quelques tourelles d'angle à toit pointu.
      if (sarlat && !b.church && Math.hypot(mx + 570, mz + 415) < 380) {
        const h = (Math.abs(Math.sin(mx * 12.9898 + mz * 78.233) * 43758.5453) % 1);
        const [qa, qb, qc, qd] = rects[0]!;
        const half = Math.min(qb - qa, qd - qc) / 2 + 0.4;
        const along = qb - qa >= qd - qc;
        const W = (a: number, bb: number): [number, number] => [mx + ux * a - uz * bb, mz + uz * a + ux * bb];
        const ca = (qa + qb) / 2, cb = (qc + qd) / 2;
        const len = (along ? qb - qa : qd - qc) / 2;
        const stone = col.clone().multiplyScalar(0.85);
        const rise = half * slope;
        for (const e of h < 0.45 ? [-0.6, 0.6] : [h < 0.72 ? -0.6 : 0.6]) {
          const [px, pz] = along ? W(ca + e * len, cb) : W(ca, cb + e * len);
          pushOBox(A.rp, A.rc, px, pz, ux, uz, 1.1, 0.7, top + rise * 0.4, top + rise + 1.6, stone);
          pushOBox(A.rp, A.rc, px, pz, ux, uz, 1.35, 0.95, top + rise + 1.6, top + rise + 1.85, stone);
        }
        // Lucarnes sur les deux longs pans.
        const nl = Math.min(3, Math.floor(len / 2.4));
        for (let k = 0; k < nl; k++) {
          const t = ((k + 0.5) / nl) * 2 - 1;
          for (const side of [-1, 1]) {
            const out = side * half * 0.62;
            const [px, pz] = along ? W(ca + t * len * 0.8, cb + out) : W(ca + out, cb + t * len * 0.8);
            const yb = top + rise * 0.3;
            const lx = along ? ux : -uz, lz = along ? uz : ux;
            pushOBox(A.rp, A.rc, px, pz, lx, lz, 0.95, 0.8, yb - 0.4, yb + 1, col);
            pushOBox(A.rp, A.rc, px, pz, lx, lz, 1.15, 1.0, yb + 1, yb + 1.3, rcol);
            pushOBox(A.rp, A.rc, px, pz, lx, lz, 0.55, 0.9, yb + 1.3, yb + 1.7, rcol);
          }
        }
        // Stores des boutiques et cafés sur le côté qui donne sur la rue.
        if (h > 0.2 && h < 0.75) {
          const cloth = new THREE.Color([0xe9e2cf, 0x8c2f33, 0x565c66, 0xd9cdb0][Math.floor(h * 97) % 4]!);
          for (let k = 0; k < np; k++) {
            const j = (k + 1) % np;
            const ax = p[k * 2]!, az = p[k * 2 + 1]!, bx = p[j * 2]!, bz = p[j * 2 + 1]!;
            const L = Math.hypot(bx - ax, bz - az);
            const qx = (ax + bx) / 2, qz = (az + bz) / 2;
            if (L < 4 || roadDist(qx, qz) > 16) continue;
            let nx = (bz - az) / L, nz = -(bx - ax) / L;
            if (inside(p, qx + nx * 0.3, qz + nz * 0.3)) (nx = -nx), (nz = -nz);
            if (roadDist(qx + nx * 1.3, qz + nz * 1.3) >= roadDist(qx, qz) - 0.6 || roadDist(qx + nx * 1.3, qz + nz * 1.3) < margin + 0.4) continue;
            const yg = groundAt(qx + nx, qz + nz);
            const at = (t: number, o: number, y: number): number[] => [ax + (bx - ax) * t + nx * o, yg + y, az + (bz - az) * t + nz * o];
            A.rp.push(...at(0.12, 0.05, 3.1), ...at(0.88, 0.05, 3.1), ...at(0.88, 1.25, 2.45), ...at(0.12, 0.05, 3.1), ...at(0.88, 1.25, 2.45), ...at(0.12, 1.25, 2.45));
            for (let t = 0; t < 6; t++) A.rc.push(cloth.r, cloth.g, cloth.b);
          }
        }
        // Tourelle d'angle : au coin le plus proche de la route, si elle ne mord pas sur la chaussée.
        if (h > 0.86) {
          let best = 0;
          for (let k = 1; k < np; k++) if (roadDist(p[k * 2]!, p[k * 2 + 1]!) < roadDist(p[best * 2]!, p[best * 2 + 1]!)) best = k;
          const tx = p[best * 2]!, tz = p[best * 2 + 1]!;
          if (roadDist(tx, tz) > margin + 1.6) {
            const R2 = 1.35, yw = top + 1.6, base2 = y0;
            const V = (a: number, y: number, rr: number): [number, number, number] => [tx + Math.cos(a) * rr, y, tz + Math.sin(a) * rr];
            const put = (q: [number, number, number][], cc: THREE.Color) => {
              for (const v of q) A.rp.push(...v);
              for (let i = 0; i < q.length; i++) A.rc.push(cc.r, cc.g, cc.b);
            };
            for (let k = 0; k < 8; k++) {
              const a = (k * Math.PI) / 4, a2 = ((k + 1) * Math.PI) / 4;
              put([V(a, base2, R2), V(a, yw, R2), V(a2, yw, R2), V(a, base2, R2), V(a2, yw, R2), V(a2, base2, R2)], col);
              put([V(a, yw, R2 + 0.25), V(a, yw + 3.6, 0), V(a2, yw, R2 + 0.25)], rcol);
            }
          }
        }
      }
    } else if (skew && (mansard(p, top, 2.2, 2.2 * slant, col, rcol, false, bay, A.rp, A.rc) || mansard(p, top, 1.1, 1.1 * slant, col, rcol, false, bay, A.rp, A.rc))) {
      // rien de plus : le toit à pans suit les murs.
    } else if (simple) {
      const vx = -uz;
      const vz = ux;
      const oh = 0.4;
      const half = (b1 - b0) / 2;
      const rise = Math.min(7, half * (R.pitch[0] + rnd() * (R.pitch[1] - R.pitch[0])));
      const bm = (b0 + b1) / 2;
      const P = (a: number, bb: number, y: number): [number, number, number] => [mx + ux * a + vx * bb, y, mz + uz * a + vz * bb];
      const eave = top - oh * (rise / half);
      const r0 = P(a0 - oh, bm, top + rise);
      const r1 = P(a1 + oh, bm, top + rise);
      const e00 = P(a0 - oh, b0 - oh, eave);
      const e10 = P(a1 + oh, b0 - oh, eave);
      const e01 = P(a0 - oh, b1 + oh, eave);
      const e11 = P(a1 + oh, b1 + oh, eave);
      const tri = (q: [number, number, number][], cc: THREE.Color, out: number[], oc: number[]) => {
        // Orientation : normale vers le haut ou l'extérieur (vérifiée par le produit vectoriel).
        const [p0, p1, p2] = q;
        const nx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
        const ny = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
        const nz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
        const cxp = (p0[0] + p1[0] + p2[0]) / 3 - mx;
        const czp = (p0[2] + p1[2] + p2[2]) / 3 - mz;
        const out1 = ny * 0.3 + nx * cxp + nz * czp > 0;
        const seq = out1 ? [p0, p1, p2] : [p0, p2, p1];
        for (const v of seq) out.push(v[0], v[1], v[2]);
        for (let i = 0; i < 3; i++) oc.push(cc.r, cc.g, cc.b);
      };
      tri([e00, e10, r1], rcol, A.rp, A.rc);
      tri([e00, r1, r0], rcol, A.rp, A.rc);
      tri([e01, r1, e11], rcol, A.rp, A.rc);
      tri([e01, r0, r1], rcol, A.rp, A.rc);
      // Pignons (couleur des murs), au nu des murs.
      const g0 = [P(a0, b0, top), P(a0, b1, top), P(a0, bm, top + rise)] as [number, number, number][];
      const g1 = [P(a1, b0, top), P(a1, b1, top), P(a1, bm, top + rise)] as [number, number, number][];
      tri(g0, col, A.rp, A.rc);
      tri(g1, col, A.rp, A.rc);
      // Dessous du débord (sinon on voit à travers depuis le bas).
      tri([e00, e01, e11], rcol.clone().multiplyScalar(0.6), A.rp, A.rc);
      tri([e00, e11, e10], rcol.clone().multiplyScalar(0.6), A.rp, A.rc);
    } else if (mans && mansard(p, top, 1.1, 2.6, col, b.stately ? ((rnd(), rnd()), new THREE.Color(0x4a525d)) : new THREE.Color((style === 'bordeaux' ? BDX_COVER : BDX_ZINC)[Math.floor(rnd() * (style === 'bordeaux' ? BDX_COVER : BDX_ZINC).length)]).multiplyScalar(style === 'bordeaux' ? 0.82 + rnd() * 0.3 : 0.92 + rnd() * 0.14), roadDist(mx, mz) < 90, bay, A.rp, A.rc)) {
      // Cheminées en pierre sur le terrasson.
      const nb = Math.min(3, Math.floor(Math.abs(area) / 2 / 120));
      for (let k = 0, tries = 0; k < nb && tries < 20; tries++) {
        const k2 = Math.floor(rnd() * np);
        const cx = p[k2 * 2] + (mx - p[k2 * 2]) * (0.3 + rnd() * 0.4);
        const cz = p[k2 * 2 + 1] + (mz - p[k2 * 2 + 1]) * (0.3 + rnd() * 0.4);
        if (!inside(p, cx, cz)) continue;
        pushOBox(A.rp, A.rc, cx, cz, ux, uz, 1.4 + rnd(), 0.6, top + 2.4, top + 3.9, col.clone().multiplyScalar(0.9));
        if (style === 'bordeaux') {
          const pot = new THREE.Color(rnd() < 0.7 ? 0xa4553a : 0x3b3d40);
          for (const e of [-0.4, 0, 0.4]) pushOBox(A.rp, A.rc, cx + ux * e, cz + uz * e, ux, uz, 0.2, 0.2, top + 3.9, top + 4.35, pot);
        }
        k++;
      }
    } else {
      const contour: THREE.Vector2[] = [];
      for (let k = 0; k < np; k++) contour.push(new THREE.Vector2(p[k * 2], p[k * 2 + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const ry = top;
      if (!(lid && b.roof !== undefined) && (!city || rnd() < 0.5)) rcol.setHex(ind ? 0x7a7f84 : FLAT_ROOFS[Math.floor(rnd() * FLAT_ROOFS.length)]).multiplyScalar(0.92 + rnd() * 0.12);
      // Caissons techniques et cages d'escalier sur les toits plats assez grands.
      const surf = Math.abs(area) / 2;
      const nb = surf < 90 ? 0 : Math.min(5, 1 + Math.floor(surf / 220));
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let k = 0; k < np; k++) {
        minX = Math.min(minX, p[k * 2]);
        maxX = Math.max(maxX, p[k * 2]);
        minZ = Math.min(minZ, p[k * 2 + 1]);
        maxZ = Math.max(maxZ, p[k * 2 + 1]);
      }
      const boxCol = new THREE.Color(0xd9d8d2).multiplyScalar(0.88 + rnd() * 0.12);
      for (let k = 0, tries = 0; k < nb && tries < 30; tries++) {
        const big = k === 0 && surf > 300;
        const w = 1.2 + rnd() * (big ? 3.2 : 1.6);
        const d = 1.0 + rnd() * (big ? 2.4 : 1.4);
        const hh = 0.9 + rnd() * (big ? 1.8 : 0.8);
        const cx = minX + rnd() * (maxX - minX);
        const cz = minZ + rnd() * (maxZ - minZ);
        const m = 0.8;
        const ok = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([sx, sz]) => inside(p, cx + sx * (w / 2 + m), cz + sz * (d / 2 + m)));
        if (!ok) continue;
        pushBox(A.rp, A.rc, cx, cz, w, d, ry, ry + hh, boxCol);
        k++;
      }
      for (const t of tris) {
        // Normale vers le haut : en (x, z), sens horaire vu du dessus.
        const [i0, i1, i2] = t;
        const cr = (p[i1 * 2] - p[i0 * 2]) * (p[i2 * 2 + 1] - p[i0 * 2 + 1]) - (p[i1 * 2 + 1] - p[i0 * 2 + 1]) * (p[i2 * 2] - p[i0 * 2]);
        const seq = cr < 0 ? [i0, i1, i2] : [i0, i2, i1];
        for (const i of seq) A.rp.push(p[i * 2], ry, p[i * 2 + 1]);
        for (let i = 0; i < 3; i++) A.rc.push(rcol.r, rcol.g, rcol.b);
      }
    }
    count++;
  }
  const wallMat = new THREE.MeshLambertMaterial({ map: bdx ? facadeTexture(city, bdx) : null, vertexColors: true });
  // Bordeaux (0.13.10) : en qualité moyenne et haute, pierre patinée, pied humide, occlusion et
  // reflet du ciel dans les vitres, comme les façades des autres cartes.
  const bdxRich = bdx && !!walls;
  const sky = new THREE.Color(0.55, 0.62, 0.7);
  if (bdxRich) wallMat.defines = paris ? { RB_RICH: '', RB_PARIS: '' } : { RB_RICH: '', RB_BDX: '' };
  wallMat.customProgramCacheKey = () => (bdxRich ? (paris ? 'facade11p-al2' : 'facade12c-al2') : 'facade3-al2');
  // Nuit : environ 40 % des fenêtres allumées (tirage par travée et par étage, motif de 4 × 4).
  const glow = new THREE.Color(0, 0, 0);
  const lit = new Uint8Array(64 * 64);
  const lr = mulberry32(5);
  for (let k = 0; k < lit.length; k++) lit[k] = lr() < 0.4 ? 255 : 0;
  const litTex = new THREE.DataTexture(lit, 64, 64, THREE.RedFormat, THREE.UnsignedByteType);
  litTex.wrapS = litTex.wrapT = THREE.RepeatWrapping;
  litTex.needsUpdate = true;
  wallMat.onBeforeCompile = (sh) => {
    sh.uniforms.uLit = { value: litTex };
    sh.uniforms.uGlow = { value: glow };
    sh.uniforms.uSky = { value: sky };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aStyle;\nattribute vec4 aFac;\nvarying vec3 vStyle;\nvarying vec3 vBw;\nvarying float vSeed;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvStyle = aStyle;\nvSeed = aFac.x;\nvBw = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uLit;\nuniform vec3 uGlow;\nuniform vec3 uSky;\nvarying vec3 vStyle;\nvarying vec3 vBw;\nvarying float vSeed;\nfloat bxH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat bxN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(bxH(i), bxH(i + vec2(1.0, 0.0)), f.x), mix(bxH(i + vec2(0.0, 1.0)), bxH(i + vec2(1.0, 1.0)), f.x), f.y); }')
      .replace(
        '#include <map_fragment>',
        `// Atlas enduit | brique : u ramené dans la bonne moitié, dérivées continues (pas de couture).
        // Rez-de-chaussée bordelais (aStyle.z = 1) : troisième tuile (arcades, bossages).
        float tile = vStyle.z > 0.5 && vMapUv.y < 1.0 ? 2.0 : vStyle.x;
        vec2 fuv = vec2((fract(vMapUv.x) + tile) / 3.0, vMapUv.y);
        vec4 sampledDiffuseColor = textureGrad(map, fuv, dFdx(vMapUv) * vec2(1.0 / 3.0, 1.0), dFdy(vMapUv) * vec2(1.0 / 3.0, 1.0));
        // Soubassement plus sombre (premiers 0,45 m), filet d'ombre sous la corniche, corniche claire.
        float vv = vMapUv.y;
        float plinth = vv < 0.145 ? 0.74 : 1.0;
        float tp = vStyle.y - vv;
        float cornice = tp < 0.07 ? 1.12 : (tp < 0.1 ? 0.7 : 1.0);
        sampledDiffuseColor.rgb *= plinth * cornice;
        float wl = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        #ifdef RB_RICH
        {
          float hM = vv * ${BDX_FLOOR.toFixed(1)};
          float top = (vStyle.y - vv) * ${BDX_FLOOR.toFixed(1)};
          float along = vMapUv.x * 3.3 + vStyle.y * 7.3;
          float px = length(fwidth(vBw));
          float near_ = 1.0 - smoothstep(0.05, 0.25, px);
          // Patine de la pierre : coulures verticales grises sous les corniches et appuis, plaques.
          float streak = bxN(vec2(along * 1.7, hM * 0.12)) * 0.6 + bxN(vec2(along * 5.3, hM * 0.35)) * 0.4;
          float soot = smoothstep(0.45, 0.85, streak) * (0.5 + 0.5 * (1.0 - smoothstep(0.0, 4.5, top)));
          float patch_ = bxN(vec2(along, hM) * 0.45);
          sampledDiffuseColor.rgb *= 1.0 - 0.22 * soot * near_ - 0.08 * patch_;
          sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sampledDiffuseColor.rgb * vec3(0.92, 0.95, 0.9), soot * 0.5);
          // Pied humide et sombre, bord irrégulier ; occlusion au sol et sous l'avant-toit.
          float wet = 1.0 - smoothstep(0.35, 0.9 + 0.35 * bxN(vec2(along * 2.1, 3.0)), hM);
          sampledDiffuseColor.rgb *= (1.0 - 0.28 * wet) * (0.78 + 0.22 * smoothstep(0.0, 1.4, hM)) * (0.8 + 0.2 * smoothstep(0.0, 0.9, top));
        }
        #endif
        #ifdef RB_BDX
        {
          // Chaque immeuble a sa crasse, ses volets et ses menuiseries (graine arrondie : stable).
          float sd = floor(vSeed * 1000.0 + 0.5);
          float h1 = bxH(vec2(sd, 1.7)), h4 = bxH(vec2(sd, 9.1)), h5 = bxH(vec2(sd, 13.3));
          float fl = floor(vv + 1e-3), fv = vv - fl, u = fract(vMapUv.x);
          if (sd < 0.5) { h1 = 0.0; h4 = 1.0; }
          float hM = vv * ${BDX_FLOOR.toFixed(1)};
          float top = (vStyle.y - vv) * ${BDX_FLOOR.toFixed(1)};
          float along = vMapUv.x * 3.3 + sd * 0.37;
          float px = length(fwidth(vBw));
          float det = 1.0 - smoothstep(0.08, 0.3, px);
          if (vStyle.x < 0.5 && fl >= 1.0 && fl < vStyle.y - 0.05 && h4 < 0.55) {
            vec3 sh = h5 < 0.3 ? vec3(0.78, 0.77, 0.72) : h5 < 0.5 ? vec3(0.22, 0.3, 0.38) : h5 < 0.64 ? vec3(0.09, 0.17, 0.12) : h5 < 0.74 ? vec3(0.2, 0.04, 0.035) : h5 < 0.88 ? vec3(0.36, 0.37, 0.36) : vec3(0.12, 0.07, 0.035);
            float closed = step(bxH(vec2(floor(vMapUv.x) + sd, fl)), 0.16);
            float inH = step(0.08, fv) * step(fv, 0.86);
            float m = inH * max(step(abs(abs(u - 0.5) - 0.268), 0.064), closed * step(abs(u - 0.5), 0.2));
            float slats = mix(1.0, 0.7 + 0.45 * step(0.35, fract(fv * 26.0)), 1.0 - smoothstep(0.015, 0.04, px));
            sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sh * slats * (abs(u - 0.5) < 0.008 ? 0.5 : 1.0), m * det);
          }
          // Crasse : croûte noire sous les corniches, coulures sous les appuis, mousse au pied.
          float dirt = h1 * h1;
          float n1 = bxN(vec2(along * 0.9, hM * 0.16)), n2 = bxN(vec2(along * 4.0, hM * 0.5));
          float crust = smoothstep(0.35, 0.75, n1 * 0.65 + n2 * 0.35 + (1.0 - smoothstep(0.0, 2.5, top)) * 0.3);
          sampledDiffuseColor.rgb *= 1.0 - dirt * (0.12 + 0.42 * crust);
          float drip = step(fv, 0.09) * step(abs(u - 0.5), 0.24) * step(1.0, fl) * smoothstep(0.3, 0.8, bxN(vec2(along * 9.0, fl * 7.0)));
          sampledDiffuseColor.rgb *= 1.0 - 0.3 * drip * h1 * det;
          sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sampledDiffuseColor.rgb * vec3(0.8, 0.86, 0.72), dirt * (1.0 - smoothstep(0.3, 1.6, hM)));
          // 0.23.107 : patine inégale le long des façades (pierre ravalée ou noircie par tronçons), pour
          // que les très longs bâtiments ne fassent pas un seul bloc.
          float pat = bxN(vBw.xz * 0.075), pat2 = bxN(vBw.xz * 0.11 + 31.0);
          float patK = smoothstep(0.3, 0.7, pat);
          float stoneK = step(0.2, dot(sampledDiffuseColor.rgb, vec3(0.333)));
          sampledDiffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.78, 0.76, 0.73), vec3(1.14, 1.11, 1.04), patK) * mix(vec3(0.97, 1.0, 1.03), vec3(1.04, 1.0, 0.95), pat2), stoneK);
        }
        #endif
        #if defined(RB_PARIS) || defined(RB_BDX)
        {
          // Immeuble haussmannien : balcons filants en fer forgé au 2e et au 5e étage (sous l'appui
          // des fenêtres), dalle de pierre et son ombre ; devantures au rez-de-chaussée (bandeau
          // d'enseigne coloré par travée, vitrine sombre).
          float fl = floor(vv + 1e-3);
          float fv = vv - fl;
          float nf = floor(vStyle.y + 0.01);
          // 0.23.100 : longueur le long du mur (x + z du monde ne variait presque pas sur un mur en
          // diagonale : stores, grilles et lettres se tiraient au pixel). seed2 sert aux tirages.
          float along2 = vMapUv.x * 3.3;
          float seed2 = floor((vBw.x + vBw.z) / 90.0);
          float pxF = length(fwidth(vBw));
          bool bal = (fl == 2.0 && nf >= 4.0) || (fl == nf - 1.0 && nf >= 5.0 && fl != 2.0);
          bool under = (fl == 1.0 && nf >= 4.0) || (fl == nf - 2.0 && nf >= 5.0 && fl != 1.0);
          bool shopOn = true;
          #ifdef RB_BDX
          {
            // Bordeaux : balcon au bel étage pour un immeuble sur trois, commerces pour un sur trois.
            float sd = floor(vSeed * 1000.0 + 0.5);
            bool bo = bxH(vec2(sd, 4.4)) < 0.34;
            bal = bo && fl == 1.0 && nf >= 3.0;
            under = bo && fl == 0.0 && nf >= 3.0;
            shopOn = bxH(vec2(sd, 6.6)) < 0.34;
            if (sd < 0.5) { bal = false; under = false; shopOn = false; }
          }
          #endif
          if (bal && fv < 0.27) {
            float rail = step(0.235, fv) * step(fv, 0.265) + step(fv, 0.035);
            float bar = step(fract(along2 / 0.13), 0.22);
            float scroll = step(0.08, fv) * step(fv, 0.2) * step(abs(fract(along2 / 0.52) - 0.5), 0.09);
            float iron = clamp(rail + bar + scroll, 0.0, 1.0);
            // Au loin (pixel > 4 cm) : grille moyennée (≈ 45 % de fer).
            iron = mix(iron, 0.45, smoothstep(0.03, 0.08, pxF));
            sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.07, 0.075, 0.08), iron);
          }
          if (bal && fv < 0.045) sampledDiffuseColor.rgb *= 1.12;
          if (under && fv > 0.9) sampledDiffuseColor.rgb *= 0.62 + 0.38 * smoothstep(0.9, 1.0, 1.0 - (fv - 0.9) * 10.0);
          if (shopOn && fl == 0.0 && vStyle.z > 0.5) {
            float bay = floor(vMapUv.x);
            float u = fract(vMapUv.x);
            // Une enseigne par commerce de 3 travées ; de temps en temps une porte cochère.
            float shop = floor(bay / 3.0);
            float hb = fract(sin(shop * 12.9898 + seed2 * 4.1) * 43758.5453);
            float hd = fract(sin(bay * 78.233 + seed2 * 7.7) * 24634.6345);
            vec3 sign_ = hb < 0.2 ? vec3(0.03, 0.11, 0.07) : hb < 0.4 ? vec3(0.2, 0.025, 0.035) : hb < 0.55 ? vec3(0.025, 0.04, 0.13) : hb < 0.7 ? vec3(0.02, 0.02, 0.022) : hb < 0.82 ? vec3(0.16, 0.1, 0.04) : vec3(0.42, 0.39, 0.33);
            vec3 stone = vec3(0.55, 0.5, 0.41) * (fract(fv * 9.0) < 0.07 ? 0.72 : 1.0);
            vec3 c = stone;
            // 0.23.106 : seul le verre reflète le ciel (toute la devanture sombre virait à l'aplat bleu).
            bool glassPx = false;
            // Un commerce fermé sur sept : rideau métallique baissé, sali en bas.
            bool closed = fract(hb * 13.7) < 0.14;
            float inner = step(0.07, u) * step(u, 0.93);
            if (hd < 0.13) {
              // Porte cochère : deux vantaux de bois peint, cadres moulurés, encadrement de pierre clair.
              float x = abs(u - 0.5);
              vec3 wood = hb < 0.5 ? vec3(0.025, 0.08, 0.055) : hb < 0.75 ? vec3(0.09, 0.04, 0.018) : vec3(0.025, 0.045, 0.11);
              if (x < 0.34 && fv < 0.84) c = stone * 1.18;
              if (x < 0.29 && fv < 0.8) {
                float panel = step(0.05, x) * step(x, 0.23) * (step(0.08, fv) * step(fv, 0.34) + step(0.42, fv) * step(fv, 0.72));
                c = wood * (1.0 + 0.45 * panel) * (x < 0.008 ? 0.4 : 1.0);
                if (x > 0.03 && x < 0.05 && fv > 0.35 && fv < 0.39) c = vec3(0.5, 0.38, 0.12);
              }
            } else if (inner > 0.5 && fv < 0.9) {
              c = sign_;
              // Vitrine : intérieur chaud, étagères et objets, montant central.
              if (u > 0.11 && u < 0.89 && fv > 0.11 && fv < 0.7) {
                vec3 room = mix(vec3(0.075, 0.052, 0.035), vec3(0.46, 0.31, 0.15), smoothstep(0.3, 0.7, fv) * (0.4 + 0.6 * hb));
                float gx = floor(u * 9.0), gy = floor(fv * 11.0);
                float obj = bxH(vec2(gx + bay * 3.0, gy + shop));
                // 0.23.90 : objets isolés, posés sur les étagères (les cases jointives faisaient un patchwork).
                float ox = abs(fract(u * 9.0) - 0.5), oy = fract(fv * 11.0);
                if (gy < 5.0 && obj > 0.62 && ox < 0.14 + 0.2 * fract(obj * 13.0) && oy > 0.12 && oy < 0.35 + 0.55 * fract(obj * 29.0))
                  room = mix(room, obj > 0.88 ? vec3(0.3, 0.09, 0.06) : obj > 0.75 ? vec3(0.42, 0.34, 0.2) : vec3(0.08, 0.17, 0.16), 0.8 * (1.0 - smoothstep(0.03, 0.08, pxF)));
                if (fract(fv * 11.0) < 0.12 && fv < 0.45) room *= 0.5;
                c = abs(u - 0.5) < 0.012 ? sign_ * 1.3 : room;
                glassPx = abs(u - 0.5) >= 0.012;
              }
              // Porte vitrée dans la travée du milieu : cadre clair, poignée en laiton.
              if (mod(bay, 3.0) == 1.0 && abs(u - 0.5) < 0.19 && fv < 0.7) {
                float x = abs(u - 0.5);
                bool pane = x < 0.15 && fv > 0.1 && fv < 0.64;
                c = pane ? vec3(0.1, 0.07, 0.045) + vec3(0.14, 0.09, 0.04) * smoothstep(0.2, 0.62, fv) : vec3(0.5, 0.47, 0.4);
                if (u > 0.6 && u < 0.625 && fv > 0.3 && fv < 0.38) c = vec3(0.5, 0.38, 0.12);
                glassPx = pane;
              }
              if (closed && u > 0.11 && u < 0.89 && fv < 0.7) {
                float slat = mix(fract(fv * 26.0) < 0.3 ? 0.62 : 1.0, 0.89, smoothstep(0.015, 0.04, pxF));
                c = vec3(0.2, 0.21, 0.22) * slat * (0.65 + 0.35 * smoothstep(0.0, 0.3, fv));
                glassPx = false;
              }
              // Lettres suggérées au milieu du bandeau, de près seulement.
              float letters = step(0.77, fv) * step(fv, 0.84) * step(0.45, fract(along2 * 3.1)) * step(abs(u - 0.5), 0.3);
              c = mix(c, hb > 0.82 ? vec3(0.04) : vec3(0.75, 0.68, 0.45), letters * (1.0 - smoothstep(0.02, 0.05, pxF)));
            }
            // Store banne (un commerce sur trois), rayé pour certains, et son ombre.
            float ha = fract(hb * 7.31);
            if (hd >= 0.13 && !closed && ha < 0.34 && fv < 0.74) {
              if (fv > 0.56) glassPx = false;
              if (fv > 0.56) {
                vec3 cloth = ha < 0.12 ? vec3(0.3, 0.03, 0.035) : ha < 0.23 ? vec3(0.03, 0.12, 0.09) : vec3(0.45, 0.4, 0.3);
                float stripe = ha < 0.06 || ha > 0.23 ? step(0.5, fract(along2 / 0.5)) * (1.0 - smoothstep(0.05, 0.12, pxF)) : 0.0;
                c = mix(cloth, vec3(0.6, 0.57, 0.5), stripe) * (0.75 + 0.45 * (fv - 0.56) / 0.18);
                if (fv < 0.59 && fract(along2 / 0.22) < 0.5) c *= 0.8;
              } else c *= 0.6 + 0.4 * smoothstep(0.02, 0.2, 0.56 - fv);
            }
            sampledDiffuseColor.rgb = c * (0.82 + 0.18 * smoothstep(0.0, 0.3, fv));
            wl = dot(c, vec3(0.299, 0.587, 0.114));
            if (!glassPx) wl = max(wl, 0.4);
          }
        }
        #endif
        diffuseColor *= sampledDiffuseColor;
        #ifdef RB_RICH
        {
          // Vitres (pixels sombres de l'atlas) : reflet du ciel selon l'angle (Fresnel).
          float glass = 1.0 - smoothstep(0.14, 0.26, wl);
          vec3 vd = normalize(vViewPosition);
          float fres = pow(1.0 - clamp(abs(dot(normalize(vNormal), vd)), 0.0, 1.0), 3.0);
          #ifdef RB_PARIS
          // Vitres parisiennes plus sombres (rideaux, intérieur), reflet du ciel moins bleu.
          diffuseColor.rgb *= 1.0 - 0.45 * glass;
          totalEmissiveRadiance += mix(uSky, vec3(dot(uSky, vec3(0.333))), 0.5) * glass * (0.05 + 0.4 * fres);
          #else
          totalEmissiveRadiance += uSky * glass * (0.12 + 0.6 * fres);
          // Ciel renvoyé par le fleuve et les quais : la pierre à l'ombre reste claire, sans virer au brun.
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.07, 0.085, 0.11) * (1.0 - glass);
          #endif
        }
        #endif
        float on = texture2D(uLit, (floor(vMapUv) + 0.5) / 64.0).r;
        totalEmissiveRadiance += uGlow * on * (1.0 - smoothstep(0.16, 0.3, wl));`,
      );
  };
  const roofMat = roofMaterial(!!walls, bdx);
  // Toits enneigés au-dessus de la limite de la neige (0.13.27).
  addSnow(roofMat, 0.95, 0.3);
  const meshes: THREE.Mesh[] = [];
  const mat = bdx ? wallMat : facadeMaterial(walls, litTex, glow, sky);
  // 0.20.0 : petites cases (hameaux, quelques maisons) regroupées par cases de 1 200 m : un
  // tiers des appels de rendu des bâtiments (Graves : 41 appels pour les murs et les toits).
  const SMALL = 900;
  for (const [key, A] of [...cells]) {
    if (A.wp.length / 3 >= SMALL || key.startsWith('g')) continue;
    const [ix, iz] = key.split(',').map(Number);
    const gk = `g${Math.floor(ix / 3)},${Math.floor(iz / 3)}`;
    const G = cells.get(gk);
    cells.delete(key);
    if (!G) { cells.set(gk, A); continue; }
    for (const f of Object.keys(A) as (keyof Acc)[]) for (const v of A[f]) G[f].push(v);
  }
  for (const A of cells.values()) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(A.wp, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(A.wu, 2));
    wg.setAttribute('color', new THREE.Float32BufferAttribute(A.wc, 3));
    wg.setAttribute('aStyle', new THREE.Float32BufferAttribute(A.ws, 3));
    wg.setAttribute('aFac', new THREE.Float32BufferAttribute(A.wf, 4));
    wg.setAttribute('aFac2', new THREE.Float32BufferAttribute(A.wg, 4));
    wg.setAttribute('aSeg', new THREE.Float32BufferAttribute(A.wq, 4));
    wg.computeVertexNormals();
    wg.computeBoundingSphere();
    const wm = new THREE.Mesh(wg, mat);
    wm.name = 'batiments-murs';
    meshes.push(wm);
    if (A.rp.length) {
      const rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(A.rp, 3));
      rg.setAttribute('color', new THREE.Float32BufferAttribute(A.rc, 3));
      rg.computeVertexNormals();
      rg.computeBoundingSphere();
      const rm = new THREE.Mesh(rg, roofMat);
      rm.name = 'batiments-toits';
      meshes.push(rm);
    }
  }
  return { meshes, count, glow, sky };
}

// ------------------------------------------------------------------ ponts

/**
 * Ponts : tablier (trottoirs, parapets, rive), piles jusqu'au fond tous les ~32 m.
 * Pierre en ville (arches suggérées par les piles), béton ailleurs.
 */
/**
 * Maçonnerie au pixel des ponts (0.13.22 : parapet en aplat gris, capture Dordogne) : assises de
 * 45 cm, blocs de 0,9 m décalés, joints, nuance par bloc, coulures ; dessus en béton grenu.
 * Repère monde ; le détail s'efface entre 60 et 160 m.
 */
export function masonry(mat: THREE.MeshLambertMaterial): void {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMsW;\nvarying vec3 vMsN;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvMsW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvMsN = normalize(mat3(modelMatrix) * objectNormal);',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vMsW;
varying vec3 vMsN;
float msHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float msNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(msHash(i), msHash(i + vec2(1, 0)), f.x), mix(msHash(i + vec2(0, 1)), msHash(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float fade = 1.0 - smoothstep(60.0, 160.0, length(vViewPosition));
  vec3 n = normalize(vMsN);
  float k = 1.0;
  if (abs(n.y) < 0.6) {
    vec2 t = normalize(vec2(-n.z, n.x) + 1e-5);
    float u = dot(vMsW.xz, t);
    // 0.13.26 : moellons irréguliers (assises de 32 cm, longueur des pierres propre à chaque assise
    // et à chaque pierre), teinte par pierre plus contrastée, arêtes sombres : fini les parpaings.
    float H = 0.32;
    float v = vMsW.y / H;
    float row = floor(v);
    float L = 0.42 + 0.38 * msHash(vec2(row, 3.7));
    float uu = u / L + msHash(vec2(row, 9.2));
    vec2 cell = vec2(floor(uu), row);
    // Joint vertical décalé au hasard dans la pierre (longueurs inégales).
    float cut = 0.15 * (msHash(cell + 1.3) - 0.5);
    float fx = fract(uu + cut);
    vec2 f = vec2(fx * L, fract(v) * H);
    vec2 w = max(fwidth(vec2(uu * L, vMsW.y)), vec2(1e-4));
    float jx = (min(f.x, L - f.x) - 0.009) / w.x;
    float jy = (min(f.y, H - f.y) - 0.009) / w.y;
    float joint = 1.0 - smoothstep(-0.5, 1.0, min(jx, jy));
    joint *= 1.0 - smoothstep(0.012, 0.035, max(w.x, w.y));
    // Arrondi des pierres : bords plus sombres sur 4 cm.
    float edge = smoothstep(0.0, 0.045, min(min(f.x, L - f.x), min(f.y, H - f.y)));
    float h1 = msHash(cell + 7.1);
    vec3 tint = mix(vec3(0.82, 0.8, 0.78), vec3(1.16, 1.06, 0.92), h1) * (0.9 + 0.2 * msHash(cell + 2.9));
    float grain = 0.88 + 0.24 * msNoise(vec2(u, vMsW.y) * 11.0) * (0.7 + 0.3 * msNoise(vec2(u, vMsW.y) * 2.3));
    float streak = 0.86 + 0.14 * msNoise(vec2(u * 1.7, vMsW.y * 0.25));
    vec3 kc = tint * grain * streak * (0.86 + 0.14 * edge) * (1.0 - 0.6 * joint);
    diffuseColor.rgb *= mix(vec3(1.0), kc, fade);
    k = 1.0;
  } else {
    float grain = 0.9 + 0.2 * msNoise(vMsW.xz * 6.0) * (0.6 + 0.4 * msNoise(vMsW.xz * 0.7));
    k = mix(1.0, grain, fade);
  }
  diffuseColor.rgb *= k;
}`,
      );
  };
  mat.customProgramCacheKey = () => 'bridge-masonry2';
}

export function buildBridges(c: Course, roadWidth: number, city: boolean, terrain: (x: number, z: number) => number): THREE.Mesh | null {
  const n = c.n;
  let pos: number[] = [];
  let col: number[] = [];
  // Candélabres à part : fins et sombres, ils se cassent en pointillés au loin (capture de
  // l'utilisateur) → maillage effacé au-delà de 250 m.
  const lampPos: number[] = [];
  const lampCol: number[] = [];
  const base = new THREE.Color(city ? 0xa8977a : 0x9a9282);
  let cur = base;
  const quad = (a: number[], b: number[], cc: number[], d: number[], k: THREE.Color = cur) => {
    pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
    for (let t = 0; t < 6; t++) col.push(k.r, k.g, k.b);
  };
  const runs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (!c.bridge[i] || (i > 0 && c.bridge[i - 1])) continue;
    let j = i;
    while (j + 1 < n && c.bridge[j + 1]) j++;
    runs.push([i, j]);
  }
  if (!runs.length) return null;
  // Type de chaque pont (parcours.json) : plage de `ponts` dont le milieu est le plus proche.
  const real = c.real;
  const typeOf = (a0: number, a1: number): string => {
    if (!real?.ponts?.length || !real.ponts_type) return '';
    const mid = ((a0 + a1) / 2) * c.ds;
    let best = Infinity;
    let t = '';
    real.ponts.forEach(([p0, p1], k) => {
      const m = c.sampleOf((p0 + p1) / 2) * c.ds;
      if (Math.abs(m - mid) < best) {
        best = Math.abs(m - mid);
        t = real.ponts_type![k] ?? '';
      }
    });
    return best < 300 ? t : '';
  };
  const half = roadWidth / 2;
  // 0.13.27 : hors ville, simple bande de 0,9 m (les trottoirs de 1,8 m paraissaient vides).
  const side = city ? 1.8 : 0.9;
  const par = 1.05;
  const deck = 1.6;
  const pt = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  const STONE = new THREE.Color(0xbba684);
  const BRICK = new THREE.Color(0x8a4730);
  const CONCRETE = new THREE.Color(0xc9cbcb);
  const WALK = new THREE.Color(0x8e8c88);
  const COPING = new THREE.Color(0xb9b3a6);
  const STEEL = new THREE.Color(0x5f6b75);
  const IRON = new THREE.Color(0x1f2a24);
  const RAIL = new THREE.Color(0x9aa5ae);
  const LANTERN = new THREE.Color(0xfff2cf);
  /** Caisson orienté vertical (u le long du pont). */
  const box = (cx: number, cz: number, ux: number, uz: number, lu: number, lv: number, y0: number, y1: number, k: THREE.Color) => {
    const vx = -uz;
    const vz = ux;
    const P = (a: number, b: number) => [cx + ux * a * lu * 0.5 + vx * b * lv * 0.5, cz + uz * a * lu * 0.5 + vz * b * lv * 0.5];
    const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
    for (let m = 0; m < 4; m++) {
      const p0 = q[m];
      const p1 = q[(m + 1) % 4];
      quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], k);
    }
    quad([q[0][0], y1, q[0][1]], [q[1][0], y1, q[1][1]], [q[2][0], y1, q[2][1]], [q[3][0], y1, q[3][1]], k);
  };
  for (const [a0, a1] of runs) {
    const type = typeOf(a0, a1);
    const arches = type === 'arches';
    const lift = type === 'levant';
    // Niveau de l'eau sous le pont (le relief passé est déjà creusé de 2,5 m sous l'eau).
    let wy = Infinity;
    for (let i = a0; i <= a1; i++) wy = Math.min(wy, terrain(c.x[i], c.z[i]) + 2.1);
    const startD = a0 * c.ds;
    const runL = (a1 - a0) * c.ds;
    const spans = arches ? Math.max(3, Math.round(runL / 27)) : 0;
    const span = spans ? runL / spans : 0;
    // Pont levant : travée centrale de 117 m entre quatre pylônes.
    const liftMid = startD + runL / 2;
    const liftHalf = Math.min(58, runL * 0.3);
    // Le tablier déborde un peu sur les culées.
    const a = Math.max(0, a0 - 4);
    const b = Math.min(n - 1, a1 + 4);
    let prev: { L: number[][]; R: number[][]; yb: number; o: number[][] } | null = null;
    let lastPier = -1e9;
    let lastLamp = -1e9;
    const step = arches ? 1 : 2;
    for (let i = a; i <= b; i += step) {
      c.at(i * c.ds, pt);
      const rx = -pt.dz;
      const rz = pt.dx;
      const y = c.y[i];
      const along = i * c.ds;
      const at = (o: number, yy: number) => [c.x[i] + rx * o, yy, c.z[i] + rz * o];
      // Pont métallique (Chaban-Delmas, 0.23.10) : garde-corps ajouré au-dessus de l'eau, parapet
      // de béton sur les 90 m des accès (il cache les talus des culées).
      const open = lift && along > startD + 90 && along < startD + runL - 90;
      const wall = open || arches ? 0 : par;
      // Profil : bord chaussée, trottoir, parapet intérieur/haut/extérieur, rive, dessous.
      const prof = (s: number) => [
        at(s * half, y + 0.02),
        at(s * half, y + 0.17),
        at(s * (half + side), y + 0.17),
        at(s * (half + side), y + 0.17 + wall),
        at(s * (half + side + 0.4), y + 0.17 + wall),
        at(s * (half + side + 0.4), y - deck),
        at(0, y - deck),
      ];
      // Arches : bas du tympan (intrados) le long de la travée.
      let yb = y - deck;
      if (arches && along > startD && along < startD + runL) {
        const u = ((along - startD) % span) / span;
        const pf = 0.1;
        const rise = Math.max(2, Math.min(y - deck - wy - 1.5, span * 0.42));
        if (u > pf && u < 1 - pf) {
          const v = (u - pf) / (1 - 2 * pf);
          yb = Math.min(y - deck, wy + 1.2 + rise * Math.sqrt(Math.max(0, 1 - (2 * v - 1) ** 2)));
        } else yb = wy - 0.5;
      } else if (arches) yb = wy - 0.5;
      const W = half + side + 0.4;
      const curP = { L: prof(-1), R: prof(1), yb, o: [at(-W, 0), at(W, 0)] };
      if (prev) {
        const inLift = lift && Math.abs(along - liftMid) < liftHalf;
        for (const k of ['L', 'R'] as const) {
          const P = prev[k];
          const Q = curP[k];
          for (let s2 = 0; s2 < P.length - 1; s2++) {
            // Parapet du tablier levant en acier ; corniche en pierre sur les arches.
            let kc = inLift && s2 >= 2 && s2 <= 4 ? STEEL : arches && s2 >= 2 ? STONE : base;
            // Bande de trottoir gris béton et couvertine plus claire du parapet (0.13.27).
            if (!city && !inLift && !arches) kc = s2 === 1 ? WALK : s2 === 3 ? COPING : base;
            if (lift) kc = s2 === 1 ? WALK : s2 === 0 ? base : open ? STEEL : CONCRETE;
            if (k === 'R') quad(P[s2], P[s2 + 1], Q[s2 + 1], Q[s2], kc);
            else quad(P[s2], Q[s2], Q[s2 + 1], P[s2 + 1], kc);
          }
        }
        if (open) {
          // Lisses et potelets du garde-corps.
          for (const sg of [-1, 1]) {
            const o = half + side + 0.2;
            const p0 = (sg < 0 ? prev.L : prev.R)[2]!;
            const p1 = (sg < 0 ? curP.L : curP.R)[2]!;
            for (const [h0, h1] of [[1.08, 1.17], [0.62, 0.66]] as const)
              quad([p0[0]!, p0[1]! + h0, p0[2]!], [p1[0]!, p1[1]! + h0, p1[2]!], [p1[0]!, p1[1]! + h1, p1[2]!], [p0[0]!, p0[1]! + h1, p0[2]!], RAIL);
            const post = at(sg * o - sg * 0.2, 0);
            box(post[0]!, post[2]!, pt.dx, pt.dz, 0.09, 0.09, y + 0.17, y + 1.3, RAIL);
          }
        }
        if (arches) {
          // Garde-corps de fer à croisillons, dés de pierre tous les quatre panneaux.
          for (const sg of [-1, 1]) {
            const p0 = (sg < 0 ? prev.L : prev.R)[2]!;
            const p1 = (sg < 0 ? curP.L : curP.R)[2]!;
            const V3 = (p: number[], h: number) => [p[0]!, p[1]! + h, p[2]!];
            const bar = (a0: number, a1: number, b0: number, b1: number) => quad(V3(p0, a0), V3(p1, b0), V3(p1, b1), V3(p0, a1), IRON);
            bar(1.0, 1.1, 1.0, 1.1);
            bar(0.12, 0.19, 0.12, 0.19);
            bar(0.19, 0.27, 0.92, 1.0);
            bar(0.92, 1.0, 0.19, 0.27);
            box(p0[0]!, p0[2]!, pt.dx, pt.dz, 0.09, 0.09, p0[1]!, p0[1]! + 1.0, IRON);
            if ((i - a) % 4 === 0) box(p0[0]!, p0[2]!, pt.dx, pt.dz, 0.55, 0.45, p0[1]!, p0[1]! + 1.22, STONE);
          }
          // Tympans en brique (bande de pierre le long de l'arc), intrados en pierre.
          for (const sgn of [-1, 1]) {
            const k = sgn < 0 ? 0 : 1;
            const p0 = prev.o[k];
            const p1 = curP.o[k];
            const top0 = prev.L[5][1];
            const top1 = curP.L[5][1];
            const ring0 = Math.min(top0, prev.yb + 1.1);
            const ring1 = Math.min(top1, curP.yb + 1.1);
            const A = (p: number[], yy: number) => [p[0], yy, p[2]];
            const order = (q0: number[], q1: number[], q2: number[], q3: number[], kc: THREE.Color) => (sgn > 0 ? quad(q0, q1, q2, q3, kc) : quad(q0, q3, q2, q1, kc));
            order(A(p0, prev.yb), A(p1, curP.yb), A(p1, ring1), A(p0, ring0), STONE);
            order(A(p0, ring0), A(p1, ring1), A(p1, top1), A(p0, top0), BRICK);
          }
          const l0 = prev.o[0];
          const r0 = prev.o[1];
          const l1 = curP.o[0];
          const r1 = curP.o[1];
          quad([l0[0], prev.yb, l0[2]], [r0[0], prev.yb, r0[2]], [r1[0], curP.yb, r1[2]], [l1[0], curP.yb, l1[2]], STONE.clone().multiplyScalar(0.7));
        }
      }
      prev = curP;
      // Piles : aux naissances des arches, sinon tous les ~32 m.
      const pierHere = arches
        ? along > startD + span * 0.5 && along < startD + runL - span * 0.5 && Math.abs(((along - startD + span / 2) % span) - span / 2) < c.ds * 0.51
        : i > a0 + 6 && i < a1 - 6 && along - lastPier > 32 && !(lift && Math.abs(Math.abs(along - liftMid) - liftHalf) > 6 && Math.abs(along - liftMid) < liftHalf);
      if (pierHere && along - lastPier > 8) {
        lastPier = along;
        const t = (o: number, s2: number) => [c.x[i] + rx * o + pt.dx * s2, 0, c.z[i] + rz * o + pt.dz * s2];
        const w = W;
        const th = arches ? span * 0.1 : 1.6;
        const bottom = terrain(c.x[i], c.z[i]) - 4;
        const top = arches ? wy + 1.4 : y - deck;
        const pc = arches ? STONE : base;
        const corners = [t(-w, -th), t(w, -th), t(w, th), t(-w, th)];
        for (let k = 0; k < 4; k++) {
          const p0 = corners[k];
          const p1 = corners[(k + 1) % 4];
          quad([p0[0], bottom, p0[2]], [p1[0], bottom, p1[2]], [p1[0], top, p1[2]], [p0[0], top, p0[2]], pc);
        }
        // Avant-becs (pointes amont / aval) ; sur le pont de pierre, ils montent en contreforts.
        for (const s2 of [-1, 1]) {
          const tip = t(s2 * (w + 2.2), 0);
          const e0 = t(s2 * w, -th);
          const e1 = t(s2 * w, th);
          const top2 = arches ? y - deck - 0.3 : top - 0.6;
          const order = s2 > 0 ? [e0, tip, e1] : [e1, tip, e0];
          quad([order[0][0], bottom, order[0][2]], [order[1][0], bottom, order[1][2]], [order[1][0], top2, order[1][2]], [order[0][0], top2, order[0][2]], pc);
          quad([order[1][0], bottom, order[1][2]], [order[2][0], bottom, order[2][2]], [order[2][0], top2, order[2][2]], [order[1][0], top2, order[1][2]], pc);
          if (arches) {
            // Médaillon blanc au-dessus de la pile, sur le tympan.
            const yc = y - deck - 2.3;
            const disc = (r: number, out: number, kc: THREE.Color) => {
              const m = t(s2 * (w + out), 0);
              const at2 = (k: number) => [m[0] + pt.dx * Math.cos((k * Math.PI) / 5) * r, yc + Math.sin((k * Math.PI) / 5) * r, m[2] + pt.dz * Math.cos((k * Math.PI) / 5) * r];
              for (let k = 0; k < 10; k++) quad([m[0], yc, m[2]], at2(k), at2(k + 1), [m[0], yc, m[2]], kc);
            };
            disc(1.15, 0.06, new THREE.Color(0xece6d8));
            disc(0.72, 0.1, new THREE.Color(0x9a8a72));
          }
        }
      }
      // Pont de pierre : candélabres sur les parapets, au droit des piles.
      if (arches && pierHere && along - lastLamp > 8) {
        lastLamp = along;
        const keepPos = pos, keepCol = col;
        pos = lampPos;
        col = lampCol;
        for (const s2 of [-1, 1]) {
          const o = at(s2 * (half + side + 0.2), 0);
          const yb2 = y + 0.17 + par;
          box(o[0], o[2], pt.dx, pt.dz, 0.5, 0.5, yb2 - 0.2, yb2 + 0.6, STONE);
          box(o[0], o[2], pt.dx, pt.dz, 0.16, 0.16, yb2 + 0.6, yb2 + 4.6, IRON);
          box(o[0], o[2], pt.dx, pt.dz, 1.7, 0.12, yb2 + 3.7, yb2 + 3.85, IRON);
          box(o[0], o[2], pt.dx, pt.dz, 0.12, 0.12, yb2 + 4.6, yb2 + 5.5, IRON);
          for (const e of [-0.78, 0.78]) {
            const lx = o[0] + pt.dx * e, lz = o[2] + pt.dz * e;
            box(lx, lz, pt.dx, pt.dz, 0.42, 0.42, yb2 + 3.85, yb2 + 4.55, LANTERN);
            box(lx, lz, pt.dx, pt.dz, 0.56, 0.56, yb2 + 4.55, yb2 + 4.68, IRON);
            box(lx, lz, pt.dx, pt.dz, 0.18, 0.18, yb2 + 4.68, yb2 + 5.0, IRON);
          }
        }
        pos = keepPos;
        col = keepCol;
      }
    }
    // Pont levant : quatre pylônes aux extrémités de la travée centrale (contrepoids au sommet).
    if (lift && runL > 200) {
      for (const sd of [-1, 1]) {
        const d = liftMid + sd * liftHalf;
        c.at(d, pt);
        const rx = -pt.dz;
        const rz = pt.dx;
        for (const s2 of [-1, 1]) {
          const ox = pt.x + rx * s2 * (half + side + 2.6);
          const oz = pt.z + rz * s2 * (half + side + 2.6);
          const ground = wy - 1;
          box(ox, oz, pt.dx, pt.dz, 4.2, 3.2, ground, wy + 70, CONCRETE);
          // Fente verticale sombre côté route et coiffe (« chapeau ») plus large.
          box(ox - rx * s2 * 1.62, oz - rz * s2 * 1.62, pt.dx, pt.dz, 1.1, 0.06, pt.y + 3, wy + 66, new THREE.Color(0x3c4a55));
          box(ox, oz, pt.dx, pt.dz, 6.2, 4.4, wy + 70, wy + 77, new THREE.Color(0xe4e6e6));
          box(ox, oz, pt.dx, pt.dz, 6.6, 4.8, wy + 77, wy + 77.6, STEEL);
        }
        // Poutres du tablier levant (treillis suggéré) le long de la travée.
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  masonry(mat);
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (lampPos.length) {
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lampPos, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lampCol, 3));
    lg.computeVertexNormals();
    lg.computeBoundingSphere();
    const lm = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    lm.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (length(vViewPosition) > 250.0) discard;');
    };
    lm.customProgramCacheKey = () => 'bridge-lamps1';
    const lamps = new THREE.Mesh(lg, lm);
    lamps.castShadow = true;
    lamps.name = 'candelabres';
    mesh.add(lamps);
  }
  return mesh;
}

// ------------------------------------------------------------------ mobilier

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Lampadaire de ville (fût vert sombre, crosse, lanterne), tourné vers +x (la route). */
/** Hauteur de la lanterne selon le modèle (halos de nuit). */
export const LAMP_HEAD = { classic: 4.75, led: 5.8, crosse: 7.05 };

/**
 * Lampadaire « crosse » (0.8.53, traversée de Beautiran) : mât conique bordeaux de 7,5 m, crosse
 * cintrée vers la route (+x), lanterne plate. `color` : teinte du mât.
 */
export function crosseLampGeometry(color = 0x5c1f29): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, hex: number) => {
    const n = g.toNonIndexed();
    const c = new THREE.Color(hex);
    const cnt = n.getAttribute('position').count;
    const cols = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) cols.set([c.r, c.g, c.b], i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    n.deleteAttribute('uv');
    parts.push(n);
  };
  paint(new THREE.CylinderGeometry(0.06, 0.1, 6.6, 8).translate(0, 3.3, 0), color);
  paint(new THREE.CylinderGeometry(0.13, 0.14, 0.5, 8).translate(0, 0.25, 0), color);
  // Crosse : quart de cercle de rayon 0,7 m du haut du mât vers +x, puis bras presque horizontal.
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= 8; k++) {
    const a = (k / 8) * (Math.PI / 2);
    pts.push(new THREE.Vector3(0.7 - 0.7 * Math.cos(a), 6.6 + 0.7 * Math.sin(a), 0));
  }
  pts.push(new THREE.Vector3(1.4, 7.3, 0), new THREE.Vector3(1.75, 7.25, 0));
  paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.045, 6), color);
  parts.push(boxAt(0.62, 0.09, 0.24, 1.95, 7.2, 0, 0x3a3d40));
  parts.push(boxAt(0.5, 0.02, 0.18, 1.95, 7.15, 0, 0xfff2cf));
  return mergeSimple(parts);
}

export function lampGeometry(led = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (led) {
    // Mât fin gris et tête LED plate (lotissements, 0.8.47 : photos de l'utilisateur).
    const grey = 0x8e9397;
    const pole = new THREE.CylinderGeometry(0.045, 0.07, 6, 8).translate(0, 3, 0).toNonIndexed();
    const c = new THREE.Color(grey);
    const nn = pole.getAttribute('position').count;
    const cols = new Float32Array(nn * 3);
    for (let i = 0; i < nn; i++) cols.set([c.r, c.g, c.b], i * 3);
    pole.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    pole.deleteAttribute('uv');
    parts.push(pole);
    parts.push(boxAt(0.7, 0.05, 0.05, 0.33, 5.95, 0, grey));
    parts.push(boxAt(0.5, 0.07, 0.2, 0.85, 5.9, 0, 0x6f7478));
    parts.push(boxAt(0.42, 0.02, 0.14, 0.85, 5.86, 0, 0xfff2cf));
    return mergeSimple(parts);
  }
  const dark = 0x1f2a24;
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 5.2, 8).translate(0, 2.6, 0).toNonIndexed();
  const base = new THREE.CylinderGeometry(0.18, 0.2, 0.7, 8).translate(0, 0.35, 0).toNonIndexed();
  for (const g of [pole, base]) {
    const c = new THREE.Color(dark);
    const n = g.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  }
  parts.push(boxAt(0.9, 0.08, 0.08, 0.42, 5.15, 0, dark));
  parts.push(boxAt(0.36, 0.42, 0.36, 0.85, 4.9, 0, 0x2b302c));
  parts.push(boxAt(0.3, 0.3, 0.3, 0.85, 4.86, 0, 0xfff2cf));
  return mergeSimple(parts);
}

/** Borne kilométrique (corps blanc, tête rouge), face vers +x. */
export function borneGeometry(): THREE.BufferGeometry {
  const head = new THREE.CylinderGeometry(0.2, 0.2, 0.26, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 0.72, 0).toNonIndexed();
  const c = new THREE.Color(0xc7302a);
  const n = head.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
  head.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  head.deleteAttribute('uv');
  return mergeSimple([boxAt(0.26, 0.72, 0.4, 0, 0.36, 0, 0xf3f1ea), boxAt(0.265, 0.12, 0.405, 0, 0.62, 0, 0xc7302a), head]);
}

function mergeSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    if (!p.getAttribute('normal')) p.computeVertexNormals();
    const n = p.getAttribute('position').count;
    pos.set(p.getAttribute('position').array as Float32Array, o * 3);
    nor.set(p.getAttribute('normal').array as Float32Array, o * 3);
    col.set(p.getAttribute('color').array as Float32Array, o * 3);
    o += n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Balancement des feuilles et des herbes au vent (sommets d'autant plus mobiles qu'ils sont hauts). */
export function windSway(mat: THREE.Material, time: { value: number }, amount: number, from = 0.6): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz;
      #else
        vec3 ip = vec3(0.0);
      #endif
      float hk = max(0.0, transformed.y - ${from.toFixed(2)});
      float ph = ip.x * 0.23 + ip.z * 0.17;
      transformed.x += (sin(uWind * 1.3 + ph) * 0.7 + sin(uWind * 3.1 + ph * 2.0 + transformed.y) * 0.3) * ${amount.toFixed(3)} * hk;
      transformed.z += cos(uWind * 1.1 + ph * 1.3) * ${(amount * 0.6).toFixed(3)} * hk;`,
    );
  };
}

/**
 * Quais de pierre (0.23.84 : Paris, Lyon, Strasbourg) : un mur et son couronnement le long du bord de
 * l'eau, tracé sur le masque (diagonales plutôt que marches), à moins de 250 m du parcours. Sans eux,
 * le fleuve venait lécher un talus d'herbe.
 */
export function buildEmbankments(c: Course, ground: (x: number, z: number) => number, onRoad: (x: number, z: number) => boolean): THREE.Mesh[] {
  const r = c.real;
  if (!r?.mask) return [];
  const { w, h } = r.mask;
  const g = r.relief;
  const W = (g.nx - 1) * g.maille, H = (g.nz - 1) * g.maille;
  const dx = W / w, dz = H / h, sp = Math.max(12, g.maille);
  const red = waterMask(c);
  const val = (i: number, j: number) => (i >= 0 && j >= 0 && i < w && j < h ? red[j * w + i]! : 0);
  const wet = (i: number, j: number) => val(i, j) > 127;
  /** Passage du bord entre deux pixels voisins (interpolé : pas de marches). */
  const cut = (a: number, b: number, c2: number, d: number): [number, number] => {
    const u = val(a, b), v = val(c2, d);
    const t = u === v ? 0.5 : Math.max(0, Math.min(1, (127.5 - u) / (v - u)));
    return [a + (c2 - a) * t, b + (d - b) * t];
  };
  const NEAR = 450;
  const near = new Set<string>();
  for (let i = 0; i < c.n; i += 8) {
    const a = Math.floor(c.x[i]! / NEAR), b = Math.floor(c.z[i]! / NEAR);
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) near.add(`${a + u},${b + v}`);
  }
  const level = (x: number, z: number) => Math.min(c.terrain(x, z), c.terrain(x + sp, z), c.terrain(x - sp, z), c.terrain(x, z + sp), c.terrain(x, z - sp)) - 0.35;
  /** Bout de mur en un point du bord (coordonnées en pixels du masque) : pied, crête, côté terre. */
  const end = (pi: number, pj: number) => {
    let nx = 0, nz = 0;
    for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) {
      if (!wet(Math.round(pi + u), Math.round(pj + v))) (nx += u * dx), (nz += v * dz);
    }
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    const x = g.x0 + (pi + 0.5) * dx, z = g.z0 + (pj + 0.5) * dz;
    const low = level(x, z);
    // Crête lissée sur une douzaine de mètres le long de la berge.
    let sum = 0;
    for (const [side, back] of [[0, 4], [-9, 5], [9, 5], [-4, 8], [4, 8]] as const) sum += ground(x + nx * back - nz * side, z + nz * back + nx * side);
    const top = Math.max(low + 1.1, Math.min(low + 9, sum / 5 + 0.25));
    return { x, z, nx, nz, low: low - 1.2, top };
  };
  const cells = new Map<string, { p: number[]; col: number[] }>();
  const stone = new THREE.Color(0xb6ab95), cap = new THREE.Color(0xd2c9b4);
  for (let j = -1; j < h; j++) {
    for (let i = -1; i < w; i++) {
      const code = (wet(i, j) ? 1 : 0) | (wet(i + 1, j) ? 2 : 0) | (wet(i + 1, j + 1) ? 4 : 0) | (wet(i, j + 1) ? 8 : 0);
      if (code === 0 || code === 15 || i < 0 || j < 0 || i >= w - 1 || j >= h - 1) continue;
      const x = g.x0 + (i + 1) * dx, z = g.z0 + (j + 1) * dz;
      if (!near.has(`${Math.floor(x / NEAR)},${Math.floor(z / NEAR)}`)) continue;
      // Côtés de la maille traversés par le bord : haut, droite, bas, gauche.
      const cuts: [number, number][] = [];
      if ((code & 1) !== ((code >> 1) & 1)) cuts.push(cut(i, j, i + 1, j));
      if (((code >> 1) & 1) !== ((code >> 2) & 1)) cuts.push(cut(i + 1, j, i + 1, j + 1));
      if (((code >> 2) & 1) !== ((code >> 3) & 1)) cuts.push(cut(i + 1, j + 1, i, j + 1));
      if (((code >> 3) & 1) !== (code & 1)) cuts.push(cut(i, j + 1, i, j));
      const key = `${Math.floor(x / 500)},${Math.floor(z / 500)}`;
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { p: [], col: [] }));
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        const a = end(...cuts[k]!), b = end(...cuts[k + 1]!);
        if (onRoad(a.x, a.z) || onRoad(b.x, b.z) || onRoad(a.x + a.nx, a.z + a.nz)) continue;
        const quad = (p: number[][], col: THREE.Color) => {
          for (const q of [0, 1, 2, 0, 2, 3]) cell!.p.push(...p[q]!), cell!.col.push(col.r, col.g, col.b);
        };
        quad([[a.x, a.low, a.z], [b.x, b.low, b.z], [b.x, b.top, b.z], [a.x, a.top, a.z]], stone);
        // Couronnement : bandeau de 0,9 m vers la terre, puis retombée.
        const ai = [a.x + a.nx * 0.9, a.top, a.z + a.nz * 0.9], bi = [b.x + b.nx * 0.9, b.top, b.z + b.nz * 0.9];
        quad([[a.x, a.top, a.z], [b.x, b.top, b.z], bi, ai], cap);
        quad([ai, bi, [bi[0]!, bi[1]! - 1.4, bi[2]!], [ai[0]!, ai[1]! - 1.4, ai[2]!]], stone);
      }
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  masonry(mat);
  return [...cells.values()].filter((v) => v.p.length).map((v) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v.p, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(v.col, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.name = 'quais-pierre';
    return m;
  });
}

/** Sol découpé sur l'eau (villes à quais) : ses grandes mailles recouvraient le fleuve près des rives. */
export function clipWater(mat: THREE.Material, c: Course): void {
  const r = c.real;
  if (!r?.mask) return;
  const { w, h } = r.mask;
  const wet = waterMask(c);
  const tex = new THREE.DataTexture(wet, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const g = r.relief;
  const inner = mat.onBeforeCompile.bind(mat);
  const key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (sh, gl) => {
    inner(sh, gl);
    sh.uniforms.uCw = { value: tex };
    sh.uniforms.uCwO = { value: new THREE.Vector2(g.x0, g.z0) };
    sh.uniforms.uCwS = { value: new THREE.Vector2((g.nx - 1) * g.maille, (g.nz - 1) * g.maille) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCwP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCwP = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uCw;\nuniform vec2 uCwO;\nuniform vec2 uCwS;\nvarying vec2 vCwP;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (texture2D(uCw, (vCwP - uCwO) / uCwS).r > 0.5) discard;');
  };
  mat.customProgramCacheKey = () => `${key()}-clipwater`;
}


/**
 * Constructions flottantes des villes à quais (0.23.90) : la BD TOPO les donne comme bâtiments bas,
 * noyés jusqu'au toit depuis les quais en pierre. Coque effilée, pont et cabine, posés sur l'eau.
 */
export function buildBarges(list: Building[], waterY: (x: number, z: number) => number): THREE.Mesh | null {
  const pos: number[] = [];
  const col: number[] = [];
  const done: [number, number][] = [];
  const c = new THREE.Color();
  const HULLS = [0x2c3138, 0x5a2a24, 0x23405a, 0x28463a, 0x44403c];
  for (const b of list) {
    const m = b.pts.length / 2;
    let x = 0, z = 0, best = 0, ux = 1, uz = 0;
    for (let k = 0; k < m; k++) {
      x += b.pts[2 * k]! / m;
      z += b.pts[2 * k + 1]! / m;
      const j = (k + 1) % m;
      const dx = b.pts[2 * j]! - b.pts[2 * k]!, dz = b.pts[2 * j + 1]! - b.pts[2 * k + 1]!;
      const l = Math.hypot(dx, dz);
      if (l > best) { best = l; ux = dx / l; uz = dz / l; }
    }
    let hl = 0, hw = 0;
    for (let k = 0; k < m; k++) {
      const dx = b.pts[2 * k]! - x, dz = b.pts[2 * k + 1]! - z;
      hl = Math.max(hl, Math.abs(dx * ux + dz * uz));
      hw = Math.max(hw, Math.abs(dz * ux - dx * uz));
    }
    if (hw > hl) { [hl, hw] = [hw, hl]; [ux, uz] = [-uz, ux]; }
    hl = Math.max(7, Math.min(19, hl));
    hw = Math.max(2, Math.min(3.6, hw));
    if (done.some(([px, pz]) => Math.hypot(px - x, pz - z) < hl + 4)) continue;
    done.push([x, z]);
    const y = waterY(x, z);
    const seed = Math.abs(Math.floor(x * 7 + z * 13));
    const at = (u: number, v: number, h: number) => [x + ux * u - uz * v, y + h, z + uz * u + ux * v];
    // Prisme à contour (u, v) entre deux hauteurs ; contour dans le sens direct vu de dessus.
    const prism = (ring: [number, number][], y0: number, y1: number, side: number, top: number, taper = 1) => {
      const n = ring.length;
      const put = (p: number[], hex: number) => { pos.push(...p); c.setHex(hex); col.push(c.r, c.g, c.b); };
      for (let k = 0; k < n; k++) {
        const [u0, v0] = ring[k]!, [u1, v1] = ring[(k + 1) % n]!;
        const a = at(u0 * taper, v0 * taper, y0), d = at(u1 * taper, v1 * taper, y0), e = at(u1, v1, y1), f = at(u0, v0, y1);
        put(a, side); put(e, side); put(d, side); put(a, side); put(f, side); put(e, side);
      }
      for (let k = 1; k + 1 < n; k++) {
        put(at(ring[0]![0], ring[0]![1], y1), top);
        put(at(ring[k + 1]![0], ring[k + 1]![1], y1), top);
        put(at(ring[k]![0], ring[k]![1], y1), top);
      }
    };
    const hull: [number, number][] = [[-hl, -hw * 0.7], [-hl * 0.8, -hw], [hl * 0.7, -hw], [hl, 0], [hl * 0.7, hw], [-hl * 0.8, hw], [-hl, hw * 0.7]];
    const rect = (u0: number, u1: number, v: number): [number, number][] => [[u0, -v], [u1, -v], [u1, v], [u0, v]];
    const paint = HULLS[seed % HULLS.length]!;
    prism(hull, -0.4, 0.85, paint, 0x8d8578, 0.9);
    prism(hull, 0.85, 1.0, 0xd9d4c8, 0x8d8578);
    const c1 = -hl * 0.55, c2 = hl * (0.15 + 0.25 * ((seed >> 3) % 3) / 3);
    prism(rect(c1, c2, hw * 0.68), 1.0, 2.2, 0xe4e0d4, 0xe4e0d4);
    prism(rect(c1 + 0.4, c2 - 0.4, hw * 0.69), 1.4, 1.9, 0x2a3440, 0x2a3440);
    prism(rect(c1 - 0.2, c2 + 0.2, hw * 0.74), 2.2, 2.35, seed % 2 ? paint : 0x6d665c, seed % 2 ? paint : 0x6d665c);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = 'peniches';
  return mesh;
}

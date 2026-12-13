// RiderBike — éléments des parcours réels : bâtiments BD TOPO (emprise et hauteur réelles),
// plans d'eau (masque BD TOPO, reflets du ciel, vaguelettes animées), ponts, lampadaires, bornes.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Building, Course } from './course';
import { fbm, mulberry32 } from './noise';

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
 * Façades : atlas de deux tuiles d'une travée × un étage (3,4–4,2 m × 3,1 m), en niveaux de gris
 * teintés par la couleur du bâtiment : à gauche enduit, à droite brique. Fenêtre à encadrement,
 * tableau ombré (profondeur), châssis, appui saillant ; ville : garde-corps.
 */
export function facadeTexture(city: boolean): THREE.CanvasTexture {
  const rnd = mulberry32(city ? 31 : 37);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S * 2;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S * 2, S);
  // Briques : rangs de 8 px (≈ 10 cm), briques de 26 px, joints clairs, nuance par brique.
  const shade = new Float32Array(32 * 40);
  for (let k = 0; k < shade.length; k++) shade[k] = (rnd() - 0.5) * 30;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S * 2; x++) {
      let g: number;
      if (x < S) {
        const joint = city && (y % 32 < 2 || ((x + (Math.floor(y / 32) % 2) * 32) % 64 < 2 && y > 8)) ? -14 : 0;
        g = 224 + (fbm(x / 18, y / 18, 3) - 0.5) * 22 + (rnd() - 0.5) * 8 + joint;
      } else {
        const bx = x - S;
        const row = Math.floor(y / 8);
        const off = (row % 2) * 13;
        const col = Math.floor((bx + off) / 26);
        const mortar = y % 8 < 1.5 || (bx + off) % 26 < 2;
        g = mortar ? 232 : 194 + shade[(row % 32) * 40 + (col % 40)] + (rnd() - 0.5) * 12;
      }
      const i = (y * S * 2 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  for (const ox of [0, S]) {
    const s = S;
    // Bandeau d'étage (bas de la tuile = plancher).
    ctx.fillStyle = ox ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(ox, s - 9, s, 9);
    const w = city ? 0.42 : 0.38;
    const x0 = ox + Math.round(s * (0.5 - w / 2));
    const x1 = ox + Math.round(s * (0.5 + w / 2));
    const y0 = Math.round(s * (city ? 0.12 : 0.2));
    const y1 = Math.round(s * (city ? 0.86 : 0.76));
    // Encadrement clair, vitre (ciel en haut, sombre en bas), tableau ombré en haut et à gauche.
    ctx.fillStyle = ox ? 'rgba(245,245,245,0.92)' : 'rgba(255,255,255,0.6)';
    ctx.fillRect(x0 - 8, y0 - 8, x1 - x0 + 16, y1 - y0 + 12);
    const gl = ctx.createLinearGradient(0, y0, 0, y1);
    gl.addColorStop(0, '#8ea3b6');
    gl.addColorStop(0.4, '#43505e');
    gl.addColorStop(1, '#232930');
    ctx.fillStyle = gl;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x0, y0, x1 - x0, 7);
    ctx.fillRect(x0, y0, 6, y1 - y0);
    // Châssis blanc et croisillons.
    ctx.fillStyle = '#ecebe6';
    const fx0 = x0 + 6;
    const fy0 = y0 + 7;
    ctx.fillRect(fx0, fy0, x1 - fx0, 4);
    ctx.fillRect(fx0, y1 - 4, x1 - fx0, 4);
    ctx.fillRect(fx0, fy0, 4, y1 - fy0);
    ctx.fillRect(x1 - 4, fy0, 4, y1 - fy0);
    ctx.fillRect((fx0 + x1) / 2 - 2, fy0, 5, y1 - fy0);
    ctx.fillRect(fx0, fy0 + (y1 - fy0) * 0.36, x1 - fx0, 4);
    // Appui saillant et son ombre.
    ctx.fillStyle = '#f2f1ec';
    ctx.fillRect(x0 - 12, y1 + 1, x1 - x0 + 24, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(x0 - 10, y1 + 7, x1 - x0 + 20, 5);
    if (city) {
      ctx.strokeStyle = 'rgba(20,20,22,0.85)';
      ctx.lineWidth = 3;
      const by = y1 - (y1 - y0) * 0.22;
      ctx.strokeRect(x0 - 2, by, x1 - x0 + 4, y1 - by - 2);
      for (let x = x0 + 8; x < x1; x += 12) {
        ctx.beginPath();
        ctx.moveTo(x, by);
        ctx.lineTo(x, y1 - 2);
        ctx.stroke();
      }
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
export function pavingTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(41);
  return canvas(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const tile = (Math.floor(x / 64) * 7 + Math.floor(y / 32) * 13) % 5;
        const edge = x % 64 < 2 || y % 32 < 2 ? -38 : 0;
        const g = 196 + tile * 6 + (fbm(x / 22, y / 22, 3) - 0.5) * 30 + (rnd() - 0.5) * 22 + edge;
        const i = (y * s + x) * 4;
        img.data[i] = g;
        img.data[i + 1] = g;
        img.data[i + 2] = g - 3;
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
  mesh: THREE.Mesh;
  tick(t: number): void;
}

/**
 * Plans d'eau d'un parcours réel : grille posée 0,35 m sous le relief mesuré (plat sur les lacs),
 * limitée aux cases qui touchent de l'eau, découpée au pixel près par le masque (bord adouci).
 */
export function buildWater(c: Course): Water | null {
  const r = c.real;
  if (!r?.mask) return null;
  const { w, h, data } = r.mask;
  const g = r.relief;
  const W = (g.nx - 1) * g.maille;
  const H = (g.nz - 1) * g.maille;
  const red = new Uint8Array(w * h);
  let any = 0;
  for (let k = 0; k < w * h; k++) {
    red[k] = data[k * 4 + 1];
    if (red[k] > 127) any++;
  }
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
    return y;
  };
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const vert = (i: number, j: number) => {
    const k = j * (cx + 1) + i;
    if (vid[k] < 0) {
      vid[k] = pos.length / 3;
      const x = g.x0 + Math.min(W, i * sp);
      const z = g.z0 + Math.min(H, j * sp);
      pos.push(x, level(x, z), z);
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
  const mat = new THREE.MeshStandardMaterial({
    color: 0x24505c,
    roughness: 0.06,
    metalness: 0.05,
    normalMap: waterNormalTexture(),
    normalScale: new THREE.Vector2(0.22, 0.22),
  });
  const uniforms = {
    uTime: { value: 0 },
    uMask: { value: maskTex },
    uMaskO: { value: new THREE.Vector2(g.x0, g.z0) },
    uMaskS: { value: new THREE.Vector2(W, H) },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uMaskO;\nuniform vec2 uMaskS;\nvarying vec2 vMaskUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMaskUv = (position.xz - uMaskO) / uMaskS;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMask;\nuniform float uTime;\nvarying vec2 vMaskUv;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (texture2D(uMask, vMaskUv).r < 0.5) discard;')
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 n1 = texture2D(normalMap, vNormalMapUv + vec2(uTime * 0.013, uTime * 0.006)).xyz * 2.0 - 1.0;
         vec3 n2 = texture2D(normalMap, vNormalMapUv * 0.31 + vec2(-uTime * 0.006, uTime * 0.009)).xyz * 2.0 - 1.0;
         vec3 mapN = normalize(vec3((n1.xy + n2.xy) * normalScale, 1.0));
         normal = normalize(tbn * mapN);`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return { mesh, tick: (t) => (uniforms.uTime.value = t) };
}

// ------------------------------------------------------------------ bâtiments

export interface BuildingSet {
  meshes: THREE.Mesh[];
  count: number;
  /** Couleur des fenêtres allumées (noir le jour). */
  glow: THREE.Color;
}

// Enduits (ville : pierre claire ; ailleurs : blanc, bleu pâle, sable, jaune, rose, gris).
const CITY_WALLS = [0xeee2c8, 0xe6d6b8, 0xf2eadb, 0xdccbab, 0xe9dcc6, 0xd8cfc2];
const VILLAGE_WALLS = [0xf2f0ea, 0xa9bfd8, 0xe6d2a8, 0xefe0b2, 0xe9c9bb, 0xcfd0cc, 0xf4efe2, 0xb9cbe0];
// Briques (du rouge au brun).
const BRICKS = [0xc0644a, 0xa9533f, 0x8a4a3c, 0x7a5146, 0xb07a5c];
const CITY_ROOFS = [0x6d7177, 0x7a7e84, 0x5f6368, 0x9a5a40, 0x8c4f38];
// Toits en pente : tuiles orangées ou ardoise sombre.
const VILLAGE_ROOFS = [0xb45c3a, 0xa04a30, 0x3f444b, 0x4c5057, 0x8f4430];
// Toits plats : gris.
const FLAT_ROOFS = [0x8f9193, 0x9b9b97, 0x7f8286, 0xa3a39e];

/**
 * Bâtiments réels : murs extrudés depuis l'emprise BD TOPO (façades à fenêtres, une travée par
 * 3,4 m et un étage par 3,1 m), toit plat en ville, toit à deux pans pour les maisons simples
 * hors ville. Regroupés par cases de 260 m (seules les cases visibles sont dessinées).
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

export function buildBuildings(list: Building[], groundAt: (x: number, z: number) => number, city: boolean, roadDist: (x: number, z: number) => number, margin: number): BuildingSet {
  const avoid = (x: number, z: number) => roadDist(x, z) < margin;
  const rnd = mulberry32(77);
  const cell = 260;
  type Acc = { wp: number[]; wu: number[]; wc: number[]; ws: number[]; rp: number[]; rc: number[] };
  const cells = new Map<string, Acc>();
  const col = new THREE.Color();
  const rcol = new THREE.Color();
  let count = 0;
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
    const top = Math.min(high, base + 12) + b.h;
    const key = `${Math.floor(mx / cell)},${Math.floor(mz / cell)}`;
    let A = cells.get(key);
    if (!A) cells.set(key, (A = { wp: [], wu: [], wc: [], ws: [], rp: [], rc: [] }));
    const ind = b.kind === 1;
    const mon = b.kind === 2;
    const brick = !ind && !mon && rnd() < (city ? 0.1 : 0.28);
    const walls = city ? CITY_WALLS : VILLAGE_WALLS;
    col.setHex(ind ? [0x9ea3a6, 0xb5b0a4, 0x8d949a][Math.floor(rnd() * 3)] : mon ? 0xd9ccb0 : brick ? BRICKS[Math.floor(rnd() * BRICKS.length)] : walls[Math.floor(rnd() * walls.length)]);
    col.multiplyScalar(0.94 + rnd() * 0.08);
    rcol.setHex(ind ? 0x6c7378 : (city ? CITY_ROOFS : VILLAGE_ROOFS)[Math.floor(rnd() * 5)]);
    rcol.multiplyScalar(0.9 + rnd() * 0.15);
    const bay = ind ? 9 : city ? 3.4 : 4.2;
    const floor = ind ? 5.5 : 3.1;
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
    let simple = !city && !ind && !mon && np <= 8 && b.h < 13 && Math.abs(area) / 2 < 450 && fill > 0.86;
    if (simple) {
      // Débord du toit (0,4 m) : aucun coin au-dessus de la chaussée.
      for (const [a, bb] of [[a0 - 0.4, b0 - 0.4], [a1 + 0.4, b0 - 0.4], [a0 - 0.4, b1 + 0.4], [a1 + 0.4, b1 + 0.4]]) {
        if (avoid(mx + ux * a - uz * bb, mz + uz * a + ux * bb)) simple = false;
      }
    }
    // Toit plat : acrotère de 0,7 m (le mur dépasse du toit), corniche et couvertine.
    const para = simple ? 0 : 0.7;
    const wallTop = top + para;
    // Murs : une bande par arête, u le long du périmètre (travées), v en étages depuis le point bas.
    let per = Math.floor(rnd() * 3) * bay;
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
      const v0 = (y0 - base) / floor;
      const v1 = (wallTop - base) / floor;
      A.wp.push(ax, y0, az, bx, y0, bz, bx, wallTop, bz, ax, y0, az, bx, wallTop, bz, ax, wallTop, az);
      A.wu.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      for (let q = 0; q < 6; q++) A.wc.push(col.r, col.g, col.b);
      // Style (0 enduit, 1 brique), v du haut du mur (corniche), v du terrain côté amont (soubassement).
      for (let q = 0; q < 6; q++) A.ws.push(brick ? 1 : 0, v1, 0);
      if (para > 0) {
        // Face intérieure de l'acrotère (vue depuis le toit), plus sombre, et couvertine claire.
        const ic = col.clone().multiplyScalar(0.78);
        A.rp.push(bx, top, bz, ax, top, az, ax, wallTop, az, bx, top, bz, ax, wallTop, az, bx, wallTop, bz);
        for (let t = 0; t < 6; t++) A.rc.push(ic.r, ic.g, ic.b);
        const l = len || 1;
        let ix = (-(bz - az) / l) * 0.3;
        let iz = ((bx - ax) / l) * 0.3;
        if (!inside(p, (ax + bx) / 2 + ix, (az + bz) / 2 + iz)) {
          ix = -ix;
          iz = -iz;
        }
        const cc = col.clone().lerp(WHITE, 0.4);
        A.rp.push(ax, wallTop, az, bx, wallTop, bz, bx + ix, wallTop, bz + iz, ax, wallTop, az, bx + ix, wallTop, bz + iz, ax + ix, wallTop, az + iz);
        for (let t = 0; t < 6; t++) A.rc.push(cc.r, cc.g, cc.b);
      }
    }
    // Toit.
    if (simple) {
      const vx = -uz;
      const vz = ux;
      const oh = 0.4;
      const half = (b1 - b0) / 2;
      const rise = half * (0.55 + rnd() * 0.25);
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
    } else {
      const contour: THREE.Vector2[] = [];
      for (let k = 0; k < np; k++) contour.push(new THREE.Vector2(p[k * 2], p[k * 2 + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const ry = top;
      if (!city || rnd() < 0.5) rcol.setHex(ind ? 0x7a7f84 : FLAT_ROOFS[Math.floor(rnd() * FLAT_ROOFS.length)]).multiplyScalar(0.92 + rnd() * 0.12);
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
  const wallMat = new THREE.MeshLambertMaterial({ map: facadeTexture(city), vertexColors: true });
  wallMat.customProgramCacheKey = () => 'facade2';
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
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aStyle;\nvarying vec3 vStyle;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvStyle = aStyle;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uLit;\nuniform vec3 uGlow;\nvarying vec3 vStyle;')
      .replace(
        '#include <map_fragment>',
        `// Atlas enduit | brique : u ramené dans la bonne moitié, dérivées continues (pas de couture).
        vec2 fuv = vec2((fract(vMapUv.x) + vStyle.x) * 0.5, vMapUv.y);
        vec4 sampledDiffuseColor = textureGrad(map, fuv, dFdx(vMapUv) * vec2(0.5, 1.0), dFdy(vMapUv) * vec2(0.5, 1.0));
        // Soubassement plus sombre (premiers 0,45 m), filet d'ombre sous la corniche, corniche claire.
        float vv = vMapUv.y;
        float plinth = vv < 0.145 ? 0.74 : 1.0;
        float tp = vStyle.y - vv;
        float cornice = tp < 0.07 ? 1.12 : (tp < 0.1 ? 0.7 : 1.0);
        sampledDiffuseColor.rgb *= plinth * cornice;
        diffuseColor *= sampledDiffuseColor;
        float wl = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float on = texture2D(uLit, (floor(vMapUv) + 0.5) / 64.0).r;
        totalEmissiveRadiance += uGlow * on * (1.0 - smoothstep(0.16, 0.3, wl));`,
      );
  };
  const roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const meshes: THREE.Mesh[] = [];
  for (const A of cells.values()) {
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(A.wp, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(A.wu, 2));
    wg.setAttribute('color', new THREE.Float32BufferAttribute(A.wc, 3));
    wg.setAttribute('aStyle', new THREE.Float32BufferAttribute(A.ws, 3));
    wg.computeVertexNormals();
    wg.computeBoundingSphere();
    meshes.push(new THREE.Mesh(wg, wallMat));
    if (A.rp.length) {
      const rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(A.rp, 3));
      rg.setAttribute('color', new THREE.Float32BufferAttribute(A.rc, 3));
      rg.computeVertexNormals();
      rg.computeBoundingSphere();
      meshes.push(new THREE.Mesh(rg, roofMat));
    }
  }
  return { meshes, count, glow };
}

// ------------------------------------------------------------------ ponts

/**
 * Ponts : tablier (trottoirs, parapets, rive), piles jusqu'au fond tous les ~32 m.
 * Pierre en ville (arches suggérées par les piles), béton ailleurs.
 */
export function buildBridges(c: Course, roadWidth: number, city: boolean, terrain: (x: number, z: number) => number): THREE.Mesh | null {
  const n = c.n;
  const pos: number[] = [];
  const quad = (a: number[], b: number[], cc: number[], d: number[]) => pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
  const runs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (!c.bridge[i] || (i > 0 && c.bridge[i - 1])) continue;
    let j = i;
    while (j + 1 < n && c.bridge[j + 1]) j++;
    runs.push([i, j]);
  }
  if (!runs.length) return null;
  const half = roadWidth / 2;
  const side = 1.8;
  const par = 1.05;
  const deck = 1.6;
  const pt = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  for (const [a0, a1] of runs) {
    // Le tablier déborde un peu sur les culées.
    const a = Math.max(0, a0 - 4);
    const b = Math.min(n - 1, a1 + 4);
    let prev: { L: number[][]; R: number[][] } | null = null;
    let lastPier = -1e9;
    for (let i = a; i <= b; i += 2) {
      c.at(i * c.ds, pt);
      const rx = -pt.dz;
      const rz = pt.dx;
      const y = c.y[i];
      const at = (o: number, yy: number) => [c.x[i] + rx * o, yy, c.z[i] + rz * o];
      // Profil : bord chaussée, trottoir, parapet intérieur/haut/extérieur, rive, dessous.
      const prof = (s: number) => [
        at(s * half, y + 0.02),
        at(s * half, y + 0.17),
        at(s * (half + side), y + 0.17),
        at(s * (half + side), y + 0.17 + par),
        at(s * (half + side + 0.4), y + 0.17 + par),
        at(s * (half + side + 0.4), y - deck),
        at(0, y - deck),
      ];
      const cur = { L: prof(-1), R: prof(1) };
      if (prev) {
        for (const k of ['L', 'R'] as const) {
          const P = prev[k];
          const Q = cur[k];
          for (let s = 0; s < P.length - 1; s++) {
            // Ordre selon le côté : faces vers l'extérieur / le haut.
            if (k === 'R') quad(P[s], P[s + 1], Q[s + 1], Q[s]);
            else quad(P[s], Q[s], Q[s + 1], P[s + 1]);
          }
        }
      }
      prev = cur;
      // Piles.
      const along = i * c.ds;
      if (i > a0 + 6 && i < a1 - 6 && along - lastPier > 32) {
        lastPier = along;
        const t = (o: number, s: number) => [c.x[i] + rx * o + pt.dx * s, 0, c.z[i] + rz * o + pt.dz * s];
        const w = half + side;
        const th = 1.6;
        const bottom = terrain(c.x[i], c.z[i]) - 4;
        const top = y - deck;
        const corners = [t(-w, -th), t(w, -th), t(w, th), t(-w, th)];
        for (let k = 0; k < 4; k++) {
          const p0 = corners[k];
          const p1 = corners[(k + 1) % 4];
          quad([p0[0], bottom, p0[2]], [p1[0], bottom, p1[2]], [p1[0], top, p1[2]], [p0[0], top, p0[2]]);
        }
        // Avant-becs (pointes amont / aval).
        for (const s of [-1, 1]) {
          const tip = t(s * (w + 2.2), 0);
          const e0 = t(s * w, -th);
          const e1 = t(s * w, th);
          const top2 = top - 0.6;
          const order = s > 0 ? [e0, tip, e1] : [e1, tip, e0];
          quad([order[0][0], bottom, order[0][2]], [order[1][0], bottom, order[1][2]], [order[1][0], top2, order[1][2]], [order[0][0], top2, order[0][2]]);
          quad([order[1][0], bottom, order[1][2]], [order[2][0], bottom, order[2][2]], [order[2][0], top2, order[2][2]], [order[1][0], top2, order[1][2]]);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ color: city ? 0xa8977a : 0x8e8e88, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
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
export function lampGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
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

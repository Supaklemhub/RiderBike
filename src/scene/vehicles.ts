// RiderBike — véhicules de la circulation (0.7.0) : six modèles par le code (citadine, berline,
// break, SUV, fourgon, autocar). Chaque caisse est un « loft » de sections transversales le long du
// véhicule (bas de caisse, ligne de ceinture, pavillon), ce qui donne capot, pare-brise incliné,
// montants, lunette et coffre ; passages de roue assombris, pare-chocs, calandre, rétroviseurs, feux.
// Les roues sont à part (InstancedMesh commun) pour pouvoir tourner. Les feux s'allument la nuit
// (attribut aLight : 1 avant, 2 arrière).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { halfAttr, normalAttr } from './compact';

/** Section clé : z (m, + = avant), bas, ceinture, pavillon (y), demi-largeurs bas, ceinture, pavillon. */
type Key = [z: number, yb: number, ybelt: number, ytop: number, wb: number, wbelt: number, wtop: number];

export interface VehicleModel {
  name: string;
  length: number;
  /** Demi-largeur (m) : écart en doublant. */
  half: number;
  /** Rayon des roues et position des essieux (z). */
  wheelR: number;
  axles: number[];
  /** Voie (demi-écartement des roues, m). */
  track: number;
  /** Montants (plages de z où la vitre est peinte couleur caisse). */
  pillars: [number, number][];
  keys: Key[];
  /** Pas des sections (m). */
  step: number;
  /** Teintes possibles (instance). */
  colors: number[];
  /** Vitesse de croisière (m/s) et part du trafic. */
  cruise: number;
  share: number;
  /** Bande de couleur fixe sur la caisse (autocar), sinon toute la caisse prend la teinte. */
  stripe?: [number, number];
  /** Joints de portes (z) et enjoliveurs (sinon jantes alliage à branches). */
  seams: number[];
  hubcap?: boolean;
}

const CAR_COLORS = [0xe9e9e9, 0x1b1d22, 0x8d9299, 0xb3122a, 0x1d3f8a, 0x4f5a63, 0xd8d2c4, 0x0f5c46, 0xc9c9c9, 0x6b1f2a, 0x2f6fa8, 0xc4661c];

export const VEHICLES: VehicleModel[] = [
  {
    // Citadine 5 portes (≈ 3,9 m) : capot court, hayon presque vertical.
    seams: [0.52, -0.12, -1.62], hubcap: true, name: 'citadine', length: 3.9, half: 0.86, wheelR: 0.3, axles: [1.24, -1.24], track: 0.74,
    pillars: [[0.36, 0.5], [-0.12, 0.0], [-1.55, -1.25]], step: 0.08, share: 0.26, cruise: 15,
    colors: [0xe9e9e9, 0xb3122a, 0x2f6fa8, 0xc4661c, 0x1b1d22, 0x8d9299, 0xe3c64a, 0x5f8f3a],
    keys: [
      [1.95, 0.32, 0.62, 0.62, 0.7, 0.72, 0.7],
      [1.88, 0.24, 0.76, 0.78, 0.82, 0.8, 0.78],
      [1.6, 0.22, 0.86, 0.9, 0.86, 0.84, 0.82],
      [1.0, 0.22, 0.94, 0.96, 0.86, 0.85, 0.83],
      [0.52, 0.22, 0.97, 0.99, 0.86, 0.86, 0.8],
      [0.0, 0.22, 0.98, 1.47, 0.86, 0.86, 0.68],
      [-0.6, 0.22, 0.99, 1.5, 0.86, 0.86, 0.68],
      [-1.5, 0.24, 1.0, 1.44, 0.85, 0.85, 0.66],
      [-1.86, 0.28, 0.98, 1.3, 0.82, 0.82, 0.68],
      [-1.95, 0.34, 0.9, 0.92, 0.78, 0.8, 0.76],
    ],
  },
  {
    // Berline tricorps (≈ 4,7 m) : long capot, lunette inclinée, malle.
    seams: [0.78, -0.22, -1.25], name: 'berline', length: 4.7, half: 0.9, wheelR: 0.33, axles: [1.45, -1.4], track: 0.78,
    pillars: [[0.6, 0.75], [-0.25, -0.13], [-1.25, -0.95]], step: 0.1, share: 0.22, cruise: 17,
    colors: CAR_COLORS,
    keys: [
      [2.35, 0.3, 0.56, 0.56, 0.74, 0.76, 0.74],
      [2.28, 0.24, 0.7, 0.72, 0.86, 0.84, 0.82],
      [1.9, 0.22, 0.8, 0.82, 0.9, 0.88, 0.86],
      [0.85, 0.22, 0.9, 0.92, 0.9, 0.9, 0.86],
      [0.3, 0.22, 0.92, 1.4, 0.9, 0.9, 0.7],
      [-0.6, 0.22, 0.93, 1.44, 0.9, 0.9, 0.7],
      [-1.1, 0.22, 0.95, 1.34, 0.9, 0.9, 0.72],
      [-1.75, 0.23, 0.97, 0.99, 0.9, 0.89, 0.86],
      [-2.3, 0.28, 0.94, 0.96, 0.86, 0.85, 0.83],
      [-2.36, 0.36, 0.86, 0.88, 0.8, 0.8, 0.78],
    ],
  },
  {
    // Break (≈ 4,6 m) : pavillon prolongé jusqu'au hayon.
    seams: [0.72, -0.22, -1.3], name: 'break', length: 4.6, half: 0.9, wheelR: 0.33, axles: [1.4, -1.35], track: 0.78,
    pillars: [[0.55, 0.7], [-0.25, -0.13], [-1.3, -1.15], [-2.15, -1.95]], step: 0.1, share: 0.16, cruise: 17,
    colors: CAR_COLORS,
    keys: [
      [2.3, 0.3, 0.58, 0.58, 0.74, 0.76, 0.74],
      [2.22, 0.24, 0.72, 0.74, 0.86, 0.84, 0.82],
      [1.85, 0.22, 0.82, 0.84, 0.9, 0.88, 0.86],
      [0.8, 0.22, 0.92, 0.94, 0.9, 0.9, 0.86],
      [0.25, 0.22, 0.94, 1.42, 0.9, 0.9, 0.7],
      [-1.0, 0.22, 0.96, 1.46, 0.9, 0.9, 0.7],
      [-2.1, 0.24, 0.98, 1.42, 0.88, 0.88, 0.68],
      [-2.28, 0.3, 0.96, 1.3, 0.86, 0.86, 0.7],
      [-2.32, 0.38, 0.88, 0.9, 0.8, 0.82, 0.78],
    ],
  },
  {
    // SUV compact (≈ 4,5 m) : haut, garde au sol, protections noires (bas de caisse).
    seams: [0.74, -0.2, -1.45], name: 'suv', length: 4.5, half: 0.93, wheelR: 0.37, axles: [1.35, -1.32], track: 0.8,
    pillars: [[0.55, 0.72], [-0.25, -0.1], [-1.75, -1.45]], step: 0.1, share: 0.2, cruise: 16,
    colors: [0xe9e9e9, 0x1b1d22, 0x8d9299, 0x4f5a63, 0xd8d2c4, 0x7a2430, 0x2e4a6b, 0x6d7a5a],
    keys: [
      [2.25, 0.42, 0.72, 0.72, 0.76, 0.8, 0.78],
      [2.18, 0.34, 0.88, 0.9, 0.9, 0.88, 0.86],
      [1.8, 0.32, 0.98, 1.0, 0.93, 0.92, 0.9],
      [0.78, 0.32, 1.06, 1.08, 0.93, 0.93, 0.9],
      [0.2, 0.32, 1.08, 1.62, 0.93, 0.93, 0.76],
      [-1.2, 0.32, 1.1, 1.66, 0.93, 0.93, 0.76],
      [-2.05, 0.34, 1.1, 1.58, 0.92, 0.92, 0.74],
      [-2.22, 0.4, 1.06, 1.42, 0.9, 0.9, 0.76],
      [-2.27, 0.46, 0.98, 1.0, 0.84, 0.86, 0.84],
    ],
  },
  {
    // Fourgon utilitaire (≈ 5,4 m, 2,5 m de haut) : nez court, grand caisson, vitres avant seules.
    seams: [1.2, 0.2, -2.6], hubcap: true, name: 'fourgon', length: 5.4, half: 1.0, wheelR: 0.35, axles: [1.9, -1.55], track: 0.86,
    pillars: [[1.55, 1.7], [-2.75, 1.15]], step: 0.1, share: 0.12, cruise: 15,
    colors: [0xf2f2f0, 0xf2f2f0, 0xf2f2f0, 0xc9ccd0, 0x1d3f8a, 0xb3122a],
    keys: [
      [2.7, 0.36, 0.64, 0.64, 0.8, 0.82, 0.8],
      [2.62, 0.3, 0.84, 0.86, 0.94, 0.92, 0.9],
      [2.3, 0.3, 1.02, 1.04, 0.98, 0.97, 0.95],
      [1.85, 0.3, 1.12, 1.95, 1.0, 1.0, 0.92],
      [1.15, 0.3, 1.14, 2.45, 1.0, 1.0, 0.96],
      [-2.6, 0.32, 1.14, 2.48, 1.0, 1.0, 0.97],
      [-2.72, 0.38, 1.14, 2.44, 0.98, 0.98, 0.95],
    ],
  },
  {
    // Autocar (≈ 12 m) : flancs presque verticaux, grandes baies, bande de couleur.
    seams: [5.25, 4.45, 0.4, -0.4], hubcap: true, name: 'autocar', length: 12, half: 1.27, wheelR: 0.5, axles: [3.6, -2.6], track: 1.05,
    pillars: [[5.4, 5.6], [3.9, 4.05], [2.4, 2.5], [0.9, 1.0], [-0.6, -0.5], [-2.1, -2.0], [-3.6, -3.5], [-5.95, -4.9]],
    step: 0.2, share: 0.04, cruise: 14, stripe: [0.75, 1.05],
    colors: [0x1d6f8a, 0x2a8a3e, 0xc4661c, 0x1d3f8a, 0xb3122a],
    keys: [
      [6.0, 0.42, 0.78, 0.8, 1.2, 1.22, 1.2],
      [5.92, 0.38, 1.1, 3.0, 1.26, 1.27, 1.18],
      [5.6, 0.38, 1.12, 3.2, 1.27, 1.27, 1.22],
      [-5.85, 0.4, 1.12, 3.22, 1.27, 1.27, 1.22],
      [-6.0, 0.46, 1.2, 3.1, 1.24, 1.24, 1.18],
    ],
  },
];

/** Matières (attribut aMat) : 0 peinture vernie, 1 vitre, 2 plastique/caoutchouc, 3 chrome, 4 optique. */
const PAINT = 0, GLASSM = 1, PLAST = 2, CHROME = 3, LENS = 4;
type Rgb = readonly number[];
const GLASS: Rgb = [0.05, 0.065, 0.08];
const TRIM: Rgb = [0.05, 0.05, 0.055];
const WHITE: Rgb = [1, 1, 1];
const GREYBODY: Rgb = [0.93, 0.93, 0.92];
const SILVER: Rgb = [0.75, 0.76, 0.78];

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  light: number[] = [];
  mat: number[] = [];
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  /** Triangle ; normales données (lissage) ou celle de la face. */
  tri(p: number[][], rgb: Rgb, m = PAINT, l = 0, n?: number[][]): void {
    let fn: number[] | null = null;
    if (!n) {
      this.a.set(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]);
      this.b.set(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]);
      this.a.cross(this.b).normalize();
      fn = [this.a.x, this.a.y, this.a.z];
    }
    for (let k = 0; k < 3; k++) {
      this.pos.push(p[k][0], p[k][1], p[k][2]);
      const nn = n ? n[k] : fn!;
      this.nrm.push(nn[0], nn[1], nn[2]);
      this.col.push(rgb[0], rgb[1], rgb[2]);
      this.light.push(l);
      this.mat.push(m);
    }
  }
  quad(a: number[], b: number[], c: number[], d: number[], rgb: Rgb, m = PAINT, l = 0, n?: number[][]): void {
    this.tri([a, b, c], rgb, m, l, n && [n[0], n[1], n[2]]);
    this.tri([a, c, d], rgb, m, l, n && [n[0], n[2], n[3]]);
  }
  /** Géométrie de three ajoutée telle quelle (ses normales gardées). */
  add(g: THREE.BufferGeometry, rgb: Rgb, m = PAINT, l = 0): void {
    const ni = g.index ? g.toNonIndexed() : g;
    if (!ni.getAttribute('normal')) ni.computeVertexNormals();
    const p = ni.getAttribute('position');
    const nm = ni.getAttribute('normal');
    for (let k = 0; k < p.count; k += 3) {
      const P = [0, 1, 2].map((i) => [p.getX(k + i), p.getY(k + i), p.getZ(k + i)]);
      const N = [0, 1, 2].map((i) => [nm.getX(k + i), nm.getY(k + i), nm.getZ(k + i)]);
      this.tri(P, rgb, m, l, N);
    }
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rgb: Rgb, m = PAINT, l = 0): void {
    this.add(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz), rgb, m, l);
  }
  /** Pavé aux arêtes arrondies (feux, rétroviseurs, pare-chocs). */
  rbox(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rgb: Rgb, m = PAINT, l = 0): void {
    const g = new THREE.BoxGeometry(sx, sy, sz, 3, 3, 3);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    const h = new THREE.Vector3(sx / 2, sy / 2, sz / 2);
    const r = Math.min(sx, sy, sz) * 0.35;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const c = v.clone().clamp(h.clone().subScalar(r).negate(), h.clone().subScalar(r));
      const d = v.clone().sub(c);
      if (d.lengthSq() > 1e-9) v.copy(c).add(d.setLength(r));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    this.add(g.translate(cx, cy, cz), rgb, m, l);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    // 0.22.10 : formats compacts (normales en octets, couleurs en demi-flottants, matière et feux en octets).
    g.setAttribute('normal', normalAttr(this.nrm));
    g.setAttribute('color', halfAttr(this.col, 3));
    g.setAttribute('aLight', new THREE.BufferAttribute(Uint8Array.from(this.light), 1));
    g.setAttribute('aMat', new THREE.BufferAttribute(Uint8Array.from(this.mat), 1));
    return g;
  }
}

/** Interpolation des sections clés (z décroissant), extrémités arrondies en plan et en élévation. */
function keyAt(keys: Key[], z: number, e: number): Key {
  let k: Key = keys[keys.length - 1];
  if (z >= keys[0][0]) k = keys[0];
  else
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      if (z <= a[0] && z >= b[0]) {
        const t = (a[0] - z) / Math.max(1e-6, a[0] - b[0]);
        k = a.map((v, j) => v + (b[j] - v) * t) as Key;
        break;
      }
    }
  const dz = Math.min(keys[0][0] - z, z - keys[keys.length - 1][0]);
  if (dz < e) {
    const t = Math.max(0, dz) / e;
    const f = Math.sqrt(1 - (1 - t) * (1 - t));
    const sh = 1 - f;
    k = [z, k[1] + sh * 0.1, k[2] - sh * 0.05, k[3] - sh * (k[3] - k[2] > 0.06 ? 0.06 : 0.05), k[4] * (0.8 + 0.2 * f), k[5] * (0.8 + 0.2 * f), k[6] * (0.8 + 0.2 * f)];
  }
  return k;
}

/** Arrondi d'un polygone fermé (Chaikin). */
function chaikin(pts: number[][], it: number): number[][] {
  let p = pts;
  for (let n = 0; n < it; n++) {
    const q: number[][] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = q;
  }
  return p;
}

/** Variante allégée (voitures garées, 0.13.16) : moins de sections et de points par section. */
let LITE = false;

/** Section arrondie : galbe des flancs, ceinture, vitres rentrées, pavillon bombé. */
function ring(k: Key, counts: number[]): number[][] {
  const [z, yb, ybelt, ytop0, wb, wbelt, wtop0] = k;
  const cabin = ytop0 - ybelt > 0.06;
  const ytop = cabin ? ytop0 : ybelt + 0.03;
  const wtop = cabin ? wtop0 : wbelt * 0.95;
  const mid = (yb + ybelt) / 2 + 0.05;
  const half = [
    [-wb * 0.85, yb], [-wb, yb + 0.12], [-Math.max(wb, wbelt) - 0.02, mid], [-wbelt, ybelt],
    [-(wbelt * 0.35 + wtop * 0.65), ybelt + (ytop - ybelt) * 0.55], [-wtop, ytop - 0.04], [-wtop * 0.6, ytop + 0.015],
  ];
  const closed = [[0, yb], ...half, [0, ytop + 0.02], ...half.slice().reverse().map(([x, y]) => [-x, y])];
  const sm0 = chaikin(closed, LITE ? 1 : 2);
  // Points ajoutés sur les longs segments (bords nets des passages de roue et des joints).
  const sm: number[][] = [];
  // `counts` vide : calculé sur cette section (référence), puis réutilisé (même nombre de points).
  // 0.22.23 : 8 cm (4,5 avant) et 14 cm pour les autocars (10) : un tiers de sommets en moins
  // (Graves : 17,8 → 11,8 Mo envoyés au chargement), aucune différence visible à 4 m.
  const maxSeg = LITE ? 0.22 : wb > 1.1 ? 0.14 : 0.08;
  const fill = counts.length === 0;
  for (let i = 0; i < sm0.length; i++) {
    const a = sm0[i];
    const b = sm0[(i + 1) % sm0.length];
    if (fill) counts.push(Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxSeg)));
    const n = counts[i];
    for (let t = 0; t < n; t++) sm.push([a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n]);
  }
  // Commence au milieu du dessous (le dessous n'est pas dessiné).
  return [...sm, sm[0]].map(([x, y]) => [x, y, z]);
}

function buildBody(m: VehicleModel): THREE.BufferGeometry {
  const b = new Builder();
  const z0 = m.keys[0][0];
  const z1 = m.keys[m.keys.length - 1][0];
  const e = m.name === 'autocar' ? 0.22 : 0.32;
  const zs: number[] = [];
  for (let z = z0; z > z1; z -= m.step * (LITE ? 2.5 : 1)) zs.push(z);
  for (const t of LITE ? [0.015, 0.065, 0.15, 0.27] : [0.004, 0.015, 0.035, 0.065, 0.1, 0.15, 0.21, 0.27]) zs.push(z0 - t * (e / 0.32), z1 + t * (e / 0.32));
  for (const k of m.keys) zs.push(k[0]);
  // Sections serrées autour des roues : bord des passages de roue net.
  if (!LITE) for (const az of m.axles) for (let dz = -m.wheelR - 0.12; dz <= m.wheelR + 0.12; dz += 0.025) zs.push(az + dz);
  zs.push(z1);
  zs.sort((a, c) => c - a);
  const uniq = zs.filter((z, i) => i === 0 || Math.abs(z - zs[i - 1]) > 1e-4);
  const keys = uniq.map((z) => keyAt(m.keys, z, e));
  const counts: number[] = [];
  ring(m.keys.reduce((a, k) => (k[3] > a[3] ? k : a)), counts);
  const rings = keys.map((k) => ring(k, counts));
  const R = rings.length;
  const P = rings[0].length;
  // Passages de roue : la tôle à l'intérieur de l'arche (cercle au-dessus de l'essieu, bords
  // verticaux dessous) est ramenée sur le bord puis enfoncée vers l'intérieur : bord rond et net,
  // coque de passage de roue (sombre) d'un seul tenant.
  const ra = m.wheelR + 0.075;
  const moved = rings.map((rg) => rg.map(() => false));
  rings.forEach((rg, i) => {
    const belt = keys[i][2];
    rg.forEach((pt, j) => {
      // 0.23.27 : version allégée, tôle laissée lisse (creusée avec si peu de sections, elle se
      // déchirait) : l'arche est peinte en sombre par le matériau et la roue passe devant.
      if (LITE || Math.abs(pt[0]) < 0.3 || pt[1] > belt) return;
      for (const az of m.axles) {
        const dz = pt[2] - az;
        const dy = Math.max(0, pt[1] - m.wheelR);
        const d = Math.hypot(dz, dy);
        if (d >= ra) continue;
        const depth = Math.min(1, ((ra - d) / ra) * 4);
        if (dy > 0) {
          const k = ra / Math.max(1e-4, d);
          pt[2] = az + dz * k;
          pt[1] = m.wheelR + dy * k;
        } else pt[2] = az + Math.sign(dz || 1) * ra;
        const inner = m.track - 0.17;
        pt[0] = Math.sign(pt[0]) * (Math.abs(pt[0]) - (Math.abs(pt[0]) - inner) * depth);
        moved[i][j] = true;
      }
    });
  });
  // Normales lissées : grille indexée.
  const grid = new THREE.BufferGeometry();
  const gp = new Float32Array(R * P * 3);
  rings.forEach((rg, i) => rg.forEach((pt, j) => gp.set(pt, (i * P + j) * 3)));
  grid.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  const idx: number[] = [];
  for (let i = 0; i < R - 1; i++)
    for (let j = 0; j < P - 1; j++) {
      const a = i * P + j, c = a + 1, d = a + P + 1, f = a + P;
      idx.push(a, c, d, a, d, f);
    }
  grid.setIndex(idx);
  grid.computeVertexNormals();
  const gn = grid.getAttribute('normal');
  // Raccord du dessous fermé (premier et dernier point identiques) : moyenne.
  const N = (i: number, j: number) => {
    const jj = j === P - 1 ? 0 : j;
    return [gn.getX(i * P + jj), gn.getY(i * P + jj), gn.getZ(i * P + jj)];
  };
  const inPillar = (z: number) => m.pillars.some(([a, c]) => z >= a && z <= c);
  const stripe = m.stripe;
  const BODY = stripe ? GREYBODY : WHITE;
  for (let i = 0; i < R - 1; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    const k = keys[i];
    const k2 = keys[i + 1];
    const zm = (A[0][2] + B[0][2]) / 2;
    const cabin = Math.min(k[3] - k[2], k2[3] - k2[2]) > 0.14;
    const belt = (k[2] + k2[2]) / 2;
    for (let j = 0; j < P - 1; j++) {
      const a = A[j], c = A[j + 1], d = B[j + 1], f = B[j];
      const ym = (a[1] + c[1] + d[1] + f[1]) / 4;
            const n = [N(i, j), N(i, j + 1), N(i + 1, j + 1), N(i + 1, j)];
      const ny = (n[0][1] + n[1][1] + n[2][1] + n[3][1]) / 4;
      let rgb: Rgb = BODY;
      let mt = PAINT;
      if (ym < (k[1] + k2[1]) / 2 + 0.04) {
        rgb = TRIM;
        mt = PLAST;
      } else if (ym < belt + 0.015) {
        if (moved[i][j] || moved[i][j + 1] || moved[i + 1][j] || moved[i + 1][j + 1]) {
          const wall = (+moved[i][j] + +moved[i][j + 1] + +moved[i + 1][j] + +moved[i + 1][j + 1]) >= 3;
          b.quad(a, c, d, f, wall ? [0.02, 0.02, 0.022] : BODY, wall ? PLAST : PAINT, 0, n);
          continue;
        }
        if (m.name === 'suv' && ym < k[1] + 0.26) {
          rgb = TRIM;
          mt = PLAST;
        } else if (stripe && ym > stripe[0] && ym < stripe[1]) rgb = WHITE;
      } else if (cabin && ny < 0.72) {
        // Vitres latérales, sauf montants ; joint noir juste au-dessus de la ceinture.
        if (ym < belt + 0.045) {
          rgb = TRIM;
          mt = PLAST;
        } else if (!inPillar(zm)) {
          rgb = GLASS;
          mt = GLASSM;
        } else if (m.name !== 'fourgon' && m.name !== 'autocar') {
          rgb = TRIM;
          mt = GLASSM; // montants noir laqué
        }
      } else if (cabin) {
        // Pavillon : pare-brise et lunette là où il est très incliné.
        const slope = Math.abs(a[1] - f[1]) / Math.max(1e-3, Math.abs(a[2] - f[2]));
        if (slope > 0.45) {
          rgb = GLASS;
          mt = GLASSM;
        }
      }
      b.quad(a, c, d, f, rgb, mt, 0, n);
    }
  }
  // Faces avant et arrière (éventail) : petites, l'arrondi des extrémités fait le reste.
  const cap = (Rg: number[][], front: boolean) => {
    const cy = Rg.reduce((s, p) => s + p[1], 0) / Rg.length;
    const z = Rg[0][2];
    const nz = front ? 1 : -1;
    for (let j = 0; j < Rg.length - 1; j++) {
      const p = Rg[j];
      const q = Rg[j + 1];
      const nn = [[0, 0, nz], [0, 0, nz], [0, 0, nz]];
      if (front) b.tri([[0, cy, z], q, p], BODY, PAINT, 0, nn);
      else b.tri([[0, cy, z], p, q], BODY, PAINT, 0, nn);
    }
  };
  cap(rings[0], true);
  cap(rings[R - 1], false);
  const front = keyAt(m.keys, z0 - 0.06, e);
  const back = keyAt(m.keys, z1 + 0.06, e);
  const big = m.name === 'autocar';
  const fy = (front[1] + front[2]) / 2;
  // Pare-chocs arrondis, plaques.
  b.rbox(0, front[1] + 0.14, z0 - 0.06, front[4] * 2 + 0.06, 0.22, 0.2, big ? TRIM : BODY, big ? PLAST : PAINT);
  b.rbox(0, back[1] + 0.14, z1 + 0.06, back[4] * 2 + 0.06, 0.22, 0.2, big ? TRIM : BODY, big ? PLAST : PAINT);
  b.rbox(0, front[1] + 0.05, z0 - 0.02, front[4] * 1.6, 0.08, 0.16, TRIM, PLAST);
  b.box(0, front[1] + 0.15, z0 + 0.045, 0.52, 0.11, 0.01, [0.92, 0.92, 0.9], PLAST);
  b.box(0, back[1] + 0.36, z1 - 0.012, 0.52, 0.11, 0.01, [0.92, 0.92, 0.9], PLAST);
  // Calandre : cadre chromé et lames sombres.
  const gw = Math.min(big ? 1.8 : 0.95, front[5] * 1.15);
  b.rbox(0, fy + 0.02, z0 - 0.01, gw + 0.06, 0.2, 0.05, SILVER, CHROME);
  for (let s = 0; s < 4; s++) b.box(0, fy - 0.05 + s * 0.045, z0 + 0.02, gw, 0.03, 0.02, [0.02, 0.02, 0.025], PLAST);
  // Phares (réflecteur chromé + optique), feux arrière.
  for (const sx of [-1, 1]) {
    const hx = sx * (front[5] - (big ? 0.28 : 0.24));
    const hy = big ? 0.78 : fy + 0.1;
    b.rbox(hx, hy, z0 - 0.03, big ? 0.34 : 0.3, big ? 0.16 : 0.13, 0.08, SILVER, CHROME);
    b.rbox(hx, hy, z0 + 0.01, big ? 0.28 : 0.24, big ? 0.11 : 0.09, 0.03, [0.95, 0.95, 0.92], LENS, 1);
    const ty = big ? 1.0 : (back[1] + back[2]) / 2 + 0.12;
    b.rbox(sx * (back[5] - 0.17), ty, z1 + 0.0, 0.26, big ? 0.4 : 0.13, 0.06, [0.6, 0.03, 0.03], LENS, 2);
  }
  // Rétroviseurs (coque couleur caisse, miroir), poignées de portes chromées.
  const mz = m.pillars[0][1] - 0.04;
  const mk = keyAt(m.keys, mz, e);
  for (const sx of [-1, 1]) {
    b.rbox(sx * (mk[5] + 0.11), mk[2] + 0.07, mz, 0.17, 0.12, 0.1, big ? TRIM : BODY, big ? PLAST : PAINT);
    b.box(sx * (mk[5] + 0.11), mk[2] + 0.07, mz - 0.052, 0.14, 0.09, 0.005, SILVER, CHROME);
    for (const sz of m.seams.slice(0, big ? 0 : 2)) {
      const kk = keyAt(m.keys, sz - 0.3, e);
      b.rbox(sx * (Math.max(kk[4], kk[5]) + 0.01), kk[2] - 0.09, sz - 0.3, 0.035, 0.03, 0.16, SILVER, CHROME);
    }
  }
  // Essuie-glaces.
  if (!big) {
    const wz = m.pillars[0][1] + 0.12;
    const wk = keyAt(m.keys, wz, e);
    for (const sx of [-0.3, 0.25]) b.box(sx, wk[2] + 0.06, wz - 0.05, 0.5, 0.015, 0.02, TRIM, PLAST);
  }
  if (big) {
    b.box(0, 2.0, z0 + 0.003, front[5] * 1.85, 1.6, 0.02, GLASS, GLASSM);
    b.rbox(0, 3.3, -0.2, 2.1, 0.16, 4.5, [0.85, 0.85, 0.85], PAINT); // climatisation
  }
  return b.geometry();
}

/**
 * Roue (rayon 1, largeur 1, axe x) : pneu aux flancs arrondis, jante alliage à 5 branches
 * (ou enjoliveur à fentes), lèvre chromée, moyeu. Pour voir la rotation, la jante est dessinée.
 */
export function wheelGeometry(hubcap = false, parked = false): THREE.BufferGeometry {
  const b = new Builder();
  // Voitures garées (0.23.14) : roue immobile, vue de loin ou un instant : trois fois moins de triangles.
  const N = parked ? 15 : 30;
  const tyre: Rgb = [0.018, 0.018, 0.02];
  // Profil du pneu (rayon, x) : bande de roulement plate, épaules arrondies, flanc bombé.
  const prof = parked
    ? [[0.68, -0.48], [0.93, -0.47], [1, -0.25], [1, 0.25], [0.93, 0.47], [0.68, 0.48]]
    : [[0.68, -0.48], [0.8, -0.5], [0.93, -0.47], [0.985, -0.38], [1, -0.25], [1, 0.25], [0.985, 0.38], [0.93, 0.47], [0.8, 0.5], [0.68, 0.48]];
  const P = (r: number, a: number, x: number) => [x, Math.sin(a) * r, Math.cos(a) * r];
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2;
    const a1 = ((k + 1) / N) * Math.PI * 2;
    for (let j = 0; j < prof.length - 1; j++) {
      const [r0, x0] = prof[j];
      const [r1, x1] = prof[j + 1];
      // Normale du profil (perpendiculaire au segment, vers l'extérieur).
      const tn = [x1 - x0, r1 - r0];
      const nr = tn[0];
      const nx = -tn[1];
      const ln = Math.hypot(nr, nx) || 1;
      const nn = (a: number) => [nx / ln, (Math.sin(a) * nr) / ln, (Math.cos(a) * nr) / ln];
      // 0.23.87 : sens des faces vers l'extérieur (le pneu, à l'envers, était invisible de dehors :
      // on voyait le sol entre la jante et le fond du pneu).
      b.quad(P(r0, a0, x0), P(r1, a0, x1), P(r1, a1, x1), P(r0, a1, x0), tyre, PLAST, 0, [nn(a0), nn(a0), nn(a1), nn(a1)]);
    }
    for (const sx of [-1, 1]) {
      const x = sx * 0.44;
      const ringq = (r0: number, r1: number, xa: number, xb: number, rgb: Rgb, m: number) => {
        const p = [P(r0, a0, xa), P(r1, a0, xb), P(r1, a1, xb), P(r0, a1, xa)];
        const n = [[sx, 0, 0], [sx, 0, 0], [sx, 0, 0], [sx, 0, 0]];
        if (sx > 0) b.quad(p[0], p[3], p[2], p[1], rgb, m, 0, n);
        else b.quad(p[0], p[1], p[2], p[3], rgb, m, 0, n);
      };
      const am = ((k + 0.5) / N) * 5;
      const spoke = Math.abs(am - Math.round(am)) < 0.2;
      ringq(0.62, 0.68, x, x * 1.06, SILVER, CHROME); // lèvre
      if (hubcap) {
        // Enjoliveur : disque argent bombé avec fentes sombres.
        const slot = k % 3 === 0;
        ringq(0.3, 0.62, x * 1.08, x, slot ? [0.1, 0.1, 0.11] : [0.7, 0.71, 0.73], slot ? PLAST : CHROME);
        ringq(0, 0.3, x * 1.12, x * 1.08, [0.62, 0.63, 0.65], CHROME);
      } else {
        // Jante : 5 branches claires, creux sombres (on voit l'étrier derrière).
        ringq(0.2, 0.62, x * 0.92, x * 0.9, spoke ? [0.7, 0.71, 0.74] : [0.06, 0.06, 0.065], spoke ? CHROME : PLAST);
        ringq(0, 0.2, x * 0.95, x * 0.92, [0.45, 0.46, 0.48], CHROME);
      }
    }
  }
  return b.geometry();
}

/**
 * Voiture garée vue de loin (0.23.107) : une section par clé du gabarit et deux blocs par essieu pour
 * les roues (≈ 150 triangles au lieu de 5 000).
 */
function buildFar(m: VehicleModel): THREE.BufferGeometry {
  const b = new Builder();
  const body = m.stripe ? GREYBODY : WHITE;
  const sec = (k: Key): number[][] => {
    const [z, yb, ybelt, ytop, wb, wbelt, wtop] = k;
    const cabin = ytop - ybelt > 0.14;
    return [[-wb, yb, z], [-wbelt, ybelt, z], [cabin ? -wtop : -wbelt * 0.9, cabin ? ytop : ybelt + 0.03, z],
      [cabin ? wtop : wbelt * 0.9, cabin ? ytop : ybelt + 0.03, z], [wbelt, ybelt, z], [wb, yb, z]];
  };
  for (let i = 0; i < m.keys.length - 1; i++) {
    const A = sec(m.keys[i]!), B = sec(m.keys[i + 1]!);
    const cabin = Math.min(m.keys[i]![3] - m.keys[i]![2], m.keys[i + 1]![3] - m.keys[i + 1]![2]) > 0.14;
    for (let j = 0; j < 5; j++) {
      const slope = j === 2 && Math.abs(A[2]![1]! - B[2]![1]!) > 0.45 * Math.abs(A[2]![2]! - B[2]![2]!);
      const glass = cabin && (j === 1 || j === 3 || slope);
      b.quad(A[j]!, A[j + 1]!, B[j + 1]!, B[j]!, glass ? GLASS : body, glass ? GLASSM : PAINT);
    }
  }
  for (const [k, front] of [[m.keys[0]!, true], [m.keys[m.keys.length - 1]!, false]] as const) {
    const p = sec(k);
    for (let j = 1; j < 5; j++) {
      if (front) b.tri([p[0]!, p[j + 1]!, p[j]!], body);
      else b.tri([p[0]!, p[j]!, p[j + 1]!], body);
    }
  }
  for (const az of m.axles) for (const sx of [-1, 1]) b.box(sx * (m.half - 0.08), m.wheelR, az, 0.18, m.wheelR * 1.7, m.wheelR * 1.7, [0.02, 0.02, 0.022], PLAST);
  return b.geometry();
}

let farCache: THREE.BufferGeometry[] | null = null;
export function farParkedGeometries(): THREE.BufferGeometry[] {
  return (farCache ??= VEHICLES.map(buildFar));
}

let cache: THREE.BufferGeometry[] | null = null;
export function vehicleGeometries(): THREE.BufferGeometry[] {
  return (cache ??= VEHICLES.map(buildBody));
}

let liteCache: THREE.BufferGeometry[] | null = null;
/** Carrosseries allégées (≈ 6 à 8 fois moins de triangles) pour les voitures garées. */
export function parkedGeometries(): THREE.BufferGeometry[] {
  if (!liteCache) {
    LITE = true;
    try {
      liteCache = VEHICLES.map(buildBody);
    } finally {
      LITE = true;
    }
  }
  return liteCache;
}

/** Rugosité / métal / vernis par matière (attribut aMat) et feux allumés la nuit (`uNight`). */
function matShader(sh: THREE.WebGLProgramParametersWithUniforms, night: { value: number }, seams: { value: THREE.Vector4 }, seamY: { value: THREE.Vector2 }, arch: { value: THREE.Vector3 }): void {
  sh.uniforms.uNight = night;
  sh.uniforms.uArch = arch;
  sh.uniforms.uSeams = seams;
  sh.uniforms.uSeamY = seamY;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aLight;\nattribute float aMat;\nvarying float vLight;\nvarying float vMat;\nvarying vec3 vLocal;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight;\nvMat = aMat;\nvLocal = position;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform vec4 uSeams;\nuniform vec2 uSeamY;\nuniform vec3 uArch;\nvarying float vLight;\nvarying float vMat;\nvarying vec3 vLocal;')
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      // Joints de portes : fines lignes sombres sur la peinture des flancs.
      if (vMat < 0.5 && vLocal.y > uSeamY.x && vLocal.y < uSeamY.y && abs(vLocal.x) > 0.45) {
        vec4 dz = abs(vec4(vLocal.z) - uSeams);
        float line = 1.0 - smoothstep(0.004, 0.009, min(min(dz.x, dz.y), min(dz.z, dz.w)));
        diffuseColor.rgb *= 1.0 - 0.75 * line;
      }
      // Bord des passages de roue : liseré sombre (élargisseur) et ombre portée dans l'arche.
      if (vMat < 0.5 && uArch.z > 0.0 && abs(vLocal.x) > 0.4) {
        float da = min(length(vLocal.zy - vec2(uArch.x, uArch.z)), length(vLocal.zy - vec2(uArch.y, uArch.z))) - uArch.z;
        diffuseColor.rgb *= mix(0.07, 1.0, smoothstep(0.088, 0.105, da)); // 0.23.27 : passage de roue franc
      }`,
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor = vMat < 0.5 ? 0.32 : vMat < 1.5 ? 0.04 : vMat < 2.5 ? 0.92 : vMat < 3.5 ? 0.16 : 0.08;`,
    )
    .replace(
      '#include <metalnessmap_fragment>',
      `#include <metalnessmap_fragment>
      metalnessFactor = vMat < 0.5 ? 0.35 : vMat < 1.5 ? 0.0 : vMat < 2.5 ? 0.0 : vMat < 3.5 ? 1.0 : 0.1;`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      if (vLight > 1.5) totalEmissiveRadiance += vec3(1.4, 0.04, 0.02) * (0.15 + 1.6 * uNight);
      else if (vLight > 0.5) totalEmissiveRadiance += vec3(2.4, 2.25, 1.9) * uNight;`,
    );
  if (sh.fragmentShader.includes('#include <lights_physical_fragment>'))
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoat *= step(vMat, 0.5);
      #endif`,
    );
}

/**
 * Matériaux d'un modèle : peinture vernie (clearcoat, reflets du ciel) si `gloss`, sinon standard
 * (qualité basse). Les feux s'allument la nuit (`night` 0..1, partagé).
 */
export function vehicleMaterial(night: { value: number }, model: VehicleModel | null, gloss = true): THREE.MeshStandardMaterial {
  const seams = { value: new THREE.Vector4(99, 99, 99, 99) };
  if (model) model.seams.slice(0, 4).forEach((z, i) => seams.value.setComponent(i, z));
  const k0 = model?.keys[0];
  const seamY = { value: new THREE.Vector2(k0 ? k0[1] + 0.2 : 0, model ? Math.max(...model.keys.map((k) => k[2])) + (model.name === 'fourgon' || model.name === 'autocar' ? 1.2 : 0.4) : 0) };
  const mat = gloss
    ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1 })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.25, envMapIntensity: 0.9 });
  const arch = { value: new THREE.Vector3(model?.axles[0] ?? 0, model?.axles[1] ?? 0, model ? model.wheelR : 0) };
  mat.onBeforeCompile = (sh) => matShader(sh, night, seams, seamY, arch);
  mat.customProgramCacheKey = () => `vehicle2-${gloss ? 1 : 0}`;
  return mat;
}

/** Modèle tiré au sort selon les parts (`r` dans [0, 1[). `bus` : autocars permis. */
export function pickModel(r: number, bus = true): number {
  const tot = VEHICLES.reduce((s, m, k) => s + (bus || k !== 5 ? m.share : 0), 0);
  let acc = 0;
  for (let k = 0; k < VEHICLES.length; k++) {
    if (!bus && k === 5) continue;
    acc += VEHICLES[k].share / tot;
    if (r < acc) return k;
  }
  return 0;
}

/** Ombre de contact (0.23.94) : rectangle aux bords fondus, deux triangles par véhicule. */
export function contactShade(): { geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial } {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = Math.abs((i + 0.5) / n - 0.5) * 2, v = Math.abs((j + 0.5) / n - 0.5) * 2;
    const k = (t: number, from: number) => 1 - Math.min(1, Math.max(0, (t - from) / (1 - from)));
    const a = k(u, 0.55) * k(v, 0.7);
    data.fill(Math.round(255 * a * a * (3 - 2 * a)), (j * n + i) * 4, (j * n + i) * 4 + 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return {
    geo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    mat: new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: t, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
}

/** Place l'ombre de contact d'un modèle d'après la matrice du véhicule. */
export function shadeMatrix(out: THREE.Matrix4, md: { half: number; axles: readonly number[] }, car: THREE.Matrix4): THREE.Matrix4 {
  const lo = Math.min(...md.axles), hi = Math.max(...md.axles);
  out.makeScale(md.half * 2 + 0.45, 1, hi - lo + 2.3);
  out.setPosition(0, 0.012, (hi + lo) / 2);
  return out.premultiply(car);
}

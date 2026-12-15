// RiderBike — véhicules de la circulation (0.7.0) : six modèles par le code (citadine, berline,
// break, SUV, fourgon, autocar). Chaque caisse est un « loft » de sections transversales le long du
// véhicule (bas de caisse, ligne de ceinture, pavillon), ce qui donne capot, pare-brise incliné,
// montants, lunette et coffre ; passages de roue assombris, pare-chocs, calandre, rétroviseurs, feux.
// Les roues sont à part (InstancedMesh commun) pour pouvoir tourner. Les feux s'allument la nuit
// (attribut aLight : 1 avant, 2 arrière).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
}

const CAR_COLORS = [0xe9e9e9, 0x1b1d22, 0x8d9299, 0xb3122a, 0x1d3f8a, 0x4f5a63, 0xd8d2c4, 0x0f5c46, 0xc9c9c9, 0x6b1f2a, 0x2f6fa8, 0xc4661c];

export const VEHICLES: VehicleModel[] = [
  {
    // Citadine 5 portes (≈ 3,9 m) : capot court, hayon presque vertical.
    name: 'citadine', length: 3.9, half: 0.86, wheelR: 0.3, axles: [1.24, -1.24], track: 0.74,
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
    name: 'berline', length: 4.7, half: 0.9, wheelR: 0.33, axles: [1.45, -1.4], track: 0.78,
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
    name: 'break', length: 4.6, half: 0.9, wheelR: 0.33, axles: [1.4, -1.35], track: 0.78,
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
    name: 'suv', length: 4.5, half: 0.93, wheelR: 0.37, axles: [1.35, -1.32], track: 0.8,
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
    name: 'fourgon', length: 5.4, half: 1.0, wheelR: 0.35, axles: [1.9, -1.55], track: 0.86,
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
    name: 'autocar', length: 12, half: 1.27, wheelR: 0.5, axles: [3.6, -2.6], track: 1.05,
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

const GLASS: [number, number, number] = [0.045, 0.06, 0.075];
const TRIM: [number, number, number] = [0.06, 0.06, 0.065];
const WHITE: [number, number, number] = [1, 1, 1];

class Builder {
  pos: number[] = [];
  col: number[] = [];
  light: number[] = [];
  tri(a: number[], b: number[], c: number[], rgb: readonly number[], l = 0): void {
    this.pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) {
      this.col.push(rgb[0], rgb[1], rgb[2]);
      this.light.push(l);
    }
  }
  quad(a: number[], b: number[], c: number[], d: number[], rgb: readonly number[], l = 0): void {
    this.tri(a, b, c, rgb, l);
    this.tri(a, c, d, rgb, l);
  }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rgb: readonly number[], l = 0): void {
    const g = new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz).toNonIndexed();
    const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k += 3) {
      this.tri([p.getX(k), p.getY(k), p.getZ(k)], [p.getX(k + 1), p.getY(k + 1), p.getZ(k + 1)], [p.getX(k + 2), p.getY(k + 2), p.getZ(k + 2)], rgb, l);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aLight', new THREE.Float32BufferAttribute(this.light, 1));
    g.computeVertexNormals();
    return g;
  }
}

/** Interpolation linéaire des sections clés (z décroissant). */
function keyAt(keys: Key[], z: number): Key {
  for (let k = 0; k < keys.length - 1; k++) {
    const a = keys[k];
    const b = keys[k + 1];
    if (z <= a[0] && z >= b[0]) {
      const t = (a[0] - z) / Math.max(1e-6, a[0] - b[0]);
      return a.map((v, i) => v + (b[i] - v) * t) as Key;
    }
  }
  return z > keys[0][0] ? keys[0] : keys[keys.length - 1];
}

/** Types des segments de l'anneau (de gauche à droite). */
const SIDE_ROWS = 6;
type Seg = 'under' | 'side' | 'glass' | 'edge' | 'roof';
const SEGS: Seg[] = (() => {
  const half: Seg[] = ['under', ...Array<Seg>(SIDE_ROWS).fill('side'), 'glass', 'edge'];
  return [...half, 'roof', ...[...half].reverse()];
})();

/** Anneau de section : de gauche (bas) à droite (bas) en passant par le pavillon ; flancs galbés. */
function ring(k: Key): number[][] {
  const [z, yb, ybelt, ytop0, wb, wbelt, wtop0] = k;
  const cabin = ytop0 - ybelt > 0.06;
  const ytop = cabin ? ytop0 : ybelt + 0.02;
  const wtop = cabin ? wtop0 : wbelt * 0.97;
  const round = cabin ? 0.05 : 0.01;
  const left: number[][] = [[-wb * 0.9, yb]];
  for (let r = 0; r <= SIDE_ROWS; r++) {
    const t = r / SIDE_ROWS;
    const y = yb + 0.1 + (ybelt - yb - 0.1) * t;
    const w = wb + (wbelt - wb) * t + 0.025 * Math.sin(Math.PI * t) * Math.min(1, wb);
    left.push([-w, y]);
  }
  left.push([-wtop, ytop - round], [-wtop * 0.86, ytop]);
  const right = [...left].reverse().map(([x, y]) => [-x, y]);
  return [...left, ...right].map(([x, y]) => [x, y, z]);
}

function buildBody(m: VehicleModel): THREE.BufferGeometry {
  const b = new Builder();
  const z0 = m.keys[0][0];
  const z1 = m.keys[m.keys.length - 1][0];
  const zs: number[] = [];
  for (let z = z0; z > z1; z -= m.step) zs.push(z);
  for (const k of m.keys) zs.push(k[0]);
  zs.sort((a, c) => c - a);
  const uniq = zs.filter((z, i) => i === 0 || Math.abs(z - zs[i - 1]) > 1e-4);
  const rings = uniq.map((z) => ring(keyAt(m.keys, z)));
  const inPillar = (z: number) => m.pillars.some(([a, c]) => z >= a && z <= c);
  const nearWheel = (y: number, z: number) => m.axles.some((az) => Math.hypot(z - az, y - m.wheelR) < m.wheelR + 0.07);
  const stripe = m.stripe;
  for (let s = 0; s < rings.length - 1; s++) {
    const A = rings[s];
    const B = rings[s + 1];
    const zm = (A[0][2] + B[0][2]) / 2;
    for (let j = 0; j < A.length - 1; j++) {
      const a = A[j], c = A[j + 1], d = B[j + 1], e = B[j];
      const ym = (a[1] + c[1] + d[1] + e[1]) / 4;
      let rgb: readonly number[] = WHITE;
      const BODY: readonly number[] = stripe ? [0.93, 0.93, 0.92] : WHITE;
      const seg = SEGS[j];
      if (seg === 'under') rgb = TRIM;
      else if (seg === 'side') {
        if (nearWheel(ym, zm)) continue; // passage de roue ouvert : la roue se voit
        else if (m.name === 'suv' && ym < 0.52) rgb = TRIM;
        else if (stripe && ym > stripe[0] && ym < stripe[1]) rgb = WHITE;
        else rgb = BODY;
      } else if (seg === 'glass') {
        // Vitre latérale (sauf montants) ; pas de vitre quand il n'y a pas d'habitacle.
        const h = Math.abs(c[1] - a[1]) + Math.abs(d[1] - e[1]);
        rgb = h > 0.12 && !inPillar(zm) ? GLASS : BODY;
      } else if (seg === 'roof') {
        // Pavillon : pare-brise / lunette là où il est très incliné.
        const slope = Math.abs(a[1] - e[1]) / Math.max(1e-3, Math.abs(a[2] - e[2]));
        rgb = slope > 0.45 && ym > 0.95 ? GLASS : BODY;
      } else rgb = BODY;
      b.quad(a, c, d, e, rgb);
    }
  }
  // Faces avant et arrière (éventail depuis le centre), calandre sombre à l'avant.
  const cap = (R: number[][], front: boolean) => {
    const cx = 0;
    const cy = R.reduce((s, p) => s + p[1], 0) / R.length;
    const z = R[0][2];
    for (let j = 0; j < R.length; j++) {
      const p = R[j];
      const q = R[(j + 1) % R.length];
      const rgb = stripe ? (front ? GLASS : [0.93, 0.93, 0.92]) : WHITE;
      if (front) b.tri([cx, cy, z], q, p, rgb);
      else b.tri([cx, cy, z], p, q, rgb);
    }
  };
  cap(rings[0], true);
  cap(rings[rings.length - 1], false);
  const front = keyAt(m.keys, z0);
  const back = keyAt(m.keys, z1);
  const zf = z0 + 0.012;
  const zb = z1 - 0.012;
  const big = m.name === 'autocar';
  // Pare-chocs.
  b.box(0, front[1] + 0.12, z0 - 0.02, front[4] * 2 + 0.04, 0.2, 0.12, TRIM);
  b.box(0, back[1] + 0.12, z1 + 0.02, back[4] * 2 + 0.04, 0.2, 0.12, TRIM);
  // Calandre et plaques.
  const fy = (front[1] + front[2]) / 2;
  b.box(0, fy + 0.02, zf, Math.min(0.9, front[5] * 1.1), 0.16, 0.02, [0.03, 0.03, 0.035]);
  b.box(0, front[1] + 0.12, zf + 0.06, 0.52, 0.11, 0.01, [0.92, 0.92, 0.9]);
  b.box(0, back[1] + 0.3, zb - 0.01, 0.52, 0.11, 0.01, [0.92, 0.92, 0.9]);
  // Feux.
  for (const sx of [-1, 1]) {
    const hy = big ? 0.75 : fy + 0.1;
    b.box(sx * (front[5] - (big ? 0.25 : 0.2)), hy, zf, big ? 0.3 : 0.26, big ? 0.14 : 0.1, 0.03, [0.95, 0.95, 0.92], 1);
    const ty = big ? 1.0 : (back[1] + back[2]) / 2 + 0.12;
    b.box(sx * (back[5] - 0.14), ty, zb, 0.2, big ? 0.36 : 0.12, 0.03, [0.55, 0.03, 0.03], 2);
  }
  // Rétroviseurs.
  const mz = m.pillars[0][1] - 0.02;
  const mk = keyAt(m.keys, mz);
  for (const sx of [-1, 1]) b.box(sx * (mk[5] + 0.1), mk[2] + 0.06, mz, 0.16, 0.11, 0.08, big ? TRIM : WHITE);
  if (big) {
    // Pare-brise de l'autocar : la face avant au-dessus de la calandre est vitrée.
    b.box(0, 2.0, zf + 0.005, front[5] * 1.9, 1.7, 0.02, GLASS);
    b.box(0, 3.27, -0.2, 2.2, 0.12, 4.5, [0.8, 0.8, 0.8]); // climatisation
  }
  return b.geometry();
}

/** Roue (pneu, flanc, jante à branches pour voir la rotation), rayon 1, largeur 1, axe x. */
export function wheelGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const N = 20;
  const tyre = [0.03, 0.03, 0.033];
  const rim = [0.62, 0.63, 0.66];
  const hub = [0.22, 0.22, 0.24];
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2;
    const a1 = ((k + 1) / N) * Math.PI * 2;
    const P = (r: number, a: number, x: number) => [x, Math.sin(a) * r, Math.cos(a) * r];
    // Bande de roulement.
    b.quad(P(1, a0, -0.5), P(1, a1, -0.5), P(1, a1, 0.5), P(1, a0, 0.5), tyre);
    for (const sx of [-1, 1]) {
      const x = sx * 0.5;
      const flip = sx > 0;
      const ring = (r0: number, r1: number, rgb: readonly number[], xx = x) => {
        const p = [P(r0, a0, xx), P(r1, a0, xx), P(r1, a1, xx), P(r0, a1, xx)];
        if (flip) b.quad(p[0], p[3], p[2], p[1], rgb);
        else b.quad(p[0], p[1], p[2], p[3], rgb);
      };
      ring(0.66, 1, tyre);
      // Jante : branches (5) claires, creux sombres.
      const spoke = k % 4 === 0;
      ring(0.2, 0.66, spoke ? rim : [0.08, 0.08, 0.09], x * 0.86);
      ring(0, 0.2, hub, x * 0.8);
    }
  }
  return b.geometry();
}

let cache: THREE.BufferGeometry[] | null = null;
export function vehicleGeometries(): THREE.BufferGeometry[] {
  return (cache ??= VEHICLES.map(buildBody));
}

/** Matériau peinture (vernis) avec feux allumés la nuit (`uNight` 0..1). */
export function vehicleMaterial(): { mat: THREE.MeshStandardMaterial; night: { value: number } } {
  const night = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.25, envMapIntensity: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLight;\nvarying float vLight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vLight;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vLight > 1.5) totalEmissiveRadiance += vec3(1.4, 0.04, 0.02) * (0.15 + 1.6 * uNight);
        else if (vLight > 0.5) totalEmissiveRadiance += vec3(2.4, 2.25, 1.9) * uNight;`,
      );
  };
  mat.customProgramCacheKey = () => 'vehicle1';
  return { mat, night };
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

/** Fusion utilitaire (non utilisée en jeu) : un véhicule complet, roues comprises, pour l'aperçu. */
export function vehiclePreview(k: number): THREE.BufferGeometry {
  const m = VEHICLES[k];
  const parts = [vehicleGeometries()[k].clone()];
  for (const az of m.axles) for (const sx of [-1, 1]) {
    const w = wheelGeometry().scale(0.22 / 1, m.wheelR, m.wheelR).translate(sx * m.track, m.wheelR, az);
    parts.push(w);
  }
  return mergeGeometries(parts)!;
}

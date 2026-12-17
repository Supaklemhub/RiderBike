// RiderBike — rues voisines d'un parcours réel (0.8.46) : chaussées BD TOPO posées sur le sol.
// Sans elles, un lotissement n'avait ni carrefours ni rues : rien de reconnaissable.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Street } from './course';
import type { PbrSet } from './pbr';

/** Pas d'échantillonnage le long d'une rue (m) : la chaussée suit le sol dessiné. */
const STEP = 2;
/** Taille des cases (m) : un maillage par case, écarté par la caméra hors du champ. */
const CELL = 400;
const TEX_M = 5; // m par répétition de la texture

/** Points d'une rue tous les STEP m au plus (x, z à la suite). */
export function densifyStreet(pts: Float32Array, step = STEP): number[] {
  const out: number[] = [pts[0], pts[1]];
  for (let k = 2; k + 1 < pts.length; k += 2) {
    const ax = pts[k - 2], az = pts[k - 1], bx = pts[k], bz = pts[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let t = 1; t <= n; t++) out.push(ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n);
  }
  return out;
}

/** Cases de 2 m couvertes par les rues (pour ne rien planter dessus). */
export class StreetMask {
  private cells = new Set<number>();
  private static key(i: number, j: number): number {
    return (i + 20000) * 40000 + (j + 20000);
  }
  add(x: number, z: number, r: number): void {
    const i0 = Math.floor((x - r) / 2), i1 = Math.floor((x + r) / 2);
    const j0 = Math.floor((z - r) / 2), j1 = Math.floor((z + r) / 2);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this.cells.add(StreetMask.key(i, j));
  }
  has(x: number, z: number): boolean {
    return this.cells.has(StreetMask.key(Math.floor(x / 2), Math.floor(z / 2)));
  }
  get size(): number {
    return this.cells.size;
  }
}

/** Cases occupées par les rues (largeur + 0,6 m de chaque côté). */
export function streetMask(streets: Street[]): StreetMask {
  const mask = new StreetMask();
  for (const s of streets) {
    const p = densifyStreet(s.pts);
    for (let k = 0; k < p.length; k += 2) mask.add(p[k], p[k + 1], s.w / 2 + 0.6);
  }
  return mask;
}

export interface StreetCtx {
  /** Sol tel qu'il est dessiné. */
  ground: (x: number, z: number) => number;
  /** Distance à l'axe du parcours et hauteur de sa chaussée au point le plus proche. */
  course: (x: number, z: number) => { d: number; y: number; half: number };
  sets: { asphalte?: PbrSet; gravillon?: PbrSet } | null;
}

function material(kind: number, set: PbrSet | undefined): THREE.Material {
  const base = kind === 0 ? new THREE.Color(0x5f5d5a) : new THREE.Color(0x8c7d66);
  if (!set) return new THREE.MeshLambertMaterial({ color: base.clone().multiplyScalar(0.8) });
  const m = new THREE.MeshStandardMaterial({ map: set.c, normalMap: set.n, roughnessMap: set.r, roughness: 1, metalness: 0 });
  // Teinte voulue : la texture est divisée par sa couleur moyenne (même principe que la route).
  const lin = base.clone();
  m.color.setRGB(lin.r / set.mean.x * 0.5, lin.g / set.mean.y * 0.5, lin.b / set.mean.z * 0.5);
  m.normalScale.set(0.6, 0.6);
  return m;
}

/**
 * Chaussées des rues voisines : rubans de la largeur BD TOPO, posés 5 cm au-dessus du sol dessiné ;
 * près du parcours, raccordés à sa chaussée (passent dessous, sans tomber dans le fossé).
 */
export function buildStreets(streets: Street[], ctx: StreetCtx): THREE.Mesh[] {
  const mats = [material(0, ctx.sets?.asphalte), material(1, ctx.sets?.gravillon)];
  const cells = new Map<string, { kind: number; pos: number[]; uv: number[]; idx: number[] }>();
  for (const s of streets) {
    const p = densifyStreet(s.pts);
    const n = p.length / 2;
    if (n < 2) continue;
    const hw = s.w / 2;
    // Une rue entière va dans la case de son premier point (les rues sont courtes).
    const key = `${s.kind}:${Math.floor(p[0] / CELL)}:${Math.floor(p[1] / CELL)}`;
    let g = cells.get(key);
    if (!g) cells.set(key, (g = { kind: s.kind, pos: [], uv: [], idx: [] }));
    const base = g.pos.length / 3;
    for (let k = 0; k < n; k++) {
      const x = p[k * 2], z = p[k * 2 + 1];
      const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
      let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
      const L = Math.hypot(dx, dz) || 1;
      dx /= L;
      dz /= L;
      for (const side of [-1, 1]) {
        const vx = x - dz * hw * side;
        const vz = z + dx * hw * side;
        let y = ctx.ground(vx, vz) + 0.05;
        const cr = ctx.course(vx, vz);
        if (cr.d < 14) {
          // Sous la chaussée du parcours, puis rampe jusqu'au sol à 14 m (le fossé est enjambé).
          const under = cr.y - 0.09;
          const t = Math.min(1, Math.max(0, (cr.d - cr.half) / (14 - cr.half)));
          const ramp = under + (Math.max(y, ctx.ground(vx, vz) + 0.05) - under) * t * t * (3 - 2 * t);
          y = cr.d <= cr.half ? under : Math.max(y, ramp);
        }
        g.pos.push(vx, y - s.kind * 0.02, vz);
        g.uv.push(vx / TEX_M, vz / TEX_M);
      }
      if (k > 0) {
        const v = base + k * 2;
        g.idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
  }
  const meshes: THREE.Mesh[] = [];
  for (const g of cells.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    geo.setIndex(g.idx);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mats[g.kind]);
    m.name = 'rues';
    m.receiveShadow = true;
    meshes.push(m);
  }
  return meshes;
}

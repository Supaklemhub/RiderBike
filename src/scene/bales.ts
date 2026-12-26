// RiderBike — balles rondes dans les champs moissonnés (0.22.44) : l'été, balles de paille dorée
// alignées dans les parcelles que la photo aérienne montre moissonnées (teinte paille ou terre) ;
// l'automne, balles enrubannées (plastique blanc, vert ou noir) ; rien l'hiver ni au printemps.
// Un InstancedMesh par case de 400 m (masqué au loin par World.nearMeshes).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mulberry32 } from './noise';
import type { Season } from './season';

export interface BaleCtx {
  /** Points du tracé (x, z) et pas (m). */
  xs: Float32Array | number[];
  zs: Float32Array | number[];
  ds: number;
  ground: (x: number, z: number) => number;
  /** Champ ouvert, assez loin de la route et des bourgs. */
  field: (x: number, z: number) => boolean;
  /** Couleur brute de la photo aérienne (0–1), ou null sans photo. */
  photo: (x: number, z: number) => [number, number, number] | null;
  density: number;
}

export interface BaleSet {
  meshes: THREE.InstancedMesh[];
  setSeason(s: Season): void;
}

/** Vrai si la photo montre un champ moissonné ou nu (paille, terre) plutôt qu'un pré vert. */
export function harvested(r: number, g: number, b: number): boolean {
  const l = (r + g + b) / 3;
  return l > 0.3 && g < r * 1.04 && b < g * 0.95;
}

function baleGeometry(): THREE.BufferGeometry {
  // Cylindre couché (axe x), 1,5 m de diamètre, 1,2 m de large ; faces plus sombres (spirale).
  const g = new THREE.CylinderGeometry(0.75, 0.75, 1.2, 14, 1).rotateZ(Math.PI / 2);
  g.translate(0, 0.72, 0);
  const n = g.getAttribute('normal');
  const col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const side = Math.abs(n.getX(i)) > 0.9;
    const k = side ? 0.78 : 1;
    col.set([k, k, k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

export function buildBales(ctx: BaleCtx): BaleSet | null {
  const rnd = mulberry32(911);
  const cells = new Map<string, THREE.Matrix4[]>();
  const seeds = new Map<string, number[]>();
  const n = ctx.xs.length;
  const every = Math.max(1, Math.round(70 / ctx.ds));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  let total = 0;
  const cap = Math.round(1400 * ctx.density);
  for (let i = 0; i < n && total < cap; i += every) {
    for (const sg of [-1, 1]) {
      if (rnd() > 0.32) continue;
      const k = Math.min(n - 1, i + 1);
      let dx = ctx.xs[k] - ctx.xs[i], dz = ctx.zs[k] - ctx.zs[i];
      const L = Math.hypot(dx, dz) || 1;
      dx /= L;
      dz /= L;
      const off = 45 + rnd() * 170;
      const cx = ctx.xs[i] - dz * off * sg, cz = ctx.zs[i] + dx * off * sg;
      // Parcelle franche : le centre et 8 points à 30 et 60 m sont des champs moissonnés
      // (sinon pelouses et jardins jaunis des bourgs passaient pour des champs).
      let ok = true;
      for (let t = 0; t < 9 && ok; t++) {
        const a = t * 2.4, rr = t === 0 ? 0 : t % 2 ? 30 : 60;
        const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        const ph = ctx.field(x, z) ? ctx.photo(x, z) : null;
        ok = !!ph && harvested(ph[0], ph[1], ph[2]);
      }
      if (!ok) continue;
      // Une parcelle : rangée(s) de balles le long d'une direction tirée, tous les 18–30 m.
      const ang = rnd() * Math.PI;
      const ux = Math.cos(ang), uz = Math.sin(ang);
      const rows = rnd() < 0.5 ? 1 : 2;
      const count = 3 + Math.floor(rnd() * 7);
      const gap = 18 + rnd() * 12;
      for (let r = 0; r < rows; r++) {
        for (let j = 0; j < count; j++) {
          const t = (j - count / 2) * gap + (rnd() - 0.5) * 4;
          const x = cx + ux * t - uz * r * 26, z = cz + uz * t + ux * r * 26;
          if (!ctx.field(x, z)) continue;
          // Parfois deux balles côte à côte (déposées par paires).
          const pair = rnd() < 0.25 ? 2 : 1;
          for (let e = 0; e < pair; e++) {
            const xx = x + ux * e * 1.7, zz = z + uz * e * 1.7;
            p.set(xx, ctx.ground(xx, zz) - 0.06, zz);
            q.setFromAxisAngle(Y, ang + (rnd() - 0.5) * 0.5 + (rnd() < 0.3 ? Math.PI / 2 : 0));
            const s = 0.94 + rnd() * 0.12;
            one.set(s, s, s);
            m.compose(p, q, one);
            const key = `${Math.floor(xx / 400)},${Math.floor(zz / 400)}`;
            if (!cells.has(key)) {
              cells.set(key, []);
              seeds.set(key, []);
            }
            cells.get(key)!.push(m.clone());
            seeds.get(key)!.push(rnd());
            total++;
          }
        }
      }
    }
  }
  if (!total) return null;
  const geo = baleGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const meshes: THREE.InstancedMesh[] = [];
  const tints: number[][] = [];
  for (const [key, list] of cells) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.computeBoundingSphere();
    im.name = 'balles';
    im.castShadow = true;
    im.receiveShadow = true;
    im.userData.far = 520;
    meshes.push(im);
    tints.push(seeds.get(key)!);
  }
  const c = new THREE.Color();
  return {
    meshes,
    setSeason(s: Season) {
      const on = s === 'ete' || s === 'automne';
      meshes.forEach((im, k) => {
        // Le nombre d'instances (et non `visible`, que World.nearMeshes règle selon la distance).
        im.count = on ? tints[k].length : 0;
        if (!on) return;
        tints[k].forEach((r, i) => {
          if (s === "ete") c.setRGB(0.5 + r * 0.1, 0.38 + r * 0.06, 0.15 + r * 0.04);
          else if (r < 0.55) c.setRGB(0.82, 0.83, 0.82);
          else if (r < 0.8) c.setRGB(0.16, 0.3, 0.16);
          else c.setRGB(0.06, 0.06, 0.065);
          im.setColorAt(i, c);
        });
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      });
    },
  };
}

// RiderBike — bateaux amarrés sur la Garonne : pontons, passerelles, navettes, bateaux de promenade,
// péniches et petits voiliers, fusionnés en un seul maillage (quelques centaines de triangles par poste).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QuayRow } from './quay';

function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}

const box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number) => paint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex);

/** Coque vue de dessus (étrave en +z), de y0 à y1. */
function hull(w: number, l: number, y0: number, y1: number, hex: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w * 0.42, -l / 2);
  s.lineTo(w * 0.42, -l / 2);
  s.lineTo(w / 2, -l * 0.3);
  s.lineTo(w / 2, l * 0.22);
  s.quadraticCurveTo(w * 0.42, l * 0.4, 0, l / 2);
  s.quadraticCurveTo(-w * 0.42, l * 0.4, -w / 2, l * 0.22);
  s.lineTo(-w / 2, -l * 0.3);
  s.lineTo(-w * 0.42, -l / 2);
  // Forme dans le plan (x, -z) puis couchée : +y de la forme devient +z après rotation de +90°.
  return paint(new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 4 }).rotateX(Math.PI / 2).translate(0, y1, 0), hex);
}

/** Les quatre silhouettes, flottaison à y = 0, longueur le long de z. */
export function boatGeometry(kind: number): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  if (kind === 0) {
    // Bateau de promenade : coque blanche à liston bleu, salon vitré, pont supérieur et timonerie.
    P.push(hull(7, 32, -0.4, 1.3, 0xf2f2ee), hull(7.1, 32.2, 0.55, 0.85, 0x1f4a7a));
    P.push(box(5.8, 1.7, 21, 0, 2.15, -1.5, 0x27343f), box(6, 0.25, 22, 0, 3.1, -1.5, 0xf4f4f0));
    for (let z = -11.5; z <= 8.5; z += 2.5) P.push(box(5.9, 1.7, 0.18, 0, 2.15, z, 0xf2f2ee));
    P.push(box(3.2, 1.6, 4, 0, 4, 5, 0xf4f4f0), box(3.3, 0.6, 3, 0, 4.2, 5.6, 0x27343f));
    for (const x of [-2.95, 2.95]) P.push(box(0.08, 0.08, 17, x, 4.1, -4.5, 0xc9ccd0));
  } else if (kind === 1) {
    // Navette fluviale.
    P.push(hull(5.4, 19, -0.3, 1, 0x1d7a86), hull(5.45, 19.1, 0.75, 1.05, 0xf2f2ee));
    P.push(box(4.4, 1.6, 11, 0, 1.85, -1, 0x2a3742), box(4.7, 0.22, 12, 0, 2.75, -1, 0xf4f4f0));
    for (let z = -5.5; z <= 3.5; z += 1.8) P.push(box(4.5, 1.6, 0.14, 0, 1.85, z, 0xf2f2ee));
  } else if (kind === 2) {
    // Péniche : coque sombre, liston rouge, roof de bois et timonerie à l'arrière.
    P.push(hull(5.6, 30, -0.4, 1.1, 0x23272c), hull(5.7, 30.1, 0.95, 1.15, 0x8a2f26));
    P.push(box(4.4, 0.9, 15, 0, 1.6, 1.5, 0x7a5636), box(4.6, 0.15, 15.3, 0, 2.1, 1.5, 0x5a3f28));
    P.push(box(3.6, 2, 4.2, 0, 2.15, -10, 0xe9e2cf), box(3.7, 0.6, 3.6, 0, 2.6, -10, 0x27343f), box(4, 0.18, 4.8, 0, 3.25, -10, 0x6d2b22));
  } else {
    // Petit voilier : coque claire, rouf, mât et bôme.
    P.push(hull(2.6, 8.5, -0.2, 0.75, 0xeef0ec), hull(2.65, 8.55, 0.45, 0.6, 0x2b4f74));
    P.push(box(1.5, 0.45, 3, 0, 1, -0.4, 0xd9dcd6), box(0.12, 9.5, 0.12, 0, 5.4, 0.5, 0xc4c7ca), box(0.1, 0.1, 3.6, 0, 1.9, -1.3, 0xc4c7ca), box(0.28, 0.28, 3.4, 0, 2.08, -1.3, 0x3a5d86));
  }
  return mergeGeometries(P)!;
}

/** Un poste tous les ~90 m le long des quais : ponton flottant, passerelle et un bateau (ou des voiliers). */
export function buildBoats(quays: QuayRow[][], free: (x: number, z: number, wl: number) => boolean): THREE.Mesh | null {
  const P: THREE.BufferGeometry[] = [];
  const kinds = [0, 1, 2, 3, 1, 3, 2].map(boatGeometry);
  const order = [0, 1, 2, 3, 4, 5, 6];
  let n = 0;
  for (const side of quays) {
    let last = -1e9;
    for (let k = 2; k < side.length - 2; k++) {
      const r = side[k];
      if (r.s - last < 90) continue;
      const tx = -r.oz, tz = r.ox;
      const at = (d: number, along = 0): [number, number] => [r.x + r.ox * d + tx * along, r.z + r.oz * d + tz * along];
      // Eau libre sur toute la place d'amarrage (les deux extrémités et le large).
      if (![-18, 0, 18].every((a) => [6, 14].every((d) => free(...at(r.w + d, a), r.wl)))) continue;
      last = r.s;
      const i = order[n++ % order.length];
      const yaw = Math.atan2(tx, tz);
      const put = (g: THREE.BufferGeometry, d: number, y: number, along = 0) => {
        const [x, z] = at(d, along);
        P.push(g.rotateY(yaw).translate(x, y, z));
      };
      put(box(3.6, 0.7, 20, 0, 0, 0, 0x8c8578), r.w + 3, r.wl + 0.25);
      for (const a of [-9, 9]) put(box(0.35, 3, 0.35, 0, 0, 0, 0x3b3f44), r.w + 4.6, r.wl + 1.2, a);
      // Passerelle inclinée du haut du quai au ponton.
      const h = Math.max(0.5, r.y - (r.wl + 0.6));
      // Boîte dont x pointe vers la terre après rotation de `yaw` : inclinée autour de z.
      const ramp = new THREE.BoxGeometry(Math.hypot(3.6, h), 0.18, 1.5).rotateZ(Math.atan2(h, 3.6));
      put(paint(ramp, 0x55595e), r.w + 0.6, r.wl + 0.6 + h / 2, -6);
      if (i === 3 || i === 5) for (const a of [-7, 0, 7]) put(kinds[3].clone(), r.w + 6.4, r.wl, a);
      else put(kinds[i].clone(), r.w + (i === 1 || i === 4 ? 7.8 : 8.6), r.wl);
    }
  }
  if (!P.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(P)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'bateaux';
  mesh.geometry.computeBoundingSphere();
  return mesh;
}

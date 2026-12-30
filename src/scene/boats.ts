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
  if (kind === 4) {
    // Trois-mâts : coque blanche, pont de bois, vergues, beaupré et étais.
    P.push(hull(8, 42, -0.5, 2.6, 0xf1efe8), hull(8.1, 42.2, 1.5, 1.68, 0x2b2f35), hull(7.4, 40, 2.6, 2.75, 0x8a6238));
    for (const x of [-3.7, 3.7]) P.push(box(0.1, 0.1, 34, x, 3.7, -2, 0x6d4c2c));
    P.push(box(4.5, 1.4, 6, 0, 3.4, -13, 0x6d4c2c), box(3, 1, 4, 0, 3.2, 3, 0x6d4c2c));
    for (const [z, h] of [[12, 27], [0, 31], [-10.5, 24]] as const) {
      P.push(paint(new THREE.CylinderGeometry(0.14, 0.32, h, 6).translate(0, 2.7 + h / 2, z), 0xb8893f));
      for (const [f, w] of [[0.4, 13], [0.6, 10], [0.79, 7]] as const) {
        P.push(box(w, 0.22, 0.22, 0, 2.7 + h * f, z, 0xb8893f), box(w * 0.7, 0.4, 0.4, 0, 2.7 + h * f - 0.35, z, 0xe8e2d0));
      }
      // Étais vers l'avant et l'arrière.
      for (const dz of [-9, 9]) {
        const len = Math.hypot(h * 0.95, dz);
        P.push(paint(new THREE.BoxGeometry(0.05, len, 0.05).rotateX(-Math.atan2(dz, h * 0.95)).translate(0, 2.7 + (h * 0.95) / 2, z + dz / 2), 0x3a3b3d));
      }
    }
    P.push(paint(new THREE.CylinderGeometry(0.1, 0.22, 13, 6).rotateX(1.25).translate(0, 4.6, 24.5), 0xb8893f));
  } else if (kind === 0) {
    // Bateau de croisière : coque blanche, long pont vitré vert d'eau, timonerie et pont-soleil.
    P.push(hull(8, 38, -0.4, 1.6, 0xf6f6f3), hull(8.08, 38.2, 0.7, 0.88, 0x20242a));
    P.push(box(7, 2.1, 25, 0, 2.65, -2, 0x2f6f68), box(7.3, 0.35, 27, 0, 3.87, -1.5, 0xf6f6f3), box(7.2, 0.3, 26, 0, 1.75, -2, 0xf6f6f3));
    for (let z = -13; z <= 9; z += 3.1) P.push(box(7.08, 2.1, 0.12, 0, 2.65, z, 0xdfe2e0));
    P.push(paint(new THREE.BoxGeometry(6.6, 2.4, 2.4).rotateX(-0.55).translate(0, 2.55, 11), 0x2a4a52));
    P.push(box(4, 1.5, 4.5, 0, 4.8, 6, 0xf6f6f3), box(4.1, 0.75, 3.6, 0, 4.95, 6.6, 0x22303a), box(4.4, 0.15, 5, 0, 5.62, 6, 0xf6f6f3));
    for (const x of [-3.55, 3.55]) {
      P.push(box(0.06, 0.06, 20, x, 5.05, -5, 0xc9ccd0));
      for (let z = -15; z <= 5; z += 2) P.push(box(0.06, 1, 0.06, x, 4.55, z, 0xc9ccd0));
    }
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
export function buildBoats(quays: QuayRow[][], free: (x: number, z: number, wl: number) => boolean, shipAt?: readonly [number, number]): THREE.Mesh | null {
  const P: THREE.BufferGeometry[] = [];
  const kinds = [0, 1, 2, 3, 1, 3, 2, 4].map(boatGeometry);
  let ship = false;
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
      const tall: boolean = !ship && !!shipAt && Math.hypot(r.x - shipAt[0], r.z - shipAt[1]) < 260;
      if (![-22, 0, 22].every((a) => [6, 14].every((d) => free(...at(r.w + d, a), r.wl)))) continue;
      last = r.s;
      const i = tall ? 7 : order[n++ % order.length];
      ship ||= tall;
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
      else put(kinds[i].clone(), r.w + (i === 1 || i === 4 ? 7.8 : 9.2), r.wl);
    }
  }
  if (!P.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(P)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'bateaux';
  mesh.geometry.computeBoundingSphere();
  return mesh;
}

/** Passant (~150 triangles), tiré de `k` : haut, jambes écartées en plein pas, peau et cheveux. */
export function walkerGeometry(k: number): THREE.BufferGeometry {
  const tops = [0x22262c, 0xc9b48f, 0x2e4d7a, 0x8d2f2a, 0xd9d9d4, 0x3f6b4a, 0x55585f];
  const hs = (n: number) => { const v = Math.sin(n * 91.7) * 43758.5453; return v - Math.floor(v); };
  const top = tops[Math.floor(hs(k) * tops.length)], legs = hs(k + 1) < 0.5 ? 0x23262b : 0x4a5262;
  const step = 0.25 + 0.2 * hs(k + 2);
  const leg = (s: number) => paint(new THREE.BoxGeometry(0.14, 0.86, 0.17).translate(0, -0.43, 0).rotateX(s * step).translate(s * 0.1, 0.87, 0), legs);
  // Bras balancés à l'opposé des jambes (sans eux, les passants faisaient des quilles).
  const arm = (s: number) => paint(new THREE.BoxGeometry(0.09, 0.6, 0.1).translate(0, -0.3, 0).rotateX(-s * step * 0.8).translate(s * 0.25, 1.46, 0), top);
  return mergeGeometries([
    leg(1), leg(-1), arm(1), arm(-1),
    paint(new THREE.CylinderGeometry(0.2, 0.16, 0.66, 6).scale(1, 1, 0.7).translate(0, 1.18, 0), top),
    paint(new THREE.IcosahedronGeometry(0.13, 1).translate(0, 1.66, 0), hs(k + 3) < 0.7 ? 0xc9996f : 0x8a5a3a),
    paint(new THREE.IcosahedronGeometry(0.14, 0).scale(1, 0.6, 1).translate(0, 1.76, -0.02), hs(k + 4) < 0.6 ? 0x2a1d14 : 0x8c6a3c),
  ])!;
}

/** Promenade des quais : lampadaires à lanterne cylindrique blanche au bord de l'eau et passants, par cases de 400 m. */
export function buildPromenade(quays: QuayRow[][], ground: (x: number, z: number) => number): THREE.Mesh[] {
  const cells = new Map<string, THREE.BufferGeometry[]>();
  const post = mergeGeometries([
    paint(new THREE.CylinderGeometry(0.07, 0.1, 5.6, 5).translate(0, 2.8, 0), 0x2b2d30),
    paint(new THREE.CylinderGeometry(0.36, 0.36, 1.1, 8).translate(0, 4.6, 0), 0xf2f1ea),
    paint(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 8).translate(0, 5.18, 0), 0x55585c),
  ])!;
  const hs = (n: number) => { const v = Math.sin(n * 91.7) * 43758.5453; return v - Math.floor(v); };
  const walker = walkerGeometry;
  let k = 0;
  for (const side of quays) {
    let lamp = -1e9, man = -1e9;
    for (const r of side) {
      if (r.w - r.a < 14) continue;
      const put = (g: THREE.BufferGeometry, d: number, yaw: number) => {
        const x = r.x + r.ox * d, z = r.z + r.oz * d;
        const key = `${Math.floor(x / 400)},${Math.floor(z / 400)}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key)!.push(g.rotateY(yaw).translate(x, Math.max(r.y, ground(x, z)), z));
      };
      if (r.s - lamp >= 24) { lamp = r.s; put(post.clone(), r.w - 1.8, 0); }
      if (r.s - man >= 9) {
        man = r.s;
        for (let j = hs(++k) < 0.35 ? 1 : 0; j >= 0; j--) {
          k++;
          put(walker(k * 7), r.w - 3.2 - 4 * hs(k + 5) + j * 0.55, Math.atan2(-r.oz, r.ox) + (hs(k + 6) < 0.5 ? Math.PI : 0));
        }
      }
    }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return [...cells.values()].map((list) => {
    const mesh = new THREE.Mesh(mergeGeometries(list)!, mat);
    mesh.name = 'promenade';
    mesh.geometry.computeBoundingSphere();
    list.forEach((g) => g.dispose());
    return mesh;
  });
}

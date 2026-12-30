// RiderBike — monuments et ouvrages (0.15.0) : grands monuments placés à la main par leurs
// coordonnées (Arc de Triomphe, tour Eiffel, statue de la Liberté du pont de Grenelle, basilique et
// tour métallique de Fourvière, flèche du Mont-Saint-Michel, alignements de Carnac) et ouvrages
// ponctuels de la BD TOPO (`ouvrages` de parcours.json, outils/parcours/ouvrages.py) : phares,
// chevalements de mines, cheminées d'usine, calvaires ; antennes-relais, puits de pétrole à balancier,
// postes de transformation (0.22.42). Tout est fait par le code.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Building } from './course';
import { spireGeometry } from './spires';

export interface MonumentCtx {
  id: string;
  origine?: { lon: number; lat: number };
  buildings?: Building[];
  ouvrages?: (string | number)[][];
  groundAt: (x: number, z: number) => number;
  /** Vrai si le point est sur la route ou trop près (menhirs, croix). */
  nearRoad: (x: number, z: number, m: number) => boolean;
  /** Sol libre (pas d'eau ni de bâti). */
  free: (x: number, z: number) => boolean;
}

/** Monuments placés à la main, par parcours : genre, longitude, latitude, réglage. */
interface Spot {
  kind: 'arc' | 'chaillot' | 'iena' | 'eiffel' | 'liberte' | 'fourviere' | 'tour-metal' | 'abbaye' | 'sacre-coeur' | 'moulin-rouge' | 'moulin' | 'strasbourg' | 'garde';
  lon: number;
  lat: number;
  /** Point vers lequel est orienté l'axe du monument (longitude, latitude). */
  toward?: [number, number];
}

const SPOTS: Record<string, Spot[]> = {
  // Cathédrale : tour et flèche de grès rose (142 m) ; Notre-Dame de la Garde : statue dorée du clocher.
  strasbourg: [{ kind: 'strasbourg', lon: 7.75045, lat: 48.5817 }],
  marseille: [{ kind: 'garde', lon: 5.37102, lat: 43.28408, toward: [5.37122, 43.28423] }],
  paris: [
    { kind: 'arc', lon: 2.29504, lat: 48.87378, toward: [2.3212, 48.8656] },
    { kind: 'chaillot', lon: 2.28815, lat: 48.8621 },
    { kind: 'iena', lon: 2.29213, lat: 48.85955, toward: [2.29448, 48.85826] },
    { kind: 'eiffel', lon: 2.29448, lat: 48.85826, toward: [2.3054, 48.8506] },
    { kind: 'liberte', lon: 2.27966, lat: 48.84998, toward: [2.2, 48.85] },
  ],
  lyon: [
    { kind: 'fourviere', lon: 4.82255, lat: 45.7623 },
    { kind: 'tour-metal', lon: 4.8216, lat: 45.7616 },
  ],
  'mont-saint-michel': [{ kind: 'abbaye', lon: -1.51149, lat: 48.636 }],
  // Montmartre (0.18.4) : basilique (façade au sud, vers Paris), moulins de la place Blanche et de la rue Lepic.
  montmartre: [
    { kind: 'sacre-coeur', lon: 2.34303, lat: 48.88671, toward: [2.34303, 48.8767] },
    { kind: 'moulin-rouge', lon: 2.33229, lat: 48.88383, toward: [2.33229, 48.883] },
    { kind: 'moulin', lon: 2.33733, lat: 48.88716, toward: [2.3366, 48.8864] },
  ],
};

/** Alignements de menhirs (Carnac) : début, fin (lon, lat), nombre de rangées, largeur (m). */
const ALIGNMENTS: Record<string, [number, number, number, number, number, number][]> = {
  // Emprises BD TOPO (zones « Mégalithe ») : Ménec, Kermario, Kerlescan, Petit Ménec.
  carnac: [
    [-3.0856, 47.5925, -3.0736, 47.5946, 11, 90],
    [-3.0676, 47.5964, -3.0579, 47.5994, 10, 90],
    [-3.0503, 47.6041, -3.047, 47.6049, 13, 110],
    [-3.0426, 47.6045, -3.039, 47.6055, 6, 60],
  ],
};

/** Notre-Dame de la Garde : terrasse fortifiée, nef à assises claires et vertes, coupole, clocher de
 *  41 m et Vierge dorée. Clocher à l'origine, nef vers +z, pied à y = 0. */
function garde(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number) => {
    const ng = g.index ? g.toNonIndexed() : g;
    const col = new THREE.Color(hex);
    const n = ng.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(a, 3));
    ng.deleteAttribute('uv');
    P.push(ng);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => add(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), hex);
  const white = 0xe4dac2, green = 0x7f8b74, rock = 0xc9bb9c, dark = 0x2b2620, lead = 0x6d767c, gold = 0xe0b23c;
  // Terrasse fortifiée et ses merlons.
  box(26, 10, 52, 0, -3, 14, rock);
  for (let z = -11; z <= 39; z += 4) for (const x of [-12.6, 12.6]) box(0.8, 1.1, 2, x, 7, z, rock);
  const banded = (w: number, h: number, d: number, z: number, y0: number) => {
    for (let k = 0; k * 1.2 < h; k++) box(w, Math.min(1.2, h - k * 1.2), d, 0, y0 + k * 1.2, z, k % 2 ? green : white);
  };
  // Nef, transept et abside.
  banded(13, 13, 28, 19, 7);
  banded(22, 11, 9, 26, 7);
  add(new THREE.CylinderGeometry(6, 6, 11, 14).translate(0, 12.5, 34), white);
  add(new THREE.ConeGeometry(6.4, 3.5, 14).translate(0, 19.7, 34), 0xb46a4c);
  for (let z = 8; z <= 32; z += 4.5) for (const x of [-6.6, 6.6]) box(0.2, 3.4, 1.1, x, 11, z, dark);
  // Toit à deux pans.
  const roof = new THREE.Shape([new THREE.Vector2(-6.8, 0), new THREE.Vector2(6.8, 0), new THREE.Vector2(0, 3.6)]);
  add(new THREE.ExtrudeGeometry(roof, { depth: 28, bevelEnabled: false }).translate(0, 20, 5), 0xb46a4c);
  // Coupole sur la croisée.
  add(new THREE.CylinderGeometry(5.4, 5.6, 7, 8).translate(0, 22.5, 26), white);
  for (let f = 0; f < 8; f++) add(new THREE.BoxGeometry(1.4, 3.2, 0.2).translate(0, 23, 5.25).rotateY((f * Math.PI) / 4 + Math.PI / 8).translate(0, 0, 26), dark);
  add(new THREE.SphereGeometry(5.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 26, 26), lead);
  add(new THREE.CylinderGeometry(0.7, 0.9, 2.2, 8).translate(0, 32.4, 26), white);
  // Clocher-porche : fût carré, étage des cloches à colonnes, couronnement.
  banded(9, 24, 9, 0, 7);
  box(10, 0.8, 10, 0, 31, 0, white);
  box(7.6, 9, 7.6, 0, 31.8, 0, white);
  for (let f = 0; f < 4; f++) for (const x of [-1.8, 1.8]) add(new THREE.BoxGeometry(1.5, 6, 0.2).translate(x, 36, 3.85).rotateY((f * Math.PI) / 2), dark);
  box(8.6, 0.8, 8.6, 0, 40.8, 0, white);
  add(new THREE.CylinderGeometry(2.6, 3, 6, 8).translate(0, 44.6, 0), white);
  for (const [r0, hex] of [[2.9, green], [3.1, white]] as const) add(new THREE.CylinderGeometry(r0, r0, 0.5, 8).translate(0, hex === green ? 47.2 : 47.7, 0), hex);
  // Vierge à l'Enfant dorée (≈ 11 m).
  add(new THREE.LatheGeometry([[0, 0], [1.6, 0], [1.25, 2.5], [0.85, 5], [1.05, 6], [0.55, 6.8], [0, 7]].map(([r, y]) => new THREE.Vector2(r, y)), 12).translate(0, 48, 0), gold);
  add(new THREE.SphereGeometry(0.62, 10, 8).translate(0, 55.4, 0), gold);
  add(new THREE.CylinderGeometry(0.5, 0.42, 0.5, 8).translate(0, 56.1, 0), gold);
  add(new THREE.CylinderGeometry(0.3, 0.55, 2.2, 8).translate(0.95, 52.4, 0.5), gold);
  add(new THREE.SphereGeometry(0.36, 8, 6).translate(0.95, 53.8, 0.5), gold);
  return mergeGeometries(P)!;
}

/** Zones à vider des bâtiments BD TOPO (le monument les remplace) : x, z, rayon (m). */
export function monumentClearings(id: string, origine?: { lon: number; lat: number }): [number, number, number][] {
  const list = SPOTS[id];
  if (!list || !origine) return [];
  const toXZ = proj(origine);
  const R: Partial<Record<Spot['kind'], number>> = { arc: 32, eiffel: 75, liberte: 6, 'tour-metal': 8, 'sacre-coeur': 48, 'moulin-rouge': 14, garde: 38 };
  return list.filter((s) => R[s.kind]).map((s) => [...toXZ(s.lon, s.lat), R[s.kind]!] as [number, number, number]);
}

/** Emprises BD TOPO redessinées par un monument (palais de Chaillot : les grands corps de ses deux ailes). */
export function monumentClaims(id: string, origine?: { lon: number; lat: number }): (b: Building) => boolean {
  const list = SPOTS[id]?.filter((s) => s.kind === 'chaillot');
  if (!list?.length || !origine) return () => false;
  const toXZ = proj(origine);
  const at = list.map((s) => toXZ(s.lon, s.lat));
  return (b) => {
    const m = b.pts.length / 2;
    let sx = 0, sz = 0, a = 0;
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      sx += b.pts[2 * k]; sz += b.pts[2 * k + 1];
      a += b.pts[2 * k] * b.pts[2 * j + 1] - b.pts[2 * j] * b.pts[2 * k + 1];
    }
    return Math.abs(a) / 2 > 2000 && at.some(([x, z]) => Math.hypot(sx / m - x, sz / m - z) < 185);
  };
}

/** Une aile du palais de Chaillot (1937) sur son emprise réelle : soubassement, hautes baies entre pilastres, attique plat. */
function chaillot(b: Building, groundAt: (x: number, z: number) => number): THREE.BufferGeometry[] {
  const stone = 0xe4d9bd;
  const n = b.pts.length / 2;
  const pts: THREE.Vector2[] = [];
  let lo = Infinity, mid = 0;
  for (let k = 0; k < n; k++) {
    const x = b.pts[2 * k], z = b.pts[2 * k + 1];
    pts.push(new THREE.Vector2(x, z));
    const y = groundAt(x, z);
    lo = Math.min(lo, y);
    mid += y / n;
  }
  const top = mid + Math.min(b.h, 24);
  const P: THREE.BufferGeometry[] = [];
  const shape = new THREE.Shape(pts.map((v) => new THREE.Vector2(v.x, -v.y)));
  P.push(paint(new THREE.ExtrudeGeometry(shape, { depth: top - lo + 1, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, lo - 1, 0), stone));
  for (let k = 0; k < n; k++) {
    const a = pts[k], c = pts[(k + 1) % n];
    const dx = c.x - a.x, dz = c.y - a.y;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const yaw = -Math.atan2(dz, dx);
    const strip = (w: number, h: number, t: number, along: number, y: number, k2: number, hex = stone) =>
      P.push(paint(new THREE.BoxGeometry(w, h, t).rotateY(yaw).translate(a.x + (dx / len) * along, y, a.y + (dz / len) * along), hex, k2));
    strip(len + 0.4, 1, 1.2, len / 2, top, 1.1);
    strip(len + 0.2, 0.6, 0.8, len / 2, top - 4.2, 1.06);
    strip(len + 0.3, 5, 0.6, len / 2, mid + 1.6, 0.82);
    const bays = Math.floor(len / 5);
    for (let j = 0; j < bays; j++) {
      const at = ((j + 0.5) * len) / bays;
      strip(2.3, top - mid - 10, 0.35, at, (mid + 5 + top - 5) / 2, 1, 0x4a5258);
      strip(1.1, top - mid - 8.4, 0.8, at + len / bays / 2, (mid + 4.4 + top - 4) / 2, 1.07);
    }
  }
  return P;
}

/** Pont d'Iéna : cinq arches de pierre (155 × 35 m), axe local x, piédestaux des statues équestres aux quatre coins. */
function iena(water: number, deck: number): THREE.BufferGeometry {
  const stone = 0xd9cdb0;
  const L = 155, W = 30, span = 26, pier = 4.2;
  const s = new THREE.Shape();
  s.moveTo(-L / 2, water - 2);
  let x = -L / 2 + (L - 5 * span - 4 * pier) / 2;
  for (let k = 0; k < 5; k++) {
    s.lineTo(x, water - 2);
    s.lineTo(x, water);
    s.quadraticCurveTo(x + span / 2, 2 * (deck - 1.4) - water, x + span, water);
    s.lineTo(x + span, water - 2);
    x += span + pier;
  }
  s.lineTo(L / 2, water - 2);
  s.lineTo(L / 2, deck);
  s.lineTo(-L / 2, deck);
  const P = [paint(new THREE.ExtrudeGeometry(s, { depth: W, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -W / 2), stone)];
  for (const z of [-1, 1]) {
    P.push(paint(new THREE.BoxGeometry(L, 1.1, 0.7).translate(0, deck + 0.55, (z * W) / 2), stone, 1.08));
    for (const sx of [-1, 1]) {
      const ex = (sx * L) / 2, ez = z * (W / 2 + 1);
      P.push(paint(new THREE.BoxGeometry(4.4, 6, 3).translate(ex, deck + 2, ez), stone, 1.02));
      P.push(paint(new THREE.BoxGeometry(3, 1.6, 1.1).translate(ex, deck + 6.6, ez), stone, 0.86));
      P.push(paint(new THREE.BoxGeometry(0.8, 1.8, 0.8).rotateZ(-sx * 0.6).translate(ex + sx * 1.4, deck + 7.8, ez), stone, 0.86));
      P.push(paint(new THREE.CylinderGeometry(0.35, 0.55, 2.6, 6).translate(ex - sx * 1.9, deck + 6.4, ez), stone, 0.9));
    }
  }
  return mergeGeometries(P.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

function proj(o: { lon: number; lat: number }): (lon: number, lat: number) => [number, number] {
  const kx = (Math.PI / 180) * 6378137 * Math.cos((o.lat * Math.PI) / 180);
  const kz = (Math.PI / 180) * 6378137;
  return (lon, lat) => [(lon - o.lon) * kx, -(lat - o.lat) * kz];
}

// ------------------------------------------------------------------ outils de géométrie

function paint(g: THREE.BufferGeometry, hex: number, k = 1): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  if (!ng.getAttribute('normal')) ng.computeVertexNormals();
  const c = new THREE.Color(hex).multiplyScalar(k);
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const a of Object.keys(ng.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'color') ng.deleteAttribute(a);
  return ng;
}

/** Poutre (boîte) entre deux points, section `s` × `s`. */
function beam(a: THREE.Vector3, b: THREE.Vector3, s: number, hex: number): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const L = d.length();
  const g = new THREE.BoxGeometry(s, L, s);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return paint(g, hex);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Tour en treillis : surfaces pleines (faces de tube carré) dont le treillis est découpé au pixel. */
class Lattice {
  pos: number[] = [];
  uv: number[] = [];
  /** Tube carré entre deux niveaux : centre (cx, cz), demi-côtés h0 en bas et h1 en haut. */
  tube(cx0: number, cz0: number, h0: number, y0: number, cx1: number, cz1: number, h1: number, y1: number): void {
    const c0 = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let f = 0; f < 4; f++) {
      const [ax, az] = c0[f];
      const [bx, bz] = c0[(f + 1) % 4];
      const p = [
        [cx0 + ax * h0, y0, cz0 + az * h0],
        [cx0 + bx * h0, y0, cz0 + bz * h0],
        [cx1 + bx * h1, y1, cz1 + bz * h1],
        [cx1 + ax * h1, y1, cz1 + az * h1],
      ];
      const w0 = 2 * h0;
      const w1 = 2 * h1;
      const H = Math.hypot(y1 - y0, cx1 - cx0, cz1 - cz0);
      const uv = [[0, 0], [w0, 0], [(w0 + w1) / 2 + (w1 - w0) / 2, H], [(w0 - w1) / 2, H]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(...p[k]);
        this.uv.push(...uv[k]);
      }
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aLat', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

/** Matériau du treillis : croisillons dans des cases de `cell` m, plein au loin (fwidth). */
function latticeMaterial(hex: number, cell: number): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: hex, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCell = { value: cell };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLat;\nvarying vec2 vLat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLat = aLat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCell;\nvarying vec2 vLat;').replace(
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
      {
        vec2 g = vLat / uCell;
        vec2 fw = fwidth(g);
        float px = max(fw.x, fw.y);
        float bar = max(0.045, px * 0.5);
        vec2 f = fract(g);
        float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
        float d1 = abs(f.x - f.y) * 0.7071;
        float d2 = abs(f.x + f.y - 1.0) * 0.7071;
        float keep = step(min(e, min(d1, d2)), bar);
        // Au loin (case de quelques pixels) : trame à 28 %, la silhouette reste ajourée.
        float dith = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (px > 0.18) keep = step(dith, 0.28);
        if (keep < 0.5) discard;
      }`,
    );
  };
  mat.customProgramCacheKey = () => `lattice2-${cell}`;
  return mat;
}

// ------------------------------------------------------------------ monuments

/**
 * Arc de Triomphe : 45 × 22 m, 50 m de haut, grande arche de 14,6 × 29,2 m dans l'axe des
 * Champs-Élysées, arches latérales traversantes de 8,4 × 18,7 m, quatre groupes sculptés au pied des
 * piles, bas-reliefs, frise, attique à boucliers et tombe du Soldat inconnu.
 */
function arcGeometry(): THREE.BufferGeometry {
  const stone = 0xdccfb2;
  const P: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, k = 1, hex = stone) => P.push(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, k));
  /** Bloc dont le dessous est une arche en plein cintre de rayon r, naissance à `spring`, haut à `top`. */
  const vault = (r: number, spring: number, top: number, depth: number) => {
    const sh = new THREE.Shape();
    sh.moveTo(-r, spring);
    sh.absarc(0, spring, r, Math.PI, 0, true);
    sh.lineTo(r, top);
    sh.lineTo(-r, top);
    sh.lineTo(-r, spring);
    return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -depth / 2);
  };
  // Piles : deux jambages par côté, séparés par l'arche latérale.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(15.2, 29.2, 6.8, sx * 14.9, 14.6, sz * 7.6);
      box(16.2, 2.6, 7.8, sx * 14.9, 1.3, sz * 7.6, 0.9); // socle
    }
    P.push(paint(vault(4.2, 14.5, 29.2, 15.2).rotateY(Math.PI / 2).translate(sx * 14.9, 0, 0), stone, 0.93));
  }
  P.push(paint(vault(7.3, 21.9, 29.2, 22), stone, 0.96));
  box(45, 8.8, 22, 0, 33.6, 0);
  // Archivolte et impostes de la grande arche, sur les deux faces.
  for (const sz of [-1, 1]) {
    const ring = new THREE.RingGeometry(7.3, 8.5, 24, 1, 0, Math.PI).translate(0, 21.9, 0);
    if (sz < 0) ring.rotateY(Math.PI);
    P.push(paint(ring.translate(0, 0, sz * 11.12), stone, 1.08));
    for (const sx of [-1, 1]) {
      box(14.8, 1.1, 1, sx * 15.2, 21.6, sz * 11.3, 1.1);
      // Écoinçons : renommées allongées au-dessus de l'arche.
      P.push(paint(new THREE.CylinderGeometry(0.5, 1.1, 6, 6).rotateZ(sx * 1.05).translate(sx * 7.6, 29.3, sz * 11.15), stone, 0.86));
      // Bas-relief encadré au-dessus de chaque groupe.
      box(10.4, 5.6, 0.35, sx * 14.9, 25.6, sz * 11.15, 1.07);
      box(9.4, 4.6, 0.3, sx * 14.9, 25.6, sz * 11.34, 0.82);
      for (let k = -3; k <= 3; k++) box(0.7, 2.6 + (k % 2 ? 0.7 : 0), 0.4, sx * 14.9 + k * 1.2, 25, sz * 11.5, 0.97);
    }
    // Frise sculptée : petites figures serrées.
    box(45.4, 2.2, 0.4, 0, 34.4, sz * 11.1, 0.84);
    for (let x = -21.6; x <= 21.6; x += 1.35) box(0.55, 1.6 + 0.3 * Math.sin(x * 3.7), 0.35, x, 34.3, sz * 11.4, 1.02);
  }
  for (const sx of [-1, 1]) {
    box(0.4, 2.2, 22.4, sx * 22.6, 34.4, 0, 0.84);
    for (let z = -10; z <= 10; z += 1.35) box(0.35, 1.6 + 0.3 * Math.sin(z * 2.9), 0.55, sx * 22.85, 34.3, z, 1.02);
    box(1, 1.1, 22.6, sx * 22.7, 21.6, 0, 1.1);
  }
  // Corniche principale, attique à boucliers, couronnement à antéfixes.
  box(46.2, 0.7, 23.2, 0, 32.6, 0, 1.08);
  box(46.8, 1, 23.8, 0, 38.2, 0, 1.1);
  box(48, 0.8, 25, 0, 39.1, 0, 1.03);
  box(44.4, 7.8, 21.4, 0, 43.4, 0, 0.98);
  box(46, 0.8, 23, 0, 47.7, 0, 1.1);
  box(44.8, 1.2, 21.8, 0, 48.7, 0, 1);
  box(45.8, 0.5, 22.8, 0, 49.5, 0, 1.12);
  const shield = (x: number, z: number, ry: number) => {
    P.push(paint(new THREE.CylinderGeometry(1.15, 1.15, 0.35, 10).rotateX(Math.PI / 2).rotateY(ry).translate(x, 43.6, z), stone, 0.82));
    P.push(paint(new THREE.CylinderGeometry(0.4, 0.4, 0.6, 6).rotateX(Math.PI / 2).rotateY(ry).translate(x, 43.6, z), stone, 1.1));
  };
  for (const s of [-1, 1]) {
    for (let k = -4.5; k <= 4.5; k++) shield(k * 4.5, s * 10.8, 0);
    for (let k = -2; k <= 2; k++) shield(s * 22.3, k * 4.1, Math.PI / 2);
    for (let x = -22; x <= 22; x += 2) box(0.7, 0.9, 0.5, x, 50.1, s * 11.2, 1.05);
  }
  // Quatre groupes sculptés (Départ, Triomphe, Résistance, Paix) : socle, figures, figure ailée au-dessus.
  const figure = (x: number, y: number, z: number, h: number, lean: number, k: number) => {
    const part = (g: THREE.BufferGeometry, q = 1) => P.push(paint(g.rotateZ(lean).translate(x, y, z), stone, k * q));
    const side = lean < 0 ? -1 : 1;
    // Jambes écartées, draperie, buste aux épaules larges, petite tête, un bras levé et un bras le long du corps.
    for (const w of [-1, 1]) part(new THREE.CylinderGeometry(h * 0.055, h * 0.04, h * 0.45, 5).rotateZ(w * 0.11).translate(w * h * 0.075, h * 0.22, 0), 0.92);
    part(new THREE.CylinderGeometry(h * 0.09, h * 0.14, h * 0.24, 6).scale(1, 1, 0.6).translate(0, h * 0.48, -h * 0.02), 0.86);
    part(new THREE.CylinderGeometry(h * 0.14, h * 0.08, h * 0.28, 6).scale(1, 1, 0.55).translate(0, h * 0.71, 0));
    part(new THREE.IcosahedronGeometry(h * 0.065, 0).translate(side * h * 0.015, h * 0.92, h * 0.01 * Math.sign(z)), 1.06);
    part(new THREE.CylinderGeometry(h * 0.025, h * 0.038, h * 0.4, 5).translate(0, h * 0.2, 0).rotateZ(-side * 0.55).translate(side * h * 0.13, h * 0.8, 0), 1.02);
    part(new THREE.CylinderGeometry(h * 0.035, h * 0.022, h * 0.36, 5).translate(0, -h * 0.18, 0).rotateZ(-side * 0.28).translate(-side * h * 0.14, h * 0.82, 0), 0.94);
  };
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const x = sx * 14.9, z = sz * 11.7;
      box(10.6, 5.6, 2.2, x, 4, sz * 11.6, 1.02);
      box(11.2, 0.6, 2.8, x, 7, sz * 11.6, 1.12);
      for (let k = 0; k < 16; k++) {
        const u = hash(k * 7 + sx * 3 + sz * 11 + 40), v = hash(k * 13 + sx * 5 + sz + 90);
        P.push(paint(new THREE.IcosahedronGeometry(0.7 + 0.9 * u, 0).scale(1, 1.5, 0.55).rotateZ((v - 0.5) * 1.6).translate(x + (v - 0.5) * 8.4, 8 + u * u * 6.4 * (1 - Math.abs(v - 0.5)), sz * 11.3), stone, 0.82 + 0.2 * hash(k + 7)));
      }
      figure(x - 3.2, 7.3, z, 6.2, 0.16, 0.9);
      figure(x + 3.2, 7.3, z, 5.8, -0.18, 0.93);
      figure(x - 1.1, 7.3, z + sz * 0.5, 7.4, -0.05, 1);
      figure(x + 1.4, 7.3, z + sz * 0.2, 6.6, 0.1, 0.95);
      figure(x, 13.2, z, 5.2, 0.28 * sx, 1.02);
      for (const w of [-1, 1]) {
        const wing = new THREE.Shape();
        wing.moveTo(0, 0);
        wing.lineTo(w * 4.6, 2.6);
        wing.lineTo(w * 3.4, 0.2);
        wing.lineTo(w * 1.2, -1.2);
        const g = new THREE.ShapeGeometry(wing);
        if (sz < 0) g.rotateY(Math.PI);
        P.push(paint(g.translate(x, 16.4, sz * 11.4), stone, 0.9));
      }
    }
  }
  // Tombe du Soldat inconnu : dalle sombre et flamme, sous la voûte.
  box(4.4, 0.25, 2.2, 0, 0.45, 0, 1, 0x3c3a36);
  P.push(paint(new THREE.ConeGeometry(0.35, 0.9, 6).translate(3, 0.9, 0), 0xffa62e, 1.2));
  return mergeGeometries(P.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** Place de l'Étoile : couronne pavée (rayon 85 m) qui suit le sol, sous l'Arc. */
function etoile(x: number, z: number, groundAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.1, 85, 48, 10).rotateX(-Math.PI / 2);
  const flat = g.toNonIndexed();
  const p = flat.getAttribute('position');
  const col: number[] = [];
  const c = new THREE.Color();
  // 0.23.99 : couleur par facette (le dégradé par sommet faisait une tache de projecteur sous l'Arc).
  for (let i = 0; i < p.count; i += 3) {
    const mx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, mz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const r = Math.hypot(mx, mz);
    const wedge = Math.floor(((Math.atan2(mz, mx) + Math.PI) / (Math.PI * 2)) * 24) % 2;
    // Parvis en pierre grise à secteurs, bordure claire, puis chaussée pavée sombre.
    c.set(r < 34 ? (wedge ? 0x8f8a80 : 0x9b958a) : r < 42 ? 0xaea799 : 0x6f6b66).multiplyScalar(0.95 + 0.1 * hash(i));
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + x, groundAt(p.getX(i) + x, p.getZ(i) + z) + 0.3, p.getZ(i) + z);
  flat.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  flat.computeVertexNormals();
  flat.deleteAttribute('uv');
  return flat;
}

/** Largeur interpolée dans une table [hauteur, valeur]. */
const table = (t: [number, number][], y: number): number => {
  let k = 0;
  while (k < t.length - 2 && y > t[k + 1][0]) k++;
  const [y0, v0] = t[k], [y1, v1] = t[k + 1];
  return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
};

/**
 * Tour Eiffel (330 m) : membrures réelles (arêtes, croix de Saint-André, lisses) de quatre piliers
 * jusqu'au 2e étage puis d'un fût, arches ajourées sous le 1er étage, trois plates-formes, campanile
 * et antenne. Cotes : 125 m de côté au sol, étages à 57,6 / 115,7 / 276 m. Treillis fin au pixel.
 */
function eiffel(): { lattice: THREE.BufferGeometry; solid: THREE.BufferGeometry } {
  const L = new Lattice();
  const brown = 0x9a744c;
  const S: THREE.BufferGeometry[] = [];
  // Demi-côté extérieur selon la hauteur, et côté d'un pilier.
  const half = (y: number) => table([[0, 62.5], [20, 50.5], [40, 41.5], [57.6, 34.5], [80, 27.5], [115.7, 20], [150, 14.5], [200, 10], [250, 7], [276, 5.8]], y);
  const leg = (y: number) => table([[0, 25], [57.6, 15], [115.7, 11]], y);
  /** Une face entre deux niveaux : deux arêtes, une croix et une lisse haute. */
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, chord: number, brace: number) => {
    // a, b en bas ; d, c en haut.
    S.push(beam(a, d, chord, brown), beam(a, c, brace, brown), beam(b, d, brace, brown), beam(d, c, brace * 1.2, brown));
    const m0 = a.clone().add(d).multiplyScalar(0.5), m1 = b.clone().add(c).multiplyScalar(0.5);
    S.push(beam(m0, m1, brace * 0.7, brown));
  };
  const ys = [0, 11, 22, 32.5, 42, 50, 57.6, 66, 75, 85, 95, 105, 115.7];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    for (let k = 0; k < ys.length - 1; k++) {
      const y0 = ys[k], y1 = ys[k + 1];
      const ring = (y: number) => {
        const o = half(y), i = o - leg(y);
        return [V(sx * i, y, sz * i), V(sx * o, y, sz * i), V(sx * o, y, sz * o), V(sx * i, y, sz * o)];
      };
      const p = ring(y0), q = ring(y1);
      const chord = y0 < 57 ? 1.9 : 1.3;
      for (let f = 0; f < 4; f++) face(p[f], p[(f + 1) % 4], q[(f + 1) % 4], q[f], chord, chord * 0.45);
      const c0 = half(y0) - leg(y0) / 2, c1 = half(y1) - leg(y1) / 2;
      L.tube(sx * c0, sz * c0, leg(y0) / 2 - 0.4, y0, sx * c1, sz * c1, leg(y1) / 2 - 0.4, y1);
    }
    // Massif de maçonnerie au pied de chaque pilier.
    S.push(paint(new THREE.BoxGeometry(28, 3.4, 28).translate(sx * 50, 1.4, sz * 50), 0xb8ad97));
  }
  // Fût : les quatre piliers réunis au-dessus du 2e étage.
  const ups = [115.7, 128, 141, 154, 167, 180, 193, 206, 219, 232, 245, 257, 267, 276];
  for (let k = 0; k < ups.length - 1; k++) {
    const y0 = ups[k], y1 = ups[k + 1];
    const a = half(y0), b = half(y1);
    const p = [V(-a, y0, -a), V(a, y0, -a), V(a, y0, a), V(-a, y0, a)];
    const q = [V(-b, y1, -b), V(b, y1, -b), V(b, y1, b), V(-b, y1, b)];
    for (let f = 0; f < 4; f++) face(p[f], p[(f + 1) % 4], q[(f + 1) % 4], q[f], 0.95, 0.5);
    L.tube(0, 0, a - 0.3, y0, 0, 0, b - 0.3, y1);
  }
  // Arches décoratives sous le 1er étage, dans le plan incliné de chaque face : deux arcs et leurs rayons.
  for (let f = 0; f < 4; f++) {
    const rot = (v: THREE.Vector3) => v.applyAxisAngle(V(0, 1, 0), (f * Math.PI) / 2);
    const at = (t: number, r: number) => {
      const y = 4 + r * Math.sin(t);
      return rot(V(r * Math.cos(t), y, half(y) - 0.6));
    };
    const N = 22;
    for (let k = 0; k < N; k++) {
      const t0 = (k / N) * Math.PI, t1 = ((k + 1) / N) * Math.PI;
      S.push(beam(at(t0, 36), at(t1, 36), 2.4, brown), beam(at(t0, 39), at(t1, 39), 0.8, brown), beam(at(t0, 42), at(t1, 42), 1.7, brown), beam(at(t0, 36), at(t0, 42), 0.8, brown), beam(at(t0, 36), at(t1, 42), 0.55, brown), beam(at(t1, 36), at(t0, 42), 0.55, brown));
    }
    // Écoinçons : montants entre l'arche et la poutre du 1er étage.
    for (let x = -33; x <= 33; x += 3) {
      const yA = 4 + Math.sqrt(42 * 42 - x * x);
      if (yA < 50) S.push(beam(rot(V(x, yA, half(yA) - 0.6)), rot(V(x, 51, half(51) - 0.6)), 0.55, brown));
    }
    S.push(beam(rot(V(-half(51), 51, half(51))), rot(V(half(51), 51, half(51))), 1.6, brown));
  }
  /** Plate-forme évidée : poutre de rive à arcades (bandeau, montants) et garde-corps sur les 4 côtés. */
  const deck = (y: number, side: number, h: number, step: number) => {
    const e = side / 2;
    for (let f = 0; f < 4; f++) {
      const rot = (g: THREE.BufferGeometry) => g.rotateY((f * Math.PI) / 2);
      S.push(paint(rot(new THREE.BoxGeometry(side, h * 0.28, 1.4).translate(0, y, e)), brown, 1.08));
      S.push(paint(rot(new THREE.BoxGeometry(side, h * 0.22, 1.2).translate(0, y - h, e - 0.4)), brown, 0.9));
      S.push(paint(rot(new THREE.BoxGeometry(side, 0.35, 0.35).translate(0, y + 1.6, e + 0.3)), brown, 1.15));
      for (let x = -e; x <= e + 0.01; x += step) S.push(paint(rot(new THREE.BoxGeometry(0.7, h, 0.8).translate(x, y - h / 2, e - 0.2)), brown));
      S.push(paint(rot(new THREE.BoxGeometry(side, 0.8, 7).translate(0, y - 0.2, e - 3.5)), brown, 0.85));
    }
  };
  deck(57.6, 74, 7.4, 2.6);
  // Frise du 1er étage (noms des savants) : large bandeau plein sur les quatre faces.
  for (let f = 0; f < 4; f++) S.push(paint(new THREE.BoxGeometry(71, 2.4, 0.5).translate(0, 53.4, 36.6).rotateY((f * Math.PI) / 2), brown, 1.16));
  deck(115.7, 43, 4.2, 3.4);
  // Pavillons vitrés du 1er étage (un par côté) et du 2e.
  for (let f = 0; f < 4; f++) {
    const rot = (g: THREE.BufferGeometry) => g.rotateY((f * Math.PI) / 2);
    S.push(paint(rot(new THREE.BoxGeometry(30, 4.4, 6).translate(0, 60, 28)), 0x42525c));
  }
  S.push(paint(new THREE.BoxGeometry(22, 4, 22).translate(0, 118, 0), 0x6d5a46));
  // 3e étage : cabine à deux niveaux vitrés, campanile, coupole et antenne.
  S.push(paint(new THREE.BoxGeometry(17, 1, 17).translate(0, 276, 0), brown, 1.05));
  S.push(paint(new THREE.BoxGeometry(14.5, 3.6, 14.5).translate(0, 278.3, 0), 0x3f4a52));
  S.push(paint(new THREE.BoxGeometry(16, 0.8, 16).translate(0, 280.5, 0), brown, 1.1));
  S.push(paint(new THREE.CylinderGeometry(4.2, 4.6, 7, 8).translate(0, 284.4, 0), brown));
  S.push(paint(new THREE.CylinderGeometry(5.2, 5.2, 0.7, 8).translate(0, 288.2, 0), brown, 1.1));
  S.push(paint(new THREE.SphereGeometry(3.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 288.5, 0), brown, 0.95));
  S.push(paint(new THREE.CylinderGeometry(1.1, 1.7, 14, 6).translate(0, 299, 0), 0x9b948a));
  S.push(paint(new THREE.CylinderGeometry(0.45, 0.8, 24, 6).translate(0, 318, 0), 0xc4bfb4));
  for (const y of [296, 303, 308]) S.push(paint(new THREE.CylinderGeometry(2.2, 2.2, 1.4, 6).translate(0, y, 0), 0xb9b4aa));
  return { lattice: L.geometry(), solid: mergeGeometries(S)! };
}

/** Tour métallique de Fourvière (85,9 m) : pyramide en treillis à plates-formes. */
function metalTower(): { lattice: THREE.BufferGeometry; solid: THREE.BufferGeometry } {
  const L = new Lattice();
  const half = (y: number) => 7.5 * (1 - y / 100) + 1.2;
  const ys = [0, 15, 30, 45, 60, 75, 86];
  for (let k = 0; k < ys.length - 1; k++) L.tube(0, 0, half(ys[k]), ys[k], 0, 0, half(ys[k + 1]), ys[k + 1]);
  const S = [paint(new THREE.BoxGeometry(12, 1.2, 12).translate(0, 30, 0), 0x8a8f94), paint(new THREE.BoxGeometry(7, 1.2, 7).translate(0, 60, 0), 0x8a8f94), paint(new THREE.CylinderGeometry(0.4, 0.6, 12, 6).translate(0, 92, 0), 0xc9c9c4)];
  return { lattice: L.geometry(), solid: mergeGeometries(S)! };
}

/** Statue de la Liberté du pont de Grenelle (11,5 m sur son piédestal), regard vers −z local. */
function liberty(): THREE.BufferGeometry {
  const green = 0x6f9f8a;
  const P: THREE.BufferGeometry[] = [];
  P.push(paint(new THREE.BoxGeometry(5, 9, 5).translate(0, 4.5, 0), 0xb8b0a0));
  P.push(paint(new THREE.BoxGeometry(5.8, 0.8, 5.8).translate(0, 9.2, 0), 0xc4bcac));
  const b = 9.6;
  P.push(paint(new THREE.CylinderGeometry(0.75, 1.5, 6.4, 10).translate(0, b + 3.2, 0), green));
  P.push(paint(new THREE.CylinderGeometry(0.62, 0.75, 1.8, 10).translate(0, b + 7.3, 0), green));
  P.push(paint(new THREE.SphereGeometry(0.55, 10, 8).translate(0, b + 8.7, 0), green));
  for (let k = 0; k < 7; k++) {
    const a = -Math.PI / 2 + ((k - 3) / 3) * 1.2;
    const g = new THREE.ConeGeometry(0.09, 0.7, 4).rotateX(Math.PI / 2).rotateZ(0).translate(0, 0, -0.35).rotateX(-0.5).rotateY(a + Math.PI / 2).translate(0, b + 9.05, 0);
    P.push(paint(g, green));
  }
  // Bras droit levé et flambeau doré, bras gauche tenant la table.
  P.push(paint(new THREE.CylinderGeometry(0.2, 0.26, 3.4, 8).rotateZ(-0.12).translate(0.75, b + 9.6, 0), green));
  P.push(paint(new THREE.CylinderGeometry(0.22, 0.12, 0.8, 8).translate(0.95, b + 11.6, 0), green));
  P.push(paint(new THREE.ConeGeometry(0.28, 0.7, 8).translate(0.95, b + 12.3, 0), 0xe0b450));
  P.push(paint(new THREE.BoxGeometry(0.25, 1.6, 1).translate(-0.85, b + 6.2, -0.2), green, 0.95));
  return mergeGeometries(P)!;
}

/** Tours octogonales de la basilique de Fourvière (48 m), aux quatre coins du bâtiment. */
function basilicaTowers(b: Building, groundAt: (x: number, z: number) => number): THREE.BufferGeometry[] {
  const pts: [number, number][] = [];
  for (let k = 0; k < b.pts.length; k += 2) pts.push([b.pts[k], b.pts[k + 1]]);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  // Axes principaux de l'emprise.
  let sxx = 0, szz = 0, sxz = 0;
  for (const [x, z] of pts) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(a), uz = Math.sin(a);
  let u0 = 0, u1 = 0, v0 = 0, v1 = 0;
  for (const [x, z] of pts) {
    const u = (x - cx) * ux + (z - cz) * uz, v = -(x - cx) * uz + (z - cz) * ux;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const out: THREE.BufferGeometry[] = [];
  const stone = 0xe6e0d2;
  for (const u of [u0 + 4, u1 - 4]) for (const v of [v0 + 4, v1 - 4]) {
    const x = cx + u * ux - v * uz, z = cz + u * uz + v * ux;
    const g = groundAt(x, z);
    out.push(paint(new THREE.CylinderGeometry(4.2, 4.6, 48, 8).translate(x, g + 24, z), stone));
    out.push(paint(new THREE.CylinderGeometry(4.9, 4.9, 1.6, 8).translate(x, g + 48.8, z), stone, 1.04));
    for (let k = 0; k < 8; k++) {
      const t = (k / 8) * Math.PI * 2;
      out.push(paint(new THREE.BoxGeometry(1, 1.6, 1).translate(x + Math.cos(t) * 4.4, g + 50.4, z + Math.sin(t) * 4.4), stone, 1.02));
    }
  }
  return out;
}

/** Dôme : demi-sphère étirée en hauteur (k), posée sur y. */
function dome(r: number, k: number, hex: number, shade = 1): THREE.BufferGeometry {
  return paint(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, k, 1), hex, shade);
}

/** Lanterne : tambour à colonnettes, petit dôme et croix (hauteur ≈ 9 m pour s = 1). */
function lantern(y: number, s: number, hex: number): THREE.BufferGeometry[] {
  const P: THREE.BufferGeometry[] = [];
  P.push(paint(new THREE.CylinderGeometry(2.2 * s, 2.4 * s, 4.2 * s, 12).translate(0, y + 2.1 * s, 0), hex, 0.96));
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * Math.PI * 2;
    P.push(paint(new THREE.BoxGeometry(0.5 * s, 4.2 * s, 0.5 * s).translate(Math.cos(t) * 2.45 * s, y + 2.1 * s, Math.sin(t) * 2.45 * s), hex, 1.06));
  }
  P.push(dome(2.4 * s, 1.5, hex).translate(0, y + 4.2 * s, 0));
  P.push(paint(new THREE.CylinderGeometry(0.15 * s, 0.25 * s, 2.6 * s, 6).translate(0, y + 8.6 * s, 0), 0x8a7a5a));
  P.push(paint(new THREE.BoxGeometry(1.2 * s, 0.18 * s, 0.18 * s).translate(0, y + 9.2 * s, 0), 0x8a7a5a));
  return P;
}

/**
 * Basilique du Sacré-Cœur (83 m) en travertin blanc : nef, abside, porche à trois arches vers le
 * sud, grand dôme sur tambour à colonnade, quatre petits dômes, deux dômes du porche, campanile
 * carré au nord. Axe local +z = façade.
 */
function sacreCoeur(): THREE.BufferGeometry {
  const W = 0xf2efe6;
  const P: THREE.BufferGeometry[] = [];
  // Soubassement (le parvis est plus bas : la basilique est sur une terrasse) et nef.
  P.push(paint(new THREE.BoxGeometry(44, 6, 70).translate(0, 3, -6), W, 0.9));
  P.push(paint(new THREE.BoxGeometry(34, 24, 52).translate(0, 18, -4), W));
  P.push(paint(new THREE.CylinderGeometry(17, 17, 22, 20, 1, false, Math.PI / 2, Math.PI).translate(0, 17, -30), W, 0.97));
  P.push(dome(17, 0.55, W, 0.96).translate(0, 28, -30).scale(1, 1, 1));
  // Porche : trois arches sombres, fronton, deux statues équestres suggérées.
  P.push(paint(new THREE.BoxGeometry(30, 20, 9).translate(0, 16, 25), W));
  for (const ax of [-8.5, 0, 8.5]) {
    const sh = new THREE.Shape();
    sh.moveTo(-3, 0);
    sh.lineTo(-3, 8);
    sh.absarc(0, 8, 3, Math.PI, 0, true);
    sh.lineTo(3, 0);
    P.push(paint(new THREE.ShapeGeometry(sh, 8).translate(ax, 6, 29.55), 0x2e2b27));
  }
  P.push(paint(new THREE.BoxGeometry(31, 1.4, 10).translate(0, 26.7, 25), W, 1.05));
  for (const sx of [-1, 1]) {
    P.push(paint(new THREE.BoxGeometry(2.4, 3.2, 4).translate(sx * 11, 28.8, 29), 0x6f6a5e));
    // Dômes du porche.
    P.push(paint(new THREE.CylinderGeometry(3.4, 3.6, 6, 12).translate(sx * 12.5, 30.4, 22), W));
    P.push(dome(3.6, 1.45, W).translate(sx * 12.5, 33.4, 22));
    P.push(...lantern(38.6, 0.42, W).map((g) => g.translate(sx * 12.5, 0, 22)));
  }
  // Flancs : baies en plein cintre en retrait, contreforts, corniches.
  const bay = (bw: number, bh: number) => {
    const sh = new THREE.Shape();
    sh.moveTo(-bw / 2, 0);
    sh.lineTo(-bw / 2, bh);
    sh.absarc(0, bh, bw / 2, Math.PI, 0, true);
    sh.lineTo(bw / 2, 0);
    return new THREE.ShapeGeometry(sh, 6);
  };
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const bz = -25 + k * 8.6;
      P.push(paint(bay(3.2, 6).rotateY((sx * Math.PI) / 2).translate(sx * 17.06, 16, bz), 0x57534a));
      P.push(paint(bay(1.6, 2).rotateY((sx * Math.PI) / 2).translate(sx * 17.06, 9, bz), 0x57534a));
      P.push(paint(new THREE.BoxGeometry(1.8, 24, 1.6).translate(sx * 17.6, 18, bz + 4.3), W, 0.93));
    }
    P.push(paint(new THREE.BoxGeometry(1.6, 1.1, 53).translate(sx * 17.2, 30, -4), W, 1.06));
    P.push(paint(new THREE.BoxGeometry(1, 0.7, 53).translate(sx * 17.2, 24.6, -4), 0xcfcabd));
    P.push(paint(bay(3.4, 7).rotateY((sx * Math.PI) / 2).translate(sx * 15.06, 9, 25), 0x57534a));
  }
  // Porche : niches de l'étage et rosaces.
  for (let k = -4; k <= 4; k++) P.push(paint(bay(1.5, 2.2).translate(k * 2.6, 19.6, 29.56), 0x6a655a));
  // Abside : baies rayonnantes.
  for (let k = 0; k < 7; k++) {
    const t = Math.PI / 2 + ((k + 0.5) / 7) * Math.PI;
    P.push(paint(bay(2.6, 7).rotateY(t).translate(Math.sin(t) * 17.08, 12, -30 + Math.cos(t) * 17.08), 0x57534a));
  }
  // Grand dôme : tambour, colonnade, dôme ovoïde, lanterne.
  P.push(paint(new THREE.CylinderGeometry(12, 12.5, 16, 24).translate(0, 38, 0), W, 0.98));
  for (let k = 0; k < 20; k++) {
    const t = (k / 20) * Math.PI * 2;
    P.push(paint(new THREE.BoxGeometry(0.9, 9, 0.9).translate(Math.cos(t) * 12.9, 40, Math.sin(t) * 12.9), W, 1.08));
    P.push(paint(new THREE.BoxGeometry(1.6, 5.2, 0.2).translate(Math.cos(t + 0.157) * 12.05, 40, Math.sin(t + 0.157) * 12.05).rotateY(0), 0x4a4741));
  }
  P.push(paint(new THREE.CylinderGeometry(13.4, 13.4, 1.2, 24).translate(0, 46.4, 0), W, 1.05));
  P.push(dome(12.2, 1.62, W).translate(0, 47, 0));
  P.push(...lantern(66.5, 1.4, W));
  // Petits dômes aux angles de la croisée.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    P.push(paint(new THREE.CylinderGeometry(3.8, 4, 9, 12).translate(sx * 13, 34.5, sz * 13), W));
    P.push(dome(4, 1.5, W).translate(sx * 13, 39, sz * 13));
    P.push(...lantern(45, 0.5, W).map((g) => g.translate(sx * 13, 0, sz * 13)));
  }
  // Campanile carré (84 m) derrière l'abside.
  P.push(paint(new THREE.BoxGeometry(11, 52, 11).translate(0, 26, -44), W, 0.97));
  P.push(paint(new THREE.BoxGeometry(12, 1.2, 12).translate(0, 52.6, -44), W, 1.05));
  P.push(paint(new THREE.CylinderGeometry(4.6, 5.2, 10, 8).translate(0, 58, -44), W));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(paint(new THREE.BoxGeometry(1.6, 6, 1.6).translate(sx * 5, 55.6, -44 + sz * 5), W, 1.05));
  P.push(dome(5, 1.5, W).translate(0, 63, -44));
  P.push(...lantern(70.5, 0.8, W).map((g) => g.translate(0, 0, -44)));
  return mergeGeometries(P)!;
}

/** Moulin : tour (charpente sombre ou rouge), toit en bonnet, quatre ailes en treillis. */
function windmill(red: boolean): { solid: THREE.BufferGeometry; sails: THREE.BufferGeometry } {
  const body = red ? 0xa1161c : 0x4a3424;
  const P: THREE.BufferGeometry[] = [];
  if (red) {
    // Cabaret : façade rouge à bandeau lumineux ; le moulin se dresse sur son toit.
    P.push(paint(new THREE.BoxGeometry(26, 10, 6).translate(0, 5, 0), 0x8c1318));
    P.push(paint(new THREE.BoxGeometry(26.4, 1.6, 6.4).translate(0, 8.4, 0), 0xf0d9a0, 1.1));
    P.push(paint(new THREE.BoxGeometry(18, 2.6, 0.4).translate(0, 5.8, 3.2), 0xffd75a, 1.2));
    P.push(paint(new THREE.CylinderGeometry(2.6, 3.4, 9, 8).translate(-6, 14.5, -1), body));
    P.push(paint(new THREE.ConeGeometry(3.2, 3.2, 8).translate(-6, 20.6, -1), 0x5d1012));
  } else {
    P.push(paint(new THREE.BoxGeometry(7, 4, 7).translate(0, 2, 0), 0x9b917f, 0.95));
    P.push(paint(new THREE.CylinderGeometry(2.3, 3.1, 8, 8).translate(0, 8, 0), body));
    P.push(paint(new THREE.ConeGeometry(3, 2.8, 8).translate(0, 13.4, 0), 0x3a2a1e));
  }
  // Ailes : moyeu, 4 vergues et leur treillis de lattes (clair sur rouge, ou bois sur moulin).
  const hx = red ? -6 : 0, hy = red ? 17.5 : 10.5, hz = red ? 2.6 : 3.3;
  const S: THREE.BufferGeometry[] = [];
  const sail = red ? 0xe7dccb : 0x6a5a48;
  S.push(paint(new THREE.CylinderGeometry(0.45, 0.45, 1.2, 8).rotateX(Math.PI / 2).translate(0, 0, -0.4), 0x2a2522));
  const L = red ? 8.5 : 7.5;
  for (let k = 0; k < 4; k++) {
    const g: THREE.BufferGeometry[] = [];
    g.push(paint(new THREE.BoxGeometry(0.28, L, 0.22).translate(0, L / 2, 0), 0x3a2e24));
    for (let y = 1.6; y < L; y += 0.55) g.push(paint(new THREE.BoxGeometry(1.7, 0.09, 0.08).translate(0.95, y, 0.05), sail));
    for (const x of [0.35, 1.0, 1.75]) g.push(paint(new THREE.BoxGeometry(0.08, L - 1.6, 0.08).translate(x, 0.8 + L / 2, 0.05), sail));
    S.push(mergeGeometries(g)!.rotateZ((k * Math.PI) / 2 + 0.3));
  }
  const sails = mergeGeometries(S)!.translate(hx, hy, hz);
  return { solid: mergeGeometries(P)!, sails };
}

/** Flèche de l'abbaye (32 m) et saint Michel doré, sur le plus haut bâtiment voisin. */
function abbeySpire(x: number, y: number, z: number): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  P.push(paint(new THREE.BoxGeometry(9, 10, 9).translate(x, y + 5, z), 0x9c9a92));
  P.push(paint(new THREE.CylinderGeometry(3.6, 4.4, 8, 8).translate(x, y + 14, z), 0x9c9a92, 0.95));
  P.push(paint(new THREE.ConeGeometry(3.6, 22, 8).translate(x, y + 29, z), 0x5f6468));
  P.push(paint(new THREE.CylinderGeometry(0.25, 0.4, 4, 6).translate(x, y + 42, z), 0xd8b04a));
  P.push(paint(new THREE.BoxGeometry(2.4, 0.3, 0.3).translate(x, y + 42.8, z), 0xd8b04a));
  return mergeGeometries(P)!;
}

/** Le Mont-Saint-Michel vu de loin : rocher de 80 m, remparts, maisons en gradins, abbaye et flèche (170 m). */
function mont(x: number, y: number, z: number): THREE.BufferGeometry[] {
  const P: THREE.BufferGeometry[] = [];
  const prof: [number, number][] = [[140, 0], [132, 9], [112, 18], [94, 32], [76, 46], [62, 57], [50, 68], [40, 76], [26, 80], [0, 80]];
  const rock = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 28).toNonIndexed();
  // Rocher irrégulier : rayon bruité selon l'angle et la hauteur, facettes franches.
  const pa = rock.getAttribute('position');
  const k = (a: number, h: number) => 1 + 0.09 * Math.sin(a * 3 + 1) + 0.07 * Math.sin(a * 7 + h * 0.09) + 0.05 * Math.sin(a * 13 - h * 0.21);
  for (let i = 0; i < pa.count; i++) {
    const px = pa.getX(i), pz = pa.getZ(i), py = pa.getY(i);
    const a = Math.atan2(pz, px);
    const q = k(a, py);
    pa.setXYZ(i, px * q * (1 + 0.15 * Math.cos(a)), py, pz * q);
  }
  rock.computeVertexNormals();
  const painted = paint(rock, 0x7d766a);
  // Bois sur le flanc nord, roche nue ailleurs ; teintes variées par facette.
  const col = painted.getAttribute('color');
  const green = new THREE.Color(0x4c5a3a), stone = new THREE.Color(0x7d766a);
  for (let t = 0; t < pa.count; t += 3) {
    const h = (pa.getY(t) + pa.getY(t + 1) + pa.getY(t + 2)) / 3;
    const nz = (pa.getZ(t) + pa.getZ(t + 1) + pa.getZ(t + 2)) / 3;
    const c = (nz < -20 && h > 10 && h < 62 && hash(t * 0.7) < 0.7 ? green : stone).clone().multiplyScalar(0.82 + 0.36 * hash(t * 1.9));
    for (let v = 0; v < 3; v++) col.setXYZ(t + v, c.r, c.g, c.b);
  }
  P.push(painted.translate(x, y, z));
  // Point du pied ou du flanc : angle `a` compté depuis le sud, vers l'est.
  const at = (a: number, r: number): [number, number] => [x + Math.sin(a) * r, z + Math.cos(a) * r];
  const box = (w: number, h: number, d: number, a: number, px: number, py: number, pz: number, hex: number, k2 = 1) => P.push(paint(new THREE.BoxGeometry(w, h, d).rotateY(a).translate(px, py, pz), hex, k2));
  const roof = (w: number, h: number, d: number, a: number, px: number, py: number, pz: number, hex: number) =>
    P.push(paint(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).scale(w, h, d).rotateY(a).translate(px, py + h / 2, pz), hex));
  // Remparts au pied (sud et est) : courtines droites et tours rondes coiffées.
  const R = 150;
  for (let s = 0; s < 9; s++) {
    const a0 = -0.9 + s * 0.3, a1 = a0 + 0.3;
    const [ax, az] = at(a0, R), [bx, bz] = at(a1, R);
    box(Math.hypot(bx - ax, bz - az) + 2, 13, 5, Math.atan2(-(bz - az), bx - ax), (ax + bx) / 2, y + 6, (az + bz) / 2, 0x97907f);
    if (s % 2 === 0) {
      P.push(paint(new THREE.CylinderGeometry(7, 8.5, 18, 10), 0x8f887a).translate(ax, y + 8, az));
      P.push(paint(new THREE.ConeGeometry(8, 7, 10), 0x4c525a).translate(ax, y + 20.5, az));
    }
  }
  // Village : deux rues en gradins au sud et à l'est, maisons à toit d'ardoise ou de tuile.
  for (let n = 0; n < 70; n++) {
    const a = -0.75 + 2.3 * hash(n * 3.1);
    const lv = hash(n * 5.7);
    const r = 140 - lv * 66;
    const h0 = 4 + lv * 46;
    const [hx, hz] = at(a, r);
    const w = 7 + hash(n * 1.3) * 8, h = 7 + hash(n * 8.9) * 6;
    box(w, h + 8, 7, a, hx, y + h0 + h / 2 - 3, hz, hash(n * 4.4) < 0.5 ? 0xc3b9a4 : 0x9d9482, 0.85 + 0.3 * hash(n * 2.2));
    roof(w + 0.8, 4.5, 8, a, hx, y + h0 + h + 1, hz, hash(n * 6.6) < 0.75 ? 0x474d55 : 0x8a5540);
  }
  // La Merveille : grande muraille nord à contreforts, toit à deux pans.
  box(78, 40, 24, 0, x - 8, y + 70, z - 34, 0x938e82);
  for (let n = 0; n <= 9; n++) box(2.6, 38, 4, 0, x - 45 + n * 8.2, y + 68, z - 47, 0xa29c8e);
  for (let n = 0; n < 9; n++) for (const h of [62, 74, 84]) box(2.2, 4.5, 0.6, 0, x - 41 + n * 8.2, y + h, z - 46.1, 0x2e3136);
  roof(80, 10, 26, 0, x - 8, y + 90, z - 34, 0x545b63);
  // Logis au sud, abbatiale au sommet (nef, chœur gothique à pinacles) et flèche.
  box(46, 30, 16, 0, x - 24, y + 76, z + 26, 0xa59e8d);
  roof(48, 8, 18, 0, x - 24, y + 91, z + 26, 0x4c525a);
  box(62, 26, 20, 0, x - 10, y + 93, z - 4, 0xaaa392);
  for (let n = 0; n < 7; n++) for (const sz of [-1, 1]) box(2.6, 7, 0.6, 0, x - 34 + n * 8, y + 97, z - 4 + sz * 10.2, 0x2e3136);
  roof(64, 12, 22, 0, x - 10, y + 106, z - 4, 0x4c525a);
  P.push(paint(new THREE.CylinderGeometry(12, 12, 30, 9).translate(x + 24, y + 93, z - 4), 0xb2ab99));
  P.push(paint(new THREE.ConeGeometry(12.6, 9, 9).translate(x + 24, y + 112.5, z - 4), 0x4c525a));
  for (let n = 0; n < 9; n++) {
    const a = (n / 9) * Math.PI * 2;
    const px = x + 24 + Math.sin(a) * 13.5, pz = z - 4 + Math.cos(a) * 13.5;
    box(1.6, 30, 1.6, a, px, y + 93, pz, 0xbdb6a4);
    P.push(paint(new THREE.ConeGeometry(1.3, 6, 4), 0xbdb6a4).translate(px, y + 111, pz));
  }
  P.push(abbeySpire(x + 4, y + 108, z - 4));
  // Grève : au-delà du sol dessiné le long de la route, le Mont se dressait sur le vide (blanc).
  // Disque de tangue sous le terrain et les chenaux, teintes variées par secteur.
  const flat = paint(new THREE.RingGeometry(1, 1800, 64, 10).rotateX(-Math.PI / 2).toNonIndexed(), 0xa89a7c);
  const fp = flat.getAttribute('position'), fc = flat.getAttribute('color');
  for (let t = 0; t < fp.count; t += 3) {
    const m = 0.84 + 0.22 * hash(Math.floor(t / 6) * 2.7);
    for (let v = 0; v < 3; v++) fc.setXYZ(t + v, fc.getX(t + v) * m, fc.getY(t + v) * m, fc.getZ(t + v) * m);
  }
  P.push(flat.translate(x, y - 1.4, z));
  return P;
}

// ------------------------------------------------------------------ ouvrages de la BD TOPO

function lighthouse(h: number, seed: number): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const r0 = Math.max(2, h * 0.09), r1 = r0 * 0.72;
  const th = h - 4;
  const banded = seed % 3 !== 0;
  const band = seed % 2 ? 0xc0302a : 0x2a2c30;
  const n = banded ? 4 : 1;
  for (let k = 0; k < n; k++) {
    const y0 = (th * k) / n, y1 = (th * (k + 1)) / n;
    const ra = r0 + ((r1 - r0) * k) / n, rb = r0 + ((r1 - r0) * (k + 1)) / n;
    P.push(paint(new THREE.CylinderGeometry(rb, ra, y1 - y0, 14).translate(0, (y0 + y1) / 2, 0), banded && k % 2 ? band : 0xf2f0ea));
  }
  P.push(paint(new THREE.CylinderGeometry(r1 + 0.7, r1 + 0.7, 0.5, 14).translate(0, th + 0.25, 0), 0x2a2c30));
  P.push(paint(new THREE.CylinderGeometry(r1 * 0.6, r1 * 0.6, 2.4, 12).translate(0, th + 1.7, 0), 0xcfe3e8));
  P.push(paint(new THREE.ConeGeometry(r1 * 0.75, 1.6, 12).translate(0, th + 3.7, 0), banded ? band : 0x2a2c30));
  return mergeGeometries(P)!;
}

/** Moulin-tour normand : fût de pierre légèrement conique, toit en poivrière, porte et lucarne. */
function millTower(h: number): THREE.BufferGeometry {
  const th = h * 0.72;
  return mergeGeometries([
    paint(new THREE.CylinderGeometry(2.45, 3.0, th, 14).translate(0, th / 2, 0), 0xb4a995),
    paint(new THREE.CylinderGeometry(2.62, 2.62, 0.25, 14).translate(0, th + 0.12, 0), 0x6e655a),
    paint(new THREE.ConeGeometry(2.75, h - th, 14).translate(0, th + (h - th) / 2 + 0.2, 0), 0x55504a),
    paint(new THREE.BoxGeometry(1.1, 2.0, 0.2).translate(0, 1.0, 2.95), 0x5a3f2c),
    paint(new THREE.BoxGeometry(0.6, 0.8, 0.2).translate(0, th * 0.66, 2.7), 0x3a3430),
  ])!;
}

/** Les quatre ailes (plan xy, axe z) : vergues et toiles claires à barreaux. */
function millSails(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [paint(new THREE.CylinderGeometry(0.28, 0.28, 1.2, 8).rotateX(Math.PI / 2).translate(0, 0, -0.4), 0x4a3526)];
  for (let k = 0; k < 4; k++) {
    const blade = [
      paint(new THREE.BoxGeometry(0.18, 6.2, 0.14).translate(0, 3.1, 0.05), 0x5a4330),
      paint(new THREE.BoxGeometry(1.25, 4.6, 0.04).translate(0.68, 3.7, 0), 0xe4dcc4),
      ...[1.5, 2.6, 3.7, 4.8, 5.9].map((y) => paint(new THREE.BoxGeometry(1.35, 0.07, 0.08).translate(0.68, y, 0.03), 0x5a4330)),
    ];
    for (const b of blade) P.push(b.rotateZ((k * Math.PI) / 2));
  }
  return mergeGeometries(P)!;
}

function headframe(h: number): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const col = 0x7a3a2a;
  const b0 = 4.5, b1 = 2.6;
  const corner = (sx: number, sz: number, y: number) => V(sx * (b0 + ((b1 - b0) * y) / h), y, sz * (b0 + ((b1 - b0) * y) / h));
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of cs) P.push(beam(corner(sx, sz, 0), corner(sx, sz, h), 0.6, col));
  const levels = Math.max(3, Math.round(h / 7));
  for (let l = 0; l <= levels; l++) {
    const y = (h * l) / levels;
    for (let f = 0; f < 4; f++) {
      const [ax, az] = cs[f], [bx, bz] = cs[(f + 1) % 4];
      P.push(beam(corner(ax, az, y), corner(bx, bz, y), 0.35, col));
      if (l < levels) P.push(beam(corner(ax, az, y), corner(bx, bz, (h * (l + 1)) / levels), 0.22, col));
    }
  }
  // Jambes de force inclinées et molettes au sommet.
  P.push(beam(V(-b1, h * 0.92, -b1), V(-b0 - h * 0.45, 0, 0), 0.7, col));
  P.push(beam(V(-b1, h * 0.92, b1), V(-b0 - h * 0.45, 0, 1.5), 0.7, col));
  for (const z of [-1.2, 1.2]) P.push(paint(new THREE.TorusGeometry(2.4, 0.22, 6, 20).translate(0, h + 1.2, z), 0x3a3a3c));
  P.push(paint(new THREE.BoxGeometry(2 * b1 + 1, 0.8, 2 * b1 + 1).translate(0, h, 0), col, 0.9));
  return mergeGeometries(P)!;
}

function chimney(h: number): THREE.BufferGeometry {
  const P = [paint(new THREE.CylinderGeometry(Math.max(0.9, h * 0.025), Math.max(1.8, h * 0.05), h, 12).translate(0, h / 2, 0), 0x8c4a36)];
  P.push(paint(new THREE.CylinderGeometry(Math.max(1.1, h * 0.03), Math.max(1.1, h * 0.03), 1.4, 12).translate(0, h - 0.7, 0), 0x3a2a24));
  return mergeGeometries(P)!;
}

function wayCross(): THREE.BufferGeometry {
  const g = 0x9a958c;
  return mergeGeometries([
    paint(new THREE.BoxGeometry(1.4, 0.5, 1.4).translate(0, 0.25, 0), g, 0.9),
    paint(new THREE.BoxGeometry(0.6, 1.2, 0.6).translate(0, 1.1, 0), g),
    paint(new THREE.BoxGeometry(0.24, 2.4, 0.24).translate(0, 2.9, 0), g),
    paint(new THREE.BoxGeometry(1.1, 0.22, 0.22).translate(0, 3.5, 0), g),
  ])!;
}

/** Antenne-relais (0.22.42) : pylône en treillis triangulaire galvanisé, panneaux sur trois faces ;
 * au-delà de 50 m, tour hertzienne en béton surmontée d'un mât rouge et blanc. */
function relayMast(h: number): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const steel = 0x9ea3a6;
  if (h > 50) {
    const sh = h * 0.62;
    P.push(paint(new THREE.CylinderGeometry(3.2, 4.4, sh, 16).translate(0, sh / 2, 0), 0xe6e3dc));
    P.push(paint(new THREE.CylinderGeometry(5.2, 5.2, 4.5, 16).translate(0, sh + 2.25, 0), 0xd8d6d0));
    P.push(paint(new THREE.CylinderGeometry(5.5, 5.5, 0.6, 16).translate(0, sh + 4.8, 0), 0x6a6c70));
    const mh = h - sh - 5;
    const n = 6;
    for (let k = 0; k < n; k++) {
      const y0 = sh + 5 + (mh * k) / n;
      P.push(paint(new THREE.CylinderGeometry(0.55, 0.7, mh / n, 8).translate(0, y0 + mh / n / 2, 0), k % 2 ? 0xf2f2ee : 0xc8342c));
    }
    return mergeGeometries(P)!;
  }
  const b0 = Math.max(1.6, h * 0.075), b1 = 0.45;
  const at = (k: number, y: number) => {
    const r = b0 + ((b1 - b0) * y) / h;
    const a = (k * Math.PI * 2) / 3;
    return V(Math.cos(a) * r, y, Math.sin(a) * r);
  };
  for (let k = 0; k < 3; k++) P.push(beam(at(k, 0), at(k, h), 0.16, steel));
  const lv = Math.max(4, Math.round(h / 3.2));
  for (let l = 0; l < lv; l++) {
    const y0 = (h * l) / lv, y1 = (h * (l + 1)) / lv;
    for (let k = 0; k < 3; k++) {
      P.push(beam(at(k, y1), at((k + 1) % 3, y1), 0.07, steel));
      P.push(beam(at(k, y0), at((k + 1) % 3, y1), 0.06, steel));
    }
  }
  // Plateforme et trois secteurs de panneaux, câbles qui descendent en gaine.
  P.push(paint(new THREE.CylinderGeometry(1.5, 1.5, 0.12, 6).translate(0, h - 2.6, 0), steel));
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3 + Math.PI / 3;
    for (const o of [-0.45, 0.45]) {
      const g = new THREE.BoxGeometry(0.32, 2.2, 0.14).rotateY(-a + o * 0.2);
      g.translate(Math.cos(a) * 1.35 + Math.cos(a + Math.PI / 2) * o, h - 1.3, Math.sin(a) * 1.35 + Math.sin(a + Math.PI / 2) * o);
      P.push(paint(g, 0xeeeeea));
    }
  }
  P.push(paint(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 5).translate(0, h + 1.2, 0), steel));
  // Clôture du pied et armoire technique.
  P.push(paint(new THREE.BoxGeometry(1.6, 1.8, 0.9).translate(b0 + 1.6, 0.9, 0), 0xc9c6bd));
  return mergeGeometries(P)!;
}

/** Puits de pétrole à balancier (« tête de cheval », 0.22.42) : partie fixe ; le balancier tourne. */
function pumpBase(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const blue = 0x2f5d8a, grey = 0x5b5e60;
  P.push(paint(new THREE.BoxGeometry(2.4, 0.4, 9).translate(0, 0.2, 0), 0x8f8a80));
  for (const sx of [-1, 1]) {
    P.push(beam(V(sx * 0.9, 0.4, -1.6), V(sx * 0.18, 4.6, 0), 0.22, blue));
    P.push(beam(V(sx * 0.9, 0.4, 1.4), V(sx * 0.18, 4.6, 0), 0.22, blue));
  }
  // Réducteur, manivelles et moteur à l'arrière.
  P.push(paint(new THREE.BoxGeometry(1.2, 1.3, 1.5).translate(0, 1.05, 3.1), grey));
  P.push(paint(new THREE.BoxGeometry(0.8, 0.7, 1.1).translate(0, 0.75, 4.3), blue));
  // Tête de puits.
  P.push(paint(new THREE.CylinderGeometry(0.18, 0.25, 1.2, 8).translate(0, 1, -3.9), grey));
  return mergeGeometries(P)!;
}

/** Balancier : pivot à l'origine (sommet du chevalet), tête de cheval vers −z, contrepoids vers +z. */
function pumpBeam(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const blue = 0x2f5d8a;
  P.push(paint(new THREE.BoxGeometry(0.42, 0.55, 6.4).translate(0, 0, -0.4), blue));
  const head = new THREE.CylinderGeometry(1.5, 1.5, 0.5, 12, 1, false, Math.PI * 0.75, Math.PI * 0.5).rotateZ(Math.PI / 2);
  head.translate(0, -0.35, -2.75);
  P.push(paint(head, 0x3a6c98));
  P.push(paint(new THREE.BoxGeometry(0.06, 3.6, 0.06).translate(0, -2.2, -4.15), 0x2a2a2a));
  for (const sx of [-1, 1]) P.push(paint(new THREE.BoxGeometry(0.14, 1.9, 0.5).translate(sx * 0.35, -1.0, 2.6), 0x4a4d50));
  return mergeGeometries(P)!;
}

/** Poste de transformation de bord de route (0.22.42) : cabine maçonnée, toit débordant, porte métallique. */
function transfoCabin(): THREE.BufferGeometry {
  return mergeGeometries([
    paint(new THREE.BoxGeometry(2.2, 2.4, 2.0).translate(0, 1.2, 0), 0xd2c9b4),
    paint(new THREE.BoxGeometry(2.5, 0.16, 2.3).translate(0, 2.48, 0), 0x6b6862),
    paint(new THREE.BoxGeometry(0.9, 1.9, 0.04).translate(0.3, 0.95, 1.01), 0x7d8a86),
    paint(new THREE.BoxGeometry(0.3, 0.3, 0.03).translate(-0.6, 1.8, 1.01), 0xe2c43a),
  ])!;
}

/** Menhir : bloc de granit irrégulier, plus haut que large. */
function menhir(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.82 + 0.3 * Math.abs(Math.sin(x * 5.1 + y * 3.7 + z * 4.3));
    p.setXYZ(i, x * 0.42 * n, (y + 1) * 0.5 * (0.9 + 0.2 * Math.abs(Math.cos(x * 3 + z * 2))), z * 0.28 * n);
  }
  g.computeVertexNormals();
  return paint(g, 0x8e8a82);
}

function hash(k: number): number {
  const s = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Monuments et ouvrages d'un parcours. */
export function buildMonuments(ctx: MonumentCtx): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const lattice: THREE.BufferGeometry[] = [];
  const toXZ = ctx.origine ? proj(ctx.origine) : null;
  const place = (g: THREE.BufferGeometry, x: number, z: number, yaw = 0, y?: number) => g.rotateY(yaw).translate(x, y ?? ctx.groundAt(x, z) - 0.3, z);
  if (toXZ) {
    for (const s of SPOTS[ctx.id] ?? []) {
      const [x, z] = toXZ(s.lon, s.lat);
      let yaw = 0;
      if (s.toward) {
        const [tx, tz] = toXZ(...s.toward);
        // Axe local +z vers le point visé.
        yaw = Math.atan2(tx - x, tz - z);
      }
      if (s.kind === 'chaillot') {
        const mine = monumentClaims(ctx.id, ctx.origine);
        for (const b of ctx.buildings ?? []) if (mine(b)) solid.push(...chaillot(b, ctx.groundAt));
      } else if (s.kind === 'iena') {
        const water = ctx.groundAt(x, z);
        const ends = [-85, 85].map((d) => ctx.groundAt(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d));
        solid.push(iena(water, Math.max(water + 6, (ends[0] + ends[1]) / 2 + 0.3)).rotateY(yaw - Math.PI / 2).translate(x, 0, z));
      } else if (s.kind === 'arc') {
        solid.push(place(arcGeometry(), x, z, yaw));
        solid.push(etoile(x, z, ctx.groundAt));
      }
      else if (s.kind === 'strasbourg') solid.push(place(spireGeometry({ lon: s.lon, lat: s.lat, w: 17, tower: 66, total: 142, gothic: true, color: 0xb9735a }), x, z, 1.09, ctx.groundAt(x, z) - 0.5));
      else if (s.kind === 'garde') solid.push(place(garde(), x, z, yaw, ctx.groundAt(x, z) - 0.5));
      else if (s.kind === 'sacre-coeur') solid.push(place(sacreCoeur(), x, z, yaw, ctx.groundAt(x, z) - 1.5));
      else if (s.kind === 'moulin-rouge' || s.kind === 'moulin') {
        const red = s.kind === 'moulin-rouge';
        const m = windmill(red);
        let y = ctx.groundAt(x, z) - 0.2;
        if (!red) {
          // Moulin Radet : sur le toit du restaurant d'angle (bâtiment BD TOPO le plus proche, à 15 m au plus).
          let best: Building | null = null;
          let bd = 15;
          for (const b of ctx.buildings ?? []) {
            const k = b.pts.length / 2;
            let sx = 0, sz = 0;
            for (let j = 0; j < k; j++) { sx += b.pts[2 * j]; sz += b.pts[2 * j + 1]; }
            const dd = Math.hypot(sx / k - x, sz / k - z);
            if (dd < bd) { bd = dd; best = b; }
          }
          if (best) y += (best.eave ?? best.h) - 3.5;
        }
        solid.push(place(m.solid, x, z, yaw, y));
        const mesh = new THREE.Mesh(m.sails.rotateY(yaw).translate(x, y, z), new THREE.MeshLambertMaterial({ vertexColors: true }));
        mesh.name = 'ailes-moulin';
        mesh.castShadow = true;
        out.push(mesh);
      }
      else if (s.kind === 'liberte') solid.push(place(liberty(), x, z, yaw + Math.PI / 2));
      else if (s.kind === 'eiffel' || s.kind === 'tour-metal') {
        const t = s.kind === 'eiffel' ? eiffel() : metalTower();
        const y = ctx.groundAt(x, z) - 0.3;
        // Tour Eiffel : faces vers le Trocadéro et le Champ de Mars (sans le quart de tour).
        const turn = s.kind === 'eiffel' ? yaw : yaw + Math.PI / 4;
        lattice.push(t.lattice.rotateY(turn).translate(x, y, z));
        solid.push(t.solid.rotateY(turn).translate(x, y, z));
      } else if (s.kind === 'fourviere' || s.kind === 'abbaye') {
        // Bâtiment BD TOPO le plus haut à moins de 60 m du point.
        let best: Building | null = null;
        let bx = 0, bz = 0;
        for (const b of ctx.buildings ?? []) {
          const m = b.pts.length / 2;
          let sx = 0, sz = 0;
          for (let k = 0; k < m; k++) { sx += b.pts[2 * k]; sz += b.pts[2 * k + 1]; }
          sx /= m; sz /= m;
          if (Math.hypot(sx - x, sz - z) < 60 && (!best || b.h > best.h)) { best = b; bx = sx; bz = sz; }
        }
        if (s.kind === 'fourviere' && best) solid.push(...basilicaTowers(best, ctx.groundAt));
        if (s.kind === 'abbaye') {
          if (best) solid.push(abbeySpire(bx, ctx.groundAt(bx, bz) + (best.ridge ?? best.h) - 2, bz));
          else {
            // Hors de la zone bâtie du parcours (vue lointaine) : le rocher (le relief de la baie
            // ne le contient pas), remparts, village en gradins et abbaye au sommet.
            solid.push(...mont(x, ctx.groundAt(x, z) - 1, z));
          }
        }
      }
    }
    // Alignements de menhirs : rangées parallèles, pierres plus hautes à l'ouest.
    const al = ALIGNMENTS[ctx.id];
    if (al) {
      const stone = menhir();
      const mats: THREE.Matrix4[] = [];
      let k = 0;
      for (const [lo0, la0, lo1, la1, rows, width] of al) {
        const [x0, z0] = toXZ(lo0, la0);
        const [x1, z1] = toXZ(lo1, la1);
        const L = Math.hypot(x1 - x0, z1 - z0);
        const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
        for (let r = 0; r < rows; r++) {
          const off = (r / Math.max(1, rows - 1) - 0.5) * width;
          for (let s = 0; s < L; s += 7 + hash(k++) * 5) {
            const t = s / L;
            const x = x0 + ux * s - uz * off + (hash(k++) - 0.5) * 2;
            const z = z0 + uz * s + ux * off + (hash(k++) - 0.5) * 2;
            if (ctx.nearRoad(x, z, 4) || !ctx.free(x, z)) continue;
            const hgt = (3.2 - 2.3 * t) * (0.6 + 0.6 * hash(k++));
            const m = new THREE.Matrix4().compose(V(x, ctx.groundAt(x, z) - 0.15, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(ux, uz) + (hash(k++) - 0.5) * 0.6), V(hgt * 0.55, hgt, hgt * 0.55));
            mats.push(m);
          }
        }
      }
      if (mats.length) {
        // 0.22.0 : par cases de 400 m (`userData.far` : masquées au-delà de 700 m par le monde) ;
        // avant, un seul lot de 190 k triangles dessiné en entier dès qu'un menhir était en vue.
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
        const cells = new Map<string, THREE.Matrix4[]>();
        for (const m of mats) {
          const key = `${Math.floor(m.elements[12] / 400)},${Math.floor(m.elements[14] / 400)}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key)!.push(m);
        }
        for (const list of cells.values()) {
          const im = new THREE.InstancedMesh(stone, mat, list.length);
          list.forEach((m, i) => im.setMatrixAt(i, m));
          im.computeBoundingSphere();
          im.name = 'menhirs';
          im.castShadow = true;
          im.receiveShadow = true;
          im.userData.far = 700;
          out.push(im);
        }
      }
    }
  }
  // Ouvrages de la BD TOPO.
  const crosses: THREE.Matrix4[] = [];
  const cabins: THREE.Matrix4[] = [];
  const pumps: [number, number, number][] = [];
  let seed = 1;
  for (const o of ctx.ouvrages ?? []) {
    const [kind, x, z, h] = o as [string, number, number, number];
    seed++;
    if (kind === 'phare') solid.push(place(lighthouse(Math.max(12, Math.min(70, h)), seed), x, z));
    else if (kind === 'moulin') {
      // Ailes tournées vers la route (cap donné par ouvrages.py), tournant lentement.
      const face = Number(o[4] ?? -Math.PI / 2), y = ctx.groundAt(x, z);
      solid.push(place(millTower(h), x, z, face));
      const sails = new THREE.Mesh(millSails(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      sails.position.set(x + Math.sin(face) * 3.2, y + h * 0.68, z + Math.cos(face) * 3.2);
      sails.rotation.order = 'YXZ';
      sails.rotation.y = face;
      sails.name = 'ailes';
      sails.onBeforeRender = () => {
        sails.rotation.z = (performance.now() / 1000) * 0.5;
        sails.updateMatrixWorld();
      };
      out.push(sails);
    }
    else if (kind === 'chevalement') solid.push(place(headframe(Math.max(18, Math.min(60, h))), x, z, hash(seed) * Math.PI));
    else if (kind === 'cheminee') solid.push(place(chimney(Math.max(15, Math.min(90, h))), x, z));
    else if (kind === 'antenne') {
      // Antennes sur les toits (bâti) ou trop basses : ignorées (le relief ne porte pas le toit).
      if (ctx.id !== 'paris' && ctx.id !== 'montmartre' && h >= 12 && ctx.free(x, z) && !ctx.nearRoad(x, z, 6)) solid.push(place(relayMast(Math.min(110, h)), x, z, hash(seed) * 2));
    } else if (kind === 'puits') {
      if (ctx.free(x, z) && !ctx.nearRoad(x, z, 8)) pumps.push([x, z, hash(seed) * 6.28]);
    } else if (kind === 'transfo') {
      if (ctx.free(x, z) && !ctx.nearRoad(x, z, 2.5)) cabins.push(new THREE.Matrix4().compose(V(x, ctx.groundAt(x, z) - 0.05, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), hash(seed) * 6.28), V(1, 1, 1)));
    }
    else if (kind === 'croix' && !ctx.nearRoad(x, z, 3)) crosses.push(new THREE.Matrix4().compose(V(x, ctx.groundAt(x, z) - 0.1, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), hash(seed) * 6.28), V(1, 1, 1)));
  }
  if (cabins.length) {
    const im = new THREE.InstancedMesh(transfoCabin(), new THREE.MeshLambertMaterial({ vertexColors: true }), cabins.length);
    cabins.forEach((m, i) => im.setMatrixAt(i, m));
    im.computeBoundingSphere();
    im.name = 'transformateurs';
    im.castShadow = true;
    im.receiveShadow = true;
    im.userData.far = 500;
    out.push(im);
  }
  if (pumps.length) {
    // Balanciers : matrices recalculées seulement quand le maillage est dessiné (onBeforeRender).
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const base = new THREE.InstancedMesh(pumpBase(), mat, pumps.length);
    const arm = new THREE.InstancedMesh(pumpBeam(), mat, pumps.length);
    const q = new THREE.Quaternion(), qt = new THREE.Quaternion(), m = new THREE.Matrix4(), one = V(1, 1, 1), X = V(1, 0, 0), Y = V(0, 1, 0);
    const at = pumps.map(([x, z, r]) => ({ p: V(x, ctx.groundAt(x, z), z), r, ph: r * 3.1 }));
    at.forEach((a, i) => {
      base.setMatrixAt(i, m.compose(a.p, q.setFromAxisAngle(Y, a.r), one));
    });
    const place = () => {
      const t = performance.now() / 1000;
      at.forEach((a, i) => {
        q.setFromAxisAngle(Y, a.r).multiply(qt.setFromAxisAngle(X, Math.sin(t * 0.85 + a.ph) * 0.32));
        const pv = V(0, 4.75, 0).applyAxisAngle(Y, a.r).add(a.p);
        arm.setMatrixAt(i, m.compose(pv, q, one));
      });
      arm.instanceMatrix.needsUpdate = true;
    };
    place();
    base.computeBoundingSphere();
    arm.computeBoundingSphere();
    if (arm.boundingSphere) arm.boundingSphere.radius += 8;
    arm.onBeforeRender = place;
    base.name = 'puits';
    arm.name = 'puits-balanciers';
    for (const im of [base, arm]) {
      im.castShadow = true;
      im.receiveShadow = true;
      im.userData.far = 900;
      out.push(im);
    }
  }
  if (crosses.length) {
    const im = new THREE.InstancedMesh(wayCross(), new THREE.MeshLambertMaterial({ vertexColors: true }), crosses.length);
    crosses.forEach((m, i) => im.setMatrixAt(i, m));
    im.name = 'calvaires';
    im.castShadow = true;
    out.push(im);
  }
  if (solid.length) {
    const mesh = new THREE.Mesh(mergeGeometries(solid)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'monuments';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.push(mesh);
  }
  if (lattice.length) {
    const mesh = new THREE.Mesh(mergeGeometries(lattice)!, latticeMaterial(0x9a744c, 3.2));
    mesh.name = 'treillis';
    out.push(mesh);
  }
  return out;
}

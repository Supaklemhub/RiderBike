// RiderBike — repères des villages (0.8.44) : clochers, mairies, châteaux d'eau, d'après la BD TOPO
// et le LiDAR HD (`outils/parcours/lidar.py`, champ `reperes` de parcours.json).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Building } from './course';
import { solidColor } from './compact';

/**
 * ['eglise', bâtiment, x, z, demi-largeur u, demi-largeur v, angle, haut des murs, pointe, 'fleche' | 'dome' (facultatif)]
 * ['mairie', bâtiment, x, z (façade côté route), nx, nz (normale vers la route)]
 * ['eau', x, z, rayon de la cuve, hauteur, forme?]   — hauteurs depuis le sol (m) ; forme 'colonne' | 'tulipe' (0.8.52).
 */
export type Landmark = (string | number)[];

type V3 = [number, number, number];

class Mesher {
  pos: number[] = [];
  col: number[] = [];
  tri(a: V3, b: V3, c: V3, k: THREE.Color): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(k.r, k.g, k.b);
  }
  quad(a: V3, b: V3, c: V3, d: V3, k: THREE.Color): void {
    this.tri(a, b, c, k);
    this.tri(a, c, d, k);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Points d'un clocher (tour, abat-sons, corniche, flèche) dans le repère monde. Pur, testé. */
export function steeple(m: Mesher, x: number, z: number, hu: number, hv: number, ang: number, y0: number, wall: number, top: number, dome = false): void {
  const ux = Math.cos(ang);
  const uz = Math.sin(ang);
  const P = (a: number, b: number, y: number): V3 => [x + ux * a - uz * b, y, z + uz * a + ux * b];
  const stone = new THREE.Color(0xd8c9a8);
  const dark = new THREE.Color(0x2a2622);
  const corn = new THREE.Color(0xe6dcc4);
  const spireTall = top - wall > 3;
  const spire = new THREE.Color(spireTall ? 0x5d636b : 0xa8694c);
  // Murs (faces vers l'extérieur, sens antihoraire vu de dehors).
  const c: [number, number][] = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]];
  for (let k = 0; k < 4; k++) {
    const [a0, b0] = c[k];
    const [a1, b1] = c[(k + 1) % 4];
    m.quad(P(a0, b0, y0), P(a0, b0, wall), P(a1, b1, wall), P(a1, b1, y0), stone);
    // Abat-sons : deux baies sombres en haut de chaque face, à peine en saillie.
    const na = (b1 - b0) === 0 ? Math.sign(a0) : 0;
    const nb = (a1 - a0) === 0 ? 0 : Math.sign(b0);
    const out = 0.04;
    const len = Math.hypot(a1 - a0, b1 - b0);
    const bayH = Math.min(2.4, (wall - y0) * 0.16);
    for (const f of [0.3, 0.7]) {
      if (len < 3 && f === 0.7) continue;
      const fm = len < 3 ? 0.5 : f;
      const w = Math.min(0.9, len * 0.14);
      const ca = a0 + (a1 - a0) * fm;
      const cb = b0 + (b1 - b0) * fm;
      const da = ((a1 - a0) / len) * w;
      const db = ((b1 - b0) / len) * w;
      const yb = wall - 0.9 - bayH;
      m.quad(P(ca - da + na * out, cb - db + nb * out, yb), P(ca - da + na * out, cb - db + nb * out, yb + bayH), P(ca + da + na * out, cb + db + nb * out, yb + bayH), P(ca + da + na * out, cb + db + nb * out, yb), dark);
    }
  }
  // Corniche : bandeau débordant de 0,25 m sous la flèche.
  const e = 0.25;
  const ce: [number, number][] = [[-hu - e, -hv - e], [hu + e, -hv - e], [hu + e, hv + e], [-hu - e, hv + e]];
  for (let k = 0; k < 4; k++) {
    const [a0, b0] = ce[k];
    const [a1, b1] = ce[(k + 1) % 4];
    m.quad(P(a0, b0, wall - 0.35), P(a0, b0, wall), P(a1, b1, wall), P(a1, b1, wall - 0.35), corn);
  }
  if (dome) {
    domeTop(m, x, z, Math.min(hu, hv) + 0.15, wall, top);
    m.quad(P(ce[0][0], ce[0][1], wall), P(ce[1][0], ce[1][1], wall), P(ce[2][0], ce[2][1], wall), P(ce[3][0], ce[3][1], wall), corn);
    return;
  }
  // Flèche (ardoise) ou toit bas en tuiles : pyramide jusqu'à la pointe.
  const apex = P(0, 0, top);
  for (let k = 0; k < 4; k++) {
    const [a0, b0] = ce[k];
    const [a1, b1] = ce[(k + 1) % 4];
    m.tri(P(a0, b0, wall), apex, P(a1, b1, wall), spire);
  }
  m.quad(P(ce[0][0], ce[0][1], wall), P(ce[1][0], ce[1][1], wall), P(ce[2][0], ce[2][1], wall), P(ce[3][0], ce[3][1], wall), corn);
}

/**
 * Dôme d'ardoise et lanternon (0.8.50 ; La Brède depuis 0.8.54, photo de l'utilisateur : épaulement, dôme jusqu'aux
 * deux tiers, lanternon ajouré, petit toit, boule et croix). Profil tourné, couleur par bande.
 */
function domeTop(m: Mesher, x: number, z: number, R: number, wall: number, top: number): void {
  const H = top - wall;
  const slate = new THREE.Color(0x4f5862);
  const slateHi = new THREE.Color(0x66707a);
  const stone = new THREE.Color(0xd8c9a8);
  const dark = new THREE.Color(0x1d1b19);
  const lead = new THREE.Color(0x3d444c);
  // Profil (rayon, hauteur au-dessus des murs, couleur, ajouré ?).
  const prof: [number, number, THREE.Color, boolean][] = [];
  prof.push([R, 0, stone, false], [R, 0.06 * H, stone, false]);
  const Hd = 0.56 * H;
  for (let k = 0; k <= 7; k++) {
    const f = (k / 7) * (Math.PI / 2) * 0.86;
    prof.push([R * Math.cos(f) * (1 + 0.04 * Math.sin(2 * f)), 0.06 * H + Hd * Math.sin(f), k < 4 ? slate : slateHi, false]);
  }
  const yL = 0.06 * H + Hd * Math.sin((Math.PI / 2) * 0.86);
  const rL = Math.max(0.45, R * 0.3);
  prof.push([rL, yL, stone, false], [rL, yL + 0.04 * H, stone, false], [rL, yL + 0.2 * H, stone, true], [rL * 1.25, yL + 0.21 * H, lead, false], [rL * 0.15, yL + 0.3 * H, lead, false], [0.06, yL + 0.3 * H, lead, false], [0.06, H - 0.35, lead, false]);
  const SEG = 16;
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0, c0, open] = prof[i];
    const [r1, y1] = prof[i + 1];
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2, a1 = ((k + 1) / SEG) * Math.PI * 2;
      const p = (r: number, a: number, y: number): V3 => [x + Math.cos(a) * r, wall + y, z + Math.sin(a) * r];
      const col = open && k % 2 === 0 ? dark : c0;
      m.quad(p(r0, a0, y0), p(r1, a0, y1), p(r1, a1, y1), p(r0, a1, y0), col);
    }
  }
  // Boule et croix.
  const yb = top - 0.35;
  const b = 0.22;
  const gold = new THREE.Color(0x8a7a52);
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
    const p = (a: number, y: number, r: number): V3 => [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
    m.quad(p(a0, yb - b, 0.01), p(a0, yb, b), p(a1, yb, b), p(a1, yb - b, 0.01), gold);
    m.quad(p(a0, yb, b), p(a0, yb + b, 0.01), p(a1, yb + b, 0.01), p(a1, yb, b), gold);
  }
  const cr = (ax: number, az: number, y0: number, y1: number, w: number) => {
    m.quad([x - az * w, y0, z + ax * w], [x - az * w, y1, z + ax * w], [x + az * w, y1, z - ax * w], [x + az * w, y0, z - ax * w], dark);
    m.quad([x + az * w, y0, z - ax * w], [x + az * w, y1, z - ax * w], [x - az * w, y1, z + ax * w], [x - az * w, y0, z + ax * w], dark);
  };
  cr(1, 0, yb + b, yb + b + 1.3, 0.05);
  cr(0, 1, yb + b, yb + b + 1.3, 0.05);
  // Traverse de la croix.
  m.quad([x - 0.4, yb + b + 0.85, z], [x - 0.4, yb + b + 0.95, z], [x + 0.4, yb + b + 0.95, z], [x + 0.4, yb + b + 0.85, z], dark);
  m.quad([x + 0.4, yb + b + 0.85, z], [x + 0.4, yb + b + 0.95, z], [x - 0.4, yb + b + 0.95, z], [x - 0.4, yb + b + 0.85, z], dark);
}

/**
 * Château d'eau (0.8.50) : socle, fût cannelé, évasement en tulipe, cuve à bandeau de petites baies,
 * corniche, toit en dôme bas (relevé LiDAR de Castres : 1,8 m de flèche), antennes relais sur la cuve.
 * Béton crème, coulures plus sombres sous la cuve.
 */
function waterTower(x: number, z: number, r: number, h: number, y0: number): THREE.BufferGeometry {
  const m = new Mesher();
  const rc = Math.max(1.5, r * 0.3);
  const base = new THREE.Color(0xd9d3c6);
  const band = new THREE.Color(0xc4bdae);
  const dark = new THREE.Color(0x2b2a28);
  const SEG = 36;
  // Profil : [rayon, hauteur, cannelé ?, couleur, baies ?]
  const prof: [number, number, boolean, THREE.Color, boolean][] = [
    [rc * 1.35, -1.5, false, band, false],
    [rc * 1.35, 1.2, false, band, false],
    [rc * 1.05, 1.25, true, base, false],
    [rc, h * 0.6, true, base, false],
  ];
  // Tulipe : du fût à la cuve, courbe concave.
  for (let k = 1; k <= 6; k++) {
    const t = k / 6;
    prof.push([rc + (r - rc) * (1 - Math.cos((t * Math.PI) / 2)) ** 0.8, h * (0.6 + 0.14 * Math.sin((t * Math.PI) / 2)), false, base, false]);
  }
  prof.push(
    [r, h * 0.86, false, base, false],
    [r, h * 0.875, false, band, false],
    [r, h * 0.905, false, base, true],
    [r, h * 0.92, false, base, false],
    [r * 1.04, h * 0.925, false, band, false],
    [r * 1.04, h * 0.955, false, band, false],
    [r * 0.98, h * 0.957, false, base, false],
  );
  for (let k = 1; k <= 5; k++) {
    const f = (k / 5) * (Math.PI / 2);
    prof.push([r * 0.98 * Math.cos(f) + 0.01, h * 0.957 + h * 0.043 * Math.sin(f), false, base, false]);
  }
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, ya, fl0, c0, win] = prof[i];
    const [r1, yb, fl1] = prof[i + 1];
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2, a1 = ((k + 1) / SEG) * Math.PI * 2;
      const rr = (r: number, a: number, fl: boolean) => r * (fl ? 1 + 0.035 * Math.cos(12 * a) : 1);
      const p = (r: number, a: number, y: number, fl: boolean): V3 => [x + Math.cos(a) * rr(r, a, fl), y0 + y, z + Math.sin(a) * rr(r, a, fl)];
      // Coulures : quelques traînées plus sombres sous la cuve.
      const streak = ya > h * 0.3 && ya < h * 0.74 && Math.sin(k * 2.39 + 1.3) > 0.55 ? 0.88 : 1;
      const col = win && k % 3 === 0 ? dark : c0.clone().multiplyScalar(streak);
      m.quad(p(r0, a0, ya, fl0), p(r1, a0, yb, fl1), p(r1, a1, yb, fl1), p(r0, a1, ya, fl0), col);
    }
  }
  // Antennes relais : trois panneaux fixés contre la cuve.
  const ant = new THREE.Color(0x9a9a96);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    const cx = x + Math.cos(a) * (r + 0.2), cz = z + Math.sin(a) * (r + 0.2);
    const yb = y0 + h * 0.865, yt = y0 + h * 0.945;
    const w = 0.22, d = 0.1;
    const tx = -Math.sin(a), tz = Math.cos(a);
    const P = (s: number, t: number, y: number): V3 => [cx + tx * w * s + Math.cos(a) * d * t, y, cz + tz * w * s + Math.sin(a) * d * t];
    m.quad(P(-1, 1, yb), P(-1, 1, yt), P(1, 1, yt), P(1, 1, yb), ant);
    m.quad(P(1, -1, yb), P(1, -1, yt), P(-1, -1, yt), P(-1, -1, yb), ant);
    m.quad(P(1, 1, yb), P(1, 1, yt), P(1, -1, yt), P(1, -1, yb), ant);
    m.quad(P(-1, -1, yb), P(-1, -1, yt), P(-1, 1, yt), P(-1, 1, yb), ant);
  }
  return m.geometry();
}

/**
 * Château d'eau en colonne (0.8.52, photo de Castres-Gironde) : fût cylindrique lisse crème, joint
 * sombre aux 3/4, petites baies carrées superposées, haute baie sous le joint, corniche,
 * garde-corps et couronne d'antennes relais au sommet, mât au centre (pointe = hauteur relevée).
 */
function columnTower(x: number, z: number, r: number, h: number, y0: number): THREE.BufferGeometry {
  const m = new Mesher();
  const cream = new THREE.Color(0xcbc2b2);
  const shade = new THREE.Color(0xbdb4a4);
  const dark = new THREE.Color(0x2e2d2b);
  const grey = new THREE.Color(0x8d8f8e);
  const metal = new THREE.Color(0xa9aba8);
  const SEG = 40;
  const top = h - 2.6;
  const ring = (ra: number, ya: number, rb: number, yb: number, col: (k: number) => THREE.Color) => {
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2, a1 = ((k + 1) / SEG) * Math.PI * 2;
      const p = (rr: number, a: number, y: number): V3 => [x + Math.cos(a) * rr, y0 + y, z + Math.sin(a) * rr];
      m.quad(p(ra, a0, ya), p(rb, a0, yb), p(rb, a1, yb), p(ra, a1, ya), col(k));
    }
  };
  const jy = top * 0.76;
  // Socle gris (porte), fût, joint, haut du fût, corniche légère, toit plat.
  ring(r + 0.05, -1.5, r + 0.05, 2.4, () => grey);
  ring(r, 2.4, r, jy - 0.12, () => cream);
  ring(r, jy - 0.12, r - 0.03, jy, () => dark);
  ring(r - 0.03, jy, r, jy + 0.1, () => dark);
  ring(r, jy + 0.1, r, top - 0.5, () => cream);
  ring(r, top - 0.5, r + 0.12, top - 0.35, () => shade);
  ring(r + 0.12, top - 0.35, r + 0.12, top, () => shade);
  ring(r + 0.12, top, 0.01, top, () => grey);
  // Baies : deux files opposées de petites fenêtres carrées, une haute baie au-dessus du joint.
  const win = (a: number, y: number, w: number, hh: number) => {
    const cx = x + Math.cos(a) * (r + 0.03), cz = z + Math.sin(a) * (r + 0.03);
    const tx = -Math.sin(a), tz = Math.cos(a);
    m.quad([cx - tx * w, y0 + y, cz - tz * w], [cx - tx * w, y0 + y + hh, cz - tz * w], [cx + tx * w, y0 + y + hh, cz + tz * w], [cx + tx * w, y0 + y, cz + tz * w], dark);
  };
  for (const a of [0.6, 0.6 + Math.PI]) {
    for (let y = 6; y < jy - 3; y += Math.max(4.5, (jy - 8) / 6)) win(a, y, 0.32, 0.6);
    win(a, jy + 0.6, 0.4, 2.2);
  }
  // Garde-corps : montants et lisse.
  const rr = r + 0.02;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const cx = x + Math.cos(a) * rr, cz = z + Math.sin(a) * rr;
    m.quad([cx - 0.03, y0 + top, cz], [cx - 0.03, y0 + top + 1.1, cz], [cx + 0.03, y0 + top + 1.1, cz], [cx + 0.03, y0 + top, cz], metal);
    m.quad([cx + 0.03, y0 + top, cz], [cx + 0.03, y0 + top + 1.1, cz], [cx - 0.03, y0 + top + 1.1, cz], [cx - 0.03, y0 + top, cz], metal);
  }
  ring(rr, top + 1.02, rr, top + 1.1, () => metal);
  ring(rr - 0.01, top + 1.1, rr - 0.01, top + 1.02, () => metal);
  // Antennes relais : panneaux verticaux tout autour du bord, dépassant le garde-corps.
  const n = Math.max(8, Math.round(r * 1.8));
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + 0.2 * Math.sin(k * 3.1);
    const cx = x + Math.cos(a) * (r + 0.25), cz = z + Math.sin(a) * (r + 0.25);
    const yb = y0 + top - 1.4 - (k % 3) * 0.3, yt = y0 + h - 0.6 - (k % 2) * 0.5;
    const w = 0.24, d = 0.1;
    const tx = -Math.sin(a), tz = Math.cos(a);
    const P = (s: number, t: number, y: number): V3 => [cx + tx * w * s + Math.cos(a) * d * t, y, cz + tz * w * s + Math.sin(a) * d * t];
    m.quad(P(-1, 1, yb), P(-1, 1, yt), P(1, 1, yt), P(1, 1, yb), grey);
    m.quad(P(1, -1, yb), P(1, -1, yt), P(-1, -1, yt), P(-1, -1, yb), grey);
    m.quad(P(1, 1, yb), P(1, 1, yt), P(1, -1, yt), P(1, -1, yb), grey);
    m.quad(P(-1, -1, yb), P(-1, -1, yt), P(-1, 1, yt), P(-1, 1, yb), grey);
  }
  // Mât central.
  const w = 0.06;
  m.quad([x - w, y0 + top, z], [x - w, y0 + h, z], [x + w, y0 + h, z], [x + w, y0 + top, z], metal);
  m.quad([x + w, y0 + top, z], [x + w, y0 + h, z], [x - w, y0 + h, z], [x - w, y0 + top, z], metal);
  m.quad([x, y0 + top, z - w], [x, y0 + h, z - w], [x, y0 + h, z + w], [x, y0 + top, z + w], metal);
  m.quad([x, y0 + top, z + w], [x, y0 + h, z + w], [x, y0 + h, z - w], [x, y0 + top, z - w], metal);
  // Fût lisse : normales radiales sur les faces verticales du cylindre (sinon 40 facettes visibles).
  const g = m.geometry();
  const P = g.getAttribute('position'), N = g.getAttribute('normal');
  for (let i = 0; i < P.count; i++) {
    const dx = P.getX(i) - x, dz = P.getZ(i) - z, dr = Math.hypot(dx, dz);
    if (Math.abs(dr - r) < 0.15 && Math.abs(N.getY(i)) < 0.2 && N.getX(i) * dx + N.getZ(i) * dz > 0.9 * dr) N.setXYZ(i, dx / dr, 0, dz / dr);
  }
  return g;
}

function canvasTex(w: number, hgt: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Repères d'un parcours : un maillage de couleurs de sommets + drapeaux et plaques des mairies. */
export function buildLandmarks(list: Landmark[], buildings: Building[] | undefined, groundAt: (x: number, z: number) => number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const m = new Mesher();
  const extra: THREE.BufferGeometry[] = [];
  // 0.22.0 : plaques, hampes et drapeaux de toutes les mairies réunis en trois maillages (avant :
  // trois objets par mairie, jusqu'à 27 appels de dessin à Annecy, et chaque drapeau renvoyait ses
  // sommets à chaque image). Le drapeau ondule dans le shader (`aFl` : normale x z, u, phase).
  const plaques: THREE.BufferGeometry[] = [];
  const poles: THREE.BufferGeometry[] = [];
  const flags: THREE.BufferGeometry[] = [];
  const mt = new THREE.Matrix4();
  const eu = new THREE.Euler();
  for (const L of list) {
    const kind = L[0];
    if (kind === 'eglise') {
      const [, , x, z, hu, hv, ang, wall, top, forme] = L as [string, number, number, number, number, number, number, number, number, string?];
      const g = groundAt(x, z);
      steeple(m, x, z, hu, hv, ang, g - 1.5, g + wall, g + top, forme === 'dome');
    } else if (kind === 'eau') {
      const [, x, z, r, h, forme] = L as [string, number, number, number, number, string?];
      extra.push(forme === 'colonne' ? columnTower(x, z, r, h, groundAt(x, z)) : waterTower(x, z, r, h, groundAt(x, z)));
    } else if (kind === 'mairie') {
      const [, bi, x, z, nx, nz] = L as [string, number, number, number, number, number];
      const b = buildings?.[bi];
      const eave = b ? (b.eave ?? b.h) : 6;
      const g = groundAt(x, z);
      // Plaque au-dessus de la porte, à 0,06 m du mur, tournée vers la route.
      const yaw = Math.atan2(nx, nz);
      plaques.push(new THREE.PlaneGeometry(2.6, 0.57).rotateY(yaw).translate(x + nx * 0.06, g + Math.max(2.4, eave - 1.1), z + nz * 0.06));
      // Hampe inclinée vers la route depuis le haut du mur, drapeau tricolore pendant.
      const hy = g + Math.max(3, eave - 0.3);
      const tilt = 0.7;
      eu.set(tilt, yaw, 0, 'YXZ');
      mt.makeRotationFromEuler(eu).setPosition(x + nx * Math.sin(tilt) * 1.1, hy + Math.cos(tilt) * 1.1, z + nz * Math.sin(tilt) * 1.1);
      poles.push(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6).deleteAttribute('uv').applyMatrix4(mt));
      // Drapeau dans le plan de la façade, accroché au bout de la hampe.
      const fg = new THREE.PlaneGeometry(1.35, 0.9, 6, 1);
      const fp = fg.getAttribute('position');
      const fl = new Float32Array(fp.count * 4);
      const fy = yaw + Math.PI / 2;
      const wave = Math.random() * 6;
      for (let i = 0; i < fp.count; i++) fl.set([Math.sin(fy), Math.cos(fy), (fp.getX(i) + 0.675) / 1.35, wave], i * 4);
      fg.setAttribute('aFl', new THREE.BufferAttribute(fl, 4));
      fg.rotateY(fy).translate(x + nx * Math.sin(tilt) * 2.1, hy + Math.cos(tilt) * 2.1 - 0.5, z + nz * Math.sin(tilt) * 2.1);
      flags.push(fg);
    }
  }
  if (m.pos.length) extra.push(m.geometry());
  if (extra.length) {
    const geo = extra.length === 1 ? extra[0] : mergeColored(extra);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.name = 'reperes';
    out.unshift(mesh);
  }
  if (plaques.length) {
    const plaqueTex = canvasTex(512, 112, (c) => {
      c.fillStyle = '#efe7d6';
      c.fillRect(0, 0, 512, 112);
      c.strokeStyle = '#8a7a5c';
      c.lineWidth = 6;
      c.strokeRect(6, 6, 500, 100);
      c.fillStyle = '#2b2a28';
      c.font = 'bold 72px Georgia, serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('MAIRIE', 256, 60);
    });
    const flagTex = canvasTex(96, 64, (c) => {
      c.fillStyle = '#1f3f8f';
      c.fillRect(0, 0, 32, 64);
      c.fillStyle = '#f4f4f2';
      c.fillRect(32, 0, 32, 64);
      c.fillStyle = '#d6343a';
      c.fillRect(64, 0, 32, 64);
    });
    const pl = new THREE.Mesh(mergeGeometries(plaques)!, new THREE.MeshLambertMaterial({ map: plaqueTex }));
    pl.name = 'mairies-plaques';
    pl.userData.noShadow = true;
    const po = new THREE.Mesh(solidColor(mergeGeometries(poles)!, 0xd9d9d9), new THREE.MeshLambertMaterial({ vertexColors: true }));
    po.name = 'mairies-hampes';
    const fMat = new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide });
    const uTime = { value: 0 };
    fMat.onBeforeCompile = (sh) => {
      sh.uniforms.uFlagT = uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aFl;\nuniform float uFlagT;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz += aFl.xy * sin(uFlagT * 3.1 + aFl.z * 5.0 + aFl.w) * 0.08 * aFl.z;');
    };
    fMat.customProgramCacheKey = () => 'mairie-flag1';
    const fm = new THREE.Mesh(mergeGeometries(flags)!, fMat);
    fm.name = 'mairies-drapeaux';
    fm.onBeforeRender = () => { uTime.value = (performance.now() / 1000) % 1000; };
    out.push(pl, po, fm);
  }
  return out;
}

function mergeColored(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of gs) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of gs) {
    const p = g.getAttribute('position');
    pos.set(p.array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

export { Mesher };

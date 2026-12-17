// RiderBike — ronds-points (0.8.53, photo du rond-point de Beautiran) : repérés dans les rues BD TOPO
// (arcs de cercle de 6 à 30 m de rayon le long du parcours), îlot central à bordure, butte plantée,
// panneaux cédez-le-passage, sens giratoire (B21) et annonce (AB25).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Street } from './course';

export interface Roundabout {
  x: number;
  z: number;
  /** Rayon de l'anneau de chaussée (axe des rues BD TOPO), m. */
  r: number;
}

/** Cercle passant par trois points (null si alignés). */
function circle3(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): Roundabout | null {
  const d = 2 * (ax * (bz - cz) + bx * (cz - az) + cx * (az - bz));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = ax * ax + az * az, b2 = bx * bx + bz * bz, c2 = cx * cx + cz * cz;
  const x = (a2 * (bz - cz) + b2 * (cz - az) + c2 * (az - bz)) / d;
  const z = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  return { x, z, r: Math.hypot(ax - x, az - z) };
}

/**
 * Ronds-points (logique pure, testée) : rues dont tous les points sont à moins de 0,8 m d'un même
 * cercle de 6 à 30 m de rayon ; les arcs d'un même anneau (centres à moins de 10 m) sont regroupés
 * (centre moyen, rayon médian).
 */
export function findRoundabouts(streets: Street[]): Roundabout[] {
  const arcs: Roundabout[] = [];
  for (const s of streets) {
    const P = s.pts.length / 2;
    if (P < 4) continue;
    const m = P >> 1;
    const c = circle3(s.pts[0], s.pts[1], s.pts[m * 2], s.pts[m * 2 + 1], s.pts[P * 2 - 2], s.pts[P * 2 - 1]);
    if (!c || c.r < 6 || c.r > 30) continue;
    let ok = true;
    for (let k = 0; k < P && ok; k++) if (Math.abs(Math.hypot(s.pts[k * 2] - c.x, s.pts[k * 2 + 1] - c.z) - c.r) > 0.8) ok = false;
    // Un arc trop court (moins de 25° d'ouverture) n'est pas significatif.
    const chord = Math.hypot(s.pts[0] - s.pts[P * 2 - 2], s.pts[1] - s.pts[P * 2 - 1]);
    if (ok && chord > c.r * 0.45) arcs.push(c);
  }
  const groups: Roundabout[][] = [];
  for (const a of arcs) {
    const g = groups.find((gr) => Math.hypot(gr[0].x - a.x, gr[0].z - a.z) < 10);
    if (g) g.push(a);
    else groups.push([a]);
  }
  return groups.map((g) => {
    const rs = g.map((a) => a.r).sort((p, q) => p - q);
    return { x: g.reduce((s, a) => s + a.x, 0) / g.length, z: g.reduce((s, a) => s + a.z, 0) / g.length, r: rs[rs.length >> 1] };
  });
}

/** Planche de panneaux : 0 cédez le passage, 1 sens giratoire B21, 2 annonce AB25, 3 dos gris. */
export function roundaboutSignTexture(): THREE.CanvasTexture {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S * 4;
  cv.height = S;
  const g = cv.getContext('2d')!;
  const tri = (x0: number, down: boolean, inset: number) => {
    g.beginPath();
    if (down) {
      g.moveTo(x0 + inset, 10 + inset * 0.6);
      g.lineTo(x0 + S - inset, 10 + inset * 0.6);
      g.lineTo(x0 + S / 2, S - 8 - inset);
    } else {
      g.moveTo(x0 + S / 2, 8 + inset);
      g.lineTo(x0 + S - inset, S - 10 - inset * 0.6);
      g.lineTo(x0 + inset, S - 10 - inset * 0.6);
    }
    g.closePath();
  };
  // Cédez le passage : triangle pointe en bas, bord rouge, fond blanc.
  g.fillStyle = '#c42a2a';
  tri(0, true, 4);
  g.fill();
  g.fillStyle = '#f4f4f0';
  tri(0, true, 22);
  g.fill();
  // B21 : disque bleu, trois flèches blanches en rond.
  g.fillStyle = '#1f4fa0';
  g.beginPath();
  g.arc(S * 1.5, S / 2, S / 2 - 4, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#f4f4f0';
  g.fillStyle = '#f4f4f0';
  g.lineWidth = 9;
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.arc(S * 1.5, S / 2, 30, a0 + 0.35, a0 + 1.75);
    g.stroke();
    const a = a0 + 1.9;
    const hx = S * 1.5 + Math.cos(a) * 30, hz = S / 2 + Math.sin(a) * 30;
    g.beginPath();
    g.moveTo(hx + Math.cos(a + Math.PI / 2) * 12, hz + Math.sin(a + Math.PI / 2) * 12);
    g.lineTo(hx + Math.cos(a) * 13, hz + Math.sin(a) * 13);
    g.lineTo(hx - Math.cos(a) * 13, hz - Math.sin(a) * 13);
    g.closePath();
    g.fill();
  }
  // AB25 : triangle d'annonce, flèches noires en rond.
  g.fillStyle = '#c42a2a';
  tri(S * 2, false, 4);
  g.fill();
  g.fillStyle = '#f4f4f0';
  tri(S * 2, false, 22);
  g.fill();
  g.strokeStyle = '#161616';
  g.lineWidth = 6;
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.arc(S * 2.5, S * 0.6, 16, a0 + 0.3, a0 + 1.7);
    g.stroke();
  }
  // Dos gris (tôle).
  g.fillStyle = '#8d9092';
  g.fillRect(S * 3, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface SignSpot {
  x: number;
  z: number;
  /** Direction vers laquelle regarde la face (vers l'usager qui arrive). */
  fx: number;
  fz: number;
  /** 0 cédez, 1 B21, 2 AB25. */
  slot: number;
  /** Hauteur du centre de la plaque au-dessus du sol. */
  h: number;
}

/**
 * Îlots centraux et panneaux. `inner(rb)` : rayon de l'îlot (déjà réduit pour ne pas mordre le
 * parcours) ; `ground` : sol dessiné.
 */
export function buildRoundabouts(
  list: { rb: Roundabout; inner: number }[],
  signs: SignSpot[],
  ground: (x: number, z: number) => number,
): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const pos: number[] = [];
  const col: number[] = [];
  const cc = new THREE.Color();
  const tri = (a: number[], b: number[], c: number[], hex: number, k = 1) => {
    cc.setHex(hex).multiplyScalar(k);
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) col.push(cc.r, cc.g, cc.b);
  };
  const SEG = 32;
  for (const { rb, inner } of list) {
    if (inner < 1.2) continue;
    const g0 = ground(rb.x, rb.z);
    const P = (r: number, a: number, y: number) => [rb.x + Math.cos(a) * r, g0 + y, rb.z + Math.sin(a) * r];
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2, a1 = ((k + 1) / SEG) * Math.PI * 2;
      // Bordure béton (face extérieure, dessus), pied enterré.
      tri(P(inner, a0, -0.2), P(inner, a1, -0.2), P(inner, a1, 0.18), 0xa29d93);
      tri(P(inner, a0, -0.2), P(inner, a1, 0.18), P(inner, a0, 0.18), 0xa29d93);
      tri(P(inner, a0, 0.18), P(inner, a1, 0.18), P(inner - 0.25, a1, 0.2), 0xb8b3a8);
      tri(P(inner, a0, 0.18), P(inner - 0.25, a1, 0.2), P(inner - 0.25, a0, 0.2), 0xb8b3a8);
      // Couronne d'herbe puis butte de gravier clair (photo : gravier, galets, plantes basses).
      const rg = inner - 0.25, rm = Math.max(0.6, inner * 0.62);
      const hm = Math.min(1.1, inner * 0.12 + 0.3);
      const sh = 0.9 + 0.1 * Math.sin(k * 1.7);
      tri(P(rg, a0, 0.22), P(rg, a1, 0.22), P(rm, a1, 0.3), 0x5d7a3c, sh);
      tri(P(rg, a0, 0.22), P(rm, a1, 0.3), P(rm, a0, 0.3), 0x5d7a3c, sh);
      tri(P(rm, a0, 0.3), P(rm, a1, 0.3), P(0, 0, 0.3 + hm), 0xc2b59b, sh);
    }
    // Galets et touffes sur la butte.
    for (let k = 0; k < 9; k++) {
      const a = k * 2.39, rr = inner * (0.25 + 0.35 * ((k * 0.618) % 1));
      const x = rb.x + Math.cos(a) * rr, z = rb.z + Math.sin(a) * rr;
      const y = g0 + 0.3 + Math.min(1.1, inner * 0.12 + 0.3) * (1 - rr / Math.max(0.6, inner * 0.62)) * 0.9;
      const s = 0.25 + 0.2 * ((k * 0.37) % 1);
      const hex = k % 3 === 0 ? 0x3f5a2c : 0x9a9488;
      const top = [x, y + s * (hex === 0x3f5a2c ? 1.6 : 0.8), z];
      for (let j = 0; j < 5; j++) {
        const b0 = (j / 5) * Math.PI * 2, b1 = ((j + 1) / 5) * Math.PI * 2;
        tri([x + Math.cos(b0) * s, y, z + Math.sin(b0) * s], [x + Math.cos(b1) * s, y, z + Math.sin(b1) * s], top, hex, 0.85 + 0.1 * j / 5);
      }
    }
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.name = 'ronds-points';
    m.receiveShadow = true;
    out.push(m);
  }
  if (signs.length) {
    const sp: number[] = [], su: number[] = [], sn: number[] = [];
    const quad = (p: number[][], u: number[][], nx: number, nz: number) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        sp.push(...p[i]);
        su.push(...u[i]);
        sn.push(nx, 0, nz);
      }
    };
    for (const s of signs) {
      const y = ground(s.x, s.z);
      const half = s.slot === 1 ? 0.32 : 0.42;
      const rx = -s.fz, rz = s.fx; // vers la droite de celui qui regarde la face
      const C = (a: number, b: number, off: number) => [s.x + rx * a + s.fx * off, y + s.h + b, s.z + rz * a + s.fz * off];
      const u0 = s.slot / 4, u1 = (s.slot + 1) / 4;
      // Face (vers f), dos gris (vers −f), mât.
      quad([C(half, -half, 0.03), C(-half, -half, 0.03), C(-half, half, 0.03), C(half, half, 0.03)], [[u1, 0], [u0, 0], [u0, 1], [u1, 1]], s.fx, s.fz);
      quad([C(-half, -half, 0.01), C(half, -half, 0.01), C(half, half, 0.01), C(-half, half, 0.01)], [[0.76, 0.1], [0.99, 0.1], [0.99, 0.9], [0.76, 0.9]], -s.fx, -s.fz);
      const pw = 0.035, top = s.h + half * 0.6;
      const pole = (ax: number, az: number) => quad(
        [[s.x - ax * pw, y, s.z - az * pw], [s.x + ax * pw, y, s.z + az * pw], [s.x + ax * pw, y + top, s.z + az * pw], [s.x - ax * pw, y + top, s.z - az * pw]],
        [[0.8, 0.5], [0.8, 0.5], [0.8, 0.5], [0.8, 0.5]], az, -ax,
      );
      pole(rx, rz);
      pole(s.fx, s.fz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: roundaboutSignTexture(), alphaTest: 0.5, side: THREE.DoubleSide }));
    m.name = 'panneaux-giratoires';
    out.push(m);
  }
  return out;
}

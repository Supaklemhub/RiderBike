// RiderBike — ralentisseurs (0.8.49) : dos d'âne aux triangles blancs et panneau carré bleu
// « ralentisseur », dans les bourgs des parcours dont les rues sont connues. Idée tirée d'une photo
// de l'utilisateur (La Brède), rien de copié. Les ralentisseurs ne sont pas dans la BD TOPO :
// leur place est tirée au sort (loin des carrefours, des ponts et des virages).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

/** Longueur d'un dos d'âne (m), rampes comprises, et hauteur (m). */
export const BUMP_LEN = 4;
export const BUMP_RAMP = 1;
export const BUMP_H = 0.1;

/** Hauteur du dos d'âne à l'écart `x` (m) de son milieu. */
export function bumpProfile(x: number): number {
  const a = Math.abs(x);
  const half = BUMP_LEN / 2;
  if (a >= half) return 0;
  const top = half - BUMP_RAMP;
  if (a <= top) return BUMP_H;
  const t = (half - a) / BUMP_RAMP;
  return BUMP_H * t * t * (3 - 2 * t);
}

/** Hauteur ajoutée à la chaussée à la distance `d` (ralentisseurs triés, longueur du parcours). */
export function bumpAt(bumps: readonly number[], d: number, length: number): number {
  for (const b of bumps) {
    let x = d - b;
    if (x > length / 2) x -= length;
    else if (x < -length / 2) x += length;
    if (Math.abs(x) < BUMP_LEN / 2) return bumpProfile(x);
  }
  return 0;
}

/**
 * Place les ralentisseurs : `ok(i)` dit si l'échantillon i convient (bourg, pas de carrefour, de pont
 * ni de virage). Il faut 50 m d'échantillons convenables de part et d'autre ; au moins `gap` m entre
 * deux ; un tirage `rnd` en garde environ la moitié. Renvoie les distances.
 */
export function placeBumps(n: number, ds: number, ok: (i: number) => boolean, rnd: (i: number) => number, gap = 240): number[] {
  const out: number[] = [];
  const m = Math.ceil(50 / ds);
  let last = -1e9;
  for (let i = m; i < n - m; i++) {
    if ((i - last) * ds < gap) continue;
    let good = true;
    for (let k = -m; k <= m && good; k++) good = ok(i + k);
    if (!good) continue;
    if (rnd(i) < 0.5) {
      last = i - Math.floor(gap / 2 / ds);
      continue;
    }
    out.push(i * ds);
    last = i;
  }
  return out;
}

/** Dessus du dos d'âne : enrobé sombre, triangles blancs sur les deux rampes (u le long du tracé). */
function bumpTexture(): THREE.CanvasTexture {
  const W = 256, H = 128;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#5c5a57';
  g.fillRect(0, 0, W, H);
  for (let k = 0; k < 900; k++) {
    const v = 70 + Math.floor(Math.random() * 40);
    g.fillStyle = `rgb(${v},${v - 2},${v - 4})`;
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  // u : 0 → 1 = début → fin (4 m) ; v : travers de la chaussée. Triangles posés sur la rampe,
  // pointe vers le haut du dos d'âne.
  g.fillStyle = '#eeeeea';
  const ramp = (BUMP_RAMP / BUMP_LEN) * W;
  const tri = 8;
  for (const side of [0, 1]) {
    for (let j = 0; j < tri; j++) {
      const v0 = (j / tri) * H + 3, v1 = ((j + 1) / tri) * H - 3;
      const base = side === 0 ? ramp * 0.08 : W - ramp * 0.08;
      const tip = side === 0 ? ramp * 0.95 : W - ramp * 0.95;
      g.beginPath();
      g.moveTo(base, v0);
      g.lineTo(base, v1);
      g.lineTo(tip, (v0 + v1) / 2);
      g.closePath();
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Panneau carré bleu : triangle blanc, bosse noire dessous (devant à gauche, dos gris à droite). */
function signTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fafafa';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1f4fa8';
  g.fillRect(6, 6, 116, 116);
  g.fillStyle = '#fafafa';
  g.beginPath();
  g.moveTo(64, 18);
  g.lineTo(112, 104);
  g.lineTo(16, 104);
  g.closePath();
  g.fill();
  g.strokeStyle = '#c8102e';
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = '#111';
  g.beginPath();
  g.moveTo(34, 92);
  g.quadraticCurveTo(64, 56, 94, 92);
  g.closePath();
  g.fill();
  g.fillRect(28, 91, 72, 5);
  g.fillStyle = '#9a9a96';
  g.fillRect(128, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface BumpSite {
  /** Distance le long du tracé. */
  d: number;
  /** Demi-largeur de la chaussée à cet endroit. */
  half: number;
}

/**
 * Maillages : dos d'âne (une grille par ralentisseur, posée sur la chaussée) et panneaux (un de
 * chaque côté, face au trafic qui arrive). `at` : point du tracé, sans la bosse.
 */
export function buildBumps(
  sites: BumpSite[],
  at: (d: number) => { x: number; y: number; z: number; dx: number; dz: number },
  ground: (x: number, z: number) => number,
): THREE.Mesh[] {
  if (!sites.length) return [];
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sp: number[] = [];
  const sn: number[] = [];
  const su: number[] = [];
  const pole: number[] = [];
  const pushQuad = (arr: number[], nrm: number[], uvs: number[], p: number[][], n: number[], u: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      arr.push(...p[i]);
      nrm.push(...n);
      uvs.push(...u[i]);
    }
  };
  const ST = 12, AC = 4;
  for (const s of sites) {
    const base = pos.length / 3;
    const w = s.half + 0.05;
    for (let k = 0; k <= ST; k++) {
      const x = -BUMP_LEN / 2 + (k / ST) * BUMP_LEN;
      const p = at(s.d + x);
      const rx = -p.dz, rz = p.dx;
      const y = p.y + bumpProfile(x) + 0.012;
      for (let j = 0; j <= AC; j++) {
        const v = -w + (j / AC) * 2 * w;
        pos.push(p.x + rx * v, y, p.z + rz * v);
        uv.push(k / ST, j / AC);
      }
    }
    for (let k = 0; k < ST; k++) {
      for (let j = 0; j < AC; j++) {
        const a = base + k * (AC + 1) + j, b = a + AC + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    // Panneaux : à droite du sens d'arrivée, de part et d'autre.
    for (const dir of [1, -1]) {
      const p = at(s.d - dir * 1.5);
      const fx = p.dx * dir, fz = p.dz * dir; // sens de marche
      const rx = fz, rz = -fx; // droite de ce sens (vérifié sur rendu)
      const off = s.half + 0.9;
      const x = p.x + rx * off, z = p.z + rz * off;
      const g0 = ground(x, z);
      const top = g0 + 2.3;
      const hs = 0.3;
      // Plaque : la face Q (sens des sommets) regarde le trafic qui arrive → bleue ; P = dos gris.
      const ax = rx * hs, az = rz * hs;
      const P = (sa: number, y: number) => [x + ax * sa, y, z + az * sa];
      pushQuad(sp, sn, su, [P(1, top - 2 * hs), P(-1, top - 2 * hs), P(-1, top), P(1, top)], [fx, 0, fz], [[0.5, 0], [1, 0], [1, 1], [0.5, 1]]);
      const Q = (sa: number, y: number) => [x + ax * sa + fx * 0.01, y, z + az * sa + fz * 0.01];
      pushQuad(sp, sn, su, [Q(-1, top - 2 * hs), Q(1, top - 2 * hs), Q(1, top), Q(-1, top)], [-fx, 0, -fz], [[0, 0], [0.5, 0], [0.5, 1], [0, 1]]);
      pole.push(x + fx * 0.04, g0, z + fz * 0.04, top);
    }
  }
  const out: THREE.Mesh[] = [];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const bump = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: bumpTexture() }));
  bump.name = 'ralentisseurs';
  bump.receiveShadow = true;
  out.push(bump);
  // Poteaux : cylindres fusionnés.
  const cyl = new THREE.CylinderGeometry(0.035, 0.035, 1, 6).translate(0, 0.5, 0);
  const cp = cyl.getAttribute('position'), cn = cyl.getAttribute('normal'), ci = cyl.getIndex()!;
  for (let k = 0; k < pole.length; k += 4) {
    const [x, y0, z, top] = pole.slice(k, k + 4);
    for (let t = 0; t < ci.count; t++) {
      const i = ci.getX(t);
      sp.push(x + cp.getX(i), y0 + cp.getY(i) * (top - y0), z + cp.getZ(i));
      sn.push(cn.getX(i), cn.getY(i), cn.getZ(i));
      su.push(0.75, 0.5); // gris du dos
    }
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sg.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
  sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
  sg.computeBoundingSphere();
  const signs = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ map: signTexture() }));
  signs.name = 'panneaux-ralentisseurs';
  out.push(signs);
  return out;
}

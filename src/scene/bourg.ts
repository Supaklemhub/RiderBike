// RiderBike — cœur de bourg (0.8.53, d'après les photos de l'utilisateur à Castres-Gironde) :
// barrières bleues à croisillons le long des trottoirs, lanternes murales sur les façades.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Longueur d'un élément de barrière (m). */
export const BARRIER_LEN = 1.5;
/** Bleu des barrières (sRGB). */
export const BARRIER_BLUE = 0x2d4f8e;

/**
 * Un élément de barrière le long de +z (de 0 à `BARRIER_LEN`) : poteau au départ, lisses haute et
 * basse, croix de Saint-André. Tubes carrés de 4–5 cm, 1 m de haut.
 */
export function barrierGeometry(): THREE.BufferGeometry {
  const L = BARRIER_LEN;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(new THREE.BoxGeometry(0.055, 1.0, 0.055).translate(0, 0.5, 0));
  parts.push(new THREE.BoxGeometry(0.055, 1.0, 0.055).translate(0, 0.5, L));
  parts.push(new THREE.BoxGeometry(0.045, 0.045, L).translate(0, 0.97, L / 2));
  parts.push(new THREE.BoxGeometry(0.04, 0.04, L).translate(0, 0.14, L / 2));
  const y0 = 0.14, y1 = 0.97;
  const len = Math.hypot(L - 0.08, y1 - y0);
  const ang = Math.atan2(y1 - y0, L - 0.08);
  for (const s of [1, -1]) {
    const g = new THREE.BoxGeometry(0.035, 0.035, len);
    g.rotateX(-ang * s);
    g.translate(0, (y0 + y1) / 2, L / 2);
    parts.push(g);
  }
  const m = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  m.computeVertexNormals();
  return m;
}

/**
 * Lanterne murale : platine contre le mur (x = 0), console en volute vers +x, lanterne à 4 pans
 * (chapeau, vitres claires, pied) suspendue à 0,45 m du mur. Couleurs de sommets (noir, vitre).
 */
export function wallLanternGeometry(): THREE.BufferGeometry {
  const dark = new THREE.Color(0x1c1d1f);
  const glass = new THREE.Color(0xd9d2b8);
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  parts.push([new THREE.BoxGeometry(0.04, 0.32, 0.12).translate(0.02, 0, 0), dark]);
  parts.push([new THREE.BoxGeometry(0.42, 0.03, 0.03).translate(0.24, 0.12, 0), dark]);
  // Volute : jambe de force.
  const k = new THREE.BoxGeometry(0.3, 0.025, 0.025);
  k.rotateZ(0.55).translate(0.14, 0.02, 0);
  parts.push([k, dark]);
  parts.push([new THREE.BoxGeometry(0.02, 0.12, 0.02).translate(0.45, 0.06, 0), dark]);
  // Lanterne : chapeau pyramidal, corps vitré, pied.
  parts.push([new THREE.ConeGeometry(0.15, 0.13, 4).rotateY(Math.PI / 4).translate(0.45, -0.03, 0), dark]);
  parts.push([new THREE.CylinderGeometry(0.11, 0.08, 0.26, 4).rotateY(Math.PI / 4).translate(0.45, -0.22, 0), glass]);
  parts.push([new THREE.CylinderGeometry(0.06, 0.03, 0.08, 4).rotateY(Math.PI / 4).translate(0.45, -0.39, 0), dark]);
  const gs = parts.map(([g, col]) => {
    const n = g.toNonIndexed();
    const c = new Float32Array(n.getAttribute('position').count * 3);
    for (let i = 0; i < c.length; i += 3) col.toArray(c, i);
    n.setAttribute('color', new THREE.BufferAttribute(c, 3));
    n.deleteAttribute('uv');
    return n;
  });
  const m = mergeGeometries(gs)!;
  m.computeVertexNormals();
  return m;
}

/** Hachures d'îlot central (bords blancs, chevrons) sur fond transparent ; v répété le long. */
export function hatchTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 256;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#f2f2ee';
  g.fillRect(0, 0, 12, 256);
  g.fillRect(116, 0, 12, 256);
  g.lineWidth = 30;
  g.strokeStyle = '#f2f2ee';
  for (const y of [-128, 128, 384]) {
    g.beginPath();
    g.moveTo(0, y + 90);
    g.lineTo(64, y);
    g.lineTo(128, y + 90);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Inscription au sol (« ZONE 20 ») en blanc sur fond transparent. */
export function groundTextTexture(text: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#f0f0ea';
  g.font = 'bold 104px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68, 500);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

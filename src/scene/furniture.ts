// RiderBike — mobilier de bord de route (0.7.0) : poteaux et fils électriques ou téléphoniques,
// panneaux d'entrée d'agglomération, panneaux de virage dangereux.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function colored(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = ng.getAttribute('position').count;
  const cols = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  // uv = −1 : hors plaque (le shader des panneaux n'y applique pas la texture).
  ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(-1), 2));
  return ng;
}

/** Poteau bois de 8 m (légèrement conique) avec traverse et isolateurs, traverse selon z. */
export function poleGeometry(): THREE.BufferGeometry {
  const wood = 0x5b4a3a;
  return mergeGeometries([
    colored(new THREE.CylinderGeometry(0.1, 0.14, 8, 7).translate(0, 4, 0), wood),
    colored(new THREE.BoxGeometry(0.1, 0.1, 1.3).translate(0, 7.6, 0), 0x4a3b2e),
    colored(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6).translate(0, 7.73, -0.55), 0xd8d8d0),
    colored(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6).translate(0, 7.73, 0.55), 0xd8d8d0),
    colored(new THREE.CylinderGeometry(0.04, 0.05, 0.16, 6).translate(0, 7.88, 0), 0xd8d8d0),
  ]);
}

/** Hauteurs des trois fils sur un poteau (décalage selon z, hauteur). */
export const WIRES: [number, number][] = [[-0.55, 7.78], [0.55, 7.78], [0, 7.93]];

/** Panneau sur deux pieds (face vers +x), plaque texturée (uv 0–1), dos gris. */
export function signGeometry(w: number, h: number, y: number): THREE.BufferGeometry {
  const plate = new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2).translate(0.03, y, 0);
  const back = colored(new THREE.BoxGeometry(0.03, h, w).translate(0, y, 0), 0x8a8d90);
  const post = (z: number) => colored(new THREE.CylinderGeometry(0.035, 0.035, y + h / 2, 6).translate(-0.04, (y + h / 2) / 2, z), 0x9a9ea2);
  const pg = plate.toNonIndexed();
  const n = pg.getAttribute('position').count;
  pg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return mergeGeometries([pg, back, post(-w * 0.32), post(w * 0.32)]);
}

/** Textures des panneaux : entrée d'agglomération (blanc, liseré rouge) et virage (triangle). */
export function signTexture(kind: 'agglo' | 'virage'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = kind === 'agglo' ? 128 : 256;
  const g = c.getContext('2d')!;
  if (kind === 'agglo') {
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#c8202a';
    g.lineWidth = 10;
    g.strokeRect(9, 9, 238, 110);
    // Nom de commune suggéré (illisible de loin) : deux traits sombres.
    g.fillStyle = '#1b1b1b';
    g.fillRect(44, 44, 168, 22);
    g.fillRect(84, 78, 88, 10);
  } else {
    g.fillStyle = 'rgba(0,0,0,0)';
    g.clearRect(0, 0, 256, 256);
    g.beginPath();
    g.moveTo(128, 14);
    g.lineTo(244, 228);
    g.lineTo(12, 228);
    g.closePath();
    g.fillStyle = '#c8202a';
    g.fill();
    g.beginPath();
    g.moveTo(128, 56);
    g.lineTo(206, 204);
    g.lineTo(50, 204);
    g.closePath();
    g.fillStyle = '#f4f4f0';
    g.fill();
    g.strokeStyle = '#1b1b1b';
    g.lineWidth = 13;
    g.beginPath();
    g.moveTo(112, 190);
    g.lineTo(112, 140);
    g.quadraticCurveTo(112, 110, 140, 110);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Coupe un nom long en deux lignes (au trait d'union ou à l'espace le plus proche du milieu). */
export function signLines(name: string, max = 12): string[] {
  const up = name.toLocaleUpperCase('fr-FR');
  if (up.length <= max) return [up];
  let best = -1;
  for (let i = 1; i < up.length - 1; i++) {
    if (up[i] !== '-' && up[i] !== ' ') continue;
    if (best < 0 || Math.abs(i - up.length / 2) < Math.abs(best - up.length / 2)) best = i;
  }
  if (best < 0) return [up];
  return [up.slice(0, up[best] === '-' ? best + 1 : best), up.slice(best + 1)];
}

/** Planche des panneaux d'agglomération (0.8.38) : cases de 320 × 160 px, quatre colonnes. */
export const TOWN_SLOT = { w: 320, h: 160, cols: 4, max: 32 };

/**
 * Panneaux d'entrée et de sortie de bourg avec le vrai nom (0.8.38) : une seule texture pour tous.
 * Case 0 : entrée sans nom (bourg inconnu), case 1 : sortie sans nom, puis entrée / sortie par nom.
 * `slot(nom, sortie)` donne le numéro de case (repli sur 0 ou 1 si la planche est pleine).
 */
export function townSignAtlas(names: string[]): { tex: THREE.CanvasTexture; rows: number; slot: (name: string | null, exit: boolean) => number } {
  const { w: W, h: H, cols, max } = TOWN_SLOT;
  const list = [...new Set(names)].slice(0, max / 2 - 1);
  const slots = 2 + list.length * 2;
  const rows = Math.ceil(slots / cols);
  const c = document.createElement('canvas');
  c.width = W * cols;
  c.height = H * rows;
  const g = c.getContext('2d')!;
  const draw = (k: number, name: string | null, exit: boolean) => {
    const x0 = (k % cols) * W;
    const y0 = Math.floor(k / cols) * H;
    g.save();
    g.translate(x0, y0);
    // Dessin prévu pour une case de 384 px de large.
    const k0 = W / 384;
    g.scale(k0, k0);
    const W0 = 384;
    const H0 = H / k0;
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, W0, H0);
    g.strokeStyle = '#c8202a';
    g.lineWidth = 13;
    g.strokeRect(14, 14, W0 - 28, H0 - 28);
    g.fillStyle = '#1b1b1b';
    if (!name) {
      g.fillRect(W0 * 0.17, H0 * 0.34, W0 * 0.66, H0 * 0.17);
      g.fillRect(W0 * 0.33, H0 * 0.6, W0 * 0.34, H0 * 0.08);
    } else {
      const lines = signLines(name);
      const size = lines.length > 1 ? 50 : 64;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      lines.forEach((ln, j) => {
        g.font = `800 ${size}px "Arial Narrow", Arial, Helvetica, sans-serif`;
        const tw = g.measureText(ln).width;
        const room = W0 - 64;
        const sx = tw > room ? room / tw : 1;
        g.save();
        g.translate(W0 / 2, H0 / 2 + (j - (lines.length - 1) / 2) * size * 1.05);
        g.scale(sx, 1);
        g.fillText(ln, 0, 2);
        g.restore();
      });
    }
    if (exit) {
      // Sortie : barre rouge en diagonale, du bas à gauche vers le haut à droite.
      g.strokeStyle = '#c8202a';
      g.lineWidth = 17;
      g.lineCap = 'butt';
      g.beginPath();
      g.moveTo(24, H0 - 24);
      g.lineTo(W0 - 24, 24);
      g.stroke();
    }
    g.restore();
  };
  draw(0, null, false);
  draw(1, null, true);
  list.forEach((nm, i) => {
    draw(2 + i * 2, nm, false);
    draw(3 + i * 2, nm, true);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const index = new Map(list.map((nm, i) => [nm, 2 + i * 2]));
  return { tex: t, rows, slot: (name, exit) => (name && index.has(name) ? index.get(name)! : 0) + (exit ? 1 : 0) };
}

/**
 * Virages serrés (logique pure, testée) : indices où la direction tourne de plus de `deg` degrés
 * sur `span` mètres en aval ; un seul par virage (au moins `gap` m entre deux).
 */
export function sharpBends(dx: ArrayLike<number>, dz: ArrayLike<number>, ds: number, span = 60, deg = 55, gap = 250): number[] {
  const n = dx.length;
  const k = Math.max(1, Math.round(span / ds));
  const out: number[] = [];
  let last = -Infinity;
  for (let i = 0; i + k < n; i++) {
    const a = Math.atan2(dz[i], dx[i]);
    const b = Math.atan2(dz[i + k], dx[i + k]);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = 2 * Math.PI - d;
    if ((d * 180) / Math.PI > deg && (i - last) * ds > gap) {
      out.push(i);
      last = i;
    }
  }
  return out;
}

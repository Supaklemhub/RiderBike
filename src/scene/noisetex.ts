// RiderBike — texture de bruit de valeur (0.22.37) : 4 canaux indépendants, 32 × 32 mailles lissées
// (smoothstep) sur 256 × 256 pixels, répétée. Lue à la place des bruits calculés au pixel (hachages)
// pour les nuages du ciel, leurs ombres et les nuances du sol : une lecture filtrée (avec mipmaps,
// donc sans scintillement au loin) au lieu de 4 hachages et 3 mélanges par bruit.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mulberry32 } from './noise';

/** Mailles du bruit par côté de la texture : lire `texture(t, p / NOISE_CELLS)` pour un bruit de pas 1. */
export const NOISE_CELLS = 32;
const SIZE = 256;

/** Valeurs du bruit (0–1) du canal `ch` aux pixels de la texture (pure, pour les essais). */
export function noiseChannel(ch: number, size = SIZE, cells = NOISE_CELLS): Float32Array {
  const rnd = mulberry32(101 + ch * 17);
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const k = size / cells;
  const out = new Float32Array(size * size);
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = y / k;
    const iy = Math.floor(fy);
    const ty = sm(fy - iy);
    const y0 = (iy % cells) * cells;
    const y1 = ((iy + 1) % cells) * cells;
    for (let x = 0; x < size; x++) {
      const fx = x / k;
      const ix = Math.floor(fx);
      const tx = sm(fx - ix);
      const x0 = ix % cells;
      const x1 = (ix + 1) % cells;
      const a = lat[y0 + x0] + (lat[y0 + x1] - lat[y0 + x0]) * tx;
      const b = lat[y1 + x0] + (lat[y1 + x1] - lat[y1 + x0]) * tx;
      out[y * size + x] = a + (b - a) * ty;
    }
  }
  return out;
}

let memo: THREE.DataTexture | null = null;
/** Texture partagée (une seule par page : elle ne dépend pas du moteur de rendu). */
export function noiseTexture(): THREE.DataTexture {
  if (memo) return memo;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let ch = 0; ch < 4; ch++) {
    const v = noiseChannel(ch);
    for (let i = 0; i < v.length; i++) data[i * 4 + ch] = Math.round(v[i] * 255);
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  memo = t;
  return t;
}

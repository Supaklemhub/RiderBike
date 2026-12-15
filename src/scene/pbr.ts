// RiderBike — textures PBR libres (Poly Haven, CC0) versionnées dans public/pbr/ (0.7.0).
// Chaque jeu : <nom>_c.webp (couleur, 1K), <nom>_n.webp (normales OpenGL, 1K), <nom>_r.webp
// (rugosité, 512). Sources dans public/pbr/SOURCES.txt et docs/CREDITS.md.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

export interface PbrSet {
  /** Couleur (sRGB). */
  c: THREE.Texture;
  /** Normales (espace tangent, convention OpenGL). */
  n: THREE.Texture;
  /** Rugosité (canal vert lu par three). */
  r: THREE.Texture;
  /** Couleur moyenne (linéaire) : le shader divise par elle pour garder la teinte voulue. */
  mean: THREE.Vector3;
}

const cache = new Map<string, Promise<PbrSet | null>>();
const loader = new THREE.TextureLoader();

function load(url: string, srgb: boolean, aniso: number): Promise<THREE.Texture> {
  return new Promise((ok, ko) =>
    loader.load(
      url,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = aniso;
        ok(t);
      },
      undefined,
      ko,
    ),
  );
}

/** Couleur moyenne linéaire d'une image (réduite à 16 × 16). */
export function meanLinear(img: CanvasImageSource): THREE.Vector3 {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data;
  const m = new THREE.Vector3();
  const lin = (v: number) => {
    const c = v / 255;
    return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  for (let i = 0; i < d.length; i += 4) m.add(new THREE.Vector3(lin(d[i]), lin(d[i + 1]), lin(d[i + 2])));
  return m.multiplyScalar(1 / 256).max(new THREE.Vector3(0.005, 0.005, 0.005));
}

/**
 * Charge un jeu de textures PBR (mis en cache) ; null si un fichier manque (repli sur les
 * textures calculées). `aniso` : filtrage anisotrope (route vue en rasant : 8 à 16).
 */
export function loadPbr(name: string, aniso = 8): Promise<PbrSet | null> {
  const key = `${name}:${aniso}`;
  let p = cache.get(key);
  if (!p) {
    const base = `${import.meta.env.BASE_URL}pbr/${name}`;
    p = Promise.all([load(`${base}_c.webp`, true, aniso), load(`${base}_n.webp`, false, aniso), load(`${base}_r.webp`, false, aniso)])
      .then(([c, n, r]) => ({ c, n, r, mean: meanLinear(c.image as CanvasImageSource) }))
      .catch((e) => {
        console.warn('Textures PBR', name, e);
        return null;
      });
    cache.set(key, p);
  }
  return p;
}

/** Plusieurs jeux d'un coup ; null si l'un d'eux manque. */
export async function loadPbrs<K extends string>(names: K[], aniso = 8): Promise<Record<K, PbrSet> | null> {
  const sets = await Promise.all(names.map((n) => loadPbr(n, aniso)));
  if (sets.some((s) => !s)) return null;
  return Object.fromEntries(names.map((n, i) => [n, sets[i]])) as Record<K, PbrSet>;
}

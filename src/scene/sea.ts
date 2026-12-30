/**
 * Mer des parcours côtiers (0.23.80). La BD TOPO ne décrit pas la mer comme surface d'eau : au
 * large, le masque est vide et le sol sortait en champ vert. La mer est retrouvée au chargement
 * d'après le relief (à 30 cm ou moins au-dessus du niveau zéro, en une nappe qui touche le bord de
 * la carte), puis ajoutée au canal « eau » du masque ; les fichiers ne changent pas.
 */
export const SEA_COURSES = new Set([
  'nice', 'marseille', 'cap-ferrat', 'cote-basque', 'etretat', 'cote-opale', 'oleron', 'ile-de-re',
  'granit-rose', 'carnac', 'piana', 'arcachon', 'cotentin-moulin',
]);

const SEA_ALT = 0.3;

export interface SeaData {
  relief: { nx: number; nz: number; base: number };
  heights: Uint16Array;
  mask?: { w: number; h: number; data: Uint8ClampedArray };
}

/** Ajoute la mer au masque ; rend le nombre de pixels ajoutés. */
export function addSea(r: SeaData, minShare = 0.005): number {
  const m = r.mask;
  if (!m) return 0;
  const { nx, nz, base } = r.relief;
  const H = r.heights;
  const max = (SEA_ALT - base) * 10;
  // Nappes reliées au bord de la grille du relief (les cuvettes à l'intérieur des terres restent).
  const sea = new Uint8Array(nx * nz);
  const seen = new Uint8Array(nx * nz);
  const queue = new Int32Array(nx * nz);
  for (let start = 0; start < nx * nz; start++) {
    if (seen[start] || H[start] > max) continue;
    let head = 0;
    let tail = 0;
    let border = false;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const k = queue[head++];
      const i = k % nx;
      const j = (k - i) / nx;
      if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) border = true;
      for (const o of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < nz - 1 ? k + nx : -1]) {
        if (o < 0 || seen[o] || H[o] > max) continue;
        seen[o] = 1;
        queue[tail++] = o;
      }
    }
    if (border && tail >= nx * nz * minShare) for (let q = 0; q < tail; q++) sea[queue[q]] = 1;
  }
  let added = 0;
  const { w, h, data } = m;
  for (let y = 0; y < h; y++) {
    const gz = Math.min(nz - 1.001, ((y + 0.5) / h) * (nz - 1));
    const j = Math.floor(gz);
    const fz = gz - j;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(nx - 1.001, ((x + 0.5) / w) * (nx - 1));
      const i = Math.floor(gx);
      const fx = gx - i;
      const k = j * nx + i;
      if (!(sea[k] || sea[k + 1] || sea[k + nx] || sea[k + nx + 1])) continue;
      const a = H[k] + (H[k + 1] - H[k]) * fx;
      const b = H[k + nx] + (H[k + nx + 1] - H[k + nx]) * fx;
      if (a + (b - a) * fz > max) continue;
      const o = (y * w + x) * 4;
      // Ni les quais bâtis ni les arbres ne sont noyés.
      if (data[o] > 127 || data[o + 2] > 127 || data[o + 1] > 127) continue;
      data[o + 1] = 255;
      added++;
    }
  }
  return added;
}

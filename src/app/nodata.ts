// RiderBike — photo aérienne IGN : au large, le service WMS renvoie du blanc opaque (pas de
// transparence, même en PNG). On repeint ces zones de la couleur de la mer voisine.
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Remplit les zones presque blanches reliées au bord de l'image (hors couverture IGN) de la couleur
 * moyenne des pixels qui les bordent (à 4 px, au-delà du halo JPEG), puis efface ce halo (2 px).
 * Une tache blanche isolée (toit, nuage) ou trop petite (< 1 % de l'image) est laissée telle quelle.
 * Rend le nombre de pixels repeints. Même calcul dans RiderBike Control (`lib/core/nodata.dart`).
 */
export function fillNoData(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, threshold = 246): number {
  const n = w * h;
  const mask = new Uint8Array(n);
  const white = (i: number) => rgba[i * 4] >= threshold && rgba[i * 4 + 1] >= threshold && rgba[i * 4 + 2] >= threshold;
  const stack: number[] = [];
  const seed = (i: number) => {
    if (mask[i] === 0 && white(i)) {
      mask[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < n - w) seed(i + w);
  }
  let filled = 0;
  for (let i = 0; i < n; i++) filled += mask[i];
  if (filled < n * 0.01) return 0;
  // Couleur : médiane des pixels à 8 px du bord de la zone, hors zone et pas clairs (le liseré sombre
  // du bord de la photo et les vagues sont écartés par la médiane).
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const D = 8;
  for (let i = 0; i < n; i += 3) {
    if (!mask[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of [[D, 0], [-D, 0], [0, D], [0, -D]]) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (mask[j] || rgba[j * 4] + rgba[j * 4 + 1] + rgba[j * 4 + 2] > 540) continue;
      rs.push(rgba[j * 4]);
      gs.push(rgba[j * 4 + 1]);
      bs.push(rgba[j * 4 + 2]);
    }
  }
  const med = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
  const col = rs.length ? [med(rs), med(gs), med(bs)] : [30, 58, 70];
  // Halo JPEG : pixels clairs à moins de 2 px de la zone.
  const halo: number[] = [];
  for (let i = 0; i < n; i++) {
    if (mask[i]) continue;
    const o = i * 4;
    if (Math.min(rgba[o], rgba[o + 1], rgba[o + 2]) < 170) continue;
    const x = i % w;
    const y = (i - x) / w;
    let near = false;
    for (let d = 1; d <= 2 && !near; d++)
      for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx]) near = true;
      }
    if (near) halo.push(i);
  }
  for (const i of halo) mask[i] = 1;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    rgba[i * 4] = col[0];
    rgba[i * 4 + 1] = col[1];
    rgba[i * 4 + 2] = col[2];
  }
  return filled + halo.length;
}

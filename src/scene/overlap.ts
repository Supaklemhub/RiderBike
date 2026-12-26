// RiderBike — tronçons parcourus dans les deux sens (aller-retour, départ) : les deux rubans de
// chaussée se recouvrent, et les bords effrités de l'un se dessinaient au milieu de l'autre (0.23.11).
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Pour chaque point : 1 si une autre portion du tracé (à plus de `apart` m le long) le recouvre. */
export function overlapFlags(x: ArrayLike<number>, z: ArrayLike<number>, halfW: ArrayLike<number>, ds: number, apart = 100): Float32Array {
  const n = x.length;
  const CELL = 8;
  const key = (i: number, j: number) => `${i},${j}`;
  const grid = new Map<string, number[]>();
  for (let k = 0; k < n; k++) {
    const id = key(Math.floor(x[k]! / CELL), Math.floor(z[k]! / CELL));
    const list = grid.get(id);
    if (list) list.push(k);
    else grid.set(id, [k]);
  }
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const ci = Math.floor(x[k]! / CELL);
    const cj = Math.floor(z[k]! / CELL);
    search: for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const m of grid.get(key(ci + a, cj + b)) ?? []) {
          const gap = Math.min(Math.abs(m - k), n - Math.abs(m - k)) * ds;
          if (gap > apart && Math.hypot(x[m]! - x[k]!, z[m]! - z[k]!) < halfW[k]! + halfW[m]! - 0.3) {
            out[k] = 1;
            break search;
          }
        }
  }
  return out;
}

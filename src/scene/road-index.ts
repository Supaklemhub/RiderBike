// SPDX-License-Identifier: AGPL-3.0-or-later
/** Recherche du point de route le plus proche, sur une grille de cases (pur, testé). */
export class RoadIndex {
  // 0.18.2 : clés numériques et recherche en anneaux (la version à clés texte sur 9 × 9 cases
  // prenait 23 s de calcul au chargement de la piste d'Arcachon).
  // 0.22.9 : grille dense (début de chaque case dans un tableau à plat, coordonnées recopiées
  // à la suite) au lieu d'une table de listes : 2,4 s du chargement des Graves passaient ici.
  private gx0 = 0;
  private gz0 = 0;
  private gw = 0;
  private gh = 0;
  private start: Int32Array;
  private idx: Int32Array;
  private pxz: Float64Array;
  /** 0.22.9 : grandes cases (8 × 8) pour les points loin de la route (`far`). */
  private coarse = new Map<number, number[]>();
  private bounds = [Infinity, -Infinity, Infinity, -Infinity];
  constructor(
    private c: { n: number; x: ArrayLike<number>; z: ArrayLike<number> },
    private cell = 60,
  ) {
    const big = cell * 8;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const m = Math.ceil(c.n / 2);
    for (let i = 0; i < c.n; i += 2) {
      const cx = Math.floor(c.x[i] / cell), cz = Math.floor(c.z[i] / cell);
      if (cx < x0) x0 = cx;
      if (cx > x1) x1 = cx;
      if (cz < z0) z0 = cz;
      if (cz > z1) z1 = cz;
      if (i % 8 !== 0) continue; // grandes cases : un point sur huit suffit au-delà de 240 m
      const bx = Math.floor(c.x[i] / big);
      const bz = Math.floor(c.z[i] / big);
      const kb = RoadIndex.key(bx, bz);
      let b = this.coarse.get(kb);
      if (!b) this.coarse.set(kb, (b = []));
      b.push(i);
      const B = this.bounds;
      if (bx < B[0]) B[0] = bx;
      if (bx > B[1]) B[1] = bx;
      if (bz < B[2]) B[2] = bz;
      if (bz > B[3]) B[3] = bz;
    }
    if (m === 0) x0 = x1 = z0 = z1 = 0;
    this.gx0 = x0;
    this.gz0 = z0;
    this.gw = x1 - x0 + 1;
    this.gh = z1 - z0 + 1;
    const cells = this.gw * this.gh;
    const count = new Int32Array(cells + 1);
    const cellOf = (i: number) => (Math.floor(c.x[i] / cell) - x0) * this.gh + (Math.floor(c.z[i] / cell) - z0);
    for (let i = 0; i < c.n; i += 2) count[cellOf(i) + 1]++;
    for (let k = 0; k < cells; k++) count[k + 1] += count[k];
    this.start = count.slice();
    this.idx = new Int32Array(m);
    this.pxz = new Float64Array(m * 2);
    const fill = count;
    for (let i = 0; i < c.n; i += 2) {
      const at = fill[cellOf(i)]++;
      this.idx[at] = i;
      this.pxz[at * 2] = c.x[i];
      this.pxz[at * 2 + 1] = c.z[i];
    }
  }
  private static key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  /** Distance au point de route le plus proche (≤ portée) et son indice ; Infinity au-delà. */
  nearest(x: number, z: number, range = 4): { d: number; i: number } {
    const cell = this.cell;
    const cx = Math.floor(x / cell) - this.gx0;
    const cz = Math.floor(z / cell) - this.gz0;
    const W = this.gw;
    const H = this.gh;
    const S = this.start;
    const P = this.pxz;
    let best = Infinity;
    let bk = -1;
    for (let r = 0; r <= range; r++) {
      const a0 = Math.max(cx - r, 0), a1 = Math.min(cx + r, W - 1);
      for (let a = a0; a <= a1; a++) {
        const edge = a === cx - r || a === cx + r;
        // Sur les colonnes du bord, toute la hauteur de l'anneau ; ailleurs, ses deux bouts.
        const step = edge || r === 0 ? 1 : 2 * r;
        for (let b = cz - r; b <= cz + r; b += step) {
          if (b < 0 || b >= H) continue;
          const k = a * H + b;
          const e = S[k + 1];
          for (let t = S[k]; t < e; t++) {
            const dx = P[t * 2] - x;
            const dz = P[t * 2 + 1] - z;
            const d = dx * dx + dz * dz;
            if (d < best) {
              best = d;
              bk = t;
            }
          }
        }
      }
      // Les cases de l'anneau suivant sont toutes à plus de r × cell du point.
      if (best <= (r * cell) ** 2) break;
    }
    return { d: Math.sqrt(best), i: bk >= 0 ? this.idx[bk] : -1 };
  }
  /** Candidats par grande case (0.22.9) : points à moins de d(centre) + diagonale du centre. */
  private cand = new Map<number, Int32Array>();
  private ring(cx: number, cz: number, r: number, f: (i: number) => void) {
    const visit = (a: number, b: number) => {
      const list = this.coarse.get(RoadIndex.key(cx + a, cz + b));
      if (list) for (let k = 0; k < list.length; k++) f(list[k]);
    };
    if (r === 0) visit(0, 0);
    else {
      for (let a = -r; a <= r; a++) {
        visit(a, -r);
        visit(a, r);
      }
      for (let b = -r + 1; b <= r - 1; b++) {
        visit(-r, b);
        visit(r, b);
      }
    }
  }
  private candidates(cx: number, cz: number): Int32Array {
    const key = RoadIndex.key(cx, cz);
    const got = this.cand.get(key);
    if (got) return got;
    const big = this.cell * 8;
    const X = this.c.x;
    const Z = this.c.z;
    const mx = (cx + 0.5) * big;
    const mz = (cz + 0.5) * big;
    const B = this.bounds;
    const maxR = Math.max(Math.abs(cx - B[0]), Math.abs(cx - B[1]), Math.abs(cz - B[2]), Math.abs(cz - B[3]));
    let best = Infinity;
    let r = 0;
    for (; r <= maxR; r++) {
      this.ring(cx, cz, r, (i) => {
        const d = (X[i] - mx) ** 2 + (Z[i] - mz) ** 2;
        if (d < best) best = d;
      });
      // Anneau r + 1 : à plus de (r + 0,5) × big du centre.
      if (best <= ((r + 0.5) * big) ** 2) break;
    }
    // Un point de la case est à moins de big/√2 du centre : son plus proche est à moins de
    // d(centre) + big/√2 de lui, donc à moins de d(centre) + big·√2 du centre.
    const lim = Math.sqrt(best) + big * Math.SQRT2;
    const out: number[] = [];
    const rMax = Math.min(maxR, Math.ceil(lim / big));
    for (let q = 0; q <= rMax; q++)
      this.ring(cx, cz, q, (i) => {
        if ((X[i] - mx) ** 2 + (Z[i] - mz) ** 2 <= lim * lim) out.push(i);
      });
    const arr = Int32Array.from(out);
    this.cand.set(key, arr);
    return arr;
  }
  /** Point de route le plus proche sans limite de portée (au-delà de 4 cases : un point sur huit). */
  far(x: number, z: number): { d: number; i: number } {
    const near = this.nearest(x, z);
    // Sûr seulement à moins de 4 cases : au-delà, un point de l'anneau suivant peut être plus près.
    if (near.i >= 0 && near.d <= 4 * this.cell) return near;
    const big = this.cell * 8;
    const list = this.candidates(Math.floor(x / big), Math.floor(z / big));
    const X = this.c.x;
    const Z = this.c.z;
    let best = Infinity;
    let bi = -1;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const dx = X[i] - x;
      const dz = Z[i] - z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    return { d: Math.sqrt(best), i: bi };
  }
}

// SPDX-License-Identifier: AGPL-3.0-or-later
/** Recherche du point de route le plus proche, sur une grille de cases (pur, testé). */
export class RoadIndex {
  // 0.18.2 : clés numériques et recherche en anneaux (la version à clés texte sur 9 × 9 cases
  // prenait 23 s de calcul au chargement de la piste d'Arcachon).
  private grid = new Map<number, number[]>();
  constructor(
    private c: { n: number; x: ArrayLike<number>; z: ArrayLike<number> },
    private cell = 60,
  ) {
    for (let i = 0; i < c.n; i += 2) {
      const k = RoadIndex.key(Math.floor(c.x[i] / cell), Math.floor(c.z[i] / cell));
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(i);
    }
  }
  private static key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  /** Distance au point de route le plus proche (≤ portée) et son indice ; Infinity au-delà. */
  nearest(x: number, z: number, range = 4): { d: number; i: number } {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const X = this.c.x;
    const Z = this.c.z;
    let best = Infinity;
    let bi = -1;
    const scan = (a: number, b: number) => {
      const list = this.grid.get(RoadIndex.key(cx + a, cz + b));
      if (!list) return;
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
    };
    for (let r = 0; r <= range; r++) {
      if (r === 0) scan(0, 0);
      else {
        for (let a = -r; a <= r; a++) {
          scan(a, -r);
          scan(a, r);
        }
        for (let b = -r + 1; b <= r - 1; b++) {
          scan(-r, b);
          scan(r, b);
        }
      }
      // Les cases de l'anneau suivant sont toutes à plus de r × cell du point.
      if (best <= (r * this.cell) ** 2) break;
    }
    return { d: Math.sqrt(best), i: bi };
  }
}

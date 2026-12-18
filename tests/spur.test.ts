import { describe, expect, it } from 'vitest';
import { trimSpur } from '../src/scene/course';

/** Boucle carrée de 400 m au pas de 10 m, départ à `off` m à côté de la route (crochet). */
function loop(off: number) {
  const x: number[] = [];
  const z: number[] = [];
  for (let i = 0; i < 160; i++) {
    const s = i * 10;
    const side = Math.floor(s / 400);
    const t = s % 400;
    x.push([t, 400, 400 - t, 0][side]);
    z.push([0, t, 400, 400 - t][side]);
  }
  if (off) {
    // Départ hors de la route ; la fin repasse sur la route à 3 m du 2e point avant d'y retourner.
    x.unshift(-off);
    z.unshift(0);
    x.push(0);
    z.push(3);
  }
  return { route: { pas: 10, x, z, y: x.map(() => 0) }, ponts: [[30, 40]] as [number, number][], etroit: [[0, 5]] as [number, number][] };
}

describe('crochet au départ des boucles', () => {
  it('retire le point hors de la route et décale les plages', () => {
    const r = loop(8);
    expect(trimSpur(r)).toBe(1);
    expect(r.route.x[0]).toBe(0);
    expect(r.route.x.length).toBe(160);
    expect(r.ponts).toEqual([[29, 39]]);
    expect(r.etroit).toEqual([[0, 4]]);
  });
  it('ne touche pas une boucle propre', () => {
    const r = loop(0);
    expect(trimSpur(r)).toBe(0);
    expect(r.route.x.length).toBe(160);
  });
});

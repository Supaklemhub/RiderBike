import { describe, expect, it } from 'vitest';
import { distAt, formatGap, ghostGap, pickGhost, timeAt, trackOf, type GhostSource } from '../src/app/ghost';

/** Sortie à vitesse constante v (m/s), partie de `start` sur une boucle de `len` m. */
function ride(id: string, v: number, n: number, start = 0, len = 5000, courseId = 'graves'): GhostSource {
  return {
    id,
    startedAt: 0,
    courseId,
    samples: Array.from({ length: n }, (_, k) => ({ d: v * (k + 1), cp: (start + v * (k + 1)) % len, c: 85, v: v * 3.6 })),
  };
}

describe('fantôme (0.13.0)', () => {
  it('piste : distance et temps interpolés', () => {
    const tr = trackOf(ride('a', 8, 700), true, 5000, 0)!;
    expect(distAt(tr, 10.5)).toBeCloseTo(84);
    expect(timeAt(tr, 84)).toBeCloseTo(10.5);
    expect(tr.timeS).toBeCloseTo(625);
    expect(distAt(tr, 10000)).toBeNull();
  });
  it('écart : plus lent que le fantôme = en retard', () => {
    const tr = trackOf(ride('a', 10, 600), true, 5000, 0)!;
    const g = ghostGap(tr, 100, 800);
    expect(g.s).toBeCloseTo(20);
    expect(g.m).toBeCloseTo(200);
    expect(formatGap(g.s!)).toBe('+0:20');
    expect(formatGap(-65)).toBe('−1:05');
  });
  it('sortie qui ne part pas de la ligne : écartée', () => {
    expect(trackOf(ride('a', 8, 700, 1500), true, 5000, 0)).toBeNull();
    // Près de la ligne en arrivant de la fin du tour : acceptée.
    expect(trackOf(ride('a', 8, 700, 4960), true, 5000, 0)).not.toBeNull();
  });
  it('meilleure sortie : la plus rapide qui finit, même parcours seulement', () => {
    const rides = [ride('lent', 7, 900), ride('vite', 9, 700), ride('court', 12, 100), ride('autre', 15, 900, 0, 5000, 'medoc')];
    expect(pickGhost(rides, 'graves', true, 5000, 0)?.id).toBe('vite');
    expect(pickGhost(rides, 'graves', true, 5000, 0, 'vite')?.id).toBe('lent');
    expect(pickGhost([ride('court', 12, 100)], 'graves', true, 5000, 0)?.id).toBe('court');
    expect(pickGhost(rides, 'ventoux', true, 5000, 0)).toBeNull();
  });
});

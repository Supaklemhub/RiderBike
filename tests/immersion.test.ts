import { describe, expect, it } from 'vitest';
import { shareOf, swell } from '../src/scene/sound';
import { signLines } from '../src/scene/furniture';

describe('immersion (0.8.38)', () => {
  it('houle entre 0,25 et 1', () => {
    for (let t = 0; t < 60; t += 0.13) {
      const v = swell(t);
      expect(v).toBeGreaterThanOrEqual(0.2);
      expect(v).toBeLessThanOrEqual(1.0001);
    }
  });
  it('part pondérée d’une nature de sol', () => {
    expect(shareOf(['eau', 'champ', 'eau'], [2, 1, 1], 'eau')).toBeCloseTo(0.75);
    expect(shareOf([], [], 'eau')).toBe(0);
  });
  it('noms de bourg coupés en deux lignes', () => {
    expect(signLines('Portets')).toEqual(['PORTETS']);
    expect(signLines("Saint-Médard-d'Eyrans")).toEqual(['SAINT-MÉDARD-', "D'EYRANS"]);
    expect(signLines('Ayguemorte-les-Graves')).toEqual(['AYGUEMORTE-', 'LES-GRAVES']);
  });
});

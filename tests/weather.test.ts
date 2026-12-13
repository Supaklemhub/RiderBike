import { describe, expect, it } from 'vitest';
import { planWeather, weatherAt } from '../src/scene/weather';

describe('météo automatique', () => {
  it('est reproductible et commence à 0', () => {
    expect(planWeather(5)).toEqual(planWeather(5));
    expect(planWeather(5)[0].at).toBe(0);
  });
  it('suit un ordre plausible (jamais de retour de la nuit, pas de pluie la nuit)', () => {
    for (let s = 1; s < 400; s++) {
      const p = planWeather(s);
      let night = false;
      for (let i = 0; i < p.length; i++) {
        if (i > 0) {
          expect(p[i].ambiance).not.toBe(p[i - 1].ambiance);
          expect(p[i].at - p[i - 1].at).toBeGreaterThanOrEqual(480);
        }
        if (night) expect(p[i].ambiance).toBe('nuit');
        if (p[i].ambiance === 'nuit') night = true;
      }
    }
  });
  it('varie selon la graine (départs et changements)', () => {
    const starts = new Set<string>();
    let changes = 0;
    for (let s = 1; s < 200; s++) {
      const p = planWeather(s, 3600);
      starts.add(p[0].ambiance);
      changes += p.length - 1;
    }
    expect(starts.size).toBe(4);
    expect(changes).toBeGreaterThan(100);
  });
  it('donne l’ambiance à un instant', () => {
    const p = [{ at: 0, ambiance: 'jour' as const }, { at: 600, ambiance: 'pluie' as const }];
    expect(weatherAt(p, 599)).toBe('jour');
    expect(weatherAt(p, 600)).toBe('pluie');
  });
});

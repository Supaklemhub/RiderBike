import { describe, expect, it } from 'vitest';
import { planWeather, weatherAt } from '../src/scene/weather';

describe('météo automatique', () => {
  it('est reproductible et commence à 0', () => {
    expect(planWeather(5)).toEqual(planWeather(5));
    expect(planWeather(5)[0].at).toBe(0);
  });
  it('suit un ordre plausible (jamais de nuit, l’heure ne recule pas)', () => {
    const order = { aube: 0, jour: 1, soir: 2 } as Record<string, number>;
    for (let s = 1; s < 400; s++) {
      const p = planWeather(s);
      let hour = 0;
      for (let i = 0; i < p.length; i++) {
        expect(p[i].ambiance).not.toBe('nuit');
        if (i > 0) {
          expect(p[i].ambiance).not.toBe(p[i - 1].ambiance);
          expect(p[i].at - p[i - 1].at).toBeGreaterThanOrEqual(480);
        }
        const o = order[p[i].ambiance];
        if (o !== undefined) {
          expect(o).toBeGreaterThanOrEqual(hour);
          hour = o;
        }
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

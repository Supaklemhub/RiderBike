import { describe, expect, it } from 'vitest';
import { rollShake, shakeAmp, streakLevel } from '../src/scene/speedfx';

describe('effets de vitesse', () => {
  it('filets d’air : rien en dessous de 30 km/h, plus en descente, moins sous la pluie', () => {
    expect(streakLevel(25, 0, 0)).toBe(0);
    expect(streakLevel(45, 0, 0)).toBeGreaterThan(0.3);
    expect(streakLevel(40, -7, 0)).toBeGreaterThan(streakLevel(40, 0, 0));
    expect(streakLevel(45, 0, 1)).toBeLessThan(streakLevel(45, 0, 0));
    expect(streakLevel(90, -12, 0)).toBeLessThanOrEqual(1);
  });
  it('vibration : nulle à l’arrêt, plus forte sur une petite route', () => {
    expect(shakeAmp(0, false)).toBe(0);
    expect(shakeAmp(40, true)).toBeGreaterThan(shakeAmp(40, false));
    expect(shakeAmp(80, true)).toBeLessThan(0.01);
  });
  it('roulage : suit la distance, choc au joint de la route, plus fort sur un pont', () => {
    expect(rollShake(12.3, 'route')).toEqual(rollShake(12.3, 'route'));
    const peak = (surf: 'route' | 'pont', at: number) => {
      let m = 0;
      for (let d = at; d < at + 0.6; d += 0.01) m = Math.max(m, Math.abs(rollShake(d, surf)[1]) - Math.abs(rollShake(d + 5, surf)[1]));
      return m;
    };
    expect(peak('route', 23)).toBeGreaterThan(0.2);
    expect(peak('pont', 25)).toBeGreaterThan(peak('route', 23));
    for (let d = 0; d < 50; d += 0.37) for (const v of rollShake(d, 'bourg')) expect(Math.abs(v)).toBeLessThan(3);
  });
});

import { describe, expect, it } from 'vitest';
import { shakeAmp, streakLevel } from '../src/scene/speedfx';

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
});

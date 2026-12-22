import { describe, expect, it } from 'vitest';
import { HAZE, hazeFactor } from '../src/scene/haze';

describe('brume', () => {
  it('nulle au pied, croissante avec la distance', () => {
    expect(hazeFactor(0, 0, 1000, 1400)).toBe(0);
    const a = hazeFactor(100, 0, 1000, 1400);
    const b = hazeFactor(600, 0, 1000, 1400);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(b).toBeLessThanOrEqual(HAZE.max);
  });
  it('plus dense dans les vallées, plus claire sur les sommets', () => {
    expect(hazeFactor(500, -200, 1000, 1400)).toBeGreaterThan(hazeFactor(500, 0, 1000, 1400));
    expect(hazeFactor(500, 300, 1000, 1400)).toBeLessThan(hazeFactor(500, 0, 1000, 1400));
  });
  it('cache le bout du monde', () => {
    expect(hazeFactor(1400, 0, 1000, 1400)).toBeCloseTo(1, 5);
    // Sommets : silhouette gardée un peu plus loin, cachée à 1,12 × la limite.
    expect(hazeFactor(1400, 500, 1000, 1400)).toBeLessThan(1);
    expect(hazeFactor(1400 * 1.12, 500, 1000, 1400)).toBeCloseTo(1, 5);
  });
});

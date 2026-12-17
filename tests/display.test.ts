import { describe, expect, it } from 'vitest';
import { capped30, rateFromGaps } from '../src/platform/display';

describe('cadence de l’écran (0.8.36)', () => {
  it('médiane des écarts', () => {
    expect(Math.round(rateFromGaps([16.7, 16.6, 50, 16.7, 16.8]))).toBe(60);
    expect(Math.round(rateFromGaps([33.3, 33.4, 33.3, 16.7, 33.3]))).toBe(30);
    expect(rateFromGaps([])).toBeNaN();
  });
  it('plafond à 30 i/s', () => {
    expect(capped30(30)).toBe(true);
    expect(capped30(60)).toBe(false);
    expect(capped30(NaN)).toBe(false);
  });
});

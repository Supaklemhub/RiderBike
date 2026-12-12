import { describe, expect, it } from 'vitest';
import { freewheelRate, windLevel } from '../src/scene/sound';

describe('sons', () => {
  it('vent : nul à l’arrêt, croissant, plafonné', () => {
    expect(windLevel(0)).toBe(0);
    expect(windLevel(20)).toBeLessThan(windLevel(40));
    expect(windLevel(90)).toBe(1);
  });
  it('roue libre : cliquetis proportionnels à la vitesse, plafonnés', () => {
    expect(freewheelRate(0)).toBe(0);
    expect(freewheelRate(18)).toBeCloseTo((5 / 2.1) * 24, 5);
    expect(freewheelRate(80)).toBe(60);
  });
});

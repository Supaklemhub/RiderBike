import { describe, expect, it } from 'vitest';
import { estimateMinutes, formatMinutes } from '../src/app/estimate';

describe('estimateMinutes', () => {
  it('plat : environ 30 km/h à 140 W', () => {
    const m = estimateMinutes(15, 0, 200, 84);
    expect(m).toBeGreaterThan(25);
    expect(m).toBeLessThan(40);
  });
  it('le dénivelé allonge la sortie', () => {
    expect(estimateMinutes(54, 1600, 200, 84)).toBeGreaterThan(180);
    expect(estimateMinutes(54, 1600, 200, 84)).toBeGreaterThan(estimateMinutes(54, 0, 200, 84) * 1.8);
  });
  it('format', () => {
    expect(formatMinutes(23)).toBe('25 min');
    expect(formatMinutes(100)).toBe('1 h 40');
    expect(formatMinutes(120)).toBe('2 h');
  });
});

import { describe, expect, test } from 'vitest';
import { findClimbs } from '../src/app/climbs';

const ds = 10;
const profile = (f: (d: number) => number, km: number) => Float32Array.from({ length: (km * 1000) / ds }, (_, i) => f(i * ds));

describe('findClimbs', () => {
  test('une montée de 5 km à 8 % puis descente', () => {
    const alt = profile((d) => (d < 2000 ? 200 : d < 7000 ? 200 + (d - 2000) * 0.08 : Math.max(200, 600 - (d - 7000) * 0.06)), 20);
    const c = findClimbs(alt, ds, false);
    expect(c.length).toBe(1);
    expect(c[0].top).toBeCloseTo(7000, -2);
    expect(c[0].start).toBeCloseTo(2000, -2);
    expect(c[0].gain).toBeCloseTo(400, -1);
    expect(c[0].avg).toBeCloseTo(8, 0);
  });
  test('faux plat et bosses ignorés', () => {
    const alt = profile((d) => 100 + Math.sin(d / 400) * 15 + d * 0.01, 10);
    expect(findClimbs(alt, ds, false)).toEqual([]);
  });
  test('replat de 10 m dans la montée : une seule montée', () => {
    const alt = profile((d) => {
      if (d < 3000) return d * 0.07;
      if (d < 3500) return 210 - (d - 3000) * 0.02;
      if (d < 6000) return 200 + (d - 3500) * 0.07;
      return 375 - (d - 6000) * 0.05;
    }, 12);
    const c = findClimbs(alt, ds, false);
    expect(c.length).toBe(1);
    expect(c[0].start).toBeLessThan(100);
    expect(c[0].gain).toBeGreaterThan(360);
  });
  test('boucle : montée qui passe par la ligne de départ', () => {
    const alt = profile((d) => {
      const x = (d + 3000) % 12000; // pied à 9 km, sommet à 3 km (après le départ)
      return x < 6000 ? 100 + x * 0.06 : 460 - (x - 6000) * 0.06;
    }, 12);
    const c = findClimbs(alt, ds, true);
    expect(c.length).toBe(1);
    expect(c[0].top).toBeCloseTo(3000, -2);
    expect(c[0].start).toBeCloseTo(9000, -2);
  });
  test('longue vallée en faux plat avant le pied : non comptée', () => {
    const alt = profile((d) => (d < 10000 ? 100 + d * 0.003 + Math.sin(d / 300) * 2 : d < 15000 ? 130 + (d - 10000) * 0.08 : 530 - (d - 15000) * 0.08), 20);
    const c = findClimbs(alt, ds, false);
    expect(c.length).toBe(1);
    expect(c[0].start).toBeGreaterThan(9500);
    expect(c[0].avg).toBeGreaterThan(7);
  });
});

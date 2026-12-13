import { describe, expect, it } from 'vitest';
import { encodeFit, fitCrc, rideStats, type FitPoint } from '../src/app/fit';

function ride(n: number, p = (i: number) => 150 + (i % 60 < 30 ? 50 : -50)): FitPoint[] {
  const pts: FitPoint[] = [];
  let d = 0;
  for (let i = 0; i < n; i++) {
    d += 30 / 3.6;
    pts.push({ t: i, p: p(i), c: 90, hr: i % 100 === 0 ? 0 : 140, v: 30, d, alt: 200 + Math.sin(i / 100) * 20 });
  }
  return pts;
}

describe('fichier .fit', () => {
  it('a un en-tête et un CRC valides', () => {
    const f = encodeFit({ startedAt: Date.UTC(2026, 11, 13, 9, 0, 0), points: ride(600) });
    expect(f[0]).toBe(14);
    expect(String.fromCharCode(...f.subarray(8, 12))).toBe('.FIT');
    const dv = new DataView(f.buffer);
    expect(dv.getUint32(4, true)).toBe(f.length - 16);
    expect(fitCrc(f.subarray(0, 12))).toBe(dv.getUint16(12, true));
    // Le CRC de tout le fichier, CRC final compris, vaut 0.
    expect(fitCrc(f)).toBe(0);
  });
  it('calcule le CRC FIT de référence', () => {
    expect(fitCrc(new TextEncoder().encode('123456789'))).toBe(0xbb3d);
  });
});

describe('résumé de sortie', () => {
  it('puissance normalisée, TSS, dénivelé', () => {
    const s = rideStats(ride(3600), 200);
    expect(s.avgPower).toBe(150);
    expect(s.normalizedPower).toBeGreaterThan(150);
    expect(s.normalizedPower).toBeLessThan(200);
    expect(s.intensity).toBeCloseTo(s.normalizedPower / 200, 2);
    expect(s.tss).toBeCloseTo(100 * (s.normalizedPower / 200) ** 2, 0);
    expect(s.distanceM).toBeCloseTo(30000, -1);
    expect(s.ascentM).toBeGreaterThan(20);
    expect(s.avgHr).toBe(140);
  });
  it('puissance constante : NP = moyenne', () => {
    const s = rideStats(ride(600, () => 120), 120);
    expect(s.normalizedPower).toBe(120);
    expect(s.intensity).toBe(1);
  });
});

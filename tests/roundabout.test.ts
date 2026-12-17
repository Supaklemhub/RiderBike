import { describe, expect, it } from 'vitest';
import { findRoundabouts } from '../src/scene/roundabout';

const arc = (cx: number, cz: number, r: number, a0: number, a1: number, n = 12) => {
  const pts = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) {
    const a = a0 + ((a1 - a0) * k) / (n - 1);
    pts[k * 2] = cx + Math.cos(a) * r;
    pts[k * 2 + 1] = cz + Math.sin(a) * r;
  }
  return { w: 70, kind: 0, pts };
};

describe('ronds-points (0.8.53)', () => {
  it('regroupe les arcs d’un même anneau, ignore les rues droites et les grands virages', () => {
    const line = { w: 50, kind: 0, pts: new Float32Array([0, 0, 10, 0, 20, 0, 30, 0, 40, 0]) };
    const found = findRoundabouts([arc(100, 50, 12, 0, 1.2), arc(100.5, 50, 12.3, 2, 3.4), arc(100, 50, 12, 4, 5.5), line, arc(0, 0, 80, 0, 0.6)]);
    expect(found.length).toBe(1);
    expect(found[0].x).toBeCloseTo(100.2, 0);
    expect(found[0].z).toBeCloseTo(50, 0);
    expect(found[0].r).toBeGreaterThan(11.8);
    expect(found[0].r).toBeLessThan(12.5);
  });
});

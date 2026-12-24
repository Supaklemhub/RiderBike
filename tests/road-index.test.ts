import { describe, expect, it } from 'vitest';
import { RoadIndex } from '../src/scene/road-index';

describe('RoadIndex', () => {
  it('donne la même distance qu’une recherche exhaustive sur la portée', () => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const n = 3000;
    const x: number[] = [];
    const z: number[] = [];
    let px = 0, pz = 0, h = 0;
    for (let i = 0; i < n; i++) {
      h += (rnd() - 0.5) * 0.3;
      px += Math.cos(h) * 10;
      pz += Math.sin(h) * 10;
      x.push(px);
      z.push(pz);
    }
    const c = { n, x, z };
    const idx = new RoadIndex(c, 60);
    for (let t = 0; t < 2000; t++) {
      const k = Math.floor(rnd() * n);
      const qx = x[k] + (rnd() - 0.5) * 500;
      const qz = z[k] + (rnd() - 0.5) * 500;
      const range = 1 + Math.floor(rnd() * 4);
      const r = idx.nearest(qx, qz, range);
      // Référence : mêmes cases (9 × 9 au plus), tous les points indexés (un sur deux).
      const cx = Math.floor(qx / 60), cz = Math.floor(qz / 60);
      let best = Infinity;
      for (let i = 0; i < n; i += 2) {
        const a = Math.floor(x[i] / 60) - cx, b = Math.floor(z[i] / 60) - cz;
        if (Math.abs(a) > range || Math.abs(b) > range) continue;
        best = Math.min(best, Math.hypot(x[i] - qx, z[i] - qz));
      }
      expect(r.d).toBeCloseTo(best, 9);
      if (best < Infinity) expect(Math.hypot(x[r.i] - qx, z[r.i] - qz)).toBeCloseTo(best, 9);
    }
  });
  it('far : point le plus proche sans limite de portée', () => {
    let s = 11;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const n = 4000;
    const x: number[] = [];
    const z: number[] = [];
    let px = 0, pz = 0, h = 0;
    for (let i = 0; i < n; i++) {
      h += (rnd() - 0.5) * 0.2;
      px += Math.cos(h) * 6;
      pz += Math.sin(h) * 6;
      x.push(px);
      z.push(pz);
    }
    const idx = new RoadIndex({ n, x, z }, 60);
    for (let t = 0; t < 1500; t++) {
      const k = Math.floor(rnd() * n);
      const span = t % 3 === 0 ? 400 : 6000;
      const qx = x[k] + (rnd() - 0.5) * span;
      const qz = z[k] + (rnd() - 0.5) * span;
      let best = Infinity;
      for (let i = 0; i < n; i += 2) best = Math.min(best, Math.hypot(x[i] - qx, z[i] - qz));
      const r = idx.far(qx, qz);
      // Au-delà de 4 cases, un point sur huit (48 m entre points retenus ; jusqu’à 42 m au bout du tracé).
      expect(r.d).toBeGreaterThanOrEqual(best - 1e-9);
      expect(r.d).toBeLessThanOrEqual(best + 42.5);
      expect(Math.hypot(x[r.i] - qx, z[r.i] - qz)).toBeCloseTo(r.d, 9);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { parseFences, parseStreets } from '../src/scene/course';
import { fenceHeight, hash01 } from '../src/scene/fences';
import { cutAtStreets, densifyStreet, streetMask } from '../src/scene/streets';

function bin(vals: number[]): ArrayBuffer {
  return new Int16Array(vals).buffer;
}

describe('rues voisines (0.8.46)', () => {
  it('lit rues.bin', () => {
    // 2 rues : 5 m de large (route), 3 points ; 3 m (chemin), 2 points.
    const s = parseStreets(bin([1, 2, 50, 0, 3, 0, 0, 20, 0, 20, 40, 30, 1, 2, -10, -10, -10, -30]));
    expect(s).toHaveLength(2);
    expect(s[0].w).toBe(5);
    expect(s[0].kind).toBe(0);
    expect(Array.from(s[0].pts)).toEqual([0, 0, 10, 0, 10, 20]);
    expect(s[1].kind).toBe(1);
    expect(Array.from(s[1].pts)).toEqual([-5, -5, -5, -15]);
  });

  it('refuse une autre version et un fichier tronqué', () => {
    expect(parseStreets(bin([2, 1, 50, 0, 2, 0, 0, 4, 4]))).toEqual([]);
    expect(parseStreets(bin([1, 1, 50, 0, 5, 0, 0]))).toEqual([]);
  });

  it('densifie et couvre la chaussée', () => {
    const p = densifyStreet(new Float32Array([0, 0, 10, 0]), 2);
    expect(p.length / 2).toBe(6);
    expect(p[p.length - 2]).toBe(10);
    const m = streetMask([{ w: 5, kind: 0, pts: new Float32Array([0, 0, 30, 0]) }]);
    expect(m.has(15, 0)).toBe(true);
    expect(m.has(15, 2.4)).toBe(true);
    expect(m.has(15, 8)).toBe(false);
    expect(m.has(45, 0)).toBe(false);
  });
});

describe('clôtures du cadastre (0.8.47)', () => {
  it('lit clotures.bin', () => {
    const f = parseFences(new Int16Array([1, 2, 0, 0, 20, 0, 0, 123, 20, 0, 26, 0, 4, 123]).buffer);
    expect(f).toHaveLength(2);
    expect(f[0]).toEqual({ x1: 0, z1: 0, x2: 10, z2: 0, kind: 0, seed: 123 });
    expect(f[1].kind).toBe(4);
    expect(f[1].x2).toBe(13);
    expect(parseFences(new Int16Array([2, 1, 0, 0, 2, 0, 0, 1]).buffer)).toEqual([]);
  });

  it('plus de 5 461 segments (compte au-delà de 32 767 valeurs)', () => {
    const n = 6000;
    const a = new Int16Array(2 + n * 6);
    a[0] = 1;
    a[1] = n;
    expect(parseFences(a.buffer)).toHaveLength(n);
  });

  it('hauteurs plausibles et tirage stable', () => {
    for (let s = 0; s < 200; s++) {
      for (const k of [0, 1, 2, 3, 4]) {
        const h = fenceHeight(k, s);
        expect(h).toBeGreaterThan(1.3);
        expect(h).toBeLessThan(2.35);
      }
      expect(hash01(s, 3)).toBe(hash01(s, 3));
      expect(hash01(s, 3)).toBeGreaterThanOrEqual(0);
      expect(hash01(s, 3)).toBeLessThan(1);
    }
  });
});

describe('clôtures au débouché des rues', () => {
  it('coupe la partie qui barre la rue et garde le reste', () => {
    const out = cutAtStreets([{ x1: 10, z1: -10, x2: 10, z2: 10, kind: 1 }], [{ w: 5, kind: 0, pts: new Float32Array([0, 0, 30, 0]) }]);
    expect(out).toHaveLength(2);
    expect(out.every((f) => Math.min(Math.abs(f.z1), Math.abs(f.z2)) >= 2)).toBe(true);
    const side = { x1: 0, z1: 4, x2: 30, z2: 4 };
    expect(cutAtStreets([side], [{ w: 5, kind: 0, pts: new Float32Array([0, 0, 30, 0]) }])).toEqual([side]);
  });
});

import { describe, expect, it } from 'vitest';
import { parseStreets } from '../src/scene/course';
import { densifyStreet, streetMask } from '../src/scene/streets';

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

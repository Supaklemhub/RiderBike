import { describe, expect, it } from 'vitest';
import { parseBuildings } from '../src/scene/course';

describe('batiments.bin', () => {
  it('lit hauteur, genre et emprise (pas de 0,5 m)', () => {
    const a = new Int16Array([2, 123, 0, 3, 0, 0, 20, 0, 20, -10, 55, 2, 4, -2, -2, 2, -2, 2, 2, -2, 2]);
    const b = parseBuildings(a.buffer);
    expect(b).toHaveLength(2);
    expect(b[0].h).toBeCloseTo(12.3);
    expect(b[0].kind).toBe(0);
    expect(Array.from(b[0].pts)).toEqual([0, 0, 10, 0, 10, -5]);
    expect(b[1].kind).toBe(2);
    expect(b[1].pts.length).toBe(8);
  });
});

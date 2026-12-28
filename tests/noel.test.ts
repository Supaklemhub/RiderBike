import { describe, expect, it } from 'vitest';
import { buildNoel, isNoel } from '../src/scene/noel';

describe('décorations de Noël', () => {
  it('du 1er décembre au 6 janvier seulement', () => {
    expect(isNoel(new Date(2026, 11, 1))).toBe(true);
    expect(isNoel(new Date(2027, 0, 6))).toBe(true);
    expect(isNoel(new Date(2027, 0, 7))).toBe(false);
    expect(isNoel(new Date(2026, 10, 30))).toBe(false);
  });
  it('reste léger : guirlande et sapin sous 600 triangles chacun', () => {
    const g = buildNoel([{ ax: -7, az: 0, bx: 7, bz: 0, y: 5.6 }], []);
    const s = buildNoel([], [{ x: 0, y: 0, z: 0 }]);
    const tris = (list: ReturnType<typeof buildNoel>) => list.reduce((n, m) => n + m.geometry.getAttribute('position').count / 3, 0);
    expect(tris(g)).toBeLessThan(600);
    expect(tris(s)).toBeLessThan(600);
  });
});

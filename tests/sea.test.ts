import { describe, expect, it } from 'vitest';
import { addSea } from '../src/scene/sea';

describe('mer des parcours côtiers', () => {
  it('ajoute la nappe qui touche le bord, pas la cuvette intérieure ni le bâti', () => {
    // Relief 5 × 5, base -5 m : 50 = niveau zéro. Deux colonnes de mer à gauche, une cuvette au milieu droit.
    const heights = new Uint16Array(25).fill(200);
    for (let j = 0; j < 5; j++) heights[j * 5] = heights[j * 5 + 1] = 30;
    heights[2 * 5 + 3] = 30;
    const data = new Uint8ClampedArray(4 * 4 * 4);
    data[2] = 255; // bâti en haut à gauche
    const r = { relief: { nx: 5, nz: 5, base: -5 }, heights, mask: { w: 4, h: 4, data } };
    expect(addSea(r)).toBeGreaterThan(0);
    const wet = (x: number, y: number) => data[(y * 4 + x) * 4 + 1] === 255;
    expect(wet(0, 1)).toBe(true);
    expect(wet(0, 0)).toBe(false);
    expect(wet(2, 2)).toBe(false);
    expect(wet(3, 1)).toBe(false);
  });
});

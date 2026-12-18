import { describe, expect, it } from 'vitest';
import { paletteSaturation, wallTint, WALL_ACCENTS } from '../src/scene/facade';
import { mulberry32 } from '../src/scene/noise';
import { REGIONS } from '../src/scene/regions';

describe('couleur des murs (0.13.7)', () => {
  const pal = REGIONS.graves.walls;

  it('deux bâtiments à la suite n’ont jamais la même teinte de palette', () => {
    let prev = -1;
    for (let k = 0; k < 400; k++) {
      const t = wallTint(pal, prev, mulberry32(k * 31 + 7), { accent: false });
      expect(t.index).not.toBe(prev);
      prev = t.index;
    }
  });

  it('couleurs variées et restant claires', () => {
    const seen = new Set<number>();
    for (let k = 0; k < 300; k++) {
      const { hex } = wallTint(pal, -1, mulberry32(k), { accent: true });
      seen.add(hex);
      const l = (((hex >> 16) & 255) + ((hex >> 8) & 255) + (hex & 255)) / 3;
      expect(l).toBeGreaterThan(105);
    }
    expect(seen.size).toBeGreaterThan(250);
  });

  it('accents : environ 28 % hors ville, peu dans une région aux murs blancs, jamais sans accent', () => {
    const rate = (p: number[], accent: boolean) => {
      let n = 0;
      for (let k = 0; k < 2000; k++) if (wallTint(p, -1, mulberry32(k + 99), { accent }).index === -1) n++;
      return n / 2000;
    };
    expect(rate(pal, true)).toBeGreaterThan(0.1);
    expect(rate(pal, true)).toBeLessThan(0.34);
    expect(rate(pal, false)).toBe(0);
    expect(paletteSaturation(REGIONS.charente.walls)).toBeLessThan(0.06);
    expect(paletteSaturation(pal)).toBeGreaterThan(0.06);
    expect(rate(REGIONS.charente.walls, true)).toBeLessThan(0.09);
    expect(WALL_ACCENTS.length).toBeGreaterThan(5);
  });
});

import { describe, expect, it } from 'vitest';
import { fillNoData } from '../src/app/nodata';

function image(w: number, h: number, px: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = px(x, y);
      a.set([r, g, b, 255], (y * w + x) * 4);
    }
  return a;
}

describe('zones hors couverture IGN', () => {
  it('repeint le blanc relié au bord de la couleur de la mer voisine', () => {
    const w = 40;
    const a = image(w, w, (x) => (x < 15 ? [255, 255, 255] : [20, 60, 80]));
    const n = fillNoData(a, w, w);
    expect(n).toBeGreaterThanOrEqual(15 * w);
    expect([a[0], a[1], a[2]]).toEqual([20, 60, 80]);
  });
  it('laisse un toit blanc isolé', () => {
    const w = 40;
    const a = image(w, w, (x, y) => (x > 15 && x < 22 && y > 15 && y < 22 ? [255, 255, 255] : [90, 110, 70]));
    expect(fillNoData(a, w, w)).toBe(0);
    expect(a[(18 * w + 18) * 4]).toBe(255);
  });
  it('ignore une petite tache blanche au bord', () => {
    const w = 100;
    const a = image(w, w, (x, y) => (x < 3 && y < 3 ? [255, 255, 255] : [90, 110, 70]));
    expect(fillNoData(a, w, w)).toBe(0);
  });
});

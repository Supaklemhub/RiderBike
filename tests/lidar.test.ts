import { describe, expect, it } from 'vitest';
import { parseLidar, type Building } from '../src/scene/course';
import { footprintRects } from '../src/scene/city';

describe('lidar.bin (0.8.43)', () => {
  it('complète les bâtiments et lit les arbres', () => {
    const rgb565 = (31 << 11) | (32 << 5) | 0; // orange
    const v = [2, 2, 1, 0, 35, 62, rgb565 - 65536, 0, -1, -1, 0, 0, 20, -40, 125, 31];
    const buf = new Int16Array(v).buffer;
    const b: Building[] = [
      { h: 6, kind: 0, pts: new Float32Array(6) },
      { h: 5, kind: 0, pts: new Float32Array(6) },
    ];
    const t = parseLidar(buf, b);
    expect(b[0].eave).toBeCloseTo(3.5);
    expect(b[0].ridge).toBeCloseTo(6.2);
    expect(b[0].flat).toBe(false);
    expect(b[0].roof! >> 16).toBe(255);
    expect((b[0].roof! >> 8) & 255).toBe(130);
    expect(b[1].eave).toBeUndefined();
    expect(Array.from(t)).toEqual([10, -20, 12.5, expect.closeTo(3.1, 5)]);
  });
  it('plus de 32 767 arbres (compteur sur deux mots)', () => {
    const t = 40000;
    const a = new Int16Array(4 + t * 4);
    a[0] = 2;
    new Uint16Array(a.buffer)[2] = t & 0xffff;
    a[3] = t >> 16;
    a[4 + (t - 1) * 4 + 2] = 77;
    const out = parseLidar(a.buffer, []);
    expect(out.length).toBe(t * 4);
    expect(out[(t - 1) * 4 + 2]).toBeCloseTo(7.7);
  });
  it('refuse une autre version', () => {
    expect(parseLidar(new Int16Array([1, 0, 0, 0]).buffer, undefined).length).toBe(0);
  });
});

describe('emprise en rectangles', () => {
  it('rectangle : un seul', () => {
    const p = new Float32Array([0, 0, 12, 0, 12, 8, 0, 8]);
    const r = footprintRects(p, 6, 4, 1, 0);
    expect(r.length).toBe(1);
    expect(r[0][1] - r[0][0]).toBeCloseTo(12, 0);
    expect(r[0][3] - r[0][2]).toBeCloseTo(8, 0);
  });
  it('maison en L : deux rectangles qui se recoupent', () => {
    // Corps 14 × 8, aile 6 × 7 au bout.
    const p = new Float32Array([0, 0, 14, 0, 14, 15, 8, 15, 8, 8, 0, 8]);
    const r = footprintRects(p, 7, 6, 1, 0);
    expect(r.length).toBe(2);
    const areas = r.map(([a0, a1, b0, b1]) => (a1 - a0) * (b1 - b0)).sort((a, b) => b - a);
    expect(areas[0]).toBeGreaterThan(100);
    // L'aile rejoint le corps : elle s'étend sur toute sa profondeur (15 m).
    expect(Math.max(...r.map(([, , b0, b1]) => b1 - b0))).toBeGreaterThan(14);
  });
});

describe('démo : départ arrêté (0.8.43)', () => {
  it('rien pendant l’arrêt, puis rampe jusqu’à 1', async () => {
    const { startFactor, RAMP_MS } = await import('../src/sim/simulator');
    expect(startFactor(-1000)).toBe(0);
    expect(startFactor(0)).toBe(0);
    expect(startFactor(RAMP_MS / 2)).toBeCloseTo(0.5);
    expect(startFactor(RAMP_MS * 2)).toBe(1);
  });
});

describe('repères (0.8.44)', () => {
  it('clocher et château d’eau : un seul maillage, pointe à la bonne hauteur', async () => {
    const { buildLandmarks } = await import('../src/scene/landmarks');
    const objs = buildLandmarks([['eglise', 0, 10, 20, 2.5, 2, 0.3, 18, 30], ['eau', 100, 0, 6, 28]], [], () => 5);
    expect(objs.length).toBe(1);
    const mesh = objs[0] as import('three').Mesh;
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.y).toBeCloseTo(35, 1);
    expect(mesh.geometry.boundingBox!.min.y).toBeLessThan(5);
  });
  it('château d’eau en colonne : mât à la hauteur relevée, rien au-dessus', async () => {
    const { buildLandmarks } = await import('../src/scene/landmarks');
    const objs = buildLandmarks([['eau', 0, 0, 6.4, 42.5, 'colonne']], [], () => 3);
    const mesh = objs[0] as import('three').Mesh;
    mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox!;
    expect(b.max.y).toBeCloseTo(45.5, 1);
    expect(b.max.x - b.min.x).toBeLessThan(2 * 6.4 + 1.2);
  });
});

import { describe, expect, it } from 'vitest';
import { pickWeighted, REGIONS, regionOf } from '../src/scene/regions';
import { facadeLook, SHUTTERS } from '../src/scene/facade';
import { COURSES } from '../src/scene/course';

describe('styles régionaux', () => {
  it('chaque parcours réel a une région, la boucle inventée reste tempérée', () => {
    expect(regionOf('collines').id).toBe('tempere');
    expect(regionOf('alsace').id).toBe('alsace');
    expect(regionOf('ventoux').id).toBe('provence');
    expect(regionOf('inconnu', 'gironde').id).toBe('landes');
    for (const c of COURSES) if (c.id !== 'collines' && c.id !== 'bordeaux') expect(regionOf(c.id).id, c.id).not.toBe('tempere');
  });

  it('tables complètes et cohérentes', () => {
    for (const r of Object.values(REGIONS)) {
      expect(r.roofs.length, r.id).toBeGreaterThanOrEqual(5);
      expect(r.walls.length).toBeGreaterThan(2);
      expect(r.pitch[0]).toBeLessThanOrEqual(r.pitch[1]);
      expect(r.timber + r.boards).toBeLessThan(1);
      for (const k of r.shutters) expect(k).toBeLessThan(SHUTTERS.length);
      expect(r.forest.length).toBeGreaterThan(1);
    }
  });

  it('tirage pondéré', () => {
    const l: [string, number][] = [['a', 1], ['b', 3]];
    expect(pickWeighted(l, 0.2)).toBe('a');
    expect(pickWeighted(l, 0.3)).toBe('b');
    expect(pickWeighted(l, 0.999)).toBe('b');
  });

  it('colombages en Alsace et au Pays basque, bardages dans les Alpes, jamais en ville', () => {
    const base = { industrial: false, monument: false, brick: false, city: false };
    const count = (region: string, m: number, city = false) => {
      let n = 0;
      for (let k = 0; k < 400; k++) if (facadeLook(k / 400, { ...base, region, city }).material === m) n++;
      return n;
    };
    expect(count('alsace', 4)).toBeGreaterThan(160);
    expect(count('basque', 4)).toBeGreaterThan(140);
    expect(count('alpes', 5)).toBeGreaterThan(80);
    expect(count('loire', 4) + count('loire', 5)).toBe(0);
    expect(count('alsace', 4, true)).toBe(0);
  });
});

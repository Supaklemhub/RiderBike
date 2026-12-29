// @ts-ignore -- module Node, utilisé seulement par les tests
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Course, trimSpur, type RealCourse, type RealCourseData } from '../src/scene/course';

const point = () => ({ x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 });

/** Un aller-retour sur le même chemin doit rester à la même hauteur dans les deux sens. */
describe('altitudes reportées sur le tracé', () => {
  it('gravel de l’Aigoual : pas de marche entre les deux passages (km 8 et km 4,9)', () => {
    const dir = new URL('../public/parcours/gravel-aigoual/', import.meta.url);
    const data = JSON.parse(readFileSync(new URL('parcours.json', dir), 'utf8')) as RealCourseData;
    const bin: Uint8Array = readFileSync(new URL('relief.bin', dir));
    const real: RealCourse = { ...data, heights: new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2) };
    trimSpur(real);
    const c = new Course(1, 1750, 7, real);
    let pairs = 0;
    let worst = 0;
    for (let d = 7900; d <= 8050; d += 10) {
      const a = c.at(d, point());
      let best = Infinity;
      let dy = 0;
      for (let e = 4600; e < 5300; e += 1) {
        const b = c.at(e, point());
        const h = Math.hypot(a.x - b.x, a.z - b.z);
        if (h < best) {
          best = h;
          dy = Math.abs(a.y - b.y);
        }
      }
      if (best < 1) {
        pairs++;
        worst = Math.max(worst, dy);
      }
    }
    expect(pairs).toBeGreaterThan(10);
    expect(worst).toBeLessThan(1.2);
  });
});

import { describe, expect, it } from 'vitest';
import { despike } from '../src/scene/course';

const grade100 = (y: number[], ds: number) => {
  const w = Math.round(100 / ds);
  let m = 0;
  for (let i = 0; i + w < y.length; i++) m = Math.max(m, Math.abs((y[i + w] - y[i]) / (w * ds)) * 100);
  return m;
};

describe('despike : creux et bosses impossibles', () => {
  it('retire un ravin de 50 m sur une montée à 6 %', () => {
    const ds = 2;
    const y = Array.from({ length: 2000 }, (_, i) => i * ds * 0.06);
    for (let i = 900; i < 960; i++) y[i] -= 50 * Math.sin(((i - 900) / 60) * Math.PI);
    const zones = despike(y, ds, false);
    expect(zones.length).toBeGreaterThan(0);
    expect(grade100(y, ds)).toBeLessThan(16);
  });
  it('garde une vraie rampe régulière à 20 %', () => {
    const ds = 2;
    const y = Array.from({ length: 2000 }, (_, i) => {
      const d = i * ds;
      return d < 1500 ? d * 0.03 : d < 2000 ? 45 + (d - 1500) * 0.2 : 145 + (d - 2000) * 0.03;
    });
    const before = [...y];
    despike(y, ds, false);
    expect(y).toEqual(before);
  });
  it('profil sans défaut inchangé (boucle)', () => {
    const ds = 2;
    const y = Array.from({ length: 3000 }, (_, i) => 100 + 40 * Math.sin((i / 3000) * 2 * Math.PI));
    const before = [...y];
    expect(despike(y, ds, true)).toEqual([]);
    expect(y).toEqual(before);
  });
});

import { describe, expect, it } from 'vitest';
import { BUMP_H, bumpAt, bumpProfile, placeBumps } from '../src/scene/bumps';

describe('ralentisseurs', () => {
  it('profil : plat au milieu, nul hors du dos d\'âne, continu', () => {
    expect(bumpProfile(0)).toBe(BUMP_H);
    expect(bumpProfile(2.01)).toBe(0);
    expect(bumpProfile(-3)).toBe(0);
    for (let x = -2.2; x < 2.2; x += 0.01) expect(Math.abs(bumpProfile(x + 0.01) - bumpProfile(x))).toBeLessThan(0.003);
  });
  it('hauteur le long du tracé, y compris au passage de la boucle', () => {
    expect(bumpAt([100], 100, 1000)).toBe(BUMP_H);
    expect(bumpAt([100], 150, 1000)).toBe(0);
    expect(bumpAt([999.5], 0.5, 1000)).toBe(BUMP_H);
  });
  it('placement : seulement sur les zones convenables, espacés', () => {
    const ds = 2;
    const n = 2000;
    const ok = (i: number) => i > 300 && i < 1500;
    const at = placeBumps(n, ds, ok, () => 0.9, 240);
    expect(at.length).toBeGreaterThan(3);
    for (const d of at) {
      expect(d / ds - 25).toBeGreaterThan(300);
      expect(d / ds + 25).toBeLessThan(1500);
    }
    for (let k = 1; k < at.length; k++) expect(at[k] - at[k - 1]).toBeGreaterThanOrEqual(240);
    expect(placeBumps(n, ds, () => false, () => 0.9)).toEqual([]);
  });
});

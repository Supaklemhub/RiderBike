import { describe, expect, it } from 'vitest';
import { vineAngle, vineLattice, VINE_LEN, VINE_ROW } from '../src/scene/vines';

describe('vignes', () => {
  it('code du masque → sens des rangs', () => {
    expect(vineAngle(8)).toBeCloseTo(0);
    expect(vineAngle(58)).toBeCloseTo(Math.PI / 2);
    expect(vineAngle(108)).toBeCloseTo(Math.PI);
  });
  it('réseau de la parcelle : rangs alignés, points voisins cohérents', () => {
    const ang = 0.6;
    const a = vineLattice(10, 4, ang);
    const b = vineLattice(10 + Math.cos(ang) * VINE_LEN, 4 + Math.sin(ang) * VINE_LEN, ang);
    expect(b.k).toBe(a.k);
    expect(b.a).toBe(a.a + 1);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(VINE_LEN);
    const c = vineLattice(a.x - Math.sin(ang) * VINE_ROW, a.z + Math.cos(ang) * VINE_ROW, ang);
    expect(c.k).toBe(a.k + 1);
    expect(c.a).toBe(a.a);
    // Le point du réseau reste près du point demandé.
    expect(Math.hypot(a.x - 10, a.z - 4)).toBeLessThan(Math.hypot(VINE_LEN, VINE_ROW) / 2 + 1e-9);
  });
});

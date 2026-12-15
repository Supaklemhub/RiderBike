import { describe, expect, it } from 'vitest';
import { FAMILIES, KITS, PATTERN_IDS, matchKit, patternMask, wear } from '../src/app/kits';

describe('catalogue de tenues', () => {
  it('identifiants uniques, motifs connus, coloris valides', () => {
    const ids = new Set(KITS.map((k) => k.id));
    expect(ids.size).toBe(KITS.length);
    const fams = new Set(FAMILIES.map(([f]) => f));
    for (const k of KITS) {
      expect(PATTERN_IDS).toContain(k.pattern);
      expect(fams.has(k.family)).toBe(true);
      expect(k.ways.length).toBeGreaterThanOrEqual(3);
      for (const w of k.ways) for (const c of [w.c1, w.c2, w.bib]) expect(c).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const [f] of FAMILIES) if (f !== 'toutes') expect(KITS.some((k) => k.family === f)).toBe(true);
  });

  it('porter une tenue puis la retrouver', () => {
    for (const k of KITS) {
      k.ways.forEach((_, i) => {
        const m = matchKit(wear(k, i));
        expect(m).not.toBeNull();
        expect(m!.kit.pattern).toBe(k.pattern);
        expect(wear(m!.kit, m!.way)).toEqual(wear(k, i));
      });
    }
    expect(matchKit({ jerseyPattern: 'uni', jerseyColor: '#123456', jerseyColor2: '#ffffff', bibColor: '#000000' })).toBeNull();
  });

  it('chaque motif colore une partie du maillot, sans dépasser 0–1', () => {
    for (const p of PATTERN_IDS) {
      let on = 0;
      let n = 0;
      for (let t = 0; t <= 1; t += 0.02)
        for (let z = -1.7; z <= 1.7; z += 0.05) {
          const k = patternMask(p, t, z);
          expect(k).toBeGreaterThanOrEqual(0);
          expect(k).toBeLessThanOrEqual(1 + 1e-9);
          on += k;
          n++;
        }
      if (p === 'uni') expect(on).toBe(0);
      else {
        expect(on / n).toBeGreaterThan(0.03);
        expect(on / n).toBeLessThan(0.97);
      }
    }
  });
});

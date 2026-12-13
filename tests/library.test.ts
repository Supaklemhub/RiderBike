import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../src/workout/library';
import { totalDuration } from '../src/workout/model';

describe('bibliothèque de séances', () => {
  it('chaque séance se lit et dure entre 20 min et 2 h 30', () => {
    for (const g of LIBRARY) {
      expect(g.workouts.length).toBeGreaterThan(0);
      for (const w of g.workouts) {
        const t = totalDuration(w);
        expect(t, w.name).toBeGreaterThanOrEqual(20 * 60);
        expect(t, w.name).toBeLessThanOrEqual(150 * 60);
      }
    }
  });
  it('les durées annoncées dans le nom sont justes', () => {
    const all = LIBRARY.flatMap((g) => g.workouts);
    const d = (n: string) => totalDuration(all.find((w) => w.name === n)!) / 60;
    expect(d('Endurance 1 h')).toBe(60);
    expect(d('Endurance 45 min')).toBe(45);
    expect(d('Récupération active 30 min')).toBe(30);
    expect(d('Endurance 2 h')).toBe(120);
  });
  it('les séries sont dépliées (VO2max 5 × 3 min)', () => {
    const w = LIBRARY.find((g) => g.id === 'vo2')!.workouts[0];
    expect(w.steps.filter((s) => s.kind === 'effort' && s.durationS === 180).length).toBe(5);
  });
});

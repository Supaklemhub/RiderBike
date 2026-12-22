import { describe, expect, it } from 'vitest';
import { addResult, formFor, generalClassification, groupTimes, jerseys, kindOf, makeTour, pointsClassification, stageResult, userGc } from '../src/app/tour';
import type { RankEntry } from '../src/app/race';

const COURSES = [
  { id: 'a', km: 20, dplus: 40 },
  { id: 'b', km: 12, dplus: 120 },
  { id: 'c', km: 44, dplus: 1250 },
  { id: 'd', km: 16, dplus: 5 },
  { id: 'e', km: 89, dplus: 195 },
  { id: 'f', km: 18, dplus: 200 },
];

const entry = (id: number | 'user', t: number): RankEntry => ({ id, name: String(id), jersey: '', raced: 0, finishT: t, gapS: 0 });

describe('tour à étapes', () => {
  it('types de parcours', () => {
    expect(kindOf(COURSES[0])).toBe('plat');
    expect(kindOf(COURSES[1])).toBe('vallonne');
    expect(kindOf(COURSES[2])).toBe('montagne');
  });

  it('étapes différentes, montagne à la fin, contre-la-montre, pas de parcours trop long', () => {
    const t = makeTour(5, 'moyen', 'moyen', 12, 7, COURSES);
    expect(t.stages.length).toBe(5);
    expect(new Set(t.stages.map((s) => s.course)).size).toBe(5);
    expect(t.stages.some((s) => s.course === 'e')).toBe(false);
    expect(t.stages[4].course).toBe('c');
    expect(t.stages.filter((s) => s.mode === 'clm').length).toBe(1);
    for (const s of t.stages) expect(s.laps).toBeGreaterThanOrEqual(1);
  });

  it('même temps dans un groupe', () => {
    const g = groupTimes([{ id: 0, t: 100 }, { id: 1, t: 100.6 }, { id: 2, t: 101.3 }, { id: 3, t: 105 }]);
    expect(g.map((e) => e.t)).toEqual([100, 100, 100, 105]);
  });

  it('général avec bonifications, points cumulés, maillots', () => {
    let t = makeTour(3, 'court', 'moyen', 3, 1, COURSES);
    const s1 = stageResult([entry(0, 1000), entry('user', 1003), entry(1, 1010), entry(2, 1100)], t.stages[0], new Map([[1, 6]]), new Map([[2, 3]]));
    t = addResult(t, s1);
    // 0 : 1000 − 10 ; user : 1003 − 6 ; 1 : 1010 − 4.
    expect(generalClassification(t).map((e) => e.id)).toEqual([0, 'user', 1, 2]);
    expect(generalClassification(t)[1].gapS).toBe(7);
    const clm = stageResult([entry('user', 600), entry(0, 640), entry(1, 650), entry(2, 700)], t.stages[1], new Map(), new Map());
    expect(clm.bonus.length).toBe(0);
    t = addResult(t, clm);
    expect(userGc(t)).toBe(1);
    const j = jerseys(t);
    expect(j.yellow).toBe('user');
    expect(j.kom).toBe(2);
    expect(pointsClassification(t, 'points').slice(0, 2)).toEqual([[0, 37], ['user', 35]]);
  });

  it('fatigue qui s’accumule', () => {
    const t = makeTour(7, 'moyen', 'moyen', 12, 3, COURSES);
    const mean = (k: number) => formFor(t, k).reduce((a, b) => a + b, 0) / 12;
    expect(formFor(t, 0).length).toBe(12);
    expect(mean(6)).toBeLessThan(mean(0));
    for (const f of formFor(t, 6)) expect(f).toBeGreaterThanOrEqual(0.85);
  });
});

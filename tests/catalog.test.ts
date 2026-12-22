import { describe, expect, it } from 'vitest';
import { agoLabel, groupBySector, lastRidden, SECTORS, sectorOf, sortCourses } from '../src/app/catalog';
import { COURSES } from '../src/scene/course';

describe('catalogue des parcours', () => {
  it('chaque parcours est dans un seul secteur', () => {
    const all = SECTORS.flatMap((s) => s.ids);
    expect(new Set(all).size).toBe(all.length);
    for (const c of COURSES) expect(all, c.id).toContain(c.id);
    for (const id of all) expect(COURSES.some((c) => c.id === id), id).toBe(true);
    expect(sectorOf('tourmalet').id).toBe('montagne');
  });

  it('classements', () => {
    const list = [
      { id: 'a', km: 30, dplus: 100 },
      { id: 'b', km: 10, dplus: 50 },
      { id: 'c', km: 20, dplus: 900 },
    ];
    const min = (c: { km: number; dplus: number }) => c.km * 2 + c.dplus / 10;
    const ord = (c: { id: string }) => list.findIndex((x) => x.id === c.id);
    const none = new Map<string, number>();
    expect(sortCourses(list, 'distance', min, none, ord).map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(sortCourses(list, 'distance', min, none, ord, true).map((c) => c.id)).toEqual(['a', 'c', 'b']);
    expect(sortCourses(list, 'duree', min, none, ord).map((c) => c.id)).toEqual(['b', 'a', 'c']);
    // Date : roulés d'abord (plus récent en tête), puis les ajouts les plus récents.
    const last = lastRidden([{ courseId: 'a', startedAt: 100 }, { courseId: 'b', startedAt: 300 }, { courseId: 'a', startedAt: 200 }, { startedAt: 999 }]);
    expect(last.get('a')).toBe(200);
    expect(sortCourses(list, 'date', min, last, ord).map((c) => c.id)).toEqual(['b', 'a', 'c']);
  });

  it('rangées par secteur dans l’ordre', () => {
    const g = groupBySector(COURSES);
    expect(g[0].sector.id).toBe('gironde');
    expect(g.reduce((n, x) => n + x.items.length, 0)).toBe(COURSES.length);
  });

  it('dates lisibles', () => {
    const now = new Date(2026, 11, 22, 18).getTime();
    expect(agoLabel(now - 3600e3, now)).toBe("aujourd'hui");
    expect(agoLabel(new Date(2026, 11, 21, 9).getTime(), now)).toBe('hier');
    expect(agoLabel(new Date(2026, 11, 17).getTime(), now)).toBe('il y a 5 j');
    expect(agoLabel(new Date(2026, 10, 30).getTime(), now)).toBe('il y a 3 sem.');
    expect(agoLabel(new Date(2026, 8, 20).getTime(), now)).toBe('il y a 3 mois');
  });
});

import { describe, expect, it } from 'vitest';
import { climbLength, clock, introTips, listFr } from '../src/app/intro-tips';

describe('conseils de présentation', () => {
  const base = { mode: 'libre' as const, km: 24, dplus: 130, climbs: [], maxGrade: 5, places: [], minutes: 50 };

  it('montées, lieux et bidons', () => {
    const t = introTips({ ...base, climbs: [{ start: 3200, top: 5300, gain: 90, avg: 4.3, topAlt: 120 }], places: ['Castres', 'La Brède', 'Saint-Morillon'] });
    expect(t.some((s) => s.includes('km 3,2') && s.includes('2,1 km à 4,3 %'))).toBe(true);
    expect(t).toContain('Vous passerez par Castres, La Brède et Saint-Morillon.');
    expect(t.some((s) => s.includes('1 bidon.'))).toBe(true);
  });

  it('parcours plat, fantôme en tête, course', () => {
    const t = introTips({ ...base, mode: 'course', laps: 3, ghostS: 2531, dplus: 40 });
    expect(t[0]).toBe('Votre fantôme vous attend : 42:11 à battre.');
    expect(t.some((s) => s.includes('maillot vert'))).toBe(true);
    expect(t.some((s) => s.includes('3 tours'))).toBe(true);
    expect(t.some((s) => s.startsWith('Parcours roulant'))).toBe(true);
  });

  it('outils', () => {
    expect(listFr(['A'])).toBe('A');
    expect(listFr(['A', 'B'])).toBe('A et B');
    expect(clock(3725)).toBe('1 h 02');
    expect(climbLength({ start: 44000, top: 1000, gain: 50, avg: 3, topAlt: 0 }, 45000)).toBe(2000);
  });
});

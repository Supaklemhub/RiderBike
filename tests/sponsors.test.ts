import { describe, expect, it } from 'vitest';
import { SPONSORS, TEAMS, teamOf, sponsorOf } from '../src/app/sponsors';
import { TIRES, DRIVES, buildOf, wattsAt, UNLOCKS } from '../src/app/garage';

describe('sponsors et boutique', () => {
  it('marques uniques, équipes reliées à une marque', () => {
    expect(new Set(SPONSORS.map((s) => s.id)).size).toBe(SPONSORS.length);
    for (const t of TEAMS) expect(sponsorOf(t.sponsor).id).toBe(t.sponsor);
    expect(teamOf(0)).toBe(teamOf(1));
    expect(teamOf(2)).not.toBe(teamOf(1));
  });
  it('chaque pièce a une marque connue et un déblocage', () => {
    for (const p of [...TIRES, ...DRIVES]) expect(SPONSORS.some((s) => s.id === p.brand)).toBe(true);
    for (const t of TIRES.filter((x) => x.level > 1)) expect(UNLOCKS[`pneus:${t.id}`]).toBe(t.level);
  });
  it('pneus et transmission changent vraiment les watts', () => {
    const base = buildOf('polyvalent', 'alu30');
    const latex = buildOf('polyvalent', 'alu30', 'latex');
    const cera = buildOf('polyvalent', 'alu30', undefined, 'ceramique');
    expect(wattsAt(latex, 75, 35, 0)).toBeLessThan(wattsAt(base, 75, 35, 0) - 3);
    expect(wattsAt(cera, 75, 35, 0)).toBeLessThan(wattsAt(base, 75, 35, 0) - 1.5);
    expect(buildOf('polyvalent', 'alu30', 'inconnu').crr).toBe(1);
  });
});

import { GEAR, PACKS, gearDelta, packFor, type Progress } from '../src/app/garage';

describe('équipement et packs', () => {
  it('gearDelta somme les pièces, d’origine = 0', () => {
    expect(gearDelta(undefined)).toEqual({ kg: 0, cda: 0 });
    const d = gearDelta({ shoes: 'couvre', bars: 'etroit' });
    expect(d.cda).toBeCloseTo(-0.009, 6);
    for (const slot of Object.keys(GEAR) as (keyof typeof GEAR)[]) expect(GEAR[slot][0].kg).toBe(0);
  });
  it('un pack ne monte que les pièces débloquées', () => {
    const p: Progress = { xp: 0, credited: [], frame: 'polyvalent', wheels: 'alu30' };
    const chrono = PACKS.find((k) => k.id === 'chrono')!;
    const low = packFor(p, chrono, 1);
    expect(low.frame).toBe('polyvalent');
    expect(low.aerobars).toBeFalsy();
    const high = packFor(p, chrono, 30);
    expect(high.frame).toBe('chrono');
    expect(high.gear?.bars).toBe('etroit');
    expect(high.tires).toBe('latex');
  });
});

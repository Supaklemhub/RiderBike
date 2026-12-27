import { describe, expect, it } from 'vitest';
import { HrCap, hrCapFor } from '../src/app/hrcap';

describe('plafond cardiaque', () => {
  it('seulement pour les séances guidées par le cœur', () => {
    expect(hrCapFor('Endurance douce (FC)', 180)).toBe(126);
    expect(hrCapFor('Tempo doux', 180)).toBe(144);
    expect(hrCapFor('Endurance douce (FC)', 180, 132)).toBe(132);
    expect(hrCapFor('Vélocité', 180)).toBeNull();
  });

  const run = (c: HrCap, hr: number | null, s: number) => Array.from({ length: s }, () => c.step(hr, 130)).filter(Boolean);

  it('baisse par paliers, jamais sous 70 %, puis remonte', () => {
    const c = new HrCap();
    expect(run(c, 140, 19)).toEqual([]);
    expect(run(c, 140, 1)).toEqual(['baisse']);
    expect(c.factor).toBe(0.95);
    expect(run(c, 140, 29)).toEqual([]);
    run(c, 140, 600);
    expect(c.factor).toBe(0.7);
    expect(run(c, 120, 60)).toEqual(['remonte']);
    run(c, 120, 600);
    expect(c.factor).toBe(1);
  });

  it('entre les deux, rien ne bouge ; sans capteur, un seul avis', () => {
    const c = new HrCap();
    expect(run(c, 128, 300)).toEqual([]);
    expect(run(c, null, 300)).toEqual(['sans-capteur']);
    expect(c.factor).toBe(1);
  });
});

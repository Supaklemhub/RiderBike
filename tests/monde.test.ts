// RiderBike — tests du parcours généré et de la pente envoyée au home trainer.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { overlapFlags } from '../src/scene/overlap';
import { gradeColor, gradeWord } from '../src/ui/effort-color';
import { describe, expect, it } from 'vitest';
import { GEARS, NEUTRAL_GEAR, gearLabel, gearLevel, inDraft, trainerGrade } from '../src/app/gears';
import { Course } from '../src/scene/course';
import { speedFromPower } from '../src/sim/simulator';

describe('parcours', () => {
  const c = new Course();
  it('boucle de 10 à 15 km aux pentes réalistes', () => {
    expect(c.length).toBeGreaterThan(10000);
    expect(c.length).toBeLessThan(15000);
    expect(c.maxGrade).toBeLessThanOrEqual(7.01);
    expect(c.climb).toBeGreaterThan(50);
  });
  it('boucle fermée : la position revient au départ', () => {
    const a = c.at(0);
    const b = c.at(c.length);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.01);
    expect(Math.hypot(c.at(c.length - 1).x - a.x, c.at(c.length - 1).z - a.z)).toBeLessThan(3);
  });
  it('déterministe', () => {
    expect(new Course().at(5000).y).toBeCloseTo(c.at(5000).y, 5);
  });
});

describe('pente envoyée au trainer', () => {
  it('braquet neutre : pente × difficulté', () => {
    expect(trainerGrade(6, 0.5, NEUTRAL_GEAR)).toBeCloseTo(3, 1);
    expect(trainerGrade(6, 1, NEUTRAL_GEAR)).toBeCloseTo(6, 1);
  });
  it('chaque vitesse plus haute durcit, à toute pente', () => {
    expect(GEARS.length).toBe(24);
    for (const slope of [-6, -1, 0, 4, 10])
      for (let g = 2; g <= GEARS.length; g++) expect(trainerGrade(slope, 0.5, g)).toBeGreaterThanOrEqual(trainerGrade(slope, 0.5, g - 1));
    for (let g = 2; g <= GEARS.length; g++) expect(trainerGrade(0, 0.5, g)).toBeGreaterThan(trainerGrade(0, 0.5, g - 1));
  });
  it('plat : la 1re est libre, la 24e dure sans être un mur', () => {
    expect(trainerGrade(0, 0.5, 1)).toBeLessThanOrEqual(-2);
    expect(trainerGrade(0, 0.5, GEARS.length)).toBeGreaterThan(8);
    expect(trainerGrade(0, 0.5, GEARS.length)).toBeLessThan(13);
  });
  it('en montée une petite vitesse soulage beaucoup', () => {
    expect(trainerGrade(8, 0.5, 1)).toBeLessThan(0.5);
    expect(trainerGrade(8, 0.5, NEUTRAL_GEAR)).toBeCloseTo(4, 1);
  });
  it('descente entière et vent non réduit par la difficulté', () => {
    expect(trainerGrade(-5, 0.5, NEUTRAL_GEAR)).toBeCloseTo(-5, 1);
    expect(trainerGrade(0, 0.5, NEUTRAL_GEAR, 1)).toBeCloseTo(1, 1);
    expect(trainerGrade(4, 0.5, NEUTRAL_GEAR, -1)).toBeCloseTo(1, 1);
  });
  it('aspiration nettement perceptible', () => {
    expect(inDraft(0, 0.2, 1)).toEqual({ grade: -1.5, cw: 0.1 });
    expect(inDraft(3, 0.2, 0)).toEqual({ grade: 3, cw: 0.2 });
    expect(inDraft(-10, 0.2, 1).grade).toBe(-10);
  });
  it('bornée', () => {
    expect(trainerGrade(40, 1, GEARS.length)).toBeLessThanOrEqual(20);
    expect(trainerGrade(-40, 1, 1)).toBeGreaterThanOrEqual(-10);
  });
});

describe('vitesse', () => {
  it('roue libre en descente', () => {
    expect(speedFromPower(0, -5)).toBeGreaterThan(30);
    expect(speedFromPower(0, 2)).toBe(0);
  });
});

describe('vitesses à l’écran', () => {
  it('un mot et un niveau de 1 à 5', () => {
    expect([1, 8, 12, 16, 24].map(gearLevel)).toEqual([1, 2, 3, 4, 5]);
    expect(gearLabel(1)).toBe('Très facile');
    expect(gearLabel(NEUTRAL_GEAR)).toBe('Normal');
    expect(gearLabel(24)).toBe('Très dur');
  });
});

describe('palette de pente', () => {
  it('bleu en descente, vert à plat, rouge en côte raide, dégradé entre les deux', () => {
    expect(gradeColor(-8)).toBe('rgb(124, 196, 242)');
    expect(gradeColor(0)).toBe('rgb(143, 217, 168)');
    expect(gradeColor(15)).toBe('rgb(236, 112, 99)');
    expect(gradeColor(4.5)).toBe('rgb(244, 189, 112)');
    expect([-5, 0, 2, 5, 9].map(gradeWord)).toEqual(['Descente', 'Plat', 'Faux plat', 'Montée', 'Raide']);
  });
});

describe('chaussée en aller-retour', () => {
  it('marque les deux sens qui se recouvrent, pas le reste', () => {
    // 200 m vers l'est, puis retour 2 m à côté, puis départ vers le sud.
    const pts: [number, number][] = [];
    for (let i = 0; i <= 100; i++) pts.push([i * 2, 0]);
    for (let i = 100; i >= 0; i--) pts.push([i * 2, 2]);
    for (let i = 1; i <= 100; i++) pts.push([0, 2 + i * 2]);
    const f = overlapFlags(pts.map((p) => p[0]), pts.map((p) => p[1]), pts.map(() => 3.25), 2);
    expect(f[10]).toBe(1);
    expect(f[190]).toBe(1);
    expect(f[280]).toBe(0);
  });
});

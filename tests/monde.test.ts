// RiderBike — tests du parcours généré et de la pente envoyée au home trainer.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { GEARS, NEUTRAL_GEAR, inDraft, trainerCw, trainerGrade } from '../src/app/gears';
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
  it('un grand braquet durcit, un petit adoucit', () => {
    expect(trainerGrade(0, 0.5, GEARS.length)).toBeGreaterThan(0);
    expect(trainerGrade(0, 0.5, 1)).toBeLessThan(0);
  });
  it('chaque vitesse plus haute durcit, sans retour en arrière', () => {
    expect(GEARS.length).toBe(24);
    for (let g = 2; g <= GEARS.length; g++) expect(trainerGrade(0, 0.5, g)).toBeGreaterThan(trainerGrade(0, 0.5, g - 1));
    expect(trainerGrade(0, 0.5, 1)).toBeLessThanOrEqual(-7);
  });
  it('descente envoyée en entier, air très léger sur les petites vitesses', () => {
    expect(trainerGrade(-5, 0.5, NEUTRAL_GEAR)).toBeCloseTo(-5, 1);
    expect(trainerCw(NEUTRAL_GEAR)).toBeCloseTo(0.2, 2);
    expect(trainerCw(1)).toBeLessThan(0.02);
    expect(trainerCw(GEARS.length)).toBeLessThanOrEqual(2.55);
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

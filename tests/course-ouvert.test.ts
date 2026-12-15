import { describe, expect, it } from 'vitest';
import { Course, type RealCourse } from '../src/scene/course';

/** Parcours réel synthétique : `km` km en arc large, altitude de 10 m à 60 m (ou boucle). */
function fake(loop: boolean, km = 5): RealCourse {
  const pas = 10;
  const x: number[] = [];
  const z: number[] = [];
  const y: number[] = [];
  const m = (km * 1000) / pas;
  for (let k = 0; k < m; k++) {
    const t = k / m;
    if (loop) {
      const a = t * Math.PI * 2;
      x.push(Math.cos(a) * 800);
      z.push(Math.sin(a) * 800);
      y.push(10 + 25 * (1 - Math.cos(a)));
    } else {
      x.push(k * pas);
      z.push(Math.sin(t * 3) * 200);
      y.push(10 + 50 * t);
    }
  }
  return {
    id: 'essai', nom: 'Essai', lieu: '', description: '', longueur: km * 1000, credits: '',
    route: { pas, x, z, y },
    relief: { x0: -2000, z0: -2000, maille: 100, nx: 80, nz: 50, base: 0 },
    emprise: [0, 0, 0, 0],
    heights: new Uint16Array(80 * 50),
  };
}

describe('parcours réel en aller simple (0.7.1)', () => {
  it("n'ajoute pas de retour en ligne droite", () => {
    const c = new Course(1, 1750, 7, fake(false));
    expect(c.closed).toBe(false);
    // Longueur ≈ celle du tracé (5 km plus l'ondulation), pas 10 km avec le retour.
    expect(c.length).toBeGreaterThan(4990);
    expect(c.length).toBeLessThan(5300);
  });
  it('garde les altitudes à leur place le long du tracé', () => {
    const c = new Course(1, 1750, 7, fake(false));
    // Milieu du tracé : 35 m mesurés (le lissage ne change rien sur une pente régulière).
    const mid = c.at(c.length / 2);
    expect(mid.x).toBeGreaterThan(2400);
    expect(mid.x).toBeLessThan(2600);
    expect(c.alt(c.length / 2)).toBeGreaterThan(33);
    expect(c.alt(c.length / 2)).toBeLessThan(37);
    // Les extrémités ne sont pas moyennées avec l'autre bout.
    expect(c.alt(20)).toBeLessThan(14);
    expect(c.alt(c.length - 20)).toBeGreaterThan(56);
  });
  it("finit au dernier point mesuré", () => {
    const c = new Course(1, 1750, 7, fake(false));
    const end = c.at(c.length - 0.01);
    expect(end.x).toBeGreaterThan(4980);
  });
  it('reconnaît une boucle', () => {
    const c = new Course(1, 1750, 7, fake(true));
    expect(c.closed).toBe(true);
    expect(c.length).toBeGreaterThan(4900);
    expect(c.length).toBeLessThan(5100);
  });
});

import { describe, expect, it } from 'vitest';
import { danceIntensity, dancePose, groundToBike } from '../src/scene/dance';

describe('danseuse', () => {
  it('le vélo part à l’opposé de la jambe droite qui pousse, le bassin au-dessus', () => {
    const p = dancePose(Math.PI + 0.15, 0.7, 1); // θ = π/2 + retard : poussée droite
    expect(p.roll).toBeLessThan(0); // vers la gauche
    expect(p.roll).toBeCloseTo((-13.5 * Math.PI) / 180, 5);
    expect(p.hipX).toBeLessThan(0); // vers la droite
    expect(p.shoulderRoll).toBeGreaterThan(0);
    const q = dancePose(0.15, 0.7, 1); // jambe gauche
    expect(q.roll).toBeGreaterThan(0);
  });

  it('le bassin s’enfonce deux fois par tour, manivelles à l’horizontale', () => {
    expect(dancePose(Math.PI / 2, 1, 1).hipBob).toBeCloseTo(0, 6); // θ = 0
    expect(dancePose(Math.PI, 1, 1).hipBob).toBeCloseTo(-0.07, 6);
    expect(dancePose(0, 1, 1).hipBob).toBeCloseTo(-0.07, 6);
  });

  it('assis : rien ne bouge', () => {
    const p = dancePose(1.2, 1, 0);
    expect(Math.abs(p.roll) + Math.abs(p.hipX) + Math.abs(p.hipBob) + Math.abs(p.shoulderRoll)).toBe(0);
  });

  it('un point fixe au sol, ramené dans le repère du vélo penché, revient à sa place', () => {
    const r = -0.23;
    const b = groundToBike(0.02, 1.1, r);
    // Rotation du vélo (rotation.z = r) appliquée au point du repère du vélo.
    const x = b.x * Math.cos(r) - b.y * Math.sin(r);
    const y = b.x * Math.sin(r) + b.y * Math.cos(r);
    expect(x).toBeCloseTo(0.02, 9);
    expect(y).toBeCloseTo(1.1, 9);
  });

  it('intensité bornée, plus forte en pente raide', () => {
    expect(danceIntensity(5, 80)).toBeLessThan(danceIntensity(12, 60));
    expect(danceIntensity(30, 0)).toBe(1);
  });
});

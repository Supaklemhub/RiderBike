import { describe, expect, it } from 'vitest';
import { airDensity, crrFor, equivalentGrade, headwindOf, steadySpeed, stepSpeed, windAt, type RideParams, windExposure, cornerGrip } from '../src/app/physics';

const base: RideParams = { mass: 83, cda: 0.32, crr: 0.004, rho: 1.2, grade: 0, headwind: 0 };
const kmh = (v: number) => v * 3.6;

describe('physique', () => {
  it('vitesses d’équilibre plausibles', () => {
    expect(kmh(steadySpeed(200, base))).toBeGreaterThan(30);
    expect(kmh(steadySpeed(200, base))).toBeLessThan(35);
    // 250 W à 7 % : 12–14 km/h.
    const climb = kmh(steadySpeed(250, { ...base, grade: 7 }));
    expect(climb).toBeGreaterThan(11.5);
    expect(climb).toBeLessThan(14.5);
    // Descente à 6 % sans pédaler : 50–65 km/h.
    const down = kmh(steadySpeed(0, { ...base, grade: -6 }));
    expect(down).toBeGreaterThan(50);
    expect(down).toBeLessThan(65);
  });

  it('vent, altitude, revêtement', () => {
    const v0 = steadySpeed(200, base);
    expect(steadySpeed(200, { ...base, headwind: 4 })).toBeLessThan(v0 - 1);
    expect(steadySpeed(200, { ...base, headwind: -4 })).toBeGreaterThan(v0 + 0.8);
    expect(steadySpeed(200, { ...base, rho: airDensity(2000) })).toBeGreaterThan(v0);
    expect(airDensity(0)).toBeCloseTo(1.225, 3);
    expect(crrFor('petite')).toBeGreaterThan(crrFor('route'));
    expect(crrFor('route', true)).toBeGreaterThan(crrFor('route'));
  });

  it('l’intégration rejoint la vitesse d’équilibre', () => {
    let v = 0;
    for (let i = 0; i < 1200; i++) v = stepSpeed(v, 200, 0.1, base);
    expect(v).toBeCloseTo(steadySpeed(200, base), 1);
    // Départ arrêté : accélération limitée (≈ 1 m/s²).
    expect(stepSpeed(0, 300, 1, base)).toBeLessThan(2);
  });

  it('pente équivalente : nulle aux conditions de référence, positive face au vent', () => {
    expect(equivalentGrade(9, base)).toBeCloseTo(0, 5);
    expect(equivalentGrade(9, { ...base, headwind: 4 })).toBeGreaterThan(0.5);
    expect(equivalentGrade(9, { ...base, cda: 0.32 * 0.7 })).toBeLessThan(0);
    expect(equivalentGrade(20, { ...base, headwind: 15 })).toBe(3);
    // Matériel plus lourd : la côte devient plus dure (et plus légère : plus facile), rien sur le plat.
    expect(equivalentGrade(4, { ...base, grade: 8, mass: base.mass + 1.5 }, base.mass)).toBeGreaterThan(0.1);
    expect(equivalentGrade(4, { ...base, grade: 8, mass: base.mass - 1.5 }, base.mass)).toBeLessThan(-0.1);
  });

  it('vent : borné, sens', () => {
    for (let t = 0; t < 7200; t += 97) {
      const w = windAt(t, 1);
      expect(w.speed).toBeGreaterThanOrEqual(0);
      expect(w.speed * 3.6).toBeLessThan(15);
    }
    const w = { speed: 3, dx: 1, dz: 0 };
    expect(headwindOf(w, -1, 0)).toBe(3); // on roule contre le vent
    expect(headwindOf(w, 1, 0)).toBe(-3);
  });
});

describe('repartir en côte', () => {
  const climb = { mass: 93, cda: 0.32, crr: 0.004, rho: 1.2, grade: 8.6, headwind: 1.4 };
  const run = (v: number, watts: number, grade = climb.grade) => {
    for (let t = 0; t < 600; t++) v = stepSpeed(v, watts, 0.1, { ...climb, grade });
    return v;
  };

  it('à 101 W sur 8,6 %, on repart de l’arrêt et on tient la vitesse d’équilibre', () => {
    const eq = steadySpeed(101, climb);
    expect(eq).toBeGreaterThan(1);
    expect(run(0, 101)).toBeCloseTo(eq, 1);
    expect(run(5, 101)).toBeCloseTo(eq, 1);
  });

  it('même à petite puissance sur 15 %, la vitesse reste positive', () => {
    expect(run(0, 60, 15)).toBeGreaterThan(0.3);
  });

  it('sans puissance, pas de mouvement', () => {
    expect(run(0, 0)).toBe(0);
  });
});

describe('vent selon le lieu', () => {
  it('moins fort entre les maisons, plus fort sur un pont', () => {
    expect(windExposure('bourg')).toBeLessThan(windExposure('route'));
    expect(windExposure('pont')).toBeGreaterThan(windExposure('route'));
  });
});

describe('adhérence en virage', () => {
  it('moindre mouillé et sur la terre', () => {
    expect(cornerGrip('route')).toBe(1);
    expect(cornerGrip('route', true)).toBeLessThan(1);
    expect(cornerGrip('terre', true)).toBeLessThan(cornerGrip('terre'));
  });
});

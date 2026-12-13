import { describe, expect, test } from 'vitest';
import { CAR_LANE, stepCar, type Car } from '../src/scene/traffic';

const car = (s: number): Car => ({ s, dir: 1, cruise: 20, v: 20, lane: CAR_LANE, kind: 0, color: 0 });

describe('stepCar', () => {
  test('double le cycliste en s\'écartant d\'au moins 1,5 m', () => {
    const c = car(-200);
    const user = { d: 0, lane: 1.5, v: 8 };
    let minGap = Infinity;
    for (let t = 0; t < 40; t += 0.05) {
      user.d += user.v * 0.05;
      stepCar(c, user, false, 0.05);
      if (Math.abs(c.s - user.d) < 2.5) minGap = Math.min(minGap, Math.abs(c.lane - user.lane));
    }
    expect(c.s).toBeGreaterThan(user.d + 50);
    expect(minGap).toBeGreaterThan(2.2);
  });
  test('attend derrière si une voiture arrive en face', () => {
    const c = car(-60);
    const user = { d: 0, lane: 1.5, v: 8 };
    for (let t = 0; t < 10; t += 0.05) {
      user.d += user.v * 0.05;
      stepCar(c, user, true, 0.05);
    }
    expect(c.s).toBeLessThan(user.d - 8);
    expect(c.lane).toBeCloseTo(CAR_LANE, 1);
  });
  test('en face : reste sur sa voie', () => {
    const c: Car = { s: 300, dir: -1, cruise: 20, v: 20, lane: -CAR_LANE, kind: 0, color: 0 };
    stepCar(c, { d: 0, lane: 1.5, v: 8 }, false, 1);
    expect(c.s).toBeCloseTo(280, 0);
    expect(c.lane).toBeCloseTo(-CAR_LANE, 5);
  });
});

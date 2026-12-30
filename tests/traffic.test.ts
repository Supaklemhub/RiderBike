import { describe, expect, test, it } from 'vitest';
import { CAR_LANE, carGap, carYaw, followLimit, keepBehind, stepCar, type Car, steerAngle } from '../src/scene/traffic';

const car = (s: number): Car => ({ s, dir: 1, cruise: 20, v: 20, lane: CAR_LANE, kind: 0, color: 0 });

describe('file de voitures', () => {
  test('deux voitures en attente derrière le cycliste ne se traversent pas', () => {
    const lead = car(-40), back = car(-70);
    const user = { d: 0, lane: 1.5, v: 8 };
    for (let t = 0; t < 30; t += 0.05) {
      user.d += user.v * 0.05;
      stepCar(lead, user, true, 0.05);
      stepCar(back, user, true, 0.05, followLimit(back, lead));
      keepBehind(back, lead);
      expect(lead.s - back.s).toBeGreaterThanOrEqual(carGap(lead, back) - 1e-6);
    }
  });
});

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
  test('écart en S : sans à-coup, braque puis se redresse, une seule sortie et un seul retour (0.8.41)', () => {
    const c = car(-200);
    const user = { d: 0, lane: 1.5, v: 8 };
    const dt = 1 / 60;
    let prevLv = 0;
    let maxJerk = 0;
    let maxYaw = 0;
    let flips = 0;
    let sign = 0;
    let prevLane = c.lane;
    for (let t = 0; t < 40; t += dt) {
      user.d += user.v * dt;
      stepCar(c, user, false, dt);
      const lv = c.lv ?? 0;
      maxJerk = Math.max(maxJerk, Math.abs(lv - prevLv) / dt);
      prevLv = lv;
      maxYaw = Math.max(maxYaw, Math.abs(carYaw(c)));
      const dl = c.lane - prevLane;
      prevLane = c.lane;
      if (Math.abs(dl) > 1e-5) {
        if (sign && Math.sign(dl) !== sign) flips++;
        sign = Math.sign(dl);
      }
    }
    expect(maxJerk).toBeLessThanOrEqual(0.9 + 1e-6);
    expect(maxYaw).toBeGreaterThan(0.03);
    expect(maxYaw).toBeLessThan(0.12);
    expect(flips).toBe(1);
    expect(Math.abs(c.lane - CAR_LANE)).toBeLessThan(0.05);
  });
  test('une fois déboîtée, ne se rabat pas si une voiture arrive en face', () => {
    const c = car(-30);
    c.lane = -0.5;
    const user = { d: 0, lane: 1.5, v: 8 };
    stepCar(c, user, true, 0.05);
    expect(c.lv ?? 0).toBeLessThanOrEqual(0);
  });
});

describe('braquage des roues', () => {
  it('nul en ligne droite, du côté du virage, borné', () => {
    expect(steerAngle(1, 1, 5, 2.6)).toBe(0);
    expect(steerAngle(0, 0.2, 5, 2.6)).toBeGreaterThan(0.1);
    expect(steerAngle(3.1, -3.1, 5, 2.6)).toBeGreaterThan(0);
    expect(steerAngle(0, -1.5, 5, 2.6)).toBe(-0.52);
  });
});

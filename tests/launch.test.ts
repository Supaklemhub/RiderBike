import { describe, expect, it } from 'vitest';
import { COUNTDOWN_S, crossedLine, launch, OPEN_START_M, RUNUP_KMH, runupFrom, runupLimit, startLine } from '../src/app/launch';

describe('départ lancé', () => {
  it('ligne et élan', () => {
    expect(startLine(true)).toBe(0);
    expect(startLine(false)).toBe(OPEN_START_M);
    expect(runupFrom(true, 10000)).toBeGreaterThan(9900);
    expect(runupFrom(false, 10000)).toBeLessThan(OPEN_START_M);
  });

  it('franchissement de la ligne, boucle comprise', () => {
    expect(crossedLine(false, 5000, 59, 60.2)).toBe(true);
    expect(crossedLine(false, 5000, 61, 62)).toBe(false);
    expect(crossedLine(true, 5000, 4999.5, 5000.3)).toBe(true);
    expect(crossedLine(true, 5000, 4990, 4995)).toBe(false);
  });

  it('pendant le décompte : vitesse plafonnée, arrêt avant la ligne', () => {
    const r = runupLimit(5, 60, 30, 10);
    expect(r.v).toBeCloseTo(RUNUP_KMH / 3.6);
    const h = runupLimit(5, 60, 60.5, 4);
    expect(h.d).toBe(59);
    expect(h.v).toBeLessThanOrEqual(0.3);
    expect(runupLimit(0, 60, 60.5, 10)).toEqual({ d: 60.5, v: 10 });
  });

  it('le décompte attend le monde, puis la ligne lance la sortie', () => {
    let started = 0;
    launch.arm(true, 1000);
    launch.onStart = () => started++;
    launch.step(5, 960, 961, 4);
    expect(launch.left).toBe(COUNTDOWN_S);
    launch.go();
    let d = 960;
    let k = 0;
    while (launch.active && k++ < 1000) {
      const r = launch.step(0.1, d, d + 0.6, 6);
      d = r.d % 1000;
      if (r.started) expect(launch.left).toBe(0);
    }
    expect(started).toBe(1);
    expect(launch.active).toBe(false);
    launch.cancel();
  });
});

describe('départ lancé : allure réglée', () => {
  it('en avance, on ralentit sans s\'arrêter', () => {
    const r = runupLimit(8, 60, 50, 4);
    expect(r.v).toBeLessThan(4);
    expect(r.v).toBeGreaterThanOrEqual(1.5);
  });
});

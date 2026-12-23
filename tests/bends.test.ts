import { describe, expect, it } from 'vitest';
import { BIKE_RULE, CAR_RULE, bendLimits, bendRadii, brakeTo, limitAt } from '../src/app/bends';

/** Ligne droite de 300 m, demi-tour de rayon R, puis ligne droite (pas de 1 m). */
function hairpin(R: number): { x: number[]; z: number[] } {
  const x: number[] = [], z: number[] = [];
  for (let i = 0; i < 300; i++) { x.push(0); z.push(i); }
  const arc = Math.round(Math.PI * R);
  for (let k = 0; k < arc; k++) { const a = (k / arc) * Math.PI; x.push(R - R * Math.cos(a)); z.push(300 + R * Math.sin(a)); }
  for (let i = 0; i < 300; i++) { x.push(2 * R); z.push(300 - i); }
  return { x, z };
}

describe('virages', () => {
  it('rayon estimé dans une épingle', () => {
    const { x, z } = hairpin(10);
    const r = bendRadii(x, z, 1, false);
    expect(r[300 + 15]).toBeGreaterThan(7);
    expect(r[300 + 15]).toBeLessThan(13);
    expect(r[100]).toBe(Infinity);
  });
  it('vitesse plafonnée dans l’épingle et freinage anticipé', () => {
    const { x, z } = hairpin(10);
    const r = bendRadii(x, z, 1, false);
    const { fwd, back } = bendLimits(r, 1, false, BIKE_RULE);
    const inside = limitAt(fwd, 1, false, 315) * 3.6;
    expect(inside).toBeGreaterThan(15);
    expect(inside).toBeLessThan(25);
    // 50 m avant : déjà en train de ralentir, mais plus vite que dans le virage.
    const before = limitAt(fwd, 1, false, 240);
    expect(before).toBeGreaterThan(inside / 3.6);
    expect(before).toBeLessThan(BIKE_RULE.vmax);
    // Loin devant : pas de limite.
    expect(limitAt(fwd, 1, false, 20)).toBeCloseTo(BIKE_RULE.vmax, 3);
    // À rebours, la limite est en aval : à 240 m (déjà passé dans ce sens), elle est levée plus tôt.
    expect(limitAt(back, 1, false, 380)).toBeLessThan(BIKE_RULE.vmax);
  });
  it('voiture plus prudente que le vélo', () => {
    const { x, z } = hairpin(30);
    const r = bendRadii(x, z, 1, false);
    const car = bendLimits(r, 1, false, CAR_RULE).fwd;
    const bike = bendLimits(r, 1, false, BIKE_RULE).fwd;
    expect(limitAt(car, 1, false, 340)).toBeLessThan(limitAt(bike, 1, false, 340));
  });
  it('freinage borné', () => {
    expect(brakeTo(15, 5, 0.1)).toBeCloseTo(14.65, 5);
    expect(brakeTo(5.1, 5, 0.1)).toBe(5);
    expect(brakeTo(4, 5, 0.1)).toBe(4);
  });
});

import { describe, expect, it } from 'vitest';
import { advice } from '../src/app/advice';
import { DEFAULT_KPIS, parseKpis } from '../src/app/kpis';
import { smoothDistAt } from '../src/app/ghost';

const p = { mass: 92, cda: 0.32, crr: 0.004, rho: 1.2, grade: 0, headwind: 0 };

describe('conseil de cadence', () => {
  it('en côte, cadence plus basse et vitesse plus faible ; rien en descente', () => {
    const flat = advice(0, 200, p)!;
    const climb = advice(8, 200, p)!;
    expect(flat.cad).toBe(90);
    expect(climb.cad).toBe(75);
    expect(climb.kmh).toBeLessThan(flat.kmh);
    expect(climb.kmh).toBeGreaterThan(4);
    expect(advice(-4, 200, p)).toBeNull();
  });
});

describe('chiffres au choix', () => {
  it('valeurs absentes ou inconnues remplacées par défaut', () => {
    expect(parseKpis(null)).toEqual(DEFAULT_KPIS);
    expect(parseKpis('pas du json')).toEqual(DEFAULT_KPIS);
    expect(parseKpis('["vmax","toString"]')).toEqual(['vmax', ...DEFAULT_KPIS.slice(1)]);
  });
});

describe('fantôme lissé', () => {
  it('des relevés irréguliers donnent une avance régulière', () => {
    const d = Array.from({ length: 30 }, (_, i) => i * 8 + (i % 2 ? 4 : -4));
    const steps = [];
    for (let t = 5; t < 20; t += 0.5) steps.push(smoothDistAt({ d } as never, t + 0.5)! - smoothDistAt({ d } as never, t)!);
    expect(Math.max(...steps)).toBeLessThan(5);
    expect(Math.min(...steps)).toBeGreaterThan(3);
  });
});

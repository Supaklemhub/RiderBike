import { describe, expect, it } from 'vitest';
import { HELMETS, helmetAllowsGlasses, helmetOf, helmetShape } from '../src/app/helmets';
import { buildFor, gearCda, gearKg, unlockLevel, unlockedBetween, wattGains } from '../src/app/garage';

describe('catalogue de casques (0.8.55)', () => {
  it('identifiants uniques, classique de référence, inconnu = classique', () => {
    expect(new Set(HELMETS.map((m) => m.id)).size).toBe(HELMETS.length);
    expect(helmetOf('route').cda).toBe(0);
    expect(helmetOf('route').kg).toBe(0);
    expect(helmetOf('???').id).toBe('route');
    expect(helmetShape('aucun')).toBeNull();
  });
  it('plus aéro = débloqué plus tard, plus lourd', () => {
    const ladder = ['polyvalent', 'aero', 'piste', 'clm'].map(helmetOf);
    for (let i = 1; i < ladder.length; i++) {
      expect(ladder[i].cda).toBeLessThan(ladder[i - 1].cda);
      expect(ladder[i].kg).toBeGreaterThan(ladder[i - 1].kg);
      expect(unlockLevel(`casque:${ladder[i].id}`)).toBeGreaterThan(unlockLevel(`casque:${ladder[i - 1].id}`));
    }
    expect(unlockedBetween(0, 30).filter((k) => k.startsWith('casque:')).length).toBe(HELMETS.filter((m) => m.level > 1).length);
  });
  it('chaque casque a un vrai effet : plat pour les aéros, col pour le grimpeur', () => {
    const p = { helmet: 'route', kitCut: 'course', glasses: true, glassesModel: 'cerclees' };
    const at = (id: string) => buildFor('polyvalent', 'alu30', false, false, gearCda({ ...p, helmet: id }), gearKg({ helmet: id }));
    const ref = at('route');
    const g = (id: string) => wattGains(at(id), ref, 75);
    expect(g('clm').flat).toBeGreaterThan(3);
    expect(g('clm').climb).toBeLessThan(g('aero').climb + 0.5);
    expect(g('grimpeur').climb).toBeGreaterThan(0);
    expect(g('grimpeur').flat).toBeLessThan(0);
  });
  it('pas de lunettes sous une visière', () => {
    expect(helmetAllowsGlasses('clm')).toBe(false);
    expect(helmetAllowsGlasses('piste')).toBe(false);
    expect(helmetAllowsGlasses('aero')).toBe(true);
    expect(helmetAllowsGlasses('aucun')).toBe(true);
  });
});

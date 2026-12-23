import { describe, expect, it } from 'vitest';
import { brandOf, FRAME_FAMILIES, GEAR, hasAerobars, AEROBAR_KG, buildFor, buildOf, courseFactor, TUCK_CDA, tuckCda, tuckNext, dropsNext, credit, FRAMES, gearCda, levelOf, liveXp, MAX_LEVEL, unlockedBetween, unlockLevel, UNLOCKS, wattGains, WHEELS, xpForLevel, xpOfRide } from '../src/app/garage';
import { KITS, PATTERN_IDS } from '../src/app/kits';

describe('progression', () => {
  it('niveaux croissants, barre cohérente', () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 300, pct: 0 });
    for (let n = 2; n <= MAX_LEVEL; n++) expect(xpForLevel(n) - xpForLevel(n - 1)).toBeGreaterThan(xpForLevel(n - 1) - xpForLevel(Math.max(1, n - 2)) - 1);
    const l = levelOf(xpForLevel(10) + 50);
    expect(l.level).toBe(10);
    expect(l.into).toBe(50);
    expect(levelOf(1e9).level).toBe(MAX_LEVEL);
    expect(levelOf(1e9).pct).toBe(1);
  });

  it('XP : effort, difficulté du parcours, bonus de course', () => {
    expect(xpOfRide(612).total).toBe(612);
    expect(courseFactor(10, 0)).toBe(1);
    expect(courseFactor(21, 1600)).toBe(1.5);
    const hill = xpOfRide(600, courseFactor(10, 200));
    expect(hill.total).toBe(900);
    const win = xpOfRide(600, 1, { rank: 1, field: 12, green: true, kom: false });
    expect(win.total).toBe(600 + 60 + 500 + 150);
    expect(xpOfRide(600, 1, { rank: 7, field: 12, green: false, kom: false }).total).toBe(660);
  });

  it('chaque sortie ne compte qu’une fois', () => {
    const p0 = { xp: 0, credited: [], frame: 'polyvalent', wheels: 'alu30' };
    const a = credit(p0, [{ id: 'a', xp: 300 }, { id: 'b', xp: 200 }]);
    expect(a.gained).toBe(500);
    const b = credit(a.next, [{ id: 'a', xp: 300 }, { id: 'c', xp: 10 }]);
    expect(b.gained).toBe(10);
    expect(b.next.xp).toBe(510);
  });

  it('vélo d’origine = ancien vélo de route ; le matériel change les watts', () => {
    const base = buildOf('polyvalent', 'alu30');
    expect(base.kg).toBeCloseTo(8.2, 5);
    expect(base.cda).toBeCloseTo(0.32, 5);
    const chrono = wattGains(buildOf('chrono', 'disque'), base, 75);
    expect(chrono.flat).toBeGreaterThan(40);
    expect(chrono.climb).toBeLessThan(0);
    const plume = wattGains(buildOf('plume', 'plume25'), base, 75);
    expect(plume.climb).toBeGreaterThan(3);
  });

  it('déblocages : quelques objets gratuits, le reste par niveau', () => {
    expect(FRAMES.filter((f) => f.level === 1)).toHaveLength(1);
    expect(WHEELS.filter((w) => w.level === 1)).toHaveLength(1);
    expect(KITS.filter((k) => unlockLevel(`kit:${k.id}`) === 1).length).toBeGreaterThanOrEqual(2);
    for (const k of KITS) expect(unlockLevel(`kit:${k.id}`)).toBeLessThanOrEqual(MAX_LEVEL);
    for (const key of Object.keys(UNLOCKS)) if (key.startsWith('motif:')) expect(PATTERN_IDS).toContain(key.slice(6));
    for (const key of Object.keys(UNLOCKS)) if (key.startsWith('kit:')) expect(KITS.some((k) => `kit:${k.id}` === key)).toBe(true);
    expect(unlockedBetween(3, 4)).toEqual(expect.arrayContaining(['kit:epaules', 'motif:epaules', 'roues:carbone45']));
  });
});

describe('liveXp', () => {
  it('suit le décompte final hors places et maillots', () => {
    expect(liveXp(200, 1.2)).toBe(xpOfRide(200, 1.2).total);
    expect(liveXp(200, 1, true)).toBe(220);
    expect(liveXp(-5)).toBe(0);
  });
});

describe('équipement du cycliste (0.8.29)', () => {
  it('casque, coupe et lunettes s’additionnent dans le CdA', () => {
    const base = { helmet: 'route', kitCut: 'course', glasses: true, glassesModel: 'cerclees' };
    expect(gearCda(base)).toBe(0);
    expect(gearCda({ ...base, kitCut: 'combi' })).toBeLessThan(gearCda({ ...base, kitCut: 'aero' }));
    expect(gearCda({ ...base, kitCut: 'club' })).toBeGreaterThan(0);
    expect(gearCda({ ...base, glassesModel: 'masque' })).toBeLessThan(0);
    expect(gearCda({ ...base, glasses: false })).toBe(0);
    expect(gearCda({ helmet: 'clm', kitCut: 'combi', glasses: true, glassesModel: 'masque' })).toBeCloseTo(-0.028, 6);
    expect(unlockLevel('coupe:combi')).toBeGreaterThan(unlockLevel('coupe:aero'));
  });
});

describe('prolongateurs aéro (0.8.31)', () => {
  it('position couchée avec hystérésis', () => {
    expect(tuckNext(false, 0, 30, 0)).toBe(true);
    expect(tuckNext(false, 4, 30, 0)).toBe(false); // côte
    expect(tuckNext(false, 0, 20, 0)).toBe(false); // trop lent
    expect(tuckNext(false, 0, 30, 0.5)).toBe(false); // dans les roues
    expect(tuckNext(true, 4, 21, 0.2)).toBe(true); // reste couché
    expect(tuckNext(true, 5, 30, 0)).toBe(false);
    expect(tuckNext(true, 0, 18, 0)).toBe(false);
  });
  it('gain seulement couché ; Chrono intégré', () => {
    expect(tuckCda('polyvalent', true, true)).toBe(TUCK_CDA);
    expect(tuckCda('polyvalent', true, false)).toBe(0);
    expect(tuckCda('polyvalent', false, true)).toBe(0);
    expect(tuckCda('chrono', false, true)).toBe(0);
    expect(tuckCda('chrono', false, false)).toBe(-TUCK_CDA);
    const off = buildFor('polyvalent', 'alu30', false, false, 0);
    const on = buildFor('polyvalent', 'alu30', true, true, 0);
    expect(on.kg - off.kg).toBeCloseTo(AEROBAR_KG, 6);
    expect(on.cda).toBeLessThan(off.cda);
    expect(buildFor('chrono', 'alu30', true, true, 0).kg).toBeCloseTo(buildOf('chrono', 'alu30').kg, 6);
  });
});

describe('bas du cintre (0.9.6)', () => {
  it('descente rapide et sprint, retour sur les cocottes avec hystérésis', () => {
    expect(dropsNext(false, -4, 45, 0.5)).toBe(true); // descente rapide
    expect(dropsNext(false, -4, 35, 0.5)).toBe(false); // descente lente
    expect(dropsNext(false, 0, 36, 1.7)).toBe(true); // sprint
    expect(dropsNext(false, 0, 36, 1.3)).toBe(false); // effort soutenu, pas un sprint
    expect(dropsNext(false, 6, 20, 2)).toBe(false); // côte lente : sur les cocottes (ou en danseuse)
    expect(dropsNext(true, -1.5, 36, 0.3)).toBe(true); // fin de descente : reste en bas
    expect(dropsNext(true, 0, 33, 1.3)).toBe(true); // relance qui dure
    expect(dropsNext(true, 0, 30, 0.9)).toBe(false); // retour sur les cocottes
  });
});

describe('catalogue de cadres (0.20.0)', () => {
  it('identifiants uniques, marques et familles connues, prolongateurs seulement en chrono', () => {
    const ids = new Set(FRAMES.map((f) => f.id));
    expect(ids.size).toBe(FRAMES.length);
    expect(FRAMES.length).toBeGreaterThanOrEqual(20);
    for (const f of FRAMES) {
      expect(brandOf(f.brand).name.length).toBeGreaterThan(0);
      expect(FRAME_FAMILIES.some(([k]) => k === f.family)).toBe(true);
      expect(f.shape.tt).toBe(f.family === 'chrono');
      expect(f.level).toBeLessThanOrEqual(MAX_LEVEL);
      if (f.comfort) expect(f.comfort).toBeLessThan(1);
    }
    for (const [k] of FRAME_FAMILIES) expect(FRAMES.some((f) => f.family === k)).toBe(true);
  });

  it('confort du cadre : moins de pertes sur route abîmée ; prolongateurs intégrés des chronos', () => {
    expect(buildOf('gravel-ti', 'carbone45').rough).toBeLessThan(buildOf('polyvalent', 'carbone45').rough);
    expect(hasAerobars('al-chrono', false)).toBe(true);
    expect(hasAerobars('aero', false)).toBe(false);
    expect(tuckCda('chrono-pro', false, false)).toBeGreaterThan(0);
  });

  it('équipement : identifiants uniques par emplacement', () => {
    for (const list of Object.values(GEAR)) expect(new Set(list.map((g) => g.id)).size).toBe(list.length);
  });
});

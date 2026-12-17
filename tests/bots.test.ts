import { describe, expect, it } from 'vitest';
import { gap, initialBots, stepBot } from '../src/scene/bots';

describe('cyclistes IA', () => {
  it('écart signé sur une boucle', () => {
    expect(gap(10, 30, 1000)).toBe(20);
    expect(gap(990, 10, 1000)).toBe(20);
    expect(gap(10, 990, 1000)).toBe(-20);
  });
  it('roulent plus vite à plat qu’en côte, et doublent par la gauche', () => {
    const [b] = initialBots(1, 0, 10000);
    for (let i = 0; i < 300; i++) stepBot(b, [b], 0, 250, i * 0.1, 0.1, 10000);
    const flat = b.speedKmh;
    for (let i = 0; i < 300; i++) stepBot(b, [b], 8, 250, i * 0.1, 0.1, 10000);
    expect(b.speedKmh).toBeLessThan(flat * 0.6);
    const slow = { distance: b.distance + 5, lane: 1.5 };
    for (let i = 0; i < 50; i++) {
      slow.distance = b.distance + 5;
      stepBot(b, [b, slow], 0, 250, i * 0.1, 0.1, 10000);
    }
    expect(b.lane).toBeLessThan(0.8);
  });
});

import { draftFactor } from '../src/scene/bots';
import { draftGradeRelief } from '../src/sim/simulator';

describe('aspiration', () => {
  it('maximale dans la roue, nulle loin ou décalé', () => {
    expect(draftFactor(1.2, 0)).toBe(1);
    expect(draftFactor(12, 0)).toBe(0);
    expect(draftFactor(2, 1.2)).toBe(0);
    expect(draftFactor(-1, 0)).toBe(0);
    expect(draftFactor(5, 0)).toBeGreaterThan(draftFactor(8, 0));
  });
  it('pente équivalente : ≈ 0,8 % à 40 km/h dans la roue', () => {
    const g = draftGradeRelief(1, 40, 85);
    expect(g).toBeGreaterThan(0.6);
    expect(g).toBeLessThan(1.1);
    expect(draftGradeRelief(1, 10, 85)).toBeLessThan(0.1);
  });
});

describe('partenaires', () => {
  it('partent avec l’utilisateur, allure ±10 %, et restent groupés', () => {
    const L = 20000;
    const bots = initialBots(2, 1000, L, { count: 3, pace: 0.7 });
    expect(bots.length).toBe(5);
    const mates = bots.filter((b) => b.mate);
    expect(mates.map((b) => b.share)).toEqual([0.7, 0.63, 0.77].map((x) => expect.closeTo(x, 5)));
    for (const m of mates) expect(Math.abs(gap(1000, m.distance, L))).toBeLessThan(10);
    // L'utilisateur roule à 24 km/h ; le partenaire fort (77 % de 250 W) ne s'échappe pas.
    const user = { distance: 1000, lane: 1.5 };
    const strong = mates[2];
    for (let i = 0; i < 6000; i++) {
      user.distance = (user.distance + (24 / 3.6) * 0.1) % L;
      stepBot(strong, [strong, user], 0, 250, i * 0.1, 0.1, L, user);
    }
    expect(gap(user.distance, strong.distance, L)).toBeLessThan(200);
    expect(gap(user.distance, strong.distance, L)).toBeGreaterThan(0);
  });
});

describe('dépassement', () => {
  it('se décale sans osciller (0.8.41)', () => {
    const L = 10000;
    const dt = 1 / 60;
    const b = { name: 'a', share: 1, massKg: 70, distance: 988, speedKmh: 40, cadence: 85, lane: 1.5, phase: 0 };
    const user = { distance: 1000, lane: 1.5 };
    let prev = b.lane;
    let sign = 0;
    let flips = 0;
    for (let i = 0; i < 60 * 14; i++) {
      stepBot(b, [b, user], 0, 250, i * dt, dt, L, user);
      user.distance += (30 / 3.6) * dt;
      const dl = b.lane - prev;
      prev = b.lane;
      if (Math.abs(dl) < 1e-6) continue;
      if (sign && Math.sign(dl) !== sign) flips++;
      sign = Math.sign(dl);
    }
    // Une seule inversion : décalage à gauche, puis retour à droite.
    expect(flips).toBe(1);
    expect(gap(user.distance, b.distance, L)).toBeGreaterThan(5);
  });
});

describe('pas de chevauchement (0.8.45)', () => {
  it('dix cyclistes d’allures différentes ne se rentrent jamais dedans', () => {
    const L = 3000;
    const dt = 1 / 30;
    const bots = Array.from({ length: 14 }, (_, k) => ({ name: `b${k}`, share: 1.3 - k * 0.05, massKg: 70, distance: k * 7, speedKmh: 25 + (14 - k), cadence: 85, lane: 1.5, phase: k * 1.7 }));
    const user = { distance: 40, lane: 1.5, speedKmh: 28 };
    let worst = Infinity;
    for (let i = 0; i < 30 * 240; i++) {
      for (const b of bots) stepBot(b, [...bots, user], 0, 250, i * dt, dt, L);
      user.distance = (user.distance + (user.speedKmh / 3.6) * dt) % L;
      if (i < 30 * 5) continue;
      const all = [...bots, user];
      for (const a of all) {
        for (const c of all) {
          if (a === c) continue;
          const d = Math.abs(gap(a.distance, c.distance, L));
          if (Math.abs(a.lane - c.lane) < 0.5) worst = Math.min(worst, d);
        }
      }
    }
    expect(worst).toBeGreaterThan(1.7);
  });
});

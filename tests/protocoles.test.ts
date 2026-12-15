// RiderBike — tests des protocoles Bluetooth (FTMS, OpenBikeControl) et du simulateur.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  cmdSimulation,
  cmdStop,
  cmdTargetPower,
  crankCadence,
  parseCpResponse,
  parseCscCrank,
  parsePowerCrank,
  parseHeartRate,
  parseIndoorBikeData,
  parsePowerRange,
} from '../src/ble/ftms-protocol';
import { appInfoFrame, parseButtonFrame, telemetryFrames, courseFrames } from '../src/ble/obc';
import { speedFromPower } from '../src/sim/simulator';

const dv = (...b: number[]) => new DataView(Uint8Array.from(b).buffer);

describe('FTMS', () => {
  it('décode vitesse, cadence et puissance (Indoor Bike Data)', () => {
    // drapeaux 0x0044 : vitesse instantanée + cadence + puissance
    const d = parseIndoorBikeData(dv(0x44, 0x00, 0xb8, 0x0b, 0xb0, 0x00, 0xc8, 0x00));
    expect(d.speedKmh).toBeCloseTo(30, 1);
    expect(d.cadenceRpm).toBe(88);
    expect(d.powerW).toBe(200);
  });

  it('ignore une trame tronquée sans planter', () => {
    expect(() => parseIndoorBikeData(dv(0x44))).not.toThrow();
    expect(() => parseIndoorBikeData(dv(0x44, 0x00, 0xb8))).not.toThrow();
  });

  it('encode la puissance cible en respectant la plage', () => {
    const range = parsePowerRange(dv(0x00, 0x00, 0x20, 0x03, 0x01, 0x00)); // 0–800 W
    expect(Array.from(cmdTargetPower(200, range))).toEqual([0x05, 0xc8, 0x00]);
    expect(Array.from(cmdTargetPower(1500, range))).toEqual([0x05, 0x20, 0x03]);
  });

  it('encode la pente (centièmes de %) et la borne à ±20 %', () => {
    const b = cmdSimulation(5.5);
    expect(b[0]).toBe(0x11);
    expect(new DataView(b.buffer).getInt16(3, true)).toBe(550);
    expect(new DataView(cmdSimulation(-35).buffer).getInt16(3, true)).toBe(-2000);
  });

  it('pause / arrêt et réponse du Control Point', () => {
    expect(Array.from(cmdStop(true))).toEqual([0x08, 0x02]);
    expect(parseCpResponse(dv(0x80, 0x05, 0x01))).toEqual({ request: 5, result: 1 });
    expect(parseCpResponse(dv(0x05, 0x01))).toBeNull();
  });

  it('cardio 8 et 16 bits', () => {
    expect(parseHeartRate(dv(0x00, 120))).toBe(120);
    expect(parseHeartRate(dv(0x01, 0x2c, 0x01))).toBe(300);
  });
});

describe('OpenBikeControl', () => {
  it('décode plusieurs boutons dans une trame', () => {
    expect(parseButtonFrame(Uint8Array.of(0x01, 0x01, 0x01, 0x02, 0x00))).toEqual([
      { id: 1, state: 1 },
      { id: 2, state: 0 },
    ]);
    expect(parseButtonFrame(Uint8Array.of(0x02, 0x01, 0x01))).toEqual([]);
  });

  it('construit le message « informations de l’appli »', () => {
    expect(Array.from(appInfoFrame('rb', '1.0'))).toEqual([0x04, 0x01, 2, 0x72, 0x62, 3, 0x31, 0x2e, 0x30, 0]);
  });
});

describe('Simulateur', () => {
  it('donne une vitesse plausible', () => {
    const v = speedFromPower(200);
    expect(v).toBeGreaterThan(30);
    expect(v).toBeLessThan(40);
    expect(speedFromPower(200, 8)).toBeLessThan(15);
    expect(speedFromPower(0)).toBeCloseTo(0, 0);
  });
});

describe('Cadence (capteur séparé)', () => {
  it('lit les tours de pédalier (0x2A5B, roue + pédalier)', () => {
    // drapeaux 3 : roue (4 + 2 octets) puis pédalier : 0x0102 tours, heure 0x0400
    const r = parseCscCrank(dv(3, 1, 0, 0, 0, 0, 0, 0x02, 0x01, 0x00, 0x04));
    expect(r).toEqual({ revs: 0x0102, time: 0x0400 });
    expect(parseCscCrank(dv(0))).toBeUndefined();
  });
  it('prend les tours de roue d’un capteur resté en mode vitesse', () => {
    // drapeaux 1 : roue seule, 0x00010005 tours, heure 0x0800
    expect(parseCscCrank(dv(1, 5, 0, 1, 0, 0, 8))).toEqual({ revs: 5, time: 0x0800, wheel: true });
  });
  it('lit les tours de pédalier d’une pédale à capteur (0x2A63)', () => {
    // drapeaux 0x21 : équilibre + pédalier ; puissance 200 W
    const r = parsePowerCrank(dv(0x21, 0, 200, 0, 50, 10, 0, 0x00, 0x08));
    expect(r).toEqual({ revs: 10, time: 0x0800 });
  });
  it('calcule la cadence, y compris au retour à zéro des compteurs', () => {
    expect(crankCadence({ revs: 10, time: 0 }, { revs: 11, time: 683 })).toBeCloseTo(89.96, 1);
    expect(crankCadence({ revs: 0xffff, time: 0xfe00 }, { revs: 1, time: 0xfe00 + 1365 - 0x10000 })).toBeCloseTo(90, 0);
    expect(crankCadence({ revs: 10, time: 500 }, { revs: 10, time: 500 })).toBeUndefined();
  });
});

describe('Données vers RiderBike Control', () => {
  const base = {
    powerW: 231, cadenceRpm: 88, heartRate: 142, speedKmh: 32.47, gradePct: -2.3, gear: 17, ring: 50, cog: 19,
    targetW: 0, paused: false, riding: true, stale: false, elapsedS: 3725.6, distanceM: 28_400, avgPowerW: 205.4,
    lapLeftM: 5321, label: 'Sortie libre',
  };
  it('code les trois trames en 20 octets au plus', () => {
    const [a, b, c] = telemetryFrames(base);
    expect(a.length).toBe(15);
    expect(b.length).toBe(16);
    const da = new DataView(a.buffer);
    expect(da.getUint16(1, true)).toBe(231);
    expect(a[3]).toBe(88);
    expect(a[4]).toBe(142);
    expect(da.getUint16(5, true)).toBe(325);
    expect(da.getInt16(7, true)).toBe(-23);
    expect([a[9], a[10], a[11], a[14]]).toEqual([17, 50, 19, 2]);
    const db = new DataView(b.buffer);
    expect(b[1] | (b[2] << 8) | (b[3] << 16)).toBe(3726);
    expect(b[4] | (b[5] << 8) | (b[6] << 16)).toBe(28400);
    expect(db.getUint16(7, true)).toBe(205);
    expect(db.getUint16(11, true)).toBe(0xffff);
    expect(b[13] | (b[14] << 8) | (b[15] << 16)).toBe(0xffffff);
    expect(new TextDecoder().decode(c.slice(1))).toBe('Sortie libre');
  });
  it('tronque le libellé sans couper un caractère et borne les valeurs', () => {
    const [a, b, c] = telemetryFrames({ ...base, powerW: -5, label: 'Récupération active très longue', blockLeftS: 90, workoutLeftS: 1800 });
    expect(c.length).toBeLessThanOrEqual(20);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(c.slice(1))).toBe('Récupération acti');
    expect(new DataView(a.buffer).getUint16(1, true)).toBe(0);
    expect(new DataView(b.buffer).getUint16(11, true)).toBe(90);
    expect(b[13] | (b[14] << 8) | (b[15] << 16)).toBe(1800);
  });
});

describe('Parcours vers RiderBike Control', () => {
  it('découpe profil et carte en trames de 20 octets au plus', () => {
    const n = 120;
    const alt = Array.from({ length: n }, (_, i) => 100 + Math.sin(i / 10) * 20);
    const xs = Array.from({ length: n }, (_, i) => 500 + Math.cos((i / n) * 6.283) * 1700);
    const zs = Array.from({ length: n }, (_, i) => Math.sin((i / n) * 6.283) * 1400);
    const f = courseFrames(11400, alt, xs, zs);
    expect(f.every((x) => x.length <= 20)).toBe(true);
    expect(f.length).toBe(1 + 14 + 30);
    const h = new DataView(f[0].buffer);
    expect(f[0][0]).toBe(4);
    expect(f[0][1]).toBe(120);
    expect(f[0][2] | (f[0][3] << 8) | (f[0][4] << 16)).toBe(11400);
    expect(h.getInt16(5, true)).toBe(800);
    expect(h.getInt16(7, true)).toBe(1200);
    // Premier point de carte : x centré (500 + 1700 − 500), z = 0.
    const m = new DataView(f[15].buffer);
    expect(f[15][0]).toBe(6);
    expect(m.getInt16(2, true)).toBe(1700);
    expect(m.getInt16(4, true)).toBe(0);
    // Altitude du point 0 : (100 − 80) m = 200 dm au-dessus du minimum.
    expect(new DataView(f[1].buffer).getUint16(2, true)).toBe(200);
  });
  it('ajoute l\'identifiant du parcours réel (trame 0x08)', () => {
    const f = courseFrames(24000, [1, 2], [0, 10], [0, 10], 'piste-arcachon');
    const last = f[f.length - 1];
    expect(last[0]).toBe(8);
    expect(new TextDecoder().decode(last.slice(1))).toBe('piste-arcachon');
    expect(courseFrames(24000, [1, 2], [0, 10], [0, 10]).some((x) => x[0] === 8)).toBe(false);
  });
});

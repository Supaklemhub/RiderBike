// RiderBike — tests des protocoles Bluetooth (FTMS, OpenBikeControl) et du simulateur.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  cmdSimulation,
  cmdStop,
  cmdTargetPower,
  parseCpResponse,
  parseHeartRate,
  parseIndoorBikeData,
  parsePowerRange,
} from '../src/ble/ftms-protocol';
import { appInfoFrame, parseButtonFrame } from '../src/ble/obc';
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

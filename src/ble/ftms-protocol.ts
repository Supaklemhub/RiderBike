// RiderBike — protocole Bluetooth FTMS (Fitness Machine Service), fonctions pures.
// Écrit d'après la spécification Bluetooth SIG « Fitness Machine Service 1.0 ».
// SPDX-License-Identifier: AGPL-3.0-or-later

export const FTMS = {
  service: 0x1826,
  feature: 0x2acc,
  indoorBikeData: 0x2ad2,
  resistanceRange: 0x2ad6,
  powerRange: 0x2ad8,
  inclinationRange: 0x2ad5,
  controlPoint: 0x2ad9,
  status: 0x2ada,
} as const;

export interface BikeData {
  speedKmh?: number;
  cadenceRpm?: number;
  powerW?: number;
  avgPowerW?: number;
  distanceM?: number;
  resistance?: number;
  heartRate?: number;
  elapsedS?: number;
}

/** Décode une trame « Indoor Bike Data » (0x2AD2). */
export function parseIndoorBikeData(dv: DataView): BikeData {
  const out: BikeData = {};
  if (dv.byteLength < 2) return out;
  const flags = dv.getUint16(0, true);
  let i = 2;
  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const need = (n: number) => i + n <= dv.byteLength;
  // Bit 0 « More Data » : à 0, la vitesse instantanée est présente.
  if (!has(0) && need(2)) {
    out.speedKmh = dv.getUint16(i, true) / 100;
    i += 2;
  }
  if (has(1) && need(2)) i += 2; // vitesse moyenne
  if (has(2) && need(2)) {
    out.cadenceRpm = dv.getUint16(i, true) / 2;
    i += 2;
  }
  if (has(3) && need(2)) i += 2; // cadence moyenne
  if (has(4) && need(3)) {
    out.distanceM = dv.getUint16(i, true) + (dv.getUint8(i + 2) << 16);
    i += 3;
  }
  if (has(5) && need(2)) {
    out.resistance = dv.getInt16(i, true);
    i += 2;
  }
  if (has(6) && need(2)) {
    out.powerW = dv.getInt16(i, true);
    i += 2;
  }
  if (has(7) && need(2)) {
    out.avgPowerW = dv.getInt16(i, true);
    i += 2;
  }
  if (has(8) && need(5)) i += 5; // énergie
  if (has(9) && need(1)) {
    out.heartRate = dv.getUint8(i);
    i += 1;
  }
  if (has(10) && need(1)) i += 1; // MET
  if (has(11) && need(2)) {
    out.elapsedS = dv.getUint16(i, true);
    i += 2;
  }
  return out;
}

export interface Features {
  machine: number;
  target: number;
  power: boolean;
  resistance: boolean;
  simulation: boolean;
  inclination: boolean;
}

/** Décode « Fitness Machine Feature » (0x2ACC). */
export function parseFeatures(dv: DataView): Features {
  const machine = dv.byteLength >= 4 ? dv.getUint32(0, true) : 0;
  const target = dv.byteLength >= 8 ? dv.getUint32(4, true) : 0;
  return {
    machine,
    target,
    inclination: (target & (1 << 1)) !== 0,
    resistance: (target & (1 << 2)) !== 0,
    power: (target & (1 << 3)) !== 0,
    simulation: (target & (1 << 13)) !== 0,
  };
}

export interface Range {
  min: number;
  max: number;
  step: number;
}

/** Plage de puissance (0x2AD8), en watts. */
export function parsePowerRange(dv: DataView): Range {
  return { min: dv.getInt16(0, true), max: dv.getInt16(2, true), step: dv.getUint16(4, true) || 1 };
}

/** Plage de résistance (0x2AD6) ou d'inclinaison (0x2AD5), unité 0,1. */
export function parseTenthRange(dv: DataView): Range {
  return { min: dv.getInt16(0, true) / 10, max: dv.getInt16(2, true) / 10, step: (dv.getUint16(4, true) || 1) / 10 };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

// Commandes du Control Point (0x2AD9).
export const OP = {
  requestControl: 0x00,
  reset: 0x01,
  setTargetPower: 0x05,
  startResume: 0x07,
  stopPause: 0x08,
  setSimulation: 0x11,
  response: 0x80,
} as const;

export const OP_NAMES: Record<number, string> = {
  0x00: 'Prise de contrôle',
  0x01: 'Réinitialisation',
  0x05: 'Puissance cible',
  0x07: 'Démarrer / reprendre',
  0x08: 'Arrêt / pause',
  0x11: 'Simulation (pente)',
};

export const RESULT_NAMES: Record<number, string> = {
  1: 'OK',
  2: 'non pris en charge',
  3: 'paramètre invalide',
  4: 'échec',
  5: 'contrôle non autorisé',
};

export function cmdRequestControl(): Uint8Array {
  return Uint8Array.of(OP.requestControl);
}

export function cmdStart(): Uint8Array {
  return Uint8Array.of(OP.startResume);
}

/** 1 = arrêt, 2 = pause. */
export function cmdStop(pause = false): Uint8Array {
  return Uint8Array.of(OP.stopPause, pause ? 0x02 : 0x01);
}

export function cmdTargetPower(watts: number, range?: Range): Uint8Array {
  let w = Math.round(watts);
  if (range) w = clamp(Math.round(w / range.step) * range.step, range.min, range.max);
  w = clamp(w, 0, 4000);
  const b = new Uint8Array(3);
  const dv = new DataView(b.buffer);
  dv.setUint8(0, OP.setTargetPower);
  dv.setInt16(1, w, true);
  return b;
}

/**
 * Paramètres de simulation : pente en %, vent en m/s, Crr, Cw (kg/m).
 * La pente est bornée à ±20 % (au-delà, la plupart des trainers refusent).
 */
export function cmdSimulation(gradePct: number, opts: { windMs?: number; crr?: number; cw?: number } = {}): Uint8Array {
  const b = new Uint8Array(7);
  const dv = new DataView(b.buffer);
  dv.setUint8(0, OP.setSimulation);
  dv.setInt16(1, Math.round(clamp(opts.windMs ?? 0, -32, 32) * 1000), true);
  dv.setInt16(3, Math.round(clamp(gradePct, -20, 20) * 100), true);
  dv.setUint8(5, Math.round(clamp(opts.crr ?? 0.004, 0, 0.0255) * 10000));
  dv.setUint8(6, Math.round(clamp(opts.cw ?? 0.51, 0, 2.55) * 100));
  return b;
}

export interface CpResponse {
  request: number;
  result: number;
}

export function parseCpResponse(dv: DataView): CpResponse | null {
  if (dv.byteLength < 3 || dv.getUint8(0) !== OP.response) return null;
  return { request: dv.getUint8(1), result: dv.getUint8(2) };
}

/** Cardio (0x2A37). */
export function parseHeartRate(dv: DataView): number | undefined {
  if (dv.byteLength < 2) return undefined;
  const flags = dv.getUint8(0);
  return flags & 1 ? (dv.byteLength >= 3 ? dv.getUint16(1, true) : undefined) : dv.getUint8(1);
}

/** Capteur de puissance (0x2A63) : puissance instantanée. */
export function parseCyclingPower(dv: DataView): number | undefined {
  return dv.byteLength >= 4 ? dv.getInt16(2, true) : undefined;
}

/** Tours de pédalier cumulés et heure du dernier tour (1/1024 s), tels que les capteurs les envoient. */
export interface CrankRevs {
  revs: number;
  time: number;
  /** Tours lus dans les données de roue (capteur en mode vitesse). */
  wheel?: boolean;
}

/** Capteur de vitesse et cadence (0x2A5B) : tours de pédalier, si présents. */
export function parseCscCrank(dv: DataView): CrankRevs | undefined {
  if (dv.byteLength < 1) return undefined;
  const flags = dv.getUint8(0);
  if (!(flags & 2)) {
    // Capteur double (vitesse ou cadence) resté en mode « roue » mais posé sur la manivelle :
    // un tour de « roue » est alors un tour de pédalier.
    if (!(flags & 1) || dv.byteLength < 7) return undefined;
    return { revs: dv.getUint32(1, true) & 0xffff, time: dv.getUint16(5, true), wheel: true };
  }
  const o = 1 + (flags & 1 ? 6 : 0);
  if (dv.byteLength < o + 4) return undefined;
  return { revs: dv.getUint16(o, true), time: dv.getUint16(o + 2, true) };
}

/** Capteur de puissance (0x2A63) : tours de pédalier, si présents (pédales à capteur). */
export function parsePowerCrank(dv: DataView): CrankRevs | undefined {
  if (dv.byteLength < 4) return undefined;
  const flags = dv.getUint16(0, true);
  if (!(flags & 0x20)) return undefined;
  let o = 4;
  if (flags & 0x01) o += 1; // équilibre gauche / droite
  if (flags & 0x04) o += 2; // couple cumulé
  if (flags & 0x10) o += 6; // tours de roue
  if (dv.byteLength < o + 4) return undefined;
  return { revs: dv.getUint16(o, true), time: dv.getUint16(o + 2, true) };
}

/**
 * Cadence (tr/min) entre deux mesures ; undefined si aucun nouveau tour (même heure d'événement).
 * Gère le retour à zéro des compteurs 16 bits.
 */
export function crankCadence(prev: CrankRevs, cur: CrankRevs): number | undefined {
  const dRevs = (cur.revs - prev.revs) & 0xffff;
  const dT = ((cur.time - prev.time) & 0xffff) / 1024;
  if (dT === 0 || dRevs === 0) return undefined;
  const rpm = (dRevs / dT) * 60;
  return rpm > 0 && rpm < 250 ? rpm : undefined;
}

// RiderBike — simulateur : faux home trainer et faux cardio, sans matériel.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { live } from '../app/live';
import { log } from '../ble/log';

/** Vitesse d'équilibre (km/h) pour une puissance, un poids et une pente donnés. */
export function speedFromPower(watts: number, grade = 0, massKg = 85, cda = 0.32, crr = 0.004, rho = 1.2): number {
  if (watts <= 0 && grade >= 0) return 0;
  watts = Math.max(0, watts);
  const g = 9.81;
  const slope = Math.atan(grade / 100);
  const fConst = massKg * g * (Math.sin(slope) + crr * Math.cos(slope));
  // P = v (fConst + 0.5 rho CdA v²) : résolution par dichotomie.
  let lo = 0;
  let hi = 30;
  for (let i = 0; i < 50; i++) {
    const v = (lo + hi) / 2;
    const p = v * (fConst + 0.5 * rho * cda * v * v);
    if (p > watts) hi = v;
    else lo = v;
  }
  return lo * 3.6;
}

/** Mise en route du simulateur (ms). */
export const RAMP_MS = 3000;

/** Part de la puissance après l'arrêt : 0 avant la fin de l'arrêt (t < 0), puis rampe adoucie jusqu'à 1. */
export function startFactor(t: number): number {
  if (t <= 0) return 0;
  const x = Math.min(1, t / RAMP_MS);
  return x * x * (3 - 2 * x);
}

export class Simulator {
  running = false;
  powerW = 180;
  cadenceRpm = 88;
  grade = 0;
  private timer?: number;
  private hr = 95;
  /** Départ arrêté (0.8.43) : pied à terre jusqu'à `holdUntil`, puis mise en route sur `RAMP_MS`. */
  private holdUntil = 0;

  /** Reste à l'arrêt `s` secondes, puis repart en douceur (ouverture du monde 3D en Démo). */
  hold(s: number): void {
    this.holdUntil = performance.now() + s * 1000;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.hold(4);
    log('Simulateur : démarré');
    this.timer = window.setInterval(() => this.tick(), 250);
  }

  stop(): void {
    this.running = false;
    window.clearInterval(this.timer);
    log('Simulateur : arrêté');
  }

  private tick(): void {
    const noise = (a: number) => (Math.random() - 0.5) * a;
    const f = startFactor(performance.now() - this.holdUntil);
    const p = f > 0 ? Math.max(0, Math.round((this.powerW + noise(this.powerW * 0.08)) * f)) : 0;
    const c = f > 0 ? Math.max(0, Math.round(this.cadenceRpm * (0.55 + 0.45 * f) + noise(3))) : 0;
    const targetHr = 70 + this.powerW * 0.42;
    this.hr += (targetHr - this.hr) * 0.01;
    live.update(
      { powerW: p, cadenceRpm: c, speedKmh: speedFromPower(p, this.grade), heartRate: Math.round(this.hr) },
      'simulateur',
    );
  }
}

export const simulator = new Simulator();

/** Part de CdA économisée à l'abri (aspiration maximale ≈ 30 %). */
export const DRAFT_SAVING = 0.3;

/**
 * Pente équivalente (%) au gain d'aspiration : la puissance aérodynamique économisée
 * ramenée à une pente plus douce pour le home trainer (mode simulation).
 */
export function draftGradeRelief(draft: number, speedKmh: number, massKg: number, cda = 0.32): number {
  const v = speedKmh / 3.6;
  return ((0.5 * 1.2 * cda * DRAFT_SAVING * draft * v * v) / (massKg * 9.81)) * 100;
}

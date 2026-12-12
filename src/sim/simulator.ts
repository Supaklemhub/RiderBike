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

export class Simulator {
  running = false;
  powerW = 180;
  cadenceRpm = 88;
  grade = 0;
  private timer?: number;
  private hr = 95;

  start(): void {
    if (this.running) return;
    this.running = true;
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
    const p = Math.max(0, Math.round(this.powerW + noise(this.powerW * 0.08)));
    const c = Math.max(0, Math.round(this.cadenceRpm + noise(3)));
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

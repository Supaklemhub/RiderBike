// RiderBike — plafond cardiaque des séances « FC » de Cycling Coach (0.23.21, logique pure).
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Part de FC max par défaut : haut de la zone 2 (endurance), et un cran au-dessus pour le tempo doux. */
export const CAP_ENDURANCE = 0.7;
export const CAP_TEMPO = 0.8;

/** Plafond (bpm) de la séance, ou null si elle n'est pas guidée par le cœur. `own` : réglage (0 = automatique). */
export function hrCapFor(name: string, hrMax: number, own = 0): number | null {
  const endurance = own > 0 ? own : Math.round(hrMax * CAP_ENDURANCE);
  if (/^tempo doux/i.test(name)) return Math.round(endurance + hrMax * (CAP_TEMPO - CAP_ENDURANCE));
  return /\(FC\)/.test(name) ? endurance : null;
}

export type CapEvent = 'baisse' | 'remonte' | 'plancher' | 'sans-capteur';

const STEP = 0.05;
const FLOOR = 0.7;

export class HrCap {
  /** Part de la puissance prévue réellement demandée (1 = tout). */
  factor = 1;
  private over = 0;
  private under = 0;
  private since = Infinity;
  private missing = 0;
  private warned = false;

  /** Une seconde de pédalage ; `hr` nul sans mesure récente. */
  step(hr: number | null, cap: number): CapEvent | null {
    this.since++;
    if (!hr) {
      this.over = this.under = 0;
      if (++this.missing >= 60 && !this.warned) {
        this.warned = true;
        return 'sans-capteur';
      }
      return null;
    }
    this.missing = 0;
    this.over = hr > cap ? this.over + 1 : 0;
    this.under = hr <= cap - 5 ? this.under + 1 : 0;
    // 20 s au-dessus, puis 30 s entre deux baisses : le cœur met du temps à redescendre.
    if (this.over >= 20 && this.since >= 30) {
      if (this.factor > FLOOR + 0.001) {
        this.factor = Math.round((this.factor - STEP) * 100) / 100;
        this.since = 0;
        return 'baisse';
      }
      if (this.since >= 120) {
        this.since = 0;
        return 'plancher';
      }
    }
    if (this.factor < 1 && this.under >= 60 && this.since >= 60) {
      this.factor = Math.round((this.factor + STEP) * 100) / 100;
      this.since = 0;
      return 'remonte';
    }
    return null;
  }
}

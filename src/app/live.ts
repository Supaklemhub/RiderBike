// RiderBike — valeurs en direct (puissance, cadence, vitesse, cardio).
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface LiveSample {
  powerW?: number;
  cadenceRpm?: number;
  speedKmh?: number;
  heartRate?: number;
}

type Listener = () => void;

class Live {
  powerW = 0;
  cadenceRpm = 0;
  speedKmh = 0;
  heartRate = 0;
  private heartAt = 0;
  /** Un capteur de cadence séparé est connecté : sa cadence remplace celle du home trainer. */
  cadenceSensor = false;
  /** Origine des données (trainer, simulateur…). */
  source = '';
  private powerHistory: { t: number; w: number }[] = [];
  private listeners = new Set<Listener>();
  private lastUpdate = 0;

  update(s: LiveSample, source: string): void {
    const now = performance.now();
    if (s.powerW !== undefined) {
      this.powerW = s.powerW;
      this.powerHistory.push({ t: now, w: s.powerW });
    }
    if (s.cadenceRpm !== undefined) this.cadenceRpm = s.cadenceRpm;
    if (s.speedKmh !== undefined) this.speedKmh = s.speedKmh;
    if (s.heartRate !== undefined) {
      this.heartRate = s.heartRate;
      this.heartAt = now;
    }
    this.source = source;
    this.lastUpdate = now;
    while (this.powerHistory.length && now - this.powerHistory[0].t > 3000) this.powerHistory.shift();
    for (const fn of this.listeners) fn();
  }

  /** Puissance moyenne sur 3 secondes. */
  get power3s(): number {
    if (!this.powerHistory.length) return 0;
    return this.powerHistory.reduce((a, p) => a + p.w, 0) / this.powerHistory.length;
  }

  /** Fréquence cardiaque reçue depuis moins de 10 s, sinon null. */
  get freshHeartRate(): number | null {
    return this.heartRate && performance.now() - this.heartAt < 10000 ? this.heartRate : null;
  }

  get stale(): boolean {
    return performance.now() - this.lastUpdate > 4000;
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const live = new Live();

// RiderBike — déplacement virtuel : vitesse selon puissance, poids et pente ; braquets virtuels ;
// pente envoyée au home trainer (adoucie par la difficulté, décalée par le braquet).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { course } from '../scene/course';
import { DRAFT_SAVING, speedFromPower } from '../sim/simulator';
import { live } from './live';
import { profile } from './profile';
import { coffee } from './coffee';

export { GEARS, NEUTRAL_GEAR, gearLabel, trainerGrade } from './gears';

type Listener = () => void;

/** Allure du « pilote automatique » pendant la pause café (part de la FTP). */
export const COFFEE_PACE = 0.55;

class Motion {
  /** Vitesse virtuelle (km/h). */
  speedKmh = 0;
  /** Position sur le parcours (m). */
  distance = 0;
  grade = 0;
  laps = 0;
  /** Aspiration (0–1) derrière un autre cycliste, donnée par le monde 3D. */
  draft = 0;
  private last = performance.now();
  private listeners = new Set<Listener>();

  constructor() {
    window.setInterval(() => this.tick(), 100);
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Masse cycliste + vélo. */
  get massKg(): number {
    return profile.weightKg + 9;
  }

  reset(): void {
    this.distance = 0;
    this.laps = 0;
    this.speedKmh = 0;
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    const c = course();
    this.grade = c.at(this.distance).grade;
    // Pause café : le cycliste continue sa route tout seul, à allure tranquille (55 % de la FTP,
    // plus lent en côte), pendant que le home trainer est sans résistance.
    const p = coffee.active ? profile.ftp * COFFEE_PACE : live.stale ? 0 : live.powerW;
    const target = speedFromPower(p, this.grade, this.massKg, 0.32 * (1 - DRAFT_SAVING * this.draft));
    // Inertie : on rejoint la vitesse d'équilibre en quelques secondes (plus vite en freinant en côte).
    const tau = target < this.speedKmh ? 4 : 6;
    this.speedKmh += (target - this.speedKmh) * Math.min(1, dt / tau);
    if (p === 0 && this.grade >= 0) this.speedKmh = Math.max(0, this.speedKmh - dt * 3);
    if (this.speedKmh < 0.3 && target === 0) this.speedKmh = 0;
    const before = this.distance;
    this.distance = (this.distance + (this.speedKmh / 3.6) * dt) % c.length;
    if (this.distance < before) this.laps++;
    for (const fn of this.listeners) fn();
  }
}

export const motion = new Motion();

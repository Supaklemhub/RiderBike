// RiderBike — état de la sortie en cours (lot 0 : chrono, distance, braquet, ERG).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { live } from './live';
import { motion } from './motion';
import { NEUTRAL_GEAR } from './gears';
import { course } from '../scene/course';
import { coffee } from './coffee';
import { launch } from './launch';

type Listener = () => void;

class Session {
  startedAt = 0;
  elapsedS = 0;
  distanceM = 0;
  paused = false;
  /** Braquet virtuel (1 = le plus petit). */
  gear = NEUTRAL_GEAR;
  readonly gears = 24;
  ergWatts = 150;
  intensity = 100; // %
  mode: 'libre' | 'erg' | 'pente' = 'libre';
  grade = 0;
  /** Vitesse maximale et dénivelé positif de la sortie. */
  maxSpeedKmh = 0;
  climbM = 0;
  /** Travail fourni (J) : puissance moyenne = workJ / elapsedS. */
  workJ = 0;
  private lastAlt: number | null = null;
  private lastTick = 0;
  private countedAt = 0;

  /** Temps écoulé continu (s), entre deux pas de 0,5 s : pour ce qui bouge à chaque image (fantôme). */
  get smoothElapsedS(): number {
    const since = (performance.now() - this.countedAt) / 1000;
    return this.elapsedS + (since < 0.7 ? Math.min(0.5, since) : 0);
  }
  private listeners = new Set<Listener>();

  constructor() {
    window.setInterval(() => this.tick(), 500);
  }

  private tick(): void {
    const now = performance.now();
    const dt = this.lastTick ? (now - this.lastTick) / 1000 : 0;
    this.lastTick = now;
    // Pause café : le chrono continue même sans pédaler (le cycliste avance seul).
    // Départ lancé : rien ne compte avant la ligne.
    if (this.paused || launch.active || (!coffee.active && (live.stale || live.powerW <= 0))) return;
    if (!this.startedAt) this.startedAt = Date.now();
    this.elapsedS += dt;
    this.countedAt = now;
    // Pause café : le cycliste avance tout seul et ces mètres comptent (demandé).
    this.distanceM += (motion.speedKmh / 3.6) * dt;
    if (!live.stale && !coffee.active) this.workJ += live.powerW * dt;
    this.maxSpeedKmh = Math.max(this.maxSpeedKmh, motion.speedKmh);
    const alt = course().alt(motion.distance);
    if (this.lastAlt !== null && alt > this.lastAlt && alt - this.lastAlt < 20) this.climbM += alt - this.lastAlt;
    this.lastAlt = alt;
    this.emit();
  }

  get ergTarget(): number {
    return Math.round((this.ergWatts * this.intensity) / 100);
  }

  shift(delta: number): void {
    this.gear = Math.min(this.gears, Math.max(1, this.gear + delta));
    this.emit();
  }

  changeIntensity(deltaPct: number): void {
    this.intensity = Math.min(200, Math.max(50, this.intensity + deltaPct));
    this.emit();
  }

  reset(): void {
    this.startedAt = 0;
    this.elapsedS = 0;
    this.distanceM = 0;
    this.maxSpeedKmh = 0;
    this.climbM = 0;
    this.workJ = 0;
    this.lastAlt = null;
    motion.reset();
    this.emit();
  }

  emit(): void {
    for (const fn of this.listeners) fn();
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const session = new Session();

export function formatDuration(s: number): string {
  const t = Math.floor(s);
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = t % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${p(mm)}:${p(ss)}`;
}

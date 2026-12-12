// RiderBike — état de la sortie en cours (lot 0 : chrono, distance, braquet, ERG).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { live } from './live';
import { motion } from './motion';
import { NEUTRAL_GEAR } from './gears';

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
  private lastTick = 0;
  private listeners = new Set<Listener>();

  constructor() {
    window.setInterval(() => this.tick(), 500);
  }

  private tick(): void {
    const now = performance.now();
    const dt = this.lastTick ? (now - this.lastTick) / 1000 : 0;
    this.lastTick = now;
    if (this.paused || live.stale || live.powerW <= 0) return;
    if (!this.startedAt) this.startedAt = Date.now();
    this.elapsedS += dt;
    this.distanceM += (motion.speedKmh / 3.6) * dt;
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

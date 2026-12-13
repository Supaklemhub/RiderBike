// RiderBike — pause café et questions posées depuis la télécommande.
// Pause café : 3 min où l'on peut s'arrêter sans arrêter la sortie (le chrono continue, la séance
// reste figée, le cycliste continue sa route seul à allure tranquille), une par heure entamée ; reprise automatique au bout
// du compte à rebours. Idée vue ailleurs, rien de repris.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beep, say } from './speech';

export const COFFEE_S = 180;

/** Pauses café permises après `elapsedS` secondes de sortie : une par heure entamée. */
export function coffeeAllowed(elapsedS: number): number {
  return Math.floor(Math.max(0, elapsedS) / 3600) + 1;
}

/** Secondes avant la prochaine pause café possible (0 : disponible maintenant). */
export function coffeeWaitS(elapsedS: number, used: number): number {
  if (used < coffeeAllowed(elapsedS)) return 0;
  return used * 3600 - elapsedS;
}

export type AskKind = 'finish' | 'coffee' | 'info';

type Listener = () => void;

class Coffee {
  /** Fin de la pause en cours (performance.now(), ms) ; 0 = pas de pause. */
  private endsAt = 0;
  used = 0;
  /** Question affichée (télécommande) : on valide en appuyant à nouveau sur le même bouton. */
  ask: { kind: AskKind; text: string; until: number } | null = null;
  /** Fin de pause (minuterie ou reprise à la main) : le home trainer reprend. */
  onEnd: () => void = () => undefined;
  private lastBeep = 0;
  private listeners = new Set<Listener>();

  constructor() {
    if (typeof window !== 'undefined') window.setInterval(() => this.tick(), 250);
  }

  get active(): boolean {
    return this.endsAt > 0;
  }

  get remainingS(): number {
    return this.active ? Math.max(0, (this.endsAt - performance.now()) / 1000) : 0;
  }

  start(): void {
    if (this.active) return;
    this.used++;
    this.endsAt = performance.now() + COFFEE_S * 1000;
    this.ask = null;
    this.lastBeep = 0;
    say('Pause café. Trois minutes.');
    this.emit();
  }

  stop(early = true): void {
    if (!this.active) return;
    this.endsAt = 0;
    say(early ? 'Fin de la pause. On repart.' : 'Fin de la pause café. Il faut repédaler.');
    this.onEnd();
    this.emit();
  }

  /** Nouvelle sortie : compteur remis à zéro. */
  reset(): void {
    const was = this.active;
    this.endsAt = 0;
    if (was) this.onEnd();
    this.used = 0;
    this.ask = null;
    this.emit();
  }

  setAsk(kind: AskKind, text: string, seconds = 8): void {
    this.ask = { kind, text, until: performance.now() + seconds * 1000 };
    this.emit();
  }

  clearAsk(): void {
    if (!this.ask) return;
    this.ask = null;
    this.emit();
  }

  /** Question en cours de ce type (encore valable). */
  asking(kind: AskKind): boolean {
    return !!this.ask && this.ask.kind === kind && performance.now() < this.ask.until;
  }

  private tick(): void {
    if (this.ask && performance.now() >= this.ask.until) this.clearAsk();
    if (!this.active) return;
    const r = this.remainingS;
    const k = Math.ceil(r);
    if (k <= 3 && k >= 1 && k !== this.lastBeep) {
      this.lastBeep = k;
      beep(880);
    }
    if (r <= 0) this.stop(false);
    else this.emit();
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

export const coffee = new Coffee();

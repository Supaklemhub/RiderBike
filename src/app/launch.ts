// RiderBike — départ lancé (0.10.0) : le cycliste est placé quelques dizaines de mètres avant la
// ligne, roule doucement (vraie puissance, vitesse plafonnée) pendant un compte à rebours de 10 s, et
// la sortie (chrono, distance, enregistrement, séance) ne commence qu'au passage de la ligne.
// Aucune dépendance : lu par `motion`, `session` et `ride`, armé par le monde 3D.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Durée du compte à rebours (s). */
export const COUNTDOWN_S = 10;
/** Élan avant la ligne (m) : environ 10 s à `RUNUP_KMH`. */
export const RUNUP_M = 42;
/** Vitesse plafond pendant le compte à rebours (km/h) : « il roule doucement ». */
export const RUNUP_KMH = 16;
/** Allure plancher de l'élan bridé (m/s) : on ne s'arrête jamais tout à fait avant la ligne. */
export const RUNUP_MIN_MS = 1.5;
/** Ligne de départ d'un aller simple (m depuis le début du tracé) : de la route pour l'élan. */
export const OPEN_START_M = 60;

/** Position de la ligne de départ sur le parcours. */
export function startLine(closed: boolean): number {
  return closed ? 0 : OPEN_START_M;
}

/** Position où l'on pose le cycliste au début de l'élan. */
export function runupFrom(closed: boolean, length: number): number {
  return closed ? Math.max(0, length - RUNUP_M) : OPEN_START_M - RUNUP_M;
}

/**
 * Position de la ligne vue depuis `before` : sur une boucle elle est en 0, c'est-à-dire en `length`
 * quand on arrive de la fin du tour (positions non ramenées dans le tour).
 */
export function lineAhead(closed: boolean, length: number, before: number): number {
  return closed ? (before > length / 2 ? length : 0) : OPEN_START_M;
}

/** Ligne franchie entre `before` (dans le tour) et `after` (position suivante, pas encore ramenée). */
export function crossedLine(closed: boolean, length: number, before: number, after: number): boolean {
  const line = lineAhead(closed, length, before);
  return before < line && after >= line;
}

/** Bride de l'élan pendant le décompte : vitesse plafonnée et réglée sur le temps restant, arrêt à 1 m de la ligne (m, m/s). */
export function runupLimit(left: number, line: number, d: number, v: number): { d: number; v: number } {
  if (left <= 0) return { d, v };
  // Allure réglée pour arriver à la ligne avec la fin du décompte : sans s'y arrêter trop tôt.
  const need = (line - 1 - d) / left;
  let nv = Math.min(v, RUNUP_KMH / 3.6, Math.max(RUNUP_MIN_MS, need));
  let nd = d;
  if (nd > line - 1) {
    nd = line - 1;
    nv = Math.min(nv, 0.3);
  }
  return { d: nd, v: nv };
}

class Launch {
  /** Départ en attente : la sortie ne compte rien tant que la ligne n'est pas passée. */
  active = false;
  /** Secondes restantes du compte à rebours (0 : « Partez ! »). */
  left = 0;
  /** Faux tant que le monde se charge : le décompte ne part qu'une fois la route à l'écran. */
  ready = false;
  closed = true;
  length = 0;
  /** Appelé au passage de la ligne. */
  onStart: (() => void) | null = null;

  arm(closed: boolean, length: number): void {
    this.active = true;
    this.left = COUNTDOWN_S;
    this.ready = false;
    this.closed = closed;
    this.length = length;
  }

  /** Monde prêt : le compte à rebours commence. */
  go(): void {
    if (!this.active) return;
    this.ready = true;
    this.left = COUNTDOWN_S;
  }

  cancel(): void {
    this.active = false;
    this.ready = false;
    this.left = 0;
    this.onStart = null;
  }

  /**
   * Appelé par `motion` à chaque pas : décompte, bride, ligne. `d` = position suivante non ramenée
   * dans le tour ; rend la position et la vitesse admises.
   */
  step(dt: number, before: number, d: number, v: number): { d: number; v: number; started: boolean } {
    if (!this.active) return { d, v, started: false };
    // Monde en chargement : le cycliste attend à sa place.
    if (!this.ready) return { d: before, v: 0, started: false };
    this.left = Math.max(0, this.left - dt);
    const lim = runupLimit(this.left, lineAhead(this.closed, this.length, before), d, v);
    if (this.left <= 0 && crossedLine(this.closed, this.length, before, lim.d)) {
      this.active = false;
      this.ready = false;
      const cb = this.onStart;
      this.onStart = null;
      cb?.();
      return { ...lim, started: true };
    }
    return { ...lim, started: false };
  }
}

export const launch = new Launch();

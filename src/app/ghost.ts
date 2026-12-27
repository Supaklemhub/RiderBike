// RiderBike — fantôme (0.13.0) : sur un parcours déjà roulé, sa meilleure sortie rejouée à côté de soi.
// Partie pure (testée : tests/ghost.test.ts). La sortie est lue dans l'historique (`allRides`) :
// un échantillon par seconde de roulage, distance cumulée `d` et position sur le parcours `cp`.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Ce que le fantôme lit d'une sortie enregistrée (sous-ensemble de `RideRecord`). */
export interface GhostSource {
  id: string;
  startedAt: number;
  courseId?: string;
  samples: { d?: number; cp?: number; c: number; v: number }[];
}

export interface GhostTrack {
  id: string;
  startedAt: number;
  /** Distance depuis la ligne (m) à la seconde k de roulage (d[0] = 0). */
  d: Float32Array;
  /** Cadence (tr/min) à la seconde k. */
  cad: Uint8Array;
  /** Temps (s) pour aller au bout du parcours (un tour sur une boucle), si atteint. */
  timeS: number | null;
}

/** Écart toléré entre le début de la sortie enregistrée et la ligne de départ (m). */
const START_TOL = 90;
/** Une sortie trop courte ne fait pas un fantôme (s). */
const MIN_SAMPLES = 60;

/** Distance à parcourir pour finir : un tour sur une boucle, de la ligne à l'arrivée sinon. */
export function ghostTarget(closed: boolean, length: number, line: number): number {
  return closed ? length : length - 8 - line;
}

/** Fantôme tiré d'une sortie, ou null si elle ne part pas de la ligne (ou n'a pas les positions). */
export function trackOf(src: GhostSource, closed: boolean, length: number, line: number): GhostTrack | null {
  const s = src.samples.filter((x) => x.d !== undefined);
  if (s.length < MIN_SAMPLES || s[0].cp === undefined) return null;
  // Position sur le parcours au moment où la distance valait 0.
  let start = s[0].cp - (s[0].d ?? 0);
  if (closed) start = ((start % length) + length) % length;
  let off = Math.abs(start - line);
  if (closed) off = Math.min(off, length - off);
  if (off > START_TOL) return null;
  const d0 = 0;
  const d = new Float32Array(s.length + 1);
  const cad = new Uint8Array(s.length + 1);
  d[0] = d0;
  for (let k = 0; k < s.length; k++) {
    d[k + 1] = Math.max(d[k], s[k].d ?? d[k]);
    cad[k + 1] = Math.max(0, Math.min(255, Math.round(s[k].c)));
  }
  const tr: GhostTrack = { id: src.id, startedAt: src.startedAt, d, cad, timeS: null };
  tr.timeS = timeAt(tr, ghostTarget(closed, length, line));
  return tr;
}

/** Distance du fantôme après t s de roulage (null : sa sortie est finie). */
export function distAt(tr: GhostTrack, t: number): number | null {
  if (t < 0) return 0;
  const k = Math.floor(t);
  if (k + 1 >= tr.d.length) return null;
  return tr.d[k] + (tr.d[k + 1] - tr.d[k]) * (t - k);
}

/** Position lissée sur ±1 s : les relevés d'une seconde sont irréguliers (le fantôme bondissait). */
export function smoothDistAt(tr: GhostTrack, t: number): number | null {
  const b = distAt(tr, t);
  if (b === null) return null;
  return (distAt(tr, t - 1)! + 2 * b + (distAt(tr, t + 1) ?? b)) / 4;
}

/** Instant (s) où le fantôme est passé à la distance `dist` (null : jamais). */
export function timeAt(tr: GhostTrack, dist: number): number | null {
  const d = tr.d;
  if (dist <= 0) return 0;
  if (dist > d[d.length - 1]) return null;
  let lo = 0;
  let hi = d.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (d[m] < dist) lo = m;
    else hi = m;
  }
  const span = d[hi] - d[lo];
  return lo + (span > 0 ? (dist - d[lo]) / span : 0);
}

/**
 * Écart avec le fantôme : `s` > 0 = vous êtes en retard de s secondes (il est passé ici avant vous),
 * `m` > 0 = il est m mètres devant. null si l'une des deux mesures n'existe plus.
 */
export function ghostGap(tr: GhostTrack, myT: number, myD: number): { s: number | null; m: number | null } {
  const ta = timeAt(tr, myD);
  const da = distAt(tr, myT);
  return { s: ta === null ? null : myT - ta, m: da === null ? null : da - myD };
}

/**
 * Meilleure sortie sur ce parcours : le temps le plus court pour finir ; à défaut, celle qui est allée
 * le plus loin. `exclude` : la sortie en cours (même identifiant).
 */
export function pickGhost(rides: GhostSource[], courseId: string, closed: boolean, length: number, line: number, exclude?: string): GhostTrack | null {
  let best: GhostTrack | null = null;
  for (const r of rides) {
    if (r.courseId !== courseId || r.id === exclude) continue;
    const tr = trackOf(r, closed, length, line);
    if (!tr) continue;
    if (!best) best = tr;
    else if (tr.timeS !== null && (best.timeS === null || tr.timeS < best.timeS)) best = tr;
    else if (tr.timeS === null && best.timeS === null && tr.d[tr.d.length - 1] > best.d[best.d.length - 1]) best = tr;
  }
  return best;
}

/** « +0:12 », « −1:05 » (secondes signées). */
export function formatGap(s: number): string {
  const a = Math.round(Math.abs(s));
  const sign = a === 0 ? '' : s > 0 ? '+' : '−';
  return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
}

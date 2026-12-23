/**
 * Vitesse limite dans les virages (0.19.2, demandé : « le cycliste arrive à pleine balle dans les
 * virages, les voitures tournent hyper vite »). Pur et testé (`tests/bends.test.ts`).
 *
 * Rayon de courbure estimé par le changement de cap sur ±`SPAN` m ; vitesse dans le virage
 * √(a · R) (accélération latérale tolérée) ; enveloppe de freinage : on arrive au virage à cette
 * vitesse en freinant à `decel` m/s² au plus, donc la limite en amont vaut √(v² + 2·decel·distance).
 * Une enveloppe par sens de marche (`fwd` : sens du parcours, `back` : en sens inverse).
 */

/** Demi-longueur (m) sur laquelle on mesure le changement de cap. */
export const SPAN = 9;

export interface BendProfile {
  /** Rayon estimé (m) à chaque échantillon, `Infinity` en ligne droite. */
  radius: Float32Array;
}

export interface BendRule {
  /** Accélération latérale tolérée (m/s²). */
  lat: number;
  /** Freinage (m/s²) prévu à l'approche. */
  decel: number;
  /** Au-delà, pas de limite (m/s). */
  vmax: number;
  /** Vitesse plancher (m/s), pour ne jamais s'arrêter dans une épingle. */
  vmin: number;
}

/** Vélo : ≈ 19° d'inclinaison ; épingle de 8 m ≈ 19 km/h, virage de 30 m ≈ 37 km/h. */
export const BIKE_RULE: BendRule = { lat: 3.4, decel: 2.2, vmax: 25, vmin: 4 };
/** Voiture : conduite tranquille ; virage de 30 m ≈ 30 km/h, de 80 m ≈ 49 km/h. */
export const CAR_RULE: BendRule = { lat: 2.3, decel: 1.8, vmax: 25, vmin: 3.5 };

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Rayons de courbure le long d'un tracé échantillonné tous les `ds` m. */
export function bendRadii(x: ArrayLike<number>, z: ArrayLike<number>, ds: number, closed: boolean): Float32Array {
  const n = x.length;
  const r = new Float32Array(n).fill(Infinity);
  const k = Math.max(1, Math.round(SPAN / ds));
  const idx = (i: number) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  const head = (a: number, b: number) => Math.atan2(x[idx(b)] - x[idx(a)], z[idx(b)] - z[idx(a)]);
  for (let i = 0; i < n; i++) {
    const a = idx(i - k), b = idx(i + k);
    if (a === b) continue;
    const turn = Math.abs(wrapAngle(head(i, i + k) - head(i - k, i)));
    // Longueur réellement couverte (bornée aux extrémités d'un aller simple).
    // Deux cordes de k échantillons : leurs caps diffèrent de (k·ds)/R.
    const arc = (Math.abs(b - a) * ds) / 2;
    if (turn > 1e-3 && arc > 0) r[i] = arc / turn;
  }
  return r;
}

/** Limites de vitesse (m/s) par échantillon dans le sens du parcours (`fwd`) et à rebours (`back`). */
export function bendLimits(radius: Float32Array, ds: number, closed: boolean, rule: BendRule): { fwd: Float32Array; back: Float32Array } {
  const n = radius.length;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = Math.max(rule.vmin, Math.min(rule.vmax, Math.sqrt(rule.lat * radius[i])));
  const grow = 2 * rule.decel * ds;
  const fwd = Float32Array.from(curve);
  const back = Float32Array.from(curve);
  // Sens du parcours : la limite vient de ce qui est devant (indices croissants) → passe à rebours.
  for (let pass = 0; pass < (closed ? 2 : 1); pass++) {
    for (let i = n - 1; i >= 0; i--) {
      const j = i + 1 < n ? i + 1 : closed ? 0 : -1;
      if (j >= 0) fwd[i] = Math.min(fwd[i], Math.sqrt(fwd[j] * fwd[j] + grow));
    }
    for (let i = 0; i < n; i++) {
      const j = i > 0 ? i - 1 : closed ? n - 1 : -1;
      if (j >= 0) back[i] = Math.min(back[i], Math.sqrt(back[j] * back[j] + grow));
    }
  }
  return { fwd, back };
}

/** Limite interpolée (m/s) à la distance `d` (non bornée : ramenée sur la boucle). */
export function limitAt(lim: Float32Array, ds: number, closed: boolean, d: number): number {
  const n = lim.length;
  const len = closed ? n * ds : (n - 1) * ds;
  let u = d;
  if (closed) u = ((u % len) + len) % len;
  else u = Math.max(0, Math.min(len, u));
  const f = u / ds;
  const i = Math.floor(f);
  const a = lim[Math.min(n - 1, i)];
  const b = lim[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
  return a + (b - a) * (f - i);
}

/** Pas de vitesse : au-dessus de la limite, freine (au plus `brake` m/s²) sans descendre sous elle. */
export function brakeTo(v: number, limit: number, dt: number, brake = 3.5): number {
  return v > limit ? Math.max(limit, v - brake * dt) : v;
}

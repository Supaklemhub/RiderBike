// RiderBike — guidon piloté par le gyroscope du téléphone (0.8.59, niveau 1 : place sur la route).
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// RiderBike Control (téléphone fixé au guidon) envoie l'angle du guidon comme un bouton analogique
// OpenBikeControl : identifiant 0x46, état 2–255, 128 = droit (1 pas = 1/3 de degré, positif à
// droite). Partie pure, testée (tests/steer.test.ts).

export const STEER_BUTTON = 0x46;
/** Pas de l'état analogique (degrés par unité). */
export const STEER_STEP = 1 / 3;
/** Zone morte autour du centre (degrés) : le guidon tenu droit ne fait pas dériver. */
export const STEER_DEAD = 3;
/** Angle donnant la vitesse latérale maximale (degrés). */
export const STEER_FULL = 25;
/** Sans nouvelle valeur depuis ce délai (ms), le placement automatique reprend. */
export const STEER_TIMEOUT = 5000;

/** Angle du guidon (degrés, positif à droite) d'après l'état du bouton analogique. */
export function steerAngle(state: number): number {
  return (Math.min(255, Math.max(2, state)) - 128) * STEER_STEP;
}

/** État du bouton pour un angle (côté RiderBike Control ; sert aux tests). */
export function steerState(deg: number): number {
  return Math.min(255, Math.max(2, Math.round(128 + deg / STEER_STEP)));
}

/**
 * Vitesse latérale (m/s, positive vers la droite) : nulle dans la zone morte, puis proportionnelle
 * à l'angle jusqu'à `STEER_FULL`, plafonnée selon la vitesse (0,25 × v, au plus 2 m/s) : à l'arrêt
 * on ne glisse pas de côté, à 30 km/h on change de voie en 2 s environ.
 */
export function lateralSpeed(deg: number, v: number): number {
  const a = Math.abs(deg);
  if (a <= STEER_DEAD) return 0;
  const k = Math.min(1, (a - STEER_DEAD) / (STEER_FULL - STEER_DEAD));
  return Math.sign(deg) * k * Math.min(2, 0.25 * Math.max(0, v));
}

/** Nouvelle place sur la route (m depuis l'axe, positive à droite), bornée par les bords. */
export function stepLane(lane: number, deg: number, v: number, dt: number, left: number, right: number): number {
  return Math.min(right, Math.max(left, lane + lateralSpeed(deg, v) * dt));
}

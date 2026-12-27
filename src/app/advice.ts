// RiderBike — conseil de cadence et de vitesse selon la pente (0.23.19, fonctions pures).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { steadySpeed, type RideParams } from './physics';

export interface Advice {
  /** Cadence conseillée (tr/min). */
  cad: number;
  /** Vitesse attendue à effort d'endurance (km/h). */
  kmh: number;
}

/**
 * En côte : vitesse plus facile et jambes qui tournent, à 75 % de la FTP ; sur le plat : 90 tr/min
 * à 65 %. En descente (sous −2 %) : rien.
 */
export function advice(grade: number, ftp: number, p: RideParams): Advice | null {
  if (grade < -2) return null;
  const cad = grade >= 7 ? 75 : grade >= 4 ? 80 : grade >= 2 ? 85 : 90;
  const watts = ftp * (grade >= 2 ? 0.75 : 0.65);
  return { cad, kmh: Math.round(steadySpeed(watts, { ...p, grade, headwind: 0 }) * 3.6) };
}

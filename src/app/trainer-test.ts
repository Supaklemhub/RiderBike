// RiderBike — test du home trainer (0.23.8) : quatre pentes de 15 s en pédalant régulièrement ;
// la puissance mesurée doit monter avec la pente. Vérifie le matériel sans lancer de parcours.
// SPDX-License-Identifier: AGPL-3.0-or-later

export const TEST_STEPS = [-3, 1, 5, 9];
export const STEP_S = 15;

export interface StepResult {
  grade: number;
  /** Puissance et cadence moyennes sur la fin du palier. */
  powerW: number;
  cadenceRpm: number;
}

/**
 * Verdict : à cadence comparable, le palier le plus dur doit demander nettement plus que le plus
 * facile (au moins 40 % et 40 W de plus).
 */
export function testVerdict(r: StepResult[]): string {
  if (r.length < 2 || r.some((x) => x.cadenceRpm < 40)) return 'Test à refaire : pédalez sans vous arrêter (au moins 60 tours par minute).';
  const first = r[0]!;
  const last = r[r.length - 1]!;
  if (last.powerW >= first.powerW * 1.4 && last.powerW - first.powerW >= 40) return 'Le home trainer obéit : la résistance monte bien avec la pente.';
  return 'Le home trainer ne réagit pas (ou très peu) : fermez les autres applications reliées, débranchez-le 30 s, puis recommencez.';
}

export function testLine(r: StepResult[]): string {
  return r.map((x) => `${x.grade} % → ${Math.round(x.powerW)} W à ${Math.round(x.cadenceRpm)} tr/min`).join(' · ');
}

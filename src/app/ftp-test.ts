// RiderBike — résultat des tests FTP (fonctions pures, testées).
// Rampe : 75 % de la meilleure minute. 20 min : 95 % de la meilleure moyenne sur 20 min.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type FtpTest = 'rampe' | '20min';

export const FTP_TEST_LABEL: Record<FtpTest, string> = { rampe: 'Test rampe', '20min': 'Test 20 min' };

/** Meilleure moyenne glissante sur `windowS` points (1 point/s) ; undefined si la sortie est trop courte. */
export function bestAverage(powers: number[], windowS: number): number | undefined {
  if (windowS <= 0 || powers.length < windowS) return undefined;
  let sum = 0;
  for (let i = 0; i < windowS; i++) sum += powers[i];
  let best = sum;
  for (let i = windowS; i < powers.length; i++) {
    sum += powers[i] - powers[i - windowS];
    if (sum > best) best = sum;
  }
  return best / windowS;
}

export interface FtpResult {
  test: FtpTest;
  /** Puissance mesurée (meilleure minute ou meilleures 20 min), en W. */
  measured: number;
  ftp: number;
}

/** FTP estimée d'après la puissance seconde par seconde ; undefined si le test n'est pas exploitable. */
export function ftpFromTest(test: FtpTest, powers: number[]): FtpResult | undefined {
  const win = test === 'rampe' ? 60 : 1200;
  const best = bestAverage(powers, win);
  if (best === undefined || best < 60) return undefined;
  const ftp = Math.round((test === 'rampe' ? 0.75 : 0.95) * best);
  return { test, measured: Math.round(best), ftp };
}

/** Test reconnu d'après le nom de la séance (séances de la bibliothèque). */
export function testOf(workoutName: string | undefined): FtpTest | undefined {
  if (!workoutName) return undefined;
  if (/^test rampe/i.test(workoutName)) return 'rampe';
  if (/^test 20 ?min/i.test(workoutName)) return '20min';
  return undefined;
}

// RiderBike — cadence de l'écran mesurée sans rien dessiner (0.8.36).
// En mode économie d'énergie, iOS limite les animations des pages à 30 i/s : le monde 3D ne peut
// alors pas dépasser 30 i/s, quelle que soit la qualité. Cette mesure le distingue d'une carte
// graphique saturée.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';

/** Dernière cadence mesurée (images/s), NaN avant la première mesure. */
export let screenRate = NaN;

/** Cadence probable de l'écran d'après des écarts entre images (médiane, en ms). */
export function rateFromGaps(gaps: number[]): number {
  if (!gaps.length) return NaN;
  const s = [...gaps].sort((a, b) => a - b);
  const med = s[Math.floor(s.length / 2)];
  return 1000 / med;
}

/** Vrai si la cadence ressemble à un plafond à 30 i/s (économie d'énergie). */
export function capped30(rate: number): boolean {
  return rate > 24 && rate < 36;
}

/** Mesure la cadence des images pendant `ms` millisecondes (page visible, rien d'autre à dessiner). */
export function measureScreenRate(ms = 1500, why = ''): Promise<number> {
  return new Promise((resolve) => {
    const gaps: number[] = [];
    let last = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      if (last) gaps.push(now - last);
      last = now;
      if (now - t0 < ms) requestAnimationFrame(step);
      else {
        screenRate = rateFromGaps(gaps);
        log(`Affichage : écran à ${Math.round(screenRate)} i/s${why ? ` (${why})` : ''}${capped30(screenRate) ? ' — limité à 30 i/s : mode économie d’énergie de l’iPad ?' : ''}`);
        resolve(screenRate);
      }
    };
    requestAnimationFrame(step);
  });
}

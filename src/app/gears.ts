// RiderBike — braquets virtuels (pignon unique Zwift Cog) et pente envoyée au home trainer. Fonctions pures.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Braquets 2×12 (plateaux 34/50, cassette 11-34), du plus petit au plus grand. */
const RINGS = [34, 50];
const COGS = [34, 28, 24, 21, 19, 17, 16, 15, 14, 13, 12, 11];
export const GEARS: { ring: number; cog: number; ratio: number }[] = RINGS.flatMap((ring) => COGS.map((cog) => ({ ring, cog, ratio: ring / cog })));
/** Braquet « neutre » : la pente envoyée n'est pas décalée. */
export const NEUTRAL_GEAR = 17; // 50×19 environ
const NEUTRAL_RATIO = GEARS[NEUTRAL_GEAR - 1].ratio;

export function gearLabel(g: number): string {
  const x = GEARS[Math.min(GEARS.length, Math.max(1, g)) - 1];
  return `${x.ring}×${x.cog}`;
}

/**
 * Pente à envoyer au home trainer (pignon unique : les vitesses sont virtuelles).
 * Difficulté 0–1 (comme Zwift) ; un braquet plus grand durcit, un plus petit adoucit.
 */
export function trainerGrade(grade: number, difficulty: number, gear: number): number {
  const g = grade > 0 ? grade * difficulty : grade * difficulty * 0.5;
  const ratio = GEARS[Math.min(GEARS.length, Math.max(1, gear)) - 1].ratio;
  const offset = (ratio / NEUTRAL_RATIO - 1) * 6;
  return Math.max(-10, Math.min(20, Math.round((g + offset) * 10) / 10));
}

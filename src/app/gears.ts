// RiderBike — braquets virtuels (pignon unique Zwift Cog) et pente envoyée au home trainer. Fonctions pures.
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * 24 rapports virtuels, du plus facile au plus dur (0.23.4 : l'ancienne liste, plateau par plateau,
 * redevenait dure en descendant de la 13 à la 12).
 */
export const GEARS: { ring: number; cog: number; ratio: number }[] = (
  [
    [34, 34], [34, 30], [34, 27], [34, 24], [34, 22], [34, 20], [34, 19], [34, 17], [34, 16], [34, 15], [34, 14], [50, 19],
    [50, 18], [50, 17], [50, 16], [50, 15], [50, 14], [50, 13], [50, 12], [50, 11], [54, 11], [56, 11], [58, 11], [60, 11],
  ] as const
).map(([ring, cog]) => ({ ring, cog, ratio: ring / cog }));
/** Braquet « neutre » : la pente envoyée n'est pas décalée (50×19). */
export const NEUTRAL_GEAR = 12;
const NEUTRAL_RATIO = GEARS[NEUTRAL_GEAR - 1]!.ratio;
/** Décalage de pente (%) pour un rapport double du neutre : ≈ 0,8 % par vitesse, −8 % en 1ʳᵉ. */
const GEAR_SLOPE = 13;

export function gearLabel(g: number): string {
  const x = GEARS[Math.min(GEARS.length, Math.max(1, g)) - 1];
  return `${x.ring}×${x.cog}`;
}

/**
 * Pente à envoyer au home trainer (pignon unique : les vitesses sont virtuelles).
 * Difficulté 0–1 (comme Zwift) ; un braquet plus grand durcit, un plus petit adoucit.
 */
export function trainerGrade(grade: number, difficulty: number, gear: number): number {
  // 0.23.6 : descente envoyée en entier (elle n'était qu'au quart : « ça ne soulage pas »).
  const g = grade > 0 ? grade * difficulty : grade;
  const ratio = GEARS[Math.min(GEARS.length, Math.max(1, gear)) - 1].ratio;
  const offset = (ratio / NEUTRAL_RATIO - 1) * GEAR_SLOPE;
  return Math.max(-10, Math.min(20, Math.round((g + offset) * 10) / 10));
}

/**
 * Résistance d'air (kg/m) demandée au home trainer : elle croît avec la vitesse de la roue et pèse
 * bien plus que la pente sur le plat. Suit le cube du rapport (0,2 au neutre, presque rien en 1ʳᵉ).
 */
export function trainerCw(gear: number): number {
  const r = GEARS[Math.min(GEARS.length, Math.max(1, gear)) - 1]!.ratio / NEUTRAL_RATIO;
  return Math.round(Math.min(2.55, 0.2 * r ** 3) * 100) / 100;
}

/**
 * Commande du home trainer dans la roue d'un autre (`draft` 0–1) : en plein abri, 1,5 % de pente
 * et la moitié de l'air en moins. Volontairement plus marqué que la réalité, sinon imperceptible.
 */
export function inDraft(grade: number, cw: number, draft: number): { grade: number; cw: number } {
  const d = Math.min(1, Math.max(0, draft));
  return { grade: Math.max(-10, Math.round((grade - 1.5 * d) * 10) / 10), cw: Math.round(cw * (1 - 0.5 * d) * 100) / 100 };
}

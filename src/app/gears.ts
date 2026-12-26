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
/** Niveau d'effort d'une vitesse, de 1 (très facile) à 5 (très dur). */
export function gearLevel(g: number): 1 | 2 | 3 | 4 | 5 {
  return g <= 5 ? 1 : g <= 10 ? 2 : g <= 14 ? 3 : g <= 18 ? 4 : 5;
}

/** Ce que l'écran affiche pour une vitesse (0.23.9 : un mot, à la place des dents « 50×19 »). */
export function gearLabel(g: number): string {
  return ['Très facile', 'Facile', 'Normal', 'Dur', 'Très dur'][gearLevel(g) - 1]!;
}

/** Air à 80 tr/min sur le petit plateau et le pignon de 14 (≈ 24 km/h, 0,19 kg/m), en newtons. */
const AIR_REF_N = 8.8;
/** Roulement de référence (Crr 0,004), en % de pente. */
const ROLL = 0.4;
/** Surcroît (%) par rapport double du neutre : sans lui les petites différences sur le plat ne se sentent pas. */
const FEEL = 2;
/** Air demandé au home trainer (kg/m) : la valeur réaliste d'un cycliste sur les cocottes. */
export const TRAINER_CW = 0.2;

/**
 * Pente à envoyer au home trainer (pignon unique : les vitesses sont virtuelles). Tout passe par la
 * pente, seule commande que tous les home trainers appliquent.
 *
 * - montée : × difficulté ; descente : en entier ; `extra` (vent, revêtement, matériel, abri) entier ;
 * - vitesse : au rapport r (1 au neutre) la roue doit fournir r fois la force de la route, et l'air
 *   croît comme r³ (le vélo virtuel va r fois plus vite) ; en descente franche, la pente n'est pas
 *   multipliée (une petite vitesse ne doit jamais durcir).
 */
export function trainerGrade(grade: number, difficulty: number, gear: number, extra = 0, massKg = 83): number {
  const s = (grade > 0 ? grade * difficulty : grade) + extra;
  const r = GEARS[Math.min(GEARS.length, Math.max(1, gear)) - 1]!.ratio / NEUTRAL_RATIO;
  const road = s + ROLL > 0 ? r * (s + ROLL) - ROLL : s;
  const air = (100 * AIR_REF_N * (r ** 3 - 1)) / (Math.max(40, massKg) * 9.81);
  return Math.max(-10, Math.min(20, Math.round((road + air + FEEL * (r - 1)) * 10) / 10));
}

/**
 * Commande du home trainer dans la roue d'un autre (`draft` 0–1) : en plein abri, 1,5 % de pente
 * et la moitié de l'air en moins. Volontairement plus marqué que la réalité, sinon imperceptible.
 */
export function inDraft(grade: number, cw: number, draft: number): { grade: number; cw: number } {
  const d = Math.min(1, Math.max(0, draft));
  return { grade: Math.max(-10, Math.round((grade - 1.5 * d) * 10) / 10), cw: Math.round(cw * (1 - 0.5 * d) * 100) / 100 };
}

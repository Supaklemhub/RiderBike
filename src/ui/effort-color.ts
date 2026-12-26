// RiderBike — une seule palette d'effort (0.23.9) pour la pente et les vitesses : bleu (descente),
// vert, jaune, orange, rouge, en dégradé continu.
// SPDX-License-Identifier: AGPL-3.0-or-later

type Rgb = [number, number, number];
const STOPS: [number, Rgb][] = [
  [-3, [124, 196, 242]], // descente
  [0, [143, 217, 168]], // plat
  [3, [242, 210, 122]],
  [6, [245, 167, 102]],
  [9, [236, 112, 99]], // raide
];

export function gradeColor(g: number): string {
  const i = STOPS.findIndex(([at]) => g <= at);
  const [a, ca] = STOPS[i < 0 ? STOPS.length - 1 : Math.max(0, i - 1)]!;
  const [b, cb] = STOPS[i < 0 ? STOPS.length - 1 : i]!;
  const t = b === a ? 0 : (g - a) / (b - a);
  return `rgb(${ca.map((v, k) => Math.round(v + (cb[k]! - v) * t)).join(', ')})`;
}

/** La pente en un mot, sous le pourcentage. */
export function gradeWord(g: number): string {
  if (g <= -1.5) return 'Descente';
  if (g < 1.5) return 'Plat';
  if (g < 3) return 'Faux plat';
  return g < 7 ? 'Montée' : 'Raide';
}

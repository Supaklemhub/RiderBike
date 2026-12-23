// RiderBike — marques et sponsors fictifs (0.18.4). Tous les noms sont inventés pour RiderBike :
// ils signent les pièces de la boutique, les équipes de la course simulée et les panneaux des
// barrières. Aucune marque réelle. Partie pure (tests/sponsors.test.ts).
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface Sponsor {
  id: string;
  name: string;
  /** Couleur de fond et couleur du texte du panneau (et des maillots d'équipe). */
  bg: string;
  fg: string;
  /** Ce que fait la marque (affiché dans la boutique). */
  what: string;
}

export const SPONSORS: Sponsor[] = [
  { id: 'pedalor', name: 'PÉDALOR', bg: '#d8283a', fg: '#ffffff', what: 'Cadres et pédaliers' },
  { id: 'ventara', name: 'VENTARA', bg: '#10233f', fg: '#7fc4f2', what: 'Roues et jantes carbone' },
  { id: 'gripo', name: 'GRIPO', bg: '#f2c230', fg: '#1b1b1b', what: 'Pneus' },
  { id: 'cadencia', name: 'CADENCIA', bg: '#2f9e55', fg: '#ffffff', what: 'Transmissions' },
  { id: 'aerovent', name: 'AÉROVENT', bg: '#f4f4f4', fg: '#1f4aa0', what: 'Casques et textile aéro' },
  { id: 'bidonix', name: 'BIDONIX', bg: '#ff7a1a', fg: '#ffffff', what: 'Boissons d’effort' },
  { id: 'gravelune', name: 'GRAVELUNE', bg: '#5b4636', fg: '#f3d37a', what: 'Pneus et vélos tout-chemin' },
  { id: 'chainon', name: 'CHAÎNON', bg: '#222222', fg: '#ffa477', what: 'Chaînes et lubrifiants' },
  { id: 'mistral', name: 'MISTRAL', bg: '#7b2cbf', fg: '#ffffff', what: 'Vêtements de vélo' },
  { id: 'rouflette', name: 'ROUFLETTE', bg: '#ffffff', fg: '#d8283a', what: 'Cafés de bord de route' },
  { id: 'torrex', name: 'TORREX', bg: '#0b6e75', fg: '#ffffff', what: 'Home trainers' },
  { id: 'lumina', name: 'LUMINA', bg: '#1b1b1b', fg: '#f3d37a', what: 'Lunettes' },
  { id: 'cimes', name: 'CIMES', bg: '#e6eef5', fg: '#10233f', what: 'Assurance des grimpeurs' },
  { id: 'brioche', name: 'BRIOCHE & CO', bg: '#f6e3c1', fg: '#8a3b12', what: 'Barres et gâteaux de riz' },
  { id: 'velocis', name: 'VÉLOCIS', bg: '#c1121f', fg: '#fdf0d5', what: 'Selles et cintres' },
  { id: 'altitude', name: 'ALTITUDE 2000', bg: '#03045e', fg: '#ffffff', what: 'Eau de source des Alpes' },
];

export const sponsorOf = (id: string): Sponsor => SPONSORS.find((s) => s.id === id) ?? SPONSORS[0];

/** Équipes de la course simulée : nom (sponsor principal + second), couleurs du maillot. */
export interface Team {
  name: string;
  sponsor: string;
  jersey: string;
  jersey2: string;
}

export const TEAMS: Team[] = [
  { name: 'Pédalor – Rouflette', sponsor: 'pedalor', jersey: '#d8283a', jersey2: '#ffffff' },
  { name: 'Ventara Racing', sponsor: 'ventara', jersey: '#10233f', jersey2: '#7fc4f2' },
  { name: 'Gripo Pro Team', sponsor: 'gripo', jersey: '#f2c230', jersey2: '#1b1b1b' },
  { name: 'Cadencia – Bidonix', sponsor: 'cadencia', jersey: '#2f9e55', jersey2: '#ff7a1a' },
  { name: 'Aérovent Cycling', sponsor: 'aerovent', jersey: '#f4f4f4', jersey2: '#1f4aa0' },
  { name: 'Mistral – Lumina', sponsor: 'mistral', jersey: '#7b2cbf', jersey2: '#f3d37a' },
  { name: 'Torrex Indoor', sponsor: 'torrex', jersey: '#0b6e75', jersey2: '#ffffff' },
  { name: 'Brioche & Co', sponsor: 'brioche', jersey: '#f6e3c1', jersey2: '#8a3b12' },
];

/** Équipe du coureur n (par paires, comme sur les vraies courses : deux ou trois par équipe). */
export function teamOf(n: number): Team {
  return TEAMS[Math.floor(Math.max(0, n) / 2) % TEAMS.length];
}

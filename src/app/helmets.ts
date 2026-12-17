// RiderBike — catalogue de casques (0.8.55) : formes, aérodynamisme, masse, déblocages.
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Partie pure (testée) : chaque modèle donne sa forme à `Avatar.helmet` et ses écarts à la physique
// (CdA, masse) par rapport au casque route classique. Noms et formes inventés : rien de repris
// d'une marque ni d'un autre jeu.

export type HelmetId = 'route' | 'grimpeur' | 'polyvalent' | 'aero' | 'piste' | 'clm' | 'aucun';

/** Disposition des aérations creusées dans la coque. */
export type VentLayout = 'route' | 'ajoure' | 'semi' | 'aero' | 'clm';

export interface HelmetShape {
  /** Épaisseur de la coque au-dessus du crâne (m). */
  thick: number;
  /** Queue : recul (m) et descente (m) du bas de l'arrière de la coque. */
  tail: number;
  drop: number;
  /** Exposants de la queue : selon l'arrière (azimut) et selon la hauteur. */
  tailBack: number;
  tailLow: number;
  /** Rétrécissement de la queue vers l'arrière (0 = aucun). */
  taper: number;
  /** Coque qui descend sur les oreilles (chrono). */
  ears: boolean;
  vents: VentLayout;
  /** Visière fumée devant les yeux (pas de lunettes dessous). */
  visor: boolean;
}

export interface HelmetModel {
  id: HelmetId;
  name: string;
  desc: string;
  /** Écart de CdA (m²) et de masse (kg) par rapport au casque route classique. */
  cda: number;
  kg: number;
  /** Niveau requis (1 = libre). */
  level: number;
  shape: HelmetShape | null;
}

const ROUTE: HelmetShape = { thick: 0.026, tail: 0, drop: 0, tailBack: 2, tailLow: 1, taper: 0, ears: false, vents: 'route', visor: false };

export const HELMETS: HelmetModel[] = [
  { id: 'route', name: 'Classique', desc: 'Casque route bien ventilé : la référence, à l’aise partout.', cda: 0, kg: 0, level: 1, shape: ROUTE },
  {
    id: 'grimpeur', name: 'Grimpeur', desc: 'Coque fine et très ajourée, le plus léger du catalogue (70 g de moins) : un rien en côte, un peu moins à l’aise face au vent.',
    cda: 0.002, kg: -0.07, level: 3, shape: { ...ROUTE, thick: 0.022, vents: 'ajoure' },
  },
  {
    id: 'polyvalent', name: 'Polyvalent', desc: 'Coque lisse percée de quelques fentes, arrière légèrement étiré : un peu d’aéro sans renoncer à l’air.',
    cda: -0.004, kg: 0.02, level: 6, shape: { ...ROUTE, thick: 0.024, tail: 0.055, drop: 0.014, vents: 'semi' },
  },
  {
    id: 'aero', name: 'Aéro', desc: 'Coque lisse et longue, deux prises d’air : des watts gagnés dès 30 km/h.',
    cda: -0.007, kg: 0.04, level: 9, shape: { ...ROUTE, thick: 0.022, tail: 0.11, drop: 0.025, vents: 'aero' },
  },
  {
    id: 'piste', name: 'Piste', desc: 'Casque de poursuite à queue courte et visière : presque aussi rapide qu’un chrono, moins sensible aux mouvements de la tête.',
    cda: -0.011, kg: 0.1, level: 12, shape: { thick: 0.021, tail: 0.12, drop: 0.035, tailBack: 2.1, tailLow: 1.2, taper: 0.3, ears: true, vents: 'clm', visor: true },
  },
  {
    id: 'clm', name: 'CLM à visière', desc: 'Goutte d’eau à longue queue et visière : l’arme du contre-la-montre, lourd et chaud en côte.',
    cda: -0.013, kg: 0.15, level: 15, shape: { thick: 0.02, tail: 0.21, drop: 0.075, tailBack: 2.2, tailLow: 1.3, taper: 0.55, ears: true, vents: 'clm', visor: true },
  },
  { id: 'aucun', name: 'Sans casque', desc: 'Cheveux au vent : plus léger, mais l’air accroche davantage. Sur la route, toujours un casque !', cda: 0.003, kg: -0.27, level: 1, shape: null },
];

export function helmetOf(id: string): HelmetModel {
  return HELMETS.find((m) => m.id === id) ?? HELMETS[0];
}

/** Forme à construire (null = sans casque). Un identifiant inconnu donne le casque classique. */
export function helmetShape(id: string): HelmetShape | null {
  return helmetOf(id).shape;
}

/** Lunettes possibles avec ce casque (pas sous une visière). */
export const helmetAllowsGlasses = (id: string): boolean => !helmetOf(id).shape?.visor;

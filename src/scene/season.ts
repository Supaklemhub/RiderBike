// RiderBike — saisons (0.6.16) : choisies d'après la date (ou dans le menu ☰), elles changent la
// teinte du feuillage, de l'herbe et du sol, la densité des feuilles, la neige en altitude et les
// feuilles mortes. Tout passe par des réglages de matériaux : pas besoin de reconstruire le monde.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type Season = 'printemps' | 'ete' | 'automne' | 'hiver';
export const SEASONS: Season[] = ['printemps', 'ete', 'automne', 'hiver'];
export const SEASON_LABEL: Record<Season, string> = { printemps: 'Printemps', ete: 'Été', automne: 'Automne', hiver: 'Hiver' };

/** Saison météorologique d'une date (hémisphère nord). */
export function seasonOf(date: Date): Season {
  const m = date.getMonth();
  return m >= 2 && m <= 4 ? 'printemps' : m >= 5 && m <= 7 ? 'ete' : m >= 8 && m <= 10 ? 'automne' : 'hiver';
}

export interface SeasonLook {
  /** Teinte multipliée au feuillage des feuillus (r, g, b). */
  leaf: [number, number, number];
  /** Seuil de transparence des feuilles : plus haut, couronnes plus clairsemées. */
  leafCut: number;
  /** Teinte de l'herbe des touffes et du sol. */
  grass: [number, number, number];
  ground: [number, number, number];
  /** Altitude réelle (m) de la limite de la neige (Infinity : pas de neige). */
  snow: number;
  /** Feuilles mortes au sol (0–1), fleurs dans l'herbe (0–1). */
  litter: number;
  bloom: number;
}

export const SEASON_LOOK: Record<Season, SeasonLook> = {
  printemps: { leaf: [1.05, 1.12, 0.9], leafCut: 0.45, grass: [1.0, 1.1, 0.85], ground: [0.98, 1.06, 0.9], snow: 2200, litter: 0, bloom: 1 },
  ete: { leaf: [1, 1, 1], leafCut: 0.45, grass: [1.06, 1.0, 0.86], ground: [1.04, 1.0, 0.88], snow: Infinity, litter: 0, bloom: 0.4 },
  automne: { leaf: [2.5, 0.95, 0.28], leafCut: 0.52, grass: [1.08, 0.94, 0.72], ground: [1.06, 0.95, 0.78], snow: 2600, litter: 0.7, bloom: 0 },
  hiver: { leaf: [0.95, 0.78, 0.6], leafCut: 0.5, grass: [0.92, 0.9, 0.86], ground: [0.88, 0.88, 0.86], snow: 1150, litter: 0.35, bloom: 0 },
};

const KEY = 'riderbike.saison';

/** Choix enregistré (`null` : d'après la date). */
export function savedSeason(): Season | null {
  const v = localStorage.getItem(KEY);
  return SEASONS.includes(v as Season) ? (v as Season) : null;
}

export function saveSeason(s: Season | null): void {
  if (s) localStorage.setItem(KEY, s);
  else localStorage.removeItem(KEY);
}

/** Saison à afficher : celle choisie, sinon celle du jour. */
export function currentSeason(now = new Date()): Season {
  return savedSeason() ?? seasonOf(now);
}

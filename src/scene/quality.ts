// RiderBike — niveaux de qualité graphique.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type QualityName = 'basse' | 'moyenne' | 'haute' | 'ultra';

export interface Quality {
  name: QualityName;
  trees: number;
  shadows: number; // taille de la carte d'ombres, 0 = sans ombres
  antialias: boolean;
  maxPixelRatio: number;
  terrainSegments: number;
  viewDistance: number;
  /** Touffes d'herbe et de fleurs au bord de la route. */
  grass: number;
  /** Multiplie les distances d'affichage du détail (arbres, voitures, rochers, rues, public). */
  detail: number;
}

export const QUALITIES: Record<QualityName, Quality> = {
  basse: { name: 'basse', trees: 1500, shadows: 0, antialias: false, maxPixelRatio: 1, terrainSegments: 128, viewDistance: 900, grass: 0, detail: 1 },
  moyenne: { name: 'moyenne', trees: 3500, shadows: 2048, antialias: false, maxPixelRatio: 1.5, terrainSegments: 192, viewDistance: 1400, grass: 16000, detail: 1 },
  haute: { name: 'haute', trees: 7000, shadows: 2048, antialias: true, maxPixelRatio: 2, terrainSegments: 256, viewDistance: 2000, grass: 32000, detail: 1 },
  // 0.23.0 : ordinateur seulement (jamais proposée sur un écran tactile principal, jamais choisie seule).
  ultra: { name: 'ultra', trees: 12000, shadows: 4096, antialias: true, maxPixelRatio: 2, terrainSegments: 320, viewDistance: 3200, grass: 64000, detail: 1.7 },
};

const KEY = 'riderbike.quality';

/** Haute ou mieux. */
export function isHigh(q: Quality): boolean {
  return q.name === 'haute' || q.name === 'ultra';
}

/** Ultra proposée seulement avec une souris ou un pavé tactile comme pointeur principal (PC). */
export function ultraAllowed(): boolean {
  return typeof matchMedia !== 'function' || matchMedia('(pointer: fine)').matches;
}

export function savedQuality(): QualityName | null {
  const q = localStorage.getItem(KEY);
  // Une sauvegarde importée d'un PC ne doit pas mettre l'iPad en ultra.
  if (q === 'ultra') return ultraAllowed() ? q : 'haute';
  return q === 'basse' || q === 'moyenne' || q === 'haute' ? q : null;
}

export function saveQuality(q: QualityName): void {
  localStorage.setItem(KEY, q);
}

/** Retour à la qualité automatique (mesurée au premier lancement du monde 3D). */
export function clearQuality(): void {
  localStorage.removeItem(KEY);
}

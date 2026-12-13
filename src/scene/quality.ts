// RiderBike — niveaux de qualité graphique.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type QualityName = 'basse' | 'moyenne' | 'haute';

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
}

export const QUALITIES: Record<QualityName, Quality> = {
  basse: { name: 'basse', trees: 1500, shadows: 0, antialias: false, maxPixelRatio: 1, terrainSegments: 128, viewDistance: 900, grass: 0 },
  moyenne: { name: 'moyenne', trees: 3500, shadows: 2048, antialias: false, maxPixelRatio: 1.5, terrainSegments: 192, viewDistance: 1400, grass: 16000 },
  haute: { name: 'haute', trees: 7000, shadows: 2048, antialias: true, maxPixelRatio: 2, terrainSegments: 256, viewDistance: 2000, grass: 32000 },
};

const KEY = 'riderbike.quality';

export function savedQuality(): QualityName | null {
  const q = localStorage.getItem(KEY);
  return q === 'basse' || q === 'moyenne' || q === 'haute' ? q : null;
}

export function saveQuality(q: QualityName): void {
  localStorage.setItem(KEY, q);
}

/** Retour à la qualité automatique (mesurée au premier lancement du monde 3D). */
export function clearQuality(): void {
  localStorage.removeItem(KEY);
}

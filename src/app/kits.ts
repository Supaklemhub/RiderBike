// RiderBike — catalogue de tenues prédéfinies (0.8.7) pour la page « Mon cycliste ».
// Ergonomie inspirée de captures Rouvy montrées par l'utilisateur (cartes, pastilles de coloris) ;
// noms, dessins et couleurs sont propres à RiderBike. Fonctions pures, testées dans tests/kits.test.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { JerseyPattern } from './profile';

/** Ordre des motifs = numéro `uPat` du shader du maillot (avatar.ts). */
export const PATTERN_IDS: JerseyPattern[] = ['uni', 'bande', 'rayures', 'epaules', 'cotes', 'degrade', 'pois', 'echarpe', 'chevrons', 'damier', 'manches'];

export type KitFamily = 'sobre' | 'equipe' | 'retro' | 'montagne' | 'fluo';

export const FAMILIES: [KitFamily | 'toutes', string][] = [
  ['toutes', 'Toutes'],
  ['sobre', 'Sobres'],
  ['equipe', 'Équipes'],
  ['retro', 'Rétro'],
  ['montagne', 'Montagne'],
  ['fluo', 'Fluo'],
];

export interface Colorway {
  name: string;
  /** Couleur principale, couleur du motif, cuissard. */
  c1: string;
  c2: string;
  bib: string;
}

export interface Kit {
  id: string;
  name: string;
  family: KitFamily;
  desc: string;
  pattern: JerseyPattern;
  ways: Colorway[];
}

const NOIR = '#141518';
const MARINE = '#16223d';
const ANTHRA = '#3a3d44';
const BLANC = '#f2f2f2';

export const KITS: Kit[] = [
  {
    id: 'essentiel', name: 'Essentiel', family: 'sobre', pattern: 'uni',
    desc: 'Un maillot uni, sans fioritures, qui va avec tout.',
    ways: [
      { name: 'Nuit', c1: '#16171b', c2: BLANC, bib: NOIR },
      { name: 'Marine', c1: '#0f2a52', c2: BLANC, bib: MARINE },
      { name: 'Craie', c1: '#ecebe6', c2: NOIR, bib: NOIR },
      { name: 'Brique', c1: '#9c3b26', c2: BLANC, bib: NOIR },
      { name: 'Sauge', c1: '#7f9a83', c2: BLANC, bib: ANTHRA },
    ],
  },
  {
    id: 'cote', name: 'Profil', family: 'sobre', pattern: 'cotes',
    desc: 'Panneaux latéraux contrastés qui affinent la silhouette.',
    ways: [
      { name: 'Ardoise', c1: '#2b2e35', c2: '#9fdcb0', bib: NOIR },
      { name: 'Glacier', c1: '#e9eef2', c2: '#1d4fa3', bib: MARINE },
      { name: 'Corail', c1: '#16171b', c2: '#ff7a59', bib: NOIR },
      { name: 'Olive', c1: '#4b5a33', c2: '#e8dcb5', bib: ANTHRA },
    ],
  },
  {
    id: 'bandeau', name: 'Bandeau', family: 'sobre', pattern: 'bande',
    desc: 'Une bande franche sur la poitrine, lisible de loin dans le peloton.',
    ways: [
      { name: 'Classique', c1: BLANC, c2: '#1d4fa3', bib: NOIR },
      { name: 'Pêche', c1: '#16171b', c2: '#ffa477', bib: NOIR },
      { name: 'Beurre', c1: '#16223d', c2: '#f3d37a', bib: MARINE },
      { name: 'Tricolore', c1: '#1d4fa3', c2: BLANC, bib: MARINE },
    ],
  },
  {
    id: 'echarpe', name: 'Écharpe', family: 'equipe', pattern: 'echarpe',
    desc: 'Diagonale de l’épaule à la hanche : l’allure d’une équipe pro.',
    ways: [
      { name: 'Or', c1: '#16171b', c2: '#f0b429', bib: NOIR },
      { name: 'Turquoise', c1: '#16171b', c2: '#2bb3a3', bib: NOIR },
      { name: 'Rouge', c1: BLANC, c2: '#c8102e', bib: NOIR },
      { name: 'Océan', c1: '#0f2a52', c2: '#5ec8f2', bib: MARINE },
      { name: 'Forêt', c1: '#1f5a3a', c2: BLANC, bib: NOIR },
    ],
  },
  {
    id: 'chevrons', name: 'Chevrons', family: 'equipe', pattern: 'chevrons',
    desc: 'Deux V emboîtés sur le buste, dynamiques même à l’arrêt.',
    ways: [
      { name: 'Volt', c1: '#1b1d22', c2: '#c6f03a', bib: NOIR },
      { name: 'Azur', c1: BLANC, c2: '#1d6fd6', bib: MARINE },
      { name: 'Grenat', c1: '#5a1020', c2: '#f3d37a', bib: NOIR },
      { name: 'Menthe', c1: '#0f2a52', c2: '#9fdcb0', bib: MARINE },
    ],
  },
  {
    id: 'manches', name: 'Trois traits', family: 'equipe', pattern: 'manches',
    desc: 'Buste uni et rayures sur les manches, sobre mais sportif.',
    ways: [
      { name: 'Ambre', c1: '#16171b', c2: '#f0a020', bib: NOIR },
      { name: 'Neige', c1: BLANC, c2: '#16171b', bib: NOIR },
      { name: 'Cobalt', c1: '#1a3f8f', c2: BLANC, bib: MARINE },
      { name: 'Framboise', c1: '#2b2e35', c2: '#e0457b', bib: NOIR },
    ],
  },
  {
    id: 'damier', name: 'Damier', family: 'retro', pattern: 'damier',
    desc: 'Une ceinture à damier sur la poitrine, clin d’œil aux maillots d’autrefois.',
    ways: [
      { name: 'Encre', c1: BLANC, c2: '#16171b', bib: NOIR },
      { name: 'Rubis', c1: '#f4efe4', c2: '#b3121b', bib: NOIR },
      { name: 'Prairie', c1: '#f4efe4', c2: '#2f6b3a', bib: NOIR },
      { name: 'Nuit', c1: '#16223d', c2: '#f3d37a', bib: MARINE },
    ],
  },
  {
    id: 'rayures', name: 'Années 70', family: 'retro', pattern: 'rayures',
    desc: 'Larges rayures horizontales, comme sur les photos sépia.',
    ways: [
      { name: 'Marinière', c1: BLANC, c2: '#1d3f8f', bib: MARINE },
      { name: 'Bonbon', c1: BLANC, c2: '#d6304a', bib: NOIR },
      { name: 'Moutarde', c1: '#c99a2e', c2: '#3a2a1a', bib: NOIR },
      { name: 'Pistache', c1: '#f4efe4', c2: '#6c9a3a', bib: ANTHRA },
    ],
  },
  {
    id: 'epaules', name: 'Épaulettes', family: 'retro', pattern: 'epaules',
    desc: 'Épaules et manches de couleur, la coupe des maillots de laine.',
    ways: [
      { name: 'Café', c1: '#e8dcc0', c2: '#5a3a26', bib: NOIR },
      { name: 'Ciel', c1: '#8fc3e8', c2: BLANC, bib: MARINE },
      { name: 'Bordeaux', c1: '#6b1a2a', c2: '#e8dcc0', bib: NOIR },
      { name: 'Noir et or', c1: '#16171b', c2: '#d8b04a', bib: NOIR },
    ],
  },
  {
    id: 'sommet', name: 'Sommet', family: 'montagne', pattern: 'pois',
    desc: 'Les pois du grimpeur, pour les jours de cols.',
    ways: [
      { name: 'Rouge', c1: '#f6f6f2', c2: '#d4202a', bib: NOIR },
      { name: 'Bleu', c1: '#f6f6f2', c2: '#1d4fa3', bib: MARINE },
      { name: 'Nocturne', c1: '#16171b', c2: '#ffa477', bib: NOIR },
      { name: 'Lagon', c1: '#e8f4f2', c2: '#1a9e8c', bib: ANTHRA },
    ],
  },
  {
    id: 'crepuscule', name: 'Crépuscule', family: 'montagne', pattern: 'degrade',
    desc: 'Dégradé du bas vers les épaules, comme un ciel de fin d’étape.',
    ways: [
      { name: 'Couchant', c1: '#f08a3c', c2: '#4a2a7a', bib: NOIR },
      { name: 'Aube', c1: '#f6c8a8', c2: '#3a6fb0', bib: MARINE },
      { name: 'Glacier', c1: '#d8f0f0', c2: '#1a5a8a', bib: MARINE },
      { name: 'Braise', c1: '#f3d37a', c2: '#b3121b', bib: NOIR },
    ],
  },
  {
    id: 'fluo', name: 'Fluo', family: 'fluo', pattern: 'cotes',
    desc: 'Haute visibilité pour les sorties à l’aube et sous la pluie.',
    ways: [
      { name: 'Citron', c1: '#d7ff2e', c2: '#16171b', bib: NOIR },
      { name: 'Orange', c1: '#ff6a1f', c2: '#16171b', bib: NOIR },
      { name: 'Rose', c1: '#ff3d8b', c2: '#16171b', bib: NOIR },
      { name: 'Vert', c1: '#2bff88', c2: '#16171b', bib: NOIR },
    ],
  },
  {
    id: 'eclair', name: 'Éclair', family: 'fluo', pattern: 'echarpe',
    desc: 'Écharpe fluo sur fond sombre : on ne voit que vous.',
    ways: [
      { name: 'Citron', c1: '#16171b', c2: '#d7ff2e', bib: NOIR },
      { name: 'Rose', c1: '#1b1d22', c2: '#ff3d8b', bib: NOIR },
      { name: 'Orange', c1: '#22252b', c2: '#ff6a1f', bib: NOIR },
    ],
  },
];

/** Tenue et coloris correspondant à l'apparence actuelle (null : tenue sur mesure). */
export function matchKit(p: { jerseyPattern: string; jerseyColor: string; jerseyColor2: string; bibColor: string }): { kit: Kit; way: number } | null {
  const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  for (const kit of KITS) {
    if (kit.pattern !== p.jerseyPattern) continue;
    const way = kit.ways.findIndex((w) => eq(w.c1, p.jerseyColor) && eq(w.bib, p.bibColor) && (kit.pattern === 'uni' || eq(w.c2, p.jerseyColor2)));
    if (way >= 0) return { kit, way };
  }
  return null;
}

/** Champs du profil pour porter une tenue. */
export function wear(kit: Kit, way: number): { jerseyPattern: JerseyPattern; jerseyColor: string; jerseyColor2: string; bibColor: string } {
  const w = kit.ways[Math.max(0, Math.min(kit.ways.length - 1, way))];
  return { jerseyPattern: kit.pattern, jerseyColor: w.c1, jerseyColor2: w.c2, bibColor: w.bib };
}

const sm = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const step = (e: number, x: number, w = 0.004) => sm(e - w, e + w, x);

/**
 * Part de la 2e couleur (0–1) au point du maillot : t = hauteur (0 bas, 1 col), z = x / demi-largeur
 * du buste (signé ; |z| > 1 = manches). Même dessin que `jerseyShader` (avatar.ts), pour les
 * vignettes du catalogue.
 */
export function patternMask(p: JerseyPattern, t: number, z: number): number {
  const ax = Math.abs(z);
  switch (p) {
    case 'bande': return (1 - step(1.05, ax)) * (step(0.5, t) - step(0.66, t));
    case 'rayures': return Math.floor(t * 10) % 2;
    case 'epaules': return Math.max(step(0.74, t), step(1.05, ax));
    case 'cotes': return step(0.62, ax);
    case 'degrade': return Math.min(1, Math.max(0, (t - 0.15) / 0.75));
    case 'pois': {
      const qx = z * 3.4 + Math.floor(t * 9) * 0.5;
      const qy = t * 9;
      const dx = qx - Math.floor(qx) - 0.5;
      const dy = qy - Math.floor(qy) - 0.5;
      return Math.hypot(dx, dy) < 0.27 ? 1 : 0;
    }
    case 'echarpe': {
      const s = t + z * 0.42;
      return ax < 1.05 ? step(0.5, s) - step(0.76, s) : 0;
    }
    case 'chevrons': {
      const s = t - Math.min(ax, 1.05) * 0.28;
      return step(0.36, s) - step(0.46, s) + step(0.53, s) - step(0.6, s);
    }
    case 'damier': {
      const band = step(0.46, t) - step(0.7, t);
      const u = Math.floor(z * 6 + 12);
      const v = Math.floor(t * 18);
      return ax < 1.05 ? band * ((u + v) % 2) : 0;
    }
    case 'manches': {
      if (ax < 1.08) return 0;
      const f = (ax - 1.08) * 5;
      const fr = f - Math.floor(f);
      return f < 3 && fr > 0.45 && fr < 0.8 ? 1 : 0;
    }
    default: return 0;
  }
}

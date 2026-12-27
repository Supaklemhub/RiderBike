// RiderBike — profil du cycliste (un seul profil), stocké sur l'appareil.
// SPDX-License-Identifier: AGPL-3.0-or-later


import type { HelmetId } from './helmets';
export interface Profile {
  weightKg: number;
  ftp: number;
  hrMax: number;
  /** Plafond cardiaque des séances « FC » (bpm) ; absent ou 0 : 70 % de la FC max. */
  hrCap?: number;
  /** Annonces vocales pendant les séances. */
  voice: boolean;
  /** Coach vocal (0.7.7) : cadence, encouragements, félicitations, bilan. Suit `voice`. */
  coach: boolean;
  /** Conseils du coach pour boire (0.13.6) ; absent = oui. */
  hydration?: boolean;
  /** Difficulté du home trainer en sortie libre (0–1, comme Zwift). */
  difficulty: number;
  /** Cycliste du monde 3D : casque (ou aucun), couleurs du casque et du maillot. */
  helmet: HelmetId;
  helmetColor: string;
  /** Casque bicolore (0.8.25) : motif et 2e couleur. */
  helmetPattern: HelmetPattern;
  helmetColor2: string;
  jerseyColor: string;
  /** Page « Mon cycliste » (0.5.5) : motif et 2e couleur du maillot, cuissard, peau, cheveux, lunettes, vélo. */
  jerseyPattern: JerseyPattern;
  jerseyColor2: string;
  bibColor: string;
  skin: string;
  hair: string;
  glasses: boolean;
  /** Coupe de la tenue (0.8.29) : compte dans le CdA (`CUT_CDA` de garage.ts). */
  kitCut: KitCut;
  /** Modèle de lunettes (0.7.0) : écran enveloppant, cerclées, masque. */
  glassesModel: 'ecran' | 'cerclees' | 'masque';
  /** Teinte des verres (0.7.0). */
  lensColor: string;
  /** Accessoires (0.8.31). */
  gloveColor: string;
  gloveStyle: 'mitaines' | 'longs';
  sockColor: string;
  sockHeight: 'courtes' | 'moyennes' | 'hautes';
  shoeColor: string;
  shoeAccent: string;
  /** Couleur de la selle et rappel des gants (0.20.0) ; absents = noir, sans rappel. */
  saddleColor?: string;
  gloveAccent?: string;
  frameColor: string;
  frameAccent: string;
  /** Vélo du monde 3D (masse et CdA, 0.6.14). */
  bike: BikeType;
}

/** Coupe de la tenue : club (ample), course (ajustée), aéro (tissus texturés), combinaison. */
export type KitCut = 'club' | 'course' | 'aero' | 'combi';

/** Motifs du casque : uni, bord, dessus, arrière, flancs. */
export type HelmetPattern = 'uni' | 'bord' | 'dessus' | 'arriere' | 'flancs';
export type JerseyPattern = 'uni' | 'bande' | 'rayures' | 'epaules' | 'cotes' | 'degrade' | 'pois' | 'echarpe' | 'chevrons' | 'damier' | 'manches';

import type { BikeType } from './physics';

const KEY = 'riderbike.profile';
const DEFAULT: Profile = { weightKg: 75, ftp: 200, hrMax: 180, voice: true, coach: true, difficulty: 0.5, helmet: 'route', helmetColor: '#f2f2f2', helmetPattern: 'uni', helmetColor2: '#16171b', jerseyColor: '#1d4fa3', jerseyPattern: 'uni', jerseyColor2: '#f2f2f2', bibColor: '#141518', skin: '#8f5b3f', hair: '#4a3424', glasses: true, kitCut: 'course', glassesModel: 'ecran', lensColor: '#4a6f96', gloveColor: '#141414', gloveStyle: 'mitaines', sockColor: '#f2f2f2', sockHeight: 'moyennes', shoeColor: '#f4f4f2', shoeAccent: '#2a2f36', frameColor: '#1a1c21', frameAccent: '#d33a26', bike: 'route' };

export function loadProfile(): Profile {
  try {
    return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Profile>) };
  } catch {
    return { ...DEFAULT };
  }
}

export function saveProfile(p: Profile): void {
  localStorage.setItem(KEY, JSON.stringify(p));
}

export const profile: Profile = loadProfile();

export function updateProfile(changes: Partial<Profile>): void {
  Object.assign(profile, changes);
  saveProfile(profile);
}

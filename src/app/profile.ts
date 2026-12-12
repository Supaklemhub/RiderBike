// RiderBike — profil du cycliste (un seul profil), stocké sur l'appareil.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface Profile {
  weightKg: number;
  ftp: number;
  hrMax: number;
  /** Annonces vocales pendant les séances. */
  voice: boolean;
  /** Difficulté du home trainer en sortie libre (0–1, comme Zwift). */
  difficulty: number;
  /** Cycliste du monde 3D : casque (ou aucun), couleurs du casque et du maillot. */
  helmet: 'route' | 'aero' | 'aucun';
  helmetColor: string;
  jerseyColor: string;
}

const KEY = 'riderbike.profile';
const DEFAULT: Profile = { weightKg: 75, ftp: 200, hrMax: 180, voice: true, difficulty: 0.5, helmet: 'route', helmetColor: '#f2f2f2', jerseyColor: '#1d4fa3' };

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

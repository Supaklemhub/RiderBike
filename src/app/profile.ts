// RiderBike — profil du cycliste (un seul profil), stocké sur l'appareil.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface Profile {
  weightKg: number;
  ftp: number;
  hrMax: number;
  /** Annonces vocales pendant les séances. */
  voice: boolean;
}

const KEY = 'riderbike.profile';
const DEFAULT: Profile = { weightKg: 75, ftp: 200, hrMax: 180, voice: true };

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

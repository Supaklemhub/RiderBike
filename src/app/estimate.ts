// RiderBike — durée estimée d'un parcours (filtres de la page Parcours).
// Profil simplifié : la moitié de la distance en montée à la pente moyenne qui donne le dénivelé,
// l'autre moitié en descente (vitesse plafonnée), à une allure d'endurance (70 % de la FTP).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { speedFromPower } from '../sim/simulator';

export function estimateMinutes(km: number, dplusM: number, ftp: number, massKg: number): number {
  const L = km * 1000;
  if (L <= 0) return 0;
  const p = Math.max(80, ftp * 0.7);
  const g = Math.min(15, (dplusM / (L / 2)) * 100);
  const up = speedFromPower(p, g, massKg) / 3.6;
  const down = Math.min(55, speedFromPower(p, -g, massKg)) / 3.6;
  return (L / 2 / up + L / 2 / down) / 60;
}

/** « 25 min », « 1 h 40 ». Arrondi à 5 min. */
export function formatMinutes(min: number): string {
  const m = Math.max(5, Math.round(min / 5) * 5);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`;
}

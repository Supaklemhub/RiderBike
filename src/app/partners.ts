// RiderBike — partenaires virtuels choisis avant de rouler (nombre, allure en % de FTP).
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PartnerSetup } from '../scene/bots';

const KEY = 'riderbike.partenaires';

/** Allures proposées (part de la FTP). */
export const PACES: { share: number; label: string }[] = [
  { share: 0.6, label: 'Tranquille · 60 % FTP' },
  { share: 0.7, label: 'Endurance · 70 % FTP' },
  { share: 0.8, label: 'Soutenu · 80 % FTP' },
  { share: 0.9, label: 'Tempo · 90 % FTP' },
  { share: 1.0, label: 'Seuil · 100 % FTP' },
];

export function loadPartners(): PartnerSetup {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PartnerSetup>;
    return { count: Math.max(0, Math.min(3, v.count ?? 0)), pace: v.pace ?? 0.7 };
  } catch {
    return { count: 0, pace: 0.7 };
  }
}

export function savePartners(p: PartnerSetup): void {
  localStorage.setItem(KEY, JSON.stringify(p));
}

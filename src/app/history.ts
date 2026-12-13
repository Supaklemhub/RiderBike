// RiderBike — totaux de l'historique (semaine, mois), fonctions pures et testées.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface RideBrief {
  startedAt: number;
  durationS: number;
  distanceM: number;
  tss?: number;
  ascentM?: number;
  kJ?: number;
}

export interface Totals {
  rides: number;
  durationS: number;
  distanceM: number;
  tss: number;
  ascentM: number;
  kJ: number;
}

/** Lundi 0 h (heure locale) de la semaine de `t`. */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** 1er du mois 0 h (heure locale). */
export function monthStart(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

/** Totaux des sorties commencées dans [from ; to[. */
export function totals(rides: RideBrief[], from: number, to = Infinity): Totals {
  const r: Totals = { rides: 0, durationS: 0, distanceM: 0, tss: 0, ascentM: 0, kJ: 0 };
  for (const x of rides) {
    if (x.startedAt < from || x.startedAt >= to) continue;
    r.rides++;
    r.durationS += x.durationS;
    r.distanceM += x.distanceM;
    r.tss += x.tss ?? 0;
    r.ascentM += x.ascentM ?? 0;
    r.kJ += x.kJ ?? 0;
  }
  return r;
}

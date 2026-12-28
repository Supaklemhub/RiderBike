// RiderBike — les 8 chiffres en bas à gauche de l'écran de sortie, au choix (0.23.19).
// SPDX-License-Identifier: AGPL-3.0-or-later

export const KPIS = {
  hr: { label: 'Fréquence cardiaque', icon: 'heart', unit: 'bpm' },
  cad: { label: 'Cadence', icon: 'cadence', unit: 'tr/min' },
  speed: { label: 'Vitesse', icon: 'speed', unit: 'km/h' },
  vavg: { label: 'Vitesse moyenne', icon: 'speed', unit: 'km/h moy.' },
  vmax: { label: 'Vitesse maximale', icon: 'peak', unit: 'km/h max' },
  ftp: { label: '% de la FTP', icon: 'bolt', unit: '% FTP' },
  wkg: { label: 'Watts par kilo', icon: 'scale', unit: 'W/kg' },
  dist: { label: 'Distance parcourue', icon: 'route', unit: 'km' },
  left: { label: 'Kilomètres restants', icon: 'route', unit: 'km restants' },
  climb: { label: 'Dénivelé monté', icon: 'climb', unit: 'm D+' },
  climbLeft: { label: 'Dénivelé restant', icon: 'climb', unit: 'm à monter' },
  kj: { label: 'Travail fourni', icon: 'bolt', unit: 'kJ' },
  kcal: { label: 'Calories dépensées', icon: 'bolt', unit: 'kcal' },
} as const;

export type KpiId = keyof typeof KPIS;

export const DEFAULT_KPIS: KpiId[] = ['hr', 'cad', 'speed', 'vavg', 'ftp', 'kcal', 'dist', 'left'];

const KEY = 'riderbike.chiffres';

/** Choix enregistré, complété par défaut (huit cases, identifiants connus). */
export function parseKpis(raw: string | null): KpiId[] {
  let list: unknown[] = [];
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    if (Array.isArray(v)) list = v;
  } catch {
    /* valeur illisible : défaut */
  }
  return DEFAULT_KPIS.map((d, i) => (typeof list[i] === 'string' && Object.hasOwn(KPIS, list[i] as string) ? (list[i] as KpiId) : d));
}

export const loadKpis = (): KpiId[] => parseKpis(localStorage.getItem(KEY));

export function saveKpi(slot: number, id: KpiId): void {
  const list = loadKpis();
  list[slot] = id;
  localStorage.setItem(KEY, JSON.stringify(list));
}

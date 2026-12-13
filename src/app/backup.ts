// RiderBike — fichier de sauvegarde (export / import) : profil, réglages et sorties.
// La clé API Intervals.icu n'y va jamais (elle reste sur l'appareil), ni les capteurs mémorisés
// (propres à chaque appareil).
// SPDX-License-Identifier: AGPL-3.0-or-later

export const BACKUP_FORMAT = 1;

export interface Backup {
  app: 'RiderBike';
  format: number;
  version: string;
  savedAt: string;
  /** Entrées `riderbike.*` du stockage local (texte brut). */
  local: Record<string, string>;
  /** Sorties enregistrées (objets du magasin `rides`). */
  rides: { id: string; startedAt: number }[];
}

const INTERVALS = 'riderbike.intervals';

/** Garde ce qui doit partir dans le fichier (pur). */
export function exportableLocal(entries: [string, string][]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (!k.startsWith('riderbike.') || k.startsWith('riderbike.ble.')) continue;
    if (k === INTERVALS) {
      // Seul l'identifiant athlète est gardé.
      try {
        const o = JSON.parse(v) as { athleteId?: string };
        out[k] = JSON.stringify({ athleteId: o.athleteId ?? '0' });
      } catch {
        /* illisible : ignoré */
      }
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function makeBackup(entries: [string, string][], rides: { id: string; startedAt: number }[], version: string, now: Date): Backup {
  return { app: 'RiderBike', format: BACKUP_FORMAT, version, savedAt: now.toISOString(), local: exportableLocal(entries), rides };
}

/** Lit un fichier de sauvegarde ; lève une erreur en français s'il n'est pas valable. */
export function parseBackup(text: string): Backup {
  let o: Partial<Backup>;
  try {
    o = JSON.parse(text) as Partial<Backup>;
  } catch {
    throw new Error('ce fichier n’est pas une sauvegarde RiderBike (JSON illisible)');
  }
  if (!o || o.app !== 'RiderBike' || typeof o.local !== 'object' || !Array.isArray(o.rides)) throw new Error('ce fichier n’est pas une sauvegarde RiderBike');
  if ((o.format ?? 0) > BACKUP_FORMAT) throw new Error('sauvegarde faite par une version plus récente de RiderBike : mettez l’appli à jour');
  const rides = o.rides.filter((r) => r && typeof r.id === 'string' && typeof r.startedAt === 'number');
  return { app: 'RiderBike', format: o.format ?? 1, version: o.version ?? '?', savedAt: o.savedAt ?? '', local: o.local ?? {}, rides };
}

/** Valeur à écrire pour une entrée importée : la clé Intervals.icu de l'appareil est conservée (pur). */
export function mergedLocal(key: string, imported: string, existing: string | null): string | undefined {
  if (!key.startsWith('riderbike.') || key.startsWith('riderbike.ble.')) return undefined;
  if (key !== INTERVALS) return imported;
  let apiKey = '';
  try {
    apiKey = (JSON.parse(existing ?? '{}') as { apiKey?: string }).apiKey ?? '';
  } catch {
    /* rien */
  }
  try {
    const o = JSON.parse(imported) as { athleteId?: string };
    return JSON.stringify({ apiKey, athleteId: o.athleteId ?? '0' });
  } catch {
    return undefined;
  }
}

// RiderBike — sortie terminée : fichier .fit, résumé, envoi vers Intervals.icu
// (où Cycling Coach la récupère, comme une sortie Rouvy).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';
import { loadIntervals, uploadActivity } from '../net/intervals';
import { idbPut } from '../platform/storage';
import { encodeFit, rideStats, type FitPoint, type RideStats } from './fit';
import { profile } from './profile';
import type { RideRecord } from './ride';

/** Points du fichier ; les sorties d'avant la 0.4.15 n'ont ni distance ni altitude : distance intégrée. */
export function fitPoints(rec: RideRecord): FitPoint[] {
  let d = 0;
  return rec.samples.map((s, i) => {
    if (s.d !== undefined) d = s.d;
    else if (i > 0) d += (s.v / 3.6) * Math.max(1, s.t - rec.samples[i - 1].t);
    return { t: s.t, p: s.p, c: s.c, hr: s.hr, v: s.v, d, alt: s.alt ?? 200 };
  });
}

export function recordStats(rec: RideRecord): RideStats {
  return rideStats(fitPoints(rec), profile.ftp);
}

export function recordFit(rec: RideRecord): Uint8Array {
  return encodeFit({ startedAt: rec.startedAt, points: fitPoints(rec), tzOffsetMin: new Date(rec.startedAt).getTimezoneOffset() });
}

function activityName(rec: RideRecord): string {
  const d = new Date(rec.startedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `RiderBike - ${rec.name}${rec.courseName && rec.courseName !== rec.name ? ` - ${rec.courseName}` : ''} - ${date}`;
}

export function intervalsReady(): boolean {
  return !!loadIntervals().apiKey;
}

/** Envoie la sortie sur Intervals.icu et note l'envoi dans l'historique. */
export async function sendToIntervals(rec: RideRecord): Promise<string> {
  const id = await uploadActivity(recordFit(rec), activityName(rec), `riderbike-${rec.id}`);
  rec.intervalsId = id;
  await idbPut('rides', rec.id, rec);
  return id;
}

/** Fichier .fit à enregistrer ou partager (feuille de partage sur iPad, téléchargement sinon). */
export async function shareFit(rec: RideRecord): Promise<void> {
  const name = `${activityName(rec).replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_')}.fit`;
  const file = new File([recordFit(rec) as BlobPart], name, { type: 'application/octet-stream' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      log(`Partage du .fit impossible (${(e as Error).message}), téléchargement`);
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

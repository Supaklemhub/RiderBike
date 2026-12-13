// RiderBike — lecture du calendrier Intervals.icu (séances déposées par Cycling Coach).
// La clé API reste sur l'appareil (stockage local) : jamais dans le dépôt ni dans le journal.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';
import type { Workout } from '../workout/model';
import { parseIntervalsText } from '../workout/intervals-text';
import { parseZwo } from '../workout/zwo';

const BASE = 'https://intervals.icu/api/v1';
const KEY = 'riderbike.intervals';

export interface IntervalsSettings {
  apiKey: string;
  athleteId: string;
}

export function loadIntervals(): IntervalsSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<IntervalsSettings>;
    return { apiKey: v.apiKey ?? '', athleteId: v.athleteId || '0' };
  } catch {
    return { apiKey: '', athleteId: '0' };
  }
}

export function saveIntervals(s: IntervalsSettings): void {
  localStorage.setItem(KEY, JSON.stringify({ apiKey: s.apiKey.trim(), athleteId: s.athleteId.trim() || '0' }));
}

export interface PlannedWorkout {
  id: string;
  date: string;
  name: string;
  description: string;
  durationS: number;
  load?: number;
}

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function call(path: string, s = loadIntervals()): Promise<Response> {
  if (!s.apiKey) throw new Error('Clé API Intervals.icu absente (Réglages)');
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { headers: { Authorization: `Basic ${btoa(`API_KEY:${s.apiKey}`)}` } });
  } catch (e) {
    // Une erreur réseau sans réponse : pas de réseau, ou appel refusé depuis une page web (CORS).
    throw new Error(`Intervals.icu injoignable (${(e as Error).message || 'erreur réseau'}) : pas de réseau, ou appel refusé depuis une page web`);
  }
  if (res.status === 401 || res.status === 403) throw new Error('Intervals.icu refuse la clé API (vérifiez-la dans Réglages)');
  if (!res.ok) throw new Error(`Intervals.icu : erreur ${res.status}`);
  return res;
}

/** Vérifie la clé ; renvoie la FTP vélo trouvée (sans rien journaliser de personnel). */
export async function testIntervals(s: IntervalsSettings): Promise<{ ftp?: number }> {
  const res = await call(`/athlete/${encodeURIComponent(s.athleteId || '0')}`, s);
  const a = (await res.json()) as { sportSettings?: { types?: string[]; ftp?: number }[] };
  const ride = a.sportSettings?.find((x) => x.types?.includes('Ride') || x.types?.includes('VirtualRide'));
  log('Intervals.icu : connexion OK');
  return { ftp: ride?.ftp };
}

/** Séances prévues d'aujourd'hui à dans 6 jours. */
export async function plannedWorkouts(): Promise<PlannedWorkout[]> {
  const s = loadIntervals();
  const today = new Date();
  const end = new Date(today.getTime() + 6 * 86400000);
  const res = await call(`/athlete/${encodeURIComponent(s.athleteId)}/events?oldest=${localDate(today)}&newest=${localDate(end)}&category=WORKOUT`, s);
  const events = (await res.json()) as { id: number | string; category?: string; start_date_local?: string; name?: string; description?: string; moving_time?: number; icu_training_load?: number }[];
  const list = events
    .filter((e) => !e.category || e.category === 'WORKOUT')
    .map((e) => ({
      id: String(e.id),
      date: (e.start_date_local ?? '').slice(0, 10),
      name: e.name ?? 'Séance',
      description: e.description ?? '',
      durationS: e.moving_time ?? 0,
      load: e.icu_training_load,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  log(`Intervals.icu : ${list.length} séance(s) prévue(s) sur 7 jours`);
  return list;
}

/** Récupère la séance : fichier .zwo produit par Intervals.icu, sinon lecture du texte. */
export async function loadPlanned(p: PlannedWorkout): Promise<Workout> {
  const s = loadIntervals();
  try {
    const res = await call(`/athlete/${encodeURIComponent(s.athleteId)}/events/${encodeURIComponent(p.id)}/download.zwo`, s);
    const w = parseZwo(await res.text(), p.name);
    log(`Intervals.icu : séance « ${p.name} » chargée (.zwo, ${w.steps.length} blocs)`);
    return { ...w, name: p.name, source: 'Intervals.icu' };
  } catch (e) {
    log(`Intervals.icu : .zwo indisponible (${(e as Error).message}), lecture du texte`);
  }
  const w = parseIntervalsText(p.description, p.name);
  log(`Intervals.icu : séance « ${p.name} » chargée (texte, ${w.steps.length} blocs)`);
  return { ...w, source: 'Intervals.icu' };
}

/**
 * Envoie une sortie (.fit) sur Intervals.icu ; renvoie l'identifiant de l'activité créée.
 * external_id évite les doublons si la même sortie est renvoyée.
 */
export async function uploadActivity(fit: Uint8Array, name: string, externalId: string): Promise<string> {
  const s = loadIntervals();
  if (!s.apiKey) throw new Error('Clé API Intervals.icu absente (Réglages)');
  const form = new FormData();
  form.append('file', new Blob([fit as BlobPart], { type: 'application/octet-stream' }), `${externalId}.fit`);
  const q = `name=${encodeURIComponent(name)}&external_id=${encodeURIComponent(externalId)}`;
  let res: Response;
  try {
    res = await fetch(`${BASE}/athlete/${encodeURIComponent(s.athleteId)}/activities?${q}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${btoa(`API_KEY:${s.apiKey}`)}` },
      body: form,
    });
  } catch (e) {
    throw new Error(`Intervals.icu injoignable (${(e as Error).message || 'erreur réseau'})`);
  }
  if (res.status === 401 || res.status === 403) throw new Error('Intervals.icu refuse la clé API (vérifiez-la dans Réglages)');
  const text = await res.text();
  if (!res.ok) throw new Error(`Intervals.icu : erreur ${res.status}${text ? ` (${text.slice(0, 120)})` : ''}`);
  let id = '';
  try {
    const j = JSON.parse(text) as { id?: string | number; activities?: { id?: string | number }[] };
    id = String(j.id ?? j.activities?.[0]?.id ?? '');
  } catch {
    /* réponse sans JSON */
  }
  log(`Intervals.icu : sortie envoyée${id ? ` (activité ${id})` : ''}`);
  return id || 'ok';
}

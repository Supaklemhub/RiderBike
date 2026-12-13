// RiderBike — carte « Sauvegarde » (Réglages) : export et import du fichier de sauvegarde.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { makeBackup, mergedLocal, parseBackup } from '../app/backup';
import { allRides, type RideRecord } from '../app/ride';
import { log } from '../ble/log';
import { idbPut } from '../platform/storage';
import { h } from './dom';

let msg = '';

function localEntries(): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k) out.push([k, localStorage.getItem(k) ?? '']);
  }
  return out;
}

async function exportBackup(): Promise<string> {
  const rides = await allRides();
  const b = makeBackup(localEntries(), rides, __APP_VERSION__, new Date());
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const name = `RiderBike-sauvegarde-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
  const file = new File([JSON.stringify(b)], name, { type: 'application/json' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return `Sauvegarde partagée : ${rides.length} sortie${rides.length > 1 ? 's' : ''}.`;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return '';
      log(`Partage de la sauvegarde impossible (${(e as Error).message}), téléchargement`);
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
  return `Sauvegarde téléchargée (${name}) : ${rides.length} sortie${rides.length > 1 ? 's' : ''}.`;
}

async function importBackup(file: File): Promise<string> {
  const b = parseBackup(await file.text());
  let n = 0;
  for (const [k, v] of Object.entries(b.local)) {
    const val = mergedLocal(k, String(v), localStorage.getItem(k));
    if (val !== undefined) {
      localStorage.setItem(k, val);
      n++;
    }
  }
  const known = new Set((await allRides()).map((r) => r.id));
  let added = 0;
  for (const r of b.rides) {
    if (known.has(r.id)) continue;
    await idbPut('rides', r.id, r as RideRecord);
    added++;
  }
  log(`Sauvegarde importée (version ${b.version}, ${b.savedAt}) : ${n} réglages, ${added} sorties ajoutées`);
  return `Importé : réglages et profil, ${added} sortie${added > 1 ? 's' : ''} ajoutée${added > 1 ? 's' : ''} (${b.rides.length - added} déjà présente${b.rides.length - added > 1 ? 's' : ''}). Redémarrage…`;
}

export function backupCard(render: () => void): HTMLElement {
  const input = h('input', { type: 'file', accept: '.json,application/json', class: 'file' }) as HTMLInputElement;
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (!f) return;
    msg = 'Import…';
    render();
    importBackup(f).then(
      (m) => { msg = m; render(); window.setTimeout(() => location.reload(), 1800); },
      (e) => { msg = `Import impossible : ${(e as Error).message}`; log(msg); render(); },
    );
  });
  return h(
    'div',
    { class: 'card' },
    h('h3', {}, 'Sauvegarde'),
    h('p', { class: 'hint' }, 'Un fichier avec le profil, les réglages, le cycliste et toutes les sorties (photos comprises). La clé Intervals.icu n’y est pas : elle reste sur cet appareil. À l’import, les sorties déjà présentes sont gardées.'),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn', onclick: () => { msg = 'Préparation…'; render(); void exportBackup().then((m) => { msg = m; render(); }, (e) => { msg = `Export impossible : ${(e as Error).message}`; render(); }); } }, 'Exporter la sauvegarde'),
      h('label', { class: 'btn ghost file-btn' }, 'Importer un fichier…', input),
    ),
    msg ? h('p', { class: 'hint' }, msg) : null,
  );
}

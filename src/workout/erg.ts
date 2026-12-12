// RiderBike — lecture des séances .erg (watts) et .mrc (% de FTP).
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Step, Workout } from './model';

/**
 * Format : en-tête [COURSE HEADER] (FTP=…, UNITS, MINUTES WATTS ou MINUTES PERCENT),
 * puis [COURSE DATA] : une paire « minutes valeur » par ligne. Deux points au même instant = saut.
 */
export function parseErgMrc(textIn: string, ftp: number, fallbackName = 'Séance'): Workout {
  const lines = textIn.split(/\r?\n/).map((l) => l.trim());
  let name = fallbackName;
  let description: string | undefined;
  let percent = false;
  let fileFtp = 0;
  const pts: [number, number][] = [];
  let section = '';
  for (const l of lines) {
    if (!l || l.startsWith(';')) continue;
    const sec = l.match(/^\[(.+)\]$/);
    if (sec) {
      section = sec[1].toUpperCase();
      continue;
    }
    if (section === 'COURSE HEADER') {
      const kv = l.match(/^([^=]+)=(.*)$/);
      if (kv) {
        const k = kv[1].trim().toUpperCase();
        const v = kv[2].trim();
        if (k === 'FTP') fileFtp = Number(v) || 0;
        else if (k === 'FILE NAME') name = v.replace(/\.(erg|mrc)$/i, '') || name;
        else if (k === 'DESCRIPTION') description = v;
      } else if (/MINUTES\s+PERCENT/i.test(l)) percent = true;
      else if (/MINUTES\s+WATTS/i.test(l)) percent = false;
    } else if (section === 'COURSE DATA') {
      const m = l.match(/^(-?[\d.]+)\s+(-?[\d.]+)/);
      if (m) pts.push([Number(m[1]), Number(m[2])]);
    }
  }
  if (pts.length < 2) throw new Error('Fichier .erg / .mrc sans données');
  const ref = fileFtp || ftp;
  const toFrac = (v: number) => (percent ? v / 100 : v / ref);
  const steps: Step[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [t0, v0] = pts[i];
    const [t1, v1] = pts[i + 1];
    const d = Math.round((t1 - t0) * 60);
    if (d <= 0) continue;
    const a = toFrac(v0);
    const b = toFrac(v1);
    const kind = Math.abs(a - b) > 0.005 ? 'rampe' : a >= 0.9 ? 'effort' : 'stable';
    steps.push({ durationS: d, start: a, end: b, kind });
  }
  if (!steps.length) throw new Error('Aucun bloc reconnu');
  return { name, description, source: percent ? 'fichier .mrc' : 'fichier .erg', steps };
}

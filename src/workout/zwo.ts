// RiderBike — lecture des séances .zwo (format XML des séances Zwift, aussi produit par Intervals.icu).
// Lecteur volontairement simple, sans DOM, pour être testable.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Step, Workout } from './model';

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([A-Za-z_][\w.-]*)\s*=\s*"([^"]*)"/g)) out[m[1].toLowerCase()] = m[2];
  for (const m of tag.matchAll(/([A-Za-z_][\w.-]*)\s*=\s*'([^']*)'/g)) out[m[1].toLowerCase()] = m[2];
  return out;
}

function text(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? decode(m[1].trim()) : undefined;
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

const num = (v: string | undefined, d = 0) => {
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : d;
};

export function parseZwo(xml: string, fallbackName = 'Séance'): Workout {
  const body = xml.match(/<workout>([\s\S]*?)<\/workout>/i)?.[1];
  if (body === undefined) throw new Error('Fichier .zwo sans balise <workout>');
  const steps: Step[] = [];
  for (const m of body.matchAll(/<(Warmup|Cooldown|SteadyState|Ramp|IntervalsT|FreeRide|MaxEffort|SolidState)\b([^>]*?)\/?>/gi)) {
    const kind = m[1].toLowerCase();
    const a = attrs(m[2]);
    const dur = num(a.duration);
    const cad = a.cadence ? num(a.cadence) : undefined;
    const lo = num(a.powerlow, num(a.power, 0.5));
    const hi = num(a.powerhigh, num(a.power, lo));
    switch (kind) {
      case 'warmup':
        steps.push({ durationS: dur, start: lo, end: hi, kind: 'echauffement', cadence: cad });
        break;
      case 'cooldown':
        steps.push({ durationS: dur, start: lo, end: hi, kind: 'retour', cadence: cad });
        break;
      case 'ramp':
        steps.push({ durationS: dur, start: lo, end: hi, kind: 'rampe', cadence: cad });
        break;
      case 'steadystate':
      case 'solidstate': {
        const p = num(a.power, lo);
        steps.push({ durationS: dur, start: p, end: p, kind: p >= 0.9 ? 'effort' : 'stable', cadence: cad });
        break;
      }
      case 'intervalst': {
        const reps = Math.max(1, Math.round(num(a.repeat, 1)));
        const on = num(a.onpower, 1);
        const off = num(a.offpower, 0.5);
        for (let r = 1; r <= reps; r++) {
          steps.push({ durationS: num(a.onduration), start: on, end: on, kind: 'effort', cadence: cad, rep: r, reps });
          const offCad = a.cadenceresting ? num(a.cadenceresting) : undefined;
          steps.push({ durationS: num(a.offduration), start: off, end: off, kind: 'recup', cadence: offCad, rep: r, reps });
        }
        break;
      }
      case 'freeride':
      case 'maxeffort':
        steps.push({ durationS: dur, start: 0.5, end: 0.5, kind: 'libre' });
        break;
    }
  }
  const workout: Workout = {
    name: text(xml, 'name') || fallbackName,
    description: text(xml, 'description'),
    source: 'fichier .zwo',
    steps: steps.filter((s) => s.durationS > 0),
  };
  if (!workout.steps.length) throw new Error('Aucun bloc reconnu dans le fichier .zwo');
  return workout;
}

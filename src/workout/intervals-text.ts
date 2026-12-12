// RiderBike — lecture du texte de séance Intervals.icu (celui qu'écrit Cycling Coach), en secours du .zwo.
// Exemples : « Échauffement », « - 10m ramp 50-75% », « Série 4x », « - 30s 120% 95rpm ».
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Step, StepKind, Workout } from './model';

function duration(s: string): number {
  let t = 0;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(h|m|s)/g)) t += Number(m[1]) * (m[2] === 'h' ? 3600 : m[2] === 'm' ? 60 : 1);
  return Math.round(t);
}

interface Group {
  title: string;
  reps: number;
  steps: Step[];
}

export function parseIntervalsText(textIn: string, name = 'Séance du jour'): Workout {
  const groups: Group[] = [];
  let cur: Group = { title: '', reps: 1, steps: [] };
  const flush = () => {
    if (cur.steps.length) groups.push(cur);
  };
  for (const raw of textIn.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith('-')) {
      const body = l.slice(1).trim();
      const dm = body.match(/^((?:\d+(?:\.\d+)?\s*[hms]\s*)+)/);
      if (!dm) continue;
      const d = duration(dm[1]);
      const rest = body.slice(dm[1].length);
      const ramp = rest.match(/ramp\s+(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*%/i);
      const pct = rest.match(/(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*%/);
      const cad = rest.match(/(\d+)\s*rpm/i);
      let a = 0.5;
      let b = 0.5;
      let kind: StepKind = 'stable';
      if (ramp) {
        a = Number(ramp[1]) / 100;
        b = Number(ramp[2]) / 100;
        kind = 'rampe';
      } else if (pct) {
        // « 88-92% » : plage, on vise le milieu.
        a = b = (Number(pct[1]) + Number(pct[2] ?? pct[1])) / 200;
        kind = a >= 0.9 ? 'effort' : 'stable';
      } else kind = 'libre';
      if (d > 0) cur.steps.push({ durationS: d, start: a, end: b, kind, cadence: cad ? Number(cad[1]) : undefined, label: cur.title || undefined });
    } else {
      flush();
      const rm = l.match(/^(.*?)\s*(\d+)\s*x\s*$/i);
      cur = rm ? { title: rm[1].trim(), reps: Number(rm[2]), steps: [] } : { title: l, reps: 1, steps: [] };
    }
  }
  flush();
  const steps: Step[] = [];
  groups.forEach((g, gi) => {
    for (let r = 1; r <= g.reps; r++) {
      for (const s of g.steps) {
        const st: Step = { ...s };
        if (g.reps > 1) {
          st.rep = r;
          st.reps = g.reps;
          if (g.steps.length > 1) st.kind = s === g.steps[0] ? 'effort' : 'recup';
        }
        if (gi === 0 && groups.length > 2 && st.kind !== 'effort' && /chauff/i.test(g.title)) st.kind = st.kind === 'rampe' || st.kind === 'stable' ? 'echauffement' : st.kind;
        if (gi === groups.length - 1 && groups.length > 2 && /calme|retour/i.test(g.title)) st.kind = 'retour';
        steps.push(st);
      }
    }
  });
  if (!steps.length) throw new Error('Texte de séance non reconnu');
  return { name, source: 'Intervals.icu (texte)', steps };
}

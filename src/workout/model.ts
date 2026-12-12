// RiderBike — modèle de séance (blocs à % de FTP), fonctions pures.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type StepKind = 'echauffement' | 'effort' | 'recup' | 'retour' | 'stable' | 'rampe' | 'libre';

export interface Step {
  durationS: number;
  /** Puissance au début et à la fin du bloc, en fraction de FTP (0,75 = 75 %). */
  start: number;
  end: number;
  kind: StepKind;
  cadence?: number;
  /** Position dans une série répétée (1-based) et taille de la série. */
  rep?: number;
  reps?: number;
  label?: string;
}

export interface Workout {
  name: string;
  description?: string;
  source: string;
  steps: Step[];
}

export const KIND_LABEL: Record<StepKind, string> = {
  echauffement: 'Échauffement',
  effort: 'Effort',
  recup: 'Récupération',
  retour: 'Retour au calme',
  stable: 'Bloc',
  rampe: 'Rampe',
  libre: 'Libre',
};

export function totalDuration(w: Workout): number {
  return w.steps.reduce((a, s) => a + s.durationS, 0);
}

/** Fraction de FTP visée à un instant du bloc (interpolation linéaire pour les rampes). */
export function stepPowerAt(s: Step, tInStep: number): number {
  if (s.durationS <= 0) return s.start;
  const k = Math.min(1, Math.max(0, tInStep / s.durationS));
  return s.start + (s.end - s.start) * k;
}

export interface Position {
  index: number;
  /** Temps écoulé dans le bloc. */
  inStep: number;
  /** Temps restant dans le bloc. */
  remaining: number;
  /** Fraction de FTP visée. */
  power: number;
  done: boolean;
}

export function positionAt(w: Workout, t: number): Position {
  let acc = 0;
  for (let i = 0; i < w.steps.length; i++) {
    const s = w.steps[i];
    if (t < acc + s.durationS) {
      const inStep = t - acc;
      return { index: i, inStep, remaining: s.durationS - inStep, power: stepPowerAt(s, inStep), done: false };
    }
    acc += s.durationS;
  }
  const last = w.steps[w.steps.length - 1];
  return { index: Math.max(0, w.steps.length - 1), inStep: last?.durationS ?? 0, remaining: 0, power: last?.end ?? 0, done: true };
}

/** Début (en s) du bloc n°index. */
export function stepStart(w: Workout, index: number): number {
  let acc = 0;
  for (let i = 0; i < index && i < w.steps.length; i++) acc += w.steps[i].durationS;
  return acc;
}

/** Score de charge (TSS) approché : somme de IF² × durée. */
export function workoutTss(w: Workout): number {
  let sum = 0;
  for (const s of w.steps) {
    const a = s.start;
    const b = s.end;
    sum += ((a * a + a * b + b * b) / 3) * s.durationS;
  }
  return (sum / 3600) * 100;
}

/** Zone de couleur (Coggan) pour une fraction de FTP. */
export function zoneColor(p: number): string {
  // Teintes pastel de l'identité visuelle.
  if (p < 0.56) return '#9aa7b8';
  if (p < 0.76) return '#8ec9f0';
  if (p < 0.91) return '#9fdcb0';
  if (p < 1.06) return '#f3d37a';
  if (p < 1.21) return '#f6a58a';
  return '#e48aa6';
}

/** Les blocs « effort » d'une série : vrai si c'est le dernier. */
export function isLastRep(s: Step): boolean {
  return !!s.reps && s.reps > 1 && s.rep === s.reps && s.kind === 'effort';
}

export function formatClock(sec: number): string {
  const t = Math.max(0, Math.round(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}

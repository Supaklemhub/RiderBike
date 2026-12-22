// RiderBike — tour à étapes (0.14.0) : plusieurs étapes sur des parcours différents, toujours le même
// peloton (même tirage), classement général au temps avec bonifications, classements par points et
// de la montagne cumulés, fatigue qui s'accumule chez les coureurs fictifs.
// Pur (sans DOM ni Three.js) et testé : tests/tour.test.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RaceLevel, RaceMode, RankEntry } from './race';

export type StageKind = 'plat' | 'vallonne' | 'montagne' | 'clm';
export type TourLength = 'court' | 'moyen' | 'long';
/** Identifiant d'un coureur dans le tour : son numéro dans le peloton, ou 'user'. */
export type TourId = number | 'user';

export interface TourStage {
  course: string;
  kind: StageKind;
  mode: RaceMode;
  laps: number;
  /** Distance prévue (km) : tours × longueur de la boucle. */
  km: number;
}

export interface StageResult {
  /** Temps de l'étape (s), bonifications non comprises, par coureur classé. */
  times: [TourId, number][];
  /** Ordre d'arrivée. */
  order: TourId[];
  /** Points du classement par points (arrivée + sprints) et de la montagne. */
  points: [TourId, number][];
  kom: [TourId, number][];
  /** Bonifications (s) retirées au général. */
  bonus: [TourId, number][];
  km: number;
}

export interface Tour {
  v: 1;
  at: number;
  level: RaceLevel;
  /** Peloton (même tirage à chaque étape). */
  count: number;
  seed: number;
  length: TourLength;
  stages: TourStage[];
  results: StageResult[];
}

export interface CourseCard {
  id: string;
  km: number;
  dplus: number;
  /** Aller simple : un seul passage. */
  aller?: boolean;
}

export const STAGE_COUNTS = [3, 5, 7];
/** Distance visée par étape (km). */
export const TOUR_KM: Record<TourLength, number> = { court: 15, moyen: 25, long: 40 };
export const STAGE_LABEL: Record<StageKind, string> = { plat: 'Étape de plaine', vallonne: 'Étape vallonnée', montagne: 'Étape de montagne', clm: 'Contre-la-montre' };
/** Bonifications à l'arrivée d'une étape en ligne (s). */
export const FINISH_BONUS = [10, 6, 4];
/** Points à l'arrivée (classement par points) : étape en ligne et contre-la-montre. */
export const FINISH_POINTS = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
export const CLM_POINTS = [15, 12, 10, 8, 6, 5, 4, 3, 2, 1];
/** Écart (s) en deçà duquel deux coureurs qui se suivent prennent le même temps (même groupe). */
export const GROUP_GAP = 1;
/** Parcours trop longs pour une étape (le plus long fait 89 km). */
const MAX_KM = 60;

/** Type d'un parcours selon son dénivelé par kilomètre. */
export function kindOf(c: CourseCard): StageKind {
  const r = c.dplus / Math.max(1, c.km);
  return r >= 15 ? 'montagne' : r >= 6 ? 'vallonne' : 'plat';
}

/** Ordre des étapes : on finit par la montagne, le contre-la-montre au milieu. */
export function stagePlan(n: number): StageKind[] {
  if (n <= 3) return ['plat', 'clm', 'montagne'];
  if (n <= 5) return ['plat', 'vallonne', 'clm', 'plat', 'montagne'];
  return ['plat', 'vallonne', 'plat', 'clm', 'montagne', 'vallonne', 'montagne'];
}

function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tours de boucle pour approcher la distance visée (1 à 5). */
export function lapsFor(km: number, target: number): number {
  return Math.max(1, Math.min(5, Math.round(target / Math.max(1, km))));
}

/**
 * Nouveau tour : un parcours différent par étape, pris dans le type voulu (sinon le plus proche),
 * contre-la-montre sur un parcours plat ou vallonné.
 */
export function makeTour(n: number, length: TourLength, level: RaceLevel, count: number, seed: number, courses: CourseCard[], at = Date.now()): Tour {
  const r = rand(seed * 13 + n);
  const target = TOUR_KM[length];
  // Les allers simples ne se raccourcissent pas : parcours d'au plus 1,6 × la distance visée, si possible.
  const all = courses.filter((c) => c.km <= MAX_KM);
  const used = new Set<string>();
  const near: Record<StageKind, StageKind[]> = {
    plat: ['plat', 'vallonne', 'montagne'],
    vallonne: ['vallonne', 'plat', 'montagne'],
    montagne: ['montagne', 'vallonne', 'plat'],
    clm: ['plat', 'vallonne', 'montagne'],
  };
  const plan = stagePlan(n);
  n = plan.length;
  const stages: TourStage[] = plan.map((kind, i) => {
    let pick: CourseCard | undefined;
    const short = all.filter((c) => c.km <= target * 1.6);
    for (const k of near[kind]) {
      for (const pool of [short, all]) {
        const opts = pool.filter((c) => !used.has(c.id) && kindOf(c) === k);
        if (opts.length) {
          // Dernière étape de montagne : l'étape reine (le plus de dénivelé).
          pick = kind === 'montagne' && i === n - 1 ? opts.reduce((a, b) => (b.dplus > a.dplus ? b : a)) : opts[Math.floor(r() * opts.length)];
          break;
        }
      }
      if (pick) break;
    }
    pick ??= all.find((c) => !used.has(c.id)) ?? all[Math.floor(r() * all.length)];
    used.add(pick.id);
    // Contre-la-montre : plus court que les étapes en ligne.
    const laps = pick.aller ? 1 : lapsFor(pick.km, kind === 'clm' ? target * 0.6 : target);
    return { course: pick.id, kind, mode: kind === 'clm' ? 'clm' : 'ligne', laps, km: laps * pick.km };
  });
  return { v: 1, at, level, count, seed, length, stages, results: [] };
}

export function tourDone(t: Tour): boolean {
  return t.results.length >= t.stages.length;
}

export function nextStage(t: Tour): TourStage | null {
  return t.stages[t.results.length] ?? null;
}

/**
 * Forme des coureurs fictifs pour l'étape `k` (multiplicateur de leur part de FTP) : fatigue qui
 * s'accumule (0,4 à 1,6 % par étape, plus après la montagne), un peu de récupération, et un jour sans
 * ou un bon jour de temps en temps.
 */
export function formFor(t: Tour, k = t.results.length): number[] {
  const out: number[] = [];
  for (let id = 0; id < t.count; id++) {
    let tired = 0;
    for (let s = 0; s < k; s++) {
      const r = rand(t.seed * 31 + id * 977 + s * 7919);
      const hard = t.stages[s]?.kind === 'montagne' ? 1.5 : t.stages[s]?.kind === 'clm' ? 0.7 : 1;
      tired = tired * 0.85 + (0.004 + 0.012 * r()) * hard;
    }
    const day = rand(t.seed * 17 + id * 389 + k * 104729)();
    const swing = day < 0.1 ? -0.03 : day > 0.92 ? 0.02 : (day - 0.5) * 0.016;
    out.push(Math.max(0.85, Math.min(1.05, 1 - tired + swing)));
  }
  return out;
}

/** Même temps pour un groupe : chaque coureur à moins de `GROUP_GAP` s du précédent prend son temps. */
export function groupTimes(order: { id: TourId; t: number }[]): { id: TourId; t: number }[] {
  const sorted = [...order].sort((a, b) => a.t - b.t);
  const out: { id: TourId; t: number }[] = [];
  let prevRaw = -Infinity;
  let prevGiven = 0;
  for (const e of sorted) {
    const given = e.t - prevRaw < GROUP_GAP ? prevGiven : e.t;
    out.push({ id: e.id, t: given });
    prevRaw = e.t;
    prevGiven = given;
  }
  return out;
}

/**
 * Résultat d'une étape à partir du classement final de la course et des points marqués aux sprints
 * et aux sommets.
 */
export function stageResult(final: RankEntry[], stage: TourStage, sprint: Map<TourId, number>, kom: Map<TourId, number>, km = stage.km): StageResult {
  const raw = final.map((e) => ({ id: e.id, t: e.finishT ?? 0 }));
  const timed = stage.mode === 'clm' ? [...raw].sort((a, b) => a.t - b.t) : groupTimes(raw);
  const order = final.map((e) => e.id);
  const table = stage.mode === 'clm' ? CLM_POINTS : FINISH_POINTS;
  const pts = new Map<TourId, number>(sprint);
  order.forEach((id, i) => {
    if (i < table.length) pts.set(id, (pts.get(id) ?? 0) + table[i]);
  });
  const bonus: [TourId, number][] = stage.mode === 'clm' ? [] : order.slice(0, FINISH_BONUS.length).map((id, i) => [id, FINISH_BONUS[i]]);
  return { times: timed.map((e) => [e.id, e.t]), order, points: [...pts], kom: [...kom], bonus, km };
}

export function addResult(t: Tour, r: StageResult): Tour {
  return { ...t, results: [...t.results, r] };
}

export interface GcEntry {
  id: TourId;
  /** Temps total (s), bonifications déduites. */
  time: number;
  gapS: number;
}

/** Classement général : coureurs classés à toutes les étapes courues, au temps total. */
export function generalClassification(t: Tour): GcEntry[] {
  if (!t.results.length) return [];
  const total = new Map<TourId, number>();
  const seen = new Map<TourId, number>();
  for (const r of t.results) {
    for (const [id, s] of r.times) {
      total.set(id, (total.get(id) ?? 0) + s);
      seen.set(id, (seen.get(id) ?? 0) + 1);
    }
    for (const [id, b] of r.bonus) if (total.has(id)) total.set(id, total.get(id)! - b);
  }
  const list = [...total].filter(([id]) => seen.get(id) === t.results.length).map(([id, time]) => ({ id, time, gapS: 0 }));
  list.sort((a, b) => a.time - b.time);
  const t0 = list[0]?.time ?? 0;
  return list.map((e) => ({ ...e, gapS: e.time - t0 }));
}

/** Classement par points ou de la montagne (cumul), du premier au dernier. */
export function pointsClassification(t: Tour, kind: 'points' | 'kom'): [TourId, number][] {
  const m = new Map<TourId, number>();
  for (const r of t.results) for (const [id, p] of r[kind]) m.set(id, (m.get(id) ?? 0) + p);
  return [...m].filter(([, p]) => p > 0).sort((a, b) => b[1] - a[1]);
}

export interface TourJerseys {
  yellow: TourId | null;
  green: TourId | null;
  kom: TourId | null;
}

/** Porteurs des maillots (jaune, vert, à pois) après les étapes courues. */
export function jerseys(t: Tour): TourJerseys {
  return {
    yellow: generalClassification(t)[0]?.id ?? null,
    green: pointsClassification(t, 'points')[0]?.[0] ?? null,
    kom: pointsClassification(t, 'kom')[0]?.[0] ?? null,
  };
}

/** Place de l'utilisateur au général (0 s'il n'est pas classé). */
export function userGc(t: Tour): number {
  return generalClassification(t).findIndex((e) => e.id === 'user') + 1;
}

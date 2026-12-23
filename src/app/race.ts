// RiderBike — course simulée (0.8.0) : coureurs fictifs à profils (grimpeur, rouleur, sprinteur,
// puncheur), réserve d'énergie, aspiration et paquets, attaques, sprint final, classement et écarts.
// Pur (sans DOM ni Three.js) et testé : tests/race.test.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { teamOf } from './sponsors';
import { DRAFT_SAVING, speedFromPower } from '../sim/simulator';

export type RaceLevel = 'facile' | 'moyen' | 'costaud';
export type RacerKind = 'grimpeur' | 'rouleur' | 'sprinteur' | 'puncheur';

/** Niveau du peloton : part moyenne de la FTP (en W/kg de l'utilisateur) tenue par les coureurs. */
export const LEVELS: Record<RaceLevel, { share: number; label: string; hint: string }> = {
  facile: { share: 0.78, label: 'Facile', hint: 'peloton à ~78 % de votre FTP' },
  moyen: { share: 0.9, label: 'Moyen', hint: 'peloton à ~90 % de votre FTP' },
  costaud: { share: 1.0, label: 'Costaud', hint: 'peloton à ~100 % de votre FTP' },
};

export const KIND_LABEL: Record<RacerKind, string> = {
  grimpeur: 'grimpeur',
  rouleur: 'rouleur',
  sprinteur: 'sprinteur',
  puncheur: 'puncheur',
};

/** Masse du coureur (kg, vélo compris) et coefficients selon le terrain. */
const KIND: Record<RacerKind, { kg: number; climb: number; flat: number; sprint: number; attack: number; punch: number }> = {
  grimpeur: { kg: 67, climb: 1.07, flat: 0.96, sprint: 1.35, attack: 1.4, punch: 1 },
  rouleur: { kg: 84, climb: 0.95, flat: 1.05, sprint: 1.5, attack: 1.3, punch: 0.4 },
  sprinteur: { kg: 86, climb: 0.92, flat: 1.0, sprint: 1.95, attack: 1.3, punch: 0.3 },
  puncheur: { kg: 75, climb: 1.03, flat: 0.99, sprint: 1.6, attack: 1.5, punch: 1.6 },
};

export interface RaceSetup {
  laps: number;
  /** Nombre d'adversaires. */
  count: number;
  level: RaceLevel;
  /** Course en ligne (défaut) ou contre-la-montre (0.8.5). */
  mode?: RaceMode;
  /** Tour à étapes (0.14.0) : forme de chaque coureur (multiplicateur de sa part de FTP, fatigue). */
  form?: number[];
}

export type RaceMode = 'ligne' | 'clm';
/** Contre-la-montre : écart entre deux départs (s), position aérodynamique (CdA). */
export const CLM_GAP = 30;
const CLM_CDA = 0.29;
/** Pas des temps de passage enregistrés (m). */
const SPLIT = 100;

export const COUNTS = [8, 12, 16, 20];
/** Compte à rebours avant le départ (s). */
export const COUNTDOWN = 5;

/** Coureur fictif. `distance` = position sur le parcours (pour le monde 3D). */
export interface Racer {
  id: number;
  name: string;
  kind: RacerKind;
  jersey: string;
  /** Équipe fictive (0.18.4, `sponsors.ts`) : nom affiché et seconde couleur du maillot. */
  team?: string;
  jersey2?: string;
  helmetColor: string;
  /** Part de la FTP (W/kg) de l'utilisateur tenue en moyenne. */
  share: number;
  massKg: number;
  /** Distance de course parcourue (m, négative sur la grille). */
  raced: number;
  distance: number;
  speedKmh: number;
  lane: number;
  pref: number;
  cadence: number;
  phase: number;
  /** Réserve (0–1) : se vide au-dessus de l'allure, se remplit à l'abri. */
  energy: number;
  attackS: number;
  /** Coincé (réserve vide) jusqu'à ce qu'elle remonte à 0,35. */
  cracked: boolean;
  finishT: number | null;
  draft: number;
  /** Contre-la-montre : heure de départ (temps de course, s) et temps de passage tous les 100 m. */
  startT?: number;
  splits?: number[];
  /** Vitesse estimée (m/s) pour projeter un temps d'arrivée. */
  estV?: number;
}

export type RaceEvent =
  | { type: 'attack'; id: number; climb: boolean }
  | { type: 'crack'; id: number }
  | { type: 'finish'; id: number | 'user'; rank: number }
  /** Passage classé à un sprint intermédiaire ou un sommet (`place` ≤ nombre de places à points). */
  | { type: 'prime'; prime: number; id: number | 'user'; place: number; points: number }
  /** Contre-la-montre : pointage de l'utilisateur (rang parmi ceux déjà passés, écart au meilleur). */
  | { type: 'check'; index: number; rank: number; of: number; gapS: number; bestName: string }
  /** Contre-la-montre : l'utilisateur reprend un coureur parti avant lui, ou se fait reprendre. */
  | { type: 'catch'; id: number }
  | { type: 'caught'; id: number };

// ------------------------------------------------------------------ sprints et sommets (0.8.4)

export type PrimeKind = 'sprint' | 'kom';
/** Sprint intermédiaire ou sommet comptant pour le Grand Prix de la montagne. */
export interface Prime {
  kind: PrimeKind;
  /** Distance de course (m) de la ligne. */
  at: number;
  /** Points des premiers passages. */
  points: number[];
  /** Ordre de passage (identifiants, 'user' pour l'utilisateur). */
  order: (number | 'user')[];
}
export const SPRINT_POINTS = [6, 4, 2, 1];
/** Sommets : barème selon le dénivelé de la montée. */
export function komPoints(gain: number): number[] {
  return gain >= 300 ? [10, 6, 4, 2] : gain >= 120 ? [6, 4, 2, 1] : [3, 2, 1];
}

/**
 * Lignes des sprints et des sommets d'une course : un sprint au milieu de chaque tour
 * (aller simple : un sprint, deux au-delà de 30 km), un sommet par montée et par tour.
 * `climbs` : sommets sur le parcours (`top`, distance sur le parcours, et `gain`) ;
 * `start` : distance sur le parcours de la ligne de départ.
 */
export function placePrimes(total: number, lapLen: number, laps: number, start: number, climbs: { top: number; gain: number }[]): Prime[] {
  const out: Prime[] = [];
  for (let lap = 0; lap < laps; lap++) {
    for (const c of climbs) {
      const at = c.top - start + lap * lapLen;
      if (at > 800 && at <= total + 1) out.push({ kind: 'kom', at, points: komPoints(c.gain), order: [] });
    }
  }
  const sprintsAt: number[] = [];
  if (laps > 1) for (let lap = 0; lap < laps; lap++) sprintsAt.push((lap + 0.5) * lapLen);
  else if (total > 30000) sprintsAt.push(total / 3, (total * 2) / 3);
  else sprintsAt.push(total * 0.45);
  for (let at of sprintsAt) {
    // Pas trop près d'un sommet (deux lignes collées), ni du départ, ni de l'arrivée.
    for (const k of out) if (k.kind === 'kom' && Math.abs(k.at - at) < 400) at = k.at + (at >= k.at ? 400 : -400);
    if (at > 1500 && at < total - 2500) out.push({ kind: 'sprint', at, points: SPRINT_POINTS, order: [] });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Longueur d'un vélo et largeur d'un coureur (m) : en deçà, deux coureurs se chevaucheraient. */
export const BIKE_GAP = 1.95;
export const SIDE_GAP = 0.58;
const LANE_MIN = -0.4;
const LANE_MAX = 2.6;

/**
 * Personne ne se chevauche (0.8.16, captures iPad : peloton en file emboîtée). Du premier au dernier,
 * chacun se compare à ceux qui sont devant lui (et à l'utilisateur, qui ne bouge pas) : presque côte à
 * côte, il s'écarte d'une largeur d'épaules si la route le permet ; sinon il reste une longueur de vélo
 * derrière, à la vitesse de celui de devant.
 */
export function separate(racers: { raced: number; lane: number; speedKmh: number }[], user?: { raced: number; lane: number; speedKmh: number }, dt = 1): void {
  type P = { raced: number; lane: number; speedKmh: number };
  // On s'écarte à 1,6 m/s au plus et on se laisse glisser à 3 m/s au plus : pas de saut d'une image à l'autre.
  const side = 1.6 * dt;
  const back = 3 * dt;
  const order = [...racers].sort((a, b) => b.raced - a.raced);
  const placed: P[] = user ? [user] : [];
  const touches = (o: P, raced: number, lane: number) => Math.abs(o.raced - raced) < BIKE_GAP && Math.abs(o.lane - lane) < SIDE_GAP;
  const free = (b: P, lane: number) => lane >= LANE_MIN && lane <= LANE_MAX && !placed.some((o) => o !== b && touches(o, b.raced, lane));
  for (const b of order) {
    // Le plus contraignant : celui qu'on touche et qui est le plus en arrière (une file se range d'un bloc).
    let hit: P | null = null;
    for (const o of placed) if (touches(o, b.raced, b.lane) && (!hit || o.raced < hit.raced)) hit = o;
    if (hit) {
      const g = hit.raced - b.raced;
      const s = b.lane >= hit.lane ? 1 : -1;
      // L'utilisateur qui arrive derrière, ou presque à hauteur : on s'écarte vers une place libre.
      const aside = (hit === user && g < 0) || g < BIKE_GAP * 0.5;
      const spots = [hit.lane + s * SIDE_GAP, hit.lane - s * SIDE_GAP].filter((l) => free(b, l));
      if (aside && spots.length) {
        b.lane += Math.max(-side, Math.min(side, spots[0] - b.lane));
        if (g > 0) b.speedKmh = Math.min(b.speedKmh, hit.speedKmh);
      } else if (g >= 0) {
        // Pas de place à côté : on reste (ou on revient) une longueur de vélo derrière.
        b.raced = Math.max(hit.raced - BIKE_GAP, b.raced - back);
        b.speedKmh = Math.min(b.speedKmh, hit.speedKmh - (hit.raced - b.raced < BIKE_GAP ? 1 : 0));
      } else if (spots.length) b.lane += Math.max(-side, Math.min(side, spots[0] - b.lane));
    }
    placed.push(b);
  }
}

export interface RaceUser {
  raced: number;
  speedKmh: number;
  lane: number;
  finishT: number | null;
}

export interface RankEntry {
  id: number | 'user';
  name: string;
  jersey: string;
  kind?: RacerKind;
  raced: number;
  finishT: number | null;
  /** Écart avec le premier (s). */
  gapS: number;
  /** Contre-la-montre : pas encore passé au point de comparaison (pas de temps). */
  pending?: boolean;
}

const FIRST = ['Lucas', 'Emma', 'Hugo', 'Chloé', 'Léo', 'Inès', 'Nathan', 'Manon', 'Jules', 'Camille', 'Théo', 'Lina', 'Maël', 'Rose', 'Arthur', 'Zoé', 'Noé', 'Jade', 'Sacha', 'Louise', 'Gabin', 'Anna', 'Malo', 'Alice'];
const LAST = ['Marchal', 'Bertin', 'Lagarde', 'Rivière', 'Fabre', 'Mercier', 'Vasseur', 'Chauvin', 'Perrot', 'Lebrun', 'Delmas', 'Carré', 'Joubert', 'Barbier', 'Tessier', 'Guérin', 'Roussel', 'Collin', 'Brunet', 'Morin', 'Léger', 'Rey', 'Hamel', 'Vidal'];
/** Anciennes couleurs (avant les équipes fictives). */
export const JERSEYS = ['#c8102e', '#f2b705', '#1e8a5a', '#ff7a3d', '#6a3fb5', '#e5e5e5', '#0f9bd7', '#222428', '#e84393', '#2bb3a3', '#8b5a2b', '#3d5afe', '#9ccc65', '#ff5252', '#00838f', '#ffd54f', '#5d4037', '#7e57c2', '#26a69a', '#ef6c00'];
const HELMETS = ['#1b1b1b', '#f2f2f2', '#c8102e', '#f2b705'];
const KINDS: RacerKind[] = ['rouleur', 'grimpeur', 'sprinteur', 'puncheur'];

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Aspiration derrière un coureur : 1 dans la roue, nulle à 10 m ou décalé de 0,9 m. */
export function wheelDraft(gapM: number, dLane: number): number {
  if (gapM < 0.3 || gapM > 10) return 0;
  return Math.min(1, (10 - gapM) / 8.5) * Math.max(0, 1 - Math.abs(dLane) / 0.9);
}

/**
 * Réserve anaérobie de l'utilisateur (W′ bal, modèle de Skiba simplifié) : W′ = 80 J par watt de FTP.
 * Renvoie la nouvelle réserve en joules.
 */
export function wbalStep(w: number, power: number, ftp: number, dt: number): number {
  const wp = 80 * ftp;
  if (power > ftp) return Math.max(0, w - (power - ftp) * dt);
  const tau = 546 * Math.exp(-0.01 * (ftp - power)) + 316;
  return Math.min(wp, w + (wp - w) * (1 - Math.exp(-dt / tau)));
}

/** Rang en toutes lettres (« quatrième ») pour la voix ; « 4e » à l'écran. */
const ORD = ['première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième', 'onzième', 'douzième', 'treizième', 'quatorzième', 'quinzième', 'seizième', 'dix-septième', 'dix-huitième', 'dix-neuvième', 'vingtième', 'vingt-et-unième'];
export function ordinal(n: number): string {
  return ORD[n - 1] ?? `${n}e`;
}
export function ordinalShort(n: number): string {
  return n === 1 ? '1er' : `${n}e`;
}

/** Écart affiché : « +12 s », « +1 min 05 ». */
export function formatGap(s: number): string {
  if (s < 0.5) return '';
  const r = Math.round(s);
  return r < 60 ? `+${r} s` : `+${Math.floor(r / 60)} min ${String(r % 60).padStart(2, '0')}`;
}

/** Peloton de départ : profils variés, du plus faible au plus fort autour du niveau choisi. */
export function makeField(setup: RaceSetup, seed: number): Racer[] {
  const r = rng(seed);
  const base = LEVELS[setup.level].share;
  const names = new Set<string>();
  const firsts = new Set<string>();
  const lasts = new Set<string>();
  const out: Racer[] = [];
  const n = setup.count;
  for (let k = 0; k < n; k++) {
    let name = '';
    // Prénoms et noms tous différents (jusqu'à 24 coureurs).
    let first = '';
    do first = FIRST[Math.floor(r() * FIRST.length)];
    while (firsts.has(first) && firsts.size < FIRST.length);
    firsts.add(first);
    let last = '';
    do last = LAST[Math.floor(r() * LAST.length)];
    while (lasts.has(last) && lasts.size < LAST.length);
    lasts.add(last);
    name = `${first} ${last}`;
    names.add(name);
    const kind = KINDS[k % KINDS.length];
    // Écart de niveau : de −7 % à +5 % autour de la moyenne (quelques costauds, quelques plus faibles).
    const spread = n > 1 ? -0.07 + (0.12 * k) / (n - 1) : 0;
    const share = base * (1 + spread + (r() - 0.5) * 0.03);
    // Grille : l'utilisateur en première ligne (voie 1,5), puis des lignes de 4 tous les 2,4 m.
    const slot = k + 1;
    const row = Math.floor(slot / 4);
    const col = slot % 4;
    const lane = [1.5, 0.3, 0.9, 2.1][col];
    out.push({
      id: k,
      name,
      kind,
      jersey: teamOf(k).jersey,
      team: teamOf(k).name,
      jersey2: teamOf(k).jersey2,
      helmetColor: HELMETS[k % HELMETS.length],
      share,
      massKg: KIND[kind].kg + (r() - 0.5) * 6,
      raced: -row * 2.4,
      distance: 0,
      speedKmh: 0,
      lane,
      pref: lane,
      cadence: 0,
      phase: r() * 10,
      energy: 1,
      attackS: 0,
      cracked: false,
      finishT: null,
      draft: 0,
    });
  }
  return out;
}

export interface RaceInput {
  /** Pente (%) à une distance de course. */
  gradeAt: (raced: number) => number;
  /** Vitesse limite (km/h) à une distance de course, avant les virages (0.19.2) ; absente = aucune. */
  limitAt?: (raced: number) => number;
  user: RaceUser;
  /** FTP et masse (cycliste + vélo) de l'utilisateur. */
  ftp: number;
  userKg: number;
}

export class Race {
  readonly racers: Racer[];
  /** Horloge de course (s) : négative pendant le compte à rebours. */
  t = -COUNTDOWN;
  events: RaceEvent[] = [];
  user: RaceUser = { raced: 0, speedKmh: 0, lane: 1.5, finishT: null };
  finishers = 0;
  /** Sprints intermédiaires et sommets (`setPrimes`). */
  primes: Prime[] = [];
  /** Distance de tête (m), pour savoir qui joue les points. */
  private headRaced = 0;
  private lastAttack = -60;
  private rand: () => number;

  /** Contre-la-montre (0.8.5). */
  readonly clm: boolean;
  /** Pointages (distances de course) du contre-la-montre. */
  readonly checks: number[] = [];
  /** Heure de départ de l'utilisateur et ses temps de passage. */
  userStartT = 0;
  private userSplits: number[] = [0];
  private placed = false;

  constructor(
    readonly setup: RaceSetup,
    /** Longueur de la course (m). */
    readonly total: number,
    seed = 1,
  ) {
    this.racers = makeField(setup, seed);
    if (setup.form) this.racers.forEach((b, k) => (b.share *= setup.form![k] ?? 1));
    this.rand = rng(seed * 7 + 3);
    this.clm = setup.mode === 'clm';
    if (this.clm) {
      // Du plus faible au plus fort ; l'utilisateur part au milieu : la moitié du peloton est déjà en route.
      const order = [...this.racers].sort((a, b) => a.share - b.share);
      const before = Math.floor(order.length / 2);
      order.forEach((b, k) => {
        const slot = k < before ? k : k + 1;
        b.startT = (slot - before) * CLM_GAP;
        b.splits = [];
        b.lane = 2.3;
        b.pref = 1.2;
        b.raced = b.startT > 0 ? -3 - (slot - before) * 2.2 : 0;
      });
      this.checks.push(total / 3, (total * 2) / 3);
    }
  }

  get started(): boolean {
    return this.t >= 0;
  }

  /**
   * Niveau changé en pleine course (0.8.3) : chaque coureur garde son écart avec les autres,
   * tout le peloton passe à la nouvelle part de FTP. Rend faux si rien ne change.
   */
  setLevel(level: RaceLevel): boolean {
    if (level === this.setup.level) return false;
    const k = LEVELS[level].share / LEVELS[this.setup.level].share;
    for (const b of this.racers) b.share *= k;
    this.setup.level = level;
    return true;
  }

  get over(): boolean {
    return this.user.finishT !== null;
  }

  setPrimes(list: Prime[]): void {
    this.primes = list;
  }

  /** Prochaine ligne (sprint ou sommet) devant la distance `raced`, encore à disputer. */
  nextPrime(raced: number): Prime | null {
    return this.primes.find((p) => p.at > raced) ?? null;
  }

  /** Points de chaque coureur pour un classement (sprints → maillot vert, sommets → à pois). */
  points(kind: PrimeKind): Map<number | 'user', number> {
    const m = new Map<number | 'user', number>();
    for (const p of this.primes) {
      if (p.kind !== kind) continue;
      p.order.forEach((id, i) => {
        if (i < p.points.length) m.set(id, (m.get(id) ?? 0) + p.points[i]);
      });
    }
    return m;
  }

  /** Porteur du maillot (le plus de points ; à égalité, le premier à les avoir marqués), ou null. */
  leaderOf(kind: PrimeKind): number | 'user' | null {
    let best: number | 'user' | null = null;
    let bp = 0;
    for (const [id, v] of this.points(kind)) if (v > bp) { bp = v; best = id; }
    return best;
  }

  /** Un pas de simulation : utilisateur (fourni), puis chaque coureur. */
  step(dt: number, inp: RaceInput): void {
    const before = this.t;
    this.t += dt;
    const u = inp.user;
    // Passage de la ligne de l'utilisateur (temps interpolé).
    if (this.user.finishT === null && u.raced >= this.total && before >= 0) {
      const v = Math.max(0.5, u.speedKmh / 3.6);
      this.user = { ...u, finishT: this.t - Math.min(dt, (u.raced - this.total) / v) };
      this.events.push({ type: 'finish', id: 'user', rank: ++this.finishers });
    } else this.user = { ...u, finishT: this.user.finishT };
    if (this.clm && !this.placed) this.placeClm(inp, inp.ftp / Math.max(40, inp.userKg));
    if (this.t < 0) {
      for (const b of this.racers) {
        // Contre-la-montre : ceux déjà en route continuent pendant le compte à rebours.
        if (this.clm && b.startT! < 0) {
          this.stepClmRacer(b, inp, inp.ftp / Math.max(40, inp.userKg), dt, before);
          continue;
        }
        b.speedKmh = 0;
        b.cadence = 0;
      }
      return;
    }
    const all: { raced: number; lane: number; speedKmh: number }[] = [...this.racers, this.user];
    const wkg = inp.ftp / Math.max(40, inp.userKg);
    if (this.clm) {
      this.stepClm(dt, inp, wkg, before);
      return;
    }
    const prev = this.racers.map((b) => b.raced);
    const prevUser = this.prevUserRaced;
    this.headRaced = Math.max(...all.map((o) => o.raced));
    for (const b of this.racers) this.stepRacer(b, all, inp, wkg, dt, before);
    separate(this.racers, this.user, dt);
    this.prevUserRaced = this.user.raced;
    this.crossPrimes(prev, prevUser);
  }

  private prevUserRaced = 0;

  /** Passages aux lignes de sprint et aux sommets, dans l'ordre (fraction du pas où chacun passe). */
  private crossPrimes(prev: number[], prevUser: number): void {
    for (let pi = 0; pi < this.primes.length; pi++) {
      const p = this.primes[pi];
      const crossed: { id: number | 'user'; f: number }[] = [];
      const test = (id: number | 'user', a: number, b: number) => {
        if (a < p.at && b >= p.at && !p.order.includes(id)) crossed.push({ id, f: (p.at - a) / Math.max(1e-6, b - a) });
      };
      this.racers.forEach((b, i) => test(b.id, prev[i], b.raced));
      test('user', prevUser, this.user.raced);
      crossed.sort((a, b) => a.f - b.f);
      for (const c of crossed) {
        p.order.push(c.id);
        const place = p.order.length;
        if (place <= p.points.length) this.events.push({ type: 'prime', prime: pi, id: c.id, place, points: p.points[place - 1] });
      }
    }
  }

  private stepRacer(b: Racer, all: { raced: number; lane: number; speedKmh: number }[], inp: RaceInput, wkg: number, dt: number, before: number): void {
    const k = KIND[b.kind];
    const grade = inp.gradeAt(Math.max(0, b.raced));
    const toGo = this.total - b.raced;
    const done = b.finishT !== null;
    // Allure de base : W/kg de l'utilisateur × part × masse, selon le terrain et de lentes variations.
    const terrain = grade > 2.5 ? k.climb : grade > -1.5 ? k.flat : 1;
    const base = wkg * b.share * b.massKg * terrain * (1 + 0.04 * Math.sin(this.t / 37 + b.phase) + 0.03 * Math.sin(this.t / 11 + b.phase * 2));
    let mult = 1;
    // Attaques : surtout en côte (grimpeurs, puncheurs), plus souvent dans les 5 derniers km ;
    // une à la fois dans la course (au moins 40 s d'écart), jamais dans les 600 derniers mètres.
    if (!done && b.attackS <= 0 && !b.cracked && b.energy > 0.6 && toGo > 600 && this.t - this.lastAttack > 40 && this.t > 30) {
      const climb = grade > 3;
      const chance = (climb ? 0.01 * k.punch : 0.0015) * (toGo < 5000 ? 2.2 : 1);
      if (this.rand() < chance * dt) {
        b.attackS = 15 + this.rand() * 25;
        this.lastAttack = this.t;
        this.events.push({ type: 'attack', id: b.id, climb });
      }
    }
    if (b.attackS > 0) {
      b.attackS -= dt;
      mult = k.attack;
    }
    // Points en jeu (0.8.4) : les sprinteurs et rouleurs de tête disputent les sprints intermédiaires,
    // les grimpeurs et puncheurs de tête basculent les premiers au sommet.
    if (!done && !b.cracked && this.headRaced - b.raced < 40) {
      const p = this.nextPrime(b.raced);
      if (p && p.order.length < p.points.length) {
        const to = p.at - b.raced;
        if (p.kind === 'sprint' && to < 280 && (b.kind === 'sprinteur' || b.kind === 'rouleur') && b.energy > 0.4) mult = Math.max(mult, 1 + (k.sprint - 1) * 0.75);
        if (p.kind === 'kom' && to < 400 && (b.kind === 'grimpeur' || b.kind === 'puncheur') && b.energy > 0.45) mult = Math.max(mult, 1 + (k.attack - 1) * 0.9);
      }
    }
    // Sprint : dans les 250–450 derniers mètres selon le profil.
    const sprintAt = b.kind === 'sprinteur' ? 450 : b.kind === 'puncheur' ? 350 : 250;
    const sprint = !done && toGo < sprintAt;
    if (sprint) mult = Math.max(mult, b.energy > 0.08 ? k.sprint : 1.1);
    if (b.cracked) mult = Math.min(mult, 0.86);
    if (done) mult = 0.55;
    // Aspiration, voisin de devant.
    let draft = 0;
    let ahead: { raced: number; lane: number; speedKmh: number } | null = null;
    let aheadGap = Infinity;
    // Roue à prendre : le coureur le plus proche devant (moins de 40 m), toutes voies confondues.
    let wheel: { raced: number; lane: number; speedKmh: number } | null = null;
    let wheelGap = 40;
    for (const o of all) {
      if (o === b) continue;
      const g = o.raced - b.raced;
      draft = Math.max(draft, wheelDraft(g, o.lane - b.lane));
      if (g > 0 && g < 4 && Math.abs(o.lane - b.lane) < 0.5 && g < aheadGap) {
        aheadGap = g;
        ahead = o;
      }
      if (g > 0.5 && g < wheelGap) {
        wheelGap = g;
        wheel = o;
      }
    }
    b.draft = draft;
    // Lâché de quelques longueurs : on s'accroche (et on puise dans la réserve) pour revenir.
    if (!done && !sprint && wheel && wheelGap > 8 && draft < 0.2 && b.energy > 0.45 && !b.cracked && mult < 1.15) {
      mult = 1.15;
    }
    const watts = base * mult;
    // Réserve : se vide au-dessus de l'allure de base, se remplit en dessous (plus vite à l'abri).
    if (mult > 1) b.energy = Math.max(0, b.energy - (mult - 1) * 0.04 * dt);
    else b.energy = Math.min(1, b.energy + (0.004 + 0.008 * draft) * dt);
    if (!b.cracked && b.energy < 0.12 && !sprint && !done) {
      b.cracked = true;
      b.attackS = 0;
      this.events.push({ type: 'crack', id: b.id });
    } else if (b.cracked && b.energy > 0.35) b.cracked = false;
    const cda = 0.32 * (1 - DRAFT_SAVING * draft);
    let target = speedFromPower(watts, grade, b.massKg, cda);
    // Dans un paquet : on reste dans la roue (sauf attaque, sprint ou nettement plus fort : on déboîte).
    let blocked = false;
    if (ahead && !done) {
      // « Nettement plus fort » se juge sans l'aspiration : sinon tout le paquet doublerait sans fin.
      const solo = speedFromPower(watts, grade, b.massKg, 0.32);
      const much = solo > ahead.speedKmh + 1 || b.attackS > 0 || sprint;
      if (!much) target = Math.min(target, ahead.speedKmh + (aheadGap > 1.8 ? 0.6 : 0));
      else blocked = true;
    }
    // Virage (0.19.2) : on freine franchement jusqu'à la limite.
    const bendLim = inp.limitAt ? inp.limitAt(Math.max(0, b.raced)) : Infinity;
    const braking = bendLim < target && bendLim < b.speedKmh - 1;
    target = Math.min(target, bendLim);
    b.speedKmh += (target - b.speedKmh) * Math.min(1, dt / (braking ? 1.2 : sprint || b.attackS > 0 ? 2 : 4));
    b.raced += (b.speedKmh / 3.6) * dt;
    // Voie : on déboîte pour doubler, puis on revient à sa place dans le paquet.
    // Sinon on se cale dans la roue de devant (aspiration), ou à sa place sur la route.
    const want = blocked ? (b.lane < 1.2 ? b.lane + 0.7 : b.lane - 0.7) : wheel && wheelGap < 12 ? (wheelGap > BIKE_GAP ? wheel.lane : b.lane) : b.pref;
    b.lane += (Math.max(-0.4, Math.min(2.6, want)) - b.lane) * Math.min(1, dt * 0.8);
    b.cadence = b.speedKmh < 1 ? 0 : sprint ? 108 : 86 + 6 * Math.sin(this.t / 30 + b.phase) - grade * 0.9;
    if (!done && b.raced >= this.total && before >= 0) {
      const v = Math.max(0.5, b.speedKmh / 3.6);
      b.finishT = this.t - Math.min(dt, (b.raced - this.total) / v);
      this.events.push({ type: 'finish', id: b.id, rank: ++this.finishers });
    }
  }

  // ---------------------------------------------------------------- contre-la-montre (0.8.5)

  /** Partis avant l'utilisateur : placés sur le parcours à la distance que leur allure leur a fait couvrir. */
  private placeClm(inp: RaceInput, wkg: number): void {
    this.placed = true;
    for (const b of this.racers) {
      const k = KIND[b.kind];
      b.estV = speedFromPower(wkg * b.share * b.massKg * k.flat, 0, b.massKg, CLM_CDA) / 3.6;
      if (b.startT! < 0) {
        b.raced = Math.min(this.total - 50, Math.max(0, -b.startT! - 5) * b.estV);
        // Départ arrêté : environ 5 s perdues à la mise en route, comme pour l'utilisateur.
        for (let i = 0; i * SPLIT <= b.raced; i++) b.splits!.push(i ? (i * SPLIT) / b.estV + 5 : 0);
        b.speedKmh = b.estV * 3.6;
      }
    }
    void inp;
  }

  private stepClm(dt: number, inp: RaceInput, wkg: number, before: number): void {
    if (!this.placed) this.placeClm(inp, wkg);
    // Utilisateur : temps de passage, reprises.
    const prevUser = this.prevUserRaced;
    const ur = this.user.raced;
    if (this.user.finishT === null) {
      while (this.userSplits.length * SPLIT <= Math.min(ur, this.total)) {
        const d = this.userSplits.length * SPLIT;
        const f = (d - prevUser) / Math.max(1e-6, ur - prevUser);
        this.userSplits.push(this.t - dt + dt * Math.max(0, Math.min(1, f)) - this.userStartT);
      }
    }
    const prev = this.racers.map((b) => b.raced);
    for (const b of this.racers) this.stepClmRacer(b, inp, wkg, dt, before);
    this.racers.forEach((b, i) => {
      if (b.startT! > this.t || b.finishT !== null || this.user.finishT !== null) return;
      if (prev[i] > prevUser && b.raced <= ur) this.events.push({ type: 'catch', id: b.id });
      else if (prev[i] < prevUser && b.raced >= ur && ur > 0) this.events.push({ type: 'caught', id: b.id });
    });
    // Pointages.
    this.checks.forEach((c, index) => {
      if (prevUser < c && ur >= c) {
        const list = this.clmRanking(c);
        const me = list.findIndex((e) => e.id === 'user');
        const timed = list.filter((e) => !e.pending);
        this.events.push({ type: 'check', index, rank: me + 1, of: timed.length, gapS: list[me].gapS, bestName: timed[0].id === 'user' ? 'Vous' : timed[0].name });
      }
    });
    this.prevUserRaced = ur;
  }

  private stepClmRacer(b: Racer, inp: RaceInput, wkg: number, dt: number, before: number): void {
    if (this.t < b.startT!) {
      b.speedKmh = 0;
      b.cadence = 0;
      return;
    }
    const k = KIND[b.kind];
    const done = b.finishT !== null;
    const grade = inp.gradeAt(Math.max(0, b.raced));
    const terrain = grade > 2.5 ? k.climb : grade > -1.5 ? k.flat : 1;
    const toGo = this.total - b.raced;
    const mult = done ? 0.55 : toGo < 300 ? 1.12 : 1 + 0.02 * Math.sin(this.t / 23 + b.phase);
    const watts = wkg * b.share * b.massKg * terrain * mult;
    let target = speedFromPower(watts, grade, b.massKg, CLM_CDA);
    const bendLim = inp.limitAt ? inp.limitAt(Math.max(0, b.raced)) : Infinity;
    const braking = bendLim < target && bendLim < b.speedKmh - 1;
    target = Math.min(target, bendLim);
    b.speedKmh += (target - b.speedKmh) * Math.min(1, dt / (braking ? 1.2 : 4));
    const was = b.raced;
    b.raced += (b.speedKmh / 3.6) * dt;
    b.draft = 0;
    // Doubler : on se décale si quelqu'un roule juste devant, sinon on garde sa ligne.
    const blocked = [...this.racers, this.user].some((o) => o !== b && o.raced - b.raced > 0 && o.raced - b.raced < 8 && Math.abs(o.lane - b.lane) < 0.7);
    const want = blocked ? (b.lane > 0.9 ? 0.1 : 1.9) : b.pref;
    b.lane += (want - b.lane) * Math.min(1, dt * 0.8);
    b.cadence = b.speedKmh < 1 ? 0 : 92 - grade * 0.9;
    if (!done) {
      while (b.splits!.length * SPLIT <= Math.min(b.raced, this.total)) {
        const d = b.splits!.length * SPLIT;
        const f = (d - was) / Math.max(1e-6, b.raced - was);
        b.splits!.push(this.t - dt + dt * Math.max(0, Math.min(1, f)) - b.startT!);
      }
    }
    if (!done && b.raced >= this.total && before >= 0) {
      const v = Math.max(0.5, b.speedKmh / 3.6);
      b.finishT = this.t - Math.min(dt, (b.raced - this.total) / v);
      this.events.push({ type: 'finish', id: b.id, rank: ++this.finishers });
    }
  }

  /** Temps mis (depuis son départ) pour atteindre `d`, ou null si pas encore passé. */
  private timeAt(splits: number[], raced: number, elapsed: number, d: number): number | null {
    if (raced < d) return null;
    const i = Math.floor(d / SPLIT);
    const a = splits[i];
    if (a === undefined) return null;
    const b = splits[i + 1];
    const f = (d - i * SPLIT) / SPLIT;
    if (b !== undefined) return a + (b - a) * f;
    const rd = raced - i * SPLIT;
    return rd > 0 ? a + (elapsed - a) * ((d - i * SPLIT) / rd) : a;
  }

  /**
   * Classement du contre-la-montre au point `at` (par défaut, là où est l'utilisateur) : ceux qui y sont
   * passés, par temps ; puis ceux qui n'y sont pas encore (`pending`), par distance parcourue.
   */
  clmRanking(at = Math.max(0, Math.min(this.total, this.user.raced))): RankEntry[] {
    const fin = (finishT: number | null, startT: number) => (finishT === null ? null : finishT - startT);
    const rows: (RankEntry & { time: number | null })[] = this.racers.map((b) => {
      const elapsed = Math.max(0, this.t - b.startT!);
      const time = at >= this.total ? fin(b.finishT, b.startT!) : this.timeAt(b.splits!, b.raced, elapsed, at);
      return { id: b.id, name: b.name, jersey: b.jersey, kind: b.kind, raced: b.raced, finishT: fin(b.finishT, b.startT!), gapS: 0, time };
    });
    const uElapsed = Math.max(0, this.t - this.userStartT);
    const uTime = at >= this.total ? fin(this.user.finishT, this.userStartT) : this.timeAt(this.userSplits, this.user.raced, uElapsed, at);
    rows.push({ id: 'user', name: 'Vous', jersey: '', raced: this.user.raced, finishT: fin(this.user.finishT, this.userStartT), gapS: 0, time: uTime });
    const timed = rows.filter((r) => r.time !== null).sort((a, b) => a.time! - b.time!);
    const rest = rows.filter((r) => r.time === null).sort((a, b) => b.raced - a.raced);
    const best = timed[0]?.time ?? 0;
    return [...timed.map(({ time, ...r }) => ({ ...r, gapS: time! - best })), ...rest.map(({ time: _t, ...r }) => ({ ...r, pending: true }))];
  }

  /** Classement : arrivés d'abord (par temps), puis par distance ; écarts au premier en secondes. */
  ranking(): RankEntry[] {
    if (this.clm) return this.clmRanking();
    const list: (RankEntry & { v: number })[] = [
      ...this.racers.map((b) => ({ id: b.id, name: b.name, jersey: b.jersey, kind: b.kind, raced: b.raced, finishT: b.finishT, gapS: 0, v: b.speedKmh })),
      { id: 'user' as const, name: 'Vous', jersey: '', raced: this.user.raced, finishT: this.user.finishT, gapS: 0, v: this.user.speedKmh },
    ];
    list.sort((a, b) => (a.finishT !== null && b.finishT !== null ? a.finishT - b.finishT : a.finishT !== null ? -1 : b.finishT !== null ? 1 : b.raced - a.raced));
    const lead = list[0];
    for (const e of list) {
      if (e === lead) continue;
      const v = Math.max(4, e.v / 3.6);
      if (lead.finishT !== null) e.gapS = e.finishT !== null ? e.finishT - lead.finishT : this.t - lead.finishT + Math.max(0, this.total - e.raced) / v;
      else e.gapS = Math.max(0, lead.raced - e.raced) / v;
    }
    return list.map(({ v: _v, ...e }) => e);
  }

  /** Rang de l'utilisateur (1 = en tête). */
  userRank(rank = this.ranking()): number {
    return rank.findIndex((e) => e.id === 'user') + 1;
  }

  /** Classement final : temps d'arrivée estimé pour ceux qui ne sont pas encore arrivés. */
  finalRanking(): RankEntry[] {
    if (this.clm) {
      const list: RankEntry[] = this.racers.map((b) => {
        const v = b.speedKmh > 5 ? b.speedKmh / 3.6 : (b.estV ?? 8);
        const ft = b.finishT !== null ? b.finishT - b.startT! : Math.max(0, this.t - b.startT!) + Math.max(0, this.total - Math.max(0, b.raced)) / v;
        return { id: b.id, name: b.name, jersey: b.jersey, kind: b.kind, raced: b.raced, finishT: ft, gapS: 0 };
      });
      const uv = Math.max(4, this.user.speedKmh / 3.6);
      const uft = this.user.finishT !== null ? this.user.finishT - this.userStartT : Math.max(0, this.t - this.userStartT) + Math.max(0, this.total - this.user.raced) / uv;
      list.push({ id: 'user', name: 'Vous', jersey: '', raced: this.user.raced, finishT: uft, gapS: 0 });
      list.sort((a, b) => a.finishT! - b.finishT!);
      const t0 = list[0].finishT!;
      return list.map((e) => ({ ...e, gapS: e.finishT! - t0 }));
    }
    const list = this.ranking().map((e) => {
      if (e.finishT !== null) return e;
      const b = e.id === 'user' ? null : this.racers[e.id as number];
      const v = Math.max(4, (b ? b.speedKmh : this.user.speedKmh) / 3.6);
      return { ...e, finishT: this.t + Math.max(0, this.total - e.raced) / v };
    });
    list.sort((a, b) => a.finishT! - b.finishT!);
    const t0 = list[0].finishT!;
    return list.map((e) => ({ ...e, gapS: e.finishT! - t0 }));
  }

  /** Nombre de coureurs à moins de 2 s du premier (groupe de tête). */
  leadGroup(rank = this.ranking()): number {
    if (this.clm) return 1;
    return rank.filter((e) => e.finishT === null && e.gapS < 2).length;
  }
}

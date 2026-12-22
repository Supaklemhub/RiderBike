// RiderBike — course simulée (0.8.0) : page « Course » (réglages, engagés, palmarès) et
// surimpression de course dans le monde 3D (classement en direct, commentateur, compte à rebours,
// arrivée avec podium).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { COUNTS, formatGap, KIND_LABEL, LEVELS, makeField, ordinalShort, type PrimeKind, type Race, type RaceLevel, type RaceMode, type RaceSetup, type RankEntry } from '../app/race';
import type { SpeakerLine } from '../app/commentary';
import { profile } from '../app/profile';
import { course, COURSES, savedCourseId } from '../scene/course';
import { courseCards, courseMeta } from './course-cards';
import { fmt, h } from './dom';
import { savedQuality } from '../scene/quality';
import { voicePicker } from './voice-card';
import { generalClassification, jerseys, makeTour, nextStage, pointsClassification, STAGE_COUNTS, STAGE_LABEL, TOUR_KM, tourDone, type TourId, type Tour, type TourLength } from '../app/tour';

const KEY = 'riderbike.course-simulee';
const PALMARES = 'riderbike.course-palmares';

export interface RaceChoice extends RaceSetup {
  /** Tirage du peloton (noms, profils) : gardé jusqu'à « Autre peloton ». */
  seed: number;
  /** Tour à étapes : numéro de l'étape (0 = première). */
  stage?: number;
}

export function loadRaceSetup(): RaceChoice {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<RaceChoice>;
    return {
      laps: Math.max(1, Math.min(5, v.laps ?? 2)),
      count: COUNTS.includes(v.count ?? 0) ? v.count! : 12,
      level: v.level && v.level in LEVELS ? v.level : 'moyen',
      seed: v.seed ?? ((Math.random() * 1e9) | 0),
      mode: v.mode === 'clm' ? 'clm' : 'ligne',
    };
  } catch {
    return { laps: 2, count: 12, level: 'moyen', seed: 1, mode: 'ligne' };
  }
}

export function saveRaceSetup(s: RaceChoice): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Nombre d'adversaires retenu : 10 au plus en qualité basse (chaque coureur est un cycliste 3D). */
export function fieldSize(s: RaceSetup): number {
  return savedQuality() === 'basse' ? Math.min(10, s.count) : s.count;
}

export interface RaceResult {
  at: number;
  course: string;
  rank: number;
  field: number;
  km: number;
  level: RaceLevel;
  /** Contre-la-montre (0.8.5). */
  mode?: RaceMode;
  /** Maillots gardés jusqu'à l'arrivée (0.8.4). */
  green?: boolean;
  kom?: boolean;
  /** Tour à étapes terminé (0.14.0) : nombre d'étapes ; `rank` = place au général. */
  tour?: number;
  yellow?: boolean;
}

// ------------------------------------------------------------------ tour à étapes (0.14.0)

const TOUR = 'riderbike.tour';
const TOUR_SETUP = 'riderbike.tour-reglages';

export function loadTour(): Tour | null {
  try {
    const v = JSON.parse(localStorage.getItem(TOUR) ?? 'null') as Tour | null;
    return v && v.v === 1 && Array.isArray(v.stages) && Array.isArray(v.results) ? v : null;
  } catch {
    return null;
  }
}

export function saveTour(t: Tour | null): void {
  if (t) localStorage.setItem(TOUR, JSON.stringify(t));
  else localStorage.removeItem(TOUR);
}

function loadTourSetup(): { n: number; length: TourLength } {
  try {
    const v = JSON.parse(localStorage.getItem(TOUR_SETUP) ?? '{}') as { n?: number; length?: TourLength };
    return { n: STAGE_COUNTS.includes(v.n ?? 0) ? v.n! : 3, length: v.length && v.length in TOUR_KM ? v.length : 'moyen' };
  } catch {
    return { n: 3, length: 'moyen' };
  }
}

/** Noms et maillots du peloton d'un tour (même tirage à chaque étape). */
export function tourNames(t: Tour): (id: TourId) => { name: string; jersey: string } {
  const field = makeField({ laps: 1, count: t.count, level: t.level }, t.seed);
  return (id) => (id === 'user' ? { name: 'Vous', jersey: '' } : { name: field[id]?.name ?? '?', jersey: field[id]?.jersey ?? '#888' });
}

function courseName(id: string): string {
  return COURSES.find((c) => c.id === id)?.nom ?? id;
}

/** Temps de tour : « 1 h 02 min 05 » ou « 42 min 10 ». */
function longClock(s: number): string {
  const t = Math.max(0, Math.round(s));
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return hh ? `${hh} h ${String(mm).padStart(2, '0')} min ${ss}` : `${mm} min ${ss}`;
}

/** Classement général (les premiers et l'utilisateur), avec maillots. */
export function gcTable(t: Tour, top = 5): HTMLElement {
  const gc = generalClassification(t);
  const who = tourNames(t);
  const j = jerseys(t);
  const me = gc.findIndex((e) => e.id === 'user');
  const rows = gc.map((e, k) => ({ e, k })).filter(({ k }) => k < top || k === me);
  return h(
    'div',
    { class: 'tour-gc' },
    ...rows.map(({ e, k }) =>
      h(
        'div',
        { class: `rr-row ${e.id === 'user' ? 'you' : ''}` },
        h('b', {}, String(k + 1)),
        h('i', { style: e.id === 'user' ? '' : `background:${who(e.id).jersey}` }),
        h('span', {}, who(e.id).name, e.id === j.yellow ? h('i', { class: 'rj y', title: 'maillot jaune' }) : null, e.id === j.green ? h('i', { class: 'rj g', title: 'maillot vert' }) : null, e.id === j.kom ? h('i', { class: 'rj k', title: 'maillot à pois' }) : null),
        h('small', {}, k === 0 ? longClock(e.time) : formatGap(e.gapS) || 'm.t.'),
      ),
    ),
  );
}

/** Maillots du tour : porteurs et points. */
function tourJerseys(t: Tour): HTMLElement | null {
  const who = tourNames(t);
  const line = (cls: string, label: string, list: [TourId, number][]) =>
    list.length ? h('div', { class: `rr-jersey ${list[0][0] === 'user' ? 'you' : ''}` }, h('i', { class: `rj ${cls}` }), h('span', {}, `${label} : ${who(list[0][0]).name} (${list[0][1]} pts)`)) : null;
  const g = line('g', 'Maillot vert', pointsClassification(t, 'points'));
  const k = line('k', 'Maillot à pois', pointsClassification(t, 'kom'));
  return g || k ? h('div', { class: 'rr-jerseys' }, g, k) : null;
}

function tourCard(ctx: RaceCtx, s: RaceChoice): HTMLElement {
  const t = loadTour();
  if (!t) {
    const ts = loadTourSetup();
    const set = (q: Partial<typeof ts>) => {
      localStorage.setItem(TOUR_SETUP, JSON.stringify({ ...ts, ...q }));
      ctx.render(true);
    };
    const create = () => {
      saveTour(makeTour(ts.n, ts.length, s.level, fieldSize(s), s.seed, COURSES.filter((c) => c.id !== 'collines')));
      ctx.render(true);
    };
    return h(
      'div',
      { class: 'card tour-card' },
      h('div', { class: 'eyebrow' }, 'Tour à étapes'),
      h('h3', {}, 'Plusieurs jours, un seul vainqueur'),
      h('p', { class: 'hint' }, 'Une étape par sortie, sur des parcours différents, contre le même peloton. Classement général au temps (bonifications de 10, 6 et 4 s à l’arrivée), maillots jaune, vert et à pois, fatigue qui s’accumule chez les adversaires. Le niveau et le peloton sont ceux des réglages ci-dessous.'),
      h('div', { class: 'field' }, h('span', {}, 'Étapes'), h('div', { class: 'row' }, ...STAGE_COUNTS.map((n) => h('button', { class: `chip ${n === ts.n ? 'on' : ''}`, onclick: () => set({ n }) }, String(n))))),
      h(
        'div',
        { class: 'field' },
        h('span', {}, 'Longueur des étapes'),
        h('div', { class: 'row' }, ...(Object.keys(TOUR_KM) as TourLength[]).map((l) => h('button', { class: `chip ${l === ts.length ? 'on' : ''}`, onclick: () => set({ length: l }) }, `${l === 'court' ? 'Courtes' : l === 'moyen' ? 'Moyennes' : 'Longues'} · ~${TOUR_KM[l]} km`))),
      ),
      h('div', { class: 'card-foot' }, h('button', { class: 'btn', onclick: create }, 'Créer le tour')),
    );
  }
  const done = tourDone(t);
  const next = nextStage(t);
  const k = t.results.length;
  let abandon = false;
  const quit = h('button', {
    class: 'btn ghost',
    onclick: () => {
      if (done || abandon) {
        saveTour(null);
        ctx.render(true);
        return;
      }
      abandon = true;
      quit.textContent = 'Confirmer l’abandon';
      window.setTimeout(() => {
        abandon = false;
        quit.textContent = 'Abandonner le tour';
      }, 6000);
    },
  }, done ? 'Nouveau tour' : 'Abandonner le tour');
  const me = generalClassification(t).findIndex((e) => e.id === 'user') + 1;
  const title = done ? (me === 1 ? 'Vous remportez le tour !' : `Tour terminé : ${ordinalShort(me)} au général`) : `Étape ${k + 1} sur ${t.stages.length}`;
  return h(
    'div',
    { class: `card tour-card ${done ? 'done' : ''}` },
    h('div', { class: 'eyebrow' }, `Tour à étapes · ${LEVELS[t.level].label.toLowerCase()} · ${t.count + 1} coureurs`),
    h('h3', {}, title),
    h(
      'div',
      { class: 'tour-stages' },
      ...t.stages.map((st, i) => {
        const r = t.results[i];
        const place = r ? r.order.indexOf('user') + 1 : 0;
        return h(
          'div',
          { class: `ts-item ${i === k ? 'next' : r ? 'done' : ''}` },
          h('b', {}, String(i + 1)),
          h('span', {}, h('em', {}, STAGE_LABEL[st.kind]), courseName(st.course)),
          h('small', {}, r ? `${ordinalShort(place)}` : `${fmt(st.km, 0)} km${st.laps > 1 ? ` · ${st.laps} tours` : ''}`),
        );
      }),
    ),
    k ? h('div', { class: 'sec-sub' }, done ? 'Classement général final' : 'Classement général') : null,
    k ? gcTable(t) : null,
    k ? tourJerseys(t) : null,
    h('div', { class: 'card-foot' }, next ? h('button', { class: 'btn big', onclick: () => ctx.startStage(t) }, `▶ Étape ${k + 1} : ${STAGE_LABEL[next.kind].toLowerCase()}`) : null, quit),
  );
}

export function loadPalmares(): RaceResult[] {
  try {
    const v = JSON.parse(localStorage.getItem(PALMARES) ?? '[]') as RaceResult[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function addPalmares(r: RaceResult): void {
  const all = [r, ...loadPalmares()].slice(0, 50);
  localStorage.setItem(PALMARES, JSON.stringify(all));
}

export interface RaceCtx {
  render: (now?: boolean) => void;
  chooseCourse: (id: string) => void;
  start: (s: RaceChoice) => void;
  /** Départ de l'étape suivante du tour (parcours de l'étape chargé d'abord). */
  startStage: (t: Tour) => void;
  /** Revenir à la sortie en cours (monde 3D). */
  resume: () => void;
  rideActive: () => boolean;
}

const KIND_ICON: Record<string, string> = { grimpeur: '⛰', rouleur: '➜', sprinteur: '⚡', puncheur: '✸' };

/** Page « Course ». */
export function raceView(ctx: RaceCtx): HTMLElement {
  if (ctx.rideActive()) {
    return h('div', { class: 'card hero' }, h('h2', {}, 'Une sortie est en cours'), h('p', { class: 'hint' }, 'Terminez-la avant de prendre le départ d’une course.'), h('button', { class: 'btn big', onclick: () => ctx.resume() }, 'Revenir à la sortie'));
  }
  const s = loadRaceSetup();
  const set = (q: Partial<RaceChoice>) => {
    saveRaceSetup({ ...s, ...q });
    ctx.render(true);
  };
  const cur = savedCourseId();
  const info = COURSES.find((c) => c.id === cur) ?? COURSES[0];
  const loaded = (course().real?.id ?? 'collines') === cur;
  const loop = !loaded || course().closed;
  const laps = loop ? s.laps : 1;
  const km = loaded ? (loop ? laps * course().length : course().length - 38) / 1000 : laps * info.km;
  const n = fieldSize(s);
  const field = makeField({ ...s, count: n }, s.seed);
  const chips = <T>(opts: T[], curV: T, label: (v: T) => string, pick: (v: T) => void) =>
    h('div', { class: 'row' }, ...opts.map((v) => h('button', { class: `chip ${v === curV ? 'on' : ''}`, onclick: () => pick(v) }, label(v))));
  const clm = s.mode === 'clm';
  const pal = loadPalmares();
  const wins = pal.filter((r) => r.rank === 1).length;
  const podiums = pal.filter((r) => r.rank <= 3).length;
  return h(
    'div',
    { class: 'race-page' },
    h(
      'div',
      { class: 'card hero race-hero' },
      h('div', { class: 'eyebrow' }, 'Course simulée'),
      h('h2', {}, 'Prenez le départ !'),
      h('p', { class: 'hint' }, clm
        ? 'Contre-la-montre : départs toutes les 30 secondes, seul face au chrono, sans aspiration. La moitié des coureurs est déjà en route devant vous ; temps comparés aux pointages.'
        : 'Un peloton de coureurs fictifs, chacun avec son profil : ça frotte, ça attaque dans les côtes, ça sprinte pour la gagne. Sprints intermédiaires, sommets à points, classement en direct et commentateur au micro.'),
    ),
    h(
      'div',
      { class: 'card go-card race-go' },
      h('div', {}, h('div', { class: 'eyebrow' }, 'Prêt ?'), h('h3', {}, `${info.nom}`), h('div', { class: 'hint' }, `${courseMeta(info)} · ${LEVELS[s.level].label.toLowerCase()} · ${clm ? 'contre-la-montre, départs toutes les 30 s' : 'départ arrêté, compte à rebours'}`)),
      h('button', { class: 'btn big', onclick: () => ctx.start({ ...s, laps }) }, '▶ Prendre le départ'),
    ),
    tourCard(ctx, s),
    h('div', { class: 'sec-head' }, h('h2', {}, 'Réglages de la course')),
    h(
      'div',
      { class: 'card setup race-setup' },
      h(
        'div',
        { class: 'field' },
        h('span', {}, 'Type de course'),
        h('div', { class: 'row pace-row' },
          h('button', { class: `chip pace ${!clm ? 'on' : ''}`, onclick: () => set({ mode: 'ligne' }) }, h('b', {}, 'Course en ligne'), h('small', {}, 'peloton, aspiration, sprints et sommets')),
          h('button', { class: `chip pace ${clm ? 'on' : ''}`, onclick: () => set({ mode: 'clm' }) }, h('b', {}, 'Contre-la-montre'), h('small', {}, 'seul face au chrono, pointages'))),
      ),
      h('div', { class: 'field' }, h('span', {}, 'Tours'), loop ? chips([1, 2, 3, 4, 5], s.laps, (v) => String(v), (v) => set({ laps: v })) : h('div', { class: 'hint' }, 'Aller simple : de la ligne de départ à l’arrivée.')),
      h('div', { class: 'field' }, h('span', {}, clm ? 'Concurrents' : 'Adversaires'), chips(COUNTS, s.count, (v) => String(v), (v) => set({ count: v }))),
      h(
        'div',
        { class: 'field' },
        h('span', {}, 'Niveau'),
        h('div', { class: 'row pace-row' }, ...(Object.keys(LEVELS) as RaceLevel[]).map((l) => h('button', { class: `chip pace ${l === s.level ? 'on' : ''}`, onclick: () => set({ level: l }) }, h('b', {}, LEVELS[l].label), h('small', {}, `${Math.round(LEVELS[l].share * profile.ftp)} W · ${LEVELS[l].hint.replace('peloton à ', '')}`)))),
      ),
      voicePicker('speaker'),
      h('p', { class: 'hint' }, `${info.nom} · ${fmt(km, 1)} km${loop && laps > 1 ? ` (${laps} tours)` : ''} · ${n + 1} coureurs au départ${clm ? ', vous partez au milieu' : ''}${n < s.count ? ' (10 adversaires au plus en qualité basse)' : ''}.`),
    ),
    h('div', { class: 'sec-head' }, h('h2', {}, 'Les engagés'), h('button', { class: 'btn ghost', onclick: () => set({ seed: (Math.random() * 1e9) | 0 }) }, 'Autre peloton')),
    h(
      'div',
      { class: 'card race-field' },
      ...field.map((b) => h('div', { class: 'rf-item' }, h('i', { class: 'rf-dot', style: `background:${b.jersey}` }), h('span', { class: 'rf-name' }, b.name), h('span', { class: `rf-kind k-${b.kind}` }, `${KIND_ICON[b.kind]} ${KIND_LABEL[b.kind]}`))),
      h('p', { class: 'hint rf-hint' }, 'Grimpeurs : redoutables en côte. Rouleurs : costauds sur le plat. Sprinteurs : imbattables dans les 400 derniers mètres. Puncheurs : attaquent dans les bosses.'),
    ),
    pal.length
      ? h(
          'div',
          { class: 'card race-pal' },
          h('h3', {}, 'Palmarès'),
          h('div', { class: 'rp-tiles' }, h('div', {}, h('b', {}, String(pal.length)), h('small', {}, pal.length > 1 ? 'courses' : 'course')), h('div', {}, h('b', {}, String(wins)), h('small', {}, wins > 1 ? 'victoires' : 'victoire')), h('div', {}, h('b', {}, String(podiums)), h('small', {}, podiums > 1 ? 'podiums' : 'podium'))),
          ...pal.slice(0, 5).map((r) => h('div', { class: 'rp-line' }, h('b', { class: r.rank <= 3 ? `med m${r.rank}` : '' }, ordinalShort(r.rank)), h('span', {}, `/${r.field} · ${r.tour ? `Tour (${r.tour} étapes), général · ` : r.mode === 'clm' ? 'CLM · ' : ''}${r.course} · ${fmt(r.km, 1)} km`, r.yellow ? h('i', { class: 'rj y', title: 'maillot jaune' }) : null, r.green ? h('i', { class: 'rj g', title: 'maillot vert' }) : null, r.kom ? h('i', { class: 'rj k', title: 'maillot à pois' }) : null), h('small', {}, new Date(r.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })))),
        )
      : null,
    h('div', { class: 'sec-head' }, h('h2', {}, 'Changer de parcours')),
    courseCards(cur, (id) => ctx.chooseCourse(id), true),
  );
}

// ------------------------------------------------------------------ surimpression de course

/** Surimpression : classement (haut gauche), bandeau du commentateur, compte à rebours, arrivée. */
export class RaceHud {
  readonly board = h('div', { class: 'r-board' });
  readonly speaker = h('div', { class: 'r-speaker' });
  readonly count = h('div', { class: 'r-count' });
  readonly result = h('div', { class: 'r-result' });
  readonly reserve = h('div', { class: 'w-draft r-reserve' }, h('span', {}, 'Réserve'), h('i', {}));
  private speakerTimer = 0;
  private lastCount = '';
  /** Tour à étapes : porteurs des maillots du tour (au lieu de ceux de la course du jour). */
  tour: { yellow: number | 'user' | null; green: number | 'user' | null; kom: number | 'user' | null } | null = null;

  constructor(private race: Race) {
    this.result.style.display = 'none';
    this.count.style.display = 'none';
  }

  /** Classement en direct : le premier, puis les places autour de l'utilisateur (7 lignes au plus). */
  update(rank: RankEntry[], toGo: number, lap: number, laps: number): void {
    const me = rank.findIndex((e) => e.id === 'user');
    // Écran bas (téléphone en paysage) : seulement celui de devant, vous et celui de derrière,
    // pour ne pas recouvrir les chiffres en dessous.
    const compact = window.innerHeight < 520;
    const show = new Set<number>(compact ? [] : [0, 1, 2]);
    const around = compact ? 1 : 2;
    for (let k = me - around; k <= me + around; k++) if (k >= 0 && k < rank.length) show.add(k);
    const rows: HTMLElement[] = [];
    const green = this.tour ? this.tour.green : this.race.leaderOf('sprint');
    const kom = this.tour ? this.tour.kom : this.race.leaderOf('kom');
    const yellow = this.tour?.yellow ?? null;
    let prev = -1;
    for (const k of [...show].sort((a, b) => a - b).slice(0, 8)) {
      if (prev >= 0 && k > prev + 1) rows.push(h('div', { class: 'rb-gap' }, '···'));
      prev = k;
      const e = rank[k];
      const you = e.id === 'user';
      rows.push(
        h(
          'div',
          { class: `rb-row ${you ? 'you' : ''} ${k < 3 ? `p${k + 1}` : ''}` },
          h('b', {}, String(k + 1)),
          h('i', { style: you ? '' : `background:${e.jersey}` }),
          h('span', {}, you ? 'Vous' : e.name, e.id === yellow ? h('i', { class: 'rj y' }) : null, e.id === green ? h('i', { class: 'rj g' }) : null, e.id === kom ? h('i', { class: 'rj k' }) : null),
          h('small', {}, e.pending ? '…' : e.finishT !== null ? '🏁' : k === 0 ? '' : formatGap(e.gapS) || 'm.t.'),
        ),
      );
    }
    const flamme = toGo <= 1000 && toGo > 0;
    // Prochaine ligne à points (moins de 5 km) : sprint intermédiaire ou sommet.
    const raced = this.race.total - toGo;
    const next = this.race.nextPrime(raced);
    const inM = next ? next.at - raced : Infinity;
    const chk = this.race.clm ? this.race.checks.findIndex((c) => c > raced) : -1;
    const checkLine = chk >= 0 ? h('div', { class: 'rb-prime check' }, `Pointage ${chk + 1} · ${fmt((this.race.checks[chk] - raced) / 1000, 1)} km`) : null;
    const primeLine = next && inM < 5000 && next.at < this.race.total - 1 ? h('div', { class: `rb-prime ${next.kind}` }, h('i', { class: `rj ${next.kind === 'sprint' ? 'g' : 'k'}` }), `${next.kind === 'sprint' ? 'Sprint' : 'Sommet'} · ${inM < 1000 ? `${Math.round(inM / 10) * 10} m` : `${fmt(inM / 1000, 1)} km`}`) : null;
    this.board.classList.toggle('compact', compact);
    this.board.replaceChildren(
      h(
        'div',
        { class: 'rb-head' },
        h('div', { class: 'rb-pos' }, h('b', {}, ordinalShort(me + 1)), h('small', {}, this.race.clm ? `/${rank.filter((e) => !e.pending).length}` : `/${rank.length}`)),
        h(
          'div',
          { class: 'rb-info' },
          laps > 1 ? h('div', {}, `Tour ${Math.min(lap, laps)}/${laps}`) : null,
          h('div', { class: flamme ? 'flamme' : '' }, toGo <= 0 ? 'Arrivé' : flamme ? `Flamme rouge · ${Math.round(toGo)} m` : `Reste ${fmt(toGo / 1000, toGo < 10000 ? 1 : 0)} km`),
          primeLine,
          checkLine,
        ),
      ),
      ...rows,
    );
  }

  /** Bandeau « en direct » du commentateur (7 s). */
  say(l: SpeakerLine): void {
    this.speaker.replaceChildren(h('span', { class: 'rs-tag' }, 'EN DIRECT'), h('span', { class: 'rs-t' }, l.text));
    this.speaker.className = `r-speaker ${l.kind}`;
    void this.speaker.offsetWidth;
    this.speaker.className = `r-speaker ${l.kind} show`;
    clearTimeout(this.speakerTimer);
    this.speakerTimer = window.setTimeout(() => this.speaker.classList.remove('show'), 7000);
  }

  /** Compte à rebours : « Prêts ? », 3, 2, 1, « Partez ! » ; renvoie le texte s'il vient de changer. */
  countdown(t: number): string | null {
    let txt = '';
    if (t < -3) txt = 'Prêts ?';
    else if (t < 0) txt = String(Math.ceil(-t));
    else if (t < 1.6) txt = 'Partez !';
    this.count.style.display = txt ? '' : 'none';
    if (txt === this.lastCount) return null;
    this.lastCount = txt;
    if (!txt) return null;
    this.count.textContent = txt;
    this.count.className = 'r-count';
    void this.count.offsetWidth;
    this.count.className = `r-count pop ${txt === 'Partez !' ? 'go' : ''}`;
    return txt;
  }

  setReserve(f: number): void {
    this.reserve.style.opacity = this.race.started && !this.race.over ? '1' : '0';
    const bar = this.reserve.lastChild as HTMLElement;
    bar.style.width = `${Math.round(f * 100)}%`;
    bar.style.background = f < 0.2 ? '#ff5a4e' : f < 0.5 ? '#f3d37a' : '';
  }

  /** Arrivée : podium et classement complet ; `done` enregistre la sortie (bouton ou au bout de 25 s). */
  showResult(final: RankEntry[], courseName: string, done: () => void): void {
    const me = final.findIndex((e) => e.id === 'user') + 1;
    const title = me === 1 ? 'Victoire !' : me <= 3 ? `${ordinalShort(me)} · sur le podium !` : `${ordinalShort(me)} sur ${final.length}`;
    const step = (k: number) => {
      const e = final[k];
      if (!e) return h('div', {});
      const you = e.id === 'user';
      return h('div', { class: `rr-step s${k + 1} ${you ? 'you' : ''}` }, h('div', { class: 'rr-name' }, you ? 'Vous' : e.name), h('i', { style: you ? '' : `background:${e.jersey}` }), h('div', { class: 'rr-block' }, String(k + 1)));
    };
    const winT = final[0].finishT ?? 0;
    const btn = h('button', { class: 'chip big', onclick: () => done() }, 'Voir le bilan et enregistrer');
    this.result.replaceChildren(
      h('div', { class: 'rr-card' },
        h('div', { class: 'rr-t' }, title),
        h('div', { class: 'rr-s' }, courseName),
        h('div', { class: 'rr-podium' }, step(1), step(0), step(2)),
        h(
          'div',
          { class: 'rr-table' },
          ...final.map((e, k) =>
            h('div', { class: `rr-row ${e.id === 'user' ? 'you' : ''}` }, h('b', {}, String(k + 1)), h('i', { style: e.id === 'user' ? '' : `background:${e.jersey}` }), h('span', {}, e.id === 'user' ? 'Vous' : e.name), h('small', {}, k === 0 ? clock(winT) : formatGap(e.gapS) || 'm.t.')),
          ),
        ),
        jerseyLine(this.race),
        h('div', { class: 'rr-n' }),
        h('div', { class: 'wf-btns' }, btn),
      ),
    );
    this.result.style.display = '';
  }

  /** Petit résumé gardé dans la page « Bravo ». */
  static summary(final: RankEntry[], race?: Race): HTMLElement {
    const me = final.findIndex((e) => e.id === 'user') + 1;
    return h(
      'div',
      { class: 'race-sum' },
      h('div', { class: 'rs-head' }, h('b', {}, me === 1 ? '🏆 Victoire !' : `${ordinalShort(me)} sur ${final.length}`), h('small', {}, 'course simulée')),
      ...final.slice(0, 5).map((e, k) => h('div', { class: `rr-row ${e.id === 'user' ? 'you' : ''}` }, h('b', {}, String(k + 1)), h('i', { style: e.id === 'user' ? '' : `background:${e.jersey}` }), h('span', {}, e.id === 'user' ? 'Vous' : e.name), h('small', {}, k === 0 ? '' : formatGap(e.gapS) || 'm.t.'))),
      me > 5 ? h('div', { class: 'rr-row you' }, h('b', {}, String(me)), h('i', {}), h('span', {}, 'Vous'), h('small', {}, formatGap(final[me - 1].gapS))) : null,
      race ? jerseyLine(race) : null,
    );
  }
}

/** Maillots de la course : porteur et points, plus les points de l'utilisateur s'il ne porte pas le maillot. */
function jerseyLine(race: Race): HTMLElement | null {
  const part = (kind: PrimeKind, label: string, cls: string) => {
    if (!race.primes.some((p) => p.kind === kind)) return null;
    const pts = race.points(kind);
    const who = race.leaderOf(kind);
    const mine = pts.get('user') ?? 0;
    const name = who === null ? 'personne' : who === 'user' ? 'Vous' : race.racers[who].name;
    const extra = who !== 'user' && mine > 0 ? ` · vous : ${mine} pt${mine > 1 ? 's' : ''}` : '';
    return h('div', { class: `rr-jersey ${who === 'user' ? 'you' : ''}` }, h('i', { class: `rj ${cls}` }), h('span', {}, `${label} : ${name}${who !== null ? ` (${pts.get(who)} pts)` : ''}${extra}`));
  };
  const g = part('sprint', 'Maillot vert', 'g');
  const k = part('kom', 'Maillot à pois', 'k');
  return g || k ? h('div', { class: 'rr-jerseys' }, g, k) : null;
}

function clock(s: number): string {
  const t = Math.max(0, Math.round(s));
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = t % 60;
  return hh ? `${hh} h ${String(mm).padStart(2, '0')}` : `${mm} min ${String(ss).padStart(2, '0')}`;
}

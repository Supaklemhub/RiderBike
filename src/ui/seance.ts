import { clearQuality, saveQuality, savedQuality, ultraAllowed, type QualityName } from '../scene/quality';
// RiderBike — onglets « Séance » et « Réglages ».
// SPDX-License-Identifier: AGPL-3.0-or-later

import { live } from '../app/live';
import { profile, updateProfile } from '../app/profile';
import { allRides, discardPending, pendingRide, ride, saveRecord, type CurrentRide, type RideRecord } from '../app/ride';
import { loadPartners, PACES, savePartners } from '../app/partners';
import { COURSES, savedCourseId } from '../scene/course';
import { courseCards, courseHero, courseMeta, courseMinutes, DISTANCE_FILTERS, DURATION_FILTERS } from './course-cards';
import { agoLabel, groupBySector, lastRidden, sectorOf, SORT_LABEL, sortCourses, type SortMode } from '../app/catalog';
import { formatMinutes } from '../app/estimate';
import { slider } from './slide';
import { pageHero, workoutArt } from './hero';
import { rideDetail } from './ride-detail';
import { showCongrats } from './congrats';
import type { PartnerSetup } from '../scene/bots';
import { intervalsReady, recordStats, sendToIntervals, shareFit } from '../app/export';
import { formatDuration, session } from '../app/session';
import { unlockAudio } from '../app/speech';
import { log } from '../ble/log';
import { CAP_ENDURANCE } from '../app/hrcap';
import { KPIS, loadKpis, saveKpi, type KpiId } from '../app/kpis';
import { refreshAccueil } from './accueil';
import { loadIntervals, loadPlanned, plannedWorkouts, saveIntervals, testIntervals, type PlannedWorkout } from '../net/intervals';
import { enableWakeLock } from '../platform/wakelock';
import { LIBRARY } from '../workout/library';
import { zoneBars } from './accueil';
import { parseErgMrc } from '../workout/erg';
import { formatClock, KIND_LABEL, totalDuration, workoutTss, zoneColor, type Workout } from '../workout/model';
import { parseZwo } from '../workout/zwo';
import { fmt, h } from './dom';
import { workoutChart } from './workout-chart';
import { backupCard } from './backup-card';
import { voiceCard } from './voice-card';
import { FTP_TEST_LABEL, ftpFromTest, testOf } from '../app/ftp-test';
import { monthStart, totals, weekStart, type RideBrief } from '../app/history';
import { idbDelete } from '../platform/storage';
import { creditFinished } from './xp';
import { pending as xpPending, currentBuild, frameOf, progress, wheelOf } from '../app/garage';

export interface SeanceCtx {
  render: (now?: boolean) => void;
  togglePause: () => Promise<void>;
  changeIntensity: (d: number) => void;
  /** Ouvre le monde 3D. */
  openWorld: () => void;
  /** Change de parcours (décor du monde 3D). */
  chooseCourse: (id: string) => void;
  /** Survol du parcours choisi (monde 3D, sans rouler). */
  flyover: () => void;
  /** Va à une autre page (Parcours, Réglages…). */
  go: (tab: 'parcours' | 'seance' | 'reglages' | 'capteurs' | 'cycliste') => void;
}

// ------------------------------------------------------------------ état de l'écran

let selected: Workout | null = null;
let planned: PlannedWorkout[] | null = null;
let plannedMsg = '';
let busy = false;
let pending: CurrentRide | undefined;
let confirmEnd = false;
let lastSummary = '';
let testMsg = '';
let intervalsFtp: number | undefined;

export async function checkPending(ctx: SeanceCtx): Promise<boolean> {
  pending = await pendingRide();
  if (pending && pending.samples.length < 10 && !pending.workout) {
    await discardPending();
    pending = undefined;
  }
  // Sortie laissée en cours (appli fermée sans « Terminer ») depuis plus de 10 min :
  // enregistrée et envoyée d'office, pour ne jamais la perdre.
  if (pending && Date.now() - pending.savedAt > 10 * 60_000) {
    const p = pending;
    pending = undefined;
    await discardPending();
    if (p.samples.length >= 60) {
      const rec = await saveRecord(p, false);
      log(`Sortie interrompue enregistrée d'office (${Math.round(rec.durationS / 60)} min)`);
      lastRide = rec;
      ridesList = null;
      ctx.render(true);
      if (intervalsReady()) await send(ctx, rec);
      return true;
    }
  }
  ctx.render(true);
  void retryUnsent(ctx);
  return !!pending;
}

/** Renvoie vers Intervals.icu les sorties des 14 derniers jours qui n'y sont pas encore. */
async function retryUnsent(ctx: SeanceCtx): Promise<void> {
  if (!intervalsReady()) return;
  const rides = await allRides().catch(() => [] as RideRecord[]);
  for (const r of rides) {
    if (r.intervalsId || Date.now() - r.startedAt > 14 * 86_400_000 || sendState.has(r.id)) continue;
    log(`Envoi en attente : ${r.name} du ${new Date(r.startedAt).toLocaleString('fr-FR')}`);
    await send(ctx, r);
  }
}

/** Sélectionne une séance (aperçu détaillé dans l'onglet Séance). */
export function selectWorkout(w: Workout): void {
  selected = w;
}

export function startRide(ctx: SeanceCtx, w: Workout | null, inWorld = false): void {
  unlockAudio();
  void enableWakeLock();
  confirmEnd = false;
  lastSummary = '';
  lastRide = null;
  ride.start(w);
  if (inWorld) ctx.openWorld();
  ctx.render(true);
}

export async function finishRide(ctx: SeanceCtx, save: boolean, extra: HTMLElement | null = null): Promise<void> {
  const demo = ride.demo;
  const rec = await ride.finish(save);
  forgetRidden();
  confirmEnd = false;
  selected = null;
  lastRide = rec;
  lastSummary = rec ? '' : demo ? 'Démo terminée : rien n’est enregistré (ce n’était pas une vraie sortie).' : save ? 'Sortie trop courte (moins d’une minute roulée) : non enregistrée.' : 'Sortie abandonnée.';
  ridesList = null;
  ctx.render(true);
  // Page « Bravo » : envoi vers Intervals.icu proposé, Oui par défaut (Cycling Coach la récupère ensuite).
  // XP de la sortie (effort, difficulté du parcours, bonus de course) et déblocages (0.8.8).
  const gain = rec ? creditFinished(rec) : null;
  const more = rec ? (ftpOffer(ctx, rec) ?? extra) : null;
  if (!rec) xpPending.race = null;
  if (rec) showCongrats(rec, recordStats(rec), intervalsReady(), (r) => send(ctx, r, true), () => ctx.render(true), gain || more ? h('div', {}, gain, more) : null);
}

let lastRide: RideRecord | null = null;
/** État de l'envoi vers Intervals.icu, par sortie. */
const sendState = new Map<string, string>();

async function send(ctx: SeanceCtx, rec: RideRecord, rethrow = false): Promise<void> {
  sendState.set(rec.id, 'Envoi vers Intervals.icu…');
  ctx.render(true);
  try {
    await sendToIntervals(rec);
    sendState.set(rec.id, '✓ Envoyée sur Intervals.icu');
  } catch (e) {
    const m = (e as Error).message;
    log(`Envoi de la sortie : ${m}`);
    sendState.set(rec.id, `Envoi impossible : ${m}`);
    if (rethrow) { ctx.render(true); throw e; }
  }
  ctx.render(true);
}

function sendLine(ctx: SeanceCtx, rec: RideRecord): HTMLElement {
  const st = sendState.get(rec.id) ?? (rec.intervalsId ? '✓ Envoyée sur Intervals.icu' : intervalsReady() ? 'Pas encore envoyée' : 'Clé Intervals.icu absente (Réglages) : pas d’envoi');
  const busy = st.startsWith('Envoi vers');
  return h(
    'div',
    { class: 'row' },
    h('span', { class: `hint ${st.startsWith('Envoi impossible') ? 'warn-text' : ''}` }, st),
    !rec.intervalsId && !busy && intervalsReady() ? h('button', { class: 'btn ghost', onclick: () => void send(ctx, rec) }, st.startsWith('Envoi impossible') ? 'Réessayer' : 'Envoyer') : null,
    h('button', { class: 'btn ghost', onclick: () => void shareFit(rec).catch((e) => log(`Fichier .fit : ${(e as Error).message}`)) }, 'Fichier .fit'),
  );
}

/** Fin d'un test FTP : nouvelle FTP proposée (à enregistrer d'un appui). */
function ftpOffer(ctx: SeanceCtx, rec: RideRecord): HTMLElement | null {
  const test = testOf(rec.workoutName);
  if (!test) return null;
  const res = ftpFromTest(test, rec.samples.map((s) => s.p));
  if (!res) return h('div', { class: 'ftp-offer' }, h('b', {}, FTP_TEST_LABEL[test]), h('p', { class: 'hint' }, test === 'rampe' ? 'Test trop court pour estimer la FTP (au moins une minute d’effort).' : 'Test trop court pour estimer la FTP (il faut 20 minutes d’effort).'));
  const box = h('div', { class: 'ftp-offer' });
  const paint = () => {
    const same = profile.ftp === res.ftp;
    box.replaceChildren(
      h('div', { class: 'eyebrow' }, `${FTP_TEST_LABEL[test]} · ${test === 'rampe' ? 'meilleure minute' : 'meilleures 20 min'} ${res.measured} W`),
      h('div', {}, 'FTP estimée ', h('span', { class: 'ftp-big' }, `${res.ftp} W`), h('span', { class: 'hint' }, ` · actuelle ${profile.ftp} W${same ? '' : ` (${res.ftp > profile.ftp ? '+' : ''}${res.ftp - profile.ftp} W)`}`)),
      same
        ? h('p', { class: 'hint' }, '✓ C’est votre FTP. Pensez à la mettre aussi dans Intervals.icu / Cycling Coach.')
        : h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { updateProfile({ ftp: res.ftp }); log(`FTP mise à jour après le test : ${res.ftp} W`); paint(); ctx.render(true); } }, `Enregistrer ${res.ftp} W comme FTP`)),
    );
  };
  paint();
  return box;
}

/** Bilan de la sortie terminée, avec les mêmes indicateurs que les applis d'analyse. */
function rideSummary(ctx: SeanceCtx, rec: RideRecord): HTMLElement {
  const st = recordStats(rec);
  const m = (label: string, value: string, unit = '') => h('div', { class: 'metric' }, h('div', { class: 'm-label' }, label), h('div', { class: 'm-value' }, value, h('span', { class: 'm-unit' }, unit)));
  return h(
    'div',
    { class: 'card accent' },
    h('h3', {}, `Sortie terminée · ${rec.name}`, ' ', h('button', { class: 'link', onclick: () => { detailRide = rec; ctx.render(true); window.scrollTo(0, 0); } }, 'Détail ›')),
    rec.courseName ? h('p', { class: 'hint' }, rec.courseName) : null,
    h(
      'div',
      { class: 'grid metrics' },
      m('Durée', formatDuration(st.durationS)),
      m('Distance', fmt(st.distanceM / 1000, 1), ' km'),
      m('Charge', st.tss !== undefined ? String(st.tss) : '—', ' TSS'),
      m('Puissance normalisée', String(st.normalizedPower), ' W'),
      m('Puissance moyenne', String(st.avgPower), ' W'),
      m('Intensité', st.intensity !== undefined ? fmt(st.intensity, 2) : '—', ' IF'),
      m('FC moyenne', st.avgHr ? String(st.avgHr) : '—', ' bpm'),
      m('FC max', st.maxHr ? String(st.maxHr) : '—', ' bpm'),
      m('Dénivelé', String(st.ascentM), ' m'),
      m('Travail', String(st.kJ), ' kJ'),
      m('Cadence moyenne', st.avgCadence ? String(st.avgCadence) : '—', ' tr/min'),
      m('Puissance max', String(st.maxPower), ' W'),
    ),
    ftpOffer(ctx, rec),
    sendLine(ctx, rec),
  );
}

let ridesList: RideRecord[] | null = null;
/** Charge et dénivelé par sortie (calculés une fois). */
const briefs = new Map<string, RideBrief>();
function brief(r: RideRecord): RideBrief {
  let b = briefs.get(r.id);
  if (!b) {
    const st = recordStats(r);
    b = { startedAt: r.startedAt, durationS: r.durationS, distanceM: r.distanceM, tss: st.tss, ascentM: st.ascentM, kJ: st.kJ };
    briefs.set(r.id, b);
  }
  return b;
}

/** Totaux de la semaine et du mois (avec la période précédente en rappel). */
function totalsBlock(rides: RideRecord[]): HTMLElement | null {
  if (!rides.length) return null;
  const all = rides.map(brief);
  const now = Date.now();
  const w0 = weekStart(now);
  const m0 = monthStart(now);
  const prevW = totals(all, w0 - 7 * 86_400_000, w0);
  const prevM0 = monthStart(m0 - 86_400_000);
  const box = (title: string, from: number, prev: string) => {
    const t = totals(all, from);
    return h(
      'div',
      { class: 'hist-total' },
      h('div', { class: 'eyebrow' }, title),
      h('div', {}, h('b', {}, formatDuration(t.durationS)), ` · ${fmt(t.distanceM / 1000, 0)} km · ${Math.round(t.tss)} TSS`),
      h('div', { class: 'hint' }, `${t.rides} sortie${t.rides > 1 ? 's' : ''} · ${Math.round(t.ascentM)} m D+ · ${Math.round(t.kJ)} kJ`),
      h('div', { class: 'hint' }, prev),
    );
  };
  const pm = totals(all, prevM0, m0);
  return h(
    'div',
    { class: 'hist-totals' },
    box('Cette semaine', w0, `Semaine dernière : ${formatDuration(prevW.durationS)} · ${Math.round(prevW.tss)} TSS`),
    box(new Date(now).toLocaleDateString('fr-FR', { month: 'long' }).replace(/^./, (c) => c.toUpperCase()), m0, `${new Date(prevM0).toLocaleDateString('fr-FR', { month: 'long' })} : ${formatDuration(pm.durationS)} · ${fmt(pm.distanceM / 1000, 0)} km`),
  );
}

/** Dernières sorties, avec leur envoi vers Intervals.icu. */
function historyCard(ctx: SeanceCtx): HTMLElement {
  if (ridesList === null) {
    ridesList = [];
    void allRides().then((r) => { ridesList = r; ctx.render(true); });
  }
  const list = showAllRides ? ridesList : ridesList.slice(0, 4);
  return h(
    'div',
    { class: 'card' },
    h('h3', {}, 'Mes sorties'),
    totalsBlock(ridesList),
    list.length ? null : h('p', { class: 'hint' }, 'Aucune sortie enregistrée sur cet appareil.'),
    ...list.map((r) =>
      h(
        'div',
        { class: 'hist' },
        h('button', { class: 'hist-open', onclick: () => { detailRide = r; ctx.render(true); window.scrollTo(0, 0); } }, h('b', {}, `${new Date(r.startedAt).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · ${r.name}`), h('span', { class: 'hint' }, ` · ${formatDuration(r.durationS)} · ${fmt(r.distanceM / 1000, 1)} km · ${r.avgPower} W${r.courseName ? ` · ${r.courseName}` : ''}`), h('span', { class: 'go' }, ' Détail ›')),
        sendLine(ctx, r),
      ),
    ),
    ridesList.length > 4
      ? h('button', { class: 'btn ghost', onclick: () => { showAllRides = !showAllRides; ctx.render(true); } }, showAllRides ? 'Moins de sorties' : `Voir les ${ridesList.length} sorties`)
      : null,
  );
}
let showAllRides = false;
let confirmDelete = '';
/** Suppression d'une sortie (sur cet appareil seulement), avec confirmation. */
function deleteLine(ctx: SeanceCtx, r: RideRecord): HTMLElement {
  if (confirmDelete !== r.id) return h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => { confirmDelete = r.id; ctx.render(true); window.setTimeout(() => { if (confirmDelete === r.id) { confirmDelete = ''; ctx.render(true); } }, 6000); } }, 'Supprimer cette sortie'));
  return h(
    'div',
    { class: 'row' },
    h('button', {
      class: 'btn danger',
      onclick: async () => {
        await idbDelete('rides', r.id);
        log(`Sortie supprimée : ${r.name} du ${new Date(r.startedAt).toLocaleString('fr-FR')}`);
        confirmDelete = '';
        detailRide = null;
        if (lastRide?.id === r.id) lastRide = null;
        ridesList = null;
        briefs.delete(r.id);
        refreshAccueil();
        ctx.render(true);
      },
    }, 'Confirmer la suppression'),
    h('button', { class: 'btn ghost', onclick: () => { confirmDelete = ''; ctx.render(true); } }, 'Annuler'),
    h('span', { class: 'hint' }, r.intervalsId ? 'Supprimée sur cet appareil seulement (elle reste sur Intervals.icu).' : 'Supprimée de cet appareil.'),
  );
}
/** Sortie ouverte en détail (page Entraînement). */
let detailRide: RideRecord | null = null;

/** Ouvre le détail d'une sortie (depuis l'Accueil). */
export function openRide(r: RideRecord): void {
  detailRide = r;
}

async function importFile(ctx: SeanceCtx, file: File): Promise<void> {
  try {
    const text = await file.text();
    const base = file.name.replace(/\.[^.]+$/, '');
    selected = /\.zwo$/i.test(file.name) ? parseZwo(text, base) : parseErgMrc(text, profile.ftp, base);
    log(`Import : « ${selected.name} » (${selected.steps.length} blocs)`);
  } catch (e) {
    plannedMsg = `Import impossible : ${(e as Error).message}`;
    log(plannedMsg);
  }
  ctx.render(true);
}

async function fetchPlanned(ctx: SeanceCtx): Promise<void> {
  busy = true;
  plannedMsg = 'Chargement…';
  ctx.render(true);
  try {
    planned = await plannedWorkouts();
    plannedMsg = planned.length ? '' : 'Aucune séance prévue dans les 7 prochains jours.';
  } catch (e) {
    planned = null;
    plannedMsg = (e as Error).message;
    log(`Intervals.icu : ${plannedMsg}`);
  }
  busy = false;
  ctx.render(true);
}

async function choosePlanned(ctx: SeanceCtx, p: PlannedWorkout): Promise<void> {
  busy = true;
  plannedMsg = `Chargement de « ${p.name} »…`;
  ctx.render(true);
  try {
    selected = await loadPlanned(p);
    plannedMsg = '';
  } catch (e) {
    plannedMsg = `Séance illisible : ${(e as Error).message}`;
    log(plannedMsg);
  }
  busy = false;
  ctx.render(true);
}

// ------------------------------------------------------------------ vues

function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  const today = new Date();
  const diff = Math.round((d.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12).getTime()) / 86400000);
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Demain';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

function workoutPreview(ctx: SeanceCtx, w: Workout): HTMLElement {
  const total = totalDuration(w);
  return h(
    'div',
    { class: 'card' },
    h('div', { class: 'row between' }, h('h3', {}, w.name), h('span', { class: 'hint' }, w.source)),
    h('div', { class: 'hint' }, `${formatClock(total)} · charge ≈ ${Math.round(workoutTss(w))} · ${w.steps.length} blocs · FTP ${profile.ftp} W`),
    workoutChart(w),
    w.description ? h('p', { class: 'hint' }, w.description) : null,
    h(
      'div',
      { class: 'steps' },
      ...w.steps.slice(0, 40).map((s) =>
        h(
          'div',
          { class: 'step' },
          h('span', { class: 'swatch', style: `background:${zoneColor((s.start + s.end) / 2)}` }),
          h('span', {}, s.reps && s.reps > 1 ? `${KIND_LABEL[s.kind]} ${s.rep}/${s.reps}` : KIND_LABEL[s.kind]),
          h('span', { class: 'hint' }, formatClock(s.durationS)),
          h('span', {}, s.kind === 'libre' ? 'libre' : s.start === s.end ? `${Math.round(s.start * profile.ftp)} W` : `${Math.round(s.start * profile.ftp)} → ${Math.round(s.end * profile.ftp)} W`),
        ),
      ),
      w.steps.length > 40 ? h('div', { class: 'hint' }, `… et ${w.steps.length - 40} autres blocs`) : null,
    ),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn big', onclick: () => startRide(ctx, w, true) }, `▶ Démarrer sur ${(COURSES.find((c) => c.id === savedCourseId()) ?? COURSES[0]).nom}`),
      h('button', { class: 'btn ghost', onclick: () => startRide(ctx, w) }, 'Démarrer (écran simple)'),
      h('button', { class: 'btn ghost', onclick: () => { selected = null; ctx.render(true); } }, 'Fermer'),
    ),
  );
}

function pendingCard(ctx: SeanceCtx, p: CurrentRide): HTMLElement {
  const when = new Date(p.savedAt).toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  return h(
    'div',
    { class: 'card accent' },
    h('h3', {}, 'Sortie interrompue'),
    h('p', { class: 'hint' }, `${p.workout?.name ?? 'Sortie libre'} · ${formatDuration(p.elapsedS)} roulées · dernière sauvegarde ${when}`),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn', onclick: () => { unlockAudio(); void enableWakeLock(); ride.restore(p); pending = undefined; ctx.render(true); } }, 'Reprendre'),
      h('button', { class: 'btn ghost', onclick: async () => { const rec = await saveRecord(p, false); await discardPending(); pending = undefined; lastSummary = `Sortie enregistrée : ${rec.name} · ${formatDuration(rec.durationS)}`; ctx.render(true); } }, 'Enregistrer et terminer'),
      h('button', { class: 'btn ghost', onclick: async () => { await discardPending(); pending = undefined; ctx.render(true); } }, 'Abandonner'),
    ),
  );
}

/** Rappel du parcours sur lequel la séance se déroulera dans le monde 3D. */
function courseLine(ctx: SeanceCtx): HTMLElement {
  const info = COURSES.find((c) => c.id === savedCourseId()) ?? COURSES[0];
  const p = loadPartners();
  return h(
    'div',
    { class: 'card course-line' },
    h('div', {}, h('div', { class: 'eyebrow' }, 'Décor de la séance (monde 3D)'), h('b', {}, info.nom), h('span', { class: 'hint' }, ` · ${info.meta}${p.count ? ` · ${p.count} partenaire${p.count > 1 ? 's' : ''}` : ''}`)),
    h('button', { class: 'btn ghost', onclick: () => ctx.go('parcours') }, 'Changer ›'),
  );
}

let autoLoaded = false;
function chooser(ctx: SeanceCtx): HTMLElement {
  const hasKey = !!loadIntervals().apiKey;
  // Les séances de la plateforme se chargent d'elles-mêmes à la première visite.
  if (hasKey && !planned && !busy && !autoLoaded) {
    autoLoaded = true;
    void fetchPlanned(ctx);
  }
  const fileInput = h('input', { type: 'file', accept: '.zwo,.erg,.mrc', class: 'file' }) as HTMLInputElement;
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) void importFile(ctx, f);
  });
  const next = selected ?? null;
  const top = pageHero('seance', {
    key: next?.name ?? '-',
    eyebrow: next ? `Séance choisie · ${next.source}` : 'Entraînement',
    title: next ? next.name : 'Séances guidées',
    sub: next ? undefined : 'Le home trainer tient la puissance de chaque bloc (ERG) ; le coach vous parle, le parcours défile.',
    art: workoutArt(next),
    color: '#8ec9f0',
    stats: next ? [[formatClock(totalDuration(next)), 'durée'], [String(Math.round(workoutTss(next))), 'TSS'], [String(next.steps.length), 'blocs'], [`${profile.ftp} W`, 'FTP']] : [[String(LIBRARY.reduce((n, g) => n + g.workouts.length, 0)), 'séances'], [String(LIBRARY.length), 'familles'], [`${profile.ftp} W`, 'FTP']],
    actions: next
      ? [h('button', { class: 'btn big', onclick: () => startRide(ctx, next, true) }, '▶ Démarrer dans le monde 3D'), h('button', { class: 'btn ghost', onclick: () => startRide(ctx, next) }, 'Écran simple')]
      : [h('button', { class: 'btn ghost', onclick: () => document.querySelector('.lib-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Voir la bibliothèque')],
  });
  return h(
    'div',
    { class: 'seance-page' },
    top,
    lastRide ? rideSummary(ctx, lastRide) : null,
    lastSummary ? h('div', { class: 'card accent' }, h('p', {}, lastSummary)) : null,
    pending ? pendingCard(ctx, pending) : null,
    courseLine(ctx),
    selected ? workoutPreview(ctx, selected) : null,
    // 1. Séances de la plateforme (Cycling Coach via Intervals.icu), en premier.
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'row between' }, h('h3', {}, 'Prévues par Cycling Coach'), hasKey ? h('button', { class: 'btn ghost', disabled: busy, onclick: () => void fetchPlanned(ctx) }, 'Actualiser') : null),
      hasKey ? null : h('p', { class: 'hint' }, 'Reliez Intervals.icu (clé API) dans ⚙ Réglages › Profil et monde 3D pour voir ici les séances de Cycling Coach.'),
      plannedMsg ? h('p', { class: 'hint' }, plannedMsg) : null,
      hasKey && planned && !planned.length ? h('p', { class: 'hint' }, 'Aucune séance prévue cette semaine.') : null,
      ...(planned ?? []).map((p) =>
        h(
          'button',
          { class: 'listitem', disabled: busy, onclick: () => void choosePlanned(ctx, p) },
          h('span', { class: 'li-day' }, dayLabel(p.date)),
          h('span', { class: 'li-name' }, p.name),
          h('span', { class: 'hint' }, `${p.durationS ? formatClock(p.durationS) : ''}${p.load ? ` · ${p.load} TSS` : ''}`),
        ),
      ),
    ),
    // 2. Bibliothèque de séances classiques, par type.
    library(ctx),
    // 3. Fichier, en secours.
    h(
      'div',
      { class: 'card row between' },
      h('div', {}, h('h3', {}, 'Importer un fichier'), h('p', { class: 'hint' }, 'Séance .zwo, .erg ou .mrc.')),
      h('label', { class: 'btn ghost file-btn' }, 'Choisir un fichier…', fileInput),
    ),
    // 4. Historique, à la fin (0.8.44, demandé : prévues et bibliothèque d'abord).
    historyCard(ctx),
  );
}

let libGroup = LIBRARY[1].id;
function library(ctx: SeanceCtx): HTMLElement {
  const g = LIBRARY.find((x) => x.id === libGroup) ?? LIBRARY[0];
  return h(
    'div',
    { class: 'card lib-card' },
    h('h3', {}, 'Bibliothèque de séances'),
    h('div', { class: 'row lib-tabs' }, ...LIBRARY.map((x) => h('button', { class: `chip ${x.id === g.id ? 'on' : ''}`, onclick: () => { libGroup = x.id; ctx.render(true); } }, x.name))),
    h('p', { class: 'hint' }, g.about),
    h(
      'div',
      { class: 'lib-list' },
      ...g.workouts.map((w) =>
        h(
          'button',
          { class: 'lib-item', onclick: () => { selected = w; ctx.render(true); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
          zoneBars(w, 34),
          h('div', { class: 'lib-name' }, w.name),
          h('div', { class: 'hint' }, `${formatClock(totalDuration(w))} · ${Math.round(workoutTss(w))} TSS${w.description ? ` · ${w.description}` : ''}`),
        ),
      ),
    ),
  );
}

/** Avant de rouler : décor (parcours) et partenaires virtuels, mémorisés pour les prochaines sorties. */
function partnersSetup(ctx: SeanceCtx): HTMLElement {
  const p = loadPartners();
  const set = (q: Partial<PartnerSetup>) => { savePartners({ ...p, ...q }); ctx.render(true); };
  return h(
    'div',
    { class: 'card setup' },
    h('h3', {}, 'Partenaires virtuels'),
    h(
      'div',
      { class: 'setup-row' },
      h('div', { class: 'field' }, h('span', {}, 'Combien'),
        h('div', { class: 'row' }, ...[0, 1, 2, 3].map((n) => h('button', { class: `chip ${p.count === n ? 'on' : ''}`, onclick: () => set({ count: n }) }, n ? String(n) : 'Aucun')))),
      p.count
        ? h('div', { class: 'field' }, h('span', {}, 'Leur allure'),
          h('div', { class: 'row pace-row' }, ...PACES.map((x) => {
            const [nom, pct] = x.label.split(' · ');
            return h('button', { class: `chip pace ${Math.abs(x.share - p.pace) < 0.01 ? 'on' : ''}`, onclick: () => set({ pace: x.share }) }, h('b', {}, nom), h('small', {}, `${pct} · ${Math.round(x.share * profile.ftp)} W`));
          })))
        : null,
    ),
    h('p', { class: 'hint' }, p.count ? `${p.count === 1 ? 'Un partenaire part' : `${p.count} partenaires partent`} avec vous (${Math.round(p.pace * profile.ftp)} W environ${p.count > 1 ? ', ±10 % chacun' : ''}). Ils vous attendent ou reviennent sur vous ; restez dans leur roue pour l’aspiration.` : 'Seul sur la route (les cyclistes de passage restent là).'),
  );
}

let durIdx = 0;
let distIdx = 0;
/** Classement de la page Parcours (0.16.0), gardé pour la session. */
let sortMode: SortMode = 'secteur';
let sortReverse = false;
/** Dernière sortie par parcours (lue une fois, relue après chaque sortie enregistrée). */
let ridden: Map<string, number> | null = null;
let riddenLoading = false;
export function forgetRidden(): void {
  ridden = null;
}
const listSlide = slider();
let heroShown = '';
const SORTS: SortMode[] = ['secteur', 'date', 'duree', 'distance'];

/** Filtres de durée estimée et de distance (page Parcours), en menus compacts. */
function courseFilters(ctx: SeanceCtx): HTMLElement {
  const sel = (title: string, opts: { label: string }[], cur: number, set: (i: number) => void) =>
    h('label', { class: 'pc-sel' }, h('span', {}, title),
      h('select', { class: 'select', onchange: (e: Event) => { set(+(e.target as HTMLSelectElement).value); listSlide.arm(0, 1); ctx.render(true); } },
        ...opts.map((o, i) => h('option', { value: String(i), selected: i === cur }, o.label))));
  return h('div', { class: 'pc-filters' },
    sel('Durée', DURATION_FILTERS, durIdx, (i) => (durIdx = i)),
    sel('Distance', DISTANCE_FILTERS, distIdx, (i) => (distIdx = i)));
}

/** Barre de tri : segments animés (pastille qui glisse sous le choix). */
function sortBar(ctx: SeanceCtx): HTMLElement {
  const k = SORTS.indexOf(sortMode);
  return h('div', { class: 'pc-tools' },
    h('div', { class: 'seg', style: `--n:${SORTS.length};--k:${k}` },
      h('span', { class: 'seg-pill' }),
      ...SORTS.map((m, i) => h('button', {
        class: `seg-b ${m === sortMode ? 'on' : ''}`,
        onclick: () => {
          if (m === sortMode) { if (m !== 'secteur') sortReverse = !sortReverse; }
          else { listSlide.arm(k, i); sortMode = m; sortReverse = false; }
          ctx.render(true);
        },
      }, SORT_LABEL[m], m === sortMode && m !== 'secteur' ? h('span', { class: 'seg-dir' }, sortReverse ? ' ↑' : ' ↓') : null))),
    courseFilters(ctx));
}

/** Grande image du parcours choisi : photo, tracé, nom, chiffres et départ. */
function hero(ctx: SeanceCtx, id: string): HTMLElement {
  const info = COURSES.find((c) => c.id === id) ?? COURSES[0];
  const sec = sectorOf(info.id);
  const last = ridden?.get(info.id);
  const enter = heroShown !== info.id;
  heroShown = info.id;
  const stat = (v: string, l: string) => h('div', { class: 'ph-stat' }, h('b', {}, v), h('span', {}, l));
  return h('section', { class: `pc-hero ${enter ? 'enter' : ''}`, 'data-id': info.id, style: `--sc:${sec.color}` },
    courseHero(info.id),
    h('div', { class: 'ph-text' },
      h('div', { class: 'eyebrow' }, `${sec.label} · ${info.lieu}`),
      h('h2', { class: 'ph-name' }, info.nom),
      h('div', { class: 'ph-stats' },
        stat(info.km.toLocaleString('fr-FR', { maximumFractionDigits: 1 }), 'km'),
        stat(String(info.dplus), 'm D+'),
        stat(formatMinutes(courseMinutes(info)), info.aller ? 'aller' : 'le tour'),
        stat(last ? agoLabel(last, Date.now()) : 'jamais', 'roulé')),
      h('div', { class: 'row ph-go' },
        h('button', { class: 'btn big', onclick: () => startRide(ctx, null, true) }, '▶ Rouler'),
        h('button', { class: 'btn ghost', onclick: () => ctx.flyover() }, 'Survoler'),
        h('button', { class: 'btn ghost small', onclick: () => startRide(ctx, null) }, 'Écran simple'))));
}

/** Page « Parcours » (0.16.0) : parcours choisi en grand, puis catalogue rangé par secteur, date, durée ou distance. */
export function parcoursView(ctx: SeanceCtx): HTMLElement {
  if (ride.active) return runner(ctx);
  if (!ridden && !riddenLoading) {
    riddenLoading = true;
    void allRides().then((r) => { ridden = lastRidden(r); riddenLoading = false; ctx.render(); });
  }
  const last = ridden ?? new Map<string, number>();
  const cur = savedCourseId();
  const dur = DURATION_FILTERS[durIdx];
  const dist = DISTANCE_FILTERS[distIdx];
  const order = (c: { id: string }) => COURSES.findIndex((x) => x.id === c.id);
  const kept = COURSES.filter((c) => {
    const m = courseMinutes(c);
    return m >= dur.min && m < dur.max && c.km >= dist.min && c.km < dist.max;
  });
  const choose = (id: string) => { ctx.chooseCourse(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const badge = (c: { id: string; km: number; dplus: number }): string | null => {
    if (sortMode === 'date') { const t = last.get(c.id); return t ? agoLabel(t, Date.now()) : null; }
    if (sortMode === 'distance') return `${c.dplus} m D+`;
    return null;
  };
  let list: HTMLElement;
  if (!kept.length) list = h('p', { class: 'hint empty-filter' }, 'Aucun parcours pour ce choix. Un parcours peut aussi se faire en plusieurs tours.');
  else if (sortMode === 'secteur') {
    list = h('div', { class: 'pc-rows' }, ...groupBySector(kept).map(({ sector, items }) =>
      h('section', { class: 'pc-row' },
        h('div', { class: 'pc-row-head' }, h('h3', {}, sector.label), h('span', { class: 'hint' }, `${sector.blurb} · ${items.length} parcours`)),
        courseCards(cur, choose, false, items, badge))));
  } else {
    const sorted = sortCourses(kept, sortMode, courseMinutes, last, order, sortReverse);
    list = courseCards(cur, choose, true, sorted, badge);
  }
  return h(
    'div',
    { class: 'pc-page' },
    hero(ctx, cur),
    h('div', { class: 'sec-head pc-head' }, h('h2', {}, 'Tous les parcours'), h('span', { class: 'hint' }, `${kept.length} sur ${COURSES.length} · durée estimée à 70 % de votre FTP (${profile.ftp} W)`)),
    sortBar(ctx),
    listSlide.apply(h('div', { class: 'pc-list' }, list)),
    partnersSetup(ctx),
  );
}

function big(label: string, value: string, cls = ''): HTMLElement {
  return h('div', { class: `bigm ${cls}` }, h('div', { class: 'm-label' }, label), h('div', { class: 'bigv' }, value));
}

function runner(ctx: SeanceCtx): HTMLElement {
  const w = ride.workout;
  const pos = ride.position;
  const stale = live.stale;
  const p3 = stale ? '—' : fmt(live.power3s);
  const target = session.mode === 'erg' ? session.ergTarget : 0;
  const diff = target && !stale ? live.power3s - target : 0;
  const diffCls = !target || stale ? '' : Math.abs(diff) <= Math.max(10, target * 0.05) ? 'ok' : diff < 0 ? 'low' : 'high';
  let head: HTMLElement;
  if (w && pos && !ride.workoutDone) {
    const s = w.steps[pos.index];
    const next = w.steps[pos.index + 1];
    head = h(
      'div',
      { class: 'run-head', style: `border-color:${zoneColor(pos.power)}` },
      h('div', { class: 'run-step' }, `${KIND_LABEL[s.kind]}${s.reps && s.reps > 1 ? ` ${s.rep}/${s.reps}` : ''}`, h('span', { class: 'hint' }, ` · bloc ${pos.index + 1}/${w.steps.length}`)),
      h('div', { class: 'run-row' }, big('Reste', formatClock(pos.remaining), 'countdown'), big('Cible', s.kind === 'libre' ? 'libre' : `${target} W`, 'tgt'), big('Puissance 3 s', `${p3} W`, diffCls)),
      h('div', { class: 'hint run-next' }, next ? `Ensuite : ${KIND_LABEL[next.kind]} · ${formatClock(next.durationS)} · ${next.kind === 'libre' ? 'libre' : `${Math.round(((next.start + next.end) / 2) * profile.ftp * (session.intensity / 100))} W`}` : 'Dernier bloc'),
    );
  } else {
    head = h(
      'div',
      { class: 'run-head' },
      h('div', { class: 'run-step' }, w ? 'Séance terminée — continuez en libre ou terminez' : 'Sortie libre'),
      h('div', { class: 'run-row' }, big('Puissance 3 s', `${p3} W`), big('Temps', formatDuration(session.elapsedS)), big('Distance', `${fmt(session.distanceM / 1000, 2)} km`)),
    );
  }
  return h(
    'div',
    { class: 'run' },
    session.paused ? h('div', { class: 'card accent' }, h('b', {}, 'En pause. '), 'Appuyez sur Reprendre (ou bouton pause de la télécommande).') : null,
    head,
    h(
      'div',
      { class: 'metrics' },
      h('div', { class: 'metric' }, h('div', { class: 'm-label' }, 'Cadence'), h('div', { class: 'm-value' }, stale ? '—' : fmt(live.cadenceRpm), h('span', { class: 'm-unit' }, ' tr/min'))),
      h('div', { class: 'metric' }, h('div', { class: 'm-label' }, 'Cardio'), h('div', { class: 'm-value' }, live.heartRate ? fmt(live.heartRate) : '—', h('span', { class: 'm-unit' }, ' bpm'))),
      h('div', { class: 'metric' }, h('div', { class: 'm-label' }, 'Vitesse'), h('div', { class: 'm-value' }, stale ? '—' : fmt(live.speedKmh, 1), h('span', { class: 'm-unit' }, ' km/h'))),
      h('div', { class: 'metric' }, h('div', { class: 'm-label' }, w ? 'Séance' : 'Temps'), h('div', { class: 'm-value' }, w ? `${formatClock(ride.t)} / ${formatClock(totalDuration(w))}` : formatDuration(session.elapsedS))),
      h('div', { class: 'metric' }, h('div', { class: 'm-label' }, 'Distance'), h('div', { class: 'm-value' }, fmt(session.distanceM / 1000, 2), h('span', { class: 'm-unit' }, ' km'))),
    ),
    w ? workoutChart(w, ride.t, 90) : null,
    h(
      'div',
      { class: 'row controls' },
      w ? h('button', { class: 'btn ghost', onclick: () => ctx.changeIntensity(-5) }, '−5 %') : null,
      w ? h('div', { class: 'target' }, `${session.intensity} %`) : null,
      w ? h('button', { class: 'btn ghost', onclick: () => ctx.changeIntensity(5) }, '+5 %') : null,
      h('button', { class: 'btn', onclick: () => void ctx.togglePause().then(() => ctx.render(true)) }, session.paused ? '▶ Reprendre' : '❚❚ Pause'),
      w && !ride.workoutDone ? h('button', { class: 'btn ghost', onclick: () => ride.skip() }, 'Bloc suivant ⏭') : null,
      h('button', { class: 'btn ghost', onclick: () => ctx.openWorld() }, 'Monde 3D'),
      confirmEnd
        ? h('button', { class: 'btn danger', onclick: () => void finishRide(ctx, true) }, 'Confirmer : terminer et enregistrer')
        : h('button', { class: 'btn ghost', onclick: () => { confirmEnd = true; ctx.render(true); window.setTimeout(() => { confirmEnd = false; ctx.render(); }, 5000); } }, 'Terminer'),
      confirmEnd ? h('button', { class: 'btn ghost', onclick: () => void finishRide(ctx, false) }, 'Abandonner sans enregistrer') : null,
    ),
    stale ? h('p', { class: 'hint' }, 'Aucune donnée du home trainer : le chrono de la séance attend que vous pédaliez.') : null,
  );
}

export function seanceView(ctx: SeanceCtx): HTMLElement {
  if (ride.active) return runner(ctx);
  if (detailRide) {
    const r = detailRide;
    return rideDetail(r, () => { detailRide = null; ctx.render(true); }, h('div', {}, ftpOffer(ctx, r), sendLine(ctx, r), deleteLine(ctx, r)));
  }
  return chooser(ctx);
}

// ------------------------------------------------------------------ réglages

function numField(label: string, value: number, unit: string, onSet: (v: number) => void, min: number, max: number): HTMLElement {
  const input = h('input', { type: 'number', inputmode: 'numeric', value, min, max, class: 'num' }) as HTMLInputElement;
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (Number.isFinite(v) && v >= min && v <= max) onSet(v);
    else input.value = String(value);
  });
  return h('label', { class: 'field inline' }, h('span', {}, label), h('span', { class: 'row' }, input, h('span', { class: 'hint unit' }, unit)));
}


/** Sections de la page Réglages (0.18.0 : une section à la fois, choisie dans la liste de gauche). */
export type SetSection = 'profil' | 'monde' | 'voix' | 'intervals' | 'sauvegarde';
export function reglagesView(ctx: SeanceCtx, sec: SetSection = 'profil'): HTMLElement {
  const s = loadIntervals();
  const key = h('input', { type: 'password', value: s.apiKey, placeholder: 'Clé API', autocomplete: 'off', class: 'text' }) as HTMLInputElement;
  const athlete = h('input', { type: 'text', value: s.athleteId, class: 'text short' }) as HTMLInputElement;
  const save = () => { saveIntervals({ apiKey: key.value, athleteId: athlete.value }); refreshAccueil(); };
  key.addEventListener('change', save);
  athlete.addEventListener('change', save);
  // 0.8.44 (demandé : « tout y est mais rien n'est disposé correctement ») : une carte par thème,
  // champs alignés (libellé à gauche, valeur à droite), mêmes contrôles partout.
  const toggle = (label: string, on: boolean, set: (v: boolean) => void) =>
    h('label', { class: 'switch-row' }, h('span', {}, label), h('input', { type: 'checkbox', class: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
  const cards: Record<SetSection, () => HTMLElement> = {
    profil: () =>    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Profil'),
      numField('Poids', profile.weightKg, 'kg', (v) => updateProfile({ weightKg: v }), 30, 200),
      numField('FTP', profile.ftp, 'W', (v) => { updateProfile({ ftp: v }); ctx.render(true); }, 50, 600),
      numField('FC max', profile.hrMax, 'bpm', (v) => updateProfile({ hrMax: v }), 120, 230),
      numField('Plafond des séances FC', profile.hrCap || Math.round(profile.hrMax * CAP_ENDURANCE), 'bpm', (v) => updateProfile({ hrCap: v }), 90, 200),
      h('div', { class: 'field' }, h('span', {}, 'Difficulté du home trainer en balade'), h('div', { class: 'range-row' }, h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(profile.difficulty * 100), class: 'slider', onchange: (e: Event) => { updateProfile({ difficulty: Number((e.target as HTMLInputElement).value) / 100 }); ctx.render(true); } }), h('b', {}, `${Math.round(profile.difficulty * 100)} %`)), h('small', { class: 'hint' }, '50 % = réglage par défaut des autres applis.')),
    ),
    monde: () => h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Monde 3D'),
      h(
        'label',
        { class: 'field inline' },
        h('span', {}, 'Qualité'),
        h(
          'select',
          { class: 'select', onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v === 'auto') clearQuality(); else saveQuality(v as QualityName); } },
          ...([['auto', 'Automatique'], ['basse', 'Basse'], ['moyenne', 'Moyenne'], ['haute', 'Haute'], ...(ultraAllowed() ? ([['ultra', 'Ultra (ordinateur)']] as const) : [])] as const).map(([v, l]) => h('option', { value: v, selected: (savedQuality() ?? 'auto') === v }, l)),
        ),
      ),
      h('small', { class: 'hint' }, 'Prise en compte à la prochaine ouverture du monde. Automatique : mesurée pendant une sortie, appliquée à la suivante.'),
      h('div', { class: 'field inline' }, h('span', {}, 'Vélo'), h('b', {}, `${frameOf(progress().frame).name} · ${wheelOf(progress().wheels).name} · ${currentBuild().kg.toFixed(1).replace('.', ',')} kg`)),
      h('h4', {}, 'Les 8 chiffres de l’écran de sortie'),
      h(
        'div',
        { class: 'kpi-pick' },
        ...loadKpis().map((cur, slot) =>
          h('select', { class: 'select', 'aria-label': `Case ${slot + 1}`, onchange: (e: Event) => saveKpi(slot, (e.target as HTMLSelectElement).value as KpiId) }, ...(Object.keys(KPIS) as KpiId[]).map((id) => h('option', { value: id, selected: id === cur }, KPIS[id].label))),
        ),
      ),
      h('small', { class: 'hint' }, 'Dans l’ordre de l’écran : de gauche à droite, puis ligne suivante.'),
      h('div', { class: 'card-foot' }, h('span', { class: 'hint' }, 'Tenue, casque, vélo :'), h('button', { class: 'btn ghost', onclick: () => ctx.go('cycliste') }, 'Mon cycliste ›')),
    ),
    voix: () => h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Voix et coach'),
      toggle('Annonces vocales pendant les séances', profile.voice, (v) => updateProfile({ voice: v })),
      toggle('Coach vocal (cadence, encouragements)', profile.coach, (v) => updateProfile({ coach: v })),
      toggle('Le coach dit quand boire', profile.hydration !== false, (v) => updateProfile({ hydration: v })),
      voiceCard(),
    ),
    intervals: () => h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Intervals.icu'),
      h('p', { class: 'hint' }, 'Clé API : sur intervals.icu, Settings → Developer Settings. Elle reste sur cet appareil.'),
      h('label', { class: 'field' }, h('span', {}, 'Clé API'), key),
      h('label', { class: 'field inline' }, h('span', {}, 'Identifiant athlète (0 = titulaire de la clé)'), athlete),
      h(
        'div',
        { class: 'row' },
        h('button', {
          class: 'btn',
          onclick: async () => {
            save();
            testMsg = 'Test en cours…';
            ctx.render(true);
            try {
              const r = await testIntervals(loadIntervals());
              intervalsFtp = r.ftp;
              testMsg = `Connexion OK${r.ftp ? ` · FTP Intervals.icu : ${r.ftp} W` : ''}`;
            } catch (e) {
              testMsg = (e as Error).message;
              log(`Intervals.icu : ${testMsg}`);
            }
            ctx.render(true);
          },
        }, 'Enregistrer et tester'),
        intervalsFtp && intervalsFtp !== profile.ftp
          ? h('button', { class: 'btn ghost', onclick: () => { updateProfile({ ftp: intervalsFtp! }); ctx.render(true); } }, `Utiliser cette FTP (${intervalsFtp} W)`)
          : null,
      ),
      testMsg ? h('p', { class: 'hint' }, testMsg) : null,
    ),
    sauvegarde: () => backupCard(() => ctx.render(true)),
  };
  return h('div', { class: 'set-sec' }, cards[sec]());
}

export function resetRidesCount(): void {
  ridesList = null;
}

// RiderBike — écran « Monde 3D » : chargement, scène, informations en surimpression,
// profil d'altitude coloré selon la pente, mini-carte.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { CLOUD } from '../scene/haze';
import { screenRate } from '../platform/display';
import { courseFactor, levelOf, liveXp, MAX_LEVEL, pending, progress, setGravelRide, setMtbRide, unlockedBetween } from '../app/garage';
import { sectorOf } from '../app/catalog';
import { unlockLabel } from './xp';
import { live } from '../app/live';
import { gearLabel, gearLevel, motion } from '../app/motion';
import { gradeColor, gradeWord } from './effort-color';
import { profile, updateProfile } from '../app/profile';
import { allRides, ride } from '../app/ride';
import { advice } from '../app/advice';
import { KPIS, loadKpis, type KpiId } from '../app/kpis';
import { distAt, smoothDistAt, formatGap, ghostGap, ghostTarget, pickGhost, type GhostTrack } from '../app/ghost';
import { formatDuration, session } from '../app/session';
import { log, logText } from '../ble/log';
import type { BleLink } from '../ble/link';
import { toggleFullscreen } from '../platform/fullscreen';
import { course, COURSES, savedCourseId, setCourse, useCourse } from '../scene/course';
import { loadZone, type Leg } from '../scene/zone';
import { startAt } from '../app/roam';
import { Roam } from './roam-view';
import { QUALITIES, savedQuality, saveQuality, type QualityName } from '../scene/quality';
import type { World, WorldStats } from '../scene/world';
import { type Ambiance, planWeather, WEATHER_ICON, WEATHER_LABEL } from '../scene/weather';
import { currentSeason, saveSeason, SEASON_LABEL, SEASONS, seasonOf } from '../scene/season';
import { ico, iconSvg } from './icons';
import { MiniMap } from './minimap';
import { loadPartners } from '../app/partners';
import { simulator } from '../sim/simulator';
import { coffee, coffeeWaitS } from '../app/coffee';
import { launch, runupFrom, startLine } from '../app/launch';

import { LOAD_TIPS } from './brand';
import { introScreen, type IntroInfo } from './intro';
import { estimateMinutes, formatMinutes } from '../app/estimate';
import { clock, introTips, type IntroMode } from '../app/intro-tips';
import { courseTrace } from './course-cards';
import { formatClock, KIND_LABEL, totalDuration, zoneColor } from '../workout/model';
import { fmt, h } from './dom';
import { beep, say, shout } from '../app/speech';
import { findClimbs } from '../app/climbs';
import { LEVELS, placePrimes, Race, wbalStep, type RaceLevel, type RaceSetup } from '../app/race';
import { Speaker } from '../app/commentary';
import { addPalmares, fieldSize, gcTable, loadTour, RaceHud, saveTour, type RaceChoice } from './race-view';
import { addResult, jerseys as tourJerseys, stageResult, STAGE_LABEL, tourDone, userGc, type Tour } from '../app/tour';

export interface WorldCtx {
  links: BleLink[];
  /** Reconnecte tous les appareils connus. */
  reconnectAll: () => void;
  stateDot: (l: BleLink) => HTMLElement;
  togglePause: () => Promise<void>;
  /** Boutons − / + : braquet en libre, intensité en ERG. */
  minus: () => void;
  plus: () => void;
  back: () => void;
  startFree: () => void;
  /** `extra` : bloc ajouté à la page « Bravo » (résultat de course). */
  finish: (save: boolean, extra?: HTMLElement | null) => Promise<void>;
  /** Pause café (menu ☰) : démarre si elle est permise. */
  startCoffee: () => void;
}

let world: World | null = null;
let root: HTMLElement | null = null;
let timer = 0;
let showStats = false;
/** Survol demandé (page Parcours) : appliqué à la prochaine ouverture du monde. */
let flyWanted = false;
/** Passage de la ligne d'arrivée (0.6.22) : question « terminer ou continuer » en cours. */
let arrival: { until: number; finish: boolean; answer: (yes: boolean) => void } | null = null;
/** Réponse de RiderBike Control (boutons oui / non) : vrai si une question d'arrivée était posée. */
export function arrivalAnswer(yes: boolean): boolean {
  if (!arrival) return false;
  arrival.answer(yes);
  return true;
}

/** Course simulée demandée (page Course) ; gardée si le monde se rouvre (qualité automatique). */
let raceWanted: RaceChoice | null = null;
let lastRace: RaceChoice | null = null;
export function requestRace(s: RaceChoice): void {
  raceWanted = s;
}

/** Balade libre demandée (0.9.0) : zone et point de départ [nom, x, z]. */
let baladeWanted: { zone: string; at: [string, number, number] } | null = null;
export function requestBalade(zone: string, at: [string, number, number]): void {
  baladeWanted = { zone, at };
}

export function requestFlyover(): void {
  flyWanted = true;
}
/** Distance montrée : point survolé, sinon position du cycliste. */
function at(): number {
  return world?.fly ? world.fly.d : motion.distance;
}

/** Vue suivante (bouton « Caméra » de la télécommande). */
/** Mesure graphique demandée (Réglages › Tests iPad) : une seule fois, à la prochaine sortie. */
let benchNext = false;
export function requestGpuBench(on = true): void {
  benchNext = on;
}
export function gpuBenchPending(): boolean {
  return benchNext;
}

export function nextWorldView(): void {
  world?.nextView();
}

/** Angle du guidon reçu de RiderBike Control (0.8.59, degrés, positif à droite). */
export function setWorldSteer(deg: number): void {
  world?.setSteer(deg);
}

let opening = 0;
export function worldOpen(): boolean {
  return !!root || opening > 0;
}

function drawProfile(cv: HTMLCanvasElement): void {
  const c = course();
  const g = cv.getContext('2d');
  if (!g) return;
  const W = cv.width;
  const H = cv.height;
  g.clearRect(0, 0, W, H);
  const span = c.maxY - c.minY || 1;
  const yOf = (y: number) => H - 2 - ((y - c.minY) / span) * (H - 14);
  // Pente moyennée sur 1/60 du parcours : de grandes zones de couleur au lieu de rayures.
  const half = Math.max(1, Math.round(c.n / 120));
  for (let px = 0; px < W; px++) {
    const i = Math.min(c.n - 1, Math.floor((px / W) * c.n));
    let gr = 0;
    for (let k = -half; k < half; k++) gr += c.grade[(i + k + c.n) % c.n];
    g.fillStyle = gradeColor(gr / (half * 2));
    // Partie déjà roulée plus terne.
    g.globalAlpha = !world?.fly && (px / W) * c.length < motion.distance ? 0.45 : 0.92;
    const y = yOf(c.y[i]);
    g.fillRect(px, y, 1.2, H - y);
  }
  g.globalAlpha = 0.85;
  g.beginPath();
  for (let px = 0; px <= W; px += 3) g.lineTo(px, yOf(c.y[Math.min(c.n - 1, Math.floor((px / W) * c.n))]!));
  g.strokeStyle = '#fff';
  g.lineWidth = 2.5;
  g.stroke();
  g.globalAlpha = 1;
  const x = (at() / c.length) * W;
  const y = yOf(c.at(at()).y);
  g.fillStyle = '#fff';
  g.fillRect(x - 1, 0, 2, H);
  g.beginPath();
  g.arc(x, y, Math.max(5, H * 0.07), 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#000';
  g.lineWidth = 2;
  g.stroke();
}

/** Contenu de l'écran de présentation (0.13.0) selon le parcours et le mode. */
function introInfo(ctx: WorldCtx, o: { flying: boolean; roam: { zone: string; depart: string } | null; rc: Race | null; setup: RaceSetup | null; laps: number }): IntroInfo {
  const c = course();
  const info = COURSES.find((k) => k.id === c.real?.id) ?? (c.real ? null : COURSES[0]);
  const w = ride.workout;
  const mode: IntroMode = o.flying ? 'survol' : o.roam ? 'balade' : o.rc ? (o.rc.clm ? 'clm' : 'course') : w && ride.active ? 'seance' : 'libre';
  const laps = Math.max(1, o.laps);
  const span = c.closed ? c.length : c.length - 1;
  const km = (mode === 'course' || mode === 'clm' ? laps : 1) * span / 1000;
  const dplus = c.climb * (mode === 'course' || mode === 'clm' ? laps : 1);
  const minutes = estimateMinutes(km, dplus, profile.ftp, profile.weightKg + 9);
  const climbs = findClimbs(Float32Array.from(c.y, (v) => v / c.vis), c.ds, c.closed, 30, 3);
  // Pente max sur 100 m (les pentes point par point ont des pics isolés).
  let maxGrade = 0;
  for (let d = 50; d < span - 50; d += 25) maxGrade = Math.max(maxGrade, c.alt(d + 50) - c.alt(d - 50));
  // Lieux traversés, dans l'ordre du tracé (importance ≤ 4, sans les châteaux, à moins de 500 m de la route).
  const places: string[] = [];
  const near: { name: string; i: number }[] = [];
  for (const [name, x, z, imp] of c.real?.lieux ?? []) {
    if (imp > 4 || /^ch[âa]teau\b/i.test(name)) continue;
    let best = Infinity;
    let bi = 0;
    for (let i = 0; i < c.n; i += 4) {
      const d = Math.hypot(c.x[i] - x, c.z[i] - z);
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    if (best < 500) near.push({ name, i: bi });
  }
  near.sort((a, b) => a.i - b.i);
  for (const p of near) if (!places.includes(p.name)) places.push(p.name);
  const st = (o.setup as RaceChoice | null)?.stage;
  const tour = st !== undefined ? loadTour() : null;
  const kicker = tour && st !== undefined && tour.stages[st]
    ? `Tour · étape ${st + 1}/${tour.stages.length} · ${STAGE_LABEL[tour.stages[st].kind].toLowerCase()}`
    : mode === 'survol'
      ? 'Survol du parcours'
      : mode === 'balade'
        ? `Balade libre · ${o.roam?.zone ?? ''}`
        : mode === 'clm'
          ? `Contre-la-montre · ${LEVELS[o.setup?.level ?? 'moyen'].label}`
          : mode === 'course'
            ? `Course · ${laps} tour${laps > 1 ? 's' : ''} · ${LEVELS[o.setup?.level ?? 'moyen'].label}`
            : mode === 'seance'
              ? `Séance · ${w?.name ?? ''}`
              : 'Parcours';
  const fmtKm = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: x < 10 ? 1 : 0 });
  const stats = [
    { icon: 'route', text: `${fmtKm(km)} km` },
    { icon: 'climb', text: `${Math.round(dplus)} m D+` },
    { icon: 'peak', text: `${Math.round(maxGrade)} % max` },
  ];
  if (mode !== 'survol' && mode !== 'balade') stats.push({ icon: 'gauge', text: `≈ ${formatMinutes(minutes)}` });
  const sub = o.roam ? `Départ de ${o.roam.depart} · tournez le guidon aux carrefours` : info ? info.lieu.charAt(0).toUpperCase() + info.lieu.slice(1) : '';
  const sensors = h('div', { class: 'load-sensors' }, ...ctx.links.map((l) => h('button', { class: 'chip', onclick: () => void l.choose() }, ctx.stateDot(l), l.name)), h('button', { class: 'chip', onclick: () => ctx.reconnectAll() }, '↻ Reconnecter tout'));
  return {
    kicker,
    title: o.roam ? `${o.roam.zone}` : c.name,
    sub,
    course: c,
    trace: c.real && !o.roam && info ? courseTrace(info.id) : c.real ? null : courseTrace('collines'),
    hdId: c.real && !o.roam && info ? info.id : undefined,
    stats,
    tips: introTips({ mode, km, dplus, climbs, maxGrade, places, piste: !!c.real?.piste, minutes, laps, lapM: c.closed ? c.length : 0 }),
    more: LOAD_TIPS,
    credit: c.real ? 'Itinéraire, relief et photo aérienne : © IGN (Licence Ouverte) · relief éloigné : Mapzen / EU-DEM' : undefined,
    extra: sensors,
  };
}

/** Ligne du Journal (0.18.2) : durée totale, données, puis les étapes de plus de 0,15 s. */
export function loadLine(dataMs: number, totalMs: number, steps: { label: string; ms: number }[]): string {
  const s = (ms: number) => (ms / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  const parts = steps.filter((t) => t.ms >= 150).map((t) => `${t.label} ${s(t.ms)}`);
  return `Chargement : ${s(totalMs)} s · données ${s(dataMs)}${parts.length ? ' · ' + parts.join(' · ') : ''}`;
}

export async function openWorld(ctx: WorldCtx, qName?: QualityName): Promise<void> {
  closeWorld();
  const token = ++opening;
  const openedAt = performance.now();
  const flying = flyWanted;
  flyWanted = false;
  let roamReady = false;
  const bal = baladeWanted;
  baladeWanted = null;
  let roam: Roam | null = null;
  let roamZone = '';
  let roamDepart = '';
  if (bal) {
    try {
      const zone = await loadZone(bal.zone);
      roam = new Roam(zone, startAt(zone.net, bal.at[1], bal.at[2]));
      setCourse(roam.leg.course);
      motion.reset();
      motion.distance = 3;
      log(`Balade libre : ${zone.nom}, départ ${bal.at[0]}`);
      roamZone = zone.nom;
      roamDepart = bal.at[0];
    } catch (e) {
      log(`Balade libre indisponible (${(e as Error).message})`);
    }
  }
  if (!roam) {
    try {
      await useCourse(savedCourseId());
    } catch (e) {
      log(`Parcours indisponible (${(e as Error).message}) : boucle des Collines`);
      await useCourse('collines');
    }
  }
  // Une autre ouverture a commencé pendant le chargement : elle l'emporte.
  if (token !== opening) return;
  opening = 0;
  // Parcours gravel (0.21.0) : vélo gravel monté d'office (physique et dessin), avant de construire le monde.
  setGravelRide(!roam && sectorOf(savedCourseId()).id === 'gravel');
  setMtbRide(!roam && savedCourseId().startsWith('vtt-'));
  if (motion.distance >= course().length) motion.reset();
  // Course simulée : ligne de départ au début du parcours (sous l'arche, à 60 m sur un aller simple),
  // arrivée après les tours demandés (ou à l'arche d'arrivée).
  const setup = roam ? null : raceWanted ?? (ride.active && ride.racing ? lastRace : null);
  raceWanted = null;
  let rc: Race | null = null;
  let shownLevel = 0;
  let levelTimer = 0;
  let rhud: RaceHud | null = null;
  let raceStart = 0;
  let stageTour: Tour | null = null;
  if (setup && ride.active) {
    const c = course();
    lastRace = setup;
    raceStart = startLine(c.closed);
    const laps = c.closed ? setup.laps : 1;
    const total = c.closed ? laps * c.length : c.length - 8 - raceStart;
    rc = new Race({ ...setup, laps, count: fieldSize(setup) }, total, setup.seed);
    // Sprints intermédiaires et sommets (montées d'au moins 30 m à 3 %).
    const climbs = findClimbs(Float32Array.from(c.y, (v) => v / c.vis), c.ds, c.closed, 30, 3);
    if (!rc.clm) rc.setPrimes(placePrimes(total, c.length, laps, raceStart, climbs.map((k) => ({ top: k.top, gain: k.gain }))));
    rhud = new RaceHud(rc);
    motion.reset();
    motion.distance = raceStart;
    ride.racing = true;
    ride.label = `${rc.clm ? 'Contre-la-montre' : 'Course'} · ${c.name}`;
    // Tour à étapes : maillots portés depuis l'étape précédente (jaune, vert, à pois).
    if (setup.stage !== undefined) {
      stageTour = loadTour();
      if (stageTour && stageTour.results.length !== setup.stage) stageTour = null;
      if (stageTour) ride.label = `Tour · étape ${setup.stage + 1}/${stageTour.stages.length} · ${c.name}`;
      if (stageTour?.results.length) rhud.tour = tourJerseys(stageTour);
    }
    log(`${rc.clm ? 'Contre-la-montre' : 'Course simulée'} : ${c.name}, ${laps} tour(s), ${(total / 1000).toFixed(1)} km, ${rc.racers.length} adversaires (${setup.level})`);
  }
  // Départ lancé (0.10.0) : sortie toute neuve sur un parcours (ni course, ni balade, ni survol) →
  // le cycliste est posé avant la ligne et roule doucement pendant le décompte ; tout commence à la ligne.
  launch.cancel();
  const rolling = !rc && !roam && !flying && ride.active && session.elapsedS < 1 && session.distanceM < 1;
  if (rolling) {
    const c = course();
    motion.reset();
    motion.distance = runupFrom(c.closed, c.length);
    launch.arm(c.closed, c.length);
    launch.onStart = () => ride.markStart();
  }
  // Fantôme (0.13.0) : sortie neuve sur un parcours déjà roulé depuis la ligne → la meilleure sortie
  // y est rejouée (cycliste translucide) et l'écart s'affiche en direct.
  let ghost: GhostTrack | null = null;
  let ghostTarget0 = 0;
  let introGhost = (_g: GhostTrack) => {};
  if (rolling) {
    const c = course();
    const id = c.real?.id ?? 'collines';
    const line = startLine(c.closed);
    ghostTarget0 = ghostTarget(c.closed, c.length, line);
    void allRides().then((rs) => {
      ghost = pickGhost(rs, id, c.closed, c.length, line);
      if (ghost) introGhost(ghost);
      if (ghost) log(`Fantôme : sortie du ${new Date(ghost.startedAt).toLocaleDateString('fr-FR')}${ghost.timeS ? ` (${formatGap(ghost.timeS).replace('+', '')})` : ''}`);
    });
  }
  const userRaced = () => {
    const c = course();
    return c.closed ? motion.laps * c.length + motion.distance - raceStart : motion.distance - raceStart;
  };
  const auto = !qName && !savedQuality();
  const q = QUALITIES[qName ?? savedQuality() ?? 'moyenne'];
  const canvas = h('canvas', { class: 'scene-canvas' });
  const intro = introScreen(introInfo(ctx, { flying, roam: roam ? { zone: roamZone, depart: roamDepart } : null, rc, setup, laps: rc ? (course().closed ? setup?.laps ?? 1 : 1) : 0 }));
  introGhost = (g) => intro.ghost(g.timeS ? `Fantôme : record de ${clock(g.timeS)} à battre` : `Fantôme : sortie du ${new Date(g.startedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`);
  if (ghost) introGhost(ghost);
  // --- surimpression, mise en page proche de Rouvy (idées seulement) : bloc de chiffres
  // en bas à gauche (puissance, barre de zone, moyenne, puis cardio, cadence, vitesse,
  // % FTP…), profil long en bas, pente en bas à droite, temps et Menu en haut à droite,
  // rapport à droite ; toucher l'écran change la vue.
  const cell = (icon: string, unit = '') => {
    const v = h('b', {});
    const t = h('div', { class: 'w-cell' }, ico(icon, 15), v, unit ? h('small', {}, unit) : null);
    return { t, v };
  };
  // 0.23.19 : les huit cases sont au choix (Réglages › Monde 3D).
  const T = loadKpis().map((id) => ({ id, ...cell(KPIS[id].icon, KPIS[id].unit) }));
  const zones = h('div', { class: 'w-zones' }, ...[0, 1, 2, 3, 4, 5].map(() => h('i', {})));
  const el = {
    power: h('b', { class: 'w-pw' }),
    zone: h('div', { class: 'w-zone' }),
    avg: h('div', { class: 'w-avg' }),
    time: h('div', { class: 'w-time' }),
    grade: h('span', {}),
    wind: h('div', { class: 'w-wind' }),
    advice: h('div', { class: 'w-advice' }),
    toTop: h('div', { class: 'w-wind w-totop' }),
    pdist: h('span', {}),
    pclimb: h('span', {}),
    gearBox: h('div', { class: 'w-gear' }),
    gearNum: h('div', { class: 'g-num' }),
    gearLbl: h('div', { class: 'g-lbl' }),
    gearLadder: h('div', { class: 'g-ladder' }),
    shift: h('div', { class: 'w-shift' }),
    meteo: h('div', { class: 'w-meteo' }),
    lvl: h('div', { class: 'w-lvl' }, h('b', {}), h('i', {}, h('span', {}))),
    levelUp: h('div', { class: 'w-levelup' }),
    coach: h('div', { class: 'w-coach' }),
    draft: h('div', { class: 'w-draft' }, h('span', {}, 'Aspiration'), h('i', {})),
    work: h('div', { class: 'w-work' }),
    stats: h('div', { class: 'w-fps' }),
    go: h('button', { class: 'chip big w-go' }, '▶ Rouler (sortie libre)'),
    banner: h('div', { class: 'w-banner' }),
    ask: h('div', { class: 'w-ask' }),
    coffee: h('div', { class: 'w-coffee' }),
    launch: h('div', { class: 'w-launch' }),
    ghost: h('div', { class: 'w-ghost' }),
    finish: h('div', { class: 'w-finish' }),
  };
  const statsBox = h(
    'div',
    { class: 'w-stats' },
    h('div', { class: 'w-power' }, h('div', {}, el.power, h('small', {}, 'W')), zones, h('div', { class: 'w-pside' }, el.zone, el.avg)),
    el.draft,
    h('div', { class: 'w-cells' }, ...T.map((x) => x.t)),
  );
  const profileCv = h('canvas', { class: 'w-profile', width: 1200, height: 110 }) as HTMLCanvasElement;
  const mapCv = h('canvas', { class: 'w-map', width: 360, height: 360 }) as HTMLCanvasElement;
  // Carte (0.8.15) : photo aérienne et villages autour du cycliste ; un toucher montre le parcours entier.
  let minimap = new MiniMap(course(), gradeColor);
  // Balade : réseau sur la carte et trace parcourue (un point tous les 15 m, gardé d'un tronçon à l'autre).
  const trail: number[] = [];
  const mapFor = (m: MiniMap) => {
    if (roam) {
      m.setNetwork(roam.zone.net);
      m.trail = trail;
    }
    return m;
  };
  mapFor(minimap);
  mapCv.addEventListener('click', (e) => {
    e.stopPropagation();
    minimap.toggle();
    minimap.draw(mapCv, course().at(at()));
  });
  el.go.addEventListener('click', () => ctx.startFree());
  // Menu ☰ : tout ce qui ne sert pas en roulant.
  let confirm = false;
  const SKEY = 'riderbike.son';
  let soundOn = localStorage.getItem(SKEY) !== '0';
  /** Icône dessinée + libellé ; réécrit seulement s'il change. */
  // 0.22.26 (capture iPad : « pas très joli ») : icône dans une pastille, « Nom : état » séparé
  // (état à droite), interrupteur pour activé / coupé ; tuiles du haut sans séparation.
  const setItem = (b: HTMLElement, icon: string, label: string) => {
    const key = `${icon}|${label}`;
    if (b.dataset.k === key) return;
    b.dataset.k = key;
    const ico = `<span class="wi-ico">${icon ? iconSvg(icon, b.classList.contains('w-quick') ? 22 : 18) : ''}</span>`;
    const cut = b.classList.contains('w-quick') ? -1 : label.indexOf(' : ');
    if (cut < 0) {
      b.innerHTML = `${ico}<span class="wi-name">${label}</span>`;
      return;
    }
    const name = label.slice(0, cut), val = label.slice(cut + 3);
    const sw = val === 'activé' || val === 'coupé' || val === 'affichées' || val === 'masquées';
    const on = val === 'activé' || val === 'affichées';
    b.innerHTML = `${ico}<span class="wi-name">${name}</span>${sw ? `<span class="wi-sw${on ? ' on' : ''}"><i></i></span>` : `<span class="wi-val">${val}</span>`}`;
  };
  const item = (label: string, fn: () => void, keep = false, icon = '', quick = false) => {
    const b = h('button', { class: quick ? 'w-item w-quick' : 'w-item' });
    setItem(b, icon, label);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
      if (!keep) panel.classList.remove('open');
      refresh();
    });
    return b;
  };
  const pauseItem = item('', () => void ctx.togglePause(), false, '', true);
  const coffeeItem = item('', () => {
    if (coffee.active) coffee.stop(true);
    else if (coffeeWaitS(session.elapsedS, coffee.used) === 0) ctx.startCoffee();
  }, false, '', true);
  const endItem = item('', () => {
    if (!confirm) {
      confirm = true;
      window.setTimeout(() => { confirm = false; refresh(); }, 5000);
      return;
    }
    confirm = false;
    void ctx.finish(true);
  }, true, '', true);
  const soundItem = item('', () => {
    soundOn = !soundOn;
    localStorage.setItem(SKEY, soundOn ? '1' : '0');
    world?.sound?.setEnabled(soundOn);
  }, true);
  // Coach vocal (0.7.7) : cadence, encouragements, félicitations ; coupé ici ou dans Réglages.
  const coachItem = item('', () => updateProfile({ coach: !profile.coach }), true);
  // Météo choisie à la main (le tirage automatique s'arrête alors pour cette sortie).
  const SKIES: Ambiance[] = ['jour', 'aube', 'soir', 'pluie'];
  const meteoItem = item('', () => {
    if (!world) return;
    const curA = world.ambiance as Ambiance;
    const next = SKIES[(SKIES.indexOf(curA) + 1) % SKIES.length];
    world.weather = null;
    world.fadeTo(next, 3);
    setItem(meteoItem, WEATHER_ICON[next], `Météo : ${WEATHER_LABEL[next]}`);
  }, true);
  // Saison : celle du jour par défaut ; un appui passe à la suivante (gardée pour les sorties suivantes).
  const seasonItem = item('', () => {
    if (!world) return;
    const next = SEASONS[(SEASONS.indexOf(world.season) + 1) % SEASONS.length];
    world.setSeason(next);
    saveSeason(next === seasonOf(new Date()) ? null : next);
    setItem(seasonItem, 'leaf', `Saison : ${SEASON_LABEL[next]}`);
  }, true);
  setItem(seasonItem, 'leaf', `Saison : ${SEASON_LABEL[currentSeason()]}`);
  // Course (0.8.3) : niveau du peloton changé en route (facile → moyen → costaud).
  const LEVEL_ORDER: RaceLevel[] = ['facile', 'moyen', 'costaud'];
  const levelItem = item('', () => {
    if (!rc || rc.over) return;
    const from = rc.setup.level;
    const next = LEVEL_ORDER[(LEVEL_ORDER.indexOf(from) + 1) % LEVEL_ORDER.length];
    if (!rc.setLevel(next)) return;
    log(`Course : niveau ${from} → ${next}`);
    const harder = LEVELS[next].share > LEVELS[from].share;
    const text = harder ? 'Ça accélère en tête ! Le peloton hausse le ton.' : 'Le peloton lève le pied, on souffle un peu.';
    if (rc.started) {
      shout(text, true);
      rhud?.say({ kind: 'info', text, urgent: true });
    }
  }, true);
  // Balade (0.12.0) : demi-tour sur place, aussi par le bouton rond près de la carte.
  const uturnItem = item('Demi-tour', () => roam?.requestUturn(), false, 'uturn');
  uturnItem.style.display = roam ? '' : 'none';
  const uturnBtn = h('button', { class: 'w-uturn', title: 'Demi-tour', 'aria-label': 'Demi-tour' });
  uturnBtn.innerHTML = iconSvg('uturn', 24);
  uturnBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    roam?.requestUturn();
    uturnBtn.classList.add('busy');
  });
  if (roam) roam.onUturn = () => {
    // Un demi-tour se fait au pas.
    motion.speedKmh = Math.min(motion.speedKmh, 10);
  };
  // Pendant une sortie, on ne quitte qu'en la terminant (enregistrement et envoi).
  const quitItem = item('Quitter le monde 3D', () => ctx.back(), false, 'exit');
  const statsItem = item('', () => { showStats = !showStats; }, true, 'gauge');
  const quick = h('div', { class: 'w-quickrow' }, pauseItem, coffeeItem, endItem);
  const panel = h(
    'div',
    { class: 'w-panel' },
    quick,
    levelItem,
    uturnItem,
    h('div', { class: 'w-sec' }, 'Affichage'),
    item('Changer de vue', () => world?.nextView(), false, 'camera'),
    meteoItem,
    seasonItem,
    h('div', { class: 'w-sec' }, 'Réglages'),
    soundItem,
    coachItem,
    statsItem,
    item('Reconnecter les capteurs', () => ctx.reconnectAll(), false, 'refresh'),
    item('Plein écran', () => void toggleFullscreen().then((r) => log(`Plein écran : ${r}`)), false, 'expand'),
    quitItem,
  );
  // Démo (simulateur) : bandeau bien visible et curseur pour se placer n'importe où sur le parcours
  // (vérifier le décor) ; rien n'est enregistré.
  const demoKm = h('span', { class: 'wd-km' });
  const demoSlider = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 0, class: 'wd-range' }) as HTMLInputElement;
  let demoDrag = false;
  demoSlider.addEventListener('pointerdown', (e) => { e.stopPropagation(); demoDrag = true; });
  demoSlider.addEventListener('pointerup', () => { demoDrag = false; });
  demoSlider.addEventListener('click', (e) => e.stopPropagation());
  demoSlider.addEventListener('input', () => {
    launch.cancel();
    motion.distance = (Number(demoSlider.value) / 1000) * course().length;
    refreshDemo();
  });
  const demoBar = h('div', { class: 'w-demo' }, h('span', { class: 'wd-tag' }, 'DÉMO'), h('span', { class: 'wd-hint' }, 'non enregistrée'), demoSlider, demoKm);
  demoBar.addEventListener('click', (e) => e.stopPropagation());
  function refreshDemo(): void {
    const on = simulator.running;
    demoBar.style.display = on ? '' : 'none';
    root?.querySelector('.w-hud')?.classList.toggle('demo-on', on);
    if (!on) return;
    const L = course().length;
    if (!demoDrag) demoSlider.value = String(Math.round((motion.distance / L) * 1000));
    demoKm.textContent = `${fmt(motion.distance / 1000, 2)} / ${fmt(L / 1000, 1)} km`;
  }
  // Survol : lecture, vitesse, curseur, puis rouler depuis le départ ou depuis le point survolé.
  const flySlider = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 0, class: 'wd-range' }) as HTMLInputElement;
  let flyDrag = false;
  flySlider.addEventListener('pointerdown', (e) => { e.stopPropagation(); flyDrag = true; });
  flySlider.addEventListener('pointerup', () => { flyDrag = false; });
  flySlider.addEventListener('input', () => {
    if (world?.fly) world.fly.d = (Number(flySlider.value) / 1000) * course().length;
  });
  const flyPlay = h('button', { class: 'chip big' });
  flyPlay.addEventListener('click', () => {
    const f = world?.fly;
    if (!f) return;
    if (f.paused && f.d >= course().length - 2) f.d = 0;
    f.paused = !f.paused;
    refresh();
  });
  let flyBase = 60;
  const FLY_SPEEDS = [0.5, 1, 2, 4];
  let flyMul = 1;
  const flySpeeds = h('div', { class: 'row fly-speeds' });
  const paintSpeeds = () =>
    flySpeeds.replaceChildren(...FLY_SPEEDS.map((m) => h('button', { class: `chip ${m === flyMul ? 'on' : ''}`, onclick: () => { flyMul = m; if (world?.fly) world.fly.speed = flyBase * m; paintSpeeds(); } }, `×${String(m).replace('.', ',')}`)));
  paintSpeeds();
  const flyInfo = h('div', { class: 'fly-info' });
  const flyRideHere = h('button', { class: 'chip big' }, 'Rouler depuis ici');
  flyRideHere.addEventListener('click', () => {
    const d = world?.fly?.d ?? 0;
    world?.endFly();
    ctx.startFree();
    launch.cancel();
    motion.distance = d;
    refresh();
  });
  const flyRide = h('button', { class: 'chip big w-go-fly' }, '▶ Rouler depuis le départ');
  flyRide.addEventListener('click', () => {
    world?.endFly();
    ctx.startFree();
    refresh();
  });
  const flyClose = h('button', { class: 'chip big' }, 'Fermer');
  flyClose.addEventListener('click', () => ctx.back());
  const flyBar = h(
    'div',
    { class: 'w-fly' },
    h('div', { class: 'fly-head' }, h('span', { class: 'wd-tag' }, 'SURVOL'), h('b', {}, course().name), flyInfo),
    h('div', { class: 'fly-row' }, flyPlay, flySlider, flySpeeds),
    h('div', { class: 'fly-row' }, flyRide, flyRideHere, flyClose),
  );
  flyBar.addEventListener('click', (e) => e.stopPropagation());
  flyBar.addEventListener('pointerdown', (e) => e.stopPropagation());
  function refreshFly(): void {
    const f = world?.fly;
    flyBar.style.display = f ? '' : 'none';
    if (!f) return;
    const c = course();
    const p = c.at(f.d);
    if (!flyDrag) flySlider.value = String(Math.round((f.d / c.length) * 1000));
    flyPlay.textContent = f.paused ? '▶' : '❚❚';
    const ca = world?.climbAt(f.d);
    flyInfo.textContent = `${fmt(f.d / 1000, 1)} / ${fmt(c.length / 1000, 1)} km · ${Math.round(c.alt(f.d))} m · ${p.grade >= 0 ? '' : '−'}${fmt(Math.abs(p.grade), 1)} %${ca ? ` · sommet à ${fmt(ca.toTop / 1000, 1)} km` : ''}`;
  }
  const menuBtn = h('button', { class: 'w-menu-btn', 'aria-label': 'Menu' }, ico('menu', 18), h('span', {}, 'Menu'));
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (world) setItem(meteoItem, WEATHER_ICON[world.ambiance as Ambiance], `Météo : ${WEATHER_LABEL[world.ambiance as Ambiance]}`);
    panel.classList.toggle('open');
  });
  // Météo et heure automatiques : tirées au sort à chaque sortie, elles changent en route
  // (surprise). ?meteo=pluie|nuit|soir|jour fixe l'ambiance (essais).
  const forced = new URLSearchParams(location.search).get('meteo') as Ambiance | null;
  const plan = forced && forced in WEATHER_LABEL ? null : planWeather((Math.random() * 2 ** 31) | 0);
  const amb: Ambiance = plan ? plan[0].ambiance : forced!;
  const gearBtns = h(
    'div',
    { class: 'g-btns' },
    h('button', { onclick: () => ctx.minus() }, '−'),
    h('button', { onclick: () => ctx.plus() }, '+'),
  );
  const hud = h(
    'div',
    { class: 'w-hud' },
    h('div', { class: 'w-shade' }),
    statsBox,
    h('div', { class: 'w-top' }, el.lvl, el.time, menuBtn),
    el.levelUp,
    demoBar,
    flyBar,
    el.work,
    el.gearBox,
    el.shift,
    roam ? roam.el : null,
    roam ? uturnBtn : null,
    el.meteo,
    el.coach,
    el.banner,
    el.ask,
    el.coffee,
    el.launch,
    el.ghost,
    el.finish,
    el.stats,
    el.go,
    h('div', { class: 'w-bottom' }, profileCv, h('div', { class: 'w-pinfo' }, el.pdist, el.pclimb)),
    h('div', { class: 'w-grade' }, el.grade, el.toTop, el.wind, el.advice),
    mapCv,
    panel,
  );
  // Indicateur de vitesse : numéro, braquet, échelle des 24 vitesses (petit puis grand plateau).
  el.gearBox.append(h('div', { class: 'w-label' }, 'Vitesse'), el.gearNum, el.gearLbl, el.gearLadder, gearBtns);
  for (let k = 1; k <= 5; k++) el.gearLadder.append(h('i', {}));
  if (rhud) {
    hud.append(rhud.board, rhud.speaker, rhud.count, rhud.result);
    statsBox.insertBefore(rhud.reserve, el.draft.nextSibling);
    hud.classList.add('racing');
  }
  let lastGear = session.gear;
  root = h('div', { class: 'scene-root' }, canvas, hud, intro.el);
  document.body.append(root);

  let lastNumbers = -Infinity;
  let lastStale: boolean | null = null;
  // Ligne d'arrivée : franchie après au moins 300 m roulés (pas en survol). Sortie libre ou séance
  // finie : enregistrement d'office au bout de 10 s ; séance pas finie : on continue par défaut.
  let lastLaps = motion.laps;
  let lastD = motion.distance;
  const ARRIVAL_MS = 10000;
  const closeArrival = () => {
    arrival = null;
    el.finish.style.display = 'none';
  };
  const watchFinish = () => {
    if (rc || roam) return;
    const laps = motion.laps;
    const d = motion.distance;
    const crossed = !!world && (laps > lastLaps || (!world.loop && lastD < world.finishD && d >= world.finishD));
    lastLaps = laps;
    lastD = d;
    if (!crossed || !ride.active || world?.fly || session.distanceM < 300 || arrival) return;
    const w = ride.workout;
    const done = !w || ride.workoutDone;
    const left = w && !done ? Math.max(0, totalDuration(w) - ride.t) : 0;
    log(`Ligne d'arrivée franchie (${fmt(session.distanceM / 1000, 2)} km)${done ? '' : ` : séance pas finie, encore ${formatClock(left)}`}`);
    say(done ? 'Arrivée ! Bravo.' : 'Arrivée. La séance continue.');
    arrival = {
      until: performance.now() + ARRIVAL_MS,
      finish: done,
      answer: (yes) => {
        closeArrival();
        if (yes) void ctx.finish(true);
        else log('Arrivée : on continue');
      },
    };
    const a = arrival;
    el.finish.replaceChildren(
      h('div', { class: 'wf-flag' }),
      h('div', { class: 'wf-t' }, 'Arrivée !'),
      h('div', { class: 'wf-s' }, `${fmt(session.distanceM / 1000, 2)} km · ${formatDuration(session.elapsedS)} · ${fmt(session.climbM)} m D+`),
      h('div', { class: 'wf-n' }, done ? '' : `Séance pas finie : encore ${formatClock(left)}`),
      h(
        'div',
        { class: 'wf-btns' },
        h('button', { class: 'chip big', onclick: () => a.answer(true) }, 'Terminer et enregistrer'),
        h('button', { class: 'chip big ghost', onclick: () => a.answer(false) }, world?.loop ? 'Faire un tour de plus' : 'Continuer (retour au départ)'),
      ),
    );
    el.finish.style.display = '';
  };
  el.finish.style.display = 'none';

  // Course : classement, commentateur et réserve à chaque seconde de course ; arrivée → podium.
  const speaker = new Speaker();
  let raceSec = -Infinity;
  let wbal = 80 * profile.ftp;
  let resultUntil = 0;
  let resultDone = false;
  const nameOf = (id: number | 'user' | null) => (id === null ? undefined : id === 'user' ? 'Vous' : rc!.racers[id].name);
  const raceTick = () => {
    if (!rc || !rhud) return;
    const said = rhud.countdown(rc.t);
    if (said) {
      if (said === 'Prêts ?') shout('Coureurs, prêts ?', true);
      else if (said === 'Partez !') { shout('Partez !', true); beep(1320, 300); }
      else { shout(said, true); beep(880); }
    }
    const c = course();
    const sec = Math.floor(rc.t);
    if (sec === raceSec) return;
    raceSec = sec;
    const rank = rc.ranking();
    const me = rc.userRank(rank);
    const done = rc.over;
    const raced = done ? rc.total : userRaced();
    const toGo = Math.max(0, rc.total - raced);
    const lap = c.closed ? Math.floor(Math.max(0, raced) / c.length) + 1 : 1;
    rhud.update(rank, toGo, lap, rc.setup.laps);
    if (stageTour && stageTour.results.length) {
      const j = tourJerseys(stageTour);
      world?.setRaceJerseys(j.green, j.kom, j.yellow);
    } else if (!rc.clm) world?.setRaceJerseys(rc.leaderOf('sprint'), rc.leaderOf('kom'));
    if (rc.t < 0) return;
    if (!done) wbal = wbalStep(wbal, live.stale ? 0 : live.powerW, profile.ftp, 1);
    rhud.setReserve(wbal / (80 * profile.ftp));
    const mine = rank[me - 1];
    const ahead = me > 1 ? rank[me - 2] : null;
    const behind = rank[me] ?? null;
    const line = speaker.step({
      t: rc.t,
      rank: me,
      field: rank.length,
      toGo,
      lap,
      laps: rc.setup.laps,
      leaderName: rank[0].id === 'user' ? 'Vous' : rank[0].name,
      ahead: ahead ? { name: ahead.name, gapS: mine.gapS - ahead.gapS } : null,
      behind: behind ? { name: behind.name, gapS: behind.gapS - mine.gapS } : null,
      gapLeadS: mine.gapS,
      leadGroup: rc.leadGroup(rank),
      draft: motion.draft,
      effort: (live.stale ? 0 : live.power3s) / profile.ftp,
      reserve: wbal / (80 * profile.ftp),
      toTop: ride.toTop,
      grade: motion.grade,
      events: rc.events.splice(0),
      names: (id) => rc!.racers[id],
      courseName: c.name,
      finished: done,
      prime: (() => {
        const p = rc.nextPrime(raced);
        return p && !done ? { kind: p.kind, inM: p.at - raced } : null;
      })(),
      primeKinds: rc.primes.map((p) => p.kind),
      clm: rc.clm,
      green: rc.leaderOf('sprint') === 'user',
      kom: rc.leaderOf('kom') === 'user',
      leaderGreen: nameOf(rc.leaderOf('sprint')),
      leaderKom: nameOf(rc.leaderOf('kom')),
    });
    if (line) {
      shout(line.text, line.urgent);
      rhud.say(line);
    }
    if (done && !resultUntil) {
      const final = rc.finalRanking();
      const pos = final.findIndex((e) => e.id === 'user') + 1;
      log(`Course : arrivée ${pos}e sur ${final.length}`);
      pending.race = { rank: pos, field: final.length, green: !rc.clm && rc.leaderOf('sprint') === 'user', kom: !rc.clm && rc.leaderOf('kom') === 'user' };
      if (!ride.demo) addPalmares({ at: Date.now(), course: c.name, rank: pos, field: final.length, km: rc.total / 1000, level: rc.setup.level, mode: rc.clm ? 'clm' : undefined, green: rc.leaderOf('sprint') === 'user', kom: rc.leaderOf('kom') === 'user' });
      ride.label = `${rc.clm ? 'Contre-la-montre' : 'Course'} · ${c.name} · ${pos === 1 ? '1er' : `${pos}e`}/${final.length}`;
      // Tour à étapes : résultat de l'étape ajouté, général et maillots à jour.
      let gc: HTMLElement | null = null;
      if (stageTour) {
        const k = stageTour.results.length;
        const t: Tour = addResult(stageTour, stageResult(final, stageTour.stages[k], rc.points('sprint'), rc.points('kom'), rc.total / 1000));
        saveTour(t);
        stageTour = null;
        const g = userGc(t);
        const j = tourJerseys(t);
        const last = tourDone(t);
        ride.label = `Tour · étape ${k + 1}/${t.stages.length} · ${c.name} · ${pos === 1 ? '1er' : `${pos}e`} · ${g === 1 ? '1er' : `${g}e`} au général`;
        log(`Tour : étape ${k + 1}/${t.stages.length}, ${pos}e de l'étape, ${g}e au général${last ? ' (tour terminé)' : ''}`);
        if (last && !ride.demo) addPalmares({ at: Date.now(), course: `${t.stages.length} étapes`, rank: g, field: final.length, km: t.results.reduce((a, r) => a + r.km, 0), level: t.level, tour: t.stages.length, yellow: j.yellow === 'user', green: j.green === 'user', kom: j.kom === 'user' });
        if (last && g <= 3) pending.race = { ...pending.race!, rank: Math.min(pending.race!.rank, g) };
        gc = h('div', { class: 'rr-gc' }, h('div', { class: 'sec-sub' }, last ? (g === 1 ? 'Vous gagnez le tour !' : 'Classement général final') : `Classement général après l'étape ${k + 1}`), gcTable(t, 3));
        const say = last ? (g === 1 ? 'Et c’est la victoire finale ! Vous remportez le tour !' : `Tour terminé : ${g === 1 ? 'premier' : `${g}e`} au classement général.`) : j.yellow === 'user' ? 'Vous prenez le maillot jaune !' : `Vous êtes ${g}e au classement général.`;
        window.setTimeout(() => shout(say, true), 4000);
      }
      resultUntil = performance.now() + 25000;
      rhud.showResult(final, c.name, () => {
        if (resultDone) return;
        resultDone = true;
        const sum = RaceHud.summary(final, rc ?? undefined);
        if (gc) sum.append(gc.cloneNode(true));
        void ctx.finish(true, sum);
      });
      if (gc) rhud.result.querySelector('.rr-jerseys, .rr-n')?.before(gc);
    }
    if (resultUntil && !resultDone) {
      const rest = resultUntil - performance.now();
      const n = rhud.result.querySelector('.rr-n');
      if (n) n.textContent = `Enregistrement dans ${Math.max(0, Math.ceil(rest / 1000))} s`;
      if (rest <= 0) (rhud.result.querySelector('.wf-btns button') as HTMLElement | null)?.click();
    }
  };

  // Départ lancé : « Départ dans N s », 3-2-1, « Partez ! », puis distance jusqu'à la ligne.
  let saidLaunch = -1;
  function paintLaunch(stale: boolean): void {
    if (!launch.active || !launch.ready || !world || world.fly) {
      el.launch.style.display = 'none';
      return;
    }
    const n = Math.ceil(launch.left);
    const toLine = Math.max(0, Math.round(startLine(launch.closed) - (launch.closed && motion.distance > launch.length / 2 ? motion.distance - launch.length : motion.distance)));
    let big: string;
    let sub: string;
    let cls = 'w-launch';
    if (n > 3) {
      big = String(n);
      sub = stale ? 'Pédalez doucement : le home trainer n\'envoie rien' : 'Départ lancé · roulez doucement';
    } else if (n > 0) {
      big = String(n);
      cls += ' hot';
      sub = 'Préparez-vous';
    } else {
      big = 'Partez !';
      cls += ' go';
      sub = `Ligne de départ dans ${toLine} m`;
    }
    el.launch.className = cls;
    el.launch.style.display = '';
    // Réécrit seulement quand le chiffre change : sinon l'animation repartait à chaque rafraîchissement.
    if (el.launch.dataset.n !== big) {
      el.launch.dataset.n = big;
      el.launch.replaceChildren(h('div', { class: 'wl-n burst', 'data-n': big }, big), h('div', { class: 'wl-s' }));
    }
    el.launch.lastElementChild!.textContent = sub;
    if (n !== saidLaunch) {
      if (saidLaunch === -1 && n >= 9) say('Départ dans dix secondes', true);
      else if (n >= 1 && n <= 3) beep();
      else if (n === 0) say('Partez !', true);
      saidLaunch = n;
    }
  }
  // Fantôme : écart en secondes (et en mètres), annonce quand on passe devant ou derrière, record à l'arrivée.
  let ghostSide = 0;
  let ghostSaidAt = -1e9;
  let ghostDone = false;
  function paintGhost(): void {
    if (!ghost || !world || world.fly || launch.active) {
      el.ghost.style.display = 'none';
      return;
    }
    const myT = session.elapsedS;
    // Position réelle du vélo depuis la ligne (la distance de la sortie, intégrée à part, dérive).
    const c = course();
    const myD = Math.max(0, motion.laps * c.length + motion.distance - startLine(c.closed));
    const g = ghostGap(ghost, myT, myD);
    if (g.s === null && g.m === null) {
      el.ghost.style.display = 'none';
      return;
    }
    const s = g.s ?? 0;
    const ahead = s < 0;
    const m = g.m === null ? '' : `${Math.abs(Math.round(g.m))} m ${g.m > 0 ? 'devant vous' : 'derrière vous'}`;
    el.ghost.style.display = 'flex';
    el.ghost.className = `w-ghost ${Math.abs(s) < 1 ? '' : ahead ? 'ahead' : 'behind'}`;
    const date = new Date(ghost.startedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    el.ghost.innerHTML = `<div class="wg-t">Fantôme · ${ghost.timeS ? 'record' : 'sortie'} du ${date}</div><div class="wg-n">${g.s === null ? '—' : formatGap(s)}</div><div class="wg-s">${m}</div>`;
    // Annonces : dépassement (écart d'au moins 3 s, une toutes les 30 s au plus).
    const side = s <= -3 ? 1 : s >= 3 ? -1 : 0;
    if (side && side !== ghostSide && myT - ghostSaidAt > 30) {
      if (ghostSide !== 0 || myT > 60) say(side > 0 ? 'Vous passez devant votre fantôme !' : 'Votre fantôme repasse devant.', true);
      ghostSaidAt = myT;
    }
    if (side) ghostSide = side;
    // Arrivée : nouveau record ?
    if (!ghostDone && ghost.timeS && myD >= ghostTarget0) {
      ghostDone = true;
      const diff = Math.round(ghost.timeS - myT);
      say(diff > 0 ? `Nouveau record ! ${diff} secondes de mieux que votre fantôme.` : `Votre fantôme garde son record, de ${Math.max(1, -diff)} secondes.`, true);
      log(`Fantôme : arrivée ${diff > 0 ? 'en avance' : 'en retard'} de ${Math.abs(diff)} s`);
    }
  }
  function refresh(): void {
    roamTick();
    paintGhost();
    if (roam) {
      uturnBtn.classList.toggle('busy', roam.pending);
      const p = course().at(motion.distance);
      const n = trail.length;
      if (!n || Math.hypot(p.x - trail[n - 2], p.z - trail[n - 1]) > 15) {
        trail.push(p.x, p.z);
        if (trail.length > 8000) trail.splice(0, 2000);
      }
    }
    watchFinish();
    raceTick();
    if (arrival) {
      const rest = arrival.until - performance.now();
      const n = el.finish.querySelector('.wf-n') as HTMLElement | null;
      if (rest <= 0) arrival.answer(arrival.finish);
      else if (n && arrival.finish) n.textContent = `Enregistrement dans ${Math.ceil(rest / 1000)} s`;
      if (!ride.active) closeArrival();
    }
    refreshDemo();
    refreshFly();
    hud.classList.toggle('flying', !!world?.fly);
    // Vue cockpit : profil masqué et chiffres réduits (sinon ils cachent le guidon et le compteur).
    hud.classList.toggle('cockpit', world?.view === 4);
    const stale = live.stale;
    // Chiffres : une mise à jour par seconde (lisibles), le reste suit à 250 ms.
    const now = performance.now();
    if (now - lastNumbers >= 1000 || stale !== lastStale) {
      lastNumbers = now;
      lastStale = stale;
      const c = course();
      const pw = stale ? 0 : live.powerW;
      const f = pw / profile.ftp;
      const z = pw <= 0 ? -1 : f < 0.56 ? 0 : f < 0.76 ? 1 : f < 0.91 ? 2 : f < 1.06 ? 3 : f < 1.21 ? 4 : 5;
      el.power.textContent = stale ? '—' : fmt(pw);
      el.power.style.color = z >= 0 ? zoneColor(f) : '';
      zones.querySelectorAll('i').forEach((t, k) => t.classList.toggle('on', k <= z));
      el.zone.textContent = z >= 0 ? `Z${z + 1}` : 'Z–';
      el.zone.style.background = z >= 0 ? zoneColor(f) : '';
      el.avg.textContent = `moy. ${session.elapsedS > 1 ? fmt(session.workJ / session.elapsedS) : '—'} W`;
      if (!launch.active) session.maxSpeedKmh = Math.max(session.maxSpeedKmh, motion.speedKmh);
      // Reste jusqu'à la ligne d'arrivée (tour en cours sur une boucle) ; pas en balade libre.
      const leftM = roam ? null : Math.max(0, c.closed ? c.length - motion.distance : c.length - 8 - motion.distance);
      const kpi: Record<KpiId, string> = {
        hr: live.heartRate ? `${live.heartRate}` : '—',
        cad: stale ? '—' : fmt(live.cadenceRpm),
        speed: fmt(motion.speedKmh, 1),
        vavg: session.elapsedS > 5 ? fmt((session.distanceM / session.elapsedS) * 3.6, 1) : '—',
        vmax: fmt(session.maxSpeedKmh, 1),
        ftp: stale ? '—' : fmt(f * 100),
        wkg: stale ? '—' : fmt(live.power3s / profile.weightKg, 1),
        dist: fmt(session.distanceM / 1000, 2),
        left: leftM === null ? '—' : fmt(leftM / 1000, 1),
        climb: fmt(session.climbM),
        climbLeft: roam ? '—' : fmt(Math.max(0, c.climb - session.climbM)),
        kj: fmt(session.workJ / 1000),
        // Estimation usuelle (rendement ≈ 24 %) : 1 kJ fourni au pédalier ≈ 1 kcal dépensée.
        kcal: fmt(session.workJ / 1000),
      };
      for (const x of T) x.v.textContent = kpi[x.id];
      const tip = advice(motion.grade, profile.ftp, motion.params());
      el.advice.textContent = tip && !launch.active ? `conseil ${tip.cad}\u00a0tr/min · ${tip.kmh}\u00a0km/h` : '';
      // La cadence et le conseil changent de couleur : vert dans la plage, orange en dehors.
      const rpm = stale || launch.active ? 0 : Math.round(live.cadenceRpm);
      const inRange = !!tip && Math.abs(rpm - tip.cad) <= 5;
      for (const e of [el.advice, T.find((x) => x.id === 'cad')?.t]) {
        e?.classList.toggle('cad-ok', !!tip && rpm > 0 && inRange);
        e?.classList.toggle('cad-out', !!tip && rpm > 0 && !inRange);
      }
      el.time.textContent = formatDuration(session.elapsedS);
      liveLevel(c);
      el.pdist.textContent = `${fmt(motion.distance / 1000, 2)} km ⟶ ${fmt(c.length / 1000, 2)} km`;
      el.pclimb.textContent = `${fmt(session.climbM)} m ↗ ${Math.round(c.climb)} m`;
      // Compteur sur le cintre (vue cockpit).
      el.wind.textContent = windLabel();
      const ca = world?.climbAt(motion.distance);
      el.toTop.textContent = ca ? `sommet à ${fmt(ca.toTop / 1000, ca.toTop < 1000 ? 2 : 1)} km` : '';
      el.toTop.style.display = ca ? '' : 'none';
      ride.toTop = ca ? ca.toTop : null;
      world?.setComputer([stale ? '—' : `${Math.round(pw)}W`, `${fmt(motion.speedKmh, 1)}`, `${fmt(motion.grade, 1)}%`]);
    }
    const gr = world?.fly ? course().at(world.fly.d).grade : motion.grade;
    el.grade.textContent = `${gr >= 1.5 ? '▲ ' : gr <= -1.5 ? '▼ ' : ''}${fmt(Math.abs(gr), 1)} %`;
    el.grade.dataset.mot = gradeWord(gr);
    el.grade.style.color = gradeColor(gr);
    const erg = session.mode === 'erg';
    el.gearLadder.style.display = erg ? 'none' : '';
    el.gearNum.textContent = erg ? `${session.intensity} %` : `${session.gear}`;
    el.gearLbl.textContent = erg ? `ERG · ${session.ergTarget} W` : gearLabel(session.gear);
    el.gearBox.dataset.niveau = erg ? '' : String(gearLevel(session.gear));
    if (!erg) {
      el.gearLadder.querySelectorAll('i').forEach((t, k) => t.classList.toggle('on', k < gearLevel(session.gear)));
      if (session.gear !== lastGear) {
        // Changement de vitesse (Click, boutons + / −) : annonce bien visible.
        const up = session.gear > lastGear;
        el.shift.textContent = `${up ? '▲' : '▼'} ${session.gear}  ·  ${gearLabel(session.gear)}`;
        // Relance l'animation à chaque changement, même rapproché.
        el.shift.className = 'w-shift';
        void el.shift.offsetWidth;
        el.shift.className = `w-shift show ${up ? 'up' : 'down'}`;
        el.gearBox.classList.remove('pulse');
        void el.gearBox.offsetWidth;
        el.gearBox.classList.add('pulse', up ? 'up' : 'down');
        el.gearBox.classList.remove(up ? 'down' : 'up');
        lastGear = session.gear;
      }
    }
    // Aspiration derrière un cycliste IA : vitesse virtuelle et résistance du home trainer.
    // Contre-la-montre : pas d'aspiration (départs séparés).
    motion.draft = rc?.clm ? 0 : (world?.draft ?? 0);
    if (world) {
      motion.road = world.roadKindAt(motion.distance);
      motion.wet = world.wet;
    }
    el.draft.style.opacity = motion.draft > 0.05 ? '1' : '0';
    (el.draft.lastChild as HTMLElement).style.width = `${Math.round(motion.draft * 100)}%`;
    setItem(pauseItem, session.paused ? 'play' : 'pause', session.paused ? 'Reprendre' : 'Pause');
    setItem(statsItem, 'gauge', `Images par seconde : ${showStats ? 'affichées' : 'masquées'}`);
    quick.style.display = ride.active ? '' : 'none';
    pauseItem.style.display = ride.active ? '' : 'none';
    {
      const wait = coffeeWaitS(session.elapsedS, coffee.used);
      setItem(coffeeItem, 'cup', coffee.active ? 'Finir le café' : wait > 0 ? `Café dans ${Math.ceil(wait / 60)} min` : 'Pause café');
      coffeeItem.style.display = ride.active ? '' : 'none';
      coffeeItem.classList.toggle('off', !coffee.active && wait > 0);
    }
    // Question posée depuis la télécommande (appui long) et compte à rebours de la pause café.
    el.ask.textContent = coffee.ask && ride.active ? coffee.ask.text : '';
    el.ask.style.display = el.ask.textContent ? '' : 'none';
    el.ask.classList.toggle('info', coffee.ask?.kind === 'info');
    if (coffee.active) {
      el.coffee.style.display = '';
      el.coffee.innerHTML = `${iconSvg('cup', 34)}<div class="wc-t">Pause café</div><div class="wc-n">${formatClock(Math.ceil(coffee.remainingS))}</div><div class="wc-s">Le cycliste continue seul · appuyez sur Pause café pour reprendre plus tôt</div>`;
    } else el.coffee.style.display = 'none';
    setItem(endItem, 'stop', confirm ? 'Confirmer ?' : 'Terminer');
    quitItem.style.display = ride.active ? 'none' : '';
    endItem.classList.toggle('danger', confirm);
    endItem.style.display = ride.active ? '' : 'none';
    if (rc) setItem(levelItem, 'gauge', `Niveau du peloton : ${LEVELS[rc.setup.level].label}`);
    levelItem.style.display = rc && !rc.over ? '' : 'none';
    setItem(soundItem, soundOn ? 'volume' : 'mute', soundOn ? 'Son : activé' : 'Son : coupé');
    setItem(coachItem, 'coach', !profile.voice ? 'Coach vocal : voix coupée (Réglages)' : profile.coach ? 'Coach vocal : activé' : 'Coach vocal : coupé');
    el.go.style.display = ride.active ? 'none' : '';
    // Séance en cours.
    const w = ride.workout;
    const pos = ride.position;
    if (w && pos && !ride.workoutDone) {
      const s = w.steps[pos.index];
      const next = w.steps[pos.index + 1];
      el.work.style.display = '';
      el.work.style.borderColor = zoneColor(pos.power);
      el.work.replaceChildren(
        h('div', { class: 'w-label' }, `${KIND_LABEL[s.kind]}${s.reps && s.reps > 1 ? ` ${s.rep}/${s.reps}` : ''} · bloc ${pos.index + 1}/${w.steps.length}`),
        h('div', { class: 'w-work-row' }, h('div', { class: 'w-big' }, formatClock(pos.remaining)), h('div', { class: 'w-big tgt' }, s.kind === 'libre' ? 'libre' : `${session.ergTarget} W`)),
        ...(ride.hrCap === null ? [] : [h('div', { class: 'w-advice' }, `plafond ${ride.hrCap} bpm${ride.cap.factor < 1 ? ` · puissance −${Math.round((1 - ride.cap.factor) * 100)} %` : ''}`)]),
        h('div', { class: 'w-sub' }, `${formatClock(ride.t)} / ${formatClock(totalDuration(w))}${next ? ` · ensuite ${KIND_LABEL[next.kind].toLowerCase()} ${formatClock(next.durationS)}` : ''}`),
      );
    } else el.work.style.display = 'none';
    // Pendant le départ, le compte à rebours le dit déjà : pas de message sur les grands chiffres.
    el.banner.textContent = session.paused && ride.active ? 'En pause' : stale && ride.active && !launch.active ? 'En attente du home trainer…' : '';
    paintLaunch(stale);
    el.banner.style.display = el.banner.textContent ? '' : 'none';
    el.stats.style.display = showStats ? '' : 'none';
    const pw = Math.round(profileCv.clientWidth * Math.min(2, devicePixelRatio || 1));
    if (pw > 100 && Math.abs(pw - profileCv.width) > 4) { profileCv.width = pw; profileCv.height = Math.round(pw * profileCv.clientHeight / profileCv.clientWidth); }
    drawProfile(profileCv);
    const mw = Math.round(mapCv.clientWidth * Math.min(2.5, devicePixelRatio || 1));
    if (mw > 60 && Math.abs(mw - mapCv.width) > 4) mapCv.width = mapCv.height = mw;
    minimap.draw(mapCv, course().at(at()));
  }
  refresh();
  // Niveau en direct (0.8.11) : jauge près du chrono, annonce au passage d'un niveau.
  function liveLevel(c: ReturnType<typeof course>): void {
    const counts = ride.active && !ride.demo;
    const gain = counts ? liveXp(session.workJ / 1000, courseFactor(c.length / 1000, c.climb), !!rc) : 0;
    const l = levelOf(progress().xp + gain);
    (el.lvl.firstChild as HTMLElement).textContent = `Niv. ${l.level}`;
    ((el.lvl.lastChild as HTMLElement).firstChild as HTMLElement).style.width = `${(l.pct * 100).toFixed(1)}%`;
    el.lvl.title = l.level >= MAX_LEVEL ? 'Niveau maximal' : `+${Math.round(gain)} XP pendant cette sortie`;
    if (shownLevel && l.level > shownLevel && counts) levelUp(shownLevel, l.level);
    shownLevel = l.level;
  }
  function levelUp(from: number, to: number): void {
    const got = unlockedBetween(from, to).map(unlockLabel);
    el.levelUp.replaceChildren(
      h('small', {}, 'Nouveau niveau'),
      h('b', {}, `Niveau ${to} atteint !`),
      ...(got.length ? [h('div', { class: 'lv-got' }, ...got.map((g) => h('span', {}, g))), h('div', { class: 'lv-tip' }, 'À retrouver dans Mon cycliste › Nouveautés')] : []),
    );
    el.levelUp.className = 'w-levelup';
    void el.levelUp.offsetWidth;
    el.levelUp.className = 'w-levelup show';
    clearTimeout(levelTimer);
    levelTimer = window.setTimeout(() => (el.levelUp.className = 'w-levelup'), 8000);
    const text = `Niveau ${to} atteint !${got.length ? ` Vous débloquez : ${got.join(', ')}.` : ''}`;
    log(`XP : ${text}`);
    if (rhud) rhud.say({ kind: 'big', text, urgent: true });
    else {
      beep(988, 140);
      say(text, true);
    }
  }

  timer = window.setInterval(refresh, 250);

  const { World } = await import('../scene/world');
  let wd = new World(canvas, q);
  {
    const { Sounds } = await import('../scene/sound');
    const snd = new Sounds(soundOn);
    wd.sound = snd;
    snd.unlock();
    root?.addEventListener('pointerdown', () => snd.unlock());
  }
  if (location.search.includes('debug')) Object.assign(window as unknown as Record<string, unknown>, { rbWorld: wd, rbCoffee: coffee, rbMotion: motion, rbLaunch: launch, rbRide: ride, rbSession: session, rbCloud: CLOUD, rbRoam: roam, rbRace: rc, rbLog: logText });
  // Un doigt : tourner autour du cycliste ; deux doigts : zoom (écartement).
  {
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const el = canvas as HTMLCanvasElement;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pinch = 0;
    });
    el.addEventListener('pointermove', (e) => {
      const old = pts.get(e.pointerId);
      if (!old) return;
      const now = { x: e.clientX, y: e.clientY };
      if (pts.size === 1) {
        wd.orbit(-(now.x - old.x) * 0.008, (now.y - old.y) * 0.006);
      } else if (pts.size === 2) {
        pts.set(e.pointerId, now);
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && d > 0) wd.zoomBy(pinch / d);
        pinch = d;
        return;
      }
      pts.set(e.pointerId, now);
    });
    // Toucher bref sans glisser : vue suivante ; ferme aussi le menu.
    let tap: { x: number; y: number; t: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      tap = pts.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    });
    const up = (e: PointerEvent) => {
      if (tap && pts.size === 1 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10 && performance.now() - tap.t < 350) {
        const panel = root?.querySelector('.w-panel');
        if (panel?.classList.contains('open')) panel.classList.remove('open');
        else wd.nextView();
      }
      tap = null;
      pts.delete(e.pointerId);
      pinch = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      wd.zoomBy(Math.exp(e.deltaY * 0.001));
    }, { passive: false });
  }
  world = wd;
  motion.realBraking = !!rc;
  wd.ambiance = amb;
  wd.weather = plan;
  if (!roam) wd.partners = loadPartners();
  wd.ghostAt = () => {
    if (!ghost) return null;
    const c = course();
    const line = startLine(c.closed);
    if (launch.active) return { d: line, kmh: 0, cad: 0 };
    const t = session.smoothElapsedS;
    const d = smoothDistAt(ghost, t);
    if (d === null) return null;
    const d1 = smoothDistAt(ghost, t + 1) ?? d;
    return { d: line + d, kmh: (d1 - d) * 3.6, cad: ghost.cad[Math.min(ghost.cad.length - 1, Math.floor(t) + 1)] };
  };
  if (rc) {
    const race = rc;
    wd.race = race;
    wd.raceStart = raceStart;
    // Avant le départ, l'utilisateur reste sur la ligne.
    wd.raceUser = () => {
      if (race.t < 0) {
        motion.distance = raceStart;
        motion.speedKmh = 0;
        motion.laps = 0;
      }
      return { raced: userRaced(), speedKmh: motion.speedKmh, kg: motion.massKg };
    };
  }
  wd.onWeather = (a) => {
    log(`Météo : ${WEATHER_LABEL[a]}`);
    el.meteo.textContent = WEATHER_LABEL[a];
    el.meteo.className = 'w-meteo';
    void el.meteo.offsetWidth;
    el.meteo.className = 'w-meteo show';
  };
  // Phrase du coach : aussi écrite un moment à l'écran (utile son coupé).
  ride.onCoach = (l) => {
    el.coach.textContent = l.text;
    el.coach.className = `w-coach ${l.kind}`;
    void el.coach.offsetWidth;
    el.coach.className = `w-coach ${l.kind} show`;
    if (l.kind === 'boire') wd.riderDrink();
  };
  wd.onPhoto = (img, k) => {
    ride.addPhoto({ img, t: session.elapsedS, alt: Math.round(k.topAlt), course: course().name });
    log(`Photo prise au sommet (${Math.round(k.topAlt)} m)`);
    el.meteo.textContent = `Photo au sommet · ${Math.round(k.topAlt).toLocaleString('fr-FR')} m`;
    el.meteo.className = 'w-meteo';
    void el.meteo.offsetWidth;
    el.meteo.className = 'w-meteo show';
  };
  if (flying) {
    // Un tour en 3 min environ (×1), entre 25 et 200 m/s.
    flyBase = Math.max(25, Math.min(200, course().length / 180));
    wd.fly = { d: 0, speed: flyBase * flyMul, paused: false };
    log(`Survol : ${course().name}`);
  }
  wd.state = () => ({ distance: wd.fly ? wd.fly.d : motion.distance, cadenceRpm: coffee.active ? 78 : live.stale || session.paused || motion.braking ? 0 : live.cadenceRpm, speedKmh: motion.speedKmh, drops: motion.drops && !motion.braking });
  window.addEventListener('resize', onResize);
  try {
    const buildAt = performance.now();
    await wd.build((p, s) => {
      intro.set(p, s);
    });
    log(loadLine(buildAt - openedAt, performance.now() - openedAt, wd.buildTimes));
  } catch (e) {
    intro.error(`Erreur : ${(e as Error).message}`);
    log(`Monde 3D : erreur ${(e as Error).message}`);
    return;
  }
  if (world !== wd) return;
  intro.close();
  log(`Monde 3D : qualité ${q.name}, ${wd.treeCount} arbres proches, ombres ${q.shadows || 'non'}, ${wd.envSource}`);
  if (wd.shaderInfo) log(`Monde 3D : shaders ${wd.shaderInfo}`);
  const startedAt = performance.now();
  let autoDone = !auto;
  if (benchNext) {
    benchNext = false;
    // Après la mise en route (textures, shaders) ; l'image se fige le temps de la mesure.
    window.setTimeout(() => {
      if (world !== wd || document.visibilityState !== 'visible') return;
      try {
        log(wd.benchGpu());
        say('Mesure terminée, voir le Journal', true);
      } catch (e) {
        log(`Mesure graphique impossible (${(e as Error).message})`);
      }
    }, 20000);
  }
  // Qualité automatique (0.8.37) : mesure de 15 à 30 s après l'ouverture (les premières
  // secondes, l'iPad compile les shaders et charge les textures : les i/s n'y veulent rien dire),
  // et le choix vaut pour les sorties suivantes. Plus de rechargement du monde en pleine sortie
  // (il relançait tout le chargement, même si l'on était passé dans les réglages entre-temps).
  const autoFps: number[] = [];
  // Démo (0.8.43) : le cycliste attend quelques secondes pied à terre avant de partir.
  if (simulator.running) simulator.hold(4);
  const onStats = (s: WorldStats) => {
    el.stats.textContent = `${fmt(s.fps, 0)} i/s · ${s.calls} appels · ${fmt(s.triangles / 1000, 0)} k tri · ×${fmt(s.pixelRatio, 2)}${s.heapMo ? ` · ${fmt(s.heapMo, 0)} Mo` : ''}`;
    if (autoDone) return;
    const t = performance.now() - startedAt;
    if (t < 15000 || document.visibilityState !== 'visible') return;
    autoFps.push(s.fps);
    if (t < 30000) return;
    autoDone = true;
    const fps = autoFps.reduce((a, b) => a + b, 0) / autoFps.length;
    // Écran plafonné à 30 i/s (économie d'énergie, 0.8.36) : 29 i/s ne veut alors pas dire
    // que l'iPad peine ; on ne descend en basse que sous 80 % du plafond mesuré.
    const limit = Math.min(40, Number.isFinite(screenRate) ? screenRate * 0.8 : 40);
    const chosen: QualityName = fps < limit ? 'basse' : 'moyenne';
    saveQuality(chosen);
    log(`Qualité automatique : ${chosen} (${fmt(fps, 0)} i/s en moyenne de 15 à 30 s), appliquée à la prochaine sortie`);
  };
  wd.start(onStats);
  roamReady = true;
  launch.go();

  /**
   * Balade libre : le tronçon suivant est construit dans un second monde (même moteur de rendu)
   * pendant que le premier continue de tourner, puis il prend le relais au même endroit.
   */
  async function swapLeg(next: Leg, from: number, at?: (d: number) => number): Promise<boolean> {
    const { World } = await import('../scene/world');
    const old = wd;
    const t0 = performance.now();
    const B = new World(canvas, q, old, next.course);
    B.ambiance = old.ambiance;
    B.weather = old.weather;
    B.onWeather = old.onWeather;
    B.onPhoto = old.onPhoto;
    B.state = () => ({ distance: motion.distance, cadenceRpm: coffee.active ? 78 : live.stale || session.paused || motion.braking ? 0 : live.cadenceRpm, speedKmh: motion.speedKmh, drops: motion.drops && !motion.braking });
    // Étapes les plus longues notées au Journal (réglage de la Balade sur l'iPad).
    const spans: [string, number][] = [];
    let lastT = performance.now();
    let lastS = 'début';
    try {
      await B.build((_, label) => {
        const t = performance.now();
        spans.push([lastS, t - lastT]);
        lastT = t;
        lastS = label;
      });
      spans.push([lastS, performance.now() - lastT]);
    } catch (e) {
      log(`Balade : construction du tronçon impossible (${(e as Error).message})`);
      B.dispose(true, world ?? undefined);
      return false;
    }
    if (world !== old || !roam) {
      B.dispose(true, world ?? undefined);
      return false;
    }
    // Où est le cycliste sur le nouveau tronçon ? Près de la position attendue, au point le plus proche.
    const p = course().at(motion.distance);
    const gi = roam.edgeAt(motion.distance);
    const into = motion.distance - roam.edgeStart(gi);
    const li = gi - from;
    const nc = next.course;
    const guess = at ? at(motion.distance) : (li > 0 ? next.ends[li - 1] : 0) + into;
    let best = -1;
    let bd = Infinity;
    for (let i = Math.max(0, Math.floor((guess - 120) / nc.ds)); i <= Math.min(nc.n - 1, Math.ceil((guess + 120) / nc.ds)); i++) {
      const dd = Math.hypot(nc.x[i] - p.x, nc.z[i] - p.z);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    if (best < 0 || bd > 6) {
      log(`Balade : relais refusé (cycliste à ${Math.round(bd)} m du nouveau tronçon)`);
      B.dispose(true, world ?? undefined);
      return false;
    }
    setCourse(nc);
    motion.distance = Math.min(nc.length - 1, best * nc.ds);
    const snd = old.sound;
    B.takeOver(old);
    B.sound = snd;
    wd = B;
    world = B;
    if (location.search.includes('debug')) (window as unknown as Record<string, unknown>).rbWorld = B;
    B.start(onStats);
    minimap = mapFor(new MiniMap(nc, gradeColor));
    const slow = spans.sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, ms]) => `${l} ${fmt(ms / 1000, 1)} s`).join(', ');
    log(`Balade : tronçon de ${fmt(nc.length / 1000, 1)} km prêt en ${fmt((performance.now() - t0) / 1000, 1)} s (${slow} ; blocs ${B.longestSlices.map((b) => `${Math.round(b.ms)} ms ${b.label}`).join(', ')})`);
    return true;
  }
  function roamTick(): void {
    if (roam && roamReady && world === wd && !world.fly) roam.tick(motion.distance, wd.steerNow(), swapLeg);
  }
}

function onResize(): void {
  world?.resize();
}

/** Vent ressenti sur la route : de face, de dos ou de côté (km/h). */
function windLabel(): string {
  const kmh = motion.wind.speed * 3.6;
  if (kmh < 2) return 'pas de vent';
  const along = motion.headwind / Math.max(0.01, motion.wind.speed);
  const dir = along > 0.5 ? 'de face' : along < -0.5 ? 'de dos' : 'de côté';
  return `vent ${dir} ${Math.round(kmh)} km/h`;
}

export function closeWorld(): void {
  arrival = null;
  launch.cancel();
  motion.draft = 0;
  motion.road = 'route';
  motion.wet = false;
  window.clearInterval(timer);
  world?.dispose();
  world = null;
  root?.remove();
  root = null;
  window.removeEventListener('resize', onResize);
}

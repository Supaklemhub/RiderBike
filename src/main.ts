// RiderBike — application (lot 0 : labo de levée des risques).
// Copyright (C) 2026 Supaklemhub. Distribué sous licence GNU AGPL v3 ou ultérieure.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { STEER_BUTTON, steerAngle } from './app/steer';
import { slider } from './ui/slide';
import { ico } from './ui/icons';
import './ui/style.css';
import { live } from './app/live';
import { formatDuration, session } from './app/session';
import { bluetoothAvailable, STATE_LABEL, type BleLink } from './ble/link';
import { clearLog, log, logLines, logText, onLog } from './ble/log';
import { COURSE_POINTS, ObcRemote, SEND_STATUS, courseFrames, summaryFrame } from './ble/obc';
import { congrats, showCongrats } from './ui/congrats';
if (location.search.includes('debug')) (window as unknown as { rbCongrats: typeof showCongrats }).rbCongrats = showCongrats;
import { CadenceSensor, HeartRateMonitor, Trainer } from './ble/trainer';
import { detectBrowser } from './platform/browser';
import { fullscreenSupported, isFullscreen, toggleFullscreen } from './platform/fullscreen';
import { recordVisit, requestPersist } from './platform/storage';
import { capped30, measureScreenRate, screenRate } from './platform/display';
import { disableWakeLock, enableWakeLock, wakeLockActive, wakeLockSupported, wakeMethod } from './platform/wakelock';
import { simulator } from './sim/simulator';
import { ride } from './app/ride';
import { STEP_S, TEST_STEPS, testLine, testVerdict, type StepResult } from './app/trainer-test';
import { cyclisteView } from './ui/cycliste';
import { syncXp } from './ui/xp';
import { checkPending, finishRide, parcoursView, reglagesView, type SetSection, resetRidesCount, seanceView, selectWorkout, startRide, type SeanceCtx } from './ui/seance';
import { accueilView, refreshAccueil, staleAccueil, type AccueilCtx } from './ui/accueil';
import { logoMark, splash, wordmark } from './ui/brand';
import { loadAvatarData } from './scene/avatar';
import { pairingScreen } from './ui/pairing';
import { arrivalAnswer, closeWorld, nextWorldView, openWorld, setWorldSteer, requestFlyover, requestRace, requestBalade, worldOpen, requestGpuBench, gpuBenchPending, type WorldCtx } from './ui/world-view';
import { loadRaceSetup, raceView, saveRaceSetup, type RaceCtx } from './ui/race-view';
import { formFor, nextStage } from './app/tour';
import { baladeView, type BaladeCtx } from './ui/balade-view';
import { coffee, coffeeWaitS } from './app/coffee';
import { GEARS, gearLabel, motion, TRAINER_CW, inDraft, trainerGrade } from './app/motion';
import { course, savedCourseId, useCourse } from './scene/course';
import { KIND_LABEL, totalDuration } from './workout/model';
import { profile } from './app/profile';
import { loadIntervals } from './net/intervals';
import { savedQuality } from './scene/quality';
import { fmt, h } from './ui/dom';

const VERSION = __APP_VERSION__;
const browser = detectBrowser();
const trainer = new Trainer();
const hrm = new HeartRateMonitor();
const cad = new CadenceSensor();
const remote = new ObcRemote(VERSION);

log(`RiderBike ${VERSION} — ${browser.name} — affichage ${browser.displayMode}`);
log(`Navigateur : ${navigator.userAgent}`);

// ------------------------------------------------------------------ actions

async function applyTrainer(): Promise<void> {
  if (!trainer.canControl) return;
  if (session.mode === 'erg') await trainer.setErg(session.ergTarget);
  else if (session.mode === 'pente') await trainer.setGrade(session.grade);
}

// ------------------------------------------------------------------ pause café et boutons à appui long

/** Démarre la pause café : le home trainer relâche la résistance, le chrono continue. */
function startCoffee(): void {
  if (!ride.active || coffee.active || session.paused) return;
  coffee.start();
  log(`Pause café (${coffee.used}e de la sortie)`);
  void trainer.pause();
}
coffee.onEnd = () => {
  log('Fin de la pause café');
  void trainer.resume().then(applyTrainer);
};

/** Bouton « Pause café » : appui long = proposer, appui = valider ; pendant la pause, appui = reprendre. */
function coffeeAsk(): void {
  if (!ride.active) return;
  if (coffee.active) return coffee.stop(true);
  const wait = coffeeWaitS(session.elapsedS, coffee.used);
  if (wait > 0) coffee.setAsk('info', `Pause café déjà prise · prochaine dans ${Math.ceil(wait / 60)} min`, 4);
  else coffee.setAsk('coffee', 'Pause café de 3 min ? Appuyez à nouveau pour valider');
}

function finishAsk(): void {
  if (ride.active) coffee.setAsk('finish', 'Terminer la sortie ? Appuyez à nouveau pour valider');
}

const LONG_MS = 700;
const holds = new Map<number, number>();
/** Boutons à appui long (0x43 terminer, 0x44 pause café) : un appui bref valide la question posée. */
function holdButton(id: number, down: boolean): void {
  const kind = id === 0x43 ? 'finish' : 'coffee';
  if (!down) {
    window.clearTimeout(holds.get(id));
    holds.delete(id);
    return;
  }
  if (coffee.asking(kind)) {
    coffee.clearAsk();
    if (kind === 'finish') void worldCtx.finish(true);
    else startCoffee();
    return;
  }
  if (kind === 'coffee' && coffee.active) {
    coffee.stop(true);
    return;
  }
  window.clearTimeout(holds.get(id));
  holds.set(id, window.setTimeout(() => {
    holds.delete(id);
    if (kind === 'finish') finishAsk();
    else coffeeAsk();
  }, LONG_MS));
}

let steerSeen = false;
remote.onButton((e) => {
  // Guidon (0.8.59) : bouton analogique, envoyé en continu ; pas de rendu de la page à chaque valeur.
  if (e.id === STEER_BUTTON) {
    if (!steerSeen) log('Guidon : angle reçu de RiderBike Control');
    steerSeen = true;
    setWorldSteer(steerAngle(e.state || 128));
    return;
  }
  if (e.id === 0x43 || e.id === 0x44) {
    holdButton(e.id, e.state > 0);
    render();
    return;
  }
  if (!e.state) return;
  switch (e.id) {
    case 0x45: // caméra suivante
      nextWorldView();
      break;
    case 0x01: // vitesse +
      if (session.mode === 'erg') changeIntensity(5);
      else session.shift(1);
      break;
    case 0x02: // vitesse −
      if (session.mode === 'erg') changeIntensity(-5);
      else session.shift(-1);
      break;
    case 0x30:
      changeIntensity(5);
      break;
    case 0x31:
      changeIntensity(-5);
      break;
    case 0x33:
      void togglePause();
      break;
    case 0x34:
      if (session.paused) void togglePause();
      break;
    case 0x40: // RiderBike Control : terminer et enregistrer
      if (ride.active) void worldCtx.finish(true);
      break;
    case 0x41: // RiderBike Control : envoyer sur Intervals.icu
    case 0x42:
      // Arrivée franchie : oui = terminer, non = continuer ; sinon page « Bravo » (envoi Intervals.icu).
      if (!arrivalAnswer(e.id === 0x41)) congrats()?.answer(e.id === 0x41);
      break;
  }
  render();
});

function changeIntensity(d: number): void {
  session.changeIntensity(d);
  void applyTrainer();
}

async function togglePause(): Promise<void> {
  session.paused = !session.paused;
  log(session.paused ? 'Pause' : 'Reprise');
  if (session.paused) await trainer.pause();
  else {
    await trainer.resume();
    await applyTrainer();
  }
  session.emit();
}

// ------------------------------------------------------------------ mise en page

const app = document.getElementById('app')!;
type Tab = 'accueil' | 'parcours' | 'balade' | 'course' | 'cycliste' | 'tableau' | 'seance' | 'capteurs' | 'reglages' | 'ipad' | 'scene' | 'journal' | 'outils';
// 0.8.26 (demandé) : l'appli s'ouvre toujours sur l'Accueil, même après un rechargement
// (l'onglet reste dans l'adresse pour le bouton Retour, mais n'est plus repris au lancement).
let tab = 'accueil' as Tab;
if (location.hash && location.hash !== '#accueil') history.replaceState(null, '', `${location.pathname}${location.search}#accueil`);

const content = h('main', { class: 'content' });
const tabsBar = h('nav', { class: 'tabs' });
const footer = h('footer', { class: 'footer' });

const header = h(
  'header',
  { class: 'topbar' },
  h('button', { class: 'brand link', onclick: () => setTab('accueil') }, logoMark(26), wordmark()),
  h('div', { class: 'spacer' }),
  h('div', { class: 'hchips', id: 'hchips' }),
  h('button', { class: 'btn ghost small', id: 'demo', onclick: () => toggleDemo() }, 'Démo'),
  h('button', { class: 'btn ghost small', id: 'fs', title: 'Plein écran', onclick: async () => log(`Plein écran : ${await toggleFullscreen()}`) }, '⛶'),
);

const warn = !browser.bluetooth
  ? h(
      'div',
      { class: 'banner' },
      browser.isIOS
        ? 'Ce navigateur ne gère pas le Bluetooth. Sur iPad, ouvrez RiderBike dans l’appli Bluefy (gratuite sur l’App Store). Le mode Démo fonctionne sans capteur.'
        : 'Ce navigateur ne gère pas le Bluetooth. Utilisez Chrome (Android) ou Bluefy (iPad). Le mode Démo fonctionne sans capteur.',
    )
  : null;

app.append(header, ...(warn ? [warn] : []), tabsBar, content, footer);

// Trois parcours d'utilisation : Accueil, Parcours (rouler où l'on veut), Entraînement (séances) ;
// tout le reste (capteurs, profil, outils) derrière ⚙ Réglages. Le monde 3D n'a plus d'onglet :
// il s'ouvre par les boutons « Rouler » / « Démarrer », qui disent sur quel parcours.
const TABS: [Tab, string][] = [
  ['accueil', 'Accueil'],
  ['parcours', 'Rouler'],
  ['cycliste', 'Mon cycliste'],
  ['capteurs', 'Réglages'],
];
/** 0.24.0 : les quatre façons de rouler, réunies sous l'onglet « Rouler ». */
const RIDE_MODES: [Tab, string, string][] = [
  ['parcours', 'Sortie libre', 'un parcours'],
  ['seance', 'Séance', 'puissance guidée'],
  ['course', 'Course', 'peloton, étapes'],
  ['balade', 'Balade', 'routes des Graves'],
];
const isRide = (t: Tab) => RIDE_MODES.some(([x]) => x === t);
/** Dernier type de sortie ouvert : « Rouler » y revient. */
let lastRide: Tab = 'parcours';
/** Icône de chaque onglet (0.16.0 : barre d'onglets d'application, en bas de l'écran). */
const TAB_ICON: Record<string, string> = { accueil: 'home', parcours: 'route', cycliste: 'jersey', capteurs: 'gear' };

function rideModes(): HTMLElement {
  return h('nav', { class: 'modes' }, ...RIDE_MODES.map(([t, name, desc]) =>
    h('button', { class: `mode ${t === tab ? 'on' : ''}`, onclick: () => { if (t !== tab) setTab(t); } }, h('b', {}, name), h('small', {}, desc))));
}
// Sous-pages de ⚙ Réglages.
const SETTINGS: [Tab, string][] = [
  ['capteurs', 'Capteurs'],
  ['reglages', 'Profil et monde 3D'],
  ['outils', 'Outils'],
];
// Pages rangées dans « Outils » (accessibles aussi par leur adresse #…).
const TOOLS: [Tab, string, string][] = [
  ['tableau', 'Tableau de bord', 'Valeurs en direct, modes Libre / ERG / Pente, braquets.'],
  ['ipad', 'Tests iPad', 'Test du home trainer, plein écran, anti-veille, stockage, performances 3D.'],
  ['journal', 'Journal', 'Messages Bluetooth et diagnostic, à copier en cas de souci.'],
];
const ALL_TABS: Tab[] = ['accueil', ...RIDE_MODES.map(([t]) => t), 'cycliste', ...SETTINGS.map(([t]) => t), ...TOOLS.map(([t]) => t)];
const inSettings = (t: Tab) => SETTINGS.some(([x]) => x === t) || TOOLS.some(([x]) => x === t);

function tools(): HTMLElement {
  return h('div', {},
    h(
      'div',
      { class: 'tools' },
      ...TOOLS.map(([t, name, desc]) => h('button', { class: 'card', onclick: () => setTab(t) }, h('h3', {}, name), h('div', { class: 'hint' }, desc))),
      // 0.8.30 : déplacé de la page Capteurs ; 0.8.44 : une tuile comme les autres (elle prenait toute la largeur).
      h(
        'label',
        { class: 'card tool-switch' },
        h('div', { class: 'row between' }, h('h3', {}, 'Mode debug'), h('input', { type: 'checkbox', class: 'switch', checked: trainer.verbose, onchange: (e: Event) => { trainer.verbose = (e.target as HTMLInputElement).checked; } })),
        h('div', { class: 'hint' }, 'Chaque trame du home trainer dans le Journal.'),
      ),
    ),
  );
}

function headerChips(): HTMLElement[] {
  const chip = (l: BleLink, label: string) => h('span', { class: 'hchip', onclick: () => setTab('capteurs') }, stateDot(l), h('span', { class: 'lbl' }, label));
  return [chip(trainer, 'Home trainer'), chip(hrm, 'Cardio'), chip(cad, 'Cadence'), chip(remote, 'Click')];
}

let pillAt: { x: number; w: number } | null = null;
/** Pastille de l'onglet actif : part de l'ancienne place et glisse vers la nouvelle. */
function placePill(i: number, animate: boolean): void {
  const pill = tabsBar.querySelector('.tab-pill') as HTMLElement | null;
  const btn = tabsBar.querySelectorAll('.tab')[i] as HTMLElement | undefined;
  if (!pill || !btn) return;
  const to = { x: btn.offsetLeft, w: btn.offsetWidth };
  if (!to.w) {
    requestAnimationFrame(() => placePill(i, false));
    return;
  }
  const from = animate && pillAt ? pillAt : to;
  pill.style.transform = `translateX(${from.x}px)`;
  pill.style.width = `${from.w}px`;
  if (from !== to) {
    void pill.offsetWidth;
    pill.classList.add('moving');
    pill.style.transform = `translateX(${to.x}px)`;
    pill.style.width = `${to.w}px`;
  }
  pillAt = to;
  if (animate) btn.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' });
}
window.addEventListener('resize', () => { pillAt = null; render(); });

// ------------------------------------------------------------------ Réglages (0.18.0)
// Liste des sections à gauche (icône, titre, état actuel), section ouverte à droite ; sur
// téléphone en portrait, la liste seule, puis la section en plein écran avec « ‹ Réglages ».
let setSec: SetSection = 'profil';
/** Téléphone : une section est ouverte (sinon la liste). */
let setOpen = false;
const setSlide = slider();
interface SetItem { tab: Tab; sec?: SetSection; label: string; icon: string; color: string; sub: () => string }
const SET_ITEMS: SetItem[] = [
  { tab: 'capteurs', label: 'Capteurs', icon: 'bolt', color: '#ffa477', sub: () => { const n = [trainer, hrm, cad, remote].filter((l) => l.state === 'connected').length; return n ? `${n} connecté${n > 1 ? 's' : ''}` : 'Aucun connecté'; } },
  { tab: 'reglages', sec: 'profil', label: 'Profil', icon: 'person', color: '#f3d37a', sub: () => `FTP ${profile.ftp} W · ${profile.weightKg} kg` },
  { tab: 'reglages', sec: 'monde', label: 'Monde 3D', icon: 'gauge', color: '#8ec9f0', sub: () => `Qualité ${({ basse: 'basse', moyenne: 'moyenne', haute: 'haute', ultra: 'ultra' } as Record<string, string>)[savedQuality() ?? ''] ?? 'automatique'}` },
  { tab: 'reglages', sec: 'voix', label: 'Voix et coach', icon: 'volume', color: '#f2a3b3', sub: () => (profile.voice ? (profile.coach ? 'Annonces et coach' : 'Annonces') : 'Annonces coupées') },
  { tab: 'reglages', sec: 'intervals', label: 'Intervals.icu', icon: 'refresh', color: '#9fdcb0', sub: () => (loadIntervals().apiKey ? 'Relié' : 'Non relié') },
  { tab: 'reglages', sec: 'sauvegarde', label: 'Sauvegarde', icon: 'lock', color: '#c9b8f0', sub: () => 'Exporter, importer' },
  { tab: 'outils', label: 'Outils', icon: 'menu', color: '#a7b1c2', sub: () => 'Tableau de bord, tests iPad, journal' },
];
const setIndex = (it: SetItem) => SET_ITEMS.indexOf(it);
function currentSetItem(inTools: boolean): SetItem {
  return SET_ITEMS.find((it) => (inTools ? it.tab === 'outils' : it.tab === tab && (!it.sec || it.sec === setSec))) ?? SET_ITEMS[0];
}
function openSet(it: SetItem): void {
  const cur = currentSetItem(TOOLS.some(([t]) => t === tab));
  setOpen = true;
  if (it === cur && tab === it.tab) { render(true); return; }
  setSlide.arm(setIndex(cur), setIndex(it));
  if (it.sec) setSec = it.sec;
  if (it.tab !== tab) setTab(it.tab);
  else render(true);
  if (matchMedia('(max-width: 760px)').matches) window.scrollTo(0, 0);
}
function settingsShell(view: HTMLElement, inTools: boolean): HTMLElement {
  const cur = currentSetItem(inTools);
  const nav = h('nav', { class: 'set-nav' },
    h('div', { class: 'set-title' }, h('h2', {}, 'Réglages'), h('span', { class: 'hint' }, `RiderBike ${VERSION}`)),
    ...SET_ITEMS.map((it) => h('button', { class: `set-item ${it === cur ? 'on' : ''}`, style: `--sc:${it.color}`, onclick: () => openSet(it) },
      h('span', { class: 'si-ico' }, ico(it.icon, 18)),
      h('span', { class: 'si-txt' }, h('b', {}, it.label), h('small', {}, it.sub())),
      h('span', { class: 'si-go' }, '›'))));
  const tools = inTools && tab !== 'outils'
    ? h('button', { class: 'set-back tools-back', onclick: () => setTab('outils') }, '‹ Outils')
    : null;
  const panel = h('section', { class: 'set-panel' },
    h('div', { class: 'set-head' },
      h('button', { class: 'set-back', onclick: () => { setOpen = false; render(true); window.scrollTo(0, 0); } }, '‹ Réglages'),
      h('h2', {}, inTools && tab !== 'outils' ? (TOOLS.find(([t]) => t === tab)?.[1] ?? cur.label) : cur.label)),
    tools,
    setSlide.apply(h('div', { class: 'set-body' }, view)));
  return h('div', { class: `set-shell ${setOpen ? 'open' : ''}` }, nav, panel);
}

/** Page d'où l'on a ouvert le monde 3D (on y revient en le quittant). */
let beforeWorld: Tab = 'parcours';
const pageSlide = slider();
/** Ordre des pages pour le sens de la glissade : onglets, puis Réglages et ses sous-onglets. */
const slideIndex = (t: Tab): number => (TOOLS.some(([x]) => x === t) ? ALL_TABS.indexOf('outils' as Tab) + 0.5 : ALL_TABS.indexOf(t));
let tabPop = false;
let leaving: HTMLElement | null = null;
/** L'ancienne page reste un instant par-dessus et s'efface pendant que la nouvelle entre. */
function pageOut(): void {
  leaving?.remove();
  const old = content.firstElementChild ? h('div', { class: 'page-out' }) : null;
  if (!old || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = content.getBoundingClientRect();
  old.style.top = `${r.top}px`;
  old.style.left = `${r.left}px`;
  old.style.width = `${content.clientWidth}px`;
  old.append(...Array.from(content.children).map((c) => c.cloneNode(true)));
  // Les canevas clonés sont vides : on recopie leur image.
  const src = content.querySelectorAll('canvas');
  old.querySelectorAll('canvas').forEach((cv, k) => { try { cv.getContext('2d')?.drawImage(src[k], 0, 0); } catch { /* WebGL */ } });
  document.body.append(old);
  leaving = old;
  setTimeout(() => { old.remove(); if (leaving === old) leaving = null; }, 320);
}

/** Rideau entre les pages et le monde 3D (fondu au noir, symbole qui pulse). */
function curtain(): void {
  if (document.querySelector('.curtain')) return;
  const c = h('div', { class: 'curtain' }, h('img', { src: `${import.meta.env.BASE_URL}logo/symbole.webp`, alt: '' }));
  document.body.append(c);
  setTimeout(() => c.classList.add('out'), 480);
  setTimeout(() => c.remove(), 1000);
}

function setTab(t: Tab): void {
  if (t !== tab && (t === 'scene' || tab === 'scene')) curtain();
  const both = inSettings(t) && inSettings(tab);
  if (t !== tab && t !== 'scene' && tab !== 'scene' && !both) {
    pageOut();
    pageSlide.arm(slideIndex(tab), slideIndex(t));
    tabPop = !(inSettings(t) && inSettings(tab));
  }
  if (t === 'scene' && tab !== 'scene') beforeWorld = tab;
  if (tab === 'scene' && t !== 'scene') closeWorld();
  tab = t;
  if (isRide(t)) lastRide = t;
  if (t === 'reglages') resetRidesCount();
  location.hash = t;
  render(true);
  if (pageSlide.armed() || leaving) window.scrollTo(0, 0);
}

function toggleDemo(): void {
  if (simulator.running) simulator.stop();
  else simulator.start();
  render(true);
}

// ------------------------------------------------------------------ rendu

function stateDot(link: BleLink): HTMLElement {
  return h('span', { class: `dot ${link.state}` });
}

function metric(label: string, value: string, unit = '', big = false): HTMLElement {
  return h('div', { class: `metric${big ? ' big' : ''}` }, h('div', { class: 'm-label' }, label), h('div', { class: 'm-value' }, value, h('span', { class: 'm-unit' }, unit)));
}

function dashboard(): HTMLElement {
  const noData = live.stale;
  const v = (n: number, d = 0) => (noData ? '—' : fmt(n, d));
  const modeBtn = (m: typeof session.mode, label: string) =>
    h('button', { class: `btn ${session.mode === m ? '' : 'ghost'}`, onclick: () => { session.mode = m; void applyTrainer(); render(true); } }, label);
  return h(
    'div',
    { class: 'dash' },
    h(
      'div',
      { class: 'metrics' },
      metric('Puissance', v(live.powerW), ' W', true),
      metric('Moyenne 3 s', v(live.power3s), ' W', true),
      metric('Cadence', v(live.cadenceRpm), ' tr/min'),
      metric('Cardio', live.heartRate ? fmt(live.heartRate) : '—', ' bpm'),
      metric('Vitesse', v(motion.speedKmh, 1), ' km/h'),
      metric('Temps', formatDuration(session.elapsedS)),
      metric('Distance', fmt(session.distanceM / 1000, 2), ' km'),
      metric('Vitesse', `${session.gear} · ${gearLabel(session.gear)}`),
    ),
    h('div', { class: 'source' }, noData ? 'Aucune donnée : connectez le home trainer (onglet Capteurs) ou lancez la Démo.' : `Source : ${live.source}`),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Pilotage du home trainer'),
      h('div', { class: 'row' }, modeBtn('libre', 'Libre'), modeBtn('erg', 'ERG'), modeBtn('pente', 'Pente')),
      session.mode === 'erg'
        ? h(
            'div',
            { class: 'row' },
            h('button', { class: 'btn ghost', onclick: () => { session.ergWatts = Math.max(50, session.ergWatts - 10); void applyTrainer(); render(true); } }, '−10 W'),
            h('div', { class: 'target' }, `${session.ergTarget} W`, h('small', {}, ` (${session.ergWatts} W × ${session.intensity} %)`)),
            h('button', { class: 'btn ghost', onclick: () => { session.ergWatts += 10; void applyTrainer(); render(true); } }, '+10 W'),
            h('button', { class: 'btn ghost', onclick: () => { changeIntensity(-5); render(true); } }, '−5 %'),
            h('button', { class: 'btn ghost', onclick: () => { changeIntensity(5); render(true); } }, '+5 %'),
          )
        : null,
      session.mode === 'pente'
        ? h(
            'div',
            { class: 'row' },
            h('input', {
              type: 'range', min: -10, max: 20, step: 0.5, value: session.grade, class: 'slider',
              oninput: (e: Event) => { session.grade = Number((e.target as HTMLInputElement).value); simulator.grade = session.grade; render(); },
              onchange: () => void applyTrainer(),
            }),
            h('div', { class: 'target' }, `${fmt(session.grade, 1)} %`),
          )
        : null,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn ghost', onclick: () => { session.shift(-1); render(true); } }, 'Plus facile −'),
        h('button', { class: 'btn ghost', onclick: () => { session.shift(1); render(true); } }, 'Plus dur +'),
        h('button', { class: 'btn ghost', onclick: () => void togglePause().then(() => render(true)) }, session.paused ? 'Reprendre' : 'Pause'),
        h('button', { class: 'btn ghost', onclick: () => { session.reset(); render(true); } }, 'Remise à zéro'),
      ),
      h('p', { class: 'hint' }, trainer.canControl ? `Commandes envoyées au home trainer${trainer.powerRange ? ` (plage ${trainer.powerRange.min}–${trainer.powerRange.max} W)` : ''}.` : 'Home trainer non piloté : les commandes ne sont pas envoyées.'),
      h('p', { class: 'hint' }, 'Télécommande : vitesse + / − change le braquet (en ERG : intensité ±5 %).'),
    ),
  );
}

function sensorCard(link: BleLink, title: string, detail: string[], extra?: HTMLElement | null): HTMLElement {
  const connected = link.state === 'connected' || link.state === 'lost' || link.state === 'connecting';
  return h(
    'div',
    { class: 'card sensor' },
    h('div', { class: 'row between' }, h('h3', {}, title), h('div', { class: 'state' }, stateDot(link), STATE_LABEL[link.state])),
    link.deviceName ? h('div', { class: 'hint' }, link.deviceName) : null,
    ...detail.map((d) => h('div', { class: 'hint' }, d)),
    link.reconnects ? h('div', { class: 'hint' }, `${link.reconnects} reconnexion(s)`) : null,
    link.note ? h('div', { class: 'hint warn-text' }, link.note) : null,
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn', disabled: !bluetoothAvailable(), onclick: () => void link.choose() }, connected ? 'Changer' : 'Connecter'),
      connected ? h('button', { class: 'btn ghost', onclick: () => void link.disconnect(true) }, 'Déconnecter') : null,
    ),
    extra ?? null,
  );
}

/** Reconnecte tous les appareils connus (bouton : geste de l'utilisateur). */
async function reconnectAll(): Promise<void> {
  // L'un après l'autre (home trainer d'abord) : des connexions simultanées échouent souvent sur iPad.
  const none: string[] = [];
  for (const l of [trainer, cad, hrm, remote]) if (!(await l.reconnect().catch(() => false))) none.push(l.name);
  if (none.length) log(`Reconnecter tout : rien de connu pour ${none.join(', ')} (bouton Connecter)`);
}

function sensors(): HTMLElement {
  const f = trainer.features;
  const tDetail = [
    trainer.state === 'connected' ? (trainer.isFtms ? 'Protocole FTMS' : 'Capteur de puissance seul') : '',
    f ? `ERG ${f.power ? '✓' : '✗'} · pente ${f.simulation ? '✓' : '✗'} · résistance ${f.resistance ? '✓' : '✗'}` : '',
    trainer.powerRange ? `Puissance ${trainer.powerRange.min}–${trainer.powerRange.max} W` : '',
  ].filter(Boolean);
  return h(
    'div',
    { class: 'grid sensors' },
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Tous les capteurs'),
      h('div', { class: 'hint' }, 'Reprend les appareils déjà choisis, sans nouvelle recherche. Les capteurs choisis sont mémorisés et repris au lancement.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => void reconnectAll() }, '↻ Reconnecter tout')),
    ),
    sensorCard(trainer, 'Home trainer (FTMS)', tDetail),
    sensorCard(hrm, 'Cardio', live.heartRate ? [`${live.heartRate} bpm`] : []),
    sensorCard(cad, 'Capteur de cadence', cad.state === 'connected' ? [`${live.cadenceRpm} tr/min · remplace la cadence du home trainer`] : ['Capteur sur la pédale ou la manivelle (Bluetooth). S’il est branché, sa cadence remplace celle du home trainer.']),
    sensorCard(remote, 'Télécommande (RiderBike Control)', remote.lastButton ? [`Dernier bouton : ${remote.lastButton}`] : ['Ouvrez RiderBike Control sur le téléphone, puis Connecter.']),
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'row between' }, h('h3', {}, 'Simulateur'), h('div', { class: 'state' }, h('span', { class: `dot ${simulator.running ? 'connected' : 'off'}` }), simulator.running ? 'actif' : 'arrêté')),
      h('label', { class: 'hint' }, `Puissance : ${simulator.powerW} W`),
      h('input', { type: 'range', min: 0, max: 500, step: 5, value: simulator.powerW, class: 'slider', oninput: (e: Event) => { simulator.powerW = Number((e.target as HTMLInputElement).value); render(true); } }),
      h('label', { class: 'hint' }, `Cadence : ${simulator.cadenceRpm} tr/min`),
      h('input', { type: 'range', min: 0, max: 130, step: 1, value: simulator.cadenceRpm, class: 'slider', oninput: (e: Event) => { simulator.cadenceRpm = Number((e.target as HTMLInputElement).value); render(true); } }),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => toggleDemo() }, simulator.running ? 'Arrêter' : 'Démarrer la démo')),
    ),
  );
}

let storageInfo = 'lecture…';
function refreshStorage(): void {
  void recordVisit().then((r) => {
    const d = (t?: number) => (t ? new Date(t).toLocaleString('fr-FR') : '—');
    const days = r.firstVisit ? Math.floor((Date.now() - r.firstVisit) / 86400000) : 0;
    storageInfo = [
      `Stockage persistant : ${r.persisted === true ? 'oui ✓' : r.persisted === false ? 'non' : r.persisted}`,
      `Première visite : ${d(r.firstVisit)} (il y a ${days} jour(s)) · visite précédente : ${d(r.previousVisit)} · ${r.visits} visite(s)`,
      r.quotaMo ? `Utilisé : ${fmt(r.usageMo ?? 0, 1)} Mo sur ${fmt(r.quotaMo, 0)} Mo` : '',
    ].filter(Boolean).join('\n');
    if (tab === 'ipad') render(true);
  });
}

function ipad(): HTMLElement {
  const vv = window.visualViewport;
  const safe = getComputedStyle(document.documentElement);
  return h(
    'div',
    { class: 'grid' },
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Plein écran'),
      h('div', { class: 'hint' }, `API plein écran : ${fullscreenSupported() ? 'disponible' : 'absente'} · actif : ${isFullscreen() ? 'oui' : 'non'}`),
      h('div', { class: 'hint' }, `Mode d’affichage : ${browser.displayMode}${browser.standalone ? ' (appli installée)' : ''}`),
      h('div', { class: 'hint' }, `Fenêtre ${window.innerWidth}×${window.innerHeight} · écran ${screen.width}×${screen.height}${vv ? ` · zone visible ${Math.round(vv.width)}×${Math.round(vv.height)}` : ''}`),
      h('div', { class: 'hint' }, `Marges de sécurité : haut ${safe.getPropertyValue('--sat') || '0'} · bas ${safe.getPropertyValue('--sab') || '0'}`),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { log(`Plein écran : ${await toggleFullscreen()}`); setTimeout(() => render(true), 400); } }, '⛶ Tester le plein écran')),
      h('p', { class: 'hint' }, 'Autre méthode : dans Bluefy, menu de partage → « Sur l’écran d’accueil », puis ouvrez RiderBike depuis l’icône. Revenez ici : le mode d’affichage doit indiquer « fullscreen » ou « standalone ».'),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Cadence de l’écran'),
      h('div', { class: 'hint' }, Number.isFinite(screenRate) ? `Mesurée : ${Math.round(screenRate)} images/s${capped30(screenRate) ? ' — limitée à 30 : le mode économie d’énergie de l’iPad est sans doute actif (Réglages › Batterie). Le monde 3D ne pourra pas dépasser 30 i/s.' : ''}` : 'Pas encore mesurée.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { await measureScreenRate(2000, 'test'); render(true); } }, 'Mesurer')),
      h('p', { class: 'hint' }, 'Sans rien dessiner : 60 attendu sur l’iPad 9. 30 = l’iPad limite toutes les animations (économie d’énergie, chaleur).'),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Test du home trainer'),
      h('p', { class: 'hint' }, 'Une minute : quatre pentes de 15 s. Pédalez à cadence régulière (vers 75 tours par minute) ; l’effort doit nettement augmenter à chaque palier.'),
      testStatus ? h('p', {}, testStatus) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn', disabled: testing || !trainer.canControl, onclick: () => void runTrainerTest() }, testing ? 'Test en cours…' : trainer.canControl ? 'Lancer le test' : 'Connectez d’abord le home trainer')),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Mesure graphique'),
      h('p', { class: 'hint' }, 'Chronomètre le sol, le feuillage, les ombres… sur cet appareil. Activez, puis lancez une sortie : 20 s après le départ, l’image se fige quelques secondes et le résultat est écrit dans le Journal (filtre Perf).'),
      h('div', { class: 'row' }, h('button', { class: gpuBenchPending() ? 'btn ghost' : 'btn', onclick: () => { requestGpuBench(!gpuBenchPending()); render(true); } }, gpuBenchPending() ? '✓ Prévue à la prochaine sortie (annuler)' : 'Mesurer à la prochaine sortie')),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Anti-veille'),
      h('div', { class: 'hint' }, `Wake Lock API : ${wakeLockSupported() ? 'disponible' : 'absente (vidéo de secours)'}`),
      h('div', { class: 'hint' }, `État : ${wakeLockActive() ? `actif (${wakeMethod})` : 'inactif'}`),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', onclick: async () => { await enableWakeLock(); render(true); } }, 'Activer'),
        h('button', { class: 'btn ghost', onclick: async () => { await disableWakeLock(); render(true); } }, 'Désactiver'),
      ),
      h('p', { class: 'hint' }, 'Test : activez, puis laissez l’iPad sans y toucher plus longtemps que son délai de verrouillage automatique.'),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Stockage local'),
      h('pre', { class: 'pre' }, storageInfo),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { log(`Stockage persistant demandé : ${await requestPersist()}`); refreshStorage(); } }, 'Demander le stockage persistant')),
      h('p', { class: 'hint' }, 'Test : revenez dans quelques jours sans ouvrir RiderBike entre-temps ; la date de première visite doit être conservée.'),
    ),
  );
}

// ------------------------------------------------------------------ monde 3D

const worldCtx: WorldCtx = {
  links: [trainer, hrm, cad, remote],
  reconnectAll: () => void reconnectAll(),
  stateDot,
  togglePause,
  minus: () => (session.mode === 'erg' ? changeIntensity(-5) : session.shift(-1)),
  plus: () => (session.mode === 'erg' ? changeIntensity(5) : session.shift(1)),
  back: () => setTab(ride.active ? 'seance' : beforeWorld),
  startFree: () => startRide(seanceCtx, null),
  startCoffee: () => startCoffee(),
  finish: async (save, extra) => {
    // 0.19.2 (demandé) : toujours retour à l'Accueil en quittant une sortie, une démo ou une course
    // (la page « Bravo », s'il y en a une, s'affiche par-dessus).
    await finishRide(seanceCtx, save, extra);
    // Balade libre : le parcours partagé était un tronçon ; on revient au parcours choisi.
    if (course().real?.ouvert) await useCourse(savedCourseId()).catch(() => undefined);
    refreshAccueil();
    setTab('accueil');
  },
};

// Pente envoyée au home trainer en balade (hors ERG), adoucie par la difficulté et décalée par le braquet.
let lastGradeSent = NaN;
let lastGearSent = session.gear;
let gradeSentAt = 0;
let cwSent = NaN;
let ergSentAt = 0;
let driving = false;
const sendFailed = (e: Error) => log(`FTMS : consigne non envoyée (${e.message})`);
function sendGrade(): void {
  if (testing) return;
  const riding = worldOpen() || ride.active;
  // Sortie quittée : la résistance revient au plat (elle restait à la dernière pente ou puissance).
  if (driving && !riding && trainer.canControl) void trainer.setGrade(0, TRAINER_CW).catch(sendFailed);
  driving = riding;
  if (!trainer.canControl || session.paused || coffee.active || session.mode !== 'libre' || !riding) {
    lastGradeSent = NaN;
    // ERG : consigne répétée toutes les 10 s, comme la pente (commande perdue).
    if (trainer.canControl && ride.active && !session.paused && !coffee.active && session.mode === 'erg' && Date.now() - ergSentAt > 10000) {
      ergSentAt = Date.now();
      void trainer.setErg(session.ergTarget).catch(sendFailed);
    }
    return;
  }
  // Vent, revêtement, altitude, matériel et aspiration : écart de résistance ramené à une pente.
  const { grade: g, cw } = inDraft(trainerGrade(motion.grade, profile.difficulty, session.gear, motion.extraGrade, motion.massKg), TRAINER_CW, motion.draft);
  // Renvoyée toutes les 10 s même sans changement : rattrape une commande perdue.
  if (Number.isNaN(lastGradeSent) || Math.abs(g - lastGradeSent) >= 0.2 || Math.abs(cw - cwSent) >= 0.02 || Date.now() - gradeSentAt > 10000) {
    lastGradeSent = g;
    cwSent = cw;
    gradeSentAt = Date.now();
    void trainer.setGrade(g, cw).catch(sendFailed);
  }
}
window.setInterval(sendGrade, 1000);

// Test du home trainer (Tests iPad) : paliers de pente, puissance mesurée à la fin de chacun.
let testing = false;
let testStatus = '';
async function runTrainerTest(): Promise<void> {
  if (testing || !trainer.canControl || ride.active || worldOpen()) return;
  testing = true;
  const results: StepResult[] = [];
  const wait = () => new Promise((r) => window.setTimeout(r, 1000));
  try {
    for (const [i, grade] of TEST_STEPS.entries()) {
      if (ride.active || worldOpen()) throw new Error('une sortie a été lancée');
      await trainer.setGrade(grade, TRAINER_CW);
      let p = 0, c = 0, n = 0;
      for (let s = 0; s < STEP_S; s++) {
        testStatus = `Palier ${i + 1}/${TEST_STEPS.length} : pente ${grade} % — gardez la même cadence · ${STEP_S - s} s · ${Math.round(live.powerW)} W`;
        if (tab === 'ipad') render(true);
        await wait();
        if (s >= STEP_S - 7 && !live.stale) { p += live.powerW; c += live.cadenceRpm; n++; }
      }
      results.push({ grade, powerW: n ? p / n : 0, cadenceRpm: n ? c / n : 0 });
    }
    await trainer.setGrade(0, TRAINER_CW);
    testStatus = `${testVerdict(results)} (${testLine(results)})`;
  } catch (e) {
    testStatus = `Test interrompu : ${(e as Error).message}`;
  }
  testing = false;
  log(`Test home trainer : ${testStatus}`);
  if (tab === 'ipad') render(true);
}
// Changement de vitesse : envoyé tout de suite, et noté au Journal (diagnostic).
session.onChange(() => {
  if (session.gear === lastGearSent) return;
  lastGearSent = session.gear;
  sendGrade();
  log(`Rapport ${session.gear} → ${trainer.canControl ? `pente envoyée ${fmt(lastGradeSent, 1)} % (parcours ${fmt(motion.grade, 1)} %)` : 'home trainer non piloté'}`);
});

// ------------------------------------------------------------------ journal

/** Filtre du Journal (0.8.35) : tout, ou seulement la performance du monde 3D (une photo suffit). */
let logFilter: 'tout' | 'perf' = 'tout';
const PERF_LINE = /Mesure graphique|Perf 30 s|Chargement :|Monde 3D :|Qualité automatique|Affichage :/;

function journal(): HTMLElement {
  const all = logLines();
  const shown = logFilter === 'perf' ? all.filter((l) => PERF_LINE.test(l)) : all;
  const pre = h('pre', { class: `pre log ${logFilter === 'perf' ? 'perf' : ''}` }, shown.slice(-400).join('\n') || 'Aucune ligne de performance pour l\'instant : roulez au moins 45 s dans le monde 3D.');
  const filter = h(
    'div',
    { class: 'row log-filter' },
    ...([['tout', 'Tout'], ['perf', 'Performance']] as const).map(([v, l]) =>
      h('button', { class: `chip ${logFilter === v ? 'on' : ''}`, onclick: () => { logFilter = v; render(true); } }, l),
    ),
  );
  return h(
    'div',
    { class: 'card' },
    h(
      'div',
      { class: 'row between' },
      h('h3', {}, 'Journal Bluetooth'),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn ghost', onclick: async () => { try { await navigator.clipboard.writeText(logFilter === 'perf' ? shown.join('\n') : logText()); log('Journal copié'); } catch { log('Copie impossible : sélectionnez le texte à la main'); } } }, 'Copier'),
        h('button', { class: 'btn ghost', onclick: () => { clearLog(); render(true); } }, 'Effacer'),
      ),
    ),
    filter,
    pre,
  );
}

// ------------------------------------------------------------------ boucle d'affichage

let pending = false;
function render(now = false): void {
  if (!now) {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(true); });
    return;
  }
  const inTools = TOOLS.some(([t]) => t === tab);
  const pop = tabPop;
  tabPop = false;
  // Pastille qui glisse de l'ancien onglet au nouveau (position mesurée après le rendu).
  const onIdx = TABS.findIndex(([t]) => tab === t || (t === 'parcours' && isRide(tab)) || (t === 'capteurs' && inSettings(tab)));
  tabsBar.replaceChildren(h('span', { class: 'tab-pill' }), ...TABS.map(([t, label], i) => {
    const on = i === onIdx;
    return h('button', { class: `tab ${on ? 'on' : ''} ${on && pop ? 'pop' : ''}`, onclick: () => { if (t === 'capteurs') { if (inSettings(tab)) { setOpen = false; render(true); return; } setOpen = false; } setTab(t === 'parcours' ? (ride.active ? 'seance' : lastRide) : t); } }, ico(TAB_ICON[t] ?? 'route', 18), h('span', { class: 'tab-l' }, label));
  }));
  placePill(onIdx, pop);
  (header.querySelector('#hchips') as HTMLElement).replaceChildren(...headerChips());
  const demoBtn = header.querySelector('#demo') as HTMLElement;
  demoBtn.classList.toggle('demo-on', simulator.running);
  demoBtn.textContent = simulator.running ? '● Démo active' : 'Démo';
  footer.textContent = `RiderBike ${VERSION} · ${browser.name} · Bluetooth ${browser.bluetooth ? 'oui' : 'non'} · affichage ${browser.displayMode}`;
  if (tab === 'scene') {
    content.replaceChildren(h('div', { class: 'hint' }, 'Scène 3D ouverte.'));
    if (!worldOpen()) void openWorld(worldCtx);
    return;
  }
  // Ne pas reconstruire pendant qu'un curseur est manipulé.
  // Ne pas reconstruire pendant une saisie.
  const ae = document.activeElement;
  if (ae instanceof HTMLInputElement && !['checkbox', 'file', 'button'].includes(ae.type) && content.contains(ae)) return;
  const view =
    tab === 'accueil' ? accueilView(accueilCtx)
    : tab === 'parcours' ? parcoursView(seanceCtx)
    : tab === 'course' ? raceView(raceCtx)
    : tab === 'balade' ? baladeView(baladeCtx)
    : tab === 'cycliste' ? cyclisteView({ render })
    : tab === 'outils' ? tools()
    : tab === 'seance' ? seanceView(seanceCtx)
    : tab === 'tableau' ? dashboard()
    : tab === 'capteurs' ? sensors()
    : tab === 'reglages' ? reglagesView(seanceCtx, setSec)
    : tab === 'ipad' ? ipad()
    : journal();
  // 0.8.34 : la page entre en glissant (sens selon l'onglet), ses blocs l'un après l'autre.
  pageSlide.apply(view);
  if (inSettings(tab)) content.replaceChildren(settingsShell(view, inTools));
  else if (isRide(tab) && !ride.active) content.replaceChildren(rideModes(), view);
  else content.replaceChildren(view);
}

const seanceCtx: SeanceCtx = { render, togglePause, changeIntensity, openWorld: () => setTab('scene'), flyover: () => { requestFlyover(); setTab('scene'); }, chooseCourse: (id) => { void selectCourse(id); }, go: (t) => setTab(t) };
const raceCtx: RaceCtx = {
  render,
  chooseCourse: (id) => { void selectCourse(id); },
  start: (s) => {
    saveRaceSetup(s);
    requestRace(s);
    startRide(seanceCtx, null, true);
  },
  startStage: (t) => {
    const st = nextStage(t);
    if (!st || ride.active) return;
    // Tour à étapes : parcours de l'étape, même peloton (tirage, taille, niveau), forme du jour.
    void (async () => {
      if (savedCourseId() !== st.course || (course().real?.id ?? 'collines') !== st.course) await selectCourse(st.course);
      if ((course().real?.id ?? 'collines') !== st.course) return;
      const s = loadRaceSetup();
      requestRace({ ...s, laps: st.laps, count: t.count, level: t.level, seed: t.seed, mode: st.mode, form: formFor(t), stage: t.results.length });
      startRide(seanceCtx, null, true);
    })();
  },
  resume: () => setTab('scene'),
  rideActive: () => ride.active,
};
const baladeCtx: BaladeCtx = {
  render,
  start: (zone, at) => {
    requestBalade(zone, at);
    startRide(seanceCtx, null, true);
  },
  resume: () => setTab('scene'),
  rideActive: () => ride.active,
};
const accueilCtx: AccueilCtx = {
  render,
  startWorkout: (w, inWorld) => {
    startRide(seanceCtx, w, inWorld);
    if (!inWorld) setTab('seance');
  },
  showWorkout: (w) => { selectWorkout(w); setTab('seance'); },
  startFree: () => { startRide(seanceCtx, null, true); },
  chooseCourse: (id) => { void selectCourse(id); },
  go: (t) => setTab(t),
};
ride.apply = () => void applyTrainer();
// 0.24.0 : le personnage et le décor de « Mon cycliste » sont chargés d'avance, après l'accueil.
window.setTimeout(() => {
  void loadAvatarData().catch(() => {});
  new Image().src = `${import.meta.env.BASE_URL}decor/atelier.webp`;
}, 2500);
// Valeurs en direct : au plus un affichage par seconde dans Séance et Tableau de bord
// (les capteurs envoient plusieurs mesures par seconde : chiffres illisibles sinon).
let lastLive = 0;
let liveTimer = 0;
function renderLive(): void {
  if (liveTimer) return;
  const wait = Math.max(0, 1000 - (performance.now() - lastLive));
  liveTimer = window.setTimeout(() => {
    liveTimer = 0;
    lastLive = performance.now();
    render(true);
  }, wait);
}
ride.onChange(() => { if (tab === 'seance') renderLive(); });
void checkPending(seanceCtx).then((has) => {
  if (has && tab !== 'seance') setTab('seance');
  // XP des sorties déjà enregistrées (0.8.8), une seule fois par sortie.
  void syncXp().then(() => render(true));
});

for (const l of [trainer, hrm, cad, remote]) l.onChange(() => render());
live.onChange(() => { if (tab === 'tableau' || tab === 'seance') renderLive(); });
session.onChange(() => { if (tab === 'tableau' || tab === 'seance') renderLive(); });
onLog(() => { if (tab === 'journal') render(); });
document.addEventListener('fullscreenchange', () => render());
window.addEventListener('hashchange', () => {
  const t = location.hash.replace('#', '') as Tab;
  if (t !== tab && ALL_TABS.includes(t)) setTab(t);
});

refreshStorage();
render(true);

/** Active un parcours : position remise à zéro, profil renvoyé à RiderBike Control. */
async function selectCourse(id: string): Promise<void> {
  try {
    await useCourse(id);
    log(`Parcours : ${course().name}`);
  } catch (e) {
    log(`Parcours ${id} indisponible : ${(e as Error).message}`);
    return;
  }
  motion.reset();
  remote.courseData = [];
  render(true);
}
void selectCourse(savedCourseId());

// Écran de données de RiderBike Control : une mise à jour par seconde.
window.setInterval(() => {
  if (remote.state !== 'connected') return;
  if (!remote.courseData.length) {
    const c = course();
    const alt: number[] = [];
    const xs: number[] = [];
    const zs: number[] = [];
    for (let k = 0; k < COURSE_POINTS; k++) {
      const i = Math.floor((k * c.n) / COURSE_POINTS);
      alt.push(c.y[i] / c.vis);
      xs.push(c.x[i]);
      zs.push(c.z[i]);
    }
    remote.courseData = courseFrames(c.length, alt, xs, zs, c.real?.id);
  }
  const cg = congrats();
  remote.summary = cg ? summaryFrame(cg.stats, SEND_STATUS[cg.status], cg.left) : null;
  const erg = session.mode === 'erg';
  const g = GEARS[Math.min(GEARS.length, Math.max(1, session.gear)) - 1];
  const w = ride.workout;
  const pos = ride.position;
  const inWorkout = !!(w && pos && !ride.workoutDone && ride.active);
  const step = inWorkout ? w!.steps[pos!.index] : undefined;
  let avg = 0;
  if (ride.samples.length) avg = ride.samples.reduce((a, s) => a + s.p, 0) / ride.samples.length;
  const c = course();
  void remote.sendTelemetry({
    powerW: live.stale ? 0 : live.powerW,
    cadenceRpm: live.stale ? 0 : live.cadenceRpm,
    heartRate: live.heartRate || 0,
    speedKmh: motion.speedKmh,
    gradePct: motion.grade,
    gear: erg ? 0 : session.gear,
    ring: g.ring,
    cog: g.cog,
    targetW: erg ? session.ergTarget : 0,
    paused: session.paused,
    riding: ride.active,
    stale: live.stale,
    elapsedS: session.elapsedS,
    distanceM: session.distanceM,
    avgPowerW: avg,
    lapLeftM: c.length - motion.distance,
    blockLeftS: inWorkout ? pos!.remaining : undefined,
    workoutLeftS: inWorkout ? totalDuration(w!) - ride.t : undefined,
    label: step ? `${KIND_LABEL[step.kind]}${step.reps && step.reps > 1 ? ` ${step.rep}/${step.reps}` : ''}` : ride.active ? 'Sortie libre' : 'En attente',
  });
}, 1000);

// Page fermée ou rechargée : on coupe les liaisons, sinon Bluefy peut les garder ouvertes
// et les appareils (une seule connexion à la fois) refusent la page suivante.
window.addEventListener('pagehide', () => {
  for (const l of [trainer, cad, hrm, remote]) void l.disconnect();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) void (async () => { for (const l of [trainer, cad, hrm, remote]) await l.restore().catch(() => false); render(); })();
});

// Capteurs choisis lors d'une séance précédente : reconnexion sans réappairage.
void (async () => {
  for (const l of [trainer, cad, hrm, remote]) await l.restore().catch(() => false);
  render();
})();

// Écran de lancement : le logo se dessine, puis s'efface.
{
  // Puis la page d'association des capteurs (comme au lancement de Rouvy), avant l'appli.
  const pr = pairingScreen([trainer, hrm, cad, remote], () => void reconnectAll(), () => render(true));
  document.body.append(pr);
  const sp = splash(VERSION, () => {
    sp.classList.add('out');
    setTimeout(() => sp.remove(), 500);
  });
  document.body.append(sp);
  // Cadence de l'écran (0.8.36), mesurée une fois le logo passé, quand la page est calme.
// Application restée ouverte (PWA, onglet) : la séance du jour est relue au retour.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || ride.active || worldOpen() || !staleAccueil()) return;
  refreshAccueil();
  render(true);
});
  setTimeout(() => { if (document.visibilityState === 'visible') void measureScreenRate(1500, 'au lancement'); }, 4000);
  // Corps du cycliste (≈ 0,8 Mo) préchargé pendant l'écran des capteurs : « Mon cycliste » et le
  // monde 3D l'ont aussitôt (0.13.5).
  setTimeout(() => void loadAvatarData().catch(() => undefined), 1800);
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js?v=${__APP_VERSION__}`).catch(() => undefined);
}

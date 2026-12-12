// RiderBike — application (lot 0 : labo de levée des risques).
// Copyright (C) 2026 Supaklemhub. Distribué sous licence GNU AGPL v3 ou ultérieure.
// SPDX-License-Identifier: AGPL-3.0-or-later

import './ui/style.css';
import { live } from './app/live';
import { formatDuration, session } from './app/session';
import { bluetoothAvailable, STATE_LABEL, type BleLink } from './ble/link';
import { clearLog, log, logLines, logText, onLog } from './ble/log';
import { ObcRemote } from './ble/obc';
import { HeartRateMonitor, Trainer } from './ble/trainer';
import { detectBrowser } from './platform/browser';
import { fullscreenSupported, isFullscreen, toggleFullscreen } from './platform/fullscreen';
import { recordVisit, requestPersist } from './platform/storage';
import { disableWakeLock, enableWakeLock, wakeLockActive, wakeLockSupported, wakeMethod } from './platform/wakelock';
import { simulator } from './sim/simulator';
import { ride } from './app/ride';
import { checkPending, reglagesView, resetRidesCount, seanceView, type SeanceCtx } from './ui/seance';
import { QUALITIES, savedQuality, saveQuality, type QualityName } from './scene/quality';
import type { World } from './scene/world';
import { fmt, h } from './ui/dom';

const VERSION = __APP_VERSION__;
const browser = detectBrowser();
const trainer = new Trainer();
const hrm = new HeartRateMonitor();
const remote = new ObcRemote(VERSION);

log(`RiderBike ${VERSION} — ${browser.name} — affichage ${browser.displayMode}`);
log(`Navigateur : ${navigator.userAgent}`);

// ------------------------------------------------------------------ actions

async function applyTrainer(): Promise<void> {
  if (!trainer.canControl) return;
  if (session.mode === 'erg') await trainer.setErg(session.ergTarget);
  else if (session.mode === 'pente') await trainer.setGrade(session.grade);
}

remote.onButton((e) => {
  if (!e.state) return;
  switch (e.id) {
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
type Tab = 'tableau' | 'seance' | 'capteurs' | 'reglages' | 'ipad' | 'scene' | 'journal';
let tab: Tab = (location.hash.replace('#', '') as Tab) || 'seance';

const content = h('main', { class: 'content' });
const tabsBar = h('nav', { class: 'tabs' });
const footer = h('footer', { class: 'footer' });

const header = h(
  'header',
  { class: 'topbar' },
  h('div', { class: 'brand' }, 'RiderBike'),
  h('div', { class: 'spacer' }),
  h('button', { class: 'btn ghost', id: 'demo', onclick: () => toggleDemo() }, 'Démo'),
  h('button', { class: 'btn', id: 'fs', onclick: async () => log(`Plein écran : ${await toggleFullscreen()}`) }, '⛶ Plein écran'),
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

const TABS: [Tab, string][] = [
  ['seance', 'Séance'],
  ['tableau', 'Tableau de bord'],
  ['capteurs', 'Capteurs'],
  ['reglages', 'Réglages'],
  ['ipad', 'Tests iPad'],
  ['scene', 'Scène 3D'],
  ['journal', 'Journal'],
];

function setTab(t: Tab): void {
  if (tab === 'scene' && t !== 'scene') closeScene();
  tab = t;
  if (t === 'reglages') resetRidesCount();
  location.hash = t;
  render(true);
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
      metric('Vitesse', v(live.speedKmh, 1), ' km/h'),
      metric('Temps', formatDuration(session.elapsedS)),
      metric('Distance', fmt(session.distanceM / 1000, 2), ' km'),
      metric('Braquet', `${session.gear}/${session.gears}`),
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
        h('button', { class: 'btn ghost', onclick: () => { session.shift(-1); render(true); } }, 'Braquet −'),
        h('button', { class: 'btn ghost', onclick: () => { session.shift(1); render(true); } }, 'Braquet +'),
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
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn', disabled: !bluetoothAvailable(), onclick: () => void link.choose() }, connected ? 'Changer' : 'Connecter'),
      connected ? h('button', { class: 'btn ghost', onclick: () => void link.disconnect() }, 'Déconnecter') : null,
    ),
    extra ?? null,
  );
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
    { class: 'grid' },
    sensorCard(trainer, 'Home trainer (FTMS)', tDetail),
    sensorCard(hrm, 'Cardio', live.heartRate ? [`${live.heartRate} bpm`] : []),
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
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Mode debug'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: trainer.verbose, onchange: (e: Event) => { trainer.verbose = (e.target as HTMLInputElement).checked; } }), ' Journaliser chaque trame du home trainer'),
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

// ------------------------------------------------------------------ scène 3D

let world: World | null = null;
let sceneRoot: HTMLElement | null = null;

async function openScene(qName?: QualityName): Promise<void> {
  closeScene();
  const auto = !qName && !savedQuality();
  const q = QUALITIES[qName ?? savedQuality() ?? 'moyenne'];
  const canvas = h('canvas', { class: 'scene-canvas' });
  const bar = h('div', { class: 'bar-fill' });
  const pct = h('div', { class: 'load-pct' }, '0 %');
  const stepEl = h('div', { class: 'load-step' }, 'Chargement…');
  const loader = h(
    'div',
    { class: 'loader' },
    h('div', { class: 'load-title' }, 'RiderBike'),
    h('div', { class: 'bar' }, bar),
    h('div', { class: 'row between' }, stepEl, pct),
    h(
      'div',
      { class: 'load-sensors' },
      ...[trainer, hrm, remote].map((l) => h('button', { class: 'chip', onclick: () => void l.choose() }, stateDot(l), l.name)),
    ),
  );
  const stats = h('div', { class: 'stats' }, '…');
  const qButtons = (['basse', 'moyenne', 'haute'] as QualityName[]).map((n) =>
    h('button', { class: `chip ${n === q.name ? 'on' : ''}`, onclick: () => { saveQuality(n); void openScene(n); } }, n),
  );
  const overlay = h(
    'div',
    { class: 'scene-ui' },
    h('button', { class: 'chip', onclick: () => setTab('tableau') }, '← Retour'),
    h('button', { class: 'chip', onclick: async () => log(`Plein écran : ${await toggleFullscreen()}`) }, '⛶'),
    ...qButtons,
    stats,
  );
  const hud = h('div', { class: 'hud' });
  sceneRoot = h('div', { class: 'scene-root' }, canvas, hud, overlay, loader);
  document.body.append(sceneRoot);

  const { World } = await import('./scene/world');
  const w = new World(canvas, q);
  world = w;
  w.speedKmh = () => (live.stale ? 28 : live.speedKmh);
  window.addEventListener('resize', onResize);
  try {
    await w.build((p, s) => {
      bar.style.width = `${p}%`;
      pct.textContent = `${Math.round(p)} %`;
      stepEl.textContent = s;
    });
  } catch (e) {
    stepEl.textContent = `Erreur : ${(e as Error).message}`;
    log(`Scène 3D : erreur ${(e as Error).message}`);
    return;
  }
  if (world !== w) return;
  loader.remove();
  log(`Scène 3D : qualité ${q.name}, ${q.trees} arbres, ombres ${q.shadows || 'non'}, ${w.envSource}`);
  const startedAt = performance.now();
  let autoDone = !auto;
  w.start((s) => {
    stats.textContent = `${fmt(s.fps, 0)} i/s · ${fmt(s.frameMs, 1)} ms · ${s.calls} appels · ${fmt(s.triangles / 1000, 0)} k tri · résolution ×${fmt(s.pixelRatio, 2)}${s.heapMo ? ` · ${fmt(s.heapMo, 0)} Mo` : ''} · ${q.name}`;
    hud.textContent = live.stale ? 'Démo : 28 km/h' : `${fmt(live.powerW)} W · ${fmt(live.speedKmh, 1)} km/h · ${fmt(live.cadenceRpm)} tr/min`;
    // Détection automatique au premier lancement.
    if (!autoDone && performance.now() - startedAt > 6000) {
      autoDone = true;
      const chosen: QualityName = s.fps < 40 ? 'basse' : 'moyenne';
      saveQuality(chosen);
      log(`Qualité automatique : ${chosen} (${fmt(s.fps, 0)} i/s mesurés)`);
      if (chosen !== q.name) void openScene(chosen);
    }
  });
}

function onResize(): void {
  world?.resize();
}

function closeScene(): void {
  world?.dispose();
  world = null;
  sceneRoot?.remove();
  sceneRoot = null;
  window.removeEventListener('resize', onResize);
}

// ------------------------------------------------------------------ journal

function journal(): HTMLElement {
  const pre = h('pre', { class: 'pre log' }, logLines().slice(-400).join('\n'));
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
        h('button', { class: 'btn ghost', onclick: async () => { try { await navigator.clipboard.writeText(logText()); log('Journal copié'); } catch { log('Copie impossible : sélectionnez le texte à la main'); } } }, 'Copier'),
        h('button', { class: 'btn ghost', onclick: () => { clearLog(); render(true); } }, 'Effacer'),
      ),
    ),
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
  tabsBar.replaceChildren(...TABS.map(([t, label]) => h('button', { class: `tab ${tab === t ? 'on' : ''}`, onclick: () => setTab(t) }, label)));
  (header.querySelector('#demo') as HTMLElement).classList.toggle('active', simulator.running);
  footer.textContent = `RiderBike ${VERSION} · ${browser.name} · Bluetooth ${browser.bluetooth ? 'oui' : 'non'} · affichage ${browser.displayMode}`;
  if (tab === 'scene') {
    content.replaceChildren(h('div', { class: 'hint' }, 'Scène 3D ouverte.'));
    if (!sceneRoot) void openScene();
    return;
  }
  // Ne pas reconstruire pendant qu'un curseur est manipulé.
  // Ne pas reconstruire pendant une saisie.
  const ae = document.activeElement;
  if (ae instanceof HTMLInputElement && !['checkbox', 'file', 'button'].includes(ae.type) && content.contains(ae)) return;
  const view =
    tab === 'seance' ? seanceView(seanceCtx)
    : tab === 'tableau' ? dashboard()
    : tab === 'capteurs' ? sensors()
    : tab === 'reglages' ? reglagesView(seanceCtx)
    : tab === 'ipad' ? ipad()
    : journal();
  content.replaceChildren(view);
}

const seanceCtx: SeanceCtx = { render, togglePause, changeIntensity };
ride.apply = () => void applyTrainer();
ride.onChange(() => { if (tab === 'seance') render(); });
void checkPending(seanceCtx).then((has) => { if (has && tab !== 'seance') setTab('seance'); });

for (const l of [trainer, hrm, remote]) l.onChange(() => render());
live.onChange(() => { if (tab === 'tableau' || tab === 'seance') render(); });
session.onChange(() => { if (tab === 'tableau' || tab === 'seance') render(); });
onLog(() => { if (tab === 'journal') render(); });
document.addEventListener('fullscreenchange', () => render());
window.addEventListener('hashchange', () => {
  const t = location.hash.replace('#', '') as Tab;
  if (t !== tab && TABS.some(([x]) => x === t)) setTab(t);
});

refreshStorage();
render(true);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
}

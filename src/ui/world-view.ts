// RiderBike — écran « Monde 3D » : chargement, scène, informations en surimpression,
// profil d'altitude coloré selon la pente, mini-carte.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { live } from '../app/live';
import { gearLabel, motion } from '../app/motion';
import { profile } from '../app/profile';
import { ride } from '../app/ride';
import { formatDuration, session } from '../app/session';
import { log } from '../ble/log';
import type { BleLink } from '../ble/link';
import { toggleFullscreen } from '../platform/fullscreen';
import { course, savedCourseId, useCourse } from '../scene/course';
import { QUALITIES, savedQuality, saveQuality, type QualityName } from '../scene/quality';
import type { World } from '../scene/world';
import { type Ambiance, planWeather, WEATHER_LABEL } from '../scene/weather';
import { loadPartners } from '../app/partners';

import { heroLogo, progressRing, wordmark } from './brand';
import { formatClock, KIND_LABEL, totalDuration, zoneColor } from '../workout/model';
import { fmt, h } from './dom';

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
  finish: (save: boolean) => Promise<void>;
}

let world: World | null = null;
let root: HTMLElement | null = null;
let timer = 0;
let showStats = false;

let opening = 0;
export function worldOpen(): boolean {
  return !!root || opening > 0;
}

export function gradeColor(g: number): string {
  if (g < -1) return '#8ec9f0';
  if (g < 2) return '#9fdcb0';
  if (g < 4.5) return '#f3d37a';
  if (g < 7) return '#f6a58a';
  return '#e48aa6';
}

function drawProfile(cv: HTMLCanvasElement): void {
  const c = course();
  const g = cv.getContext('2d');
  if (!g) return;
  const W = cv.width;
  const H = cv.height;
  g.clearRect(0, 0, W, H);
  const span = c.maxY - c.minY || 1;
  const yOf = (y: number) => H - 6 - ((y - c.minY) / span) * (H - 22);
  const step = Math.max(1, Math.floor(c.n / W));
  for (let px = 0; px < W; px++) {
    const i = Math.min(c.n - 1, Math.floor((px / W) * c.n));
    let gr = 0;
    for (let k = 0; k < step; k++) gr += c.grade[(i + k) % c.n];
    g.fillStyle = gradeColor(gr / step);
    g.globalAlpha = 0.85;
    const y = yOf(c.y[i]);
    g.fillRect(px, y, 1.2, H - y);
  }
  g.globalAlpha = 1;
  const x = (motion.distance / c.length) * W;
  const y = yOf(c.at(motion.distance).y);
  g.fillStyle = '#fff';
  g.fillRect(x - 1.5, 0, 3, H);
  g.beginPath();
  g.arc(x, y, 6, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#000';
  g.lineWidth = 2;
  g.stroke();
  g.font = `600 ${Math.round(H * 0.2)}px system-ui, sans-serif`;
  g.fillStyle = 'rgba(255,255,255,.9)';
  g.fillText(`  ${fmt(motion.distance / 1000, 1)} / ${fmt(c.length / 1000, 1)} km · D+ ${Math.round(c.climb)} m`, 8, Math.round(H * 0.24));
}

function drawMap(cv: HTMLCanvasElement): void {
  const c = course();
  const g = cv.getContext('2d');
  if (!g) return;
  const S = cv.width;
  g.clearRect(0, 0, S, S);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < c.n; i += 10) {
    minX = Math.min(minX, c.x[i]);
    maxX = Math.max(maxX, c.x[i]);
    minZ = Math.min(minZ, c.z[i]);
    maxZ = Math.max(maxZ, c.z[i]);
  }
  const sc = (S * 0.84) / Math.max(maxX - minX, maxZ - minZ);
  const ox = S / 2 - ((minX + maxX) / 2) * sc;
  const oz = S / 2 - ((minZ + maxZ) / 2) * sc;
  g.fillStyle = 'rgba(10,14,18,.6)';
  g.beginPath();
  g.roundRect(0, 0, S, S, S * 0.12);
  g.fill();
  g.lineWidth = S * 0.035;
  g.lineJoin = 'round';
  for (let i = 0; i < c.n; i += 10) {
    const j = (i + 10) % c.n;
    g.strokeStyle = gradeColor(c.grade[i]);
    g.beginPath();
    g.moveTo(ox + c.x[i] * sc, oz + c.z[i] * sc);
    g.lineTo(ox + c.x[j] * sc, oz + c.z[j] * sc);
    g.stroke();
  }
  const p = c.at(motion.distance);
  const x = ox + p.x * sc;
  const z = oz + p.z * sc;
  const a = Math.atan2(p.dz, p.dx);
  g.save();
  g.translate(x, z);
  g.rotate(a);
  g.fillStyle = '#fff';
  g.strokeStyle = '#000';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(S * 0.07, 0);
  g.lineTo(-S * 0.045, S * 0.04);
  g.lineTo(-S * 0.045, -S * 0.04);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

export async function openWorld(ctx: WorldCtx, qName?: QualityName): Promise<void> {
  closeWorld();
  const token = ++opening;
  try {
    await useCourse(savedCourseId());
  } catch (e) {
    log(`Parcours indisponible (${(e as Error).message}) : boucle des Collines`);
    await useCourse('collines');
  }
  // Une autre ouverture a commencé pendant le chargement : elle l'emporte.
  if (token !== opening) return;
  opening = 0;
  if (motion.distance >= course().length) motion.reset();
  const auto = !qName && !savedQuality();
  const q = QUALITIES[qName ?? savedQuality() ?? 'moyenne'];
  const canvas = h('canvas', { class: 'scene-canvas' });
  const ring = progressRing();
  const stepEl = h('div', { class: 'load-step' }, 'Chargement…');
  const loader = h(
    'div',
    { class: 'loader' },
    heroLogo(200),
    h('div', { class: 'splash-word' }, wordmark()),
    h('div', { class: 'load-sub' }, `${course().name} · ${fmt(course().length / 1000, 1)} km · ${Math.round(course().climb)} m de dénivelé`),
    course().real ? h('div', { class: 'load-credit' }, 'Itinéraire, relief et photo aérienne : © IGN (Licence Ouverte) · relief éloigné : Mapzen / EU-DEM') : null,
    ring.el,
    stepEl,
    h('div', { class: 'load-sensors' }, ...ctx.links.map((l) => h('button', { class: 'chip', onclick: () => void l.choose() }, ctx.stateDot(l), l.name)), h('button', { class: 'chip', onclick: () => ctx.reconnectAll() }, '↻ Reconnecter tout')),
  );
  // --- surimpression : écran épuré (colonne de chiffres à gauche, profil en bas, carte en bas
  // à droite, rapport à droite, un seul bouton ☰ pour le reste ; toucher l'écran change la vue).
  const tile = (label: string, unit = '') => {
    const v = h('span', { class: 'v' });
    const t = h('div', { class: 'w-tile' }, h('div', { class: 'w-label' }, label), h('div', { class: 'w-val' }, v, unit ? h('span', { class: 'u' }, unit) : null));
    return { t, v };
  };
  const T = {
    power: tile('Puissance', 'W'),
    cad: tile('Cadence', 'tr/min'),
    hr: tile('Cardio', 'bpm'),
    speed: tile('Vitesse', 'km/h'),
    vmax: tile('Vitesse max', 'km/h'),
    dist: tile('Distance', 'km'),
    time: tile('Temps'),
    climb: tile('Dénivelé', 'm'),
    grade: tile('Pente', '%'),
  };
  T.power.t.classList.add('big');
  const el = {
    wkg: h('div', { class: 'w-sub' }),
    gearBox: h('div', { class: 'w-gear' }),
    gearNum: h('div', { class: 'g-num' }),
    gearLbl: h('div', { class: 'g-lbl' }),
    gearLadder: h('div', { class: 'g-ladder' }),
    shift: h('div', { class: 'w-shift' }),
    meteo: h('div', { class: 'w-meteo' }),
    draft: h('div', { class: 'w-draft' }, h('span', {}, 'Aspiration'), h('i', {})),
    work: h('div', { class: 'w-work' }),
    stats: h('div', { class: 'w-fps' }),
    go: h('button', { class: 'chip big w-go' }, '▶ Rouler (sortie libre)'),
    banner: h('div', { class: 'w-banner' }),
  };
  T.power.t.append(el.wkg, el.draft);
  const profileCv = h('canvas', { class: 'w-profile', width: 1200, height: 110 }) as HTMLCanvasElement;
  const mapCv = h('canvas', { class: 'w-map', width: 300, height: 300 }) as HTMLCanvasElement;
  el.go.addEventListener('click', () => ctx.startFree());
  // Menu ☰ : tout ce qui ne sert pas en roulant.
  let confirm = false;
  const SKEY = 'riderbike.son';
  let soundOn = localStorage.getItem(SKEY) !== '0';
  const item = (label: string, fn: () => void, keep = false) => {
    const b = h('button', { class: 'w-item' }, label);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
      if (!keep) panel.classList.remove('open');
      refresh();
    });
    return b;
  };
  const pauseItem = item('', () => void ctx.togglePause());
  const endItem = item('', () => {
    if (!confirm) {
      confirm = true;
      window.setTimeout(() => { confirm = false; refresh(); }, 5000);
      return;
    }
    confirm = false;
    void ctx.finish(true);
  }, true);
  const soundItem = item('', () => {
    soundOn = !soundOn;
    localStorage.setItem(SKEY, soundOn ? '1' : '0');
    world?.sound?.setEnabled(soundOn);
  }, true);
  const panel = h(
    'div',
    { class: 'w-panel' },
    pauseItem,
    endItem,
    item('🎥 Changer de vue', () => world?.nextView()),
    soundItem,
    item('↻ Reconnecter les capteurs', () => ctx.reconnectAll()),
    item('⛶ Plein écran', () => void toggleFullscreen().then((r) => log(`Plein écran : ${r}`))),
    item('i/s (mesures)', () => { showStats = !showStats; }),
    item('← Quitter le monde 3D', () => ctx.back()),
  );
  const menuBtn = h('button', { class: 'w-menu-btn', 'aria-label': 'Menu' }, '☰');
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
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
    h('div', { class: 'w-col' }, ...Object.values(T).map((x) => x.t)),
    el.work,
    el.gearBox,
    el.shift,
    el.meteo,
    el.banner,
    el.stats,
    el.go,
    h('div', { class: 'w-bottom' }, profileCv, mapCv),
    menuBtn,
    panel,
  );
  // Indicateur de vitesse : numéro, braquet, échelle des 24 vitesses (petit puis grand plateau).
  el.gearBox.append(h('div', { class: 'w-label' }, 'Rapport'), el.gearNum, el.gearLbl, el.gearLadder, gearBtns);
  for (let g = 1; g <= session.gears; g++) el.gearLadder.append(h('i', { class: g === 13 ? 'big' : '' }));
  let lastGear = session.gear;
  root = h('div', { class: 'scene-root' }, canvas, hud, loader);
  document.body.append(root);

  let lastNumbers = -Infinity;
  let lastStale: boolean | null = null;
  function refresh(): void {
    const stale = live.stale;
    // Chiffres : une mise à jour par seconde (lisibles), le reste suit à 250 ms.
    const now = performance.now();
    if (now - lastNumbers >= 1000 || stale !== lastStale) {
      lastNumbers = now;
      lastStale = stale;
      T.power.v.textContent = stale ? '—' : fmt(live.powerW);
      el.wkg.textContent = stale ? '' : `${fmt(live.power3s / profile.weightKg, 1)} W/kg · 3 s ${fmt(live.power3s)} W`;
      T.cad.v.textContent = stale ? '—' : fmt(live.cadenceRpm);
      T.hr.v.textContent = live.heartRate ? `${live.heartRate}` : '—';
      T.speed.v.textContent = fmt(motion.speedKmh, 1);
      session.maxSpeedKmh = Math.max(session.maxSpeedKmh, motion.speedKmh);
      T.vmax.v.textContent = fmt(session.maxSpeedKmh, 1);
      T.dist.v.textContent = fmt(session.distanceM / 1000, 2);
      T.time.v.textContent = formatDuration(session.elapsedS);
      T.climb.v.textContent = fmt(session.climbM);
    }
    T.grade.v.textContent = `${motion.grade >= 0 ? '' : '−'}${fmt(Math.abs(motion.grade), 1)}`;
    T.grade.t.style.color = gradeColor(motion.grade);
    const erg = session.mode === 'erg';
    el.gearLadder.style.display = erg ? 'none' : '';
    el.gearNum.textContent = erg ? `${session.intensity} %` : `${session.gear}`;
    el.gearLbl.textContent = erg ? `ERG · ${session.ergTarget} W` : gearLabel(session.gear);
    if (!erg) {
      el.gearLadder.querySelectorAll('i').forEach((t, k) => {
        t.classList.toggle('on', k + 1 === session.gear);
        t.classList.toggle('below', k + 1 < session.gear);
      });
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
    motion.draft = world?.draft ?? 0;
    el.draft.style.opacity = motion.draft > 0.05 ? '1' : '0';
    (el.draft.lastChild as HTMLElement).style.width = `${Math.round(motion.draft * 100)}%`;
    pauseItem.textContent = session.paused ? '▶ Reprendre' : '❚❚ Pause';
    pauseItem.style.display = ride.active ? '' : 'none';
    endItem.textContent = confirm ? 'Confirmer : terminer et enregistrer' : '⏹ Terminer la sortie';
    endItem.classList.toggle('danger', confirm);
    endItem.style.display = ride.active ? '' : 'none';
    soundItem.textContent = soundOn ? '🔊 Son : activé' : '🔇 Son : coupé';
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
        h('div', { class: 'w-sub' }, `${formatClock(ride.t)} / ${formatClock(totalDuration(w))}${next ? ` · ensuite ${KIND_LABEL[next.kind].toLowerCase()} ${formatClock(next.durationS)}` : ''}`),
      );
    } else el.work.style.display = 'none';
    el.banner.textContent = session.paused && ride.active ? 'En pause' : stale && ride.active ? 'En attente du home trainer…' : '';
    el.banner.style.display = el.banner.textContent ? '' : 'none';
    el.stats.style.display = showStats ? '' : 'none';
    const pw = Math.round(profileCv.clientWidth * Math.min(2, devicePixelRatio || 1));
    if (pw > 100 && Math.abs(pw - profileCv.width) > 4) { profileCv.width = pw; profileCv.height = Math.round(pw * profileCv.clientHeight / profileCv.clientWidth); }
    drawProfile(profileCv);
    drawMap(mapCv);
  }
  refresh();
  timer = window.setInterval(refresh, 250);

  const { World } = await import('../scene/world');
  const wd = new World(canvas, q);
  {
    const { Sounds } = await import('../scene/sound');
    const snd = new Sounds(soundOn);
    wd.sound = snd;
    snd.unlock();
    root?.addEventListener('pointerdown', () => snd.unlock());
  }
  if (location.search.includes('debug')) (window as unknown as { rbWorld: World }).rbWorld = wd;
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
  wd.ambiance = amb;
  wd.weather = plan;
  wd.partners = loadPartners();
  wd.onWeather = (a) => {
    log(`Météo : ${WEATHER_LABEL[a]}`);
    el.meteo.textContent = WEATHER_LABEL[a];
    el.meteo.className = 'w-meteo';
    void el.meteo.offsetWidth;
    el.meteo.className = 'w-meteo show';
  };
  wd.state = () => ({ distance: motion.distance, cadenceRpm: live.stale || session.paused ? 0 : live.cadenceRpm, speedKmh: motion.speedKmh });
  window.addEventListener('resize', onResize);
  try {
    await wd.build((p, s) => {
      ring.set(p);
      stepEl.textContent = s;
    });
  } catch (e) {
    stepEl.textContent = `Erreur : ${(e as Error).message}`;
    log(`Monde 3D : erreur ${(e as Error).message}`);
    return;
  }
  if (world !== wd) return;
  loader.remove();
  log(`Monde 3D : qualité ${q.name}, ${wd.treeCount} arbres proches, ombres ${q.shadows || 'non'}, ${wd.envSource}`);
  const startedAt = performance.now();
  let autoDone = !auto;
  wd.start((s) => {
    el.stats.textContent = `${fmt(s.fps, 0)} i/s · ${s.calls} appels · ${fmt(s.triangles / 1000, 0)} k tri · ×${fmt(s.pixelRatio, 2)}${s.heapMo ? ` · ${fmt(s.heapMo, 0)} Mo` : ''}`;
    if (!autoDone && performance.now() - startedAt > 6000) {
      autoDone = true;
      const chosen: QualityName = s.fps < 40 ? 'basse' : 'moyenne';
      saveQuality(chosen);
      log(`Qualité automatique : ${chosen} (${fmt(s.fps, 0)} i/s mesurés)`);
      if (chosen !== q.name) void openWorld(ctx, chosen);
    }
  });
}

function onResize(): void {
  world?.resize();
}

export function closeWorld(): void {
  motion.draft = 0;
  window.clearInterval(timer);
  world?.dispose();
  world = null;
  root?.remove();
  root = null;
  window.removeEventListener('resize', onResize);
}

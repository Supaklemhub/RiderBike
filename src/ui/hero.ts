// RiderBike — en-tête de page commun (0.17.0) : grande image (photo du parcours ou dessin), titre,
// chiffres et actions, avec l'entrée animée des textes. Mêmes styles que la page Parcours (`.pc-hero`).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h } from './dom';
import { totalDuration, zoneColor, type Workout } from '../workout/model';

export interface HeroOpts {
  /** Clé de l'en-tête : l'entrée animée ne se rejoue que si elle change. */
  key: string;
  eyebrow: string;
  title: string;
  /** Petit texte sous le titre. */
  sub?: string;
  stats?: [string, string][];
  actions?: (HTMLElement | null)[];
  /** Image de fond (canvas du parcours, dessin…) ; sinon dégradé. */
  art?: HTMLElement | null;
  /** Couleur du sur-titre. */
  color?: string;
  extra?: HTMLElement | null;
  cls?: string;
}

const shown = new Map<string, string>();

/** En-tête de page ; `page` distingue les pages (chacune garde sa dernière clé). */
export function pageHero(page: string, o: HeroOpts): HTMLElement {
  const enter = shown.get(page) !== o.key;
  shown.set(page, o.key);
  return h(
    'section',
    { class: `pc-hero ${enter ? 'enter' : ''} ${o.cls ?? ''}`, style: o.color ? `--sc:${o.color}` : '' },
    o.art ?? null,
    h(
      'div',
      { class: 'ph-text' },
      h('div', { class: 'eyebrow' }, o.eyebrow),
      h('h2', { class: 'ph-name' }, o.title),
      o.sub ? h('p', { class: 'ph-sub' }, o.sub) : null,
      o.stats?.length ? h('div', { class: 'ph-stats' }, ...o.stats.map(([v, l]) => h('div', { class: 'ph-stat' }, h('b', {}, v), h('span', {}, l)))) : null,
      o.extra ?? null,
      o.actions?.length ? h('div', { class: 'row ph-go' }, ...o.actions) : null,
    ),
  );
}

const workoutArts = new Map<string, HTMLCanvasElement>();
/** Dessin d'une séance en grand (blocs aux couleurs des zones, lueur), à droite de l'en-tête. */
export function workoutArt(w: Workout | null): HTMLCanvasElement {
  const key = w ? `${w.name}|${w.steps.length}` : '-';
  const old = workoutArts.get(key);
  if (old) return old;
  const cv = h('canvas', { class: 'hero-cv ready', width: 1280, height: 560 }) as HTMLCanvasElement;
  workoutArts.set(key, cv);
  const g = cv.getContext('2d');
  if (!g) return cv;
  const W = cv.width;
  const H = cv.height;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#15161c');
  bg.addColorStop(1, '#221a1f');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const x0 = W * 0.4;
  const x1 = W - 40;
  const base = H - 50;
  const steps = w?.steps ?? [];
  const total = (w && totalDuration(w)) || 1;
  let x = x0;
  for (const s of steps) {
    const ww = ((x1 - x0) * s.durationS) / total;
    const y0 = base - Math.min(1.5, s.start) * 260;
    const y1 = base - Math.min(1.5, s.end) * 260;
    const col = zoneColor((s.start + s.end) / 2);
    g.shadowColor = col;
    g.shadowBlur = 30;
    g.fillStyle = col;
    g.globalAlpha = 0.85;
    g.beginPath();
    g.moveTo(x + 1, base);
    g.lineTo(x + 1, y0);
    g.lineTo(x + ww - 1, y1);
    g.lineTo(x + ww - 1, base);
    g.closePath();
    g.fill();
    x += ww;
  }
  g.shadowBlur = 0;
  g.globalAlpha = 1;
  if (!steps.length) {
    // Sans séance : lignes de zones en fond.
    for (let k = 0; k < 6; k++) {
      g.fillStyle = zoneColor(0.45 + k * 0.17);
      g.globalAlpha = 0.18;
      g.fillRect(x0 + k * 120, base - 60 - k * 50, 110, 60 + k * 50);
    }
    g.globalAlpha = 1;
  }
  fadeLeft(g, W, H);
  return cv;
}

/** Fondu sombre vers la gauche et le bas (place du texte). */
export function fadeLeft(g: CanvasRenderingContext2D, W: number, H: number): void {
  const fl = g.createLinearGradient(0, 0, W * 0.62, 0);
  fl.addColorStop(0, 'rgba(11,11,14,.92)');
  fl.addColorStop(0.55, 'rgba(11,11,14,.55)');
  fl.addColorStop(1, 'rgba(11,11,14,0)');
  g.fillStyle = fl;
  g.fillRect(0, 0, W, H);
  const fb = g.createLinearGradient(0, H * 0.55, 0, H);
  fb.addColorStop(0, 'rgba(11,11,14,0)');
  fb.addColorStop(1, 'rgba(11,11,14,.85)');
  g.fillStyle = fb;
  g.fillRect(0, 0, W, H);
}

/** Tuile d'accès rapide (icône, titre, sous-titre, couleur). */
export function quickTile(icon: HTMLElement, title: string, sub: string, color: string, onclick: () => void): HTMLElement {
  return h('button', { class: 'qtile', style: `--sc:${color}`, onclick }, h('span', { class: 'qt-ico' }, icon), h('b', {}, title), h('span', {}, sub));
}

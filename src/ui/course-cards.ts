// RiderBike — choix du parcours en cartes : photo aérienne (parcours réels) avec le tracé,
// profil d'altitude, distance et dénivelé. Remplace le menu déroulant (demande du 13/12).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Course, COURSES, type CourseInfo } from '../scene/course';
import { estimateMinutes, formatMinutes } from '../app/estimate';
import { profile } from '../app/profile';
import { h } from './dom';

export interface Trace {
  /** Points du tracé en pixels de l'aperçu (0–1). */
  u: number[];
  v: number[];
  y: number[];
  /** Fraction de la longueur parcourue à chaque point (0–1) et longueur totale (m). */
  s: number[];
  len: number;
  image?: HTMLImageElement;
}

function along(xs: number[], zs: number[]): { s: number[]; len: number } {
  const acc = [0];
  for (let i = 1; i < xs.length; i++) acc.push(acc[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  const len = acc[acc.length - 1] + Math.hypot(xs[0] - xs[xs.length - 1], zs[0] - zs[zs.length - 1]);
  return { s: acc.map((a) => a / len), len };
}

const R = 6378137;
const traces = new Map<string, Promise<Trace | null>>();

function loadImage(src: string): Promise<HTMLImageElement | undefined> {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(undefined);
    im.src = src;
  });
}

/** Aperçu en 2048 px (`outils/parcours/apercu_hd.py`, même emprise que apercu.jpg) pour les
 *  grandes cartes : l'aperçu de 512 px y paraissait pixelisé sur un écran d'ordinateur. */
export function courseHdImage(id: string): Promise<HTMLImageElement | undefined> {
  return loadImage(`${import.meta.env.BASE_URL}parcours/${id}/apercu-hd.webp`);
}

/** Tracé d'un parcours, ramené dans le cadre de son aperçu (ou de sa propre emprise). */
export function courseTrace(id: string): Promise<Trace | null> {
  let t = traces.get(id);
  if (t) return t;
  t = (async () => {
    try {
      if (id === 'collines') {
        const c = new Course();
        const xs = Array.from(c.x);
        const zs = Array.from(c.z);
        return { ...fit(xs, zs), y: Array.from(c.y), ...along(xs, zs) };
      }
      const base = `${import.meta.env.BASE_URL}parcours/${id}/`;
      const [d, image] = await Promise.all([
        fetch(`${base}parcours.json`).then((r) => r.json()) as Promise<{ emprise: number[]; origine: { lon: number; lat: number }; route: { x: number[]; z: number[]; y: number[] } }>,
        loadImage(`${base}apercu.jpg`),
      ]);
      const [w, s, e, n] = d.emprise;
      const k = Math.cos((d.origine.lat * Math.PI) / 180);
      const u: number[] = [];
      const v: number[] = [];
      d.route.x.forEach((x, i) => {
        const lon = d.origine.lon + ((x / (R * k)) * 180) / Math.PI;
        const lat = d.origine.lat - ((d.route.z[i] / R) * 180) / Math.PI;
        u.push((lon - w) / (e - w));
        v.push((n - lat) / (n - s));
      });
      return { u, v, y: d.route.y, image, ...along(d.route.x, d.route.z) };
    } catch {
      return null;
    }
  })();
  traces.set(id, t);
  return t;
}

/** Cadre carré centré pour un tracé sans photo. */
function fit(xs: number[], zs: number[]): { u: number[]; v: number[] } {
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const span = Math.max(maxX - minX, maxZ - minZ) * 1.25;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  return { u: xs.map((x) => 0.5 + (x - cx) / span), v: zs.map((z) => 0.5 + (z - cz) / span) };
}

function drawCard(cv: HTMLCanvasElement, t: Trace | null): void {
  const g = cv.getContext('2d');
  if (!g) return;
  const W = cv.width;
  const H = cv.height;
  const map = H * 0.74;
  // Fond : photo aérienne (recadrée au centre) ou prairie dessinée.
  if (t?.image) {
    const im = t.image;
    // Échelle qui fait tenir tout le tracé dans la carte, centré ; la photo est dessinée à
    // cette échelle (bandes sombres si elle ne couvre pas tout, pour les parcours très allongés).
    const u0 = Math.min(...t.u);
    const u1 = Math.max(...t.u);
    const v0 = Math.min(...t.v);
    const v1 = Math.max(...t.v);
    const sc = Math.min(W / ((u1 - u0) * 1.15), map / ((v1 - v0) * 1.15));
    const ox = W / 2 - ((u0 + u1) / 2) * sc;
    const oy = map / 2 - ((v0 + v1) / 2) * sc;
    g.fillStyle = '#1d2620';
    g.fillRect(0, 0, W, map);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, map);
    g.clip();
    g.drawImage(im, ox, oy, sc, sc);
    drawRoute(g, t, (u) => ox + u * sc, (v) => oy + v * sc);
    g.restore();
  } else {
    const gr = g.createLinearGradient(0, 0, W, map);
    gr.addColorStop(0, '#3f6b3a');
    gr.addColorStop(1, '#25452a');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, map);
    if (t) {
      const s = Math.min(W, map);
      drawRoute(g, t, (u) => W / 2 + (u - 0.5) * s, (v) => map / 2 + (v - 0.5) * s);
    }
  }
  // Profil d'altitude en bas.
  g.fillStyle = 'rgba(10,10,14,.92)';
  g.fillRect(0, map, W, H - map);
  if (t && t.y.length) {
    const ys = t.y;
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const span = Math.max(hi - lo, 30);
    g.beginPath();
    g.moveTo(0, H);
    for (let px = 0; px <= W; px += 2) {
      const y = ys[Math.min(ys.length - 1, Math.floor((px / W) * ys.length))];
      g.lineTo(px, H - 4 - ((y - lo) / span) * (H - map - 10));
    }
    g.lineTo(W, H);
    g.closePath();
    g.fillStyle = 'rgba(255,164,119,.85)';
    g.fill();
  }
}

function drawRoute(g: CanvasRenderingContext2D, t: Trace, px: (u: number) => number, py: (v: number) => number): void {
  g.lineJoin = 'round';
  for (const [w, c] of [[7, 'rgba(0,0,0,.45)'], [3.5, '#ffa477']] as const) {
    g.beginPath();
    t.u.forEach((u, i) => (i ? g.lineTo(px(u), py(t.v[i])) : g.moveTo(px(u), py(t.v[i]))));
    g.closePath();
    g.lineWidth = w;
    g.strokeStyle = c;
    g.stroke();
  }
}

/** Durée estimée d'un tour, à 70 % de la FTP du profil. */
export function courseMinutes(c: CourseInfo): number {
  return estimateMinutes(c.km, c.dplus, profile.ftp, profile.weightKg + 9);
}

const km1 = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/** « Savoie · 17,2 km · ↑ 139 m · ≈ 40 min ». */
export function courseMeta(c: CourseInfo): string {
  return `${c.lieu} · ${km1(c.km)}\u00a0km · ↑\u00a0${c.dplus}\u00a0m · ≈\u00a0${formatMinutes(courseMinutes(c)).replace(/ /g, '\u00a0')}`;
}

/** Filtres de la page Parcours : durée estimée (min) et distance (km). */
export const DURATION_FILTERS: { label: string; min: number; max: number }[] = [
  { label: 'Toutes', min: 0, max: Infinity },
  { label: '≤ 30 min', min: 0, max: 30 },
  { label: '30 min – 1 h', min: 30, max: 60 },
  { label: '1 – 2 h', min: 60, max: 120 },
  { label: '2 h et +', min: 120, max: Infinity },
];
export const DISTANCE_FILTERS: { label: string; min: number; max: number }[] = [
  { label: 'Toutes', min: 0, max: Infinity },
  { label: '< 15 km', min: 0, max: 15 },
  { label: '15 – 40 km', min: 15, max: 40 },
  { label: '40 km et +', min: 40, max: Infinity },
];

/** Rangée de cartes de parcours ; `choose` reçoit l'identifiant touché. */
export function courseCards(current: string, choose: (id: string) => void, grid = false, list: CourseInfo[] = COURSES): HTMLElement {
  const pick = (id: string, b: HTMLElement) => {
    // Sélection visible tout de suite (le parcours se charge ensuite).
    row.querySelectorAll('.course-card').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    choose(id);
  };
  const row: HTMLElement = h(
    'div',
    { class: `course-cards ${grid ? 'grid-mode' : ''}` },
    ...list.map((c) => {
      const cv = h('canvas', { width: 440, height: 300 }) as HTMLCanvasElement;
      void courseTrace(c.id).then((t) => drawCard(cv, t));
      const b: HTMLElement = h(
        'button',
        { class: `course-card ${c.id === current ? 'on' : ''}`, onclick: () => pick(c.id, b) },
        cv,
        h('div', { class: 'cc-name' }, c.nom),
        h('div', { class: 'cc-meta' }, courseMeta(c)),
        h('div', { class: 'cc-tick' }, '✓'),
        h('div', { class: 'cc-time' }, `≈ ${formatMinutes(courseMinutes(c))}`),
      );
      return b;
    }),
  );
  return row;
}

/** Point (u, v) du tracé à une fraction donnée de sa longueur. */
function pointAt(t: Trace, f: number): [number, number] {
  f = ((f % 1) + 1) % 1;
  let lo = 0;
  let hi = t.s.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (t.s[m] <= f) lo = m;
    else hi = m;
  }
  const a = t.s[lo];
  const b = hi > lo ? t.s[hi] : 1;
  const k = b > a ? Math.min(1, Math.max(0, (f - a) / (b - a))) : 0;
  return [t.u[lo] + (t.u[hi] - t.u[lo]) * k, t.v[lo] + (t.v[hi] - t.v[lo]) * k];
}

/**
 * Carte d'une sortie : photo du parcours (ou prairie), tracé complet en pâle et partie roulée
 * en couleur, départ et arrivée. `cps` : positions sur la boucle (m), une par seconde.
 */
export function rideMap(id: string, cps: number[], width: number, height: number): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'ride-map' }) as HTMLCanvasElement;
  cv.width = Math.round(width * dpr);
  cv.height = Math.round(height * dpr);
  cv.style.width = '100%';
  cv.style.aspectRatio = `${width} / ${height}`;
  void courseTrace(id).then((t) => {
    const g = cv.getContext('2d');
    if (!g || !t) return;
    const W = cv.width;
    const H = cv.height;
    const u0 = Math.min(...t.u);
    const u1 = Math.max(...t.u);
    const v0 = Math.min(...t.v);
    const v1 = Math.max(...t.v);
    const sc = Math.min(W / ((u1 - u0) * 1.15 || 1), H / ((v1 - v0) * 1.15 || 1));
    const ox = W / 2 - ((u0 + u1) / 2) * sc;
    const oy = H / 2 - ((v0 + v1) / 2) * sc;
    const px = (u: number) => ox + u * sc;
    const py = (v: number) => oy + v * sc;
    if (t.image) {
      g.fillStyle = '#1d2620';
      g.fillRect(0, 0, W, H);
      g.drawImage(t.image, ox, oy, sc, sc);
      g.fillStyle = 'rgba(8,8,12,.25)';
      g.fillRect(0, 0, W, H);
    } else {
      const gr = g.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, '#3f6b3a');
      gr.addColorStop(1, '#25452a');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, H);
    }
    g.lineJoin = g.lineCap = 'round';
    // Tracé complet, pâle.
    g.beginPath();
    t.u.forEach((u, i) => (i ? g.lineTo(px(u), py(t.v[i])) : g.moveTo(px(u), py(t.v[i]))));
    g.closePath();
    g.lineWidth = 3 * dpr;
    g.strokeStyle = 'rgba(255,255,255,.45)';
    g.stroke();
    if (!cps.length) return;
    // Partie roulée.
    for (const [w, c] of [[8, 'rgba(0,0,0,.5)'], [4.5, '#ffa477']] as const) {
      g.beginPath();
      let last = -1;
      for (let i = 0; i < cps.length; i += 3) {
        const f = cps[i] / t.len;
        const [u, v] = pointAt(t, f);
        if (last < 0 || Math.abs((f % 1) - last) > 0.3) g.moveTo(px(u), py(v));
        else g.lineTo(px(u), py(v));
        last = ((f % 1) + 1) % 1;
      }
      g.lineWidth = w * dpr;
      g.strokeStyle = c;
      g.stroke();
    }
    const dot = (f: number, col: string) => {
      const [u, v] = pointAt(t, f);
      g.beginPath();
      g.arc(px(u), py(v), 7 * dpr, 0, Math.PI * 2);
      g.fillStyle = col;
      g.fill();
      g.lineWidth = 2.5 * dpr;
      g.strokeStyle = '#fff';
      g.stroke();
    };
    dot(cps[0] / t.len, '#9fdcb0');
    dot(cps[cps.length - 1] / t.len, '#f28b8b');
  });
  return cv;
}

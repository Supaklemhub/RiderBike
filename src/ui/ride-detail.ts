// RiderBike — détail d'une sortie : chiffres, carte du parcours roulé, courbes (puissance,
// cardio, cadence, vitesse, altitude) au fil du temps.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { recordStats } from '../app/export';
import { profile } from '../app/profile';
import type { RidePhoto, RideRecord, Sample } from '../app/ride';
import { formatDuration } from '../app/session';
import { COURSES } from '../scene/course';
import { zoneColor } from '../workout/model';
import { rideMap } from './course-cards';
import { fmt, h } from './dom';

interface Series {
  label: string;
  unit: string;
  color: string;
  get: (s: Sample) => number | undefined;
  /** Puissance : remplissage par zone. */
  zones?: boolean;
}

const SERIES: Series[] = [
  { label: 'Puissance', unit: 'W', color: '#ffa477', get: (s) => s.p, zones: true },
  { label: 'Cardio', unit: 'bpm', color: '#f2a3b3', get: (s) => (s.hr > 0 ? s.hr : undefined) },
  { label: 'Cadence', unit: 'tr/min', color: '#9fdcb0', get: (s) => (s.c > 0 ? s.c : undefined) },
  { label: 'Vitesse', unit: 'km/h', color: '#7fc4f2', get: (s) => s.v },
  { label: 'Altitude', unit: 'm', color: '#f3d37a', get: (s) => s.alt },
];

/** Moyenne glissante (lisse les courbes à 1 point/s). */
function smooth(v: (number | undefined)[], half: number): (number | undefined)[] {
  return v.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(v.length - 1, i + half); j++) {
      const x = v[j];
      if (x !== undefined) {
        sum += x;
        n++;
      }
    }
    return n ? sum / n : undefined;
  });
}

function chart(samples: Sample[], s: Series, durationS: number): HTMLElement | null {
  const raw = samples.map(s.get);
  const vals = raw.filter((x): x is number => x !== undefined);
  if (vals.length < 10) return null;
  const sm = smooth(raw, s.label === 'Altitude' ? 0 : 3);
  const lo = Math.min(...vals);
  const min = s.zones ? 0 : s.label === 'Altitude' ? lo : Math.max(0, lo - (Math.max(...vals) - lo) * 0.15 - 2);
  const max = Math.max(...vals, min + 1);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = 900;
  const H = 120;
  const cv = h('canvas', { class: 'ride-chart' }) as HTMLCanvasElement;
  cv.width = W * dpr;
  cv.height = H * dpr;
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    const t0 = samples[0].t;
    const span = Math.max(1, (samples[samples.length - 1].t - t0) || durationS);
    const x = (t: number) => ((t - t0) / span) * W;
    const y = (v: number) => H - 4 - ((v - min) / (max - min)) * (H - 12);
    // Repères horizontaux.
    g.strokeStyle = 'rgba(255,255,255,.07)';
    g.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo(0, (H * k) / 4);
      g.lineTo(W, (H * k) / 4);
      g.stroke();
    }
    if (s.zones) {
      // Barres colorées par zone de puissance.
      for (let i = 0; i < samples.length; i++) {
        const v = sm[i];
        if (v === undefined) continue;
        g.fillStyle = zoneColor(v / profile.ftp);
        const xa = x(samples[i].t);
        const xb = i + 1 < samples.length ? x(samples[i + 1].t) : xa + 1;
        g.globalAlpha = 0.85;
        g.fillRect(xa, y(v), Math.max(1, xb - xa + 0.5), H - y(v));
      }
      g.globalAlpha = 1;
    } else {
      g.beginPath();
      let started = false;
      for (let i = 0; i < samples.length; i++) {
        const v = sm[i];
        if (v === undefined) {
          started = false;
          continue;
        }
        if (!started) g.moveTo(x(samples[i].t), y(v));
        else g.lineTo(x(samples[i].t), y(v));
        started = true;
      }
      g.strokeStyle = s.color;
      g.lineWidth = 2;
      g.stroke();
      if (s.label === 'Altitude') {
        g.lineTo(W, H);
        g.lineTo(0, H);
        g.fillStyle = 'rgba(243,211,122,.15)';
        g.fill();
      }
    }
    // Moyenne en pointillé.
    if (s.label !== 'Altitude') {
      g.setLineDash([6, 6]);
      g.strokeStyle = 'rgba(255,255,255,.45)';
      g.beginPath();
      g.moveTo(0, y(avg));
      g.lineTo(W, y(avg));
      g.stroke();
      g.setLineDash([]);
    }
  }
  const info = s.label === 'Altitude' ? `${Math.round(min)}–${Math.round(max)} m` : `moy. ${Math.round(avg)} · max ${Math.round(max)} ${s.unit}`;
  return h('div', { class: 'ride-series' }, h('div', { class: 'rs-head' }, h('b', { style: `color:${s.color}` }, s.label), h('span', {}, info)), cv);
}

export function rideDetail(rec: RideRecord, back: () => void, actions: HTMLElement): HTMLElement {
  const st = recordStats(rec);
  const m = (label: string, value: string, unit = '') => h('div', { class: 'metric' }, h('div', { class: 'm-label' }, label), h('div', { class: 'm-value' }, value, h('span', { class: 'm-unit' }, unit)));
  const id = rec.courseId ?? COURSES.find((c) => c.nom === rec.courseName)?.id;
  const cps = rec.samples.map((s) => s.cp).filter((v): v is number => v !== undefined);
  const d = new Date(rec.startedAt);
  return h(
    'div',
    { class: 'ride-detail' },
    h('button', { class: 'btn ghost', onclick: back }, '← Mes sorties'),
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'eyebrow' }, `${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`),
      h('h2', {}, rec.name),
      rec.courseName ? h('p', { class: 'hint' }, `${rec.courseName}${rec.completed ? ' · séance terminée' : ''}`) : null,
      h(
        'div',
        { class: 'rd-top' },
        id ? h('div', { class: 'rd-map' }, rideMap(id, cps, 520, 360), cps.length ? null : h('p', { class: 'hint' }, 'Tracé exact disponible pour les sorties à partir de la version 0.5.9.')) : null,
        h(
          'div',
          { class: 'grid metrics rd-metrics' },
          m('Durée', formatDuration(st.durationS)),
          m('Distance', fmt(st.distanceM / 1000, 1), ' km'),
          m('Vitesse moyenne', st.durationS ? fmt(st.distanceM / st.durationS * 3.6, 1) : '—', ' km/h'),
          m('Dénivelé', String(st.ascentM), ' m'),
          m('Puissance moyenne', String(st.avgPower), ' W'),
          m('Puissance normalisée', String(st.normalizedPower), ' W'),
          m('Puissance max', String(st.maxPower), ' W'),
          m('Charge', st.tss !== undefined ? String(st.tss) : '—', ' TSS'),
          m('Intensité', st.intensity !== undefined ? fmt(st.intensity, 2) : '—', ' IF'),
          m('FC moyenne', st.avgHr ? String(st.avgHr) : '—', ' bpm'),
          m('FC max', st.maxHr ? String(st.maxHr) : '—', ' bpm'),
          m('Cadence moyenne', st.avgCadence ? String(st.avgCadence) : '—', ' tr/min'),
          m('Travail', String(st.kJ), ' kJ'),
          m('Dépense', String(Math.round(st.kJ * 1.0)), ' kcal'),
        ),
      ),
      actions,
    ),
    rec.photos?.length ? h('div', { class: 'card' }, h('h3', {}, 'Photos aux sommets'), photoStrip(rec.photos)) : null,
    h('div', { class: 'card' }, h('h3', {}, 'Au fil de la sortie'), ...SERIES.map((s) => chart(rec.samples, s, rec.durationS))),
  );
}

/** Vignettes des photos de sommets ; un appui ouvre la photo en grand (partage ou enregistrement). */
export function photoStrip(photos: RidePhoto[]): HTMLElement {
  return h(
    'div',
    { class: 'photo-strip' },
    ...photos.map((p) =>
      h('img', {
        src: p.img,
        alt: `Sommet ${p.alt} m`,
        onclick: () => {
          const big = h('div', { class: 'modal-back photo-big', onclick: () => big.remove() }, h('img', { src: p.img }), h('a', { class: 'btn', href: p.img, download: `riderbike-sommet-${p.alt}m.jpg`, onclick: (e: Event) => e.stopPropagation() }, 'Enregistrer la photo'));
          document.body.append(big);
        },
      }),
    ),
  );
}

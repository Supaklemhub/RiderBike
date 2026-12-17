// RiderBike — page « Balade » (0.9.0) : rouler librement sur les routes d'une zone, direction choisie
// à chaque carrefour (guidon de RiderBike Control, ou flèches touchées à l'écran).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { loadZone, ZONES, type Zone } from '../scene/zone';
import { h } from './dom';

export interface BaladeCtx {
  render: (now?: boolean) => void;
  start: (zone: string, at: [string, number, number]) => void;
  resume: () => void;
  rideActive: () => boolean;
}

const KEY = 'riderbike.balade';

function saved(): { zone: string; depart: number } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as { zone: string; depart: number };
    if (ZONES.some((z) => z.id === v.zone)) return v;
  } catch {
    /* par défaut */
  }
  return { zone: ZONES[0].id, depart: 0 };
}

let shown: Zone | null = null;
let asked = '';

/** Carte de la zone : routes (chemins plus pâles) et points de départ, le choisi en pêche. */
function zoneMap(z: Zone, pick: number): HTMLCanvasElement {
  const W = 720;
  const cv = h('canvas', { class: 'balade-map', width: W, height: W }) as HTMLCanvasElement;
  const g = cv.getContext('2d');
  if (!g) return cv;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < z.net.nx.length; i++) {
    x0 = Math.min(x0, z.net.nx[i]);
    x1 = Math.max(x1, z.net.nx[i]);
    z0 = Math.min(z0, z.net.nz[i]);
    z1 = Math.max(z1, z.net.nz[i]);
  }
  const s = (W - 40) / Math.max(x1 - x0, z1 - z0);
  const px = (x: number) => 20 + (x - x0) * s;
  const pz = (v: number) => 20 + (v - z0) * s;
  g.fillStyle = '#121418';
  g.fillRect(0, 0, W, W);
  for (const e of z.net.edges) {
    g.strokeStyle = e.kind ? 'rgba(160,160,160,.35)' : e.imp <= 3 ? 'rgba(243,211,122,.9)' : 'rgba(225,225,225,.7)';
    g.lineWidth = e.kind ? 0.8 : e.imp <= 3 ? 2 : 1.1;
    g.beginPath();
    for (let i = 0; i < e.pts.length; i += 2) {
      const X = px(e.pts[i]);
      const Y = pz(e.pts[i + 1]);
      if (i) g.lineTo(X, Y);
      else g.moveTo(X, Y);
    }
    g.stroke();
  }
  g.font = '600 15px system-ui, sans-serif';
  z.departs.forEach(([name, x, v], i) => {
    const on = i === pick;
    g.fillStyle = on ? '#ffa477' : '#9fdcb0';
    g.beginPath();
    g.arc(px(x), pz(v), on ? 9 : 6, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#0b0b0e';
    g.strokeText(name, px(x) + 11, pz(v) + 5);
    g.fillStyle = on ? '#ffa477' : '#f4f4f2';
    g.fillText(name, px(x) + 11, pz(v) + 5);
  });
  return cv;
}

export function baladeView(ctx: BaladeCtx): HTMLElement {
  if (ctx.rideActive()) {
    return h('div', { class: 'card hero' }, h('h2', {}, 'Une sortie est en cours'), h('p', { class: 'hint' }, 'Terminez-la avant de partir en balade.'), h('button', { class: 'btn big', onclick: () => ctx.resume() }, 'Revenir à la sortie'));
  }
  const s = saved();
  const info = ZONES.find((z) => z.id === s.zone) ?? ZONES[0];
  if (shown?.id !== info.id && asked !== info.id) {
    asked = info.id;
    void loadZone(info.id).then((z) => {
      shown = z;
      ctx.render(true);
    }, () => {
      asked = '';
    });
  }
  const z = shown?.id === info.id ? shown : null;
  const pick = z ? Math.min(s.depart, z.departs.length - 1) : 0;
  const set = (depart: number) => {
    localStorage.setItem(KEY, JSON.stringify({ zone: info.id, depart }));
    ctx.render(true);
  };
  return h(
    'div',
    { class: 'balade-page' },
    h(
      'div',
      { class: 'card hero' },
      h('div', { class: 'eyebrow' }, 'Balade libre · essai'),
      h('h2', {}, 'Roulez où vous voulez'),
      h('p', { class: 'hint' }, 'Toutes les routes et tous les chemins de la zone. À l’approche d’un carrefour, des flèches montrent les directions : tournez le guidon (RiderBike Control, téléphone fixé au cintre) ou touchez une flèche. Sans choix, vous continuez tout droit. Le choix est validé à environ 120 m du carrefour, le temps de préparer la route suivante.'),
    ),
    h(
      'div',
      { class: 'card go-card' },
      h('div', {}, h('div', { class: 'eyebrow' }, info.lieu), h('h3', {}, `${info.nom}${z ? ` · départ ${z.departs[pick][0]}` : ''}`), h('div', { class: 'hint' }, 'Sortie libre ; pas de ligne d’arrivée : terminez quand vous voulez (☰ › Terminer).')),
      h('button', { class: 'btn big', disabled: !z, onclick: () => z && ctx.start(info.id, z.departs[pick]) }, '▶ Partir en balade'),
    ),
    z
      ? h(
          'div',
          { class: 'card' },
          h('h3', {}, 'Point de départ'),
          h('div', { class: 'row' }, ...z.departs.map(([name], i) => h('button', { class: `chip ${i === pick ? 'on' : ''}`, onclick: () => set(i) }, name))),
          zoneMap(z, pick),
          h('p', { class: 'hint' }, `${z.net.edges.length.toLocaleString('fr-FR')} tronçons · routes en blanc, grands axes en jaune, chemins en gris. Réseau routier : IGN BD TOPO (Licence Ouverte).`),
        )
      : h('div', { class: 'card' }, h('p', { class: 'hint' }, 'Chargement de la carte de la zone…')),
  );
}

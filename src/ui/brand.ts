// RiderBike — identité visuelle : logo (vélo stylisé dont les roues tournent), écran de chargement.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h } from './dom';

// Le cadre du vélo dessine un « R » : tube de selle = jambage, tube horizontal + boucle = panse,
// fourche = jambe du R qui rejoint le moyeu avant.
const SVG = `<svg viewBox="0 0 64 64" fill="none" stroke="#10151c" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <g class="wheel w1"><circle cx="16" cy="44" r="10.5" stroke-width="3.6"/><path d="M16 34.5v19M6.5 44h19" stroke-width="1.8" opacity=".45"/></g>
  <g class="wheel w2"><circle cx="48" cy="44" r="10.5" stroke-width="3.6"/><path d="M48 34.5v19M38.5 44h19" stroke-width="1.8" opacity=".45"/></g>
  <path class="stays" d="M27 44H16L27 25" stroke-width="2.6" opacity=".7" pathLength="1"/>
  <path class="r" d="M27 44V13H38a8.5 8.5 0 0 1 0 17H27M34 30L48 44" stroke-width="4.6" pathLength="1"/>
</svg>`;

/** Pastille du logo ; `spin` fait tourner les roues (chargement). */
export function logoMark(size = 40, spin = false): HTMLElement {
  const el = h('span', { class: `mark${spin ? ' spin' : ''}` });
  el.style.width = el.style.height = `${size}px`;
  el.style.borderRadius = `${Math.round(size * 0.29)}px`;
  el.innerHTML = SVG;
  return el;
}

export function wordmark(): HTMLElement {
  return h('span', { class: 'word' }, 'Rider', h('span', {}, 'Bike'));
}

/** Écran de chargement plein écran (ouverture de l'appli). */
export function splash(version: string): HTMLElement {
  const el = h(
    'div',
    { class: 'splash' },
    h(
      'div',
      { class: 'splash-in' },
      logoMark(132, true),
      h('div', { class: 'splash-word' }, wordmark()),
      h('div', { class: 'splash-tag' }, 'Rouler. Progresser. Chez soi.'),
      h('div', { class: 'splash-bar' }, h('i', {})),
    ),
    h('div', { class: 'splash-ver' }, `version ${version}`),
  );
  return el;
}

/** Couleurs du thème (pour les dessins en canvas). */
export const THEME = {
  bg: '#0f141b',
  card: '#18202b',
  card2: '#222c39',
  line: '#2a3442',
  text: '#eef3f8',
  muted: '#97a3b3',
  sky: '#7fc4f2',
  butter: '#f3d37a',
  rose: '#f2a3b3',
  mint: '#9fdcb0',
};

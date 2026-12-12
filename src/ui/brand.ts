// RiderBike — identité visuelle : logo (cycliste au pinceau, roues en anneaux), écran de lancement, anneau de progression.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h } from './dom';

// Logo (0.4.4) : cycliste au tracé de pinceau (dos en croissant, bras et jambe effilés, tête ronde)
// sur un cadre fin, roues en anneaux pêche et beurre avec reflet, traits de vitesse.
// Dessin original de RiderBike : l'idée (silhouette calligraphiée, roues en anneaux) vient d'une
// image montrée par l'utilisateur, sans en reprendre le tracé.
const svg = (hero: boolean) => `<svg viewBox="0 0 84 64" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <g class="speed" stroke-width="2.4"><path d="M4 22h9"/><path d="M8 29h7"/><path d="M3 36h8"/></g>
  <g class="wheel w1"><circle class="tyre" cx="20" cy="46" r="11" stroke-width="${hero ? 4.4 : 4.2}" pathLength="1"/><path class="glint" d="M12.6 40.4a9 9 0 0 1 6-4.2" stroke-width="1.5"/></g>
  <g class="wheel w2"><circle class="tyre" cx="64" cy="46" r="11" stroke-width="${hero ? 4.4 : 4.2}" pathLength="1"/><path class="glint" d="M56.6 40.4a9 9 0 0 1 6-4.2" stroke-width="1.5"/></g>
  <path class="frame" d="M20 46H38L33 27M38 46L55 28L64 46M33 27H55" stroke-width="${hero ? 1.9 : 2.6}" pathLength="1"/>
  <g class="rider" fill="currentColor" stroke="none">
    <circle class="head" cx="61.5" cy="10" r="4.7"/>
    <path class="back" d="M30.5 28.5C30 18 40 10.5 53 12.6C55.4 13 57 14.2 57.6 16.2C48 14.6 38.5 18.5 35.2 29Z"/>
    <path class="arm" d="M54.2 14.2C57 17.4 58.8 21.6 59 27.2L57.1 27.3C56.6 22.7 54.8 19 52 16.4Z"/>
    <path class="leg" d="M31.5 26.3C39 25.8 45.8 29.3 47.2 34C46.3 39 43.3 43.6 41.2 48.3L38.9 47.6C40.4 42.7 42.3 38.6 42.4 35.2C39 32.6 35 31.6 31 31.2Z"/>
  </g>
</svg>`;

/** Pastille du logo (en-tête) ; `spin` fait tourner les roues (chargement). */
export function logoMark(size = 40, spin = false): HTMLElement {
  const el = h('span', { class: `mark${spin ? ' spin' : ''}` });
  el.style.width = el.style.height = `${size}px`;
  el.style.borderRadius = `${Math.round(size * 0.29)}px`;
  el.innerHTML = svg(false);
  return el;
}

/**
 * Grand logo animé (lancement, chargement du monde) : les traits de vitesse arrivent, les roues
 * se dessinent puis tournent, le cadre se trace, le cycliste se pose dessus.
 */
export function heroLogo(width = 220): HTMLElement {
  const el = h('div', { class: 'hero-logo spin' });
  el.style.width = `${width}px`;
  el.innerHTML = svg(true);
  return el;
}

/** Anneau de progression avec pourcentage. */
export function progressRing(): { el: HTMLElement; set: (p: number) => void } {
  const el = h('div', { class: 'ring' });
  el.innerHTML = '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" class="ring-bg"/><circle cx="18" cy="18" r="14" class="ring-fg" pathLength="100"/></svg>';
  const label = h('span', {}, '0 %');
  el.append(label);
  const fg = el.querySelector('.ring-fg') as SVGCircleElement;
  return {
    el,
    set: (p: number) => {
      const v = Math.max(0, Math.min(100, p));
      fg.style.strokeDashoffset = String(100 - v);
      label.textContent = `${Math.round(v)} %`;
    },
  };
}

export function wordmark(): HTMLElement {
  return h('span', { class: 'word' }, 'Rider', h('span', {}, 'Bike'));
}

/** Écran de lancement plein écran (ouverture de l'appli) ; `done` quand l'anneau est plein. */
export function splash(version: string, done: () => void): HTMLElement {
  const ring = progressRing();
  const el = h(
    'div',
    { class: 'splash' },
    h(
      'div',
      { class: 'splash-in' },
      heroLogo(230),
      h('div', { class: 'splash-word' }, wordmark()),
      h('div', { class: 'splash-tag' }, 'Rouler. Progresser. Chez soi.'),
      ring.el,
    ),
    h('div', { class: 'splash-ver' }, `version ${version}`),
  );
  // Progression : rapide puis ralentie, pleine en ≈ 1,6 s (l'appli est déjà prête derrière).
  const t0 = performance.now();
  const tick = () => {
    const t = (performance.now() - t0) / 1600;
    ring.set(100 * (1 - Math.pow(1 - Math.min(1, t), 2.2)));
    if (t < 1) requestAnimationFrame(tick);
    else setTimeout(done, 250);
  };
  requestAnimationFrame(tick);
  return el;
}

/** Couleurs du thème (pour les dessins en canvas). */
export const THEME = {
  bg: '#0b0b0e',
  card: '#1f1b20',
  card2: '#222c39',
  line: '#2a3442',
  text: '#eef3f8',
  muted: '#97a3b3',
  sky: '#7fc4f2',
  butter: '#f3d37a',
  rose: '#f2a3b3',
  mint: '#9fdcb0',
};

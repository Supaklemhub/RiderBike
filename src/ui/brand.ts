// RiderBike — identité visuelle : logo (coureur sur un vélo en « R »), écran de lancement, anneau de progression.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h } from './dom';

// Logo : un coureur au tracé souple (tête, dos en courbe, bras vers le cintre) sur un vélo
// dont le cadre forme un « R » (tube de selle = jambage, tube horizontal + boucle = panse,
// fourche = jambe du R jusqu'au moyeu avant), roues en anneaux, traits de vitesse.
// Dessin original de RiderBike (idée d'un logo vivant, sans reprendre celui d'une autre appli).
const svg = (hero: boolean) => `<svg viewBox="0 0 84 64" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <g class="speed" stroke-width="2.6"><path d="M3 19h10"/><path d="M7 27h8"/><path d="M2 35h9"/></g>
  <g class="wheel w1"><circle class="tyre" cx="20" cy="46" r="11" stroke-width="${hero ? 4.4 : 4}" pathLength="1"/><path class="glint" d="M12.5 39.2a10 10 0 0 1 7.5-3.4" stroke-width="1.6"/></g>
  <g class="wheel w2"><circle class="tyre" cx="62" cy="46" r="11" stroke-width="${hero ? 4.4 : 4}" pathLength="1"/><path class="glint" d="M54.5 39.2a10 10 0 0 1 7.5-3.4" stroke-width="1.6"/></g>
  <path class="stays" d="M34 46H20L34 30" stroke-width="2.6" pathLength="1"/>
  <path class="r" d="M34 46V20H46a8 8 0 0 1 0 16H34M42 36L62 46" stroke-width="4.4" pathLength="1"/>
  <g class="rider">
    <circle class="head" cx="59.5" cy="9" r="5" fill="currentColor" stroke="none"/>
    <path class="back" d="M30 19C33 10 45 7 54 13" stroke-width="5.6" pathLength="1"/>
    <path class="arm" d="M53 13L60 21" stroke-width="3.4" pathLength="1"/>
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
 * se dessinent puis tournent, le cadre trace le « R », le coureur se pose dessus.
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

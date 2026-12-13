// RiderBike — identité visuelle : logo de l’utilisateur, écran de lancement, anneau de progression, messages du chargement.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h } from './dom';

// Logo (0.5.6) : dessiné par l'utilisateur (cycliste blanc, roues lumineuses orangées,
// « rider bike »), détouré sur fond transparent : public/logo/logo.webp (complet) et
// public/logo/symbole.webp (cycliste et roues seuls).
const img = (file: string, cls: string, width: number): HTMLElement => {
  const el = h('img', { class: cls, alt: 'RiderBike', src: `${import.meta.env.BASE_URL}logo/${file}` }) as HTMLImageElement;
  el.style.width = `${width}px`;
  el.decoding = 'async';
  return el;
};

/** Symbole seul (en-tête). */
export function logoMark(size = 40): HTMLElement {
  return img('symbole.webp', 'mark', Math.round(size * 1.65));
}

/** Logo complet avec « rider bike » (lancement, chargement du monde). */
export function heroLogo(width = 280): HTMLElement {
  return img('logo.webp', 'hero-logo', width);
}

/** Anneau de progression : anneau à gauche, grand pourcentage et libellé à droite. */
export function progressRing(label = 'Chargement…'): { el: HTMLElement; set: (p: number) => void; text: (t: string) => void } {
  const el = h('div', { class: 'ring' });
  el.innerHTML = '<svg viewBox="0 0 36 36"><defs><linearGradient id="rb-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffa477"/><stop offset="1" stop-color="#f3d37a"/></linearGradient></defs><circle cx="18" cy="18" r="15" class="ring-bg"/><circle cx="18" cy="18" r="15" class="ring-fg" pathLength="100"/></svg>';
  const pct = h('b', {}, '0%');
  const lab = h('span', {}, label);
  el.append(h('div', { class: 'ring-txt' }, pct, lab));
  const fg = el.querySelector('.ring-fg') as SVGCircleElement;
  return {
    el,
    set: (p: number) => {
      const v = Math.max(0, Math.min(100, p));
      fg.style.strokeDashoffset = String(100 - v);
      pct.textContent = `${Math.round(v)}%`;
    },
    text: (t: string) => {
      lab.textContent = t;
    },
  };
}

export function wordmark(): HTMLElement {
  return h('span', { class: 'word' }, 'Rider', h('span', {}, 'Bike'));
}

/** Écran de lancement : fond du thème, le logo seul au milieu, puis fondu (≈ 1,4 s). */
export function splash(_version: string, done: () => void): HTMLElement {
  const el = h('div', { class: 'splash' }, heroLogo(Math.min(420, Math.round(window.innerWidth * 0.72))));
  setTimeout(done, 1400);
  return el;
}

/** Petits messages du chargement (conseils et encouragements, textes originaux). */
export const LOAD_TIPS = [
  'Remplis ta gourde.',
  "N'oublie pas de connecter ta montre.",
  'Une serviette à portée de main ?',
  'Ventilateur allumé ?',
  'Échauffe-toi tranquillement les 10 premières minutes.',
  'Chaque coup de pédale compte.',
  "Aujourd'hui, tu roules pour toi.",
  'Bois quelques gorgées toutes les 15 minutes.',
  "Hydrate-toi avant d'avoir soif.",
  'Relâche les épaules, souffle, pédale rond.',
  'Le plus dur, c’était de monter sur le vélo. C’est fait.',
  'Régulier aujourd’hui, plus fort demain.',
  'Cadence souple : vise 85 à 95 tours/min.',
  'Une côte ? Mets du petit, reste assis, respire.',
  'Bonne route !',
];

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

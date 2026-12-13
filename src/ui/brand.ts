// RiderBike — identité visuelle : logo de l’utilisateur, écran de lancement, anneau de progression, messages du chargement.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { h } from './dom';
import { CRANK, LEG_ORANGE, LEG_WHITE, LOGO_H, LOGO_W, WHEELS } from './logo-geo';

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

/**
 * Logo complet avec « rider bike », animé : les roues tournent (anneau et fente redessinés en
 * vectoriel aux couleurs du logo), les jambes pédalent autour du pédalier, les traînées vibrent.
 * Calques tirés du logo de l'utilisateur : public/logo/base.webp (sans roues ni jambes),
 * lignes.webp (traits de vitesse), géométrie dans logo-geo.ts.
 */
let logoN = 0;
export function heroLogo(width = 280): HTMLElement {
  const id = `rbl${++logoN}`;
  const el = h('div', { class: 'hero-logo anim' });
  el.style.width = `${width}px`;
  el.style.aspectRatio = `${LOGO_W} / ${LOGO_H}`;
  const src = (f: string) => `${import.meta.env.BASE_URL}logo/${f}`;
  const vb = `viewBox="0 0 ${LOGO_W} ${LOGO_H}"`;
  // Anneau (couronne pleine) percé d'une fente arrondie, en coordonnées centrées sur la roue.
  const P = (r: number, a: number) => `${(r * Math.cos((a * Math.PI) / 180)).toFixed(1)} ${(r * Math.sin((a * Math.PI) / 180)).toFixed(1)}`;
  const ring = (a0: number, a1: number) => {
    const r0 = 115.8, r1 = 162.5, rs = 137, hw = 7.5;
    const big = a1 - a0 > 180 ? 1 : 0;
    return `M${r1} 0A${r1} ${r1} 0 1 1 ${-r1} 0A${r1} ${r1} 0 1 1 ${r1} 0Z` +
      `M${r0} 0A${r0} ${r0} 0 1 1 ${-r0} 0A${r0} ${r0} 0 1 1 ${r0} 0Z` +
      `M${P(rs + hw, a0)}A${rs + hw} ${rs + hw} 0 ${big} 1 ${P(rs + hw, a1)}A${hw} ${hw} 0 0 1 ${P(rs - hw, a1)}` +
      `A${rs - hw} ${rs - hw} 0 ${big} 0 ${P(rs - hw, a0)}A${hw} ${hw} 0 0 1 ${P(rs + hw, a0)}Z`;
  };
  const grad = (gid: string, stops: [number, string][]) =>
    `<radialGradient id="${gid}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="165">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</radialGradient>`;
  const back = `<svg class="lg-back" ${vb}><defs>${grad(`${id}a`, [[0.7, '#ff9708'], [0.8, '#ff9c04'], [0.86, '#ffad03'], [0.91, '#ffc619'], [0.95, '#ffcb15'], [0.985, '#ffaf0b'], [1, '#ffa617']])}${grad(`${id}b`, [[0.7, '#ffa306'], [0.84, '#ffa809'], [0.92, '#ffbd12'], [0.97, '#ffd02a'], [1, '#ffb40f']])}</defs>
    <g transform="translate(${WHEELS[0][0]} ${WHEELS[0][1]})"><path class="lg-w" fill="url(#${id}a)" fill-rule="evenodd" d="${ring(219, 321)}"/></g>
    <g transform="translate(${WHEELS[1][0]} ${WHEELS[1][1]})"><path class="lg-w" fill="url(#${id}b)" fill-rule="evenodd" d="${ring(37, 147)}"/></g>
    <path class="lg-leg2" fill="#ff931b"/></svg>`;
  const front = `<svg class="lg-front" ${vb}><path class="lg-leg1" fill="#fff"/></svg>`;
  el.innerHTML = `<img class="lg-lines" alt="" src="${src('lignes.webp')}">${back}<img class="lg-base" alt="RiderBike" src="${src('base.webp')}">${front}`;
  const wheels = Array.from(el.querySelectorAll<SVGPathElement>('.lg-w'));
  const leg1 = el.querySelector<SVGPathElement>('.lg-leg1')!;
  const leg2 = el.querySelector<SVGPathElement>('.lg-leg2')!;
  // Jambe en lame : base fixe, pointe (le pied) sur le cercle du pédalier.
  const legPath = (L: { B: number[]; T: number[]; uv: number[] }, tx: number, ty: number) => {
    const [bx, by] = L.B;
    const e0x = L.T[0] - bx, e0y = L.T[1] - by;
    const l0 = Math.hypot(e0x, e0y);
    const n0x = -e0y / l0, n0y = e0x / l0;
    const ex = tx - bx, ey = ty - by;
    const l = Math.hypot(ex, ey);
    const nx = -ey / l, ny = ex / l;
    let d = '';
    for (let i = 0; i < L.uv.length; i += 2) {
      const u = L.uv[i], v = L.uv[i + 1];
      const k = Math.min(1, Math.max(0, u / 0.35));
      const w = k * k * (3 - 2 * k);
      let mx = n0x + (nx - n0x) * w, my = n0y + (ny - n0y) * w;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml;
      my /= ml;
      d += `${i ? 'L' : 'M'}${(bx + u * ex + v * mx).toFixed(1)} ${(by + u * ey + v * my).toFixed(1)}`;
    }
    return d + 'Z';
  };
  const [cx, cy, cr] = CRANK;
  const th0 = Math.atan2(LEG_WHITE.T[1] - cy, LEG_WHITE.T[0] - cx);
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now();
  let seen = false;
  const frame = (now: number) => {
    const t = (now - t0) / 1000;
    const th = th0 + (still ? 0 : t * ((Math.PI * 2) / 0.8));
    leg1.setAttribute('d', legPath(LEG_WHITE, cx + cr * Math.cos(th), cy + cr * Math.sin(th)));
    leg2.setAttribute('d', legPath(LEG_ORANGE, cx + cr * Math.cos(th + Math.PI), cy + cr * Math.sin(th + Math.PI)));
    const rot = still ? 0 : (t * 360) / 0.7;
    for (const w of wheels) w.setAttribute('transform', `rotate(${rot.toFixed(1)})`);
    if (el.isConnected) seen = true;
    else if (seen) return;
    if (!still || !seen) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  frame(t0);
  return el;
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

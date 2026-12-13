// RiderBike — page d'association au lancement (idée Rouvy, rien de repris) : après le logo,
// on connecte les capteurs, puis « Continuer » ouvre l'appli ; « Continuer sans capteurs » aussi.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BleLink } from '../ble/link';
import { heroLogo } from './brand';
import { h } from './dom';

// Icônes au trait, dessinées pour RiderBike (couleur du thème via currentColor).
const SVG = (body: string) => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON: Record<string, string> = {
  // Vélo sur home trainer (roue arrière dans le support).
  'Home trainer': SVG('<circle cx="8" cy="19" r="5"/><circle cx="24" cy="19" r="5"/><path d="M8 19l5-9h7l4 9M13 10l3 9h-8M18 7h4"/><path d="M4 28h9M8 24v4" opacity=".6"/>'),
  // Cœur et tracé du pouls.
  Cardio: SVG('<path d="M16 27S4 19.5 4 11.5A6 6 0 0 1 16 9a6 6 0 0 1 12 2.5C28 19.5 16 27 16 27z"/><path d="M8 16h4l2-3 3 6 2-3h5" stroke-width="1.6"/>'),
  // Pédalier : plateau, manivelle et flèche de rotation.
  Cadence: SVG('<circle cx="16" cy="16" r="5"/><path d="M16 16l6 7M20.5 25h4"/><path d="M27 12A12 12 0 0 0 7 8.5M5 20a12 12 0 0 0 3.5 4.7" /><path d="M7 4.5v4h4"/>'),
  // Boîtier de commande au guidon (deux boutons + et −).
  Télécommande: SVG('<rect x="6" y="9" width="20" height="14" rx="7"/><path d="M12 13v6M9 16h6M18 16h5"/><path d="M2 16h4M26 16h4" opacity=".6"/>'),
};

function stateText(l: BleLink): string {
  switch (l.state) {
    case 'connected':
      return `Connecté${l.deviceName ? ` · ${l.deviceName}` : ''}`;
    case 'searching':
      return 'Recherche…';
    case 'connecting':
      return 'Connexion…';
    case 'lost':
      return 'Connexion perdue';
    default:
      return l.note || 'Non connecté';
  }
}

function icon(svg: string | undefined): HTMLElement {
  const el = h('div', { class: 'pr-icon' });
  el.innerHTML = svg ?? '';
  return el;
}

export function pairingScreen(links: BleLink[], reconnectAll: () => void, done: () => void): HTMLElement {
  const tiles = links.map((l) => {
    const status = h('span', { class: 'pr-state' });
    const btn = h('button', { class: 'btn', onclick: () => void l.choose().catch(() => undefined) });
    const dot = h('span', { class: 'dot' });
    const tile = h('div', { class: 'pr-tile' }, icon(ICON[l.name]), h('div', { class: 'pr-txt' }, h('b', {}, l.name), h('div', { class: 'pr-line' }, dot, status)), btn);
    const update = () => {
      status.textContent = stateText(l);
      dot.className = `dot ${l.state}`;
      tile.classList.toggle('ok', l.state === 'connected');
      btn.textContent = l.state === 'connected' ? 'Changer' : 'Connecter';
      (btn as HTMLButtonElement).disabled = l.state === 'searching' || l.state === 'connecting';
    };
    update();
    return { tile, update, off: l.onChange(update) };
  });
  const go = h('button', { class: 'btn big pr-go' }, 'Continuer →');
  const ready = () => go.classList.toggle('ready', links[0]?.state === 'connected');
  const offs = links.map((l) => l.onChange(ready));
  ready();
  const el = h(
    'div',
    { class: 'pairing' },
    h(
      'div',
      { class: 'pr-in' },
      heroLogo(Math.min(240, Math.round(window.innerWidth * 0.5))),
      h('h2', {}, 'Connectez vos capteurs'),
      h('p', { class: 'hint' }, 'Home trainer d’abord, puis cardio, cadence et télécommande si vous les utilisez.'),
      h('div', { class: 'pr-grid' }, ...tiles.map((t) => t.tile)),
      h('button', { class: 'btn ghost', onclick: () => reconnectAll() }, '↻ Reconnecter les capteurs mémorisés'),
      h('div', { class: 'pr-actions' }, go, h('button', { class: 'btn ghost', onclick: () => close() }, 'Continuer sans capteurs')),
    ),
  );
  const close = () => {
    for (const t of tiles) t.off();
    for (const o of offs) o();
    el.classList.add('out');
    setTimeout(() => el.remove(), 400);
    done();
  };
  go.addEventListener('click', close);
  return el;
}

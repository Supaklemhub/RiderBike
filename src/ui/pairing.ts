// RiderBike — page d'association au lancement (idée Rouvy, rien de repris) : après le logo,
// on connecte les capteurs, puis « Continuer » ouvre l'appli ; « Continuer sans capteurs » aussi.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BleLink } from '../ble/link';
import { heroLogo } from './brand';
import { h } from './dom';

const ICON: Record<string, string> = { 'Home trainer': '🚲', Cardio: '❤️', Cadence: '🔄', Télécommande: '🎮' };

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

export function pairingScreen(links: BleLink[], reconnectAll: () => void, done: () => void): HTMLElement {
  const tiles = links.map((l) => {
    const status = h('span', { class: 'pr-state' });
    const btn = h('button', { class: 'btn', onclick: () => void l.choose().catch(() => undefined) });
    const dot = h('span', { class: 'dot' });
    const tile = h('div', { class: 'pr-tile' }, h('div', { class: 'pr-icon' }, ICON[l.name] ?? '•'), h('div', { class: 'pr-txt' }, h('b', {}, l.name), h('div', { class: 'pr-line' }, dot, status)), btn);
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

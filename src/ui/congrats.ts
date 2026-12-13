// RiderBike — page « Bravo » à la fin d'une sortie : chiffres du jour et envoi vers Intervals.icu
// (Oui par défaut, validé tout seul après le décompte). RiderBike Control affiche la même page
// et peut répondre à la place de l'iPad (boutons 0x41 / 0x42).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { formatDuration } from '../app/session';
import { photoStrip } from './ride-detail';
import type { RideStats } from '../app/fit';
import type { RideRecord } from '../app/ride';
import { h } from './dom';

export type SendStatus = 'question' | 'envoi' | 'envoyee' | 'echec' | 'non' | 'sans-cle';

/** Secondes avant l'envoi automatique (Oui par défaut). */
export const AUTO_SEND_S = 15;

export interface Congrats {
  rec: RideRecord;
  stats: RideStats;
  status: SendStatus;
  /** Secondes restantes avant l'envoi automatique. */
  left: number;
  message: string;
  answer(yes: boolean): void;
  close(): void;
}

let current: Congrats | null = null;
export function congrats(): Congrats | null {
  return current;
}

const fmt1 = (x: number) => x.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function showCongrats(rec: RideRecord, stats: RideStats, canSend: boolean, send: (rec: RideRecord) => Promise<void>, onClose: () => void, extra: HTMLElement | null = null): Congrats {
  current?.close();
  const tile = (label: string, value: string, unit = '') =>
    h('div', { class: 'cg-tile' }, h('div', { class: 'cg-v' }, value, h('small', {}, unit)), h('div', { class: 'cg-l' }, label));
  const yes = h('button', { class: 'btn cg-yes' }, 'Oui, enregistrer');
  const no = h('button', { class: 'btn ghost' }, 'Non');
  const closeBtn = h('button', { class: 'btn ghost' }, 'Fermer');
  const status = h('p', { class: 'cg-status' });
  const ask = h('div', { class: 'cg-ask' }, h('div', { class: 'ask-q' }, 'Enregistrer la sortie sur Intervals.icu ?'), h('div', { class: 'row cg-btns' }, yes, no));
  const lines = [
    tile('Durée', formatDuration(stats.durationS)),
    tile('Distance', fmt1(stats.distanceM / 1000), ' km'),
    tile('Puissance moy.', String(stats.avgPower), ' W'),
    tile('Puissance norm.', String(stats.normalizedPower), ' W'),
    tile('Dénivelé', String(stats.ascentM), ' m'),
    tile('Dépense', String(stats.kJ), ' kJ'),
    tile('Charge', stats.tss !== undefined ? String(stats.tss) : '—', ' TSS'),
    tile('FC moyenne', stats.avgHr ? String(stats.avgHr) : '—', ' bpm'),
  ];
  const back = h(
    'div',
    { class: 'modal-back cg-back' },
    h(
      'div',
      { class: 'modal card hero cg' },
      h('div', { class: 'cg-trophy' }, '🏆'),
      h('h1', {}, 'Bravo !'),
      h('p', { class: 'hint' }, `${rec.name}${rec.courseName && rec.courseName !== rec.name ? ` · ${rec.courseName}` : ''}`),
      h('div', { class: 'cg-grid' }, ...lines),
      extra,
      rec.photos?.length ? photoStrip(rec.photos) : null,
      ask,
      status,
      closeBtn,
    ),
  );
  let timer = 0;
  const c: Congrats = {
    rec,
    stats,
    status: canSend ? 'question' : 'sans-cle',
    left: AUTO_SEND_S,
    message: '',
    answer(y) {
      if (c.status !== 'question' && c.status !== 'echec') return;
      window.clearInterval(timer);
      if (!y) {
        c.status = 'non';
        c.message = 'Non enregistrée sur Intervals.icu (possible plus tard depuis Mes sorties).';
        paint();
        return;
      }
      c.status = 'envoi';
      c.message = 'Envoi vers Intervals.icu…';
      paint();
      send(rec).then(
        () => { c.status = 'envoyee'; c.message = '✓ Enregistrée sur Intervals.icu'; paint(); },
        (e) => { c.status = 'echec'; c.message = `Envoi impossible : ${(e as Error).message}`; paint(); },
      );
    },
    close() {
      // Fermer sans répondre = Oui (réponse par défaut) : l'envoi continue en arrière-plan.
      if (c.status === 'question') c.answer(true);
      window.clearInterval(timer);
      back.remove();
      if (current === c) current = null;
      onClose();
    },
  };
  const paint = () => {
    ask.style.display = c.status === 'question' || c.status === 'echec' ? '' : 'none';
    yes.textContent = c.status === 'echec' ? 'Réessayer' : `Oui, enregistrer (${c.left} s)`;
    status.textContent = c.status === 'sans-cle' ? 'Clé Intervals.icu absente (Réglages) : sortie gardée sur cet appareil.' : c.message;
    status.classList.toggle('warn-text', c.status === 'echec');
  };
  yes.addEventListener('click', () => c.answer(true));
  no.addEventListener('click', () => c.answer(false));
  closeBtn.addEventListener('click', () => c.close());
  if (c.status === 'question') {
    timer = window.setInterval(() => {
      c.left--;
      if (c.left <= 0) c.answer(true);
      else paint();
    }, 1000);
  }
  paint();
  document.body.append(back);
  current = c;
  return c;
}

// RiderBike — Balade libre (0.9.0) : suivi du cycliste sur le réseau, flèches de carrefour, choix au
// guidon (ou au doigt) et préparation du tronçon suivant. Le relais d'un monde 3D à l'autre est fait
// par world-view (`rebuild`).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { branches, extendPlan, pickBranch, type Branch, type DirEdge } from '../app/roam';
import { log } from '../ble/log';
import { legCourse, type Leg, type Zone } from '../scene/zone';
import { h } from './dom';

/** Tronçon préparé devant le cycliste (m). */
const AHEAD = 2400;
/** Gardé derrière lui (m) : le décor ne disparaît pas dans son dos au relais. */
const BEHIND = 250;
/** Flèches montrées à moins de SHOW m du carrefour ; choix validé à LOCK m. */
const SHOW = 230;
const LOCK = 120;
/** Nouveau tronçon quand il reste moins de REFILL m devant. */
const REFILL = 1100;

const same = (a: DirEdge | undefined, b: DirEdge | undefined) => !!a && !!b && a.e === b.e && a.fwd === b.fwd;

/**
 * Résultat du relais : fait, ou refusé (cycliste déjà ailleurs, monde fermé). `at` : position attendue
 * sur le nouveau tronçon d'après la position `d` sur l'ancien au moment du relais (demi-tour), sinon
 * déduite de `from`.
 */
export type Rebuild = (next: Leg, from: number, at?: (d: number) => number) => Promise<boolean>;

/** Arête parcourue dans l'autre sens. */
const back = (d: DirEdge): DirEdge => ({ e: d.e, fwd: !d.fwd });

export class Roam {
  plan: DirEdge[];
  /** Indice dans `plan` de la première arête du tronçon affiché. */
  from = 0;
  leg: Leg;
  private busy = false;
  private dirty = false;
  private lock: Branch | null = null;
  private manual: Branch | null = null;
  private lockFor = -1;
  private bs: Branch[] = [];
  private bsFor = -1;
  private noteUntil = 0;
  private note = '';
  /** Demi-tour demandé (traité au prochain `tick`, après un relais en cours). */
  private wantU = false;
  /** Appelé à la demande de demi-tour (ralentir le cycliste). */
  onUturn: (() => void) | null = null;
  readonly el = h('div', { class: 'w-turn' });
  private shownKey = '';

  constructor(readonly zone: Zone, start: DirEdge) {
    this.plan = extendPlan(zone.net, [start], 0, AHEAD);
    this.leg = legCourse(zone, this.plan);
    this.el.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = (e.target as Element).closest('[data-i]');
      if (!t || this.lock) return;
      this.manual = this.bs[Number(t.getAttribute('data-i'))] ?? null;
      this.shownKey = '';
    });
  }

  /** Indice (dans `plan`) de l'arête où se trouve le cycliste, à la distance d du tronçon. */
  edgeAt(d: number): number {
    const e = this.leg.ends;
    let i = 0;
    while (i < e.length - 1 && e[i] <= d) i++;
    return this.from + i;
  }

  /** Début (distance sur le tronçon) de l'arête `gi`. */
  edgeStart(gi: number): number {
    const li = gi - this.from;
    return li > 0 ? this.leg.ends[li - 1] : 0;
  }

  /** Appelé 4 fois par seconde. */
  tick(d: number, steer: number | null, rebuild: Rebuild): void {
    const net = this.zone.net;
    const gi = this.edgeAt(d);
    if (this.wantU && !this.busy) {
      this.wantU = false;
      void this.uturn(gi, rebuild);
    }
    const li = gi - this.from;
    const dist = this.leg.ends[li] - d;
    if (this.bsFor !== gi) {
      this.bsFor = gi;
      this.bs = branches(net, this.plan[gi]);
    }
    if (this.lockFor !== gi) {
      this.lock = null;
      this.manual = null;
    }
    const len = net.edges[this.plan[gi].e].len;
    const lockAt = Math.min(LOCK, 0.6 * len + 8);
    const show = dist < SHOW && (this.bs.length > 1 || this.bs[0]?.angle === 180);
    if (show && !this.lock && dist < lockAt) {
      this.lock = this.manual ?? pickBranch(this.bs, steer);
      this.lockFor = gi;
      if (!same(this.lock.d, this.plan[gi + 1])) {
        this.plan = extendPlan(net, [...this.plan.slice(0, gi + 1), this.lock.d], gi, AHEAD);
        this.dirty = true;
        log(`Balade : ${this.lock.angle > 25 ? 'à droite' : this.lock.angle < -25 ? 'à gauche' : 'tout droit'} au prochain carrefour`);
      }
    }
    if (!this.busy && (this.dirty || this.leg.course.length - d < REFILL)) void this.refill(gi, d, rebuild);
    this.draw(show ? dist : -1, steer);
  }

  private async refill(gi: number, d: number, rebuild: Rebuild): Promise<void> {
    this.busy = true;
    const net = this.zone.net;
    let from = gi;
    let behind = d - this.edgeStart(gi);
    while (from > 0 && behind < BEHIND) {
      from--;
      behind += net.edges[this.plan[from].e].len;
    }
    this.plan = extendPlan(net, this.plan, gi, AHEAD);
    const dirs = this.plan.slice(from);
    const wasDirty = this.dirty;
    this.dirty = false;
    let ok = false;
    try {
      const next = legCourse(this.zone, dirs);
      ok = await rebuild(next, from);
      if (ok) {
        this.leg = next;
        this.from = from;
        this.bsFor = -1;
      }
    } catch (e) {
      log(`Balade : tronçon suivant impossible (${(e as Error).message})`);
    }
    if (!ok) {
      // Le cycliste a dépassé le carrefour avant la fin de la préparation : il reste sur sa route.
      this.plan = [...this.plan.slice(0, this.from), ...this.leg.dirs];
      if (wasDirty) {
        this.note = 'Trop tard pour tourner : on continue tout droit';
        this.noteUntil = performance.now() + 4000;
        log('Balade : choix trop tardif, tronçon gardé');
      }
    }
    this.busy = false;
  }

  /** Demande un demi-tour sur place. */
  requestUturn(): void {
    if (!this.wantU && !this.busy) this.onUturn?.();
    this.wantU = true;
  }

  /**
   * Demi-tour : nouveau tronçon = arête suivante (si déjà dans le tronçon, pour garder le décor
   * derrière) et arête courante à l'envers, puis tout droit.
   */
  private async uturn(gi: number, rebuild: Rebuild): Promise<void> {
    this.busy = true;
    const net = this.zone.net;
    const start = this.edgeStart(gi);
    const ahead = this.plan[gi + 1];
    const head = ahead && gi + 1 < this.from + this.leg.dirs.length ? [back(ahead)] : [];
    const plan = extendPlan(net, [...head, back(this.plan[gi])], head.length, AHEAD);
    let ok = false;
    try {
      const next = legCourse(this.zone, plan);
      // Le cycliste continue d'avancer pendant la construction : position recalculée au relais.
      ok = await rebuild(next, 0, (now) => next.ends[head.length] - (now - start));
      if (ok) {
        this.plan = plan;
        this.leg = next;
        this.from = 0;
        this.bsFor = -1;
        this.lockFor = -1;
        this.lock = null;
        this.manual = null;
        this.dirty = false;
        this.note = 'Demi-tour';
        this.noteUntil = performance.now() + 3000;
        log('Balade : demi-tour');
      }
    } catch (e) {
      log(`Balade : demi-tour impossible (${(e as Error).message})`);
    }
    if (!ok) {
      this.note = 'Demi-tour impossible ici';
      this.noteUntil = performance.now() + 3000;
    }
    this.busy = false;
  }

  /** Demi-tour en préparation ou relais en cours. */
  get pending(): boolean {
    return this.wantU || this.busy;
  }

  /** Flèches du prochain carrefour (dist < 0 : rien à montrer). */
  private draw(dist: number, steer: number | null): void {
    const note = performance.now() < this.noteUntil ? this.note : '';
    const pick = dist >= 0 ? (this.lock ?? this.manual ?? pickBranch(this.bs, steer)) : null;
    const key = dist < 0 ? `n|${note}` : `${this.bsFor}|${Math.round(dist / 10)}|${pick && this.bs.indexOf(pick)}|${!!this.lock}|${note}|${steer === null}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    if (dist < 0) {
      this.el.className = note ? 'w-turn show' : 'w-turn';
      this.el.replaceChildren(note ? h('div', { class: 'wt-note' }, note) : '');
      return;
    }
    const arrows = this.bs
      .map((b, i) => {
        const a = Math.max(-160, Math.min(160, b.angle));
        const on = b === pick;
        const cls = `${on ? 'on' : ''} ${b.kind ? 'path' : ''}`;
        return `<g data-i="${i}" class="${cls}" transform="rotate(${a.toFixed(0)} 60 66)"><path d="M60 66 V20" /><path class="head" d="M48 30 L60 14 L72 30" /><rect x="44" y="6" width="32" height="64" fill="transparent" stroke="none"/></g>`;
      })
      .join('');
    this.el.className = `w-turn show${this.lock ? ' locked' : ''}`;
    this.el.innerHTML =
      `<svg viewBox="0 0 120 92" width="132" height="101"><circle cx="60" cy="66" r="6" />${arrows}</svg>` +
      `<div class="wt-d">${this.lock ? 'Choix validé' : 'Carrefour'} · ${Math.max(0, Math.round(dist / 10) * 10)} m</div>` +
      (this.lock ? '' : `<div class="wt-h">${steer === null ? 'Touchez une flèche' : 'Tournez le guidon'}</div>`) +
      (note ? `<div class="wt-note">${note}</div>` : '');
  }
}

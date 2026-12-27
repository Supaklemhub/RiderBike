// RiderBike — coach vocal (0.7.7) : cadence, encouragements, motivation, bilan des efforts.
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Logique pure (aucun accès au navigateur) : `Coach.step` reçoit l'état de la sortie une fois par
// seconde et rend au plus une phrase à dire. Règles :
// - cadence trop basse (plus lourd en côte) ou trop haute pendant 20 s → conseil, puis compliment
//   quand elle redevient bonne ;
// - effort de séance : un encouragement à mi-bloc, une relance si la puissance décroche ;
// - fin d'un effort (`endBlock`) : félicitations s'il est tenu (≥ 95 % de la cible), « presque »,
//   ou soutien sans reproche ; bilan de séance (`summary`) ;
// - sortie libre : sommet dans 1 km / 300 m / atteint, paliers de 5 km ;
// - boire (0.13.6, `hydration.ts`) : quand boire, après quel effort, glucides et sels sur une longue sortie ;
// - jamais plus d'une phrase toutes les 25 s ; chaque type de conseil a sa propre attente.

import { Hydration } from './hydration';

export interface CoachBlock {
  index: number;
  /** Effort (cible ≥ 85 % FTP, hors récupération) : encouragé et évalué. */
  effort: boolean;
  durationS: number;
  inStep: number;
  remaining: number;
  /** Puissance visée (W). */
  target: number;
}

export interface CoachInput {
  /** Secondes écoulées (horloge de la sortie). */
  t: number;
  moving: boolean;
  /** Puissance moyenne 3 s (W), cadence (tr/min), pente (%). */
  power: number;
  cadence: number;
  grade: number;
  ftp: number;
  distanceM: number;
  /** Distance au sommet de la côte en cours (m), sinon null. */
  toTop: number | null;
  block: CoachBlock | null;
  /** Cadence et vitesse conseillées pour la pente du moment. */
  advice?: { cad: number; kmh: number } | null;
  /** Conseils pour boire (défaut : oui). */
  hydrate?: boolean;
}

export type CoachKind = 'cadence' | 'encourage' | 'motivation' | 'bravo' | 'soutien' | 'boire';

export interface CoachLine {
  kind: CoachKind;
  text: string;
}

const GAP_S = 25;

export const LINES = {
  lowFlat: (c: number) => `Cadence à ${c}. Allégez d'une dent et visez 85 à 95 tours.`,
  lowClimb: (c: number) => `Ça monte : ${c} tours, c'est lourd. Passez plus petit et tournez vers 75.`,
  high: (c: number) => `Cadence à ${c} : vous pouvez durcir d'une dent.`,
  goodCadence: ['Voilà, belle cadence.', 'Bien, la cadence est revenue.', 'Parfait, gardez ce rythme de jambes.'],
  midEffort: [
    "Tenez bon, vous êtes à la moitié de l'effort.",
    'Respirez, relâchez les épaules, gardez la cadence.',
    "C'est dans ces moments-là qu'on progresse.",
    'Régulier, vous êtes dans le bon rythme.',
  ],
  drop: (rest: string) => `Accrochez-vous, encore ${rest}. Montez un peu la cadence.`,
  bravo: ['Bien joué, effort tenu.', 'Parfait, objectif atteint.', "Bravo, c'est validé.", 'Excellent, pile dans la cible.'],
  almost: (pct: number) => `Presque : ${pct} % de la cible. Le prochain sera le bon.`,
  missed: [
    "Celui-là était dur, ce n'est pas grave. Récupérez bien et on repart.",
    "Pas tenu cette fois, et ce n'est pas un échec : c'est de l'entraînement. On récupère.",
    'Effort difficile. Respirez, relâchez, vous repartirez plus frais.',
  ],
  top1k: 'Sommet dans un kilomètre. Accrochez-vous !',
  top300: "Plus que trois cents mètres, tout donner jusqu'en haut !",
  summit: ['Sommet ! Bravo. Profitez de la descente pour récupérer.', 'Vous êtes en haut, bravo ! Récupérez dans la descente.'],
  climbStart: (g: number, cad: number, kmh: number) => `Ça monte à ${g} pour cent. Passez une vitesse plus facile, visez ${cad} tours, environ ${kmh} kilomètres heure.`,
  km: (n: number) => `${n} kilomètres au compteur. Continuez comme ça.`,
};

function spoken(sec: number): string {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s} secondes`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m} minute${m > 1 ? 's' : ''} ${r}` : `${m} minute${m > 1 ? 's' : ''}`;
}

export class Coach {
  private lastSaid = -Infinity;
  private lastKind: Partial<Record<string, number>> = {};
  private lowS = 0;
  private highS = 0;
  private goodS = 0;
  private advised = false;
  private blockIndex = -1;
  private blockSum = 0;
  private blockN = 0;
  private midSaid = false;
  private dropSaid = false;
  private dropS = 0;
  private lastBlock: CoachBlock | null = null;
  private wasClimbing = false;
  private steepS = 0;
  private flatS = 30;
  private prevTop: number | null = null;
  private kmDone = 0;
  /** Conseils pour boire. */
  readonly hydration: Hydration;
  private pending: (CoachLine & { until: number }) | null = null;
  /** Efforts évalués et efforts tenus (bilan de séance). */
  efforts = 0;
  held = 0;

  constructor(private rng: () => number = Math.random) {
    this.hydration = new Hydration(rng);
  }

  private pick(list: string[]): string {
    return list[Math.floor(this.rng() * list.length) % list.length];
  }

  private ready(t: number, key: string, cooldown: number): boolean {
    return t - this.lastSaid >= GAP_S && t - (this.lastKind[key] ?? -Infinity) >= cooldown;
  }

  private emit(t: number, key: string, kind: CoachKind, text: string): CoachLine {
    this.lastSaid = t;
    this.lastKind[key] = t;
    return { kind, text };
  }

  /** Une seconde de sortie : au plus une phrase. */
  step(i: CoachInput): CoachLine | null {
    const b = i.block;
    // Suivi du bloc (moyenne après les 8 premières secondes, le temps que le home trainer suive).
    if (b && b.index !== this.blockIndex) {
      this.blockIndex = b.index;
      this.blockSum = 0;
      this.blockN = 0;
      this.midSaid = false;
      this.dropSaid = false;
      this.dropS = 0;
    }
    if (b && i.moving && b.inStep >= 8) {
      this.blockSum += i.power;
      this.blockN++;
    }
    this.lastBlock = b;
    // Événement ponctuel en attente (sommet, palier) : gardé 15 s si quelqu'un parle déjà.
    if (this.pending && i.t > this.pending.until) this.pending = null;
    const drink =
      i.hydrate === false
        ? null
        : this.hydration.peek({ t: i.t, moving: i.moving, power: i.power, ftp: i.ftp, effort: !!(b && b.effort), toTop: i.toTop });
    if (!i.moving) return null;

    const line = this.rules(i);
    if (line) return line;
    // Boire : après les conseils urgents, avant les annonces ponctuelles ; 12 s après une autre phrase.
    if (drink && !this.pending && i.t - this.lastSaid >= 12) {
      this.hydration.said(i.t);
      return this.emit(i.t, 'boire', 'boire', drink.text);
    }
    if (this.pending && i.t - this.lastSaid >= 8) {
      const p = this.pending;
      this.pending = null;
      return this.emit(i.t, p.kind + p.text, p.kind, p.text);
    }
    return null;
  }

  private rules(i: CoachInput): CoachLine | null {
    const b = i.block;
    const c = Math.round(i.cadence);
    const pedaling = i.cadence > 20 && i.power > i.ftp * 0.35;

    // Côte : sommet proche, sommet atteint (prioritaire sur l'attente globale, pas sur 8 s).
    if (i.toTop !== null) {
      const prev = this.prevTop;
      if (prev !== null && prev > 1000 && i.toTop <= 1000) this.queue(i.t, 'motivation', LINES.top1k);
      if (prev !== null && prev > 300 && i.toTop <= 300) this.queue(i.t, 'motivation', LINES.top300);
      this.wasClimbing = this.wasClimbing || i.toTop < 150;
    } else if (this.wasClimbing) {
      this.wasClimbing = false;
      this.queue(i.t, 'bravo', this.pick(LINES.summit));
    }
    this.prevTop = i.toTop;

    // Début d'une côte (8 s à 5 % ou plus, après 20 s plus doux) : cadence et vitesse à viser.
    if (i.grade >= 5) this.steepS++;
    else {
      this.steepS = 0;
      this.flatS = i.grade < 3 ? this.flatS + 1 : this.flatS;
    }
    if (this.steepS >= 8 && this.flatS >= 20 && i.advice && this.ready(i.t, 'climb', 180)) {
      this.flatS = 0;
      return this.emit(i.t, 'climb', 'cadence', LINES.climbStart(Math.round(i.grade), i.advice.cad, i.advice.kmh));
    }

    // Cadence.
    const lowThr = i.grade >= 5 ? 62 : 72;
    this.lowS = pedaling && i.cadence < lowThr ? this.lowS + 1 : 0;
    this.highS = pedaling && i.cadence > 115 && i.power < i.ftp * 1.2 ? this.highS + 1 : 0;
    this.goodS = i.cadence >= 78 && i.cadence <= 102 ? this.goodS + 1 : 0;
    if (this.lowS >= 20 && this.ready(i.t, 'cad', 240)) {
      this.lowS = 0;
      this.advised = true;
      return this.emit(i.t, 'cad', 'cadence', i.grade >= 5 ? LINES.lowClimb(c) : LINES.lowFlat(c));
    }
    if (this.highS >= 20 && this.ready(i.t, 'cad', 300)) {
      this.highS = 0;
      this.advised = true;
      return this.emit(i.t, 'cad', 'cadence', LINES.high(c));
    }
    if (this.advised && this.goodS >= 30 && this.ready(i.t, 'good', 0)) {
      this.advised = false;
      return this.emit(i.t, 'good', 'encourage', this.pick(LINES.goodCadence));
    }

    // Effort de séance.
    if (b && b.effort && b.target > 0) {
      const lowP = i.power < b.target * 0.88;
      this.dropS = b.inStep >= 15 && lowP ? this.dropS + 1 : 0;
      if (!this.dropSaid && this.dropS >= 10 && b.remaining > 12 && this.ready(i.t, 'drop', 0)) {
        this.dropSaid = true;
        return this.emit(i.t, 'drop', 'encourage', LINES.drop(spoken(b.remaining)));
      }
      if (!this.midSaid && b.durationS >= 45 && b.inStep >= Math.max(20, b.durationS / 2) && b.remaining > 20 && this.ready(i.t, 'mid', 0)) {
        this.midSaid = true;
        return this.emit(i.t, 'mid', 'encourage', this.pick(LINES.midEffort));
      }
    }

    // Sortie libre (ou bloc libre) : paliers et boire.
    if (!b || !b.effort) {
      const km = Math.floor(i.distanceM / 5000) * 5;
      if (km > this.kmDone) {
        this.kmDone = km;
        if (this.ready(i.t, 'km', 0)) return this.emit(i.t, 'km', 'motivation', LINES.km(km));
      }
    }
    return null;
  }

  private queue(t: number, kind: CoachKind, text: string): void {
    this.pending = { kind, text, until: t + 15 };
  }

  /**
   * Fin du bloc en cours (appelé au changement de bloc, avant l'annonce du suivant) : phrase de
   * bilan si c'était un effort d'au moins 30 s, sinon null.
   */
  endBlock(t: number): CoachLine | null {
    const b = this.lastBlock;
    if (!b || !b.effort || b.durationS < 30 || this.blockN < 10 || b.target <= 0) return null;
    const ratio = this.blockSum / this.blockN / b.target;
    this.efforts++;
    this.lastSaid = t;
    if (b.durationS >= 60) this.hydration.eased(t);
    this.blockIndex = -1;
    if (ratio >= 0.95) {
      this.held++;
      return { kind: 'bravo', text: this.pick(LINES.bravo) };
    }
    if (ratio >= 0.88) return { kind: 'soutien', text: LINES.almost(Math.round(ratio * 100)) };
    return { kind: 'soutien', text: this.pick(LINES.missed) };
  }

  /** Bilan de fin de séance. */
  summary(): string {
    const n = this.efforts;
    const k = this.held;
    if (!n) return 'Séance terminée. Bravo !';
    if (k === n) return `Séance réussie : ${n === 1 ? "l'effort est tenu" : `les ${n} efforts sont tenus`}. Bravo, excellent travail !`;
    if (k / n >= 0.6) return `Séance terminée : ${k} efforts tenus sur ${n}. Du bon travail, la régularité viendra.`;
    return `Séance terminée : ${k} sur ${n}. Ce n'est pas un échec, c'est de l'entraînement. Récupérez bien, la prochaine sera meilleure.`;
  }
}

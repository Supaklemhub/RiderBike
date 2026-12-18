// RiderBike — conseils pour boire pendant la sortie (0.13.6), dits par le coach vocal.
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Logique pure (aucun accès au navigateur). Repères généraux, pas un avis médical :
// - boire peu et souvent : 2 à 3 gorgées (≈ 100–150 ml) toutes les 10 à 15 min, soit 0,4 à 0,8 l/h
//   (ACSM, « Exercise and fluid replacement », 2007) ; plus souvent quand l'effort est soutenu ;
//   sur home trainer, sans vent relatif, on transpire davantage ;
// - au-delà d'une heure : 30 à 60 g de glucides par heure (ACSM / AND / DC, « Nutrition and
//   athletic performance », 2016) ; sur une longue sortie, du sodium (boisson isotonique).
// Règles :
// - premier rappel à 10 min, puis tous les 15 min (12 si l'effort moyen dépasse 75 % FTP, 10 au-delà
//   de 90 %) ;
// - jamais au milieu d'un effort (bloc d'effort, puissance > 95 % FTP, 400 derniers mètres d'une
//   côte) : le rappel attend ; s'il a 5 min de retard, « dès que vous pouvez » (sauf > 110 % FTP) ;
// - juste après un effort (fin de bloc, côte franchie, 2 min au-dessus de 90 % FTP), si le dernier
//   rappel date de plus de 6 min : « bon moment pour boire » ;
// - après 60 et 90 min, le rappel ajoute glucides puis sels minéraux (une fois chacun).

export interface HydraInput {
  /** Secondes écoulées. */
  t: number;
  moving: boolean;
  /** Puissance moyenne 3 s (W) et FTP (W). */
  power: number;
  ftp: number;
  /** Dans un bloc d'effort de séance. */
  effort: boolean;
  /** Distance au sommet de la côte en cours (m), sinon null. */
  toTop: number | null;
}

export type HydraWhy = 'debut' | 'regulier' | 'retard' | 'apres';

export interface HydraCue {
  why: HydraWhy;
  text: string;
  /** Conseil ajouté au rappel. */
  extra?: 'carbs' | 'salts';
}

export const FIRST_S = 600;
export const LATE_S = 300;
export const AFTER_MIN_S = 360;
/** Fenêtre pendant laquelle un effort qui vient de finir est « le bon moment ». */
const EASE_WINDOW_S = 45;

export const DRINK = {
  start: 'Bidon à portée de main ? Je vous dirai quand boire : quelques gorgées toutes les dix à quinze minutes.',
  regular: [
    "C'est le moment de boire : deux ou trois gorgées.",
    'Petite pause hydratation : deux ou trois gorgées.',
    'Pensez à boire, quelques gorgées suffisent.',
    'Une gorgée ou deux, sans attendre la soif.',
  ],
  hard: "L'effort est soutenu et on transpire beaucoup sur home trainer : buvez deux ou trois gorgées.",
  late: "Dès que vous pouvez, une petite gorgée : ça fait un moment que vous n'avez pas bu.",
  after: [
    'Effort terminé : bon moment pour boire deux gorgées.',
    "Profitez de la récup' pour boire un peu.",
    'Vous pouvez boire maintenant, deux ou trois gorgées.',
  ],
  summit: 'Profitez de la descente pour boire quelques gorgées.',
  carbs: 'Une heure de selle : en plus de l’eau, prenez des glucides, trente à soixante grammes par heure, en boisson énergétique ou en barre.',
  salts: 'Sortie longue : ajoutez des sels minéraux, une boisson isotonique ou une pastille d’électrolytes.',
};

export function intervalFor(level: number): number {
  return level >= 0.9 ? 600 : level >= 0.75 ? 720 : 900;
}

export class Hydration {
  /** Dernier rappel (s) ; 0 au départ (le premier tombe à `FIRST_S`). */
  lastCue = 0;
  /** Effort moyen lissé (part de FTP, constante de 5 min). */
  level = 0;
  private hardS = 0;
  private easedAt = -Infinity;
  private easedSummit = false;
  private startSaid = false;
  private carbsSaid = false;
  private saltsSaid = false;
  private prevTop: number | null = null;

  constructor(private rng: () => number = Math.random) {}

  private pick(list: string[]): string {
    return list[Math.floor(this.rng() * list.length) % list.length];
  }

  /** Un effort vient de finir (fin de bloc de séance d'au moins une minute). */
  eased(t: number): void {
    this.easedAt = t;
    this.easedSummit = false;
  }

  /** Effort en cours : ne pas déranger. */
  private busy(i: HydraInput): boolean {
    return i.effort || i.power > i.ftp * 0.95 || (i.toTop !== null && i.toTop < 400);
  }

  private next: HydraCue | null = null;

  /**
   * Une seconde (à appeler une fois par seconde) : rappel à dire maintenant, ou null. Rien n'est
   * compté comme dit tant que le coach n'appelle pas `said` (il peut être en train de parler).
   */
  peek(i: HydraInput): HydraCue | null {
    this.next = this.candidate(i);
    return this.next;
  }

  /** Le coach vient de dire le rappel rendu par `peek`. */
  said(t: number): void {
    const c = this.next;
    this.next = null;
    if (!c) return;
    if (c.why === 'debut') {
      this.startSaid = true;
      return;
    }
    this.lastCue = t;
    this.easedAt = -Infinity;
    if (c.extra === 'carbs') this.carbsSaid = true;
    if (c.extra === 'salts') this.saltsSaid = true;
  }

  private candidate(i: HydraInput): HydraCue | null {
    const r = i.ftp > 0 ? i.power / i.ftp : 0;
    if (i.moving) this.level += (r - this.level) * (1 / 300);
    // Côte franchie.
    if (this.prevTop !== null && this.prevTop < 300 && i.toTop === null) {
      this.easedAt = i.t;
      this.easedSummit = true;
    }
    this.prevTop = i.toTop;
    // Effort libre soutenu puis relâché.
    if (r >= 0.9) this.hardS++;
    else if (r < 0.7) {
      if (this.hardS >= 120) {
        this.easedAt = i.t;
        this.easedSummit = false;
      }
      this.hardS = 0;
    }
    if (!i.moving) return null;

    if (!this.startSaid && i.t >= 90 && i.t < FIRST_S - 120 && !this.busy(i)) return { why: 'debut', text: DRINK.start };
    const since = i.t - this.lastCue;
    const due = i.t >= FIRST_S && since >= (this.lastCue === 0 ? 0 : intervalFor(this.level));
    if (i.t - this.easedAt <= EASE_WINDOW_S && since >= AFTER_MIN_S && !this.busy(i)) {
      return this.cue(i.t, 'apres', this.easedSummit ? DRINK.summit : this.pick(DRINK.after));
    }
    if (!due) return null;
    if (!this.busy(i)) return this.cue(i.t, 'regulier', this.level >= 0.75 ? DRINK.hard : this.pick(DRINK.regular));
    const late = since >= intervalFor(this.level) + LATE_S || (this.lastCue === 0 && i.t >= FIRST_S + LATE_S);
    if (late && r <= 1.1) return this.cue(i.t, 'retard', DRINK.late);
    return null;
  }

  /** Rappel ; sur une longue sortie, ajoute glucides (1 h) puis sels minéraux (1 h 30), une fois chacun. */
  private cue(t: number, why: HydraWhy, text: string): HydraCue {
    if (t >= 5400 && !this.saltsSaid && this.carbsSaid) return { why, text: `${text} ${DRINK.salts}`, extra: 'salts' };
    if (t >= 3600 && !this.carbsSaid) return { why, text: `${text} ${DRINK.carbs}`, extra: 'carbs' };
    return { why, text };
  }
}

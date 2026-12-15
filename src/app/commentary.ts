// RiderBike — commentateur de course (0.8.0) : phrases façon reportage télé, déclenchées par
// les faits de course (attaques, places gagnées, flamme rouge, sprint, arrivée…), avec des
// attentes pour ne pas parler sans arrêt. Pur et testé : tests/race.test.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { KIND_LABEL, ordinal, type PrimeKind, type RaceEvent, type RacerKind } from './race';

export type SpeakerKind = 'big' | 'user' | 'race' | 'info';
export interface SpeakerLine {
  kind: SpeakerKind;
  text: string;
  /** Phrase prioritaire : coupe ce qui se dit. */
  urgent: boolean;
}

export interface SpeakerInput {
  /** Horloge de course (s). */
  t: number;
  rank: number;
  field: number;
  /** Distance restante de l'utilisateur (m). */
  toGo: number;
  lap: number;
  laps: number;
  leaderName: string;
  /** Coureur juste devant / juste derrière et écarts (s). */
  ahead: { name: string; gapS: number } | null;
  behind: { name: string; gapS: number } | null;
  /** Écart de l'utilisateur au premier (s). */
  gapLeadS: number;
  leadGroup: number;
  /** Aspiration (0–1), puissance / FTP, réserve (0–1). */
  draft: number;
  effort: number;
  reserve: number;
  toTop: number | null;
  grade: number;
  events: RaceEvent[];
  names: (id: number) => { name: string; kind: RacerKind };
  courseName: string;
  finished: boolean;
  /** Prochaine ligne à points devant l'utilisateur (0.8.4) : type et distance (m). */
  prime?: { kind: PrimeKind; inM: number } | null;
  /** Lignes à points dans la course (index des événements `prime`). */
  primeKinds?: PrimeKind[];
  /** Maillots portés par l'utilisateur. */
  green?: boolean;
  kom?: boolean;
  /** Contre-la-montre (0.8.5) : pointages et reprises au lieu des places. */
  clm?: boolean;
  /** Porteurs des maillots (noms), pour annoncer qui les prend. */
  leaderGreen?: string;
  leaderKom?: string;
}

/** Phrases ; {n} nom, {r} rang en lettres, {k} profil, {s} secondes, {c} parcours, {x} nombre. */
export const SPEAKER = {
  start: ['Et c’est parti ! {x} coureurs s’élancent sur {c} !', 'Le départ est donné ! Que le meilleur gagne !', 'Top départ ! Le peloton s’ébranle, ça va frotter !'],
  gain: ['Vous remontez à la {r} place !', 'Quel coup de pédale ! Vous voilà {r} !', 'Vous passez {n}, {r} place maintenant !'],
  lose: ['{n} vous passe, accrochez-vous à sa roue !', 'Vous reculez à la {r} place, rien n’est perdu !', '{n} vous déborde, ne le laissez pas filer !'],
  lead: ['Vous prenez la tête de la course !', 'Incroyable, vous êtes en tête !', 'Vous voilà aux commandes de la course !'],
  leadLost: ['{n} reprend la tête de la course !', '{n} passe devant, à vous de réagir !'],
  attack: ['Attaque de {n} ! Le {k} met le feu à la course !', '{n} se dresse sur les pédales, ça attaque !', 'Banderille de {n} ! Qui va suivre ?'],
  attackClimb: ['Et ça attaque dans la côte ! {n} accélère !', '{n} place une attaque dans la pente, le {k} est en forme !'],
  crack: ['{n} est dans le dur, il coince !', 'Coup de bambou pour {n} !', '{n} paie ses efforts, il recule !'],
  userAttack: ['Quelle accélération ! Vous mettez tout le monde dans le rouge !', 'Vous attaquez ! Le peloton est surpris !', 'Ça, c’est une attaque ! Les jambes sont bonnes aujourd’hui !'],
  draft: ['Bien caché dans les roues, malin !', 'Vous économisez vos forces dans l’aspiration, c’est tactique !', 'Au chaud dans le paquet, vous gardez des cartouches.'],
  chase: ['{n} n’est qu’à {s} secondes, vous pouvez le reprendre !', 'Le trou avec {n} n’est que de {s} secondes, allez le chercher !'],
  threat: ['Attention, {n} revient fort dans votre dos !', '{n} est juste derrière, ne relâchez pas !'],
  reserve: ['Attention, la réserve est presque vide, gérez votre effort !', 'Vous êtes dans le rouge, soufflez un peu dans les roues !'],
  climb: ['Voilà la côte ! Ça va faire mal aux jambes !', 'On attaque la montée, {x} kilomètres jusqu’au sommet !', 'La route s’élève, les grimpeurs se frottent les mains !'],
  summit: ['Sommet franchi ! Récupérez dans la descente.', 'Au sommet ! Relancez bien derrière.'],
  group: ['Ils sont {x} en tête, et vous en faites partie !', 'Un groupe de {x} coureurs mène la course, vous êtes dedans !'],
  behindLead: ['{n} mène la danse, à {s} secondes devant vous.', 'En tête, {n}, avec {s} secondes d’avance sur vous.'],
  lap: ['Tour {x} sur {y}, on continue !'],
  lastLap: ['Cloche ! Dernier tour !', 'La cloche retentit, c’est le dernier tour !'],
  km5: ['Plus que 5 kilomètres !', 'Cinq kilomètres de l’arrivée, la course se décante !'],
  km2: ['Deux kilomètres, la tension monte !', 'Plus que deux bornes, placez-vous bien !'],
  flamme: ['Flamme rouge ! Dernier kilomètre !', 'Sous la flamme rouge ! Tout se joue maintenant !'],
  sprint: ['Les 300 derniers mètres ! Tout à fond !', 'C’est le sprint ! Debout sur les pédales !', 'On lance le sprint ! Donnez tout !'],
  botWin: ['{n} lève les bras, victoire de {n} !', '{n} s’impose ! La course continue pour les places d’honneur.'],
  win: ['VICTOIRE ! Vous levez les bras ! Quelle course !', 'Vous gagnez ! Magnifique, le public est debout !'],
  podium: ['Sur le podium ! {r} place, superbe course !', 'Vous montez sur la boîte, {r} ! Bravo !'],
  top: ['Vous terminez à la {r} place sur {x}. Belle bagarre !'],
  finish: ['Vous franchissez la ligne à la {r} place. L’essentiel, c’est d’avoir tout donné !', 'Arrivée à la {r} place. La prochaine sera la bonne !'],
  sprintSoon: ['Sprint intermédiaire dans un kilomètre, des points pour le maillot vert !', 'Attention, sprint intermédiaire dans 1000 mètres, les sprinteurs se placent !'],
  komSoon: ['Sommet dans 500 mètres, des points pour le maillot à pois !', 'Le sommet approche, le Grand Prix de la montagne se joue maintenant !'],
  sprintBot: ['{n} remporte le sprint intermédiaire !', 'Sprint intermédiaire pour {n}, {x} points dans la besace !'],
  komBot: ['{n} bascule en tête au sommet !', '{n} passe le premier en haut, {x} points pour la montagne !'],
  sprintUser: ['Vous remportez le sprint intermédiaire ! {x} points pour le maillot vert !', 'Sprint gagné ! {x} points, superbe !'],
  komUser: ['Vous basculez en tête au sommet ! {x} points pour le maillot à pois !', 'Premier au sommet ! {x} points, quel grimpeur !'],
  sprintPlace: ['Vous passez {r} au sprint intermédiaire, {x} points de pris.', '{r} au sprint, {x} points, c’est toujours ça !'],
  komPlace: ['{r} au sommet, {x} points pour la montagne.', 'Vous passez {r} en haut, {x} points au Grand Prix de la montagne.'],
  green: ['Vous prenez le maillot vert !', 'Le maillot vert est pour vous !'],
  greenLost: ['{n} vous prend le maillot vert !'],
  komJersey: ['Le maillot à pois est pour vous !', 'Vous voilà meilleur grimpeur, maillot à pois !'],
  komLost: ['{n} vous prend le maillot à pois !'],
  clmStart: ['Top départ ! Seul face au chrono, à vous de jouer !', 'C’est parti pour le contre-la-montre, trouvez votre rythme !'],
  clmBest: ['Pointage {x} : meilleur temps provisoire !', 'Au pointage {x}, personne n’est passé plus vite que vous !'],
  clmCheck: ['Pointage {x} : {r} temps, à {s} secondes de {n}.', 'Au pointage {x}, vous êtes {r}, {s} secondes derrière {n}.'],
  clmCatch: ['Vous reprenez {n}, un de plus !', 'Et vous revenez sur {n} ! Quel rythme !', '{n} est en point de mire… et repris !'],
  clmCaught: ['{n} vous rattrape, il est parti derrière vous !', 'Attention, {n} vous reprend, ne lâchez rien !'],
  clmTop: ['Meilleur temps ! Les derniers partants vont devoir s’employer !', 'Vous signez le meilleur temps, bravo !'],
  clmFinish: ['Vous signez le {r} temps, à {s} secondes du meilleur.', 'Ligne franchie : {r} temps provisoire, à {s} secondes.'],
  rhythm: ['Gardez votre rythme, régulier comme une horloge.', 'Bien calé sur la machine, ne vous mettez pas dans le rouge.', 'Respirez, relâchez les épaules, pensez au chrono.'],
  filler: ['Quelle ambiance sur le bord de la route !', 'Le public est en feu aujourd’hui !', 'Ça roule vite, très vite dans ce peloton !', 'Belle journée pour une course de vélo !'],
};
type Key = keyof typeof SPEAKER;

/** Attentes (s) avant de redire une phrase du même type. */
const COOL: Partial<Record<Key, number>> = { clmCatch: 15, clmCaught: 30, rhythm: 120, gain: 20, lose: 25, attack: 30, attackClimb: 30, crack: 45, userAttack: 60, draft: 150, chase: 50, threat: 50, reserve: 90, group: 120, behindLead: 100, filler: 110 };
/** Écart minimal entre deux phrases ordinaires (s). */
const GAP_S = 8;

export class Speaker {
  private last = -Infinity;
  private lastBy = new Map<Key, number>();
  private prevRank = 0;
  private prevToGo = Infinity;
  private prevLap = 1;
  private wasLeader = false;
  private leaderName = '';
  private effortS = 0;
  private draftS = 0;
  private inClimb = false;
  private started = false;
  private done = false;
  private prevPrimeIn = Infinity;
  private hadGreen = false;
  private hadKom = false;

  constructor(private rand: () => number = Math.random) {}

  private pick(key: Key, vars: Record<string, string | number> = {}): string {
    const list = SPEAKER[key];
    const s = list[Math.floor(this.rand() * list.length) % list.length];
    // Espace insécable devant « ! » et « ? » : jamais de ponctuation seule en début de ligne.
    return s.replace(/\{(\w)\}/g, (_, v: string) => String(vars[v] ?? '')).replace(/ ([!?])/g, '\u00a0$1');
  }

  private can(key: Key, t: number): boolean {
    const c = COOL[key] ?? 0;
    return t - this.last >= GAP_S && t - (this.lastBy.get(key) ?? -Infinity) >= c;
  }

  private say(key: Key, t: number, kind: SpeakerKind, vars: Record<string, string | number> = {}, urgent = false): SpeakerLine {
    this.last = t;
    this.lastBy.set(key, t);
    return { kind, text: this.pick(key, vars), urgent };
  }

  /** Une seconde de course → au plus une phrase. */
  step(i: SpeakerInput): SpeakerLine | null {
    const t = i.t;
    if (t < 0) return null;
    const events = i.events;
    // --- grands moments : toujours dits, coupent le reste.
    if (!this.started) {
      this.started = true;
      this.prevRank = i.rank;
      return i.clm ? this.say('clmStart', t, 'big', {}, true) : this.say('start', t, 'big', { x: i.field, c: i.courseName }, true);
    }
    if (i.finished && !this.done) {
      this.done = true;
      const r = i.rank;
      if (i.clm) return r === 1 ? this.say('clmTop', t, 'big', {}, true) : this.say('clmFinish', t, 'big', { r: ordinal(r), s: Math.round(i.gapLeadS) }, true);
      if (r === 1) return this.say('win', t, 'big', {}, true);
      if (r <= 3) return this.say('podium', t, 'big', { r: ordinal(r) }, true);
      if (r <= Math.max(5, Math.ceil(i.field / 3))) return this.say('top', t, 'big', { r: ordinal(r), x: i.field }, true);
      return this.say('finish', t, 'big', { r: ordinal(r) }, true);
    }
    if (this.done) return null;
    if (i.clm) return this.clmStep(i, t);
    const winner = events.find((e) => e.type === 'finish' && e.rank === 1 && e.id !== 'user');
    if (winner && winner.type === 'finish') return this.say('botWin', t, 'big', { n: i.names(winner.id as number).name }, true);
    const prevToGo = this.prevToGo;
    this.prevToGo = i.toGo;
    const cross = (m: number) => prevToGo > m && i.toGo <= m;
    if (cross(300)) return this.say('sprint', t, 'big', {}, true);
    if (cross(1000)) return this.say('flamme', t, 'big', {}, true);
    if (i.lap !== this.prevLap) {
      this.prevLap = i.lap;
      if (i.lap === i.laps && i.laps > 1) return this.say('lastLap', t, 'big', {}, true);
      if (i.lap < i.laps) return this.say('lap', t, 'info', { x: i.lap, y: i.laps });
    }
    if (prevToGo > 2000 && i.toGo <= 2000 && i.toGo > 1000) return this.say('km2', t, 'big', {});
    if (prevToGo > 5000 && i.toGo <= 5000 && i.toGo > 2000) return this.say('km5', t, 'big', {});
    // --- sprints et sommets (0.8.4).
    if (i.prime) {
      const was = this.prevPrimeIn;
      this.prevPrimeIn = i.prime.inM;
      const soon = i.prime.kind === 'sprint' ? 1000 : 500;
      if (was > soon && i.prime.inM <= soon && i.prime.inM > soon - 200 && i.toGo - i.prime.inM > 800) return this.say(i.prime.kind === 'sprint' ? 'sprintSoon' : 'komSoon', t, 'info', {}, true);
    } else this.prevPrimeIn = Infinity;
    for (const e of events) {
      if (e.type !== 'prime') continue;
      const kind = i.primeKinds?.[e.prime] ?? 'sprint';
      if (e.id === 'user') {
        if (e.place === 1) return this.say(kind === 'sprint' ? 'sprintUser' : 'komUser', t, 'user', { x: e.points }, true);
        return this.say(kind === 'sprint' ? 'sprintPlace' : 'komPlace', t, 'user', { r: ordinal(e.place), x: e.points }, true);
      }
      if (e.place === 1 && t - this.last >= 3) return this.say(kind === 'sprint' ? 'sprintBot' : 'komBot', t, 'race', { n: i.names(e.id).name, x: e.points });
    }
    if (i.green !== undefined && i.green !== this.hadGreen) {
      this.hadGreen = i.green;
      if (i.green) return this.say('green', t, 'big', {}, true);
      return this.say('greenLost', t, 'race', { n: i.leaderGreen ?? 'Un adversaire' });
    }
    if (i.kom !== undefined && i.kom !== this.hadKom) {
      this.hadKom = i.kom;
      if (i.kom) return this.say('komJersey', t, 'big', {}, true);
      return this.say('komLost', t, 'race', { n: i.leaderKom ?? 'Un adversaire' });
    }
    // --- place de l'utilisateur.
    const leader = i.rank === 1;
    const rankWas = this.prevRank;
    this.prevRank = i.rank;
    // Les 20 premières secondes, les places changent sans cesse (mise en route) : on n'en parle pas.
    if (t < 20) {
      this.wasLeader = leader;
      this.leaderName = i.leaderName;
      return null;
    }
    if (leader && !this.wasLeader) {
      this.wasLeader = true;
      this.leaderName = i.leaderName;
      return this.say('lead', t, 'user', {}, true);
    }
    if (!leader && this.wasLeader) {
      this.wasLeader = false;
      this.leaderName = i.leaderName;
      if (t - this.last >= 4) return this.say('leadLost', t, 'race', { n: i.leaderName });
    }
    this.leaderName = i.leaderName;
    // --- faits de course.
    for (const e of events) {
      if (e.type === 'attack') {
        const who = i.names(e.id);
        const key: Key = e.climb ? 'attackClimb' : 'attack';
        if (this.can(key, t)) return this.say(key, t, 'race', { n: who.name, k: KIND_LABEL[who.kind] });
      }
      if (e.type === 'crack' && this.can('crack', t)) return this.say('crack', t, 'race', { n: i.names(e.id).name });
    }
    if (i.rank < rankWas && this.can('gain', t)) return this.say('gain', t, 'user', { r: ordinal(i.rank), n: i.behind?.name ?? '' });
    if (i.rank > rankWas && this.can('lose', t)) return this.say('lose', t, 'user', { r: ordinal(i.rank), n: i.ahead?.name ?? '' });
    // --- l'utilisateur : attaque, abri, réserve.
    this.effortS = i.effort >= 1.3 ? this.effortS + 1 : 0;
    this.draftS = i.draft >= 0.5 ? this.draftS + 1 : 0;
    if (this.effortS >= 6 && i.toGo > 400 && this.can('userAttack', t)) return this.say('userAttack', t, 'user');
    if (i.reserve < 0.2 && i.toGo > 600 && this.can('reserve', t)) return this.say('reserve', t, 'user');
    // --- côtes.
    if (!this.inClimb && i.toTop !== null && i.toTop > 400 && i.grade >= 3.5) {
      this.inClimb = true;
      if (t - this.last >= GAP_S) return this.say('climb', t, 'info', { x: (Math.round(i.toTop / 100) / 10).toLocaleString('fr-FR') });
    }
    if (this.inClimb && (i.toTop === null || i.toTop < 30)) {
      this.inClimb = false;
      if (t - this.last >= GAP_S) return this.say('summit', t, 'info');
    }
    // --- écarts.
    if (i.ahead && i.ahead.gapS >= 1.5 && i.ahead.gapS <= 6 && this.can('chase', t)) return this.say('chase', t, 'user', { n: i.ahead.name, s: Math.round(i.ahead.gapS) });
    if (i.behind && i.behind.gapS < 1.5 && i.rank <= 3 && this.can('threat', t)) return this.say('threat', t, 'user', { n: i.behind.name });
    if (this.draftS >= 40 && this.can('draft', t)) return this.say('draft', t, 'user');
    if (i.leadGroup >= 3 && i.gapLeadS < 2 && this.can('group', t)) return this.say('group', t, 'race', { x: i.leadGroup });
    if (!leader && i.gapLeadS >= 8 && this.can('behindLead', t)) return this.say('behindLead', t, 'race', { n: i.leaderName, s: Math.round(i.gapLeadS) });
    if (t > 60 && this.can('filler', t) && t - this.last > 40) return this.say('filler', t, 'info');
    return null;
  }

  /** Contre-la-montre : pointages, reprises, côtes, rythme. */
  private clmStep(i: SpeakerInput, t: number): SpeakerLine | null {
    const prevToGo = this.prevToGo;
    this.prevToGo = i.toGo;
    const cross = (m: number) => prevToGo > m && i.toGo <= m;
    if (cross(300)) return this.say('sprint', t, 'big', {}, true);
    if (cross(1000)) return this.say('flamme', t, 'big', {}, true);
    if (prevToGo > 2000 && i.toGo <= 2000 && i.toGo > 1000) return this.say('km2', t, 'big', {});
    for (const e of i.events) {
      if (e.type === 'check') {
        if (e.rank === 1) return this.say('clmBest', t, 'big', { x: e.index + 1 }, true);
        return this.say('clmCheck', t, 'user', { x: e.index + 1, r: ordinal(e.rank), s: Math.round(e.gapS), n: e.bestName }, true);
      }
      if (e.type === 'catch' && this.can('clmCatch', t)) return this.say('clmCatch', t, 'user', { n: i.names(e.id).name });
      if (e.type === 'caught' && this.can('clmCaught', t)) return this.say('clmCaught', t, 'race', { n: i.names(e.id).name });
    }
    if (i.reserve < 0.2 && i.toGo > 600 && this.can('reserve', t)) return this.say('reserve', t, 'user');
    if (!this.inClimb && i.toTop !== null && i.toTop > 400 && i.grade >= 3.5) {
      this.inClimb = true;
      if (t - this.last >= GAP_S) return this.say('climb', t, 'info', { x: (Math.round(i.toTop / 100) / 10).toLocaleString('fr-FR') });
    }
    if (this.inClimb && (i.toTop === null || i.toTop < 30)) {
      this.inClimb = false;
      if (t - this.last >= GAP_S) return this.say('summit', t, 'info');
    }
    if (t > 45 && this.can('rhythm', t) && t - this.last > 30) return this.say('rhythm', t, 'info');
    return null;
  }
}

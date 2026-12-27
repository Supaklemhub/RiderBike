// RiderBike — sortie en cours : déroulé de la séance ERG, enregistrement, reprise après plantage.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';
import { idbAll, idbDelete, idbGet, idbPut } from '../platform/storage';
import { simulator } from '../sim/simulator';
import { KIND_LABEL, isLastRep, positionAt, stepStart, totalDuration, type Position, type Workout } from '../workout/model';
import { live } from './live';
import { profile } from './profile';
import { session } from './session';
import { motion } from './motion';
import { course } from '../scene/course';
import { beep, say, speaking } from './speech';
import { advice } from './advice';
import { HrCap, hrCapFor } from './hrcap';
import { Coach, type CoachLine } from './coach';
import { coffee } from './coffee';
import { launch } from './launch';

/** Altitude du cycliste sur le parcours (la boucle inventée est posée à 200 m). */
function altitudeNow(): number {
  const c = course();
  return c.alt(motion.distance) + (c.real ? 0 : 200);
}

/** Un point par seconde roulée. */
export interface Sample {
  /** Secondes depuis le départ (horloge murale). */
  t: number;
  p: number;
  c: number;
  hr: number;
  v: number;
  /** Puissance visée (0 hors ERG). */
  tgt: number;
  /** Distance cumulée (m) et altitude sur le parcours (m), depuis la 0.4.15. */
  d?: number;
  alt?: number;
  /** Position sur la boucle du parcours (m), depuis la 0.5.9 : tracé de la sortie sur la carte. */
  cp?: number;
}

export interface CurrentRide {
  id: string;
  startedAt: number;
  savedAt: number;
  workout: Workout | null;
  t: number;
  elapsedS: number;
  distanceM: number;
  intensity: number;
  samples: Sample[];
  /** Photos prises aux sommets (0.6.16). */
  photos?: RidePhoto[];
  /** Nom donné à une sortie sans séance (course simulée, 0.8.0). */
  label?: string;
}

export interface RidePhoto {
  /** JPEG en data URL. */
  img: string;
  /** Temps écoulé (s), altitude du sommet (m), nom du parcours. */
  t: number;
  alt: number;
  course: string;
}

export interface RideRecord {
  id: string;
  name: string;
  startedAt: number;
  durationS: number;
  distanceM: number;
  avgPower: number;
  maxPower: number;
  avgHr: number;
  avgCadence: number;
  kJ: number;
  workoutName?: string;
  completed: boolean;
  samples: Sample[];
  /** Parcours roulé (monde 3D). */
  courseName?: string;
  /** Identifiant du parcours (depuis la 0.5.9). */
  courseId?: string;
  /** Activité créée sur Intervals.icu (envoi réussi). */
  intervalsId?: string;
  photos?: RidePhoto[];
}

export function spokenDuration(sec: number): string {
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (!m) return `${r} secondes`;
  if (!r) return m === 1 ? '1 minute' : `${m} minutes`;
  return `${m} minute${m > 1 ? 's' : ''} ${r}`;
}

/** Résumé d'une sortie à partir de ses points. */
export function summarize(samples: Sample[]): Pick<RideRecord, 'avgPower' | 'maxPower' | 'avgHr' | 'avgCadence' | 'kJ'> {
  if (!samples.length) return { avgPower: 0, maxPower: 0, avgHr: 0, avgCadence: 0, kJ: 0 };
  let p = 0;
  let max = 0;
  let hr = 0;
  let hrN = 0;
  let c = 0;
  let cN = 0;
  for (const s of samples) {
    p += s.p;
    max = Math.max(max, s.p);
    if (s.hr) {
      hr += s.hr;
      hrN++;
    }
    if (s.c) {
      c += s.c;
      cN++;
    }
  }
  return {
    avgPower: Math.round(p / samples.length),
    maxPower: max,
    avgHr: hrN ? Math.round(hr / hrN) : 0,
    avgCadence: cN ? Math.round(c / cN) : 0,
    kJ: Math.round(p / 1000),
  };
}

type Listener = () => void;

class Ride {
  active = false;
  id = '';
  startedAt = 0;
  workout: Workout | null = null;
  /** Temps écoulé dans la séance (avance seulement en pédalant, hors pause). */
  t = 0;
  workoutDone = false;
  samples: Sample[] = [];
  photos: RidePhoto[] = [];
  /** Ajoute une photo de sommet à la sortie en cours (pas en démo : rien n'est gardé). */
  addPhoto(p: RidePhoto): void {
    if (!this.active) return;
    this.photos.push(p);
    void this.persist();
  }
  /** Coach vocal de la sortie (0.7.7) et distance au sommet de la côte en cours (fournie par le monde 3D). */
  coach = new Coach();
  toTop: number | null = null;
  /** Dernière phrase du coach (affichée un moment à l'écran). */
  onCoach: (l: CoachLine) => void = () => undefined;
  private coachAcc = 0;
  /** Plafond cardiaque de la séance en cours (bpm, null si elle n'en a pas) et puissance réduite. */
  hrCap: number | null = null;
  cap = new HrCap();
  /** Envoie la consigne au home trainer (fourni par l'interface). */
  apply: () => void = () => undefined;
  private last = 0;
  private sampleAcc = 0;
  private saveAcc = 0;
  private lastIndex = -1;
  private lastRemaining = Infinity;
  private lastSent = 0;
  private lastSentAt = 0;
  private listeners = new Set<Listener>();

  constructor() {
    window.setInterval(() => this.tick(), 250);
    // Sauvegarde immédiate quand l'appli passe en arrière-plan ou se ferme.
    const flush = () => void this.persist();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  get position(): Position | null {
    return this.workout ? positionAt(this.workout, this.t) : null;
  }

  get moving(): boolean {
    // Pause café : le cycliste avance seul, la sortie continue d'enregistrer (distance comprise).
    return coffee.active || (!live.stale && (live.powerW > 0 || live.cadenceRpm > 0));
  }

  /** Sortie roulée avec le simulateur (Démo) : jamais enregistrée ni envoyée. */
  demo = false;
  /** Course simulée en cours (0.8.0) : le commentateur remplace le coach ; nom de la sortie. */
  racing = false;
  label: string | null = null;

  start(workout: Workout | null): void {
    this.active = true;
    this.demo = false;
    this.id = `sortie-${Date.now()}`;
    this.startedAt = Date.now();
    this.workout = workout;
    this.t = 0;
    this.workoutDone = false;
    this.samples = [];
    this.photos = [];
    this.coach = new Coach();
    this.toTop = null;
    this.racing = false;
    this.label = null;
    this.lastIndex = -1;
    this.lastRemaining = Infinity;
    this.lastSent = 0;
    session.reset();
    coffee.reset();
    session.paused = false;
    session.intensity = 100;
    this.cap = new HrCap();
    this.hrCap = workout ? hrCapFor(workout.name, profile.hrMax, profile.hrCap) : null;
    session.mode = workout ? 'erg' : 'libre';
    this.last = performance.now();
    log(`Sortie démarrée${workout ? ` : séance « ${workout.name} » (${Math.round(totalDuration(workout) / 60)} min)` : ' (libre)'}`);
    if (workout) say(`C'est parti. ${workout.name}.`);
    this.step(true);
    void this.persist();
    this.emit();
  }

  /** Départ lancé : la sortie part du passage de la ligne (heure de départ, horloge des points). */
  markStart(): void {
    if (!this.active) return;
    this.startedAt = Date.now();
    this.last = performance.now();
    log('Départ : ligne franchie');
    void this.persist();
  }

  /** Passe au bloc suivant. */
  skip(): void {
    const pos = this.position;
    if (!this.workout || !pos) return;
    this.t = stepStart(this.workout, pos.index + 1);
    log(`Séance : bloc ${pos.index + 1} passé`);
    this.step(true);
    this.emit();
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(2, (now - this.last) / 1000);
    this.last = now;
    if (!this.active || session.paused) return;
    // Départ lancé (0.10.0) : la sortie commence au passage de la ligne.
    if (launch.active) return;
    const moving = this.moving;
    if (moving && live.source === 'simulateur' && !this.demo) {
      this.demo = true;
      log('Sortie en mode Démo : elle ne sera pas enregistrée');
      void idbDelete('current', 'ride').catch(() => undefined);
    }
    // Pause café : la séance attend (le bloc en cours reprend là où il en était).
    if (this.workout && !this.workoutDone && moving && !coffee.active) this.t += dt;
    this.step(false);
    this.coachAcc += dt;
    if (this.coachAcc >= 1) {
      this.coachAcc = 0;
      this.capTick(moving);
      this.coachTick(moving);
    }
    if (moving) {
      this.sampleAcc += dt;
      while (this.sampleAcc >= 1) {
        this.sampleAcc -= 1;
        this.samples.push({
          t: Math.round((Date.now() - this.startedAt) / 1000),
          p: Math.round(live.powerW),
          c: Math.round(live.cadenceRpm),
          hr: live.heartRate || 0,
          v: Math.round((coffee.active ? motion.speedKmh : live.speedKmh) * 10) / 10,
          tgt: session.mode === 'erg' ? session.ergTarget : 0,
          d: Math.round(session.distanceM * 10) / 10,
          alt: Math.round(altitudeNow() * 10) / 10,
          cp: course().real?.ouvert ? undefined : Math.round(motion.distance),
        });
      }
    }
    this.saveAcc += dt;
    if (this.saveAcc >= 5) {
      this.saveAcc = 0;
      void this.persist();
    }
    this.emit();
  }

  /** Consigne, annonces et fin de séance. */
  private step(force: boolean): void {
    const w = this.workout;
    if (!w || this.workoutDone) return;
    const pos = positionAt(w, this.t);
    if (pos.done) {
      this.workoutDone = true;
      session.mode = 'libre';
      this.apply();
      const last = this.coachSpeaks() ? this.coach.endBlock(session.elapsedS) : null;
      const end = this.coachSpeaks() ? this.coach.summary() : 'Séance terminée. Bravo !';
      say(last ? `${last.text} ${end}` : end);
      if (last) this.onCoach(last);
      log('Séance terminée');
      return;
    }
    const s = w.steps[pos.index];
    if (pos.index !== this.lastIndex) {
      this.lastIndex = pos.index;
      this.lastRemaining = Infinity;
      this.announce(pos);
      force = true;
    }
    // Annonces de fin de bloc.
    if (s.durationS >= 60 && this.lastRemaining > 30 && pos.remaining <= 30) say('30 secondes');
    for (const k of [3, 2, 1]) if (this.lastRemaining > k && pos.remaining <= k) beep(k === 1 ? 1320 : 880);
    this.lastRemaining = pos.remaining;
    // Consigne.
    if (s.kind === 'libre') {
      if (session.mode !== 'libre') {
        session.mode = 'libre';
        this.apply();
      }
      return;
    }
    session.mode = 'erg';
    session.ergWatts = Math.round(pos.power * profile.ftp * this.cap.factor);
    const target = session.ergTarget;
    const now = performance.now();
    if (force || (Math.abs(target - this.lastSent) >= 2 && now - this.lastSentAt > 1000)) {
      this.lastSent = target;
      this.lastSentAt = now;
      this.apply();
    }
    if (simulator.running) simulator.powerW = target;
  }

  private announce(pos: Position): void {
    const w = this.workout!;
    const s = w.steps[pos.index];
    const watts = Math.round(((s.start + s.end) / 2) * profile.ftp * (session.intensity / 100));
    let text: string;
    if (isLastRep(s)) text = `Dernier intervalle. ${watts} watts, ${spokenDuration(s.durationS)}`;
    else if (s.kind === 'effort' && s.reps && s.reps > 1) text = `Intervalle ${s.rep} sur ${s.reps}. ${watts} watts, ${spokenDuration(s.durationS)}`;
    else if (s.kind === 'rampe' || s.start !== s.end)
      text = `${KIND_LABEL[s.kind]}. De ${Math.round(s.start * profile.ftp)} à ${Math.round(s.end * profile.ftp)} watts, ${spokenDuration(s.durationS)}`;
    else if (s.kind === 'libre') text = `Libre, ${spokenDuration(s.durationS)}`;
    else text = `${KIND_LABEL[s.kind]}. ${watts} watts, ${spokenDuration(s.durationS)}`;
    // Bilan de l'effort qui vient de finir, dit avant l'annonce du bloc suivant.
    const verdict = this.coachSpeaks() && pos.index > 0 ? this.coach.endBlock(session.elapsedS) : null;
    if (verdict) this.onCoach(verdict);
    if (pos.index > 0 || this.t > 1) say(verdict ? `${verdict.text} ${text}` : text);
    log(`Séance : bloc ${pos.index + 1}/${w.steps.length} — ${text}`);
  }

  /** Une seconde de surveillance du cœur : au-dessus du plafond, la puissance demandée baisse. */
  private capTick(moving: boolean): void {
    // Séance reprise après un rechargement : plafond recalculé d'après son nom.
    this.hrCap = this.workout && !this.workoutDone ? hrCapFor(this.workout.name, profile.hrMax, profile.hrCap) : null;
    if (this.hrCap === null || !moving || coffee.active) return;
    const hr = live.freshHeartRate;
    const e = this.cap.step(hr, this.hrCap);
    if (!e) return;
    const pct = Math.round((1 - this.cap.factor) * 100);
    const text = {
      baisse: `Cœur à ${hr}, au-dessus du plafond de ${this.hrCap}. Je baisse la puissance de ${pct} pour cent.`,
      remonte: pct ? `Le cœur est redescendu : je remonte, encore ${pct} pour cent sous la cible.` : 'Le cœur est redescendu : retour à la puissance prévue.',
      plancher: `Cœur toujours à ${hr}. Levez le pied, ou arrêtez si vous ne vous sentez pas bien.`,
      'sans-capteur': 'Pas de capteur cardiaque : le plafond de cette séance n’est pas surveillé.',
    }[e];
    say(text);
    this.onCoach({ kind: 'cadence', text });
    log(`Plafond cardiaque : ${text}`);
    this.step(true);
  }

  /** Coach actif : réglage, voix, pas de pause café. */
  private coachSpeaks(): boolean {
    return profile.coach && profile.voice;
  }

  /** Une seconde de coach : état de la sortie → au plus une phrase (jamais par-dessus une annonce). */
  private coachTick(moving: boolean): void {
    if (!this.coachSpeaks() || coffee.active || this.racing) return;
    const w = this.workout;
    const pos = w && !this.workoutDone ? positionAt(w, this.t) : null;
    const s = pos && w ? w.steps[pos.index] : null;
    const target = s && s.kind !== 'libre' ? Math.round(pos!.power * profile.ftp * (session.intensity / 100)) : 0;
    const line = this.coach.step({
      advice: advice(motion.grade, profile.ftp, motion.params()),
      t: session.elapsedS,
      moving,
      power: live.power3s,
      cadence: live.cadenceRpm,
      grade: motion.grade,
      ftp: profile.ftp,
      distanceM: session.distanceM,
      toTop: this.toTop,
      hydrate: profile.hydration !== false,
      block: s && pos ? { index: pos.index, effort: s.kind !== 'recup' && s.kind !== 'libre' && pos.power >= 0.85, durationS: s.durationS, inStep: pos.inStep, remaining: pos.remaining, target } : null,
    });
    if (!line) return;
    if (speaking()) say(line.text, true);
    else say(line.text);
    this.onCoach(line);
  }

  snapshot(): CurrentRide {
    return {
      id: this.id,
      startedAt: this.startedAt,
      savedAt: Date.now(),
      workout: this.workout,
      t: this.t,
      elapsedS: session.elapsedS,
      distanceM: session.distanceM,
      intensity: session.intensity,
      samples: this.samples,
      photos: this.photos,
      label: this.label ?? undefined,
    };
  }

  async persist(): Promise<void> {
    if (!this.active || this.demo) return;
    try {
      await idbPut('current', 'ride', this.snapshot());
    } catch (e) {
      log(`Sauvegarde automatique impossible (${(e as Error).message})`);
    }
  }

  /** Reprend une sortie interrompue (en pause : l'utilisateur relance quand il est prêt). */
  restore(c: CurrentRide): void {
    this.active = true;
    this.id = c.id;
    this.startedAt = c.startedAt;
    this.workout = c.workout;
    this.t = c.t;
    this.samples = c.samples;
    this.photos = c.photos ?? [];
    this.label = c.label ?? null;
    this.racing = false;
    this.workoutDone = false;
    coffee.reset();
    session.elapsedS = c.elapsedS;
    session.distanceM = c.distanceM;
    session.intensity = c.intensity;
    session.mode = c.workout ? 'erg' : 'libre';
    session.paused = true;
    const pos = this.position;
    if (pos && c.workout && c.workout.steps[pos.index]?.kind !== 'libre') session.ergWatts = Math.round(pos.power * profile.ftp);
    this.lastIndex = pos ? pos.index : -1;
    this.lastRemaining = pos ? pos.remaining : Infinity;
    this.last = performance.now();
    log(`Sortie reprise (${Math.round(c.elapsedS / 60)} min déjà roulées)`);
    this.emit();
  }

  /** Termine la sortie ; l'enregistre si elle contient au moins une minute. */
  async finish(save = true): Promise<RideRecord | null> {
    if (!this.active) return null;
    this.active = false;
    session.mode = 'libre';
    coffee.reset();
    this.apply();
    let rec: RideRecord | null = null;
    if (this.demo) log('Démo terminée : rien n’est enregistré');
    else if (save && this.samples.length >= 60) rec = await saveRecord(this.snapshot(), this.workoutDone);
    else log(save ? 'Sortie trop courte : non enregistrée' : 'Sortie abandonnée');
    await idbDelete('current', 'ride').catch(() => undefined);
    this.workout = null;
    this.emit();
    return rec;
  }
}

export async function saveRecord(c: CurrentRide, completed: boolean): Promise<RideRecord> {
  const rec: RideRecord = {
    id: c.id,
    name: c.workout?.name ?? c.label ?? 'Sortie libre',
    startedAt: c.startedAt,
    durationS: Math.round(c.elapsedS),
    distanceM: Math.round(c.distanceM),
    workoutName: c.workout?.name,
    courseName: course().name,
    courseId: course().real?.ouvert ? `balade-${course().real!.id}` : course().real?.id ?? 'collines',
    completed,
    samples: c.samples,
    photos: c.photos?.length ? c.photos : undefined,
    ...summarize(c.samples),
  };
  await idbPut('rides', rec.id, rec);
  log(`Sortie enregistrée : ${rec.name}, ${Math.round(rec.durationS / 60)} min, ${rec.avgPower} W moyens`);
  return rec;
}

/** Sortie interrompue (plantage, fermeture), s'il y en a une. */
export async function pendingRide(): Promise<CurrentRide | undefined> {
  try {
    return await idbGet<CurrentRide>('current', 'ride');
  } catch {
    return undefined;
  }
}

export async function discardPending(): Promise<void> {
  await idbDelete('current', 'ride').catch(() => undefined);
}

export async function allRides(): Promise<RideRecord[]> {
  try {
    return (await idbAll<RideRecord>('rides')).sort((a, b) => b.startedAt - a.startedAt);
  } catch {
    return [];
  }
}

export const ride = new Ride();

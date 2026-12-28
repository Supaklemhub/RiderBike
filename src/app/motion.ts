// RiderBike — déplacement virtuel : vitesse selon puissance, poids et pente ; braquets virtuels ;
// pente envoyée au home trainer (adoucie par la difficulté, décalée par le braquet).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { course } from '../scene/course';
import { DRAFT_SAVING } from '../sim/simulator';
import { currentBuild, DROPS_CDA, dropsNext, hasAerobars, progress, tuckNext } from './garage';
import { airDensity, crrFor, equivalentGrade, REF_BIKE_KG, headwindOf, stepSpeed, windAt, windExposure, cornerGrip, type RideParams, type RoadKind, type Wind } from './physics';
import { live } from './live';
import { profile } from './profile';
import { coffee } from './coffee';
import { launch } from './launch';
import { brakeTo } from './bends';

export { GEARS, NEUTRAL_GEAR, TRAINER_CW, gearLabel, gearLevel, inDraft, trainerGrade } from './gears';

type Listener = () => void;

/** Allure du « pilote automatique » pendant la pause café (part de la FTP). */
export const COFFEE_PACE = 0.55;

class Motion {
  /** Vitesse virtuelle (km/h). */
  speedKmh = 0;
  /** Position sur le parcours (m). */
  distance = 0;
  grade = 0;
  laps = 0;
  /** Aspiration (0–1) derrière un autre cycliste, donnée par le monde 3D. */
  draft = 0;
  /** Couché sur les prolongateurs (0.8.31) : décidé ici, montré par le monde 3D. */
  tuck = false;
  /** Mains en bas du cintre (0.9.6, `dropsNext`), hors prolongateurs. */
  drops = false;
  /** Freine avant un virage (0.19.2) : montré à l'écran ; la vitesse n'est réduite qu'en course (0.23.19). */
  braking = false;
  /** Course simulée : le freinage ralentit vraiment (les concurrents freinent aussi). */
  realBraking = false;
  private last = performance.now();
  private listeners = new Set<Listener>();

  constructor() {
    window.setInterval(() => this.tick(), 100);
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Revêtement sous les roues (donné par le monde 3D) et route mouillée (pluie). */
  road: RoadKind = 'route';
  wet = false;
  /** Vent du moment et sa composante de face (m/s, négative de dos). */
  wind: Wind = { speed: 0, dx: 1, dz: 0 };
  headwind = 0;
  /** Écart de résistance avec la référence du home trainer, en pente équivalente (%). */
  extraGrade = 0;
  private clock = 0;
  private seed = Math.random() * 100;
  /** Temps sans pédaler ni puissance (s) : au-delà de 5 s le cycliste freine. */
  private idle = 0;

  /** Masse cycliste + vélo. */
  get massKg(): number {
    return profile.weightKg + currentBuild().kg;
  }

  /** Paramètres physiques du moment (aspiration comprise). */
  params(): RideParams {
    const c = course();
    return {
      mass: this.massKg,
      cda: (currentBuild(this.tuck).cda + (this.drops ? DROPS_CDA : 0)) * (1 - DRAFT_SAVING * this.draft),
      inertia: currentBuild().inertia,
      crr: crrFor(this.road, this.wet) * (this.road === 'petite' || this.road === 'paves' || this.road === 'terre' ? currentBuild().rough : currentBuild().crr),
      eff: currentBuild().eff,
      rho: airDensity(c.alt(this.distance)),
      grade: this.grade,
      headwind: this.headwind,
    };
  }

  reset(): void {
    this.distance = 0;
    this.laps = 0;
    this.speedKmh = 0;
    this.clock = 0;
    this.seed = Math.random() * 100;
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    const c = course();
    const pt = c.at(this.distance);
    this.grade = pt.grade;
    const pg = progress();
    this.tuck = hasAerobars(pg.frame, pg.aerobars) && tuckNext(this.tuck, this.grade, this.speedKmh, this.draft);
    this.clock += dt;
    this.wind = windAt(this.clock, this.seed, this.wet);
    this.headwind = headwindOf(this.wind, pt.dx, pt.dz) * windExposure(this.road);
    // Pause café : le cycliste continue sa route tout seul, à allure tranquille (55 % de la FTP,
    // plus lent en côte), pendant que le home trainer est sans résistance.
    const p = coffee.active ? profile.ftp * COFFEE_PACE : live.stale ? 0 : live.powerW;
    this.drops = !this.tuck && !coffee.active && dropsNext(this.drops, this.grade, this.speedKmh, p / Math.max(50, profile.ftp));
    const prm = this.params();
    let v = stepSpeed(this.speedKmh / 3.6, p, dt, prm);
    // Arrêt du pédalage plus de 5 s (hors descente) : le cycliste freine jusqu'à l'arrêt.
    this.idle = p <= 0 && (live.stale || live.cadenceRpm < 3) && !coffee.active ? this.idle + dt : 0;
    if (this.idle > 5 && this.grade > -1) v = Math.max(0, v - 1.5 * dt);
    if (v < 0.1 && p <= 0) v = 0;
    // 0.19.2 : freinage avant les virages (vitesse limite selon le rayon, anticipée), pas en survol.
    const lim = c.bendLimit(this.distance, 1, 'bike');
    // 0.23.32 : sous la pluie ou sur la terre, le cycliste se relève et freine plus tôt à l'image
    // (la course garde la même limite pour tous les coureurs).
    this.braking = v > (this.realBraking ? lim : lim * cornerGrip(this.road, this.wet)) + 1;
    if (this.realBraking) v = brakeTo(v, lim, dt);
    const before = this.distance;
    let next = this.distance + v * dt;
    // Départ lancé (0.10.0) : vitesse plafonnée pendant le décompte, le tour commence à la ligne.
    let started = false;
    if (launch.active) {
      const r = launch.step(dt, before, next, v);
      next = r.d;
      v = r.v;
      started = r.started;
    }
    this.speedKmh = v * 3.6;
    this.extraGrade = equivalentGrade(v, prm, profile.weightKg + REF_BIKE_KG);
    this.distance = next % c.length;
    if (this.distance < before) this.laps++;
    if (started) this.laps = 0;
    for (const fn of this.listeners) fn();
  }
}

export const motion = new Motion();

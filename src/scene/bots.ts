// RiderBike — cyclistes IA sur la route : chacun roule à une part de la FTP de l'utilisateur
// (avec des variations lentes), vitesse selon la pente, dépassements par la gauche.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Course, CoursePoint } from './course';
import { DEFAULT_COLORS, Rider, type RiderLook } from './rider';
import { frameOf } from '../app/garage';
import { speedFromPower } from '../sim/simulator';

/** Cycliste IA : état de la simulation (pur, testable) et cycliste 3D associé. */
export interface BotState {
  name: string;
  /** Part de la FTP de l'utilisateur tenue en moyenne. */
  share: number;
  massKg: number;
  distance: number;
  speedKmh: number;
  cadence: number;
  /** Décalage latéral courant (m, + à droite). */
  lane: number;
  phase: number;
  /** Partenaire : part avec l'utilisateur et l'attend ou revient sur lui. */
  mate?: boolean;
}

/** Réglage des partenaires choisis avant de rouler. */
export interface PartnerSetup {
  count: number;
  /** Allure moyenne, part de la FTP de l'utilisateur. */
  pace: number;
}

const NAMES = ['Lucas', 'Emma', 'Hugo', 'Chloé', 'Léo', 'Inès', 'Nathan', 'Manon'];
/** Cadres des autres cyclistes (0.20.0). */
const BOT_FRAMES = ['polyvalent', 'aero', 'plume', 'al-race', 'endurance', 'aeropro', 'poly-pro', 'al-sport', 'plume-sl', 'endurance-pro', 'furtif', 'al-aero'];

const LOOKS: RiderLook[] = [
  { jersey: '#c8102e', helmet: 'route', helmetColor: '#1b1b1b' },
  { jersey: '#f2b705', helmet: 'route', helmetColor: '#f2f2f2' },
  { jersey: '#1e8a5a', helmet: 'aero', helmetColor: '#1e8a5a' },
  { jersey: '#ff7a3d', helmet: 'route', helmetColor: '#f2f2f2' },
  { jersey: '#6a3fb5', helmet: 'route', helmetColor: '#2b2b2b' },
  { jersey: '#e5e5e5', helmet: 'route', helmetColor: '#c8102e' },
  { jersey: '#0f9bd7', helmet: 'aero', helmetColor: '#f2f2f2' },
  { jersey: '#222428', helmet: 'route', helmetColor: '#f2b705' },
];

/** Positions et allures de départ : derrière et devant l'utilisateur, des plus lents aux plus forts. */
export function initialBots(count: number, start: number, length: number, partners?: PartnerSetup): BotState[] {
  const offsets = [-120, 60, 180, -40, 420, 900, -300, 1500];
  const shares = [0.95, 0.62, 0.78, 0.7, 0.88, 0.75, 1.02, 0.82];
  const out: BotState[] = [];
  // Partenaires : à côté de l'utilisateur au départ, allure choisie ±10 % (un plus lent, un plus fort).
  const pm = [1, 0.9, 1.1];
  const po = [-4, 4, -9];
  const np = Math.min(3, partners?.count ?? 0);
  for (let k = 0; k < np; k++) {
    out.push({
      name: NAMES[k],
      share: partners!.pace * pm[k],
      massKg: 70 + k * 4,
      distance: (((start + po[k]) % length) + length) % length,
      speedKmh: 0,
      cadence: 86,
      lane: k === 1 ? 0.6 : 1.5,
      phase: k * 2.3 + 0.5,
      mate: true,
    });
  }
  for (let k = np; k < count + np; k++) {
    out.push({
      name: NAMES[k % NAMES.length],
      share: shares[k % shares.length],
      massKg: 64 + ((k * 7) % 20) + 8,
      distance: (((start + offsets[k % offsets.length]) % length) + length) % length,
      speedKmh: 25,
      cadence: 82 + ((k * 5) % 14),
      lane: 1.5,
      phase: k * 1.7,
    });
  }
  return out;
}

/** Écart minimal derrière un cycliste dans la même voie (m, d'une roue avant à l'autre). */
export const BOT_GAP = 1.9;

/** Écart signé b − a le long d'une boucle (m), dans [−L/2, L/2]. */
export function gap(a: number, b: number, length: number): number {
  let d = (b - a) % length;
  if (d > length / 2) d -= length;
  if (d < -length / 2) d += length;
  return d;
}

/**
 * Aspiration derrière un cycliste : 1 dans sa roue (≤ 1,5 m), nulle au-delà de 10 m
 * ou décalé de plus de 0,9 m sur le côté.
 */
export function draftFactor(gapM: number, dLane: number): number {
  if (gapM < 0.3 || gapM > 10) return 0;
  const lon = Math.min(1, (10 - gapM) / 8.5);
  const lat = Math.max(0, 1 - Math.abs(dLane) / 0.9);
  return lon * lat;
}

/**
 * Un pas de simulation : puissance (part de FTP, variations de ±8 % sur ~40 s, un peu plus en côte),
 * vitesse avec inertie, voie : à droite, se décale à gauche pour doubler un cycliste proche.
 */
export function stepBot(b: BotState, all: { distance: number; lane: number; speedKmh?: number }[], grade: number, ftp: number, t: number, dt: number, length: number, user?: { distance: number }, limitKmh = Infinity): void {
  const climb = Math.max(0, Math.min(1, grade / 6));
  // Partenaire : roule ensemble. Au-delà de 25 m devant, il lève le pied (jusqu’à −70 %) ;
  // au-delà de 25 m derrière, il appuie pour revenir (jusqu'à +30 %).
  let together = 1;
  if (b.mate && user) {
    const g = gap(user.distance, b.distance, length);
    const over = Math.abs(g) > 25 ? Math.min(1, (Math.abs(g) - 25) / 80) : 0;
    together = g > 0 ? 1 - 0.7 * over : 1 + 0.3 * over;
  }
  const watts = ftp * b.share * together * (1 + 0.08 * Math.sin(t / 41 + b.phase) + 0.04 * Math.sin(t / 13 + b.phase * 2) + 0.08 * climb);
  // 0.19.2 : freinage avant les virages (limite donnée par `Course.bendLimit`).
  const free = speedFromPower(watts, grade, b.massKg);
  const braking = limitKmh < free && limitKmh < b.speedKmh - 1;
  const target = Math.min(limitKmh, free);
  b.speedKmh += (target - b.speedKmh) * Math.min(1, dt / (braking ? 1.2 : 5));
  b.distance = (b.distance + (b.speedKmh / 3.6) * dt) % length;
  // Dépassement : quelqu'un juste devant (moins de 9 m) sur la voie de droite → voie de gauche.
  // On compare à la voie de droite et non à sa propre voie (0.8.41) : sinon, en se décalant, le
  // cycliste sortait du test, revenait, y rentrait… et oscillait autour de 0,4 m (saccades).
  let pass = false;
  // 0.8.45 : on ne déboîte que si la voie de gauche est libre, on ne se rabat que si la droite l'est.
  let leftBusy = false;
  let rightBusy = false;
  for (const o of all) {
    if (o === b) continue;
    const d = gap(b.distance, o.distance, length);
    if (d > -2.5 && d < 9 && Math.abs(o.lane - 1.5) < 1.1) pass = true;
    if (d > -4 && d < 6 && Math.abs(o.lane - 0.1) < 0.75) leftBusy = true;
    if (d > -3 && d < 4 && Math.abs(o.lane - 1.5) < 0.75) rightBusy = true;
  }
  const atLeft = b.lane < 0.8;
  const want = pass ? (atLeft || !leftBusy ? 0.1 : 1.5) : atLeft && rightBusy ? 0.1 : 1.5;
  b.lane += (want - b.lane) * Math.min(1, dt * 0.8);
  // Pas de chevauchement (0.8.45, signalé : « ils se rentrent dedans ») : jamais à moins de
  // BOT_GAP derrière quelqu'un dans la même voie ; bloqué, on prend sa vitesse.
  for (const o of all) {
    if (o === b) continue;
    const d = gap(b.distance, o.distance, length);
    if (d > 0 && d < BOT_GAP && Math.abs(o.lane - b.lane) < 0.75) {
      b.distance = (((o.distance - BOT_GAP) % length) + length) % length;
      if (o.speedKmh !== undefined) b.speedKmh = Math.min(b.speedKmh, o.speedKmh);
    }
  }
  b.cadence = 84 + 8 * Math.sin(t / 30 + b.phase) - grade * 0.8;
}

/** Étiquette du prénom au-dessus du cycliste. */
function nameSprite(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(11,11,14,0.62)';
  g.beginPath();
  g.roundRect(8, 8, 240, 48, 24);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc(36, 32, 9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '600 28px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(name, 56, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: true }));
  sp.scale.set(1.1, 0.275, 1);
  sp.position.y = 2.15;
  sp.name = 'etiquette';
  return sp;
}

export class Bots {
  readonly states: BotState[];
  readonly riders: Rider[] = [];
  private leans: number[] = [];
  private tags: THREE.Sprite[] = [];
  private pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  private t = 0;

  /** Course simulée (0.8.0) : avance tout le peloton d'un coup (les cyclistes sont alors seulement placés). */
  stepper: ((dt: number) => void) | null = null;

  constructor(
    private c: Course,
    scene: THREE.Scene,
    count: number,
    start: number,
    partners?: PartnerSetup,
    /** Peloton déjà prêt (course simulée) et tenue de chacun. */
    preset?: { states: BotState[]; looks: RiderLook[] },
  ) {
    this.states = preset ? preset.states : initialBots(count, start, c.length, partners);
    this.states.forEach((b, k) => {
      const look = preset ? preset.looks[k] : LOOKS[k % LOOKS.length];
      // 0.20.0 : vélos variés dans le peloton (route, aéro, grimpeur, endurance), aux couleurs d'origine.
      const fs = frameOf(look.frame ?? BOT_FRAMES[(k * 7 + 3) % BOT_FRAMES.length]);
      const r = new Rider({ ...DEFAULT_COLORS, jersey: new THREE.Color(look.jersey).getHex(), frame: new THREE.Color(fs.paint[0]).getHex(), frameAccent: new THREE.Color(fs.paint[1]).getHex() }, { ...look, frame: fs.id });
      const tag = nameSprite(b.mate ? `${b.name} ★` : b.name, look.jersey);
      r.group.add(tag);
      this.tags.push(tag);
      scene.add(r.group);
      this.riders.push(r);
      this.leans.push(0);
    });
  }

  /** Avance les cyclistes et place ceux qui sont proches de la caméra (les autres sont masqués). */
  /** Aspiration (0–1) dont profite le cycliste à cette position. */
  draftFor(user: { distance: number; lane: number }): number {
    let best = 0;
    for (const b of this.states) best = Math.max(best, draftFactor(gap(user.distance, b.distance, this.c.length), b.lane - user.lane));
    return best;
  }

  /**
   * Voie du cycliste : il se décale à gauche pour doubler un cycliste plus lent juste devant
   * (ou à côté), et revient à droite une fois la voie libre.
   */
  userLane(user: { distance: number; lane: number; speedKmh: number }, right: number, left: number): number {
    let pass = false;
    for (const b of this.states) {
      const d = gap(user.distance, b.distance, this.c.length);
      // Un cycliste déjà décalé pour doubler (voie < 0,9 m) n'oblige pas à s'écarter (0.8.41 :
      // le seuil de 1,1 m tombait au milieu de son décalage → votre voie, donc la caméra, tremblait).
      if (Math.abs(b.lane - right) > 0.6) continue;
      if (d > -3 && d < 1.5) pass = true; // à côté
      else if (d >= 1.5 && d < 6 && user.speedKmh > b.speedKmh + 1.5) pass = true;
    }
    return pass ? left : right;
  }

  update(dt: number, ftp: number, user: { distance: number; lane: number }, camera: THREE.Vector3): void {
    this.t += dt;
    const c = this.c;
    const all = [...this.states, user];
    if (this.stepper) this.stepper(dt);
    this.states.forEach((b, k) => {
      if (!this.stepper) stepBot(b, all, c.at(b.distance).grade, ftp, this.t, dt, c.length, user, c.bendLimit(b.distance, 1, 'bike') * 3.6);
      const r = this.riders[k];
      c.at(b.distance, this.pt);
      const rx = -this.pt.dz;
      const rz = this.pt.dx;
      const x = this.pt.x + rx * b.lane;
      const z = this.pt.z + rz * b.lane;
      const dc = Math.hypot(x - camera.x, z - camera.z);
      const far = dc > 320;
      r.group.visible = !far;
      // Nom masqué tout près de la caméra (il remplirait l'écran) et, en course, au-delà de 60 m (fouillis).
      this.tags[k].visible = dc > 7 && (!this.stepper || dc < 60);
      if (far) return;
      r.setDetail(dc);
      r.group.position.set(x, this.pt.y + 0.02, z);
      r.group.rotation.order = 'YXZ';
      r.group.rotation.y = Math.atan2(this.pt.dx, this.pt.dz);
      r.group.rotation.x = -Math.atan((this.pt.grade * this.c.vis) / 100);
      const h0 = c.at(b.distance - 6);
      const h1 = c.at(b.distance + 6);
      let dpsi = Math.atan2(h1.dx, h1.dz) - Math.atan2(h0.dx, h0.dz);
      if (dpsi > Math.PI) dpsi -= Math.PI * 2;
      if (dpsi < -Math.PI) dpsi += Math.PI * 2;
      const v = b.speedKmh / 3.6;
      const want = -Math.max(-0.55, Math.min(0.55, Math.atan((v * v * (dpsi / 12)) / 9.81)));
      this.leans[k] += (want - this.leans[k]) * Math.min(1, dt * 3);
      r.group.rotation.z = this.leans[k];
      // Regard vers l'utilisateur quand il est à hauteur (de 3 m derrière à 7 m devant, à moins de 3 m de côté).
      // Repère du cycliste : +z vers l'avant, les voies positives côté −x.
      const along = gap(b.distance, user.distance, c.length);
      const side = -(user.lane - b.lane);
      const near = dc < 40 && along > -3 && along < 7 && Math.abs(side) < 3 && Math.hypot(along, side) > 0.9;
      r.glance(near ? Math.max(-0.95, Math.min(0.95, Math.atan2(side, along))) : null);
      r.update(dt, b.cadence, b.speedKmh);
    });
  }
}

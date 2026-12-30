// RiderBike — circulation (0.6.16 ; six modèles réalistes en 0.7.0, voir vehicles.ts) : voitures et camionnettes qui doublent le cycliste en s'écartant
// largement, et d'autres en sens inverse. Elles apparaissent loin derrière ou loin devant et
// disparaissent au-delà de 500 m : seules quelques-unes existent à la fois.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Course, CoursePoint } from './course';
import { mulberry32 } from './noise';
import { VEHICLES, contactShade, parkedGeometries, shadeMatrix, pickModel, vehicleGeometries, vehicleMaterial, wheelGeometry } from './vehicles';

/** Au-delà (m de la caméra), modèle allégé des voitures garées (0.22.6). */
const CAR_NEAR = 70;
const _sph = new THREE.Sphere();

export interface Car {
  /** Position le long du tracé (m, non bouclée : peut dépasser la longueur). */
  s: number;
  /** +1 : même sens que le cycliste ; −1 : en face. */
  dir: number;
  /** Vitesse voulue et courante (m/s). */
  cruise: number;
  v: number;
  /** Décalage latéral courant (m, + à droite dans le sens du cycliste). */
  lane: number;
  kind: number;
  color: number;
  /** Demi-largeur (m), 0,9 par défaut ; angle des roues (rad). */
  half?: number;
  spin?: number;
  /** Vitesse latérale (m/s, + vers la droite), 0.8.41 : l'écart se fait en S, pas en glissade. */
  lv?: number;
}

/** Vitesse et accélération latérales maximales d'un écart de voiture (m/s, m/s²). */
const LAT_V = 1.2;
const LAT_A = 0.9;

/**
 * Cap de la voiture : direction de sa vitesse (avance + écart latéral), pour qu'elle braque en
 * s'écartant au lieu de glisser de côté. Renvoie l'angle à ajouter au cap de la route (rad).
 */
export function carYaw(car: Car): number {
  const lv = car.lv ?? 0;
  if (car.v < 0.5) return 0;
  return -car.dir * Math.atan(lv / car.v);
}

/**
 * Braquage des roues avant (rad, autour de y) : `h0` cap ici, `h1` cap `ds` mètres plus loin dans le
 * sens de marche, `wb` empattement. Doublé (l'angle réel, quelques degrés, ne se voyait pas), 30° au plus.
 */
export function steerAngle(h0: number, h1: number, ds: number, wb: number): number {
  const dh = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
  return Math.max(-0.52, Math.min(0.52, 2 * Math.atan((wb * dh) / ds)));
}

/** Voie normale : à droite dans son sens (France). */
export const CAR_LANE = 1.7;
/** Écart latéral minimal en doublant un cycliste : 1,5 m réglementaire + demi-largeur du véhicule. */
const PASS_CLEAR = 1.5;

/**
 * Pas d'une voiture (pur, testé) : elle roule à sa vitesse ; en arrivant sur le cycliste, elle se
 * décale à gauche, ou ralentit derrière lui si une voiture arrive en face.
 */
export function stepCar(car: Car, user: { d: number; lane: number; v: number }, oncomingNear: boolean, dt: number, limit = Infinity): void {
  // 0.19.2 : vitesse limitée avant et dans les virages (`Course.bendLimit`, freinage anticipé).
  let want = Math.min(car.cruise, limit);
  let lane = car.dir > 0 ? CAR_LANE : -CAR_LANE;
  if (car.dir > 0) {
    const gap = user.d - car.s; // > 0 : le cycliste est devant
    // Déjà déboîtée (plus de la moitié de l'écart) : elle va au bout de son dépassement.
    const engaged = car.lane < CAR_LANE - 1;
    if (gap > -12 && gap < 90) {
      if (oncomingNear && gap > 8 && !engaged) {
        // Attend derrière le cycliste : vitesse qui permet de s'arrêter à 12 m de lui en freinant à 2,5 m/s².
        want = Math.min(want, user.v + Math.sqrt(2 * 2.5 * Math.max(0, gap - 12)));
      } else if (gap < 45) {
        lane = Math.min(lane, user.lane - PASS_CLEAR - (car.half ?? 0.9));
        if (gap > 0) want = Math.min(want, 15);
      }
    }
  }
  const acc = want > car.v ? 2.2 : 3;
  car.v += Math.sign(want - car.v) * Math.min(Math.abs(want - car.v), acc * dt);
  car.s += car.dir * car.v * dt;
  if (car.spin !== undefined) car.spin += car.v * dt;
  // Écart latéral : vitesse latérale bornée, accélération bornée et freinage anticipé (profil en S,
  // sans à-coup au départ ni dépassement de la cible).
  const err = lane - car.lane;
  const lv = car.lv ?? 0;
  const reach = Math.sqrt(2 * LAT_A * Math.abs(err)) * 0.85;
  const wantLv = Math.sign(err) * Math.min(LAT_V, reach, Math.abs(err) * 3);
  car.lv = lv + Math.max(-LAT_A * dt, Math.min(LAT_A * dt, wantLv - lv));
  car.lane += car.lv * dt;
}

/** Écart minimal de centre à centre entre deux véhicules d'un même sens (m). */
export const carGap = (a: Car, b: Car): number => (VEHICLES[a.kind]!.length + VEHICLES[b.kind]!.length) / 2 + 1.5;

/** Vitesse à ne pas dépasser derrière le véhicule qui précède (freinage à 2,5 m/s²). */
export function followLimit(car: Car, lead: Car): number {
  const free = (lead.s - car.s) * car.dir - carGap(car, lead);
  return lead.v + Math.sqrt(2 * 2.5 * Math.max(0, free));
}

/** Jamais dans le véhicule de devant : sans cela, deux voitures en attente se traversaient. */
export function keepBehind(car: Car, lead: Car): void {
  const max = lead.s - car.dir * carGap(car, lead);
  if ((car.s - max) * car.dir <= 0) return;
  car.s = max;
  car.v = Math.min(car.v, lead.v);
}

const PER = 6;
const WHEELS = 64;

export class Traffic {
  readonly cars: Car[] = [];
  private meshes: THREE.InstancedMesh[];
  /** Modèles allégés (≈ 6 200 triangles au lieu de 40 000), mêmes matériaux. */
  private far: THREE.InstancedMesh[];
  /** Roues : jantes alliage (0) et enjoliveurs (1). */
  private wheels: THREE.InstancedMesh[];
  private night = { value: 0 };
  /** Ombres de contact (0.23.94). */
  private shade: THREE.InstancedMesh;
  private rnd = mulberry32(911);
  private nextSame: number;
  private nextOpp: number;
  private pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  private ahead: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  private turn = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private col = new THREE.Color();
  /** Distance (m) de la voiture la plus proche du cycliste (son). */
  nearest = Infinity;

  /** `rate` : voitures par minute et par sens (≈ 0,6 en campagne, 1,5 en ville). `bus` : autocars permis. */
  constructor(
    private c: Course,
    scene: THREE.Scene,
    private rate: number,
    shadows: boolean,
    private bus = true,
    gloss = true,
  ) {
    this.meshes = vehicleGeometries().map((g, k) => {
      const mesh = new THREE.InstancedMesh(g, vehicleMaterial(this.night, VEHICLES[k], gloss), PER);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      mesh.name = 'voitures';
      for (let k = 0; k < PER; k++) mesh.setColorAt(k, this.col.set(0xffffff));
      scene.add(mesh);
      return mesh;
    });
    const lite = parkedGeometries();
    this.far = this.meshes.map((m, k) => {
      const f = new THREE.InstancedMesh(lite[k], m.material, PER);
      f.count = 0;
      f.frustumCulled = false;
      f.castShadow = shadows;
      f.name = 'voitures-loin';
      for (let j = 0; j < PER; j++) f.setColorAt(j, this.col.set(0xffffff));
      scene.add(f);
      return f;
    });
    const wm = vehicleMaterial(this.night, null, false);
    this.wheels = [false, true].map((hub) => {
      const w = new THREE.InstancedMesh(wheelGeometry(hub), wm, WHEELS);
      w.count = 0;
      w.frustumCulled = false;
      w.castShadow = shadows;
      w.name = 'roues';
      scene.add(w);
      return w;
    });
    const cs = contactShade();
    this.shade = new THREE.InstancedMesh(cs.geo, cs.mat, 12);
    this.shade.count = 0;
    this.shade.frustumCulled = false;
    this.shade.renderOrder = 1;
    this.shade.name = 'voitures-ombre';
    scene.add(this.shade);
    this.nextSame = 20 + this.rnd() * 40;
    this.nextOpp = 8 + this.rnd() * 30;
  }

  /** Feux allumés (0 jour … 1 nuit). */
  setNight(k: number): void {
    this.night.value = k;
  }

  private spawn(dir: number, user: number): void {
    if (this.cars.length >= 12) return;
    const kind = pickModel(this.rnd(), this.bus);
    const md = VEHICLES[kind];
    const cruise = md.cruise + this.rnd() * 6;
    const color = md.colors[Math.floor(this.rnd() * md.colors.length)];
    this.cars.push({ s: dir > 0 ? user - 420 : user + 480, dir, cruise, v: cruise, lane: dir > 0 ? CAR_LANE : -CAR_LANE, kind, color, half: md.half, spin: 0 });
  }

  /**
   * `view` (0.22.6) : caméra et volume de vue. Une voiture hors du champ (sphère de 8 m : son ombre
   * comprise) n'est pas envoyée ; au-delà de `CAR_NEAR`, modèle allégé.
   */
  update(dt: number, user: { d: number; lane: number; v: number }, view?: { pos: THREE.Vector3; frustum: THREE.Frustum }): void {
    const L = this.c.length;
    const ud = user.d;
    this.nextSame -= dt;
    this.nextOpp -= dt;
    const gap = () => (60 / Math.max(0.05, this.rate)) * (0.4 + this.rnd() * 1.2);
    if (this.nextSame <= 0) {
      this.spawn(1, ud);
      this.nextSame = gap();
    }
    if (this.nextOpp <= 0) {
      this.spawn(-1, ud);
      this.nextOpp = gap();
    }
    const rel = (s: number) => {
      let r = (((s - ud) % L) + L) % L;
      if (r > L / 2) r -= L;
      return r;
    };
    const oncoming = this.cars.some((k) => k.dir < 0 && rel(k.s) > -10 && rel(k.s) < 140);
    const counts = this.meshes.map(() => 0);
    const countsF = this.meshes.map(() => 0);
    const nw = [0, 0];
    let ns = 0;
    this.nearest = Infinity;
    // Distance ramenée près de celle du cycliste (le tracé boucle), puis le véhicule de tête de
    // chaque sens en dernier : la boucle descendante le traite avant ceux qui le suivent.
    for (const car of this.cars) car.s = ud + rel(car.s);
    this.cars.sort((a, b) => a.s * a.dir - b.s * b.dir);
    const leads: (Car | undefined)[] = [];
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const car = this.cars[k];
      const lead = leads[car.dir > 0 ? 0 : 1];
      const bend = this.c.bendLimit(car.s, car.dir, 'car');
      stepCar(car, user, oncoming, dt, lead ? Math.min(bend, followLimit(car, lead)) : bend);
      if (lead) keepBehind(car, lead);
      leads[car.dir > 0 ? 0 : 1] = car;
      const r2 = rel(car.s);
      if ((car.dir > 0 && r2 > 520) || (car.dir < 0 && r2 < -520) || Math.abs(r2) > 600) {
        this.cars.splice(k, 1);
        continue;
      }
      this.nearest = Math.min(this.nearest, Math.hypot(r2, car.lane - user.lane));
      const md = VEHICLES[car.kind];
      const c = this.c;
      c.at(car.s, this.pt);
      const x = this.pt.x - this.pt.dz * car.lane;
      const z = this.pt.z + this.pt.dx * car.lane;
      let near = true;
      if (view) {
        if (!view.frustum.intersectsSphere(_sph.set(this.p.set(x, this.pt.y + 1, z), 8))) continue;
        near = Math.hypot(x - view.pos.x, z - view.pos.z) < CAR_NEAR;
      }
      const mesh = near ? this.meshes[car.kind] : this.far[car.kind];
      const idx = (near ? counts : countsF)[car.kind]++;
      if (idx >= PER) continue;
      this.e.set(-Math.atan((this.pt.grade * c.vis) / 100) * car.dir, Math.atan2(this.pt.dx, this.pt.dz) + (car.dir < 0 ? Math.PI : 0) + carYaw(car), 0, 'YXZ'); // tangage dans le repère de la voiture (sinon un essieu s'enfonçait en côte)
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(x, this.pt.y + 0.02, z), this.q, this.one);
      mesh.setMatrixAt(idx, this.m);
      mesh.setColorAt(idx, this.col.set(car.color));
      if (ns < 12) this.shade.setMatrixAt(ns++, shadeMatrix(this.w, md, this.m));
      // Roues : rotation autour de x selon la distance parcourue.
      const ang = (car.spin ?? 0) / md.wheelR;
      const wk = md.hubcap ? 1 : 0;
      const front = Math.max(...md.axles);
      c.at(car.s + car.dir * 5, this.ahead);
      // Cap dans le sens de la route : le décalage de π du sens inverse s'annule dans la différence.
      const h0 = Math.atan2(this.pt.dx * car.dir, this.pt.dz * car.dir);
      const h1 = Math.atan2(this.ahead.dx * car.dir, this.ahead.dz * car.dir);
      this.turn.makeRotationY(steerAngle(h0, h1, 5, front - Math.min(...md.axles)) + carYaw(car));
      for (const az of md.axles) for (const sx of [-1, 1]) {
        if (nw[wk] >= WHEELS) break;
        this.w.makeRotationX(ang);
        this.w.scale(this.p.set(md.wheelR * 0.62, md.wheelR, md.wheelR));
        if (az === front) this.w.premultiply(this.turn);
        this.w.setPosition(sx * md.track, md.wheelR, az);
        this.wheels[wk].setMatrixAt(nw[wk]++, this.w.premultiply(this.m));
      }
    }
    // 0.22.0 : modèle absent de la route = lot masqué (il coûtait un appel au rendu et un à l'ombre
    // sans rien dessiner) ; rien n'est renvoyé à la carte graphique.
    [...this.meshes, ...this.far].forEach((mesh, j) => {
      const k = j % this.meshes.length;
      mesh.count = Math.min(PER, (j < this.meshes.length ? counts : countsF)[k]);
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) return;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    this.shade.count = ns;
    this.shade.visible = ns > 0;
    if (ns > 0) this.shade.instanceMatrix.needsUpdate = true;
    this.wheels.forEach((w, k) => {
      w.count = nw[k];
      w.visible = w.count > 0;
      if (w.visible) w.instanceMatrix.needsUpdate = true;
    });
  }
}

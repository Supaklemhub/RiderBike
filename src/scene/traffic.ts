// RiderBike — circulation (0.6.16) : voitures et camionnettes qui doublent le cycliste en s'écartant
// largement, et d'autres en sens inverse. Elles apparaissent loin derrière ou loin devant et
// disparaissent au-delà de 500 m : seules quelques-unes existent à la fois.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Course, CoursePoint } from './course';
import { mulberry32 } from './noise';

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
}

/** Voie normale : à droite dans son sens (France). */
export const CAR_LANE = 1.7;
/** Écart latéral minimal en doublant un cycliste (1,5 m réglementaire + demi-largeur de voiture). */
const PASS_GAP = 2.4;

/**
 * Pas d'une voiture (pur, testé) : elle roule à sa vitesse ; en arrivant sur le cycliste, elle se
 * décale à gauche, ou ralentit derrière lui si une voiture arrive en face.
 */
export function stepCar(car: Car, user: { d: number; lane: number; v: number }, oncomingNear: boolean, dt: number): void {
  let want = car.cruise;
  let lane = car.dir > 0 ? CAR_LANE : -CAR_LANE;
  if (car.dir > 0) {
    const gap = user.d - car.s; // > 0 : le cycliste est devant
    if (gap > -12 && gap < 45) {
      if (oncomingNear && gap > 8) {
        // Attend derrière le cycliste.
        want = Math.min(want, Math.max(user.v, (gap - 12) * 0.6 + user.v));
      } else {
        lane = Math.min(lane, user.lane - PASS_GAP);
        if (gap > 0) want = Math.min(want, 15);
      }
    }
  }
  const acc = want > car.v ? 2.2 : 4.5;
  car.v += Math.sign(want - car.v) * Math.min(Math.abs(want - car.v), acc * dt);
  car.s += car.dir * car.v * dt;
  car.lane += (lane - car.lane) * Math.min(1, dt * 1.2);
}

/** Voiture simple (≈ 120 triangles) : caisse colorée (couleur d'instance), vitres, roues, feux. */
function carGeometry(van: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, r: number, gr: number, b: number) => {
    const ni = g.index ? g.toNonIndexed() : g;
    ni.deleteAttribute('uv');
    const n = ni.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) col.set([r, gr, b], k * 3);
    ni.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(ni);
  };
  const L = van ? 4.9 : 4.2;
  const W = van ? 1.9 : 1.75;
  // Caisse (blanc = couleur d'instance), bas de caisse sombre.
  add(new THREE.BoxGeometry(W, 0.62, L).translate(0, 0.62, 0), 1, 1, 1);
  add(new THREE.BoxGeometry(W + 0.02, 0.16, L + 0.02).translate(0, 0.3, 0), 0.08, 0.08, 0.09);
  if (van) {
    add(new THREE.BoxGeometry(W - 0.04, 1.0, L * 0.72).translate(0, 1.43, -L * 0.12), 1, 1, 1);
    add(new THREE.BoxGeometry(W - 0.02, 0.5, 0.05).translate(0, 1.4, L * 0.24 + 0.02), 0.05, 0.07, 0.09);
    const ws = new THREE.BoxGeometry(W - 0.1, 0.55, 0.9).translate(0, 1.2, L * 0.33);
    add(ws, 0.06, 0.08, 0.1);
  } else {
    // Habitacle vitré, toit de la couleur de la caisse.
    add(new THREE.BoxGeometry(W - 0.12, 0.46, L * 0.5).translate(0, 1.16, -L * 0.06), 0.06, 0.08, 0.1);
    add(new THREE.BoxGeometry(W - 0.14, 0.05, L * 0.46).translate(0, 1.41, -L * 0.07), 1, 1, 1);
  }
  // Feux avant (clairs) et arrière (rouges).
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.32, 0.12, 0.04).translate(sx * (W / 2 - 0.25), 0.76, L / 2 + 0.01), 1.4, 1.35, 1.2);
    add(new THREE.BoxGeometry(0.3, 0.12, 0.04).translate(sx * (W / 2 - 0.24), 0.78, -L / 2 - 0.01), 0.75, 0.05, 0.05);
  }
  // Roues.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10).rotateZ(Math.PI / 2).translate(sx * (W / 2 - 0.06), 0.33, sz * L * 0.32), 0.05, 0.05, 0.05);
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

const COLORS = [0xe9e9e9, 0x1b1d22, 0x8d9299, 0xb3122a, 0x1d3f8a, 0x4f5a63, 0xd8d2c4, 0x0f5c46, 0xc9c9c9, 0x6b1f2a];

export class Traffic {
  readonly cars: Car[] = [];
  private meshes: THREE.InstancedMesh[];
  private rnd = mulberry32(911);
  private nextSame: number;
  private nextOpp: number;
  private pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private col = new THREE.Color();
  /** Distance (m) de la voiture la plus proche du cycliste (son). */
  nearest = Infinity;

  /** `rate` : voitures par minute et par sens (≈ 0,6 en campagne, 1,5 en ville). */
  constructor(
    private c: Course,
    scene: THREE.Scene,
    private rate: number,
    shadows: boolean,
  ) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.meshes = [carGeometry(false), carGeometry(true)].map((g) => {
      const mesh = new THREE.InstancedMesh(g, mat, 8);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      mesh.name = 'voitures';
      for (let k = 0; k < 8; k++) mesh.setColorAt(k, this.col.set(0xffffff));
      scene.add(mesh);
      return mesh;
    });
    this.nextSame = 20 + this.rnd() * 40;
    this.nextOpp = 8 + this.rnd() * 30;
  }

  private spawn(dir: number, user: number): void {
    if (this.cars.length >= 12) return;
    const van = this.rnd() < 0.22 ? 1 : 0;
    const cruise = (van ? 14 : 16) + this.rnd() * 6;
    this.cars.push({ s: dir > 0 ? user - 420 : user + 480, dir, cruise, v: cruise, lane: dir > 0 ? CAR_LANE : -CAR_LANE, kind: van, color: COLORS[Math.floor(this.rnd() * COLORS.length)] });
  }

  update(dt: number, user: { d: number; lane: number; v: number }): void {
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
    const counts = [0, 0];
    this.nearest = Infinity;
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const car = this.cars[k];
      // Distance ramenée près de celle du cycliste (le tracé boucle).
      car.s = ud + rel(car.s);
      stepCar(car, user, oncoming, dt);
      const r2 = rel(car.s);
      if ((car.dir > 0 && r2 > 520) || (car.dir < 0 && r2 < -520) || Math.abs(r2) > 600) {
        this.cars.splice(k, 1);
        continue;
      }
      this.nearest = Math.min(this.nearest, Math.hypot(r2, car.lane - user.lane));
      const mesh = this.meshes[car.kind];
      const idx = counts[car.kind]++;
      if (idx >= 8) continue;
      const c = this.c;
      c.at(car.s, this.pt);
      const x = this.pt.x - this.pt.dz * car.lane;
      const z = this.pt.z + this.pt.dx * car.lane;
      this.e.set(-Math.atan((this.pt.grade * c.vis) / 100) * car.dir, Math.atan2(this.pt.dx, this.pt.dz) + (car.dir < 0 ? Math.PI : 0), 0);
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(x, this.pt.y + 0.02, z), this.q, this.one);
      mesh.setMatrixAt(idx, this.m);
      mesh.setColorAt(idx, this.col.set(car.color));
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = Math.min(8, counts[k]);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }
}

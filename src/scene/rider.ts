// RiderBike — cycliste et vélo générés par le code (avatar v1).
// Pédalage : cinématique inverse à deux segments (cuisse, jambe) vers la pédale, à la cadence réelle.
// Repère local : avant = +z, haut = +y, droite = −x.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WHEEL_R = 0.34;
const CRANK = 0.17;
const BB = new THREE.Vector3(0, 0.28, -0.06);
const THIGH = 0.45;
const SHIN = 0.46;

export interface RiderColors {
  jersey: number;
  jerseyAccent: number;
  bib: number;
  skin: number;
  helmet: number;
  frame: number;
  frameAccent: number;
}

export const DEFAULT_COLORS: RiderColors = {
  jersey: 0x1f5fbf,
  jerseyAccent: 0xf2f2f2,
  bib: 0x15161a,
  skin: 0xd9a37e,
  helmet: 0xf4f4f4,
  frame: 0x1b1d22,
  frameAccent: 0xd23c2a,
};

/** Cylindre unitaire (axe y, de 0 à 1) à étirer entre deux points. */
function tube(r0: number, r1 = r0, seg = 8): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r1, r0, 1, seg, 1).translate(0, 0.5, 0);
}

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();

/** Place un objet « tube » entre a et b. */
function span(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  tmp.subVectors(b, a);
  const l = tmp.length();
  o.position.copy(a);
  o.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l || 1));
  o.scale.set(1, l, 1);
}

/** Géométrie d'un tube fixe entre deux points (pour les fusions). */
function staticTube(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, seg = 8): THREE.BufferGeometry {
  const g = tube(r0, r1, seg);
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()), new THREE.Vector3(1, d.length(), 1));
  return g.applyMatrix4(m);
}

function wheel(rim: THREE.Material, tire: THREE.Material, spokeMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const t = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.014, 0.014, 8, 40).rotateY(Math.PI / 2), tire);
  const r = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.04, 0.012, 6, 40).rotateY(Math.PI / 2), rim);
  const spokes: THREE.BufferGeometry[] = [];
  const hub = new THREE.Vector3();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const side = i % 2 ? 0.025 : -0.025;
    spokes.push(staticTube(new THREE.Vector3(side, 0, 0), new THREE.Vector3(0, Math.cos(a) * (WHEEL_R - 0.05), Math.sin(a) * (WHEEL_R - 0.05)), 0.0018, 0.0018, 3));
  }
  spokes.push(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10).rotateZ(Math.PI / 2).translate(hub.x, hub.y, hub.z));
  const s = new THREE.Mesh(mergeGeometries(spokes)!, spokeMat);
  g.add(t, r, s);
  for (const m of [t, r, s]) m.castShadow = true;
  return g;
}

export class Rider {
  readonly group = new THREE.Group();
  private rear: THREE.Group;
  private front: THREE.Group;
  private crank = new THREE.Group();
  private legs: { thigh: THREE.Mesh; shin: THREE.Mesh; foot: THREE.Mesh; hip: THREE.Vector3; side: number }[] = [];
  private torso = new THREE.Group();
  private angle = 0;
  private wheelAngle = 0;

  constructor(colors: RiderColors = DEFAULT_COLORS) {
    const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const frameMat = std(colors.frame, 0.35, 0.3);
    const accentMat = std(colors.frameAccent, 0.4, 0.2);
    const metal = std(0xb8bcc2, 0.3, 0.9);
    const tireMat = std(0x111111, 0.9);
    const jersey = std(colors.jersey, 0.75);
    const jerseyAccent = std(colors.jerseyAccent, 0.75);
    const bib = std(colors.bib, 0.7);
    const skin = std(colors.skin, 0.65);
    const helmet = std(colors.helmet, 0.35, 0.1);
    const black = std(0x151515, 0.5);

    // --- Vélo
    const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const rearAxle = P(0, WHEEL_R, -0.5);
    const frontAxle = P(0, WHEEL_R, 0.5);
    const seatCluster = P(0, 0.8, -0.22);
    const headTop = P(0, 0.8, 0.36);
    const headBottom = P(0, 0.64, 0.4);
    const frame: THREE.BufferGeometry[] = [
      staticTube(seatCluster, headTop, 0.019),
      staticTube(BB, headBottom, 0.026, 0.022),
      staticTube(BB, seatCluster, 0.02),
      staticTube(headBottom, headTop, 0.024),
    ];
    for (const s of [-1, 1]) {
      frame.push(staticTube(BB, P(0.06 * s, WHEEL_R, -0.5), 0.011));
      frame.push(staticTube(seatCluster, P(0.06 * s, WHEEL_R, -0.5), 0.009));
      frame.push(staticTube(headBottom, P(0.05 * s, WHEEL_R, 0.5), 0.012, 0.009));
    }
    const frameMesh = new THREE.Mesh(mergeGeometries(frame)!, frameMat);
    const decal = new THREE.Mesh(staticTube(BB.clone().lerp(headBottom, 0.35), BB.clone().lerp(headBottom, 0.75), 0.0275, 0.0265), accentMat);
    const cockpit = new THREE.Mesh(
      mergeGeometries([
        staticTube(P(0, 0.78, -0.24), P(0, 0.92, -0.27), 0.013), // tige de selle
        staticTube(headTop, P(0, 0.86, 0.46), 0.015), // potence
        staticTube(P(0.21, 0.86, 0.46), P(-0.21, 0.86, 0.46), 0.012), // cintre
        staticTube(P(0.21, 0.86, 0.46), P(0.21, 0.88, 0.54), 0.014), // cocottes
        staticTube(P(-0.21, 0.86, 0.46), P(-0.21, 0.88, 0.54), 0.014),
        staticTube(P(0.21, 0.86, 0.46), P(0.21, 0.74, 0.5), 0.012), // drops
        staticTube(P(-0.21, 0.86, 0.46), P(-0.21, 0.74, 0.5), 0.012),
        new THREE.BoxGeometry(0.13, 0.04, 0.27).translate(0, 0.94, -0.27), // selle
      ])!,
      black,
    );
    this.rear = wheel(metal, tireMat, metal);
    this.rear.position.copy(rearAxle);
    this.front = wheel(metal, tireMat, metal);
    this.front.position.copy(frontAxle);
    // Pédalier : plateau + manivelles + pédales (tournent ensemble autour de l'axe x).
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 28).rotateY(Math.PI / 2).translate(-0.06, 0, 0), metal);
    const crankGeo = mergeGeometries([
      new THREE.BoxGeometry(0.018, 0.035, CRANK + 0.03).translate(-0.085, 0, CRANK / 2),
      new THREE.BoxGeometry(0.018, 0.035, CRANK + 0.03).translate(0.085, 0, -CRANK / 2),
      new THREE.CylinderGeometry(0.014, 0.014, 0.19, 8).rotateZ(Math.PI / 2),
    ])!;
    this.crank.add(ring, new THREE.Mesh(crankGeo, black));
    this.crank.position.copy(BB);
    const chain = new THREE.Mesh(
      mergeGeometries([staticTube(P(-0.06, BB.y + 0.1, BB.z), P(-0.06, WHEEL_R + 0.04, -0.5), 0.004), staticTube(P(-0.06, BB.y - 0.1, BB.z), P(-0.06, WHEEL_R - 0.04, -0.5), 0.004)])!,
      metal,
    );
    this.group.add(frameMesh, decal, cockpit, this.rear, this.front, this.crank, chain);

    // --- Cycliste
    const hipY = 0.99;
    const hipZ = -0.26;
    const pelvis = P(0, hipY, hipZ);
    const shoulders = P(0, 1.33, 0.16);
    // Buste incliné : capsule du bassin aux épaules.
    const torsoGeo = new THREE.CapsuleGeometry(0.15, 1, 6, 12);
    const torsoMesh = new THREE.Mesh(torsoGeo, jersey);
    const td = new THREE.Vector3().subVectors(shoulders, pelvis);
    const tl = td.length();
    torsoMesh.geometry = new THREE.CapsuleGeometry(0.15, tl - 0.1, 6, 12).scale(1.25, 1, 0.85);
    torsoMesh.position.copy(pelvis).addScaledVector(td, 0.5);
    torsoMesh.quaternion.setFromUnitVectors(UP, td.clone().normalize());
    const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.152, tl * 0.25, 6, 12).scale(1.26, 1, 0.86), jerseyAccent);
    stripe.position.copy(pelvis).addScaledVector(td, 0.62);
    stripe.quaternion.copy(torsoMesh.quaternion);
    const shorts = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8).scale(1.2, 0.8, 1.2), bib);
    shorts.position.copy(pelvis).add(P(0, 0.02, 0));
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.12, 8), skin);
    neck.position.copy(shoulders).add(P(0, 0.08, 0.06));
    neck.rotation.x = 0.9;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12).scale(0.9, 1, 1.05), skin);
    head.position.copy(shoulders).add(P(0, 0.15, 0.14));
    const helmetMesh = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.95, 0.9, 1.3), helmet);
    helmetMesh.position.copy(head.position).add(P(0, 0.02, -0.02));
    helmetMesh.rotation.x = 0.25;
    const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.03), black);
    glasses.position.copy(head.position).add(P(0, 0.01, 0.1));
    this.torso.add(torsoMesh, stripe, shorts, neck, head, helmetMesh, glasses);
    // Bras : épaule → coude → main sur les cocottes.
    for (const s of [-1, 1]) {
      const sh = P(0.17 * s, shoulders.y - 0.03, shoulders.z);
      const hand = P(0.21 * s, 0.9, 0.52);
      const elbow = sh.clone().lerp(hand, 0.5).add(P(0.04 * s, -0.04, -0.06));
      const upper = new THREE.Mesh(tube(0.05, 0.045), jersey);
      span(upper, sh, elbow);
      const fore = new THREE.Mesh(tube(0.04, 0.035), skin);
      span(fore, elbow, hand);
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), black);
      glove.position.copy(hand);
      this.torso.add(upper, fore, glove);
    }
    this.group.add(this.torso);
    // Jambes (mises à jour à chaque image).
    for (const s of [-1, 1]) {
      const thigh = new THREE.Mesh(tube(0.075, 0.055), bib);
      const shin = new THREE.Mesh(tube(0.05, 0.035), skin);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.06, 0.24), std(0xeeeeee, 0.5));
      this.group.add(thigh, shin, foot);
      this.legs.push({ thigh, shin, foot, hip: P(0.09 * s, hipY, hipZ), side: s });
    }
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    this.update(0, 0, 0);
  }

  /** Avance le pédalage (cadence en tr/min) et les roues (vitesse en km/h). */
  update(dt: number, cadenceRpm: number, speedKmh: number): void {
    this.angle = (this.angle + (cadenceRpm / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
    this.wheelAngle = (this.wheelAngle + (speedKmh / 3.6 / WHEEL_R) * dt) % (Math.PI * 2);
    this.rear.rotation.x = this.wheelAngle;
    this.front.rotation.x = this.wheelAngle;
    this.crank.rotation.x = this.angle;
    const knee = new THREE.Vector3();
    const ankle = new THREE.Vector3();
    for (const leg of this.legs) {
      // Pédale droite (côté −x) à l'angle a, gauche à a + π.
      const a = this.angle + (leg.side < 0 ? 0 : Math.PI);
      const pedal = new THREE.Vector3(0.12 * leg.side, BB.y - Math.sin(a) * CRANK, BB.z + Math.cos(a) * CRANK);
      ankle.copy(pedal).add(new THREE.Vector3(0, 0.07, -0.05));
      // IK à deux segments dans le plan vertical, genou vers l'avant.
      const hip = leg.hip;
      const d = new THREE.Vector3().subVectors(ankle, hip);
      const len = Math.min(d.length(), (THIGH + SHIN) * 0.999);
      const u = d.normalize();
      const cosA = (THIGH * THIGH + len * len - SHIN * SHIN) / (2 * THIGH * len);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      // Perpendiculaire à u dans le plan (y, z), orientée vers l'avant (+z).
      let ny = -u.z;
      let nz = u.y;
      if (nz < 0) {
        ny = -ny;
        nz = -nz;
      }
      knee.set(hip.x, hip.y + THIGH * (u.y * cosA + ny * sinA), hip.z + THIGH * (u.z * cosA + nz * sinA));
      ankle.copy(hip).addScaledVector(u, len);
      span(leg.thigh, hip, knee);
      span(leg.shin, knee, ankle);
      leg.foot.position.copy(pedal).add(new THREE.Vector3(0, 0.03, 0.02));
    }
    // Léger balancement du buste avec le pédalage.
    this.torso.rotation.z = Math.sin(this.angle * 2) * 0.012;
  }
}

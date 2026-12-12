// RiderBike — parcours en boucle généré (lot 2) : tracé, altitude lissée, pente.
// Sert à la fois au monde 3D et au calcul de la vitesse. Déterministe (même graine = même parcours).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { fbm, valueNoise } from './noise';

/** Relief naturel de grande échelle (avant mise à l'échelle). */
export function naturalHeight(x: number, z: number): number {
  return (fbm(x / 1100 + 10, z / 1100 + 3, 3) - 0.5) * 160;
}

export interface CoursePoint {
  x: number;
  y: number;
  z: number;
  /** Direction de la route (vecteur unitaire au sol). */
  dx: number;
  dz: number;
  /** Pente en %. */
  grade: number;
}

export class Course {
  readonly n: number;
  readonly ds: number;
  readonly length: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly grade: Float32Array;
  /** Facteur appliqué au relief pour obtenir des pentes réalistes. */
  readonly heightScale: number;
  readonly climb: number;
  readonly minY: number;
  readonly maxY: number;
  readonly maxGrade: number;

  constructor(seed = 1, radius = 1750, maxGrade = 7) {
    const pts: THREE.Vector3[] = [];
    const k = 26;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      const r = radius * (1 + (valueNoise(i * 0.61 + seed * 7.3, 3.1) - 0.5) * 0.55);
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r * 0.8));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const len = curve.getLength();
    this.n = Math.round(len / 2);
    this.ds = len / this.n;
    this.length = len;
    const spaced = curve.getSpacedPoints(this.n);
    this.x = new Float32Array(this.n);
    this.y = new Float32Array(this.n);
    this.z = new Float32Array(this.n);
    this.grade = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.x[i] = spaced[i].x;
      this.z[i] = spaced[i].z;
      this.y[i] = naturalHeight(spaced[i].x, spaced[i].z);
    }
    // Lissage circulaire (moyenne glissante sur ~240 m, deux passes) : une route ne suit pas chaque bosse.
    for (let pass = 0; pass < 2; pass++) this.smooth(60);
    // Pentes réalistes : on met le relief à l'échelle pour une pente maximale donnée.
    let mg = 0;
    for (let i = 0; i < this.n; i++) mg = Math.max(mg, Math.abs(this.rawGrade(i)));
    this.heightScale = mg > 0 ? maxGrade / mg : 1;
    let minY = Infinity;
    let maxY = -Infinity;
    let climb = 0;
    for (let i = 0; i < this.n; i++) {
      this.y[i] *= this.heightScale;
      minY = Math.min(minY, this.y[i]);
      maxY = Math.max(maxY, this.y[i]);
    }
    let maxG = 0;
    for (let i = 0; i < this.n; i++) {
      this.grade[i] = this.rawGrade(i);
      maxG = Math.max(maxG, Math.abs(this.grade[i]));
      const dy = this.y[(i + 1) % this.n] - this.y[i];
      if (dy > 0) climb += dy;
    }
    this.minY = minY;
    this.maxY = maxY;
    this.climb = climb;
    this.maxGrade = maxG;
  }

  private smooth(half: number): void {
    const n = this.n;
    const src = Float32Array.from(this.y);
    let sum = 0;
    for (let j = -half; j <= half; j++) sum += src[(j + n) % n];
    for (let i = 0; i < n; i++) {
      this.y[i] = sum / (2 * half + 1);
      sum += src[(i + half + 1) % n] - src[(i - half + n) % n];
    }
  }

  private rawGrade(i: number): number {
    const n = this.n;
    return ((this.y[(i + 1) % n] - this.y[(i - 1 + n) % n]) / (2 * this.ds)) * 100;
  }

  /** Hauteur du relief naturel mise à la même échelle que la route. */
  terrain(x: number, z: number): number {
    return naturalHeight(x, z) * this.heightScale;
  }

  /** Point du parcours à une distance donnée (m), avec interpolation. */
  at(d: number, out: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 }): CoursePoint {
    const n = this.n;
    const u = ((((d % this.length) + this.length) % this.length) / this.ds);
    const i = Math.floor(u) % n;
    const j = (i + 1) % n;
    const f = u - Math.floor(u);
    out.x = this.x[i] + (this.x[j] - this.x[i]) * f;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * f;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * f;
    out.grade = this.grade[i] + (this.grade[j] - this.grade[i]) * f;
    // Direction continue (pas de paliers d'un échantillon à l'autre) : différence des positions à ±4 m.
    const ax = this.px(u - 2);
    const az = this.pz(u - 2);
    const dx = this.px(u + 2) - ax;
    const dz = this.pz(u + 2) - az;
    const l = Math.hypot(dx, dz) || 1;
    out.dx = dx / l;
    out.dz = dz / l;
    return out;
  }

  private px(u: number): number {
    return this.lerp(this.x, u);
  }

  private pz(u: number): number {
    return this.lerp(this.z, u);
  }

  private lerp(arr: Float32Array, u: number): number {
    const n = this.n;
    const f = Math.floor(u);
    const i = ((f % n) + n) % n;
    const j = (i + 1) % n;
    return arr[i] + (arr[j] - arr[i]) * (u - f);
  }

  /** Pente moyenne sur les `ahead` mètres à venir. */
  gradeAhead(d: number, ahead: number): number {
    const a = this.at(d).y;
    const b = this.at(d + ahead).y;
    return ((b - a) / ahead) * 100;
  }
}

let shared: Course | null = null;
/** Parcours partagé (monde 3D et physique). */
export function course(): Course {
  if (!shared) shared = new Course();
  return shared;
}

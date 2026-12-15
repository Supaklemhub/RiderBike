// RiderBike — effets de vitesse par temps sec (0.8.9) : filets d'air sur les bords de l'image et
// petite vibration de la caméra. Coût minime : 70 segments mis à jour sur le CPU, un seul appel de rendu.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

const N = 70;

/** 0 sous `a`, 1 au-dessus de `b`, lissé entre les deux. */
export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Intensité des filets d'air (0–1) : à partir de 30 km/h, pleine vers 55 km/h ; un peu plus en
 * descente (pente négative), un peu moins sous la pluie (les gouttes font déjà l'effet).
 */
export function streakLevel(speedKmh: number, grade: number, rain: number): number {
  const base = smooth(30, 55, speedKmh) * 0.8 + smooth(-2, -8, grade) * smooth(25, 45, speedKmh) * 0.35;
  return Math.min(1, base) * (1 - 0.5 * Math.min(1, rain * 2));
}

/** Amplitude de la vibration de la caméra (m) selon la vitesse et la route. */
export function shakeAmp(speedKmh: number, rough: boolean): number {
  return smooth(12, 60, speedKmh) * (rough ? 0.007 : 0.0035);
}

export class SpeedFx {
  readonly lines: THREE.LineSegments;
  private pos = new Float32Array(N * 6);
  private seg: { r: number; a: number; z: number; len: number; k: number }[] = [];
  private mat: THREE.ShaderMaterial;
  private shake = new THREE.Vector3();

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) end[i * 2 + 1] = 1;
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uAlpha: { value: 0 } },
      vertexShader: `
        attribute float aEnd;
        varying float vEnd;
        varying float vFar;
        void main() {
          vEnd = aEnd;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFar = smoothstep(-34.0, -6.0, mv.z) * smoothstep(-0.8, -3.0, mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uAlpha;
        varying float vEnd;
        varying float vFar;
        void main() {
          // Tête nette, queue qui s'efface ; rien tout près ni très loin.
          gl_FragColor = vec4(vec3(0.92, 0.95, 1.0), uAlpha * vEnd * vFar);
        }`,
    });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.matrixAutoUpdate = false;
    this.lines.renderOrder = 20;
    this.lines.visible = false;
    for (let i = 0; i < N; i++) this.seg.push(this.spawn(true));
  }

  /** Segment dans le repère de la caméra : couronne autour de l'axe de visée (le centre reste dégagé). */
  private spawn(anywhere: boolean): { r: number; a: number; z: number; len: number; k: number } {
    return {
      a: Math.random() * Math.PI * 2,
      r: 0.55 + Math.random() * 0.45,
      z: anywhere ? 3 + Math.random() * 31 : 30 + Math.random() * 6,
      len: 1.4 + Math.random() * 2.2,
      k: 0.6 + Math.random() * 0.8,
    };
  }

  /**
   * @param cam caméra (après placement) ; la vibration lui est ajoutée ici.
   * @param fly survol : rien.
   */
  update(dt: number, cam: THREE.PerspectiveCamera, speedKmh: number, grade: number, rain: number, rough: boolean, fly: boolean, time: number): void {
    // Vibration : somme de sinus à 11, 17 et 23 Hz, plus marquée sur les petites routes.
    const amp = fly ? 0 : shakeAmp(speedKmh, rough);
    cam.updateMatrixWorld();
    if (amp > 0) {
      this.shake.set(
        Math.sin(time * 71) * 0.5 + Math.sin(time * 107) * 0.5,
        Math.sin(time * 89 + 1.3) * 0.6 + Math.sin(time * 144 + 0.4) * 0.4,
        0,
      ).multiplyScalar(amp).applyQuaternion(cam.quaternion);
      cam.position.add(this.shake);
      cam.updateMatrixWorld();
    }
    const level = fly ? 0 : streakLevel(speedKmh, grade, rain);
    this.mat.uniforms.uAlpha.value = level * 0.5;
    this.lines.visible = level > 0.01;
    if (!this.lines.visible) return;
    this.lines.matrix.copy(cam.matrixWorld);
    this.lines.matrixWorld.copy(cam.matrixWorld);
    const v = speedKmh / 3.6;
    // Filets un peu plus rapides que le décor, longueur selon la vitesse.
    const stretch = 0.09 * v;
    for (let i = 0; i < N; i++) {
      const s = this.seg[i];
      s.z -= v * 1.25 * s.k * dt;
      if (s.z < 1.5) this.seg[i] = this.spawn(false);
      const t = this.seg[i];
      const rr = t.r * t.z * 0.62;
      const x = Math.cos(t.a) * rr;
      const y = Math.sin(t.a) * rr * 0.7;
      const L = t.len + stretch;
      const o = i * 6;
      // Queue (loin) puis tête (près) : aEnd 0 → 1.
      this.pos[o] = x;
      this.pos[o + 1] = y;
      this.pos[o + 2] = -(t.z + L);
      this.pos[o + 3] = x;
      this.pos[o + 4] = y;
      this.pos[o + 5] = -t.z;
    }
    (this.lines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}

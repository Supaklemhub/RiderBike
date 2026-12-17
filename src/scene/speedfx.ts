// RiderBike — effets de vitesse par temps sec : poussières et graines en suspension que le cycliste
// traverse, étirées en traînées floues (flou de bougé), vignette sombre sur les bords et petite
// vibration de la caméra (0.9.7 ; 0.8.9 : filets d'un pixel). Faces des deux côtés : le sens des triangles dépend de la direction de la traînée à l'écran. Deux appels de rendu.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

const N = 64;
const FWD = new THREE.Vector3(0, 0, -1);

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
  /** Poussières et vignette, à ajouter à la scène. */
  readonly group = new THREE.Group();
  private specks: THREE.Mesh;
  private vignette: THREE.Mesh;
  private pos = new Float32Array(N * 4 * 3);
  private seg: { x: number; y: number; z: number; r: number; k: number }[] = [];
  private mat: THREE.ShaderMaterial;
  private vigMat: THREE.ShaderMaterial;
  private shake = new THREE.Vector3();
  /** Axe de fuite (repère de la caméra) : vers le cycliste, lissé. */
  private flow = new THREE.Vector3(0, 0, -1);
  private rot = new THREE.Quaternion();
  private inv = new THREE.Matrix4();
  private tmp = new THREE.Vector3();

  constructor() {
    // Une particule = 4 sommets à la même position (repère de la caméra) ; le shader les écarte en
    // une traînée entre la position actuelle et celle d'il y a `uSmear` s (flou de bougé).
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const corner = new Float32Array(N * 4 * 2);
    const size = new Float32Array(N * 4);
    const idx: number[] = [];
    for (let i = 0; i < N; i++) {
      const c = [-1, 0, 1, 0, -1, 1, 1, 1];
      corner.set(c, i * 8);
      const r = 0.012 + Math.random() * 0.02;
      size.fill(r, i * 4, i * 4 + 4);
      const o = i * 4;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      uniforms: { uAlpha: { value: 0 }, uSmear: { value: 0 }, uPx: { value: 1 / 900 }, uFlow: { value: new THREE.Vector3(0, 0, -1) } },
      vertexShader: `
        attribute vec2 aCorner;
        attribute float aSize;
        uniform float uSmear;
        uniform float uPx;
        uniform vec3 uFlow;
        varying vec2 vC;
        varying float vFade;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec4 a = projectionMatrix * mv;
          vec4 b = projectionMatrix * (mv + vec4(uFlow * uSmear, 0.0));
          vec2 sa = a.xy / a.w;
          vec2 sb = b.xy / b.w;
          vec2 d = sa - sb;
          float len = length(d);
          vec2 dir = len > 1e-5 ? d / len : vec2(0.0, 1.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          // Largeur à l'écran : taille réelle, au moins 1,5 pixel (pas de scintillement).
          float w = max(aSize * projectionMatrix[1][1] / a.w, 2.5 * uPx);
          vec2 p = mix(sb, sa, aCorner.y) + nrm * aCorner.x * w + dir * (aCorner.y * 2.0 - 1.0) * w;
          vC = vec2(aCorner.x, aCorner.y);
          // Rien tout près (devant l'objectif) ni loin ; plus discret quand la traînée est longue.
          // (smoothstep veut edge0 < edge1 : l'inverse n'est pas défini en GLSL.)
          vFade = smoothstep(-9.0, -5.0, mv.z) * (1.0 - smoothstep(-1.4, -0.5, mv.z)) * clamp(w * 4.0 / max(w * 4.0, len), 0.5, 1.0);
          gl_Position = vec4(p * a.w, a.z, a.w);
        }`,
      fragmentShader: `
        uniform float uAlpha;
        varying vec2 vC;
        varying float vFade;
        void main() {
          // Traînée douce : gaussienne en travers, tête plus dense que la queue.
          float across = exp(-vC.x * vC.x * 3.2);
          float along = smoothstep(0.0, 0.85, vC.y) * (1.0 - smoothstep(0.92, 1.0, vC.y) * 0.6);
          float a = uAlpha * vFade * across * along;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vec3(0.9, 0.87, 0.8), a);
        }`,
    });
    this.specks = new THREE.Mesh(g, this.mat);
    this.specks.frustumCulled = false;
    this.specks.matrixAutoUpdate = false;
    this.specks.renderOrder = 20;
    // Vignette : triangle couvrant l'écran, bords assombris selon la vitesse.
    const vg = new THREE.BufferGeometry();
    vg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.vigMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: { uAlpha: { value: 0 }, uAspect: { value: 1.6 } },
      vertexShader: `
        varying vec2 vP;
        void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform float uAlpha;
        uniform float uAspect;
        varying vec2 vP;
        void main() {
          vec2 p = vP * vec2(1.0, 1.0 / max(1.0, uAspect * 0.62));
          float e = smoothstep(0.45, 1.25, length(p));
          if (e * uAlpha < 0.003) discard;
          gl_FragColor = vec4(0.02, 0.025, 0.035, e * uAlpha);
        }`,
    });
    this.vignette = new THREE.Mesh(vg, this.vigMat);
    this.vignette.frustumCulled = false;
    this.vignette.renderOrder = 30;
    this.group.add(this.specks, this.vignette);
    this.group.visible = false;
    for (let i = 0; i < N; i++) this.seg.push(this.spawn(true));
  }

  /** Particule dans le repère de la caméra : tout autour du champ, sauf tout au centre (le cycliste). */
  private spawn(anywhere: boolean): { x: number; y: number; z: number; r: number; k: number } {
    const z = anywhere ? 1.5 + Math.random() * 7.5 : 7 + Math.random() * 2;
    const a = Math.random() * Math.PI * 2;
    const r = (0.36 + Math.random() * 0.7) * z * 0.62;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.6 - 0.15 * z * 0.2, z, r: 0, k: 0.85 + Math.random() * 0.3 };
  }

  /**
   * @param cam caméra (après placement) ; la vibration lui est ajoutée ici.
   * @param fly survol : rien.
   * @param focus point du monde vers lequel les poussières convergent (buste du cycliste) ; null : axe
   *   de la caméra (cockpit).
   */
  update(dt: number, cam: THREE.PerspectiveCamera, speedKmh: number, grade: number, rain: number, rough: boolean, fly: boolean, time: number, pixelsHigh = 900, focus: THREE.Vector3 | null = null): void {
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
    this.group.visible = level > 0.01;
    if (!this.group.visible) return;
    this.mat.uniforms.uAlpha.value = Math.min(0.75, level);
    this.vigMat.uniforms.uAlpha.value = level * 0.55;
    this.vigMat.uniforms.uAspect.value = cam.aspect;
    this.mat.uniforms.uPx.value = 2 / Math.max(200, pixelsHigh);
    const v = speedKmh / 3.6;
    // Traînée = chemin parcouru en 1/20 s (pose d'un appareil photo), comme l'œil qui suit la route.
    this.mat.uniforms.uSmear.value = Math.min(0.7, v / 28);
    // Axe de fuite vers le cycliste (repère de la caméra, avant la vibration : elle reste visible).
    if (focus) {
      this.inv.copy(cam.matrixWorld).invert();
      this.tmp.copy(focus).applyMatrix4(this.inv);
      if (this.tmp.z < -0.5) this.tmp.normalize();
      else this.tmp.set(0, 0, -1);
    } else this.tmp.set(0, 0, -1);
    this.flow.lerp(this.tmp, Math.min(1, dt * 6)).normalize();
    this.rot.setFromUnitVectors(FWD, this.flow);
    (this.mat.uniforms.uFlow.value as THREE.Vector3).copy(this.flow);
    this.specks.matrix.copy(cam.matrixWorld);
    this.specks.matrixWorld.copy(cam.matrixWorld);
    for (let i = 0; i < N; i++) {
      const s = this.seg[i];
      // Immobiles dans l'air (un peu de vent) : elles arrivent à la vitesse du cycliste.
      s.z -= v * s.k * dt;
      if (s.z < 1.2) this.seg[i] = this.spawn(false);
      const t = this.seg[i];
      this.tmp.set(t.x, t.y, -t.z).applyQuaternion(this.rot);
      for (let c = 0; c < 4; c++) {
        const o = (i * 4 + c) * 3;
        this.pos[o] = this.tmp.x;
        this.pos[o + 1] = this.tmp.y;
        this.pos[o + 2] = this.tmp.z;
      }
    }
    (this.specks.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}

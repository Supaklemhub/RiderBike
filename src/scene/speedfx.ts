// RiderBike — effets de vitesse par temps sec : poussières et graines en suspension que le cycliste
// traverse, étirées en traînées floues (flou de bougé), vignette sombre sur les bords et petite
// vibration de la caméra (0.9.7 ; 0.8.9 : filets d'un pixel). Faces des deux côtés : le sens des triangles dépend de la direction de la traînée à l'écran. Deux appels de rendu.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

const N = 120;
const UP = new THREE.Vector3(0, 1, 0);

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

/** Revêtement sous les roues, pour l'effet de roulage (0.13.9). */
export type RollSurface = 'route' | 'petite' | 'bourg' | 'pont' | 'paves' | 'terre';

function vnoise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

/**
 * Effet de roulage (0.13.9, pur) : déplacement de la caméra (x latéral, y vertical, en unités de
 * `shakeAmp`) d'après la distance parcourue, pas le temps : la vibration accélère avec la vitesse et
 * s'arrête avec le vélo. Grain de la route (bruit sur 6 et 15 cm), petit choc sur les joints (route :
 * tous les 11,5 m ; pont : joints de dilatation tous les 25 m), pavés du bourg (tous les 14 cm).
 */
export function rollShake(dist: number, surface: RollSurface): [number, number] {
  const grain = surface === 'petite' ? 1.25 : surface === 'terre' ? 1.9 : 1;
  let y = (vnoise(dist / 0.15) * 0.6 + vnoise(dist / 0.06 + 31) * 0.4) * grain;
  let x = vnoise(dist / 0.22 + 7) * 0.45 * grain;
  const joint = surface === 'pont' ? 25 : surface === 'route' ? 11.5 : 0;
  if (joint) {
    const a = ((dist % joint) + joint) % joint;
    // Les deux roues (empattement ≈ 1 m) : deux petits coups.
    for (const o of [0, 1]) {
      const k = (a - o) / 0.12;
      if (k > 0 && k < 6) y -= Math.exp(-k) * Math.sin(k * 2.4) * (surface === 'pont' ? 2.6 : 1.4);
    }
  }
  if (surface === 'bourg') y += Math.abs(Math.sin((dist / 0.14) * Math.PI)) * 1.1 - 0.7;
  if (surface === 'paves') {
    // Pavés du Nord : un choc par pavé (≈ 16 cm), hauteur et dévers irréguliers, très secoué.
    const k = Math.floor(dist / 0.16);
    const f = dist / 0.16 - k;
    const h = vnoise(k * 1.37 + 0.5) * 0.5 + 0.5;
    y += (Math.abs(Math.sin(f * Math.PI)) * (1.6 + 2.4 * h) - 1.8) * 1.6;
    x += vnoise(k * 0.71 + 3.3) * 1.6;
  }
  if (surface === 'terre') {
    // Chemin (0.21.0) : cailloux isolés (un petit choc tous les 0,6–2 m) et ondulations lentes.
    const k = Math.floor(dist / 1.1);
    const a = dist - k * 1.1 - (vnoise(k * 0.93 + 1.7) * 0.5 + 0.5) * 0.9;
    if (a > 0 && a < 0.25) y -= Math.sin((a / 0.25) * Math.PI) * (1 + vnoise(k * 2.1) * 0.8) * 1.4;
    y += vnoise(dist / 2.4 + 9) * 0.9;
  }
  return [x, y];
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
  private basis = new THREE.Matrix4();
  private side = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor() {
    // Une particule = 4 sommets à la même position (repère du cycliste) ; le shader les écarte en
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
          // Derrière ou tout contre l'objectif : rien (hors du cadre).
          if (mv.z > -0.35) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vC = vec2(0.0); vFade = 0.0; return; }
          // Queue = où la poussière était (devant le cycliste, dans son repère) ; jamais derrière l'objectif.
          vec4 mt = modelViewMatrix * vec4(position + uFlow * uSmear, 1.0);
          if (mt.z > -0.3) mt = mv;
          vec4 a = projectionMatrix * mv;
          vec4 b = projectionMatrix * mt;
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
          vFade = smoothstep(-16.0, -9.0, mv.z) * (1.0 - smoothstep(-1.2, -0.4, mv.z)) * clamp(w * 4.0 / max(w * 4.0, len), 0.5, 1.0);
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

  /**
   * Particule dans le repère du cycliste (x côté, y haut depuis la route, z vers l'avant) : devant
   * lui, elle file vers l'arrière ; jamais dans le volume du cycliste.
   */
  private spawn(anywhere: boolean): { x: number; y: number; z: number; r: number; k: number } {
    const z = anywhere ? -9 + Math.random() * 25 : 14 + Math.random() * 2;
    const x = (Math.random() * 2 - 1) * 5.5;
    let y = 0.15 + Math.random() * 3.4;
    if (Math.abs(x) < 0.75 && y < 2.1) y += 2.1;
    return { x, y, z, r: 0, k: 0.85 + Math.random() * 0.3 };
  }

  /**
   * @param cam caméra (après placement) ; la vibration lui est ajoutée ici.
   * @param fly survol : rien.
   * @param at position du cycliste (sur la route) et `dir` sa direction (horizontale) : les poussières
   *   sont dans l'air autour de lui et filent vers l'arrière, quelle que soit la caméra.
   */
  update(dt: number, cam: THREE.PerspectiveCamera, speedKmh: number, grade: number, rain: number, rough: boolean, fly: boolean, time: number, pixelsHigh = 900, at: THREE.Vector3 | null = null, dir: THREE.Vector3 | null = null, dist = -1, surface: RollSurface = 'route'): void {
    // Vibration : d'après la distance parcourue et le revêtement (0.13.9) ; sinon sinus à 11–23 Hz.
    const amp = fly ? 0 : shakeAmp(speedKmh, rough) * (dist >= 0 ? 1.35 : 1);
    cam.updateMatrixWorld();
    if (amp > 0) {
      if (dist >= 0) {
        const [rx, ry] = rollShake(dist, surface);
        this.shake.set(rx, ry, 0);
      } else
        this.shake.set(
          Math.sin(time * 71) * 0.5 + Math.sin(time * 107) * 0.5,
          Math.sin(time * 89 + 1.3) * 0.6 + Math.sin(time * 144 + 0.4) * 0.4,
          0,
        );
      this.shake.multiplyScalar(amp).applyQuaternion(cam.quaternion);
      cam.position.add(this.shake);
      cam.updateMatrixWorld();
    }
    const level = fly || !at || !dir ? 0 : streakLevel(speedKmh, grade, rain);
    this.group.visible = level > 0.01;
    if (!this.group.visible) return;
    this.mat.uniforms.uAlpha.value = Math.min(0.75, level);
    this.vigMat.uniforms.uAlpha.value = level * 0.55;
    this.vigMat.uniforms.uAspect.value = cam.aspect;
    this.mat.uniforms.uPx.value = 2 / Math.max(200, pixelsHigh);
    const v = speedKmh / 3.6;
    // Traînée = chemin parcouru en 1/20 s (pose d'un appareil photo), comme l'œil qui suit la route.
    this.mat.uniforms.uSmear.value = Math.min(0.7, v / 28);
    // Repère du cycliste : la queue de chaque traînée est vers l'avant (+z), d'où vient la poussière.
    this.fwd.set(dir!.x, 0, dir!.z).normalize();
    this.side.set(this.fwd.z, 0, -this.fwd.x);
    this.basis.makeBasis(this.side, UP, this.fwd).setPosition(at!);
    (this.mat.uniforms.uFlow.value as THREE.Vector3).set(0, 0, 1);
    this.specks.matrix.copy(this.basis);
    this.specks.matrixWorld.copy(this.basis);
    for (let i = 0; i < N; i++) {
      const s = this.seg[i];
      // Immobiles dans l'air (un peu de vent) : elles arrivent à la vitesse du cycliste.
      s.z -= v * s.k * dt;
      if (s.z < -9) this.seg[i] = this.spawn(false);
      const t = this.seg[i];
      for (let c = 0; c < 4; c++) {
        const o = (i * 4 + c) * 3;
        this.pos[o] = t.x;
        this.pos[o + 1] = t.y;
        this.pos[o + 2] = t.z;
      }
    }
    (this.specks.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}

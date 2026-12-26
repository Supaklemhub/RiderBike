// RiderBike — traînées d'avions (0.22.43) : par beau temps, un avion de ligne traverse le ciel
// en ≈ 2 min en laissant une traînée qui s'élargit et s'efface. Un ruban de 96 segments sur une
// sphère de 7 km centrée sur la caméra (dessiné après le dôme du ciel, avant les nuages) ;
// tout le calcul est dans le shader (une seule mise à jour d'uniformes par image).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

const SEG = 96;
const R = 7000;
/** Durée de la traversée et de l'effacement (s). */
const CROSS_S = 130;
const FADE_S = 70;

export class Contrails {
  readonly mesh: THREE.Mesh;
  private u = {
    uA: { value: new THREE.Vector3(1, 0.3, 0).normalize() },
    uB: { value: new THREE.Vector3(-1, 0.3, 0.2).normalize() },
    uHead: { value: -1 },
    uFade: { value: 0 },
    uCol: { value: new THREE.Color(1, 1, 1) },
    uOp: { value: 0 },
  };
  private t = 0;
  private wait = 25;
  private rnd: () => number;

  constructor(seed = 7) {
    let s = seed >>> 0;
    this.rnd = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pos = new Float32Array((SEG + 1) * 2 * 3);
    const at = new Float32Array((SEG + 1) * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i <= SEG; i++) {
      for (let k = 0; k < 2; k++) at.set([i / SEG, k ? 1 : -1], (i * 2 + k) * 2);
      if (i < SEG) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aT', new THREE.BufferAttribute(at, 2));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec2 aT;
        uniform vec3 uA, uB;
        uniform float uHead;
        varying float vAge;
        varying float vEdge;
        varying float vT;
        void main() {
          // Grand cercle de uA à uB (interpolation sphérique).
          float om = acos(clamp(dot(uA, uB), -0.999, 0.999));
          float t = aT.x;
          vec3 d = normalize(sin((1.0 - t) * om) * uA + sin(t * om) * uB);
          // Le côté du ruban est la normale du plan du grand cercle (d × tangente).
          vec3 side = normalize(cross(uA, uB));
          // Âge du morceau (0 au passage de l'avion, 1 à la fin de l'effacement) : il s'élargit.
          float age = clamp((uHead - t) * 1.6, 0.0, 1.0);
          float w = mix(9.0, 120.0, sqrt(age));
          vAge = uHead - t;
          vEdge = aT.y;
          vT = t;
          vec3 p = d * ${R}.0 + side * aT.y * w;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol;
        uniform float uOp, uFade;
        varying float vAge;
        varying float vEdge;
        varying float vT;
        void main() {
          if (vAge < 0.0) discard;
          // Pas de traînée juste derrière l'avion (condensation), point brillant de l'avion.
          float form = smoothstep(0.0, 0.012, vAge);
          float plane = 1.0 - smoothstep(0.0, 0.004, vAge);
          float a = form * exp(-vAge * 2.2) * (1.0 - vEdge * vEdge);
          a *= 1.0 - uFade;
          a = max(a, plane * 0.9 * (1.0 - uFade));
          // Fondu près de l'horizon (début et fin du trajet).
          a *= smoothstep(0.0, 0.06, vT) * (1.0 - smoothstep(0.94, 1.0, vT));
          gl_FragColor = vec4(uCol, a * uOp);
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'trainees';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -9.5;
    this.mesh.visible = false;
  }

  private start(): void {
    const r = this.rnd;
    const az = r() * Math.PI * 2;
    const el0 = 0.18 + r() * 0.12, el1 = 0.15 + r() * 0.15;
    const az1 = az + Math.PI + (r() - 0.5) * 1.6;
    // Plus ou moins haut dans le ciel : une corde qui passe loin du zénith reste basse.
    const dir = (a: number, e: number) => new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    this.u.uA.value.copy(dir(az, el0));
    this.u.uB.value.copy(dir(az1, el1));
    this.t = 0;
  }

  /** `on` : ciel dégagé ; `col` : teinte du ciel près du soleil (blanc le jour, orangé le soir). */
  update(dt: number, cam: THREE.Vector3, on: number, col: THREE.Color): void {
    this.u.uOp.value += (on - this.u.uOp.value) * Math.min(1, dt * 0.3);
    if (this.u.uOp.value < 0.01 && on === 0) {
      this.mesh.visible = false;
      return;
    }
    if (this.u.uHead.value < 0) {
      this.wait -= dt;
      if (this.wait > 0) {
        this.mesh.visible = false;
        return;
      }
      this.start();
      this.u.uHead.value = 0;
    }
    this.t += dt;
    this.u.uHead.value = Math.min(1.15, this.t / CROSS_S);
    this.u.uFade.value = Math.max(0, (this.t - CROSS_S) / FADE_S);
    if (this.u.uFade.value >= 1) {
      this.u.uHead.value = -1;
      this.wait = 60 + this.rnd() * 180;
    }
    this.u.uCol.value.copy(col);
    this.mesh.position.copy(cam);
    this.mesh.visible = true;
  }
}

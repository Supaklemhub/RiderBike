import * as THREE from 'three';

/**
 * Poussière (temps sec, hors ville) ou gerbe d'eau (pluie) soulevée par la roue arrière.
 * Un seul nuage de points, durée de vie courte, taille et transparence calculées dans le shader.
 */
export type SprayKind = 'none' | 'dust' | 'water';

const N = 160;
const LIFE = 1.3;

export class Spray {
  readonly points: THREE.Points;
  private pos = new Float32Array(N * 3);
  private vel = new Float32Array(N * 3);
  private age = new Float32Array(N).fill(LIFE);
  private next = 0;
  private debt = 0;
  private mat: THREE.ShaderMaterial;
  kind: SprayKind = 'none';
  /** Intensité de la poussière (0.8.9) : 1 sur une petite route gravillonnée, moins sur l'enrobé. */
  private dust = 1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('age', new THREE.BufferAttribute(this.age, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new THREE.Color(0xb59a74) },
        uAlpha: { value: 0.35 },
        uScale: { value: 300 },
      },
      vertexShader: `
        attribute float age;
        varying float vT;
        uniform float uScale;
        void main() {
          vT = age / ${LIFE.toFixed(2)};
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = vT >= 1.0 ? 0.0 : uScale * (0.12 + 0.55 * vT) / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vT;
        uniform vec3 uColor;
        uniform float uAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d) * 4.0;
          if (r > 1.0) discard;
          gl_FragColor = vec4(uColor, uAlpha * (1.0 - r) * (1.0 - vT) * smoothstep(0.0, 0.08, vT));
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  setKind(k: SprayKind): void {
    this.kind = k;
    if (k === 'water') {
      this.mat.uniforms.uColor.value.setHex(0xd4dbe2);
      this.mat.uniforms.uAlpha.value = 0.22;
    } else {
      this.mat.uniforms.uColor.value.setHex(0xc9bba3);
      this.mat.uniforms.uAlpha.value = 0.07 + 0.11 * this.dust;
    }
  }

  setDust(gain: number): void {
    if (Math.abs(gain - this.dust) < 1e-3) return;
    this.dust = gain;
    if (this.kind === 'dust') this.mat.uniforms.uAlpha.value = 0.07 + 0.11 * gain;
  }

  /**
   * @param at point de contact de la roue arrière (monde)
   * @param back direction vers l'arrière du vélo (unitaire, horizontale)
   */
  update(dt: number, speedKmh: number, at: THREE.Vector3, back: THREE.Vector3): void {
    const v = speedKmh / 3.6;
    // Particules émises par seconde : rien sous 8 km/h.
    const rate = this.kind === 'none' ? 0 : Math.max(0, v - 2.2) * (this.kind === 'water' ? 9 : 2.5 + 2.5 * this.dust);
    this.debt += rate * dt;
    while (this.debt >= 1) {
      this.debt -= 1;
      const i = this.next;
      this.next = (this.next + 1) % N;
      const k = i * 3;
      this.pos[k] = at.x + (Math.random() - 0.5) * 0.06;
      this.pos[k + 1] = at.y + 0.02;
      this.pos[k + 2] = at.z + (Math.random() - 0.5) * 0.06;
      // Projetée vers l'arrière et vers le haut ; le vélo l'abandonne derrière lui.
      const up = this.kind === 'water' ? 1.6 + Math.random() * 1.2 : 0.4 + Math.random() * 0.6;
      const bk = (this.kind === 'water' ? 0.25 : 0.12) * v * (0.6 + Math.random() * 0.6);
      const side = (Math.random() - 0.5) * 0.8;
      this.vel[k] = back.x * bk - back.z * side;
      this.vel[k + 1] = up;
      this.vel[k + 2] = back.z * bk + back.x * side;
      this.age[i] = 0;
    }
    const grav = this.kind === 'water' ? 6 : 0.3;
    const drag = Math.exp(-dt * (this.kind === 'water' ? 1.5 : 3));
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= LIFE) continue;
      this.age[i] = Math.min(LIFE, this.age[i] + dt);
      const k = i * 3;
      this.vel[k] *= drag;
      this.vel[k + 2] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - grav * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(at.y - 0.05, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
    }
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('age').needsUpdate = true;
  }

  /** Taille des points selon la hauteur de l'écran (pixels). */
  resize(heightPx: number): void {
    this.mat.uniforms.uScale.value = heightPx * 0.85;
  }
}

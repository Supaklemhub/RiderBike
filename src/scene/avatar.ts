// RiderBike — cycliste réaliste : corps MakeHuman (CC0) préparé par outils/avatar/construire_avatar.py,
// animé par ses os (pédalage, mains sur les cocottes, buste incliné).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

interface BoneInfo {
  name: string;
  parent: number;
  head: [number, number, number];
  tail: [number, number, number];
}

export interface Header {
  version: number;
  vertices: number;
  triangles: number;
  bones: BoneInfo[];
  headBox: { min: [number, number, number]; max: [number, number, number] };
  eyes: [number, number, number];
  kit: { jersey: [number, number, number] };
  footBox: { min: [number, number, number]; max: [number, number, number] };
}

/** Lit le fichier binaire : longueur de l'en-tête, en-tête JSON, puis les tableaux. */
export function parseAvatar(buf: ArrayBuffer): { header: Header; geometry: THREE.BufferGeometry } {
  const len = new DataView(buf).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as Header;
  let o = 4 + len;
  const nv = header.vertices;
  const nt = header.triangles;
  const take = <T>(ctor: { new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }, n: number): T => {
    const a = new ctor(buf.slice(o, o + n * ctor.BYTES_PER_ELEMENT), 0, n);
    o += n * ctor.BYTES_PER_ELEMENT;
    return a;
  };
  const pos = take(Float32Array, nv * 3);
  const col8 = take(Uint8Array, nv * 3);
  // Couleurs stockées en sRGB : conversion en linéaire (sinon tout paraît délavé).
  const col = new Float32Array(nv * 3);
  for (let i = 0; i < col.length; i++) {
    const c = col8[i] / 255;
    col[i] = c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  // Alignement : les tableaux suivants sont lus par copie (slice), pas besoin d'alignement.
  const idx = take(Uint16Array, nt * 3);
  const si = take(Uint8Array, nv * 4);
  const sw = take(Float32Array, nv * 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.userData.srgb = col8;
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(si), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return { header, geometry: g };
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0);
const Z = V(0, 0, 1);

/** Rotation qui amène le repère (d0, a0) sur (d1, a1) : direction principale + axe secondaire (charnière). */
function frameQuat(d0: THREE.Vector3, a0: THREE.Vector3, d1: THREE.Vector3, a1: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const m0 = basis(d0, a0);
  const m1 = basis(d1, a1);
  return out.setFromRotationMatrix(m1.multiply(m0.transpose()));
}

function basis(d: THREE.Vector3, a: THREE.Vector3): THREE.Matrix4 {
  const y = d.clone().normalize();
  const x = a.clone().addScaledVector(y, -a.dot(y));
  if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(y, -y.x);
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z);
}

/** Cinématique inverse à deux segments : position de l'articulation intermédiaire. */
function ik2(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, hint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const d = V().subVectors(target, root);
  const len = Math.min(Math.max(d.length(), Math.abs(l1 - l2) + 0.001), (l1 + l2) * 0.999);
  const u = d.normalize();
  const cosA = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const n = hint.clone().addScaledVector(u, -hint.dot(u)).normalize();
  return out.copy(root).addScaledVector(u, l1 * cosA).addScaledVector(n, l1 * sinA);
}

const rotX = (a: number) => new THREE.Quaternion().setFromAxisAngle(X, a);

export interface BikeContacts {
  /** Milieu des deux articulations de hanche (au-dessus de la selle). */
  hip: THREE.Vector3;
  /** Prise des mains sur les cocottes (côté gauche, x > 0). */
  hood: THREE.Vector3;
  /** Boîtier de pédalier, longueur de manivelle, écart des pédales. */
  bb: THREE.Vector3;
  crank: number;
  pedalX: number;
}

/** Cycliste MakeHuman animé par ses os. */
export class Avatar {
  readonly mesh: THREE.SkinnedMesh;
  /** Point d'attache du casque et des lunettes (suit la tête). */
  readonly headGroup = new THREE.Group();
  private bones: THREE.Bone[] = [];
  private info: BoneInfo[];
  private id = new Map<string, number>();
  private restHead: THREE.Vector3[];
  private restDir: THREE.Vector3[];
  private wq: THREE.Quaternion[];
  private wp: THREE.Vector3[];
  private lean = 0.9;
  private pelvisTilt = 0.55;
  readonly thigh: number;
  readonly shin: number;
  readonly footLen: number;
  readonly upperArm: number;
  readonly foreArm: number;

  constructor(
    data: { header: Header; geometry: THREE.BufferGeometry },
    material: THREE.Material,
    private bike: BikeContacts,
  ) {
    this.info = data.header.bones;
    this.info.forEach((b, i) => this.id.set(b.name, i));
    this.restHead = this.info.map((b) => V(...b.head));
    this.restDir = this.info.map((b) => V(...b.tail).sub(V(...b.head)).normalize());
    this.wq = this.info.map(() => new THREE.Quaternion());
    this.wp = this.info.map(() => V());
    for (const b of this.info) {
      const bone = new THREE.Bone();
      bone.name = b.name;
      const h = V(...b.head);
      if (b.parent >= 0) {
        h.sub(V(...this.info[b.parent].head));
        this.bones[b.parent].add(bone);
      }
      bone.position.copy(h);
      this.bones.push(bone);
    }
    this.mesh = new THREE.SkinnedMesh(data.geometry, material);
    this.mesh.add(this.bones[0]);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const H = (n: string) => this.restHead[this.n(n)];
    this.thigh = H('lowerleg01.L').distanceTo(H('upperleg01.L'));
    this.shin = H('foot.L').distanceTo(H('lowerleg01.L'));
    this.footLen = V(...this.info[this.n('foot.L')].tail).distanceTo(H('foot.L'));
    this.upperArm = H('lowerarm01.L').distanceTo(H('upperarm01.L'));
    this.foreArm = H('wrist.L').distanceTo(H('lowerarm01.L'));
    // Casque et lunettes : attachés à l'os de la tête (repère de repos = repère de l'avatar).
    const box = data.header.headBox;
    const c = V(...box.min).add(V(...box.max)).multiplyScalar(0.5);
    this.headGroup.position.copy(c).sub(H('head'));
    this.headCenter.copy(c);
    this.header = data.header;
    this.bones[this.n('head')].add(this.headGroup);
    this.headSize = V(...box.max).sub(V(...box.min));
    this.eyes = V(...data.header.eyes).sub(c);
    // Chaussures : attachées aux os des pieds (boîte du pied gauche, en repère de l'os).
    const fb = data.header.footBox;
    this.footMin = V(...fb.min).sub(H('foot.L'));
    this.footMax = V(...fb.max).sub(H('foot.L'));
    for (const side of ['L', 'R']) {
      const g = new THREE.Group();
      this.bones[this.n(`foot.${side}`)].add(g);
      this.feet.push(g);
    }
    // Doigts repliés autour de la cocotte : rotation fixe de chaque phalange vers la paume.
    for (const [side, sgn] of [['L', 1], ['R', -1]] as const) {
      const w = H(`wrist.${side}`);
      const a = H(`finger2-1.${side}`).clone().sub(w);
      const b = H(`finger5-1.${side}`).clone().sub(w);
      const palm = V().crossVectors(a, b).normalize();
      if (palm.x * sgn > 0) palm.negate(); // paume vers le corps
      for (let f = 1; f <= 5; f++) {
        for (let k = 1; k <= 3; k++) {
          const i = this.id.get(`finger${f}-${k}.${side}`);
          if (i === undefined) continue;
          const axis = V().crossVectors(this.restDir[i], palm).normalize();
          const ang = f === 1 ? 0.35 : [0, 0.95, 1.05, 0.75][k];
          this.curl.set(i, new THREE.Quaternion().setFromAxisAngle(axis, ang));
        }
      }
    }
    this.fitLean();
    this.pose(0);
  }

  private curl = new Map<number, THREE.Quaternion>();
  private headCenter = V();
  private header!: Header;

  /** Change la couleur du maillot (sommets peints avec la couleur d'origine du maillot). */
  setJersey(hex: string): void {
    const g = this.mesh.geometry;
    const src = g.userData.srgb as Uint8Array;
    const [r, gg, b] = this.header.kit.jersey;
    const c = new THREE.Color(hex);
    const col = g.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      if (src[i * 3] === r && src[i * 3 + 1] === gg && src[i * 3 + 2] === b) col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  /**
   * Casque ajusté : la coque reprend la forme du crâne (sommets de la tête au-dessus des sourcils),
   * décollée de 2 cm ; version aéro allongée vers l'arrière. Repère : headGroup.
   */
  helmet(style: 'route' | 'aero', hex: string, material: THREE.MeshStandardMaterial): THREE.Mesh {
    const g = this.mesh.geometry;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const si = g.attributes.skinIndex as THREE.BufferAttribute;
    const idx = g.index!;
    const head = this.n('head');
    const eye = V(...this.header.eyes);
    const keep = new Int32Array(pos.count).fill(-1);
    const P: number[] = [];
    const C: number[] = [];
    const base = new THREE.Color(hex);
    const dark = new THREE.Color(0x1c1d20);
    const p = V();
    const n = V();
    let k = 0;
    for (let i = 0; i < pos.count; i++) {
      if (si.getX(i) !== head) continue;
      p.fromBufferAttribute(pos, i);
      const back = Math.max(0, eye.z - 0.045 - p.z); // le casque descend sur la nuque
      const cut = eye.y + 0.018 - back * 0.55;
      if (p.y < cut) continue;
      if (Math.abs(p.x) > 0.068 && p.y < eye.y + 0.035) continue; // oreilles dégagées
      n.fromBufferAttribute(nrm, i);
      let off = 0.023;
      if (style === 'aero') off += Math.max(0, eye.z - 0.02 - p.z) * 0.55;
      p.addScaledVector(n, off);
      if (style === 'aero') p.y += Math.max(0, eye.z - 0.06 - p.z) * 0.15;
      keep[i] = k++;
      P.push(p.x - this.headCenter.x, p.y - this.headCenter.y, p.z - this.headCenter.z);
      // Aérations (route) : bandes sombres longitudinales sur le dessus ; liseré sombre en bas.
      const edge = p.y - n.y * off < cut + 0.012;
      const vent = style === 'route' && p.y > eye.y + 0.07 && Math.abs(Math.abs(p.x) - 0.03) < 0.009 && p.z > eye.z - 0.17 && p.z < eye.z - 0.02;
      const c = edge || vent ? dark : base;
      C.push(c.r, c.g, c.b);
    }
    const I: number[] = [];
    for (let t = 0; t < idx.count; t += 3) {
      const a = keep[idx.getX(t)];
      const b = keep[idx.getX(t + 1)];
      const c = keep[idx.getX(t + 2)];
      if (a >= 0 && b >= 0 && c >= 0) I.push(a, b, c);
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    hg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    hg.setIndex(I);
    hg.computeVertexNormals();
    const m = new THREE.Mesh(hg, material);
    m.castShadow = true;
    return m;
  }

  readonly headSize: THREE.Vector3;
  /** Yeux, dans le repère de headGroup. */
  readonly eyes: THREE.Vector3;
  /** Boîte du pied gauche dans le repère de son os ; feet[0] gauche, feet[1] droit. */
  readonly footMin: THREE.Vector3;
  readonly footMax: THREE.Vector3;
  readonly feet: THREE.Group[] = [];

  private n(name: string): number {
    const i = this.id.get(name);
    if (i === undefined) throw new Error(`os absent : ${name}`);
    return i;
  }

  /** Inclinaison du buste : les bras atteignent les cocottes à ~92 % de leur longueur. */
  private fitLean(): void {
    let best = 0.9;
    let err = Infinity;
    for (let a = 0.5; a <= 1.35; a += 0.01) {
      this.lean = a;
      this.solveTorso(0);
      const sh = this.wp[this.n('upperarm01.L')];
      const d = sh.distanceTo(this.wristTarget(1)) / (this.upperArm + this.foreArm);
      if (Math.abs(d - 0.92) < err) {
        err = Math.abs(d - 0.92);
        best = a;
      }
    }
    this.lean = best;
  }

  private wristTarget(side: number): THREE.Vector3 {
    const h = this.bike.hood;
    return V(h.x * side, h.y + 0.035, h.z - 0.085);
  }

  /** Propagation des positions (cinématique directe) à partir des rotations mondiales. */
  private fk(i: number): void {
    const p = this.info[i].parent;
    if (p < 0) return;
    this.wp[i].copy(this.restHead[i]).sub(this.restHead[p]).applyQuaternion(this.wq[p]).add(this.wp[p]);
  }

  private setWorld(i: number, q: THREE.Quaternion): void {
    this.wq[i].copy(q);
    this.fk(i);
  }

  /** Suit le parent (rotation locale nulle). */
  private follow(i: number): void {
    this.wq[i].copy(this.wq[this.info[i].parent]);
    this.fk(i);
  }

  /** Buste : bassin basculé, dos arrondi, cou relevé pour regarder la route. */
  private solveTorso(sway: number): void {
    const tilt = this.pelvisTilt;
    const root = this.n('root');
    this.wq[root].copy(rotX(tilt)).premultiply(new THREE.Quaternion().setFromAxisAngle(Z, sway));
    this.wp[root].set(0, 0, 0);
    // Place la racine pour que les hanches tombent au-dessus de la selle.
    const hipL = this.restHead[this.n('upperleg01.L')];
    const hipR = this.restHead[this.n('upperleg01.R')];
    const mid = hipL.clone().add(hipR).multiplyScalar(0.5).sub(this.restHead[root]).applyQuaternion(this.wq[root]);
    this.wp[root].copy(this.bike.hip).sub(mid);
    const spine = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'];
    spine.forEach((s, k) => this.setWorld(this.n(s), rotX(tilt + ((this.lean - tilt) * (k + 1)) / spine.length)));
    // Cou puis tête : la tête se relève (regard vers l'avant).
    const headA = 0.35;
    ['neck01', 'neck02', 'neck03'].forEach((s, k) => this.setWorld(this.n(s), rotX(this.lean + ((headA - this.lean) * (k + 1)) / 4)));
    this.setWorld(this.n('head'), rotX(headA));
    for (const side of ['L', 'R']) {
      this.follow(this.n(`pelvis.${side}`));
      this.follow(this.n(`clavicle.${side}`));
      this.follow(this.n(`shoulder01.${side}`));
      this.follow(this.n(`upperarm01.${side}`));
    }
  }

  private q = new THREE.Quaternion();

  /** Pose complète pour un angle de manivelle (rad, 0 = manivelle gauche vers l'avant). */
  pose(angle: number): void {
    // Haut du corps quasi immobile : très léger roulis.
    this.solveTorso(Math.sin(angle) * 0.008);
    const knee = V();
    const ankle = V();
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      // Jambes.
      const a = angle + (s > 0 ? 0 : Math.PI);
      const b = this.bike;
      const pedal = V(b.pedalX * s, b.bb.y - Math.sin(a) * b.crank, b.bb.z + Math.cos(a) * b.crank);
      // Pied : avant-pied sur la pédale, pointe un peu vers le bas (talon plus bas en bas de course).
      const toeDown = 0.32 + Math.sin(a + 0.6) * 0.16;
      const ball = pedal.clone().add(V(0, 0.03, 0));
      const footDir = V(0, -Math.sin(toeDown), Math.cos(toeDown));
      ankle.copy(ball).addScaledVector(footDir, -this.footLen);
      const ul = this.n(`upperleg01.${side}`);
      this.fk(ul);
      const hip = this.wp[ul];
      ik2(hip, ankle, this.thigh, this.shin, V(0, 0.25, 1), knee);
      const hinge = V(s, 0, 0);
      const thighDir = V().subVectors(knee, hip);
      for (const nm of ['upperleg01', 'upperleg02']) {
        const i = this.n(`${nm}.${side}`);
        this.setWorld(i, frameQuat(this.restDir[i], hinge, thighDir, hinge, this.q));
      }
      const kneeNow = this.wp[this.n(`lowerleg01.${side}`)];
      // Rotation provisoire pour connaître la position du genou réelle.
      this.fk(this.n(`lowerleg01.${side}`));
      const shinDir = V().subVectors(ankle, kneeNow);
      for (const nm of ['lowerleg01', 'lowerleg02']) {
        const i = this.n(`${nm}.${side}`);
        this.setWorld(i, frameQuat(this.restDir[i], hinge, shinDir, hinge, this.q));
      }
      const foot = this.n(`foot.${side}`);
      this.fk(foot);
      this.setWorld(foot, frameQuat(this.restDir[foot], hinge, footDir, hinge, this.q));
      // Bras : épaule → coude → poignet, mains sur les cocottes.
      const ua = this.n(`upperarm01.${side}`);
      const sh = this.wp[ua];
      const wrist = this.wristTarget(s);
      const elbow = ik2(sh, wrist, this.upperArm, this.foreArm, V(0.45 * s, -0.55, -0.35), V());
      const upDir = V().subVectors(elbow, sh);
      const foreDir = V().subVectors(wrist, elbow);
      const bend = V().crossVectors(upDir, foreDir).normalize();
      for (const nm of ['upperarm01', 'upperarm02']) {
        const i = this.n(`${nm}.${side}`);
        const rest = V().crossVectors(this.restDir[i], Z);
        this.setWorld(i, frameQuat(this.restDir[i], rest, upDir, bend, this.q));
      }
      for (const nm of ['lowerarm01', 'lowerarm02']) {
        const i = this.n(`${nm}.${side}`);
        this.fk(i);
        const rest = V().crossVectors(this.restDir[i], Z);
        this.setWorld(i, frameQuat(this.restDir[i], rest, foreDir, bend, this.q));
      }
      const wr = this.n(`wrist.${side}`);
      this.fk(wr);
      const handDir = V().subVectors(this.bike.hood.clone().setX(this.bike.hood.x * s), this.wp[wr]).add(V(0, -0.02, 0));
      const restW = V().crossVectors(this.restDir[wr], Z);
      this.setWorld(wr, frameQuat(this.restDir[wr], restW, handDir, bend, this.q));
    }
    // Rotations locales des os : q_local = q_parent⁻¹ · q_monde (doigts : courbure fixe).
    const inv = new THREE.Quaternion();
    this.info.forEach((b, i) => {
      const bone = this.bones[i];
      const c = this.curl.get(i);
      if (c) {
        bone.quaternion.copy(c);
        return;
      }
      if (b.parent < 0) {
        bone.quaternion.copy(this.wq[i]);
        bone.position.copy(this.wp[i]);
      } else {
        bone.quaternion.copy(inv.copy(this.wq[b.parent]).invert().multiply(this.wq[i]));
      }
    });
  }
}

let cache: Promise<{ header: Header; geometry: THREE.BufferGeometry }> | null = null;

/** Charge le corps (une seule fois). */
export function loadAvatarData(): Promise<{ header: Header; geometry: THREE.BufferGeometry }> {
  if (!cache) {
    cache = fetch(`${import.meta.env.BASE_URL}avatar/cycliste.bin`)
      .then((r) => {
        if (!r.ok) throw new Error(`avatar : HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .then(parseAvatar);
  }
  return cache;
}

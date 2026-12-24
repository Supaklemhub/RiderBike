// RiderBike — cycliste réaliste : corps MakeHuman (CC0) préparé par outils/avatar/construire_avatar.py,
// animé par ses os (pédalage, mains sur les cocottes, buste incliné).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { dancePose, groundToBike } from './dance';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PATTERN_IDS } from '../app/kits';
import type { JerseyPattern } from '../app/profile';
import type { HelmetShape } from '../app/helmets';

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
  /** Œil gauche (articulation MakeHuman). */
  eyeL?: [number, number, number];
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
  // Normales lissées sur le maillage d'origine (gardées telles quelles après la découpe ci-dessous).
  const g0 = new THREE.BufferGeometry();
  g0.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g0.setIndex(new THREE.BufferAttribute(idx, 1));
  g0.computeVertexNormals();
  const nrm = (g0.attributes.normal as THREE.BufferAttribute).array as Float32Array;
  // Limites nettes entre peau, maillot, cuissard… : un triangle à cheval prend une seule couleur
  // (la majoritaire) et ses sommets d'une autre couleur sont dédoublés. Sinon la couleur se fond
  // d'un sommet à l'autre et la limite paraît floue.
  const same = (a: number, b: number) => col8[a * 3] === col8[b * 3] && col8[a * 3 + 1] === col8[b * 3 + 1] && col8[a * 3 + 2] === col8[b * 3 + 2];
  const extra: [number, number][] = []; // [sommet copié, sommet dont on prend la couleur]
  const dup = new Map<number, number>();
  const out = new Uint32Array(idx.length);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const ref = same(b, c) ? b : a;
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k];
      if (same(v, ref)) { out[t + k] = v; continue; }
      const key = v * 65536 + ref;
      let n = dup.get(key);
      if (n === undefined) {
        n = nv + extra.length;
        extra.push([v, ref]);
        dup.set(key, n);
      }
      out[t + k] = n;
    }
  }
  const n2 = nv + extra.length;
  const grow = <T extends Float32Array | Uint8Array>(src: T, w: number, colorFrom: boolean): T => {
    const dst = new (src.constructor as { new (n: number): T })(n2 * w);
    dst.set(src);
    extra.forEach(([v, ref], i) => { const from = colorFrom ? ref : v; for (let k = 0; k < w; k++) dst[(nv + i) * w + k] = src[from * w + k]; });
    return dst;
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(grow(pos, 3, false), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(grow(nrm, 3, false), 3));
  g.setAttribute('color', new THREE.BufferAttribute(grow(col, 3, true), 3));
  g.userData.srgb = grow(col8, 3, true);
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(grow(si, 4, false)), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(grow(sw, 4, false), 4));
  g.setIndex(new THREE.BufferAttribute(out, 1));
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
  /** Haut du bidon dans son porte-bidon (pour aller le prendre). */
  bottle: THREE.Vector3;
}

const rotY = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
const rotZ = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** Cycliste MakeHuman animé par ses os. */
const FOOT_SCALE = 0.64;

/** Danseuse : avancée du bassin (m), qui passe devant le bec de selle. */
const STAND_FWD = 0.24;
/** Danseuse : pointe du pied plus basse (rad), le talon monte et la jambe porte plus haut. */
const STAND_TOE = 0.2;
/** Danseuse : bras à 84 % de leur longueur (coudes souples, buste plus redressé ; 0.93 avant 0.8.19). */
const STAND_ARM = 0.84;

/**
 * Muscles des jambes (0.7.0) : le corps MakeHuman de base a des jambes droites (« bâtons »). Les
 * sommets liés aux os de la cuisse et de la jambe sont poussés radialement autour de l'axe de l'os :
 * mollet (jumeaux, côté interne plus marqué), quadriceps et vaste interne au-dessus du genou.
 */
// Positions déjà sculptées (0.22.10 : les autres cyclistes partagent l'attribut du modèle).
const SCULPTED = new WeakSet<THREE.BufferAttribute>();
function sculptLegs(g: THREE.BufferGeometry, rest: THREE.Vector3[], n: (name: string) => number): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  if (SCULPTED.has(pos)) return;
  SCULPTED.add(pos);
  const si = g.getAttribute('skinIndex') as THREE.BufferAttribute;
  const sw = g.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const seg: { a: THREE.Vector3; b: THREE.Vector3; bones: Set<number>; kind: 'cuisse' | 'jambe'; side: number }[] = [];
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    seg.push({ a: rest[n(`upperleg01.${side}`)], b: rest[n(`lowerleg01.${side}`)], bones: new Set([n(`upperleg01.${side}`), n(`upperleg02.${side}`)]), kind: 'cuisse', side: sx });
    seg.push({ a: rest[n(`lowerleg01.${side}`)], b: rest[n(`foot.${side}`)], bones: new Set([n(`lowerleg01.${side}`), n(`lowerleg02.${side}`)]), kind: 'jambe', side: sx });
  }
  const p = new THREE.Vector3();
  const ax = new THREE.Vector3();
  const rad = new THREE.Vector3();
  const g2 = (x: number, m: number, w: number) => Math.exp(-(((x - m) / w) ** 2));
  for (let i = 0; i < pos.count; i++) {
    const b0 = si.getX(i);
    const s = seg.find((q) => q.bones.has(b0));
    if (!s) continue;
    const wgt = sw ? sw.getX(i) : 1;
    p.fromBufferAttribute(pos, i);
    ax.subVectors(s.b, s.a);
    const L = ax.length();
    ax.divideScalar(L);
    const t = rad.subVectors(p, s.a).dot(ax) / L;
    if (t < -0.05 || t > 1.05) continue;
    rad.subVectors(p, s.a).addScaledVector(ax, -t * L);
    const r = rad.length();
    if (r < 1e-4) continue;
    rad.divideScalar(r);
    const back = Math.max(0, -rad.z);
    const front = Math.max(0, rad.z);
    const inner = Math.max(0, -rad.x * s.side);
    let push = 0;
    if (s.kind === 'jambe') {
      push = 0.012 * g2(t, 0.3, 0.17) * back ** 0.8 * (0.8 + 0.4 * inner) + 0.003 * g2(t, 0.35, 0.25) * Math.max(0, rad.x * s.side);
      push -= 0.003 * g2(t, 0.85, 0.12); // cheville plus fine
    } else {
      push = 0.008 * g2(t, 0.55, 0.26) * front ** 0.7 + 0.007 * g2(t, 0.86, 0.09) * front * inner + 0.004 * g2(t, 0.5, 0.3) * Math.max(0, rad.x * s.side);
    }
    p.addScaledVector(rad, push * Math.min(1, wgt * 1.2));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
  if (g.index) g.computeVertexNormals();
}

/**
 * Angle du pied (pointe vers le bas, rad) selon l'angle du pédalier a (0 : manivelle vers l'avant,
 * π/2 : en bas). 0.7.0 : talon presque à plat pendant la poussée (≈ 110° après le point haut),
 * pointe la plus basse en remontée (≈ 290°), de 1° à 25° : courbe des pédalages mesurés.
 */
export function ankling(a: number): number {
  const phi = a + Math.PI / 2; // depuis le point haut
  return 0.23 + 0.2 * Math.cos(phi - (290 * Math.PI) / 180);
}

export type GlassesModel = 'ecran' | 'cerclees' | 'masque';

/** Repli des phalanges (rad) sur la cocotte, par doigt (2 index … 5 auriculaire), de la base au bout. */
const HOOD_CURL: Record<number, number[]> = { 2: [0.7, 0.95, 0.55], 3: [0.85, 1.05, 0.65], 4: [1.0, 1.1, 0.7], 5: [1.1, 1.1, 0.7] };
/** Doigts resserrés (1.0 = collés au majeur) : le modèle est au repos doigts écartés. */
const FINGER_CLOSE = 0.8;
/** Repli autour du bidon (≈ 7 cm de diamètre). */
const BOTTLE_CURL = [0.75, 0.8, 0.55];
/** Repli autour du bas du cintre (tube de 2,5 cm) : poing fermé, index un peu moins (vers le levier). */
const DROP_CURL: Record<number, number[]> = { 2: [0.95, 0.95, 0.6], 3: [1.2, 1.2, 0.85], 4: [1.25, 1.2, 0.85], 5: [1.25, 1.15, 0.8] };
/** Bas du cintre, repère du vélo (côté gauche) : centre du tube là où se tient la main. */
const DROP_BAR = { x: 0.215, y: 0.722, z: 0.5 };
/** Plat du cintre (0.13.3, vue cockpit, demandé « comme sur un VTT ») : partie droite de part et d'autre de la potence. */
const TOP_BAR = { x: 0.13, y: 0.85, z: 0.48 };

/** Portée du crâne par direction, par attribut de positions (0.22.15). */
const REACH = new WeakMap<THREE.BufferAttribute, Map<string, number>>();
/** Géométrie des cheveux par modèle (0.22.15) ; null = modèle sans cheveux. */
const HAIR_GEO = new WeakMap<THREE.BufferAttribute, THREE.BufferGeometry | null>();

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
  private footPitch = 0;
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
    sculptLegs(data.geometry, this.restHead, (n) => this.n(n));
    this.mesh = new THREE.SkinnedMesh(data.geometry, material);
    this.mesh.add(this.bones[0]);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    // 0.22.6 : sphère englobante fixe et large (pose de repos + 0,9 m : pédalage, danseuse, gorgée)
    // au lieu de `frustumCulled` faux. Les corps des autres cyclistes (30 000 triangles à os chacun)
    // étaient dessinés derrière la caméra et dans la carte d'ombres jusqu'à 320 m.
    data.geometry.computeBoundingSphere();
    const bs = data.geometry.boundingSphere!.clone();
    bs.radius += 0.9;
    this.mesh.boundingSphere = bs;
    this.mesh.computeBoundingSphere = () => this.mesh.boundingSphere!.copy(bs);
    this.mesh.castShadow = true;
    const H = (n: string) => this.restHead[this.n(n)];
    this.thigh = H('lowerleg01.L').distanceTo(H('upperleg01.L'));
    this.shin = H('foot.L').distanceTo(H('lowerleg01.L'));
    // Pieds réduits (le pied MakeHuman paraissait énorme une fois chaussé) : échelle de l'os du pied.
    this.footLen = V(...this.info[this.n('foot.L')].tail).distanceTo(H('foot.L')) * FOOT_SCALE;
    for (const side of ['L', 'R']) this.bones[this.n(`foot.${side}`)].scale.setScalar(FOOT_SCALE);
    // L'os du pied descend de la cheville vers l'avant-pied (≈ 27° pied à plat) : ajouté à l'angle
    // de la semelle (`ankling`). Avant 0.7.6 l'os était orienté comme la semelle : talon trop bas
    // d'autant (remarque de l'utilisateur).
    { const d = this.restDir[this.n('foot.L')]; this.footPitch = Math.atan2(-d.y, Math.hypot(d.x, d.z)); }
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
      this.restPalm[side] = palm.clone();
      this.restHand[side] = H(`finger3-1.${side}`).clone().sub(w).normalize();
      this.restKnuckles[side] = H(`finger2-1.${side}`).clone().sub(H(`finger5-1.${side}`)).normalize();
      this.knuckleMid[side] = H(`finger2-1.${side}`).clone().add(H(`finger5-1.${side}`)).multiplyScalar(0.5).sub(w);
      for (let f = 1; f <= 5; f++) {
        for (let k = 1; k <= 3; k++) {
          const i = this.id.get(`finger${f}-${k}.${side}`);
          if (i === undefined) continue;
          if (side === 'R') this.fingersR.add(i);
          // Resserrement (première phalange des doigts longs) : rotation autour de la normale de
          // la paume qui ramène le doigt vers l'axe du majeur ; les phalanges suivantes suivent.
          const close = new THREE.Quaternion();
          if (k === 1 && f !== 1 && f !== 3) {
            const flat = (v: THREE.Vector3) => v.clone().addScaledVector(palm, -v.dot(palm)).normalize();
            const d = flat(this.restDir[i]);
            const m = flat(this.restHand[side]);
            const ang = Math.atan2(V().crossVectors(d, m).dot(palm), d.dot(m));
            close.setFromAxisAngle(palm, ang * FINGER_CLOSE);
          }
          const dir = this.restDir[i].clone().applyQuaternion(close);
          const axis = V().crossVectors(dir, palm).normalize();
          // Cocotte (0.9.5, resserrée en 0.13.2) : main refermée autour du corps de la cocotte,
          // index et majeur devant, sur le levier ; bidon : main refermée autour de 7 cm.
          const grip = (a: number) => new THREE.Quaternion().setFromAxisAngle(axis, a).multiply(close);
          this.curl.set(i, grip(f === 1 ? 0.7 : HOOD_CURL[f][k - 1]));
          this.curlBottle.set(i, grip(f === 1 ? 0.5 : BOTTLE_CURL[k - 1]));
          this.curlDrop.set(i, grip(f === 1 ? 0.85 : DROP_CURL[f][k - 1]));
        }
      }
    }
    this.fitLean();
    this.pose(0);
  }

  private curl = new Map<number, THREE.Quaternion>();
  private curlBottle = new Map<number, THREE.Quaternion>();
  private curlDrop = new Map<number, THREE.Quaternion>();
  /** Os de la main droite (doigts) : refermés autour du bidon pendant la gorgée. */
  private fingersR = new Set<number>();
  /** Axe auriculaire → index et milieu des jointures (depuis le poignet) au repos, par côté. */
  private restKnuckles: Record<string, THREE.Vector3> = {};
  private knuckleMid: Record<string, THREE.Vector3> = {};
  /** Normale de la paume au repos (vers la paume), par côté : orientation de la main (0.9.2). */
  private restPalm: Record<string, THREE.Vector3> = {};
  /** Axe de la main au repos (poignet → base du majeur) : l'os du poignet n'y est pas aligné. */
  private restHand: Record<string, THREE.Vector3> = {};
  private headCenter = V();
  private header!: Header;

  /** Couleurs et motif du maillot, lus au pixel par le shader du corps (`jerseyShader`). */
  private jersey = {
    uJ1: { value: new THREE.Color() },
    uJ2: { value: new THREE.Color() },
    uPat: { value: 0 },
    // Coupe (0.8.30) : fin de manche (0 épaule, 1 coude), bord blanc, ampleur (m), tissu côtelé.
    uSleeve: { value: 0.5 },
    uCuff: { value: 1 },
    uLoose: { value: 0 },
    uRib: { value: 0 },
    // Chaussettes (0.8.31) : haut de la chaussette (hauteur de repos, m ; < 0 = sommets d'origine),
    // couleurs de la chaussette et de la peau (la jambe nue au-dessus).
    uSockTop: { value: -1 },
    uSockC: { value: new THREE.Color(0xf2f2f2) },
    uSkinC: { value: new THREE.Color(0x8f5b3f) },
  };
  /** Haut des chaussettes du modèle (m, hauteur de repos), calculé avec `aSock`. */
  private sockTop0 = 0.3;

  /** Coupe de la tenue (0.8.30) : manches, bord, ampleur, tissu. À appeler après `setJersey`. */
  setCut(cut: string = 'course'): void {
    const C: Record<string, [number, number, number, number]> = {
      club: [0.6, 1, 0.008, 0],
      course: [0.5, 1, 0, 0],
      aero: [0.74, 0, 0, 1],
      combi: [0.82, 0, 0, 1],
    };
    const [sl, cf, lo, rb] = C[cut] ?? C.course;
    this.jersey.uSleeve.value = sl;
    this.jersey.uCuff.value = cf;
    this.jersey.uLoose.value = lo;
    this.jersey.uRib.value = rb;
  }
  private jerseyReady = false;

  /**
   * Couleur du maillot avec un motif facultatif dans une 2e couleur : bande pectorale, rayures,
   * épaules, côtés, dégradé. Depuis 0.7.5 le motif est calculé au pixel d'après la hauteur et la
   * largeur interpolées (attribut `aJer`) : bords nets au lieu de dégradés « baveux » d'un sommet
   * à l'autre. Les sommets gardent la couleur principale (repli).
   */
  setJersey(hex: string, pattern: string = 'uni', hex2 = '#f2f2f2'): void {
    const g = this.mesh.geometry;
    const src = g.userData.srgb as Uint8Array;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const [r, gg, b] = this.header.kit.jersey;
    const c1 = new THREE.Color(hex);
    const col = g.attributes.color as THREE.BufferAttribute;
    if (!g.attributes.aJer) {
      const ids: number[] = [];
      let y0 = Infinity;
      let y1 = -Infinity;
      let xm = 0;
      for (let i = 0; i < col.count; i++) {
        if (src[i * 3] === r && src[i * 3 + 1] === gg && src[i * 3 + 2] === b) {
          ids.push(i);
          y0 = Math.min(y0, pos.getY(i));
          y1 = Math.max(y1, pos.getY(i));
        }
      }
      // Largeur du buste (sans les manches) : |x| au niveau de la poitrine.
      for (const i of ids) if (pos.getY(i) > y0 + (y1 - y0) * 0.4 && pos.getY(i) < y0 + (y1 - y0) * 0.7) xm = Math.max(xm, Math.min(Math.abs(pos.getX(i)), 0.2));
      // 0.8.30 : 4e composante = position le long du bras (0 à l'épaule, 1 au coude ; −1 hors des
      // bras) pour la longueur des manches selon la coupe (`setCut`). Drapeau 0,5 = peau ou bord de
      // manche d'un bras (peut devenir manche) ; 1 = maillot.
      const jer = new Float32Array(col.count * 4);
      const si = g.attributes.skinIndex as THREE.BufferAttribute;
      const sw = g.attributes.skinWeight as THREE.BufferAttribute;
      const armBones = new Set<number>();
      this.info.forEach((b, k) => { if (/^(upperarm|lowerarm|wrist)/.test(b.name)) armBones.add(k); });
      const sh = this.restHead[this.n('upperarm01.L')];
      const el = this.restHead[this.n('lowerarm01.L')];
      const wr = this.restHead[this.n('wrist.L')];
      const arm = V().subVectors(wr, sh);
      const a2 = arm.lengthSq();
      const tEl = V().subVectors(el, sh).dot(arm) / a2;
      const armS = (i: number): number => {
        let best = 0;
        let bone = -1;
        for (let c = 0; c < 4; c++) if (sw.getComponent(i, c) > best) { best = sw.getComponent(i, c); bone = si.getComponent(i, c); }
        if (!armBones.has(bone)) return -1;
        const sg = pos.getX(i) >= 0 ? 1 : -1;
        const p = V(pos.getX(i) * sg, pos.getY(i), pos.getZ(i)).sub(sh);
        return Math.max(0, p.dot(arm) / a2 / tEl);
      };
      const isJer = new Uint8Array(col.count);
      for (const i of ids) {
        isJer[i] = 1;
        jer[i * 4] = 1;
        jer[i * 4 + 1] = (pos.getY(i) - y0) / (y1 - y0 || 1);
        jer[i * 4 + 2] = pos.getX(i) / (xm || 1); // signé : |x| pris au pixel (pas de pli au milieu)
        jer[i * 4 + 3] = armS(i);
      }
      for (let i = 0; i < col.count; i++) {
        if (isJer[i]) continue;
        const sk = armS(i);
        const skinOrCuff = (src[i * 3] === 198 && src[i * 3 + 1] === 142) || (src[i * 3] === 239 && src[i * 3 + 1] === 239);
        if (sk >= 0 && sk < 1.25 && skinOrCuff) {
          jer[i * 4] = 0.5;
          jer[i * 4 + 1] = 0.75;
          jer[i * 4 + 2] = (pos.getX(i) >= 0 ? 1 : -1) * 1.3;
          jer[i * 4 + 3] = sk;
        } else jer[i * 4 + 3] = sk >= 0 ? Math.max(sk, 1.3) : -1; // bras : au-delà des manches
      }
      g.setAttribute('aJer', new THREE.BufferAttribute(jer, 4));
      // 0.8.31 : jambes (peau ou chaussette) → (1, hauteur de repos) pour la hauteur des
      // chaussettes, calculée au pixel ; (0, 0) ailleurs.
      const legBones = new Set<number>();
      this.info.forEach((b, k) => { if (/^(upperleg|lowerleg|foot|toe)/.test(b.name)) legBones.add(k); });
      const sock = new Float32Array(col.count * 2);
      let top = 0;
      for (let i = 0; i < col.count; i++) {
        let best = 0;
        let bone = -1;
        for (let c = 0; c < 4; c++) if (sw.getComponent(i, c) > best) { best = sw.getComponent(i, c); bone = si.getComponent(i, c); }
        if (!legBones.has(bone)) continue;
        const white = src[i * 3] === 239 && src[i * 3 + 1] === 239;
        if (!white && !(src[i * 3] === 198 && src[i * 3 + 1] === 142)) continue;
        sock[i * 2] = 1;
        sock[i * 2 + 1] = pos.getY(i);
        if (white) top = Math.max(top, pos.getY(i));
      }
      g.setAttribute('aSock', new THREE.BufferAttribute(sock, 2));
      g.userData.sockTop = top;
      g.userData.jerseyIds = ids;
    }
    this.sockTop0 = (g.userData.sockTop as number) || this.sockTop0;
    for (const i of g.userData.jerseyIds as number[]) col.setXYZ(i, c1.r, c1.g, c1.b);
    col.needsUpdate = true;
    this.jersey.uJ1.value.set(hex);
    this.jersey.uJ2.value.set(hex2);
    this.jersey.uPat.value = Math.max(0, PATTERN_IDS.indexOf(pattern as JerseyPattern));
    if (!this.jerseyReady) {
      this.jerseyReady = true;
      jerseyShader(this.mesh.material as THREE.MeshStandardMaterial, this.jersey);
    }
  }

  /** Couleur du cuissard (sommets peints en noir de cuissard). */
  setBib(hex: string): number {
    const g = this.mesh.geometry;
    const src = g.userData.srgb as Uint8Array;
    const c = new THREE.Color(hex);
    const col = g.attributes.color as THREE.BufferAttribute;
    let n = 0;
    for (let i = 0; i < col.count; i++) {
      if (src[i * 3] === 12 && src[i * 3 + 1] === 12 && src[i * 3 + 2] === 15) {
        col.setXYZ(i, c.r, c.g, c.b);
        n++;
      }
    }
    col.needsUpdate = true;
    return n;
  }

  /**
   * Cheveux courts en volume : couches décalées le long des normales au-dessus de la zone peinte
   * en cheveux (technique « fourrure » par coques). Chaque couche garde moins de mèches (bruit
   * étiré d'avant en arrière) ; la lisière est effilochée ; matière mate. Liée au squelette.
   */
  hair(hex = '#4a3424'): THREE.SkinnedMesh | null {
    const g = this.mesh.geometry;
    const src = g.userData.srgb as Uint8Array;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const si = g.attributes.skinIndex as THREE.BufferAttribute;
    const sw = g.attributes.skinWeight as THREE.BufferAttribute;
    const idx = g.index!;
    const isHair = (i: number) => src[i * 3] === 43 && src[i * 3 + 1] === 30 && src[i * 3 + 2] === 20;
    // Cuir chevelu de la couleur des cheveux (un peu plus sombre).
    {
      const col = g.attributes.color as THREE.BufferAttribute;
      const hc = new THREE.Color(hex).multiplyScalar(0.8);
      for (let i = 0; i < col.count; i++) if (isHair(i)) col.setXYZ(i, hc.r, hc.g, hc.b);
      col.needsUpdate = true;
    }
    // 0.22.15 : géométrie des cheveux calculée une fois par modèle (elle ne dépend pas de la couleur).
    let hg = HAIR_GEO.get(pos) ?? null;
    if (!hg) {
    const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    // Lisière : sommets de cheveux qui touchent un triangle de peau.
    const skinPts = new Set<string>();
    const tris: number[] = [];
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (isHair(a) && isHair(b) && isHair(c)) tris.push(a, b, c);
      else for (const v of [a, b, c]) skinPts.add(key(v));
    }
    if (!tris.length) {
      HAIR_GEO.set(pos, null);
      return null;
    }
    const verts = [...new Set(tris)];
    const map = new Map<number, number>();
    verts.forEach((v, k) => map.set(v, k));
    const L = 6;
    const nv = verts.length;
    const P = new Float32Array(nv * L * 3);
    const N = new Float32Array(nv * L * 3);
    const R = new Float32Array(nv * L * 3);
    const E = new Float32Array(nv * L * 2);
    const SI = new Uint16Array(nv * L * 4);
    const SW = new Float32Array(nv * L * 4);
    const I: number[] = [];
    for (let l = 0; l < L; l++) {
      const off = 0.0006 + l * 0.0017;
      verts.forEach((v, k) => {
        const o = l * nv + k;
        const edge = skinPts.has(key(v)) ? 1 : 0;
        // Plus court sur la lisière (dégradé naturel), plus épais sur le dessus.
        const top = Math.max(0, Math.min(1, nrm.getY(v)));
        const d = off * (1 - 0.6 * edge) * (0.8 + 0.4 * top);
        P[o * 3] = pos.getX(v) + nrm.getX(v) * d;
        P[o * 3 + 1] = pos.getY(v) + nrm.getY(v) * d;
        P[o * 3 + 2] = pos.getZ(v) + nrm.getZ(v) * d;
        N.set([nrm.getX(v), nrm.getY(v), nrm.getZ(v)], o * 3);
        R.set([pos.getX(v), pos.getY(v), pos.getZ(v)], o * 3);
        E[o * 2] = edge;
        E[o * 2 + 1] = l / (L - 1);
        for (let j = 0; j < 4; j++) {
          SI[o * 4 + j] = si.getComponent(v, j);
          SW[o * 4 + j] = sw.getComponent(v, j);
        }
      });
      for (const v of tris) I.push(l * nv + map.get(v)!);
    }
    hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.BufferAttribute(P, 3));
    hg.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    hg.setAttribute('rest', new THREE.BufferAttribute(R, 3));
    hg.setAttribute('hairInfo', new THREE.BufferAttribute(E, 2));
    hg.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    hg.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
    hg.setIndex(I);
    HAIR_GEO.set(pos, hg);
    }
    if (!hg) return null;
    const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.95, metalness: 0, envMapIntensity: 0.25 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 rest;\nattribute vec2 hairInfo;\nvarying vec3 vRest;\nvarying vec2 vHair;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = rest;\nvHair = hairInfo;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRest;
          varying vec2 vHair;
          float hh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          // Mèches : cellules fines en travers, longues d'avant en arrière.
          vec3 q = vRest * vec3(900.0, 900.0, 260.0);
          float h = hh(floor(q));
          float h2 = hh(floor(q * vec3(0.5, 0.5, 0.5)) + 7.1);
          float t = vHair.y;
          // Couche 0 pleine (couvre le crâne), puis de moins en moins de mèches ; lisière effilochée.
          if (t > 0.01 && h < t * 0.82 + vHair.x * 0.25) discard;
          if (t < 0.01 && vHair.x > 0.5 + h * 0.45) discard;
          diffuseColor.rgb *= (0.5 + 0.6 * t) * (0.8 + 0.35 * h2);`,
        );
    };
    const hair = new THREE.SkinnedMesh(hg, mat);
    // Même sphère fixe que le corps (0.22.6).
    const hbs = this.mesh.boundingSphere!.clone();
    hair.boundingSphere = hbs;
    hair.computeBoundingSphere = () => hair.boundingSphere!.copy(hbs);
    hair.castShadow = false;
    this.mesh.add(hair);
    hair.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    return hair;
  }

  /** Teint de la peau (sommets peints avec la couleur de peau d'origine). */
  setSkin(hex: string): void {
    const g = this.mesh.geometry;
    const src = g.userData.srgb as Uint8Array;
    const c = new THREE.Color(hex);
    const col = g.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      if (src[i * 3] === 198 && src[i * 3 + 1] === 142 && src[i * 3 + 2] === 109) col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.jersey.uSkinC.value.copy(c);
  }

  /**
   * Chaussettes (0.8.31) : couleur et hauteur (courtes : 5 cm plus bas que le modèle ; hautes :
   * 7 cm plus haut, à mi-mollet). Dessinées au pixel par `jerseyShader` (bord net). Après `setSkin`.
   */
  setSocks(hex: string, height: string = 'moyennes'): void {
    const dy = height === 'courtes' ? -0.05 : height === 'hautes' ? 0.07 : 0;
    this.jersey.uSockTop.value = this.sockTop0 + dy;
    this.jersey.uSockC.value.set(hex);
  }

  /**
   * Gants (0.8.31) : couleur des sommets peints en gant ; mitaines = phalanges du milieu et du
   * bout à la couleur de la peau `skinHex`. Après `setSkin`.
   */
  /** Gants : couleur, mitaines ou doigts longs, rappel facultatif sur le dos de la main (0.20.0). */
  setGloves(hex: string, style: string, skinHex: string, accentHex?: string): void {
    const g = this.mesh.geometry;
    const src = g.userData.srgb as Uint8Array;
    const col = g.attributes.color as THREE.BufferAttribute;
    const si = g.attributes.skinIndex as THREE.BufferAttribute;
    const sw = g.attributes.skinWeight as THREE.BufferAttribute;
    const c = new THREE.Color(hex);
    const sk = new THREE.Color(skinHex);
    const ac = accentHex ? new THREE.Color(accentHex) : null;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const nrm = new THREE.Vector3();
    const tips = new Set<number>();
    this.info.forEach((b, k) => { if (/^finger\d-[23]\./.test(b.name)) tips.add(k); });
    for (let i = 0; i < col.count; i++) {
      if (!(src[i * 3] === 17 && src[i * 3 + 1] === 17 && src[i * 3 + 2] === 20)) continue;
      let best = 0;
      let bone = -1;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > best) { best = sw.getComponent(i, k); bone = si.getComponent(i, k); }
      const bare = style === 'mitaines' && tips.has(bone);
      let cc = bare ? sk : c;
      if (!bare && ac) {
        // Dos de la main : normale opposée à la paume, entre le poignet et les premières phalanges.
        const sd = pos.getX(i) > 0 ? 'L' : 'R';
        nrm.fromBufferAttribute(nor, i);
        if (nrm.dot(this.restPalm[sd]) < -0.45 && !tips.has(bone)) cc = ac;
      }
      col.setXYZ(i, cc.r, cc.g, cc.b);
    }
    col.needsUpdate = true;
  }

  /**
   * Casque : coque lisse construite autour du crâne. Pour chaque direction depuis le centre de la
   * tête, rayon = point du crâne le plus éloigné dans cette direction (enveloppe convexe, donc sans
   * creux ni pointes) + épaisseur. Bord inférieur continu : au-dessus des sourcils devant, au-dessus
   * des oreilles sur les côtés, sur la nuque derrière. Version aéro allongée vers l'arrière.
   * Repère : headGroup.
   */
  helmet(shape: HelmetShape, hex: string, material: THREE.MeshStandardMaterial, visorHex = '#2a3a55', pattern = 'uni', hex2 = '#16171b'): THREE.Mesh {
    const g = this.mesh.geometry;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const si = g.attributes.skinIndex as THREE.BufferAttribute;
    const head = this.n('head');
    const eye = V(...this.header.eyes);
    const c = V(0, eye.y - 0.005, this.headCenter.z - 0.012);
    const pts: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (si.getX(i) !== head) continue;
      const y = pos.getY(i);
      if (y < eye.y - 0.06) continue;
      pts.push(pos.getX(i) - c.x, y - c.y, pos.getZ(i) - c.z);
    }
    // 0.22.15 : portées gardées par direction (même crâne pour tous les cyclistes : chaque casque
    // de cycliste IA refaisait 200 ms de calcul au chargement).
    let memo = REACH.get(pos);
    if (!memo) REACH.set(pos, (memo = new Map()));
    const reach = (d: THREE.Vector3): number => {
      const k = `${d.x.toFixed(6)},${d.y.toFixed(6)},${d.z.toFixed(6)}`;
      const hit = memo!.get(k);
      if (hit !== undefined) return hit;
      let m = 0;
      for (let i = 0; i < pts.length; i += 3) m = Math.max(m, pts[i] * d.x + pts[i + 1] * d.y + pts[i + 2] * d.z);
      memo!.set(k, m);
      return m;
    };
    const dir = (th: number, v: number, out: THREE.Vector3) => out.set(Math.sin(v) * Math.sin(th), Math.cos(v), Math.sin(v) * Math.cos(th));
    const T = 96; // azimuts (θ = 0 : face)
    const NV = 30; // rangées du sommet au bord
    const clm = shape.ears;
    const thick = shape.thick;
    const d = V();
    // Bord : hauteur visée selon l'azimut (devant → derrière), puis angle polaire correspondant.
    const vEdge: number[] = [];
    for (let t = 0; t < T; t++) {
      const th = (t / T) * Math.PI * 2;
      const back = (1 - Math.cos(th)) / 2;
      const side = Math.abs(Math.sin(th));
      // CLM (0.8.13) : coque qui descend sur les oreilles, visière devant.
      const yE = eye.y + 0.028 + side * (0.012 - shape.earDrop) - Math.pow(back, 1.4) * ((clm ? 0.1 : 0.11) + shape.nape);
      let lo = 0.2;
      let hi = 2.6;
      for (let it = 0; it < 22; it++) {
        const v = (lo + hi) / 2;
        dir(th, v, d);
        const y = c.y + d.y * (reach(d) + thick);
        if (y > yE) lo = v;
        else hi = v;
      }
      vEdge.push(lo);
    }
    // Lissage du bord (moyenne glissante circulaire).
    const vs = vEdge.map((_, t) => (vEdge[(t + T - 1) % T] + 2 * vEdge[t] + vEdge[(t + 1) % T]) / 4);
    const P: number[] = [];
    const C: number[] = [];
    const base = new THREE.Color(hex);
    const second = new THREE.Color(hex2);
    const dark = new THREE.Color(0x0c0c0e);
    // Casque bicolore (0.8.25) : part de la 2e couleur selon la direction depuis le centre de la tête
    // (x : vers le côté, z : vers l'avant), bords adoucis sur ~3 cm de coque.
    // (vRel : 0 au sommet, 1 au bord.) Les aérations restent sombres par-dessus.
    const paint = (q: THREE.Vector3, vRel: number): number => {
      const ax = Math.abs(q.x);
      if (pattern === 'bord') return smoothstep((vRel - 0.72) / 0.06);
      if (pattern === 'dessus') return 1 - smoothstep((vRel - 0.42) / 0.06);
      if (pattern === 'arriere') return 1 - smoothstep((q.z + 0.12) / 0.1);
      if (pattern === 'flancs') return smoothstep((ax - 0.6) / 0.06);
      return 0;
    };
    const linerC = new THREE.Color(0x26272a);
    const p = V();
    const off = V(...this.headCenter.toArray()).negate();
    const smoothstep = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    const dd = V();
    const hole: number[] = [];
    // Forme (0.8.55, revue d'après les photos de l'utilisateur) : volume gonflé (`bulk`), queue
    // courte, arrière tronqué en Kamm (`kamm` : plan à cette distance derrière le centre), bec au-
    // dessus de la visière (`beak`). Point p sur la coque de base, direction (th, v), vRel 0 → 1.
    const shapeAt = (q: THREE.Vector3, th: number, v: number, vRel: number) => {
      dir(th, v, dd);
      // Volume nul au bord : la coque se referme vers la tête au lieu de déborder en rebord.
      if (shape.bulk > 0) q.addScaledVector(dd, shape.bulk * (0.6 + 0.4 * Math.sin(v)) * (1 - smoothstep((vRel - 0.55) / 0.45)));
      const behind = Math.max(0, -Math.cos(th));
      if (shape.tail > 0) {
        const k = Math.pow(behind, shape.tailBack) * Math.pow(Math.sin(v), shape.tailLow);
        q.z -= k * shape.tail;
        q.y -= k * shape.drop;
        if (shape.taper > 0) q.x -= (q.x - c.x) * shape.taper * Math.pow(behind, 2.5) * Math.sin(v);
      }
      if (shape.kamm > 0) {
        const cut = c.z - shape.kamm;
        // Compression douce derrière le plan (pente 1 au plan, 0,18 loin derrière) : pas d'arête.
        const x = cut - q.z;
        if (x > 0) q.z = cut - (x * 0.18 + 0.82 * 0.016 * (1 - Math.exp(-x / 0.016)));
      }
      if (shape.beak > 0) {
        const front = Math.pow(Math.max(0, Math.cos(th)), 3);
        const k = front * smoothstep((vRel - 0.5) / 0.45);
        q.z += k * shape.beak;
        q.y -= k * shape.beak * 0.25;
      }
    };
    for (let t = 0; t < T; t++) {
      const th = (t / T) * Math.PI * 2;
      for (let j = 0; j <= NV; j++) {
        const v = Math.max(0.001, (vs[t] * j) / NV);
        dir(th, v, d);
        const r = reach(d) + thick;
        p.copy(c).addScaledVector(d, r);
        shapeAt(p, th, v, j / NV);
        // 0.7.0 : aérations creusées (route : 7 fentes longitudinales + 2 frontales ; aéro : 2),
        // calotte en polystyrène noir visible sous la coque (2 dernières rangées, en retrait).
        const a = ((th + Math.PI) % (Math.PI * 2)) - Math.PI; // -π..π, 0 = face
        const vRel = j / NV;
        let vent = 0;
        const ad = (u: number, v2: number) => {
          const e = Math.abs(u - v2) % (Math.PI * 2);
          return e > Math.PI ? Math.PI * 2 - e : e;
        };
        if (shape.vents === 'ajoure') {
          // Grimpeur (0.8.55) : 9 grandes fentes d'avant en arrière, coque réduite à des arêtes.
          for (const x0 of [0, 0.25, -0.25, 0.5, -0.5, 0.76, -0.76, 1.02, -1.02]) {
            for (const x of [x0, Math.PI - x0]) {
              const w = 0.13;
              const along = smoothstep((vRel - 0.08) / 0.07) * (1 - smoothstep((vRel - (x === x0 ? 0.76 : 0.66)) / 0.07));
              vent = Math.max(vent, (1 - smoothstep((ad(a, x) - w * 0.5) / (w * 0.4))) * along);
            }
          }
        } else if (shape.vents === 'semi') {
          // Polyvalent (0.8.55) : 3 fentes frontales, 2 sorties à l'arrière, coque lisse au-dessus.
          for (const x of [0, 0.3, -0.3]) {
            const along = smoothstep((vRel - 0.5) / 0.05) * (1 - smoothstep((vRel - 0.8) / 0.05));
            vent = Math.max(vent, (1 - smoothstep((ad(a, x) - 0.05) / 0.035)) * along);
          }
          for (const x of [Math.PI - 0.35, Math.PI + 0.35]) {
            const along = smoothstep((vRel - 0.55) / 0.05) * (1 - smoothstep((vRel - 0.78) / 0.05));
            vent = Math.max(vent, (1 - smoothstep((ad(a, x) - 0.06) / 0.04)) * along);
          }
        } else if (shape.vents === 'route') {
          // Fentes d'avant en arrière : méridiens vers la face (x) et vers la nuque (π − x).
          const ad = (u: number, v2: number) => {
            const e = Math.abs(u - v2) % (Math.PI * 2);
            return e > Math.PI ? Math.PI * 2 - e : e;
          };
          for (const x0 of [0, 0.3, -0.3, 0.62, -0.62]) {
            for (const x of [x0, Math.PI - x0]) {
              const w = 0.085;
              const along = smoothstep((vRel - 0.1) / 0.08) * (1 - smoothstep((vRel - (x === x0 ? 0.7 : 0.6)) / 0.08));
              vent = Math.max(vent, (1 - smoothstep((ad(a, x) - w * 0.5) / (w * 0.5))) * along);
            }
          }
          for (const x of [0.17, -0.17]) {
            const along = smoothstep((vRel - 0.62) / 0.05) * (1 - smoothstep((vRel - 0.82) / 0.05));
            vent = Math.max(vent, (1 - smoothstep((Math.abs(a - x) - 0.07) / 0.04)) * along);
          }
        } else if (shape.vents === 'clm') {
          // Deux petites prises d'air au-dessus du front, coque lisse ailleurs.
          for (const x of [0.16, -0.16]) {
            const along = smoothstep((vRel - 0.74) / 0.04) * (1 - smoothstep((vRel - 0.86) / 0.04));
            vent = Math.max(vent, (1 - smoothstep((Math.abs(a - x) - 0.035) / 0.025)) * along);
          }
        } else {
          // Aéro (0.8.55) : trois fentes au-dessus du front, deux sorties d'air sur les flancs arrière.
          for (const x of [0, 0.32, -0.32]) {
            const along = smoothstep((vRel - 0.66) / 0.04) * (1 - smoothstep((vRel - 0.84) / 0.04));
            vent = Math.max(vent, (1 - smoothstep((ad(a, x) - 0.045) / 0.03)) * along);
          }
          for (const x of [2.2, -2.2]) {
            const along = smoothstep((vRel - 0.62) / 0.04) * (1 - smoothstep((vRel - 0.8) / 0.04));
            vent = Math.max(vent, (1 - smoothstep((ad(a, x) - 0.07) / 0.04)) * along);
          }
        }
        const liner = j >= NV - 1;
        // Ouverture autour de l'oreille (0.8.58, chrono) : arche ouverte vers le bas, centrée un
        // peu derrière le côté de la tête ; liseré sombre (tranche de la coque) autour.
        let ear = 9;
        if (shape.earHole) {
          const ea = (Math.abs(a) - (Math.PI / 2 + 0.12)) / 0.3;
          const ey = (p.y - (eye.y - 0.035)) / 0.05;
          ear = ea * ea + ey * ey;
        }
        // Bord lisse : alpha interpolé entre les sommets, coupé à 0,5 (alphaTest du matériau).
        hole.push(ear < 0.55 ? 1 : 0);
        const alpha = Math.min(1, Math.max(0, 0.5 + (ear - 1) * 2.5));
        const rimK = shape.earHole ? 1 - smoothstep((ear - 1.05) / 0.35) : 0;
        p.addScaledVector(d, -vent * 0.016 - (liner ? 0.006 : 0));
        p.add(off);
        P.push(p.x, p.y, p.z);
        const col = liner ? linerC : base.clone().lerp(second, paint(d, vRel)).lerp(dark, vent).lerp(linerC, rimK);
        C.push(col.r, col.g, col.b, alpha);
      }
    }
    const I: number[] = [];
    const id = (t: number, j: number) => (t % T) * (NV + 1) + j;
    for (let t = 0; t < T; t++) {
      for (let j = 0; j < NV; j++) {
        const a = id(t, j);
        const b = id(t + 1, j);
        const e = id(t, j + 1);
        const f = id(t + 1, j + 1);
        if (hole[a] + hole[b] + hole[e] + hole[f] === 4) continue;
        I.push(a, e, b, b, e, f);
      }
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    hg.setAttribute('color', new THREE.Float32BufferAttribute(C, 4));
    hg.setIndex(I);
    hg.computeVertexNormals();
    const m = new THREE.Mesh(hg, material);
    m.castShadow = true;
    if (shape.visor) {
      // Visière : écran fumé fixé sous le bord avant, d'une tempe à l'autre, qui descend sous les yeux.
      const VT = 48;
      const VR = 8;
      const span = 1.2;
      const VP: number[] = [];
      const VI: number[] = [];
      const h = V(0, 0, 0);
      for (let t = 0; t <= VT; t++) {
        const th = -span + (2 * span * t) / VT;
        const tt = Math.round((((th / (Math.PI * 2)) % 1) + 1) % 1 * T) % T;
        dir((tt / T) * Math.PI * 2, vs[tt] * 0.97, d);
        const top = c.clone().addScaledVector(d, reach(d) + thick + 0.002);
        shapeAt(top, (tt / T) * Math.PI * 2, vs[tt] * 0.97, 0.97);
        h.set(Math.sin(th), 0, Math.cos(th));
        const by = eye.y - 0.042 + 0.03 * Math.pow(Math.abs(th) / span, 2.2);
        const bot = V(c.x, by, c.z).addScaledVector(h, reach(h) + 0.024 + 0.006 * Math.cos(th) + shape.beak * 0.5 * Math.pow(Math.max(0, Math.cos(th)), 2));
        for (let r = 0; r <= VR; r++) {
          const u = r / VR;
          const q = top.clone().lerp(bot, u).addScaledVector(h, Math.sin(u * Math.PI) * 0.007).add(off);
          VP.push(q.x, q.y, q.z);
        }
      }
      for (let t = 0; t < VT; t++) {
        for (let r = 0; r < VR; r++) {
          const a = t * (VR + 1) + r;
          const b = a + VR + 1;
          VI.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
      const vg = new THREE.BufferGeometry();
      vg.setAttribute('position', new THREE.Float32BufferAttribute(VP, 3));
      vg.setIndex(VI);
      vg.computeVertexNormals();
      const visorMat = new THREE.MeshPhysicalMaterial({ color: visorHex, metalness: 0.55, roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.62, side: THREE.DoubleSide, envMapIntensity: 2, depthWrite: false });
      const visor = new THREE.Mesh(vg, visorMat);
      visor.renderOrder = 2;
      m.add(visor);
    }
    // Sangles : de l'avant et de l'arrière de l'oreille vers un passant sous l'oreille, puis sous le menton.
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.8 });
    const rimAt = (th: number) => {
      const t = Math.round(((th / (Math.PI * 2)) % 1 + 1) % 1 * T) % T;
      dir((t / T) * Math.PI * 2, vs[t] * 0.985, d);
      return c.clone().addScaledVector(d, reach(d) + thick * 0.6);
    };
    const chin = eye.clone().add(V(0, -0.118, -0.012));
    const straps: THREE.BufferGeometry[] = [];
    for (const sgn of [1, -1]) {
      const fr = rimAt(sgn * (Math.PI / 2 - 0.3));
      const bk = rimAt(sgn * (Math.PI / 2 + 0.55));
      const buckle = V((Math.abs(fr.x) + 0.004) * sgn, eye.y - 0.06, (fr.z + bk.z) / 2 + 0.006);
      const jaw = V(sgn * 0.045, eye.y - 0.1, eye.z - 0.045);
      for (const pts2 of [[fr, buckle], [bk, buckle], [buckle, jaw, chin]]) {
        const curve = new THREE.CatmullRomCurve3(pts2.map((q) => q.clone().add(off)));
        straps.push(new THREE.TubeGeometry(curve, 10, 0.0032, 5, false).toNonIndexed());
      }
      const p = buckle.clone().add(off);
      straps.push(new THREE.BoxGeometry(0.004, 0.012, 0.016).translate(p.x, p.y, p.z).toNonIndexed());
    }
    // 0.22.0 : sangles et passants en un seul maillage (8 appels de dessin auparavant), sans ombre.
    for (const g of straps) { g.deleteAttribute('uv'); }
    const strapMesh = new THREE.Mesh(mergeGeometries(straps)!, strapMat);
    strapMesh.castShadow = false;
    m.add(strapMesh);
    return m;
  }

  /** Points de la tête (repère de l'avatar), pour les objets ajustés au visage. */
  private headPoints(minY: number): number[] {
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const si = this.mesh.geometry.attributes.skinIndex as THREE.BufferAttribute;
    const head = this.n('head');
    const out: number[] = [];
    for (let i = 0; i < pos.count; i++) if (si.getX(i) === head && pos.getY(i) > minY) out.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    return out;
  }

  /**
   * Lunettes ajustées au visage (refaites en 0.8.13 : bords nets, surface lisse). Un seul profil
   * horizontal du visage à hauteur des yeux (lissé, jamais en dessous du visage), puis des verres
   * dont les sommets suivent exactement leur contour : bande unique (écran, masque) ou deux
   * ellipses (cerclées). La monture est une bande de sommets dédoublés (bord net). Repère : headGroup.
   */
  glasses(material: THREE.Material, model: GlassesModel = 'ecran', lensHex = '#4a6f96'): THREE.Mesh {
    const eye = V(...this.header.eyes);
    const pts = this.headPoints(eye.y - 0.06);
    const c = V(0, eye.y, eye.z - 0.075);
    const off = V(...this.headCenter.toArray()).negate();
    // Profil : distance du visage dans chaque direction horizontale, sur la bande des yeux.
    const NT = 96;
    const TH = 1.25;
    const raw: number[] = [];
    for (let t = 0; t <= NT; t++) {
      const th = -TH + (2 * TH * t) / NT;
      const dx = Math.sin(th);
      const dz = Math.cos(th);
      let r = 0;
      for (let i = 0; i < pts.length; i += 3) {
        const dy = pts[i + 1] - eye.y;
        if (dy < -0.014 || dy > 0.02) continue;
        r = Math.max(r, (pts[i] - c.x) * dx + (pts[i + 2] - c.z) * dz);
      }
      raw.push(r);
    }
    let prof = raw.slice();
    for (let pass = 0; pass < 10; pass++) {
      prof = prof.map((v, k) => (prof[Math.max(0, k - 1)] + 2 * v + prof[Math.min(NT, k + 1)]) / 4);
      if (pass % 3 === 2) prof = prof.map((v, k) => Math.max(v, raw[k]));
    }
    const radius = (th: number) => {
      const u = Math.min(NT, Math.max(0, ((th + TH) / (2 * TH)) * NT));
      const k = Math.min(NT - 1, Math.floor(u));
      return prof[k] + (prof[k + 1] - prof[k]) * (u - k);
    };
    const gap = model === 'masque' ? 0.017 : 0.013;
    /** Point de la surface des verres (azimut, hauteur relative aux yeux) ; le bas s'écarte un peu. */
    const at = (th: number, dy: number, lift = 0) => {
      const r = radius(th) + gap - dy * 0.22 + lift;
      return V(c.x + Math.sin(th) * r, eye.y + dy, c.z + Math.cos(th) * r).add(off);
    };
    const P: number[] = [];
    const C: number[] = [];
    const I: number[] = [];
    const lens = new THREE.Color(lensHex);
    const frame = new THREE.Color(0x121417);
    const push = (q: THREE.Vector3, col: THREE.Color) => {
      P.push(q.x, q.y, q.z);
      C.push(col.r, col.g, col.b);
      return P.length / 3 - 1;
    };
    /** Grille (colonnes × rangées) dont les sommets sont donnés par `f(u, v)`, couleur par rangée. */
    const sheet = (cols: number, rowsV: number[], f: (u: number, v: number) => THREE.Vector3, colOf: (v: number, k: number) => THREE.Color) => {
      const base = P.length / 3;
      rowsV.forEach((v, k) => {
        for (let t = 0; t <= cols; t++) push(f(t / cols, v), colOf(v, k));
      });
      for (let k = 0; k < rowsV.length - 1; k++) {
        if (rowsV[k] === rowsV[k + 1]) continue;
        for (let t = 0; t < cols; t++) {
          const a = base + k * (cols + 1) + t;
          const b = a + cols + 1;
          I.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    };
    let temple: THREE.Vector3[] = [];
    if (model === 'cerclees') {
      // Deux verres ovales cerclés et un pont.
      const ring = [0, 0.2, 0.4, 0.6, 0.8, 0.86, 0.86, 1.0, 1.06];
      for (const sx of [-1, 1]) {
        sheet(
          40,
          ring,
          (u, rho) => {
            const ph = u * Math.PI * 2;
            return at(sx * 0.42 + Math.cos(ph) * 0.3 * rho, -0.002 + Math.sin(ph) * 0.0165 * rho, rho > 0.9 ? 0.0012 : 0);
          },
          (_v, k) => (k <= 5 ? lens : frame),
        );
        temple.push(at(sx * 0.72, 0.006, 0.001));
      }
      sheet(8, [0.0045, 0.009], (u, dy) => at(-0.13 + u * 0.26, dy, 0.0015), () => frame);
    } else {
      // Écran ou masque : une bande d'une tempe à l'autre, plus étroite au nez et vers les tempes.
      const span = model === 'masque' ? 1.02 : 0.94;
      const hi = model === 'masque' ? 0.026 : 0.017;
      const lo = model === 'masque' ? -0.03 : -0.019;
      const thOf = (u: number) => -span + 2 * span * u;
      const shape = (th: number) => {
        const a = Math.abs(th);
        return a < 0.4 ? 0.7 + (a / 0.4) * 0.3 : 1 - ((a - 0.4) / (span - 0.4)) * 0.38;
      };
      // Bas du verre : échancrure du nez (courbe douce).
      const bottom = (th: number) => lo * shape(th) * (1 - 0.62 * Math.exp(-Math.pow(th / 0.12, 2)));
      const rim = model === 'masque' ? 0.0045 : 0.0035;
      const rowsV = [0, 0.25, 0.5, 0.75, 1, 1, 1.0001];
      sheet(
        72,
        [...rowsV.slice(0, 5), 1, 1.0001],
        (u, v) => {
          const th = thOf(u);
          const top = hi * shape(th);
          const bot = bottom(th);
          const lensTop = top - rim;
          const dy = v <= 1 ? bot + (lensTop - bot) * v : top;
          return at(th, dy);
        },
        (_v, k) => (k <= 4 ? lens : frame),
      );
      // Monture : bande au-dessus du verre, sommets dédoublés (bord net), légèrement en avant.
      sheet(
        72,
        [0, 1],
        (u, v) => {
          const th = thOf(u);
          const top = hi * shape(th);
          return at(th, top - rim + rim * v, 0.0008);
        },
        () => frame,
      );
      temple = [at(-span, hi * shape(span) * 0.4, 0.001), at(span, hi * shape(span) * 0.4, 0.001)];
      if (model === 'masque') {
        // Bord inférieur fin aussi (masque cerclé).
        sheet(72, [0, 1], (u, v) => { const th = thOf(u); const b = bottom(th); return at(th, b - 0.0015 + 0.0015 * v, 0.0008); }, () => frame);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    // Branches fines jusqu'aux oreilles.
    const armMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4 });
    const arms: THREE.BufferGeometry[] = [];
    for (const a of temple) {
      const ear = V(Math.sign(a.x) * (Math.abs(a.x) + 0.004), a.y + 0.003, eye.z - 0.1 + off.z);
      const len = a.distanceTo(ear);
      const mid = a.clone().add(ear).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), ear.clone().sub(a).normalize());
      arms.push(new THREE.CylinderGeometry(0.0022, 0.0022, len, 6).applyQuaternion(q).translate(mid.x, mid.y, mid.z));
    }
    // 0.22.0 : les deux branches en un seul maillage.
    if (arms.length) {
      const armMesh = new THREE.Mesh(mergeGeometries(arms)!, armMat);
      armMesh.castShadow = false;
      m.add(armMesh);
    }
    return m;
  }

  /** Globes oculaires (le corps MakeHuman a des orbites vides). Repère : headGroup. */
  eyeballs(): THREE.Group {
    const g = new THREE.Group();
    const e = this.header.eyeL ? V(...this.header.eyeL) : V(...this.header.eyes).add(V(0.03, 0, 0));
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e4de, roughness: 0.3 });
    const iris = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.2 });
    // 0.22.0 : deux maillages (blancs, iris) au lieu de quatre.
    const balls: THREE.BufferGeometry[] = [];
    const pupils: THREE.BufferGeometry[] = [];
    for (const sx of [1, -1]) {
      const c = V(e.x * sx, e.y, e.z - 0.009).sub(this.headCenter);
      balls.push(new THREE.SphereGeometry(0.0118, 16, 12).translate(c.x, c.y, c.z));
      pupils.push(new THREE.SphereGeometry(0.0055, 12, 8).translate(c.x, c.y, c.z + 0.0085));
    }
    for (const [geos, mat] of [[balls, white], [pupils, iris]] as const) {
      const mm = new THREE.Mesh(mergeGeometries(geos)!, mat);
      mm.castShadow = false;
      g.add(mm);
    }
    return g;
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

  /**
   * Bas du cintre (0.9.6, photo de l'utilisateur) : main par-dessus le tube côté extérieur, doigts
   * repliés dessous, pouce par-dessus à l'intérieur ; poignet au-dessus et un peu en arrière.
   */
  private static DROP_HAND = V(-0.08, -0.82, 0.55).normalize();
  private dropKnuckle(side: number): THREE.Vector3 {
    return V((DROP_BAR.x + 0.028) * side, DROP_BAR.y - 0.012, DROP_BAR.z + 0.01);
  }
  private dropWrist(side: number): THREE.Vector3 {
    const d = Avatar.DROP_HAND;
    return this.dropKnuckle(side).addScaledVector(V(d.x * side, d.y, d.z), -0.105);
  }

  /** Inclinaison du buste mains en bas du cintre : bras à 88 % de leur longueur (calculée une fois). */
  private dropLean = NaN;
  private fitDrops(): number {
    if (!Number.isNaN(this.dropLean)) return this.dropLean;
    let best = this.lean;
    let err = Infinity;
    for (let a = this.lean; a <= this.lean + 0.9; a += 0.01) {
      this.solveTorso(0, a - this.lean, 0, 0, 0, 0, 0);
      const sh = this.wp[this.n('upperarm01.L')];
      const d = sh.distanceTo(this.dropWrist(1)) / (this.upperArm + this.foreArm);
      if (Math.abs(d - 0.88) < err) {
        err = Math.abs(d - 0.88);
        best = a;
      }
    }
    this.dropLean = best;
    return best;
  }

  /** Plat du cintre : jointures devant et au-dessus du tube, poing fermé autour, poignet derrière. */
  private static TOP_HAND = V(0, -0.3, 1).normalize();
  private topKnuckle(side: number): THREE.Vector3 {
    return V(TOP_BAR.x * side, TOP_BAR.y + 0.022, TOP_BAR.z + 0.02);
  }
  private topWrist(side: number): THREE.Vector3 {
    return this.topKnuckle(side).addScaledVector(Avatar.TOP_HAND, -0.1);
  }

  private wristTarget(side: number, aero = 0, drops = 0, tops = 0): THREE.Vector3 {
    const h = this.bike.hood;
    // Prise « poignée de main » (photos de l'utilisateur) : poignet à l'extérieur et en arrière de
    // la cocotte, à hauteur de son dessus ; la main l'entoure, le haut de la cocotte dépasse.
    const w = V((h.x + 0.034) * side, h.y + 0.004, h.z - 0.103);
    if (drops > 0) w.lerp(this.dropWrist(side), drops);
    if (tops > 0) w.lerp(this.topWrist(side), tops);
    if (aero > 0) w.lerp(this.aeroWrist(side), aero);
    return w;
  }

  /**
   * Position couchée (0.8.32, spécification de l'utilisateur) : le poids repose sur les coudes. Le
   * buste est calé à ~18° de l'horizontale, le bras descend presque à la verticale de l'épaule
   * (8° vers l'avant) jusqu'au coude (écart des coudes 15 cm), l'avant-bras part vers l'avant
   * en montant de 10° : angle épaule–coude–poignet ≈ 92°. Les prolongateurs sont ensuite
   * construits sous ces points (`aeroPoints`), le contact est donc exact.
   */
  private aeroFit: { lean: number; elbow: THREE.Vector3; wrist: THREE.Vector3 } | null = null;
  private aeroBob = 0;
  private fitAero(): { lean: number; elbow: THREE.Vector3; wrist: THREE.Vector3 } {
    if (this.aeroFit) return this.aeroFit;
    const keep = this.act.aero;
    const shMid = () => this.wp[this.n('upperarm01.L')].clone().add(this.wp[this.n('upperarm01.R')]).multiplyScalar(0.5);
    const hipMid = () => this.wp[this.n('upperleg01.L')].clone().add(this.wp[this.n('upperleg01.R')]).multiplyScalar(0.5);
    let best = this.lean;
    let err = Infinity;
    for (let a = this.lean; a <= 2.1; a += 0.005) {
      this.solveTorso(0, a - this.lean, 0, 0, 0, 0, 1);
      const d = shMid().sub(hipMid());
      const ang = Math.atan2(d.y, d.z);
      const e = Math.abs(ang - (18 * Math.PI) / 180);
      if (e < err) {
        err = e;
        best = a;
      }
    }
    this.solveTorso(0, best - this.lean, 0, 0, 0, 0, 1);
    const sh = this.wp[this.n('upperarm01.L')].clone();
    const ex = 0.075;
    const lat = Math.min(this.upperArm * 0.6, Math.abs(sh.x - ex));
    const r = Math.sqrt(this.upperArm * this.upperArm - lat * lat);
    const up8 = (8 * Math.PI) / 180;
    const elbow = V(ex, sh.y - r * Math.cos(up8), sh.z + r * Math.sin(up8));
    const up10 = (10 * Math.PI) / 180;
    const fw = V(-0.012, Math.sin(up10), Math.cos(up10)).normalize();
    const wrist = elbow.clone().addScaledVector(fw, this.foreArm);
    this.act.aero = keep;
    this.aeroFit = { lean: best, elbow, wrist };
    return this.aeroFit;
  }

  /** Coude et poignet gauches couchés (repère du vélo), pour construire les prolongateurs. */
  aeroPoints(): { elbow: THREE.Vector3; wrist: THREE.Vector3 } {
    const f = this.fitAero();
    return { elbow: f.elbow.clone(), wrist: f.wrist.clone() };
  }

  private aeroWrist(side: number): THREE.Vector3 {
    const w = this.fitAero().wrist;
    return V(w.x * side, w.y + this.aeroBob, w.z);
  }

  /** Propagation des positions (cinématique directe) à partir des rotations mondiales. */
  private fk(i: number): void {
    const p = this.info[i].parent;
    if (p < 0) return;
    this.wp[i].copy(this.restHead[i]).sub(this.restHead[p]).applyQuaternion(this.wq[p]).add(this.wp[p]);
  }

  /** Vue cockpit : tête (et casque, lunettes, cheveux qui y sont accrochés) réduite à rien. */
  hideHead(on: boolean): void {
    this.bones[this.n('head')].scale.setScalar(on ? 1e-3 : 1);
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
  private solveTorso(sway: number, extraLean = 0, roll = 0, twist = 0, hipX = 0, shoulderRoll = 0, aero = this.act.aero): void {
    // Couché : bassin basculé vers l'avant (antéversion).
    const tilt = this.pelvisTilt + 0.42 * aero;
    const root = this.n('root');
    // 0.8.28 : `roll` = roulis du vélo (danseuse), qui pivote au sol sous le cycliste. Le corps est
    // posé dans le repère du sol puis ramené dans celui du vélo : bassin presque immobile (il suit
    // 40 % du roulis), épaules à `shoulderRoll` (≤ 2,5°), tête droite.
    this.wq[root].copy(rotX(tilt)).premultiply(new THREE.Quaternion().setFromAxisAngle(Z, sway - roll * 0.6));
    this.wp[root].set(0, 0, 0);
    // Place la racine pour que les hanches tombent au-dessus de la selle.
    const hipL = this.restHead[this.n('upperleg01.L')];
    const hipR = this.restHead[this.n('upperleg01.R')];
    const mid = hipL.clone().add(hipR).multiplyScalar(0.5).sub(this.restHead[root]).applyQuaternion(this.wq[root]);
    // Danseuse : bassin au-dessus du pédalier, un peu plus haut ; il balance à l'opposé du vélo.
    const st = smoothstep(Math.min(1, this.act.stand));
    // Le bassin glisse un peu au-dessus de la pédale qui pousse (`hipX`, repère du sol).
    const hip = this.bike.hip.clone().add(V(-sway * 0.25 * st + hipX, this.standLift * st + (this.aeroBob - 0.01) * aero, STAND_FWD * st + 0.045 * aero)); // couché : sur le bec de selle
    const hb = groundToBike(hip.x, hip.y, roll);
    this.wp[root].set(hb.x, hb.y, hip.z).sub(mid);
    const spine = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'];
    const lean = this.lean + extraLean;
    spine.forEach((s, k) => {
      const f0 = (k + 1) / spine.length;
      // Couché : vertèbres presque toutes au même angle (dos plat, 0.8.33) au lieu d'une courbe.
      const f = f0 + (1 - (1 - f0) * (1 - f0) * (1 - f0) - f0) * aero;
      const world = roll * 0.4 + (shoulderRoll - roll * 0.4) * f; // roulis dans le repère du sol
      this.setWorld(this.n(s), rotX(tilt + (lean - tilt) * f).premultiply(rotY(twist * f)).premultiply(rotZ(world - roll)));
    });
    // Cou puis tête : la tête se relève (regard vers l'avant), tourne et s'incline selon les gestes.
    // Couché : tête rentrée, nuque dans le prolongement du dos, regard vers l'avant par le haut
    // des yeux (tête un peu plus baissée).
    // Bas du cintre : buste plus bas, tête relevée pour regarder la route.
    const headA = 0.35 + 0.24 * Math.min(1, this.act.drops) * (1 - aero) + this.act.pitch - 0.12 * smoothstep(Math.min(1, this.act.stand)) + 0.34 * aero;
    const yaw = this.act.yaw;
    const nk = 1 - 0.8 * aero; // couché : nuque dans l'axe du dos, casque dans le prolongement
    ['neck01', 'neck02', 'neck03'].forEach((s, k) =>
      this.setWorld(this.n(s), rotX(lean + ((headA - lean) * (k + 1) * nk) / 4).premultiply(rotY(twist * (1 - (k + 1) / 4) + (yaw * (k + 1)) / 5)).premultiply(rotZ(shoulderRoll * (1 - (k + 1) / 4) - roll))),
    );
    this.setWorld(this.n('head'), rotX(headA).premultiply(rotY(yaw)).premultiply(rotZ(-roll)));
    for (const side of ['L', 'R']) {
      this.follow(this.n(`pelvis.${side}`));
      this.follow(this.n(`clavicle.${side}`));
      if (aero > 0) {
        // Épaules haussées vers les oreilles et rentrées vers l'avant (« shrug » aéro).
        const sg = side === 'L' ? 1 : -1;
        const c = this.n(`clavicle.${side}`);
        this.setWorld(c, this.wq[c].clone().multiply(rotZ(0.14 * aero * sg)).multiply(rotY(-0.14 * aero * sg)));
      }
      this.follow(this.n(`shoulder01.${side}`));
      this.follow(this.n(`upperarm01.${side}`));
    }
  }

  private q = new THREE.Quaternion();
  /** Danseuse : hauteur du bassin au-dessus de la selle (m), selon la pédale la plus basse. */
  private standLift = 0.05;

  /**
   * En danseuse, le bassin se lève au-dessus de la selle et s'avance au-dessus du pédalier.
   * Hauteur de base constante (la plus haute que permet la jambe tendue sur tout le tour) et léger
   * mouvement de piston très doux, deux fois par tour (bas quand les manivelles sont verticales) :
   * plus d'allers-retours vers la selle à chaque coup de pédale (capture iPad 0.5.10).
   */
  private standBase = NaN;
  private capAt(angle: number): number {
    const b = this.bike;
    // Jambe tendue (1 cm de marge au plus) : debout, le genou se verrouille en bas du tour.
    const reach = this.thigh + this.shin + 0.01;
    let cap = Infinity;
    for (const s of [1, -1]) {
      const a = angle + (s > 0 ? 0 : Math.PI);
      const td = ankling(a) + STAND_TOE + this.footPitch;
      const ankle = V(b.pedalX * s * 0.6, b.bb.y - Math.sin(a) * b.crank + 0.03 + Math.sin(td) * this.footLen, b.bb.z + Math.cos(a) * b.crank - Math.cos(td) * this.footLen);
      const dx = b.hip.x - ankle.x;
      const dz = b.hip.z + STAND_FWD - ankle.z;
      cap = Math.min(cap, ankle.y + Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)) - b.hip.y);
    }
    return cap;
  }
  /**
   * Buste en danseuse : redressé et avancé, épaules au-dessus du cintre, bras presque tendus
   * (93 % de leur longueur jusqu'aux cocottes). Calculé une fois, comme `fitLean`.
   */
  private standLean = 0.6;
  private fitStandLean(): void {
    const keepStand = this.act.stand;
    const keepLift = this.standLift;
    this.act.stand = 1;
    this.standLift = this.standBase;
    let best = this.lean;
    let err = Infinity;
    for (let a = 0.3; a <= 1.3; a += 0.01) {
      this.solveTorso(0, a - this.lean);
      const sh = this.wp[this.n('upperarm01.L')];
      const d = sh.distanceTo(this.wristTarget(1)) / (this.upperArm + this.foreArm);
      if (Math.abs(d - STAND_ARM) < err) {
        err = Math.abs(d - STAND_ARM);
        best = a;
      }
    }
    this.standLean = best;
    this.act.stand = keepStand;
    this.standLift = keepLift;
  }
  private standTop = NaN;
  private liftFor(angle: number): number {
    if (Number.isNaN(this.standBase)) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < 48; k++) {
        const c = this.capAt((k / 48) * Math.PI * 2);
        lo = Math.min(lo, c);
        hi = Math.max(hi, c);
      }
      this.standBase = Math.min(0.12, Math.max(0.02, lo - 0.015)); // genou jamais verrouillé (0.7.8)
      this.standTop = Math.max(lo + 0.001, hi);
      this.fitStandLean();
    }
    // 0.7.8 : bassin porté par les jambes, mouvement sinusoïdal continu (l'ancienne limite de la
    // jambe tendue changeait de jambe d'un coup : saccades). Au plus haut aux points morts (jambe
    // presque tendue), il s'enfonce de 4,5 cm quand une manivelle est à l'horizontale : le poids
    // tombe sur la pédale qui pousse. Jamais au-dessus de la hauteur permise sur tout le tour.
    // 0.8.28 : l'enfoncement (2 fois par tour) vient de `dancePose` (pose()).
    void angle;
    return this.standBase;
  }


  /**
   * Gestes : regard (lacet ≥ 0 vers la gauche, tangage > 0 tête baissée, en rad) et boire
   * (0 = rien ; de 0 à 1 : prendre le bidon, boire, le reposer). Réglés par le cycliste (rider.ts).
   */
  readonly act = { yaw: 0, pitch: 0, drink: 0, stop: 0, lean: 0, stand: 0, rock: 0, dance: 0.6, aero: 0, drops: 0, tops: 0 };
  /** Poignet droit et bouche (repère du vélo), pour placer le bidon tenu en main. */
  readonly handR = V();
  /** Main droite (0.9.5) : centre du poing (bidon) et axe auriculaire → index, repère du vélo. */
  readonly handGrip = V();
  readonly handAxis = V(0, 1, 0);
  private bottleHeld = false;
  readonly mouth = V();
  /** Milieu des yeux (repère du vélo), pour la vue cockpit. */
  readonly eyeMid = V();

  /** Déroulé de la gorgée : poids du bidon (reach), de la bouche (sip) et position du poignet. */
  private drinkPhase(d: number): { reach: number; sip: number } {
    // 0–0,18 : vers le bidon ; 0,18–0,25 : le prend ; 0,25–0,42 : vers la bouche ; 0,42–0,7 : boit ;
    // 0,7–0,85 : vers le porte-bidon ; 0,85–1 : retour au cintre.
    const seg = (a: number, b: number) => smoothstep(Math.min(1, Math.max(0, (d - a) / (b - a))));
    const reach = d < 0.25 ? seg(0, 0.18) : d < 0.42 ? 1 - seg(0.25, 0.42) : d < 0.7 ? 0 : d < 0.85 ? seg(0.7, 0.85) : 1 - seg(0.85, 1);
    const sip = d < 0.25 ? 0 : d < 0.42 ? seg(0.25, 0.42) : d < 0.7 ? 1 : 1 - seg(0.7, 0.85);
    return { reach, sip };
  }

  /** Pose complète pour un angle de manivelle (rad, 0 = manivelle gauche vers l'avant). */
  pose(angle: number): void {
    // Haut du corps quasi immobile : très léger roulis ; il se penche pour attraper le bidon.
    const dp = this.drinkPhase(this.act.drink);
    // En danseuse, le buste compense le roulis du vélo (il reste presque vertical).
    const stand = smoothstep(Math.min(1, this.act.stand));
    // Le bassin suit la poussée avec un léger retard (il est porté par la jambe qui descend).
    // 0.8.28 (spécification de l'utilisateur) : bassin 2 fois par tour plus bas manivelles à
    // l'horizontale, décalé au-dessus de la pédale qui pousse, épaules presque horizontales.
    const dn = dancePose(angle, this.act.dance, stand);
    if (stand > 0) this.standLift = this.liftFor(angle) + dancePose(angle, this.act.dance, 1).hipBob;
    const aero = smoothstep(Math.min(1, this.act.aero));
    const tops = Math.min(1, this.act.tops) * (1 - aero);
    const drops = smoothstep(Math.min(1, this.act.drops)) * (1 - aero) * (1 - tops);
    const fit = aero > 0 ? this.fitAero() : null;
    // Couché : bassin fixe sur le bec, à peine 4 mm de va-et-vient par demi-tour.
    this.aeroBob = -0.004 * (0.5 - 0.5 * Math.cos(2 * angle));
    // 0.8.17 : le vélo balance (rider.rock) ; la colonne le compense en montant (solveTorso), les
    // épaules tournent un peu vers la jambe qui pousse : la main de ce côté tire sur la cocotte.
    this.solveTorso(
      Math.sin(angle) * 0.008 * (1 - stand) * (1 - 0.85 * aero) - dp.reach * 0.1,
      dp.reach * 0.16 + (this.standLean - this.lean + 0.06 * (0.5 + 0.5 * Math.cos(2 * (angle - 0.25)))) * stand + (fit ? (fit.lean - this.lean) * aero * (1 - dp.reach) : 0) + (drops > 0 ? (this.fitDrops() - this.lean) * drops : 0),
      this.act.rock,
      -Math.cos(angle - 0.2) * 0.06 * stand,
      dn.hipX,
      dn.shoulderRoll,
    );
    const head = this.n('head');
    this.eyeMid
      .copy(V(...this.header.eyes))
      .sub(this.restHead[head])
      .applyQuaternion(this.wq[head])
      .add(this.wp[head]);
    this.mouth
      .copy(V(...this.header.eyes).add(V(0, -0.075, 0.015)))
      .sub(this.restHead[head])
      .applyQuaternion(this.wq[head])
      .add(this.wp[head]);
    const knee = V();
    const ankle = V();
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      // Jambes.
      const a = angle + (s > 0 ? 0 : Math.PI);
      const b = this.bike;
      const pedal = V(b.pedalX * s, b.bb.y - Math.sin(a) * b.crank, b.bb.z + Math.cos(a) * b.crank);
      // Pied : avant-pied sur la pédale, pointe un peu vers le bas (talon plus bas en bas de course).
      // Coup de cheville : pied presque à plat en haut (≈ 10°), pointe vers le bas en poussant
      // et au plus bas du pédalier (≈ 35°), puis remontée en fin de tirage.
      // Amplitude modérée (≈ 8° à 22°), comme un pédalage souple de cycliste entraîné.
      const toeDown = ankling(a) + STAND_TOE * stand + this.footPitch;
      const ball = pedal.clone().add(V(0, 0.03, 0));
      const footDir = V(0, -Math.sin(toeDown), Math.cos(toeDown));
      ankle.copy(ball).addScaledVector(footDir, -this.footLen);
      // À l'arrêt : pied gauche posé au sol à côté du vélo (le vélo penche de ce côté, angle act.lean).
      const st = this.act.stop;
      if (s > 0 && st > 0) {
        const th = this.act.lean;
        const d = 0.4;
        const ground = V(d * Math.cos(th), d * Math.sin(th) + 0.085, b.bb.z + 0.06);
        const flat = V(0, -Math.sin(this.footPitch), Math.cos(this.footPitch)); // semelle à plat
        // Le pied se lève un peu en quittant la pédale, puis se pose.
        const lift = Math.sin(Math.min(1, st) * Math.PI) * 0.06;
        ankle.lerp(ground, smoothstep(st)).add(V(0, lift, 0));
        footDir.lerp(flat, smoothstep(st)).normalize();
      }
      this.solveLeg(side, ankle, footDir, V(0, 0.25, 1), V(s, 0, 0), knee);
      // Bras : épaule → coude → poignet, mains sur les cocottes.
      const ua = this.n(`upperarm01.${side}`);
      const sh = this.wp[ua];
      const drinking = s < 0 && this.act.drink > 0;
      const wrist = this.wristTarget(s, drinking ? aero * (1 - dp.reach) * (1 - dp.sip) : aero, drinking ? 0 : drops, drinking ? 0 : tops);
      if (drinking) {
        // Main droite : cintre → bidon → bouche → bidon → cintre.
        const cage = this.bike.bottle.clone().add(V(-0.035, 0.05, -0.03));
        const atMouth = this.mouth.clone().add(V(-0.04, -0.035, 0.15));
        const lowPt = wrist.clone().lerp(cage, dp.reach);
        wrist.copy(lowPt).lerp(atMouth, dp.sip);
      }
      // Couché : le coude tombe sur le repose-coude (plan épaule–coude–poignet de la pose calculée),
      // main tournée vers le bout des barres.
      const hint = V(0.45 * s, -0.55, -0.35);
      // Jointures sur le dessus et l'extérieur de l'avant de la cocotte ; les doigts l'entourent.
      // 0.9.5 : jointures juste derrière la corne (photos de l'utilisateur : la corne dépasse au-dessus
      // de la main entre le pouce et l'index), un peu sous le dessus de la cocotte.
      const aim = V((this.bike.hood.x + 0.022) * s, this.bike.hood.y - 0.03, this.bike.hood.z + 0.01);
      if (fit) {
        const ew = V(fit.elbow.x * s, fit.elbow.y + this.aeroBob, fit.elbow.z).sub(sh);
        hint.lerp(ew.normalize(), aero);
        const tip = V(fit.wrist.x * s, fit.wrist.y + this.aeroBob, fit.wrist.z).addScaledVector(V(fit.wrist.x * s, fit.wrist.y, fit.wrist.z).sub(V(fit.elbow.x * s, fit.elbow.y, fit.elbow.z)).normalize(), 0.15);
        aim.lerp(tip, aero);
      }
      // Paume : vers l'intérieur sur les cocottes (photos de l'utilisateur : dos de la main vers
      // l'extérieur, doigts autour du levier, pouce dessus), vers le bas et l'intérieur couché.
      const palm = V(-0.7 * s, -0.7, 0).normalize().lerp(V(-0.7 * s, -1, 0).normalize(), aero);
      if (drops > 0 && !drinking) {
        // Bas du cintre : jointures sous le tube côté extérieur, paume tournée vers le tube.
        aim.lerp(this.dropKnuckle(s), drops);
        palm.lerp(V(-s, -0.5, 0).normalize(), drops).normalize();
      }
      if (tops > 0 && !drinking) {
        // Plat du cintre : paume posée sur le dessus du tube, doigts refermés devant et dessous.
        aim.lerp(this.topKnuckle(s), tops);
        palm.lerp(V(-0.15 * s, -1, -0.25).normalize(), tops).normalize();
        hint.lerp(V(0.7 * s, -0.5, -0.4).normalize(), tops);
      }
      if (drinking) {
        // Bidon tenu dans le poing (0.9.5) : son axe = axe auriculaire → index de la main, debout en
        // le prenant, goulot vers la bouche pendant la gorgée ; paume vers l'intérieur du vélo.
        const A = V(0, 1, 0.15).normalize().lerp(V(-0.2 * s, -0.5, -1).normalize(), dp.sip).normalize();
        const P = V(-s, 0, 0).addScaledVector(A, A.x * s).normalize();
        const sgn = Math.sign(V().crossVectors(this.restPalm[side], this.restHand[side]).dot(this.restKnuckles[side])) || 1;
        aim.copy(wrist).addScaledVector(V().crossVectors(A, P), sgn * 0.1);
        palm.copy(P);
      }
      this.bottleHeld = drinking;
      const wr = this.solveArm(side, sh, wrist, hint, aim, V(), palm);
      if (s < 0) {
        this.handR.copy(this.wp[wr]);
        const q = this.wq[wr];
        this.handAxis.copy(this.restKnuckles[side]).applyQuaternion(q);
        const pn = this.restPalm[side].clone().applyQuaternion(q);
        this.handGrip.copy(this.knuckleMid[side]).applyQuaternion(q).multiplyScalar(0.6).add(this.wp[wr]).addScaledVector(pn, 0.04);
      }
    }
    this.commit();
  }

  /** Jambe : hanche → genou (IK, `hint` = sens du genou) → cheville, pied orienté selon footDir. */
  private solveLeg(side: string, ankle: THREE.Vector3, footDir: THREE.Vector3, hint: THREE.Vector3, hinge: THREE.Vector3, knee: THREE.Vector3, restHinge = hinge): void {
    const ul = this.n(`upperleg01.${side}`);
    this.fk(ul);
    const hip = this.wp[ul];
    ik2(hip, ankle, this.thigh, this.shin, hint, knee);
    const thighDir = V().subVectors(knee, hip);
    for (const nm of ['upperleg01', 'upperleg02']) {
      const i = this.n(`${nm}.${side}`);
      this.setWorld(i, frameQuat(this.restDir[i], restHinge, thighDir, hinge, this.q));
    }
    const kneeNow = this.wp[this.n(`lowerleg01.${side}`)];
    // Rotation provisoire pour connaître la position du genou réelle.
    this.fk(this.n(`lowerleg01.${side}`));
    const shinDir = V().subVectors(ankle, kneeNow);
    for (const nm of ['lowerleg01', 'lowerleg02']) {
      const i = this.n(`${nm}.${side}`);
      this.setWorld(i, frameQuat(this.restDir[i], restHinge, shinDir, hinge, this.q));
    }
    const foot = this.n(`foot.${side}`);
    this.fk(foot);
    this.setWorld(foot, frameQuat(this.restDir[foot], restHinge, footDir, hinge, this.q));
  }

  /**
   * Bras : épaule → coude (IK, `hint` = sens du coude) → poignet ; main tournée vers `aim`
   * (+ `aimOff`), ou dans l'axe de l'avant-bras si null. Rend l'indice de l'os du poignet.
   */
  private solveArm(side: string, sh: THREE.Vector3, wrist: THREE.Vector3, hint: THREE.Vector3, aim: THREE.Vector3 | null, aimOff: THREE.Vector3, palm?: THREE.Vector3): number {
    const elbow = ik2(sh, wrist, this.upperArm, this.foreArm, hint, V());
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
    const handDir = aim ? V().subVectors(aim, this.wp[wr]).add(aimOff) : foreDir.clone();
    // Paume imposée (0.9.2) : sur les cocottes, paume vers le bas, les doigts repliés passent
    // autour de la cocotte (avant : main roulée selon le plan du coude, doigts à plat dessus).
    const rp = this.restPalm[side];
    const rh = this.restHand[side];
    if (palm && aim && rp && rh) this.setWorld(wr, frameQuat(rh, rp, handDir, palm, this.q));
    else this.setWorld(wr, frameQuat(this.restDir[wr], V().crossVectors(this.restDir[wr], Z), handDir, bend, this.q));
    return wr;
  }

  /**
   * Debout à côté du vélo (aperçu de « Mon cycliste », 0.8.22) : derrière le vélo (à sa droite,
   * le vélo au premier plan), tourné vers l'objectif ; main droite sur la cocotte droite, main
   * gauche sur la selle. Poids qui passe d'une
   * jambe à l'autre, respiration ; regard (act.yaw, act.pitch) et rotation du buste (twist) donnés
   * par Rider.
   */
  poseBeside(t: number, twist = 0): void {
    const bodyYaw = 1.15;
    const shift = Math.sin(t * 0.42) * 0.028;
    const breath = Math.sin(t * 1.65);
    const turn = rotY(bodyYaw);
    const fwd = V(0, 0, 1).applyQuaternion(turn);
    const lat = V(1, 0, 0).applyQuaternion(turn);
    const base = V(-0.3, 0, 0.2);
    const ankleY = 0.085;
    // Bassin : un peu de déhanché du côté de la jambe d'appui.
    const root = this.n('root');
    this.wq[root].copy(rotX(0.02)).premultiply(rotZ(-shift * 2.2)).premultiply(turn);
    const hipL = this.restHead[this.n('upperleg01.L')];
    const hipR = this.restHead[this.n('upperleg01.R')];
    const mid = hipL.clone().add(hipR).multiplyScalar(0.5).sub(this.restHead[root]).applyQuaternion(this.wq[root]);
    const reach = this.thigh + this.shin;
    const hipY = ankleY + reach * 0.972 - Math.abs(shift) * 0.4;
    this.wp[root].copy(base).addScaledVector(lat, shift).add(V(0, hipY, 0)).sub(mid);
    const spine = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'];
    spine.forEach((nm, k) => {
      const f = (k + 1) / spine.length;
      this.setWorld(this.n(nm), rotX(0.03 + 0.012 * breath * f).premultiply(rotZ(shift * 1.6 * f)).premultiply(rotY(bodyYaw + twist * f)));
    });
    const yaw = this.act.yaw;
    const pitch = this.act.pitch;
    ['neck01', 'neck02', 'neck03'].forEach((nm, k) =>
      this.setWorld(this.n(nm), rotX((pitch * (k + 1)) / 4).premultiply(rotY(bodyYaw + twist + (yaw * (k + 1)) / 5))),
    );
    this.setWorld(this.n('head'), rotX(pitch).premultiply(rotY(bodyYaw + twist + yaw)));
    for (const side of ['L', 'R']) {
      this.follow(this.n(`pelvis.${side}`));
      this.follow(this.n(`clavicle.${side}`));
      this.follow(this.n(`shoulder01.${side}`));
      this.follow(this.n(`upperarm01.${side}`));
    }
    const head = this.n('head');
    this.eyeMid.copy(V(...this.header.eyes)).sub(this.restHead[head]).applyQuaternion(this.wq[head]).add(this.wp[head]);
    // Jambes : pieds à plat et droits, presque parallèles, gauche légèrement en avant.
    const knee = V();
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      const toe = rotY(bodyYaw + s * 0.05);
      const ankle = base.clone().addScaledVector(lat, s * 0.1).addScaledVector(fwd, s * 0.02).setY(ankleY);
      const footDir = V(0, -Math.sin(this.footPitch), Math.cos(this.footPitch)).applyQuaternion(toe);
      // Axe du genou tourné avec le pied ; axe de repos inchangé (sinon la jambe vrille).
      this.solveLeg(side, ankle, footDir, V(0, 0, 1).applyQuaternion(toe), V(s, 0, 0).applyQuaternion(toe), knee, V(s, 0, 0));
    }
    // Main droite sur la cocotte gauche, main gauche posée sur la selle ; coudes vers l'extérieur.
    const hood = this.bike.hood.clone();
    const shR = this.wp[this.n('upperarm01.R')];
    this.solveArm('R', shR, hood.setX(-hood.x).clone().add(V(-0.02, 0.05, -0.03)), fwd.clone().multiplyScalar(-0.7).addScaledVector(lat, -0.4).add(V(0, -0.3, 0)), hood.clone().add(V(0.01, 0, 0.07)), V(0, -0.02, 0));
    const shL = this.wp[this.n('upperarm01.L')];
    // Selle reculée en 0.8.25 : la main reste sur le milieu de la selle.
    const seat = V(-0.05, 1.0 + 0.003 * breath, -0.18);
    this.solveArm('L', shL, seat, lat.clone().multiplyScalar(0.6).addScaledVector(fwd, -0.3).add(V(0, -0.4, 0)), V(0.02, 0.965, -0.23), V());
    this.commit();
  }

  /** Rotations locales des os : q_local = q_parent⁻¹ · q_monde (doigts : courbure fixe). */
  private commit(): void {
    const inv = new THREE.Quaternion();
    this.info.forEach((b, i) => {
      const bone = this.bones[i];
      const c = this.bottleHeld && this.fingersR.has(i) ? this.curlBottle.get(i) : this.act.drops > 0.5 || this.act.tops > 0.5 ? this.curlDrop.get(i) : this.curl.get(i);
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

/** Motif du maillot au pixel, bords anticrénelés (`fwidth`). */
function jerseyShader(mat: THREE.MeshStandardMaterial, u: Record<string, { value: unknown }>): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aJer;\nvarying vec4 vJer;\nattribute vec2 aSock;\nvarying vec2 vSock;\nuniform float uLoose;\nuniform float uSleeve;')
      // Coupe ample (club) : le tissu flotte de quelques millimètres au-dessus du corps.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJer = aJer;\nvSock = aSock;\nif (aJer.x > 0.25 && aJer.w < uSleeve + 0.06) transformed += objectNormal * uLoose * (aJer.w < 0.0 ? 1.0 : 0.8);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vJer;
        varying vec2 vSock;
        uniform float uSockTop;
        uniform vec3 uSockC;
        uniform vec3 uSkinC;
        uniform vec3 uJ1;
        uniform vec3 uJ2;
        uniform int uPat;
        uniform float uSleeve;
        uniform float uCuff;
        uniform float uRib;
        float jAa(float e, float x) { float w = fwidth(x) * 0.7 + 1e-5; return smoothstep(e - w, e + w, x); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vJer.x > 0.25) {
          float t = vJer.y, ax = abs(vJer.z), k = 0.0;
          // Manche : maillot jusqu'à uSleeve le long du bras, bord blanc éventuel, puis peau.
          float sa = vJer.w;
          float kj = 1.0, kc = 0.0;
          if (sa > -0.5) {
            kj = 1.0 - jAa(uSleeve, sa);
            kc = (jAa(uSleeve, sa) - jAa(uSleeve + 0.08, sa)) * uCuff;
          }
          if ((vJer.x < 0.75 && kj + kc < 0.001) || (sa < -0.5 && vJer.x < 0.5)) { /* peau du bras : rien */ } else {
          if (uPat == 1) k = (1.0 - jAa(1.05, ax)) * (jAa(0.5, t) - jAa(0.66, t)); // buste seulement (0.8.29 : débordait en rond sur la manche)
          else if (uPat == 2) {
            float f = fract(t * 5.0);
            float w = fwidth(t * 5.0) * 0.7 + 1e-5;
            k = smoothstep(0.5 - w, 0.5 + w, f) - smoothstep(1.0 - w, 1.0 + w, f) + 1.0 - smoothstep(-w, w, f);
          }
          else if (uPat == 3) k = max(jAa(0.74, t), jAa(1.05, ax));
          else if (uPat == 4) k = jAa(0.62, ax);
          else if (uPat == 5) k = clamp((t - 0.15) / 0.75, 0.0, 1.0);
          else if (uPat == 6) {
            // Pois (0.8.6) : ronds de la 2e couleur en quinconce.
            vec2 q = vec2(vJer.z * 3.4 + floor(t * 9.0) * 0.5, t * 9.0);
            float d = length(fract(q) - 0.5);
            float w = fwidth(d) * 0.8 + 1e-5;
            k = 1.0 - smoothstep(0.27 - w, 0.27 + w, d);
          }
          else if (uPat == 7) {
            // Écharpe (0.8.7) : diagonale de l'épaule à la hanche, buste seulement.
            float s = t + vJer.z * 0.42;
            k = (1.0 - jAa(1.05, ax)) * (jAa(0.5, s) - jAa(0.76, s));
          }
          else if (uPat == 8) {
            // Chevrons : deux V emboîtés.
            float s = t - min(ax, 1.05) * 0.28;
            k = jAa(0.36, s) - jAa(0.46, s) + jAa(0.53, s) - jAa(0.6, s);
          }
          else if (uPat == 9) {
            // Damier : ceinture de cases sur la poitrine (onde carrée par axe, puis ou exclusif).
            vec2 g = vec2(vJer.z * 6.0 + 12.0, t * 18.0) * 0.5;
            vec2 w2 = fwidth(g) * 0.7 + 1e-5;
            vec2 f = fract(g);
            vec2 sq = smoothstep(0.5 - w2, 0.5 + w2, f) - smoothstep(1.0 - w2, 1.0 + w2, f) + 1.0 - smoothstep(-w2, w2, f);
            k = (1.0 - jAa(1.05, ax)) * (jAa(0.46, t) - jAa(0.7, t)) * abs(sq.x - sq.y);
          }
          else if (uPat == 10) {
            // Trois traits sur les manches.
            float f = max(ax - 1.08, 0.0) * 5.0;
            float w = fwidth(f) * 0.7 + 1e-5;
            float fr = fract(f);
            k = jAa(1.08, ax) * (1.0 - jAa(3.0, f)) * (smoothstep(0.45 - w, 0.45 + w, fr) - smoothstep(0.8 - w, 0.8 + w, fr));
          }
          vec3 jc = mix(uJ1, uJ2, clamp(k, 0.0, 1.0));
          // Tissu côtelé (coupes aéro) : fines côtes sur les manches et les épaules.
          if (uRib > 0.5 && (sa > 0.08 || t > 0.8)) {
            float rr = fract((sa > 0.08 ? sa * 34.0 : t * 60.0));
            float w = fwidth(sa > 0.08 ? sa * 34.0 : t * 60.0) + 1e-4;
            jc *= 0.9 + 0.1 * smoothstep(0.5 - w, 0.5 + w, rr);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, jc, kj);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94), kc);
          }
        }
        // Chaussettes (0.8.31) : sous uSockTop la chaussette, au-dessus la peau de la jambe.
        if (vSock.x > 0.999 && uSockTop > 0.0) {
          float ks = 1.0 - jAa(uSockTop, vSock.y);
          diffuseColor.rgb = mix(uSkinC, uSockC, ks);
        }`,
      );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|jersey6';
  mat.needsUpdate = true;
}

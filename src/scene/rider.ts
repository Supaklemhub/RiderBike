// RiderBike — cycliste et vélo générés par le code (avatar v2).
// Corps en surfaces de révolution galbées (muscles), couleurs par sommet (maillot, cuissard,
// chaussettes…), un seul matériau pour le corps. Jambes et bras en cinématique inverse à deux segments.
// Repère local : avant = +z, haut = +y, côté droit = −x.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { preview as garagePreview, progress, wheelOf } from '../app/garage';
import { Avatar, loadAvatarData, type Header } from './avatar';
import { profile } from '../app/profile';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WHEEL_R = 0.345;
const CRANK = 0.1725;
const BB = new THREE.Vector3(0, 0.28, -0.06);
/** Milieu des hanches du corps MakeHuman (au-dessus de la selle). */
const HIP = new THREE.Vector3(0, 1.005, -0.235);
const THIGH = 0.45;
const SHIN = 0.455;
const UPPER_ARM = 0.31;
const FOREARM = 0.3;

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
  jersey: 0x1d4f9c,
  jerseyAccent: 0xf3f3f3,
  bib: 0x141518,
  skin: 0xc08560,
  helmet: 0xf5f5f5,
  frame: 0x1a1c21,
  frameAccent: 0xd33a26,
};

const UP = new THREE.Vector3(0, 1, 0);
const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Couleur par sommet selon la position le long de l'axe (t de 0 à 1) et l'angle autour de l'axe. */
function colorize(g: THREE.BufferGeometry, length: number, fn: (t: number, angle: number) => THREE.Color): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getY(i) / length, Math.atan2(p.getZ(i), p.getX(i)));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Membre galbé : profil de rayons [t, r] le long de l'axe y (0 → longueur). */
function limb(length: number, profile: [number, number][], seg = 12, sx = 1, sz = 1): THREE.BufferGeometry {
  // Profil densifié : transitions de couleur nettes (sinon dégradés entre anneaux éloignés).
  const dense: [number, number][] = [];
  for (let i = 0; i < profile.length; i++) {
    const [t0, r0] = profile[i];
    dense.push([t0, r0]);
    const nx = profile[i + 1];
    if (!nx) continue;
    const n = Math.floor((nx[0] - t0) / 0.03);
    for (let k = 1; k < n; k++) {
      const f = k / n;
      dense.push([t0 + (nx[0] - t0) * f, r0 + (nx[1] - r0) * f]);
    }
  }
  const pts = [new THREE.Vector2(0.0001, 0), ...dense.map(([t, r]) => new THREE.Vector2(r, t * length)), new THREE.Vector2(0.0001, length)];
  const g = new THREE.LatheGeometry(pts, seg);
  g.scale(sx, 1, sz);
  return g;
}

/** Oriente un objet dont l'axe local +y va de a vers b. */
function aim(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  o.position.copy(a);
  o.quaternion.setFromUnitVectors(UP, new THREE.Vector3().subVectors(b, a).normalize());
}

/** Géométrie fixe orientée de a vers b. */
function placed(g: THREE.BufferGeometry, a: THREE.Vector3, b: THREE.Vector3): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  return g.applyMatrix4(new THREE.Matrix4().compose(a, q, P(1, 1, 1)));
}

/** Tube effilé (cadre) de a vers b. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, seg = 10, sx = 1): THREE.BufferGeometry {
  const l = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, l, seg, 1).translate(0, l / 2, 0).scale(sx, 1, 1);
  return placed(g, a, b);
}

/** Cinématique inverse à deux segments : position de l'articulation intermédiaire. */
function ik2(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, bendHint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const d = new THREE.Vector3().subVectors(target, root);
  const len = Math.min(Math.max(d.length(), Math.abs(l1 - l2) + 0.001), (l1 + l2) * 0.9995);
  const u = d.normalize();
  const cosA = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const n = bendHint.clone().addScaledVector(u, -bendHint.dot(u)).normalize();
  return out.copy(root).addScaledVector(u, l1 * cosA).addScaledVector(n, l1 * sinA);
}

function textTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 512);
  g.translate(32, 256);
  g.rotate(-Math.PI / 2);
  g.fillStyle = color;
  g.font = 'italic 800 44px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 0, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Inclinaison du vélo à l'arrêt, pied gauche au sol (rad). */
export const STOP_LEAN = 0.16;

/** Apparence d'un autre cycliste (sinon : profil de l'utilisateur). */
export interface RiderLook {
  jersey: string;
  helmet: 'route' | 'aero' | 'clm' | 'aucun';
  helmetColor: string;
  jerseyPattern?: string;
  jersey2?: string;
  bib?: string;
  skin?: string;
  hair?: string;
  glasses?: boolean;
  glassesModel?: 'ecran' | 'cerclees' | 'masque';
  lensColor?: string;
}

/** Apparence choisie dans « Mon cycliste ». */
export function profileLook(): RiderLook {
  return { jersey: profile.jerseyColor, helmet: profile.helmet, helmetColor: profile.helmetColor, jerseyPattern: profile.jerseyPattern, jersey2: profile.jerseyColor2, bib: profile.bibColor, skin: profile.skin, hair: profile.hair, glasses: profile.glasses, glassesModel: profile.glassesModel, lensColor: profile.lensColor };
}

export class Rider {
  readonly group = new THREE.Group();
  private rear = new THREE.Group();
  private front = new THREE.Group();
  private crank = new THREE.Group();
  private upper = new THREE.Group();
  private legs: { thigh: THREE.Mesh; shin: THREE.Mesh; shoe: THREE.Mesh; hip: THREE.Vector3; side: number }[] = [];
  private angle = 0;
  /** 0 en roulant, 1 arrêté pied à terre. */
  stop = 0;
  /** Danseuse (0 assis, 1 debout) et pente courante (%) donnée par le monde. */
  stand = 0;
  /** Cadence affichée par les jambes (lissée). */
  private cad = 0;
  grade = 0;
  private standT = { on: false, until: 0, next: 6, t: 0, flat: 0 };
  /** Roulis du vélo en danseuse (rad), appliqué par le monde. */
  /** Balancement assis au rythme du pédalage (−1 à 1) : roulis du vélo, vu surtout en cockpit. */
  get pedalSway(): number {
    return Math.sin(this.angle) * Math.min(1, this.cad / 50) * (1 - this.stand) * (1 - this.stop);
  }

  get rock(): number {
    // 0.8.17 : le vélo s'écarte de la jambe qui pousse avec un léger retard sur la manivelle
    // (≈ 17°), plus ample à basse cadence (6° à 8,5°) et un peu différent à chaque coup de pédale.
    const k = Math.min(1, Math.max(0, (88 - this.cad) / 35));
    return Math.cos(this.angle - 0.3) * (0.105 + 0.045 * k) * this.rockVar * smooth01(this.stand);
  }
  /** Ampleur du coup de pédale en cours (≈ 0,85 à 1,15), tirée à chaque demi-tour, lissée. */
  private rockVar = 1;
  private rockWant = 1;
  private rockHalf = 0;
  private bottle!: THREE.Mesh;
  private handBottle!: THREE.Mesh;
  private bottleTop = new THREE.Vector3();
  /** Gestes en cours : cible du regard, minuteries, gorgée. */
  private gest = { yaw: 0, pitch: 0, until: 0, next: 6, drinkAt: 40 + Math.random() * 60, drinkT: -1, t: 0 };
  private avatar: Avatar | null = null;
  private legacy: THREE.Object3D[] = [];
  private wheelAngle = 0;
  private blurs: THREE.Mesh[] = [];

  /**
   * colors : couleurs du corps simplifié et du vélo ; look : apparence d'un autre cycliste (sinon
   * celle du profil) ; own : géométrie copiée (aperçu de « Mon cycliste », sans toucher au partagé).
   */
  constructor(colors?: RiderColors, private look?: RiderLook, private own = false) {
    colors ??= { ...DEFAULT_COLORS, frame: new THREE.Color(profile.frameColor).getHex(), frameAccent: new THREE.Color(profile.frameAccent).getHex() };
    const C = (hex: number) => new THREE.Color(hex);
    const jersey = C(colors.jersey);
    const accent = C(colors.jerseyAccent);
    const bib = C(colors.bib);
    const side = C(colors.jersey).multiplyScalar(0.45);
    const skin = C(colors.skin);
    const white = C(0xf2f2f2);
    const black = C(0x141414);
    const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0 });
    const shiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.05 });

    // ================= vélo
    const frameMat = new THREE.MeshPhysicalMaterial({ color: colors.frame, roughness: 0.38, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 });
    const accentMat = new THREE.MeshPhysicalMaterial({ color: colors.frameAccent, roughness: 0.35, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.15 });
    const alu = new THREE.MeshStandardMaterial({ color: 0xaeb3b9, roughness: 0.28, metalness: 0.9 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.4, metalness: 0.7 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.92 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.32, metalness: 0.25 });
    const seatCluster = P(0, 0.79, -0.2);
    // Géométrie route classique : douille à 73°, fourche de 37 cm (la roue avant ne touche
    // plus le tube oblique), bases de 40 cm, empattement ≈ 1,0 m.
    const headTop = P(0, 0.84, 0.395);
    const headBottom = P(0, 0.7, 0.437);
    const rearAxle = P(0, WHEEL_R, -0.46);
    const frontAxle = P(0, WHEEL_R, 0.565);
    const frameParts: THREE.BufferGeometry[] = [
      tube(seatCluster, headTop, 0.019, 0.021),
      tube(BB, headBottom, 0.03, 0.026, 12, 0.9),
      tube(BB, seatCluster, 0.024, 0.019),
      tube(headBottom.clone().add(P(0, -0.02, 0.005)), headTop.clone().add(P(0, 0.02, -0.005)), 0.026, 0.023, 14),
      new THREE.SphereGeometry(0.032, 12, 8).translate(BB.x, BB.y, BB.z).scale(1.5, 1, 1),
    ];
    for (const s of [-1, 1]) {
      frameParts.push(tube(BB.clone().add(P(0.03 * s, 0, 0)), rearAxle.clone().add(P(0.062 * s, 0, 0)), 0.014, 0.009));
      frameParts.push(tube(seatCluster.clone().add(P(0.015 * s, -0.03, 0)), rearAxle.clone().add(P(0.062 * s, 0.01, 0)), 0.01, 0.008));
      frameParts.push(tube(headBottom.clone().add(P(0.045 * s, 0, 0)), frontAxle.clone().add(P(0.052 * s, 0, 0.01)), 0.017, 0.009));
    }
    const frame = new THREE.Mesh(mergeGeometries(frameParts)!, frameMat);
    // Bandes de couleur et logo inventé sur le tube oblique.
    const band = new THREE.Mesh(
      mergeGeometries([tube(BB.clone().lerp(headBottom, 0.86), BB.clone().lerp(headBottom, 0.93), 0.0272, 0.0268, 12, 0.9), tube(seatCluster.clone().lerp(headTop, 0.82), seatCluster.clone().lerp(headTop, 0.9), 0.0212, 0.0213)])!,
      accentMat,
    );
    const logo = new THREE.Mesh(
      tube(BB.clone().lerp(headBottom, 0.2), BB.clone().lerp(headBottom, 0.78), 0.0305, 0.0265, 16, 0.9),
      new THREE.MeshPhysicalMaterial({ map: textTexture('RIDERBIKE', '#ffffff'), color: 0xffffff, roughness: 0.35, clearcoat: 1, transparent: false }),
    );
    (logo.material as THREE.MeshPhysicalMaterial).color.set(0xffffff);
    // Fourche, potence, tige de selle, selle.
    const seatTop = P(0, 0.925, -0.265);
    const cockpitParts: THREE.BufferGeometry[] = [
      tube(seatCluster.clone().add(P(0, -0.01, 0)), seatTop, 0.0145, 0.0145, 10, 1.2),
      tube(headTop.clone().add(P(0, 0.015, 0)), P(0, 0.86, 0.48), 0.017, 0.016),
    ];
    const saddleShape = new THREE.Shape();
    saddleShape.moveTo(0, 0.14);
    saddleShape.bezierCurveTo(0.018, 0.14, 0.022, 0.06, 0.03, 0.0);
    saddleShape.bezierCurveTo(0.05, -0.06, 0.07, -0.1, 0.065, -0.13);
    saddleShape.lineTo(-0.065, -0.13);
    saddleShape.bezierCurveTo(-0.07, -0.1, -0.05, -0.06, -0.03, 0.0);
    saddleShape.bezierCurveTo(-0.022, 0.06, -0.018, 0.14, 0, 0.14);
    const saddle = new THREE.ExtrudeGeometry(saddleShape, { depth: 0.025, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 8 });
    saddle.rotateX(-Math.PI / 2).translate(0, 0.935, -0.255);
    cockpitParts.push(saddle);
    // Cintre en courbe : centre → cocotte → courbe vers le bas et l'arrière.
    for (const s of [-1, 1]) {
      const path = new THREE.CatmullRomCurve3([P(0, 0.85, 0.48), P(0.13 * s, 0.85, 0.48), P(0.205 * s, 0.85, 0.5), P(0.215 * s, 0.85, 0.56), P(0.215 * s, 0.8, 0.6), P(0.215 * s, 0.73, 0.57), P(0.215 * s, 0.72, 0.5)]);
      cockpitParts.push(new THREE.TubeGeometry(path, 24, 0.0125, 8));
      // Cocottes (poignées de frein).
      cockpitParts.push(new THREE.BoxGeometry(0.03, 0.05, 0.075).translate(0.212 * s, 0.875, 0.575));
      // Étrier de frein.
    }
    cockpitParts.push(new THREE.BoxGeometry(0.05, 0.03, 0.03).translate(0, frontAxle.y + WHEEL_R + 0.01, frontAxle.z - 0.06));
    cockpitParts.push(new THREE.BoxGeometry(0.05, 0.03, 0.03).translate(0, rearAxle.y + WHEEL_R + 0.005, rearAxle.z + 0.07));
    const cockpit = new THREE.Mesh(mergeGeometries(cockpitParts.map((g) => (g.index ? g.toNonIndexed() : g)))!, carbon);
    // Bidon et porte-bidon.
    const bottleBase = BB.clone().lerp(headBottom, 0.28).add(P(0, 0.035, -0.01));
    const bottleTop = BB.clone().lerp(headBottom, 0.7).add(P(0, 0.045, -0.02));
    this.bottleTop.copy(bottleTop);
    const bottle = new THREE.Mesh(
      mergeGeometries([limb(bottleBase.distanceTo(bottleTop), [[0, 0.034], [0.85, 0.035], [0.93, 0.02], [1, 0.012]], 14).applyMatrix4(new THREE.Matrix4().compose(bottleBase, new THREE.Quaternion().setFromUnitVectors(UP, bottleTop.clone().sub(bottleBase).normalize()), P(1, 1, 1)))])!,
      new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.45 }),
    );

    // Roues : jante (hauteur selon les roues montées, 0.8.8), pneu, rayons ou disque, moyeu.
    // Autres cyclistes : jantes de 45 mm ; aperçu de « Mon cycliste » : roues essayées.
    const wheelSpec = wheelOf(look ? 'carbone45' : (own && garagePreview.wheels) || progress().wheels);
    const rin = 0.334 - wheelSpec.depth;
    const rimProfile = [P(rin, -0.0105, 0), P((rin + 0.334) / 2, -0.0125, 0), P(0.334, -0.011, 0), P(0.334, 0.011, 0), P((rin + 0.334) / 2, 0.0125, 0), P(rin, 0.0105, 0)].map((v) => new THREE.Vector2(v.x, v.y));
    const makeWheel = (g: THREE.Group, withCassette: boolean) => {
      const rim = new THREE.Mesh(new THREE.LatheGeometry([...rimProfile, rimProfile[0]], 48).rotateZ(Math.PI / 2), carbon);
      const tire = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 0.0125, 0.0135, 10, 56).rotateY(Math.PI / 2), rubber);
      const spokes: THREE.BufferGeometry[] = [];
      if (withCassette && wheelSpec.disc) {
        // Roue pleine : deux flasques légèrement bombées.
        g.add(new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0.001, -0.022), new THREE.Vector2(rin * 0.5, -0.018), new THREE.Vector2(rin + 0.002, -0.0105), new THREE.Vector2(rin + 0.002, 0.0105), new THREE.Vector2(rin * 0.5, 0.018), new THREE.Vector2(0.001, 0.022)], 48).rotateZ(Math.PI / 2), carbon));
      } else {
        const n = wheelSpec.depth > 0.05 ? 18 : 20;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const side = i % 2 ? 0.028 : -0.028;
          spokes.push(tube(P(side, 0, 0), P(0, Math.cos(a) * (rin + 0.002), Math.sin(a) * (rin + 0.002)), 0.0016, 0.0016, 3));
        }
      }
      spokes.push(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 12).rotateZ(Math.PI / 2));
      if (withCassette) for (let k = 0; k < 7; k++) spokes.push(new THREE.CylinderGeometry(0.05 - k * 0.004, 0.05 - k * 0.004, 0.003, 20).rotateZ(Math.PI / 2).translate(-0.03 - k * 0.0045, 0, 0));
      const sp = new THREE.Mesh(mergeGeometries(spokes)!, alu);
      g.add(rim, tire, sp);
      // Flou des rayons (0.8.9) : disque voilé dont l'opacité suit la vitesse.
      if (!(withCassette && wheelSpec.disc)) {
        const blur = new THREE.Mesh(new THREE.CircleGeometry(rin + 0.001, 40).rotateY(Math.PI / 2), spokeBlurMat());
        blur.renderOrder = 3;
        blur.visible = false;
        this.blurs.push(blur);
        g.add(blur);
      }
    };
    makeWheel(this.rear, true);
    makeWheel(this.front, false);
    this.rear.position.copy(rearAxle);
    this.front.position.copy(frontAxle);
    // Dérailleur arrière (fixe) et chaîne.
    const drivetrain = new THREE.Mesh(
      mergeGeometries([
        new THREE.BoxGeometry(0.012, 0.075, 0.03).translate(-0.065, WHEEL_R - 0.07, rearAxle.z + 0.01),
        new THREE.CylinderGeometry(0.014, 0.014, 0.01, 10).rotateZ(Math.PI / 2).translate(-0.065, WHEEL_R - 0.11, rearAxle.z + 0.02),
        tube(P(-0.055, BB.y + 0.105, BB.z), P(-0.05, WHEEL_R + 0.045, rearAxle.z), 0.004),
        tube(P(-0.055, BB.y - 0.105, BB.z), P(-0.062, WHEEL_R - 0.11, rearAxle.z + 0.02), 0.004),
      ])!,
      darkMetal,
    );
    // Pédalier (tourne) : deux plateaux, manivelles.
    const crankParts = [
      new THREE.TorusGeometry(0.105, 0.006, 6, 40).rotateY(Math.PI / 2).translate(-0.055, 0, 0),
      new THREE.TorusGeometry(0.075, 0.006, 6, 32).rotateY(Math.PI / 2).translate(-0.047, 0, 0),
      new THREE.CylinderGeometry(0.06, 0.06, 0.008, 5).rotateZ(Math.PI / 2).translate(-0.052, 0, 0),
      new THREE.BoxGeometry(0.016, 0.03, CRANK + 0.025).translate(-0.088, 0, CRANK / 2),
      new THREE.BoxGeometry(0.016, 0.03, CRANK + 0.025).translate(0.088, 0, -CRANK / 2),
      new THREE.CylinderGeometry(0.013, 0.013, 0.19, 8).rotateZ(Math.PI / 2),
    ];
    this.crank.add(new THREE.Mesh(mergeGeometries(crankParts.map((g) => (g.index ? g.toNonIndexed() : g)))!, darkMetal));
    this.crank.position.copy(BB);
    this.bottle = bottle;
    this.handBottle = new THREE.Mesh(
      limb(0.2, [[0, 0.034], [0.85, 0.035], [0.93, 0.02], [1, 0.012]], 14),
      bottle.material as THREE.Material,
    );
    this.handBottle.visible = false;
    this.group.add(this.handBottle);
    this.group.add(frame, band, logo, cockpit, bottle, this.rear, this.front, drivetrain, this.crank);
    // Compteur GPS sur support avancé, devant le cintre (lisible en vue cockpit).
    {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 160;
      this.screenCanvas = cv;
      this.screenTex = new THREE.CanvasTexture(cv);
      this.screenTex.colorSpace = THREE.SRGBColorSpace;
      this.setComputer(['—', '—', '—']);
      const body = new THREE.Mesh(
        mergeGeometries([
          new THREE.BoxGeometry(0.052, 0.016, 0.082).toNonIndexed(),
          new THREE.BoxGeometry(0.02, 0.012, 0.06).translate(0, -0.012, -0.03).toNonIndexed(),
        ])!,
        new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6 }),
      );
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.044, 0.07), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
      // Haut de l'écran vers l'avant du vélo (lisible depuis la selle).
      screen.rotation.set(-Math.PI / 2, 0, Math.PI);
      screen.position.y = 0.0085;
      const unit = new THREE.Group();
      unit.add(body, screen);
      // Incliné de 18° vers le cycliste.
      unit.position.set(0, 0.882, 0.555);
      unit.rotation.x = -0.31;
      this.group.add(unit);
    }

    // ================= cycliste
    const pelvis = P(0, 0.985, -0.25);
    const neckBase = P(0, 1.35, 0.15);
    const torsoLen = pelvis.distanceTo(neckBase);
    const torso = colorize(
      limb(torsoLen, [[0, 0.13], [0.12, 0.15], [0.3, 0.13], [0.55, 0.15], [0.78, 0.16], [0.9, 0.14], [0.97, 0.09], [1, 0.05]], 20, 1.22, 0.8),
      torsoLen,
      (t, a) => {
        if (t < 0.17) return bib;
        if (t > 0.94) return accent; // col
        if (Math.abs(Math.cos(a)) > 0.96 && t > 0.2) return side; // panneaux latéraux
        if (t > 0.42 && t < 0.5) return accent; // bande
        return jersey;
      },
    );
    const torsoMesh = new THREE.Mesh(torso, body);
    aim(torsoMesh, pelvis, neckBase);
    // Fessier / cuissard.
    const seat = new THREE.Mesh(colorize(new THREE.SphereGeometry(0.15, 16, 10).scale(1.2, 0.75, 1.15), 1, () => bib), body);
    seat.position.copy(pelvis).add(P(0, -0.005, -0.015));
    // Cou et tête.
    const headC = neckBase.clone().add(P(0, 0.16, 0.115));
    const neck = new THREE.Mesh(colorize(limb(0.13, [[0, 0.06], [1, 0.05]], 12), 0.13, () => skin), body);
    aim(neck, neckBase.clone().add(P(0, -0.01, -0.02)), headC.clone().add(P(0, -0.04, -0.03)));
    const head = new THREE.Mesh(colorize(new THREE.SphereGeometry(0.1, 20, 14).scale(0.84, 1, 1.02), 1, () => skin), body);
    head.position.copy(headC);
    // Casque : coque avec aérations sombres, allongée vers l'arrière.
    const helmetGeo = new THREE.SphereGeometry(0.128, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.92, 0.88, 1.28);
    colorize(helmetGeo, 1, () => white);
    {
      const p = helmetGeo.attributes.position as THREE.BufferAttribute;
      const col = helmetGeo.attributes.color as THREE.BufferAttribute;
      const h = C(colors.helmet);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const vent = y > 0.03 && Math.abs(x) < 0.08 && (Math.abs(x) % 0.04 < 0.014) && z > -0.12 && z < 0.11;
        const c = vent ? black : y < 0.012 ? C(0x2a2a2a) : h;
        col.setXYZ(i, c.r, c.g, c.b);
      }
    }
    const helmet = new THREE.Mesh(helmetGeo, shiny);
    helmet.position.copy(headC).add(P(0, 0.025, -0.01));
    helmet.rotation.x = 0.32;
    const glasses = new THREE.Mesh(
      new THREE.TorusGeometry(0.093, 0.016, 6, 24, Math.PI * 0.85).rotateX(Math.PI / 2).rotateY(Math.PI * 0.075).scale(1, 0.55, 1.05),
      new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 0.08, metalness: 0.6 }),
    );
    glasses.position.copy(headC).add(P(0, 0.012, 0.0));
    glasses.rotation.y = 0;
    this.upper.add(torsoMesh, seat, neck, head, helmet, glasses);
    // Bras : épaule → coude (IK) → main sur la cocotte.
    for (const s of [-1, 1]) {
      const sh = P(0.175 * s, neckBase.y - 0.045, neckBase.z - 0.02);
      const hand = P(0.212 * s, 0.9, 0.57);
      const elbow = ik2(sh, hand, UPPER_ARM, FOREARM, P(0.5 * s, -0.6, -0.6), new THREE.Vector3());
      const up = new THREE.Mesh(
        colorize(limb(UPPER_ARM, [[0, 0.058], [0.25, 0.055], [0.5, 0.05], [0.8, 0.042], [1, 0.038]], 12), UPPER_ARM, (t) => (t < 0.5 ? jersey : t < 0.56 ? accent : skin)),
        body,
      );
      aim(up, sh, elbow);
      const fore = new THREE.Mesh(colorize(limb(FOREARM, [[0, 0.037], [0.3, 0.04], [0.85, 0.03], [1, 0.028]], 12), FOREARM, (t) => (t > 0.9 ? black : skin)), body);
      aim(fore, elbow, hand);
      const glove = new THREE.Mesh(colorize(new THREE.SphereGeometry(0.042, 10, 8).scale(0.85, 0.75, 1.25), 1, () => black), body);
      glove.position.copy(hand).add(P(0, 0.005, 0.01));
      const shoulder = new THREE.Mesh(colorize(new THREE.SphereGeometry(0.062, 12, 8), 1, () => jersey), body);
      shoulder.position.copy(sh);
      this.upper.add(up, fore, glove, shoulder);
    }
    this.group.add(this.upper);
    // Jambes (mises à jour à chaque image).
    const shoeGeo = colorize(new THREE.SphereGeometry(1, 16, 10).scale(0.046, 0.042, 0.135), 1, (t) => (t < -0.022 ? black : white));
    shoeGeo.translate(0, 0, 0.035);
    for (const s of [-1, 1]) {
      const thigh = new THREE.Mesh(
        colorize(limb(THIGH, [[0, 0.088], [0.2, 0.094], [0.45, 0.088], [0.75, 0.07], [0.88, 0.06], [1, 0.054]], 14), THIGH, (t) => (t < 0.74 ? bib : t < 0.8 ? accent : skin)),
        body,
      );
      const shin = new THREE.Mesh(colorize(limb(SHIN, [[0, 0.052], [0.25, 0.058], [0.45, 0.05], [0.78, 0.034], [1, 0.032]], 12), SHIN, (t) => (t > 0.78 ? white : skin)), body);
      const shoe = new THREE.Mesh(shoeGeo, body);
      this.group.add(thigh, shin, shoe);
      this.legs.push({ thigh, shin, shoe, hip: P(0.088 * s, pelvis.y + 0.005, pelvis.z + 0.01), side: s });
    }
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    this.legacy = [this.upper, ...this.legs.flatMap((l) => [l.thigh, l.shin, l.shoe])];
    this.update(0, 0, 0);
    // Corps réaliste (MakeHuman) : remplace le corps simplifié dès qu'il est chargé.
    loadAvatarData()
      .then((data) => {
        // Autre cycliste : couleurs propres, donc géométrie copiée (le maillot est peint dans les sommets).
        if (this.look || this.own) {
          const geometry = data.geometry.clone();
          geometry.userData = { ...data.geometry.userData };
          data = { header: data.header, geometry };
        }
        this.attachAvatar(data, colors, helmetGeo, shiny, glasses.material as THREE.Material);
      })
      .catch((e) => console.warn('avatar indisponible', e));
  }

  /**
   * Change le maillot en cours de route (maillots distinctifs de course, 0.8.6) ;
   * `null` revient à la tenue d'origine. Appliqué à l'arrivée du corps s'il n'est pas encore chargé.
   */
  setJersey(j: { color: string; pattern: string; color2: string } | null): void {
    this.jerseyOverride = j;
    if (!this.avatar) return;
    const look = this.look ?? profileLook();
    if (j) this.avatar.setJersey(j.color, j.pattern, j.color2);
    else this.avatar.setJersey(look.jersey, look.jerseyPattern, look.jersey2);
  }
  private jerseyOverride: { color: string; pattern: string; color2: string } | null = null;

  /** Vrai si le corps MakeHuman est en place. */
  get realistic(): boolean {
    return this.avatar !== null;
  }

  private attachAvatar(data: { header: Header; geometry: THREE.BufferGeometry }, colors: RiderColors, helmetGeo: THREE.BufferGeometry, shiny: THREE.Material, glassMat: THREE.Material): void {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, envMapIntensity: 0.55 });
    const av = new Avatar(data, mat, { hip: HIP, hood: P(0.212, 0.9, 0.57), bb: BB, crank: CRANK, pedalX: 0.118, bottle: this.bottleTop.clone() });
    const hs = av.headSize;
    const look = this.look ?? profileLook();
    av.setJersey(look.jersey, look.jerseyPattern, look.jersey2);
    if (this.jerseyOverride) av.setJersey(this.jerseyOverride.color, this.jerseyOverride.pattern, this.jerseyOverride.color2);
    if (look.bib) av.setBib(look.bib);
    if (look.helmet !== 'aucun') {
      const hm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05, side: THREE.DoubleSide });
      av.headGroup.add(av.helmet(look.helmet, look.helmetColor, hm, look.lensColor ?? '#2a3a55'));
    }
    void helmetGeo;
    void hs;
    av.setSkin(look.skin ?? '#8f5b3f');
    av.hair(look.hair);
    // Yeux, puis lunettes enveloppantes ajustées au visage.
    av.headGroup.add(av.eyeballs());
    // Verres teintés et brillants (reflet du ciel), monture sombre en haut.
    const lensMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, envMapIntensity: 2.2, iridescence: 0.6 });
    // Sous la visière du casque CLM, pas de lunettes.
    if (look.glasses !== false && look.helmet !== 'clm') av.headGroup.add(av.glasses(lensMat, look.glassesModel ?? 'ecran', look.lensColor ?? '#4a6f96'));
    void glassMat;
    // Chaussures : coque blanche, semelle noire, à la taille du pied.
    const lo = av.footMin;
    const hi = av.footMax;
    const len = hi.z - lo.z + 0.02;
    const w = hi.x - lo.x + 0.006;
    const sole = lo.y - 0.006;
    const z0 = lo.z - 0.012;
    const shoeGeo = shoeGeometry(len + 0.025, w + 0.008, sole, hi.y - sole, z0 - 0.004);
    const cx = (lo.x + hi.x) / 2;
    av.feet.forEach((g, k) => {
      const shoe = new THREE.Mesh(shoeGeo, shiny);
      shoe.position.x = k === 0 ? cx : -cx;
      shoe.castShadow = true;
      g.add(shoe);
    });
    void colors;
    for (const o of this.legacy) o.visible = false;
    this.group.add(av.mesh);
    this.avatar = av;
    av.pose(this.angle);
  }

  /**
   * Gestes au hasard pour ne pas rester figé : coups d'œil à gauche / à droite, tête qui
   * se lève ou se baisse, et de temps en temps une gorgée au bidon (pas en sprint).
   */
  private gestures(dt: number, cadence: number): void {
    const g = this.gest;
    const act = this.avatar!.act;
    g.t += dt;
    if (g.drinkT >= 0) {
      g.drinkT += dt / 7; // une gorgée dure ≈ 7 s
      if (g.drinkT >= 1) {
        g.drinkT = -1;
        g.drinkAt = g.t + 90 + Math.random() * 120;
      }
    } else if (g.t > g.drinkAt && cadence < 105) {
      g.drinkT = 0;
      g.yaw = 0;
      g.pitch = 0;
    }
    act.drink = Math.max(0, g.drinkT);
    if (g.drinkT < 0) {
      if (g.t > g.until && (g.yaw !== 0 || g.pitch !== 0)) {
        g.yaw = 0;
        g.pitch = 0;
        g.next = g.t + 3 + Math.random() * 7;
      } else if (g.t > g.next && g.yaw === 0 && g.pitch === 0) {
        const r = Math.random();
        if (r < 0.45) g.yaw = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.35); // coup d'œil
        else if (r < 0.75) g.pitch = 0.12 + Math.random() * 0.12; // regarde ses jambes / le compteur
        else g.pitch = -0.1 - Math.random() * 0.08; // relève la tête
        g.until = g.t + 1.2 + Math.random() * 1.8;
      }
    }
    // Pendant la gorgée, la tête bascule en arrière quand le bidon est à la bouche.
    const sip = act.drink > 0.3 && act.drink < 0.78 ? 1 : 0;
    const wantPitch = act.drink > 0 ? -0.28 * sip : g.pitch;
    const k = 1 - Math.exp(-dt * 4);
    act.yaw += (g.yaw - act.yaw) * k;
    act.pitch += (wantPitch - act.pitch) * k;
  }

  private screenCanvas!: HTMLCanvasElement;
  private screenTex!: THREE.CanvasTexture;
  /** Écran du compteur : trois valeurs (puissance, vitesse, pente), redessinées à la demande. */
  setComputer(lines: string[]): void {
    const g = this.screenCanvas.getContext('2d');
    if (!g) return;
    g.fillStyle = '#c9d2c0';
    g.fillRect(0, 0, 128, 160);
    g.fillStyle = '#121410';
    g.textAlign = 'right';
    g.font = 'bold 44px system-ui, sans-serif';
    g.fillText(lines[0] ?? '', 120, 52);
    g.font = 'bold 30px system-ui, sans-serif';
    g.fillText(lines[1] ?? '', 120, 100);
    g.fillText(lines[2] ?? '', 120, 145);
    g.fillRect(8, 64, 112, 2);
    g.fillRect(8, 112, 112, 2);
    this.screenTex.needsUpdate = true;
  }

  private firstPerson = false;
  /** Vue cockpit : la tête du cycliste n'est pas dessinée (la caméra est dedans). */
  setFirstPerson(on: boolean): void {
    if (on === this.firstPerson || !this.avatar) return;
    this.firstPerson = on;
    this.avatar.hideHead(on);
  }

  /** Position des yeux dans le monde (vue cockpit) ; repli à 1,55 m au-dessus du pédalier. */
  eyeWorld(out: THREE.Vector3): THREE.Vector3 {
    if (this.avatar) out.copy(this.avatar.eyeMid);
    else out.set(0, 1.55, -0.05);
    this.group.updateWorldMatrix(true, false);
    return this.group.localToWorld(out);
  }

  /** Bidon : dans le porte-bidon, ou dans la main droite pendant la gorgée. */
  private placeBottle(): void {
    const av = this.avatar!;
    const d = av.act.drink;
    const held = d > 0.2 && d < 0.86;
    this.bottle.visible = !held;
    this.handBottle.visible = held;
    if (!held) return;
    // Orientation : debout en main, puis goulot vers la bouche.
    const toMouth = av.mouth.clone().sub(av.handR);
    const w = Math.min(1, Math.max(0, (d - 0.3) / 0.12)) * (d < 0.7 ? 1 : Math.max(0, 1 - (d - 0.7) / 0.1));
    const dir = new THREE.Vector3(0, 1, 0.15).normalize().lerp(toMouth.normalize(), w).normalize();
    this.handBottle.quaternion.setFromUnitVectors(UP, dir);
    this.handBottle.position.copy(av.handR).addScaledVector(dir, -0.07).add(P(0, 0, 0.02));
  }

  /** Avance le pédalage (cadence en tr/min) et les roues (vitesse en km/h). */
  update(dt: number, cadenceRpm: number, speedKmh: number): void {
    // Cadence lissée (≈ 1 s) : les mesures arrivent par à-coups, le pédalage reste régulier.
    this.cad += (cadenceRpm - this.cad) * Math.min(1, dt * 1.2);
    if (cadenceRpm < 3 && this.cad < 15) this.cad = Math.max(0, this.cad - dt * 30);
    this.angle = (this.angle + (this.cad / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
    const half = Math.floor(this.angle / Math.PI);
    if (half !== this.rockHalf) {
      this.rockHalf = half;
      this.rockWant = 0.85 + Math.random() * 0.3;
    }
    this.rockVar += (this.rockWant - this.rockVar) * Math.min(1, dt * 4);
    // Arrêt (ni pédalage ni vitesse) : pied gauche à terre, vélo penché à gauche ; il repart
    // dès que la cadence revient. Manivelle droite ramenée en avant-haut, prête à pousser.
    const want = cadenceRpm < 3 && speedKmh < 2.5 ? 1 : 0;
    this.stop += Math.sign(want - this.stop) * Math.min(Math.abs(want - this.stop), dt * (want ? 0.9 : 2.2));
    if (this.stop > 0) {
      const target = -0.5 - Math.PI;
      let d = (target - this.angle) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      this.angle += d * Math.min(1, dt * 3 * this.stop);
    }
    this.wheelAngle = (this.wheelAngle + (speedKmh / 3.6 / WHEEL_R) * dt) % (Math.PI * 2);
    this.rear.rotation.x = this.wheelAngle;
    this.front.rotation.x = this.wheelAngle;
    // Rayons flous : apparaît vers 15 km/h, presque plein à 40 km/h.
    const blurK = Math.min(1, Math.max(0, (speedKmh - 14) / 26));
    for (const b of this.blurs) {
      b.visible = blurK > 0.02;
      (b.material as THREE.MeshBasicMaterial).opacity = blurK * 0.55;
    }
    this.crank.rotation.x = this.angle;
    const knee = new THREE.Vector3();
    const ankle = new THREE.Vector3();
    const hint = P(0, 0.3, 1);
    for (const leg of this.legs) {
      const a = this.angle + (leg.side < 0 ? 0 : Math.PI);
      const pedal = P(0.118 * leg.side, BB.y - Math.sin(a) * CRANK, BB.z + Math.cos(a) * CRANK);
      // Cheville : le talon descend en bas du coup de pédale (cheville souple).
      const pitch = -0.25 + Math.sin(a + 0.6) * 0.18;
      ankle.copy(pedal).add(P(0, 0.075 * Math.cos(pitch), -0.075 * Math.sin(-pitch) - 0.045));
      const hip = leg.hip;
      ik2(hip, ankle, THIGH, SHIN, hint, knee);
      // Jambe : du genou à la cheville (longueur réelle, la cheville est rapprochée si besoin).
      const d = new THREE.Vector3().subVectors(ankle, knee);
      ankle.copy(knee).addScaledVector(d.normalize(), SHIN);
      aim(leg.thigh, hip, knee);
      aim(leg.shin, knee, ankle);
      leg.shoe.position.copy(pedal).add(P(0, 0.035, 0));
      leg.shoe.rotation.set(pitch, 0, 0);
    }
    // Danseuse : dans les côtes (> 5 %), par périodes de 6 à 18 s, plus souvent quand ça monte fort.
    {
      const s = this.standT;
      s.t += dt;
      // Seuil avec hystérésis : debout au-delà de 5 %, il ne se rassoit qu'en dessous de 3,5 %
      // tenu 3 s (un replat d'un instant ne le rassoit plus). 0.7.8 : périodes plus longues
      // (12 à 28 s debout, 15 s assis au moins), lever et rassoir en ≈ 1,4 s.
      const climbing = this.grade > (s.on ? 3.5 : 5) && cadenceRpm > 35 && this.stop === 0;
      s.flat = climbing ? 0 : s.flat + dt;
      if (s.on && (s.t > s.until || s.flat > 3 || this.stop > 0)) {
        s.on = false;
        s.next = s.t + Math.max(15, 55 - this.grade * 3) * (0.7 + Math.random() * 0.6);
      } else if (!s.on && climbing && s.t > s.next) {
        s.on = true;
        s.until = s.t + 12 + Math.random() * 16;
      }
      const want = s.on ? 1 : 0;
      this.stand += Math.sign(want - this.stand) * Math.min(Math.abs(want - this.stand), dt * 0.72);
    }
    if (this.avatar) {
      this.avatar.act.stand = this.stand;
      this.avatar.act.rock = this.rock;
      this.gestures(dt, cadenceRpm);
      this.avatar.act.stop = this.stop;
      this.avatar.act.lean = STOP_LEAN * this.stop;
      this.avatar.pose(this.angle);
      this.placeBottle();
      return;
    }
    // Légers mouvements du haut du corps avec le pédalage.
    this.upper.rotation.z = Math.sin(this.angle * 2) * 0.01;
    this.upper.position.y = Math.abs(Math.sin(this.angle)) * 0.004;
  }
}

/**
 * Chaussure de vélo par sections (repère du pied : z vers l'avant, y vers le haut) : bout effilé,
 * semelle plate et rigide, tige plus haute au talon, cale sous l'avant-pied.
 */
function shoeGeometry(len: number, width: number, sole: number, height: number, z0: number): THREE.BufferGeometry {
  const NS = 22; // sections du talon au bout
  const NR = 18; // points par section
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const white = new THREE.Color(0xf4f4f2);
  const black = new THREE.Color(0x141414);
  const accent = new THREE.Color(0x2a2f36);
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    // Largeur : talon étroit, plus large à l'avant-pied, bout pointu.
    const wt = t < 0.15 ? 0.8 + (t / 0.15) * 0.15 : t < 0.72 ? 0.95 + Math.sin(((t - 0.15) / 0.57) * Math.PI) * 0.07 : 1 - Math.pow((t - 0.72) / 0.28, 2.2) * 0.62;
    // Hauteur : col du talon, coup-de-pied, puis bout bas et fin.
    const ht = t < 0.3 ? 1 - t * 0.3 : t < 0.75 ? 0.91 - (t - 0.3) * 1.05 : 0.44 - Math.pow((t - 0.75) / 0.25, 2) * 0.3;
    const hw = (width / 2) * wt;
    const hh = height * Math.max(0.14, ht);
    const z = z0 + t * len;
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      // Dessus arrondi (superellipse), dessous plat.
      const x = Math.sign(cs) * Math.pow(Math.abs(cs), 0.7) * hw;
      const y = sn >= 0 ? sole + Math.pow(sn, 0.8) * hh : sole + sn * 0.004;
      pos.push(x, y, z);
      const c = y < sole + 0.009 ? black : t > 0.35 && t < 0.62 && sn > 0.55 ? accent : white;
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NR; j++) {
      const a = i * NR + j;
      const b = i * NR + ((j + 1) % NR);
      idx.push(a, b, a + NR, b, b + NR, a + NR);
    }
  }
  // Bouchons : talon et bout.
  for (const [ring, flip] of [[0, true], [NS, false]] as const) {
    const c = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < NR; j++) {
      cx += pos[(ring * NR + j) * 3];
      cy += pos[(ring * NR + j) * 3 + 1];
      cz += pos[(ring * NR + j) * 3 + 2];
    }
    pos.push(cx / NR, cy / NR, cz / NR);
    col.push(white.r, white.g, white.b);
    for (let j = 0; j < NR; j++) {
      const a = ring * NR + j;
      const b = ring * NR + ((j + 1) % NR);
      if (flip) idx.push(c, b, a);
      else idx.push(c, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Cale noire sous l'avant-pied.
  const cleat = new THREE.BoxGeometry(width * 0.5, 0.01, len * 0.16).translate(0, sole - 0.007, z0 + len * 0.62).toNonIndexed();
  const cc = new Float32Array(cleat.attributes.position.count * 3);
  for (let k = 0; k < cc.length; k += 3) cc.set([black.r, black.g, black.b], k);
  cleat.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  cleat.deleteAttribute('uv');
  return mergeGeometries([g.toNonIndexed(), cleat])!;
}

/** Transition douce (0 → 1) sans à-coup au départ ni à l'arrivée. */
function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Texture du flou des rayons : voile radial plus dense vers le moyeu, stries concentriques. */
let blurTex: THREE.CanvasTexture | null = null;
function spokeBlurMat(): THREE.MeshBasicMaterial {
  if (!blurTex) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++) {
        const r = Math.hypot(x - 63.5, y - 63.5) / 63.5;
        const o = (y * 128 + x) * 4;
        const ring = 0.75 + 0.25 * Math.sin(r * 60);
        const a = r > 1 ? 0 : (0.35 + 0.65 * (1 - r)) * ring * (r < 0.08 ? 0.3 : 1);
        img.data[o] = img.data[o + 1] = img.data[o + 2] = 105;
        img.data[o + 3] = Math.round(a * 255);
      }
    g.putImageData(img, 0, 0);
    blurTex = new THREE.CanvasTexture(cv);
    blurTex.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.MeshBasicMaterial({ map: blurTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: true });
}

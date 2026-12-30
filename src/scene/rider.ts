// RiderBike — cycliste et vélo générés par le code (avatar v2).
// Corps en surfaces de révolution galbées (muscles), couleurs par sommet (maillot, cuissard,
// chaussettes…), un seul matériau pour le corps. Jambes et bras en cinématique inverse à deux segments.
// Repère local : avant = +z, haut = +y, côté droit = −x.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { dancePose, danceIntensity } from './dance';
import * as THREE from 'three';
import { brandOf, frameOf, gearOf, preview as garagePreview, progress, rideBike, tireOf, tuckNext, wheelOf, type FrameShape } from '../app/garage';

type FrameLook = FrameShape;
import { ankling, Avatar, loadAvatarData, type Header } from './avatar';
import { profile } from '../app/profile';
import { helmetAllowsGlasses, helmetShape, type HelmetId } from '../app/helmets';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WHEEL_R = 0.345;
const CRANK = 0.1725;
const BB = new THREE.Vector3(0, 0.28, -0.06);
/** Milieu des hanches du corps MakeHuman (au-dessus de la selle). */
const HIP = new THREE.Vector3(0, 1.005, -0.255);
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

/**
 * Tube du cadre (0.8.30) : une seule famille de tubes pour tout le cadre, bouts arrondis (dômes)
 * noyés dans le tube voisin (plus de coupe plate aux jonctions). Section ronde (`aero` faux),
 * aile tronquée bord d'attaque vers l'avant, ou ovale si le tube est presque horizontal.
 * `d` = profondeur (dans le sens de la marche), `w` = largeur latérale, aux deux bouts.
 * Attribut `aDeco` = (numéro du tube, position le long du tube 0 → 1) : le décor est peint au
 * pixel par `frameDecor` (pas de manchons superposés).
 */
function frameTube(id: number, a: THREE.Vector3, b: THREE.Vector3, d0: number, d1: number, w0: number, w1: number, aero: boolean): THREE.BufferGeometry {
  const ax = new THREE.Vector3().subVectors(b, a);
  const len = ax.length();
  ax.normalize();
  let fwd = new THREE.Vector3(0, 0, 1).addScaledVector(ax, -ax.z);
  // Tube presque horizontal (dans l'axe de la marche) : ovale, grand axe vertical.
  const flat = fwd.length() < 0.35;
  if (flat) fwd = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y);
  if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
  fwd.normalize();
  const lat = new THREE.Vector3().crossVectors(ax, fwd).normalize();
  const NP = 24;
  // Contour unité : [avant (−0,5 queue → +0,5 nez), côté (−0,5 → 0,5)], du nez vers la queue côté +lat puis retour.
  const ring: [number, number][] = [];
  if (aero && !flat) {
    const CUT = 0.78;
    const naca = (x: number) => 1.4845 * Math.sqrt(x) - 0.63 * x - 1.758 * x * x + 1.4215 * x ** 3 - 0.5075 * x ** 4;
    const peak = naca(0.3);
    const half = NP / 2;
    const prof: [number, number][] = [];
    for (let i = 0; i < half; i++) {
      const sc = CUT * (0.5 - 0.5 * Math.cos((Math.PI * i) / (half - 1)));
      // Coins de la queue adoucis : la coupe de Kamm reste nette mais pas tranchante.
      prof.push([0.5 - sc / CUT, (naca(sc) / peak) * 0.5 * (i === half - 1 ? 0.82 : 1)]);
    }
    for (const q of prof) ring.push(q);
    for (let i = half - 1; i >= 0; i--) ring.push([prof[i][0], -prof[i][1]]);
  } else {
    for (let k = 0; k < NP; k++) {
      const t = (k / NP) * Math.PI * 2;
      ring.push([0.5 * Math.cos(t), 0.5 * Math.sin(t)]);
    }
  }
  const n = ring.length;
  // Anneaux : dômes (3 anneaux) aux deux bouts, corps (6 anneaux pour les coupes de couleur nettes).
  const rows: { t: number; s: number }[] = [];
  const DOME = 3;
  for (let k = DOME; k >= 1; k--) rows.push({ t: -k / DOME, s: Math.cos(((k / DOME) * Math.PI) / 2) });
  const BODY = Math.max(2, Math.ceil(len / 0.06));
  for (let k = 0; k <= BODY; k++) rows.push({ t: k / BODY, s: 1 });
  for (let k = 1; k <= DOME; k++) rows.push({ t: 1 + k / DOME, s: Math.cos(((k / DOME) * Math.PI) / 2) });
  const pos: number[] = [];
  const uv: number[] = [];
  const deco: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (const r of rows) {
    const tc = Math.min(1, Math.max(0, r.t));
    const D = d0 + (d1 - d0) * tc;
    const W = w0 + (w1 - w0) * tc;
    // Dôme : longueur = moitié de la plus petite dimension.
    const ext = r.t < 0 ? r.t * 0.5 * Math.min(D, W) : r.t > 1 ? (r.t - 1) * 0.5 * Math.min(D, W) : 0;
    const base = r.t < 0 ? a : r.t > 1 ? b : a.clone().lerp(b, r.t);
    const sc = Math.max(r.s, 0.001);
    for (let k = 0; k < n; k++) {
      const [f, l] = ring[k];
      p.copy(base).addScaledVector(ax, r.t < 0 ? ext : r.t > 1 ? ext : 0).addScaledVector(fwd, f * D * sc).addScaledVector(lat, l * W * sc);
      pos.push(p.x, p.y, p.z);
      uv.push(k / n, r.t);
      deco.push(id, r.t);
    }
  }
  const NR = rows.length;
  for (let j = 0; j < NR - 1; j++)
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const a0 = j * n + k;
      const a1 = j * n + k2;
      const b0 = (j + 1) * n + k;
      const b1 = (j + 1) * n + k2;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aDeco', new THREE.Float32BufferAttribute(deco, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Sens des faces : normale du milieu du corps tournée vers l'extérieur, sinon on retourne.
  const mid = Math.floor(NR / 2) * n + Math.floor(n / 4);
  const nm = new THREE.Vector3().fromBufferAttribute(g.attributes.normal as THREE.BufferAttribute, mid);
  const out = new THREE.Vector3().fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, mid).sub(a.clone().lerp(b, rows[Math.floor(NR / 2)].t));
  if (nm.dot(out) < 0) {
    const ix = g.index!.array as Uint32Array | Uint16Array;
    for (let i = 0; i < ix.length; i += 3) {
      const t = ix[i + 1];
      ix[i + 1] = ix[i + 2];
      ix[i + 2] = t;
    }
    g.computeVertexNormals();
  }
  return g;
}

/** Numéros des tubes pour le décor (`aDeco.x`). */
const TUBE = { tt: 0, dt: 1, st: 2, ht: 3, bb: 4, stem: 5, nose: 6, cs: 7, ss: 8, fork: 9, crown: 10 } as const;
const DECOR_ID: Record<FrameLook['decor'], number> = { bandes: 0, filet: 1, fleche: 2, chrono: 3, biseau: 4, degrade: 5, bicolore: 6, rayure: 7 };

/**
 * Décor du cadre peint au pixel (0.8.30, capture iPad : manchons « superposés, mal découpés ») :
 * couleur d'accent selon le tube et la position (bandes, filets) ou selon des plans du repère du
 * vélo (flèche, fondu, biseau) qui traversent tout le cadre ; logo en lettres sur l'oblique.
 */
function frameDecor(mat: THREE.MeshPhysicalMaterial, accent: THREE.Color, decor: FrameLook['decor'], logo: THREE.Texture, logoCol = new THREE.Color(0.96, 0.96, 0.96)): void {
  const u = { uAcc: { value: accent }, uDec: { value: DECOR_ID[decor] }, uLogo: { value: logo }, uLogoC: { value: logoCol } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDeco;\nvarying vec2 vDeco;\nvarying vec3 vObj;\nvarying vec2 vLuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeco = aDeco; vObj = position; vLuv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vDeco;
        varying vec3 vObj;
        varying vec2 vLuv;
        uniform vec3 uAcc;
        uniform int uDec;
        uniform sampler2D uLogo;
        uniform vec3 uLogoC;
        float fAa(float e, float x) { float w = fwidth(x) * 0.75 + 1e-5; return smoothstep(e - w, e + w, x); }
        float fBand(float a, float b, float x) { return fAa(a, x) - fAa(b, x); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float id = floor(vDeco.x + 0.5);
          float t = vDeco.y;
          float k = 0.0;
          bool isT = abs(id - 0.0) < 0.5, isD = abs(id - 1.0) < 0.5, isS = abs(id - 2.0) < 0.5, isH = abs(id - 3.0) < 0.5;
          bool isF = abs(id - 9.0) < 0.5, isC = abs(id - 10.0) < 0.5;
          if (uDec == 0) {
            // Bandes : douille et tête de fourche, double bande à l'avant de l'oblique et en haut du tube de selle.
            if (isH || isC) k = 1.0;
            else if (isF) k = 1.0 - fAa(0.2, t);
            else if (isD) k = fBand(0.8, 0.88, t) + fBand(0.905, 0.935, t);
            else if (isS) k = fAa(0.88, t) + fBand(0.83, 0.855, t);
            else if (isT) k = fBand(0.88, 0.94, t);
          } else if (uDec == 1) {
            // Filets : deux traits fins sur les trois tubes principaux, douille en accent.
            if (isD || isT || isS) k = fBand(0.86, 0.872, t) + fBand(0.888, 0.9, t);
            else if (isH) k = 1.0;
          } else if (uDec == 2) {
            // Flèche : coupe en biais qui prend l'avant du cadre, puis un filet parallèle.
            float s = vObj.z * 0.9 - vObj.y * 0.5;
            k = fAa(0.0, s) + fBand(-0.045, -0.032, s);
          } else if (uDec == 3) {
            // Chrono : fondu de la couleur du cadre (arrière) à l'accent (avant), filet net au milieu.
            float s = vObj.z + 0.25 * vObj.y;
            k = smoothstep(0.12, 0.5, s) + fBand(0.04, 0.052, s);
          } else if (uDec == 4) {
            // Biseau : bas arrière du cadre en accent, coupe franche en biais et filet au-dessus.
            float s = vObj.y + 0.35 * vObj.z;
            k = 1.0 - fAa(0.5, s) + fBand(0.53, 0.542, s);
          } else if (uDec == 5) {
            // Dégradé (0.20.0) : l'accent monte du bas du cadre et se fond vers le haut.
            k = 1.0 - smoothstep(0.3, 0.78, vObj.y + 0.08 * vObj.z);
          } else if (uDec == 6) {
            // Bicolore : moitié basse en accent, coupe nette qui descend vers l'arrière.
            float s = vObj.y - 0.56 - 0.14 * vObj.z;
            k = 1.0 - fAa(0.0, s);
          } else {
            // Rayure : un large trait horizontal qui traverse tout le cadre, et un filet.
            float s = vObj.y + 0.18 * vObj.z;
            k = fBand(0.6, 0.67, s) + fBand(0.685, 0.695, s);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, uAcc, clamp(k, 0.0, 1.0));
          if (isD && t > 0.22 && t < 0.76) {
            // Logo sur les deux flancs (lettres seules, blanches).
            float side = fract(vLuv.x * 2.0);
            float across = 0.5 + (side - 0.5) * 1.25;
            float along = (t - 0.22) / 0.54;
            // Flanc gauche (+x, première moitié du contour) : lettres tournées d'un demi-tour,
            // lues de gauche à droite comme sur le flanc droit.
            if (vLuv.x < 0.5) { across = 1.0 - across; along = 1.0 - along; }
            float m = texture2D(uLogo, vec2(clamp(across, 0.0, 1.0), along)).r;
            diffuseColor.rgb = mix(diffuseColor.rgb, uLogoC, m * step(abs(across - 0.5), 0.5));
          }
        }`,
      );
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|frame-decor6';
}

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

/**
 * Tube profilé (0.8.27, cadres aéro) : section en aile tronquée (« Kamm ») au lieu d'une ellipse.
 * Bord d'attaque arrondi face au vent (+z du vélo, projeté perpendiculairement au tube), queue
 * coupée à 78 % de la corde. `d0`/`d1` = profondeur (corde visible) aux deux bouts, `w0`/`w1` =
 * largeur. Bouts fermés. Mêmes attributs que les autres tubes (position, normale, uv ; indexé).
 */
function aeroTube(a: THREE.Vector3, b: THREE.Vector3, d0: number, d1: number, w0: number, w1: number, NP = 28): THREE.BufferGeometry {
  const ax = new THREE.Vector3().subVectors(b, a);
  const len = ax.length();
  ax.normalize();
  const fwd = new THREE.Vector3(0, 0, 1).addScaledVector(ax, -ax.z);
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 1, 0).addScaledVector(ax, -ax.y);
  fwd.normalize();
  const lat = new THREE.Vector3().crossVectors(ax, fwd).normalize();
  // Demi-épaisseur NACA 00xx normalisée (max 1), corde coupée à CUT.
  const CUT = 0.78;
  const naca = (x: number) => 1.4845 * Math.sqrt(x) - 0.63 * x - 1.758 * x * x + 1.4215 * x ** 3 - 0.5075 * x ** 4;
  const peak = naca(0.3);
  // Contour : (s le long de la corde 0..CUT, côté ±1) → points ; s réparti en cosinus (nez fin).
  const half = NP / 2;
  const prof: [number, number][] = [];
  for (let i = 0; i < half; i++) {
    const sc = CUT * (0.5 - 0.5 * Math.cos((Math.PI * i) / (half - 1)));
    prof.push([sc, naca(sc) / peak]);
  }
  const ring: [number, number][] = [];
  for (const [sc, t] of prof) ring.push([sc, t]);
  for (let i = half - 1; i >= 0; i--) ring.push([prof[i][0], -prof[i][1]]);
  // Bord d'attaque à +D/2 devant l'axe, queue coupée à −D/2 : section centrée sur l'axe.
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = ring.length;
  const p = new THREE.Vector3();
  for (let e = 0; e < 2; e++) {
    const base = e ? b : a;
    const D = e ? d1 : d0;
    const W = e ? w1 : w0;
    for (let k = 0; k < n; k++) {
      const [sc, t] = ring[k];
      p.copy(base).addScaledVector(fwd, D / 2 - (sc / CUT) * D).addScaledVector(lat, (t * W) / 2);
      pos.push(p.x, p.y, p.z);
      uv.push(k / (n - 1), e);
    }
  }
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    idx.push(k, k2, n + k, k2, n + k2, n + k);
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  side.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  side.setIndex(idx);
  side.computeVertexNormals();
  // Bouchons plats (sommets à part : arêtes nettes).
  const cp: number[] = [];
  const cn: number[] = [];
  const cu: number[] = [];
  const ci: number[] = [];
  for (let e = 0; e < 2; e++) {
    const base = e ? b : a;
    const c = cp.length / 3;
    const nx = e ? ax : ax.clone().negate();
    cp.push(base.x, base.y, base.z);
    cn.push(nx.x, nx.y, nx.z);
    cu.push(0.5, e);
    for (let k = 0; k < n; k++) {
      const o = (e * n + k) * 3;
      cp.push(pos[o], pos[o + 1], pos[o + 2]);
      cn.push(nx.x, nx.y, nx.z);
      cu.push(k / (n - 1), e);
    }
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      if (e) ci.push(c, c + 1 + k, c + 1 + k2);
      else ci.push(c, c + 1 + k2, c + 1 + k);
    }
  }
  const caps = new THREE.BufferGeometry();
  caps.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
  caps.setAttribute('normal', new THREE.Float32BufferAttribute(cn, 3));
  caps.setAttribute('uv', new THREE.Float32BufferAttribute(cu, 2));
  caps.setIndex(ci);
  void len;
  return mergeGeometries([side, caps])!;
}

/**
 * Cocotte de frein moderne (0.9.4) : profil (z, y) dans le repère du vélo, extrudé sur 3 cm de
 * large avec un biseau arrondi, centré en x = `x`. La main se pose dans le creux (z ≈ 0,57).
 */
function hoodGeometry(x: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0.515, 0.866);
  sh.quadraticCurveTo(0.512, 0.846, 0.53, 0.843);
  sh.lineTo(0.598, 0.846);
  sh.quadraticCurveTo(0.622, 0.85, 0.626, 0.866);
  sh.quadraticCurveTo(0.634, 0.885, 0.632, 0.904);
  sh.quadraticCurveTo(0.632, 0.924, 0.62, 0.924);
  sh.quadraticCurveTo(0.608, 0.923, 0.6, 0.908);
  sh.quadraticCurveTo(0.585, 0.892, 0.56, 0.889);
  sh.quadraticCurveTo(0.525, 0.886, 0.515, 0.866);
  const depth = 0.022;
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 3, curveSegments: 10 });
  // Forme (u, v) = (z, y) ; extrusion (z local) → −x : base directe, faces dans le bon sens.
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
  g.translate(x + depth / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

/**
 * Selle vue de dessus : demi-largeur selon z (bec à +0,135, arrière à −0,13 autour de zc), dessus
 * creusé au milieu, arrière relevé ; sections en super-ellipse (dessus bombé, dessous plat).
 */
/**
 * Formes de selle (0.20.0, par id de `GEAR.saddle`) : longueur et largeur relatives, épaisseur du
 * rembourrage, profondeur de l'évidement central, arrière relevé, bec large (chrono).
 */
export interface SaddleShape { len: number; wide: number; pad: number; cut: number; kick: number; nose: number; flat?: boolean }
export const SADDLE_SHAPES: Record<string, SaddleShape> = {
  confort: { len: 1, wide: 1.08, pad: 1.3, cut: 0.2, kick: 1, nose: 1 },
  cuir: { len: 1.04, wide: 1.06, pad: 0.85, cut: 0, kick: 0.7, nose: 0.9 },
  courte: { len: 0.88, wide: 1.02, pad: 1, cut: 1, kick: 0.8, nose: 1.35 },
  plate: { len: 1.06, wide: 0.92, pad: 0.85, cut: 0.35, kick: 0.15, nose: 0.95, flat: true },
  carbone: { len: 0.98, wide: 0.9, pad: 0.6, cut: 0.4, kick: 1.1, nose: 0.9 },
  chrono: { len: 0.82, wide: 0.96, pad: 1.05, cut: 1.6, kick: 0.3, nose: 2.4 },
  imprimee: { len: 0.9, wide: 1, pad: 0.95, cut: 1.2, kick: 0.6, nose: 1.4 },
};

function saddleGeometry(zc: number, top: number, sh: SaddleShape = SADDLE_SHAPES.confort): THREE.BufferGeometry {
  const NS = 26;
  const NR = 20;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sm = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i <= NS; i++) {
    const u = i / NS; // 0 = arrière, 1 = bec
    const zz = -0.13 + u * 0.265;
    // Longueur : le bec avance ou recule, l'arrière reste en place (sur le chariot).
    const z = zz;
    const zw = -0.13 + (zz + 0.13) / sh.len;
    // Bouts arrondis : la section se referme sur 1,5 cm à l'arrière, 2 cm au bec.
    const close = Math.sqrt(Math.max(0, Math.min(1, (z + 0.13) / 0.015))) * Math.sqrt(Math.max(0, Math.min(1, (0.135 - z) / 0.02)));
    const hw = ((0.017 * sh.nose + 0.052 * sh.wide * (1 - sm(-0.085, 0.05, zw)) - 0.006 * sm(0.09, 0.135, zw)) * (0.25 + 0.75 * close));
    const th = (0.019 + 0.01 * sh.pad * (1 - sm(-0.1, 0.06, zw))) * (0.3 + 0.7 * close) * (0.75 + 0.25 * sh.pad);
    const yc = top - (sh.flat ? 0.001 : 0.004) * Math.exp(-(((zw + 0.02) / 0.06) ** 2)) + 0.012 * sh.kick * (1 - sm(-0.13, -0.07, zw)) - 0.004 * sm(0.08, 0.135, zw);
    // Évidement central : canal plus profond et plus large au milieu de la selle.
    const cutW = 0.008 + 0.006 * sh.cut;
    const cutD = 0.002 + 0.0045 * sh.cut * Math.exp(-(((zw + 0.01) / 0.07) ** 2));
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const n = sn > 0 ? 2.8 : 5;
      const x = hw * Math.sign(c) * Math.abs(c) ** (2 / n);
      // Dessus : léger creux central (canal) ; dessous : coque plate.
      const y = sn > 0 ? yc + th * 0.55 * Math.abs(sn) ** (2 / n) - cutD * Math.exp(-((x / cutW) ** 2)) * close : yc - th * 0.45 * Math.abs(sn) ** (2 / n);
      pos.push(x, y, zc + z);
      uv.push(j / NR, u);
    }
  }
  for (let i = 0; i < NS; i++)
    for (let j = 0; j < NR; j++) {
      const a = i * NR + j;
      const b = i * NR + ((j + 1) % NR);
      const c = a + NR;
      const d = b + NR;
      idx.push(a, c, b, b, c, d);
    }
  // Bouchons (centre de la première et de la dernière section).
  const cap = (i: number, flip: boolean) => {
    let cx = 0;
    let cy = 0;
    for (let j = 0; j < NR; j++) cy += pos[(i * NR + j) * 3 + 1] / NR;
    const k = pos.length / 3;
    pos.push(cx, cy, pos[i * NR * 3 + 2]);
    uv.push(0.5, i ? 1 : 0);
    for (let j = 0; j < NR; j++) {
      const a = i * NR + j;
      const b = i * NR + ((j + 1) % NR);
      if (flip) idx.push(k, b, a);
      else idx.push(k, a, b);
    }
    cx = 0;
  };
  cap(0, false);
  cap(NS, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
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
  helmet: HelmetId;
  helmetColor: string;
  helmetPattern?: string;
  /** Coupe de la tenue (0.8.30) ; absente = course. */
  kitCut?: string;
  helmetColor2?: string;
  jerseyPattern?: string;
  jersey2?: string;
  bib?: string;
  skin?: string;
  hair?: string;
  glasses?: boolean;
  glassesModel?: 'ecran' | 'cerclees' | 'masque';
  lensColor?: string;
  /** Accessoires (0.8.31) ; absents = gants noirs mitaines, chaussettes blanches, chaussures blanches. */
  gloveColor?: string;
  gloveStyle?: string;
  sockColor?: string;
  sockHeight?: string;
  shoeColor?: string;
  shoeAccent?: string;
  gloveAccent?: string;
  /** Cadre (0.20.0) ; absent = Polyvalent. */
  frame?: string;
}

/** Apparence choisie dans « Mon cycliste ». */
export function profileLook(): RiderLook {
  return { jersey: profile.jerseyColor, helmet: profile.helmet, helmetColor: profile.helmetColor, helmetPattern: profile.helmetPattern, helmetColor2: profile.helmetColor2, jerseyPattern: profile.jerseyPattern, jersey2: profile.jerseyColor2, bib: profile.bibColor, skin: profile.skin, hair: profile.hair, glasses: profile.glasses, glassesModel: profile.glassesModel, lensColor: profile.lensColor, kitCut: profile.kitCut, gloveColor: profile.gloveColor, gloveStyle: profile.gloveStyle, sockColor: profile.sockColor, sockHeight: profile.sockHeight, shoeColor: profile.shoeColor, shoeAccent: profile.shoeAccent, gloveAccent: profile.gloveAccent };
}

/** Distances de la caméra des niveaux de détail des autres cyclistes (`Rider.setDetail`). */
export const LOD_MID = 16;
export const LOD_FAR = 45;

/**
 * Pièce rigide sans ombre portée (0.22.0) : moins de 25 cm et de 3 000 triangles (moyeux, pédalier,
 * pédales, cales, plaque, branches) ou pièce fine (rayons, moins de 250 triangles). La carte d'ombre
 * de la qualité haute fait ≈ 4 cm par pixel : leur ombre ne s'y voit pas, et chacune coûtait un appel
 * de dessin. Corps (maillage à os), chaussures et casque (plus de 3 000 triangles) gardés.
 */
function noShadowPart(m: THREE.Mesh): boolean {
  if ((m as THREE.SkinnedMesh).isSkinnedMesh || m.userData.keepShadow) return false;
  if (m.userData.noShadow) return true;
  const g = m.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  const r = (g.boundingSphere?.radius ?? 1) * Math.max(m.scale.x, m.scale.y, m.scale.z);
  const tri = (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
  return (r < 0.25 && tri < 3000) || tri < 250;
}

/**
 * 0.22.23 : géométries fusionnées des autres cyclistes (cadre, manchons, poste de pilotage, rayons),
 * communes à ceux qui ont le même cadre ou la même roue : chacun envoyait sa copie au GPU (≈ 0,9 Mo
 * par cycliste). Le vélo de l'utilisateur reste construit à part (selle, prolongateurs, essais).
 */
const SHARED = new Map<string, THREE.BufferGeometry>();
function sharedGeo(key: string | null, parts: THREE.BufferGeometry[], prep?: (g: THREE.BufferGeometry) => THREE.BufferGeometry): THREE.BufferGeometry {
  const hit = key ? SHARED.get(key) : undefined;
  if (hit) {
    for (const g of parts) g.dispose();
    return hit;
  }
  const g = mergeGeometries(prep ? parts.map(prep) : parts)!;
  if (key) SHARED.set(key, g);
  return g;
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
    // 0.8.28 : le vélo part à l'opposé de la jambe qui pousse (10° à 15° selon l'intensité), avec un
    // léger retard sur la manivelle ; il pivote au contact des pneus (origine du groupe, au sol).
    return dancePose(this.angle, this.danceI, smooth01(this.stand)).roll * this.rockVar;
  }
  /** Intensité de la danseuse (0 à 1), d'après la pente et la cadence, lissée. */
  private danceI = 0.6;
  /** Ampleur du coup de pédale en cours (≈ 0,85 à 1,15), tirée à chaque demi-tour, lissée. */
  private rockVar = 1;
  private rockWant = 1;
  private rockHalf = 0;
  private bottle!: THREE.Mesh;
  /** Pédales (enfants du pédalier), gauche (+x) puis droite. */
  private pedals: THREE.Group[] = [];
  /** Oriente les pédales : semelle à `sole(a)` rad (> 0 = pointe vers le bas) dans le repère du vélo. */
  private placePedals(sole: (a: number) => number): void {
    for (const g of this.pedals) {
      const a = this.angle + (g.userData.side > 0 ? 0 : Math.PI);
      g.rotation.x = sole(a) - this.angle;
    }
  }
  private handBottle!: THREE.Mesh;
  private bottleTop = new THREE.Vector3();
  /** Gestes en cours : cible du regard, minuteries, gorgée. */
  private gest = { yaw: 0, pitch: 0, until: 0, next: 6, drinkAt: 40 + Math.random() * 60, drinkT: -1, t: 0 };
  private avatar: Avatar | null = null;
  private legacy: THREE.Object3D[] = [];
  private wheelAngle = 0;
  /** Prolongateurs sur ce vélo ; position couchée (0–1) ; aspiration donnée par le monde. */
  aerobars = false;
  private mtb = false;
  private barsClip = false;
  private bars!: THREE.Mesh;
  tuck = 0;
  /** Mains en bas du cintre : demandé par la physique (`drops`, donné par World) et état lissé 0–1. */
  drops = false;
  dropT = 0;
  private tucked = false;
  draft = 0;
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
    // Modèle de cadre : autres cyclistes = le leur (`look.frame`, Polyvalent par défaut) ; aperçu de
    // « Mon cycliste » = cadre essayé. 0.20.0 : forme, finition et marque lues dans le catalogue.
    const fSpec = frameOf(look ? (look.frame ?? 'polyvalent') : (own && garagePreview.frame) || rideBike().frame);
    const fl = fSpec.shape;
    const mtb = !!fl.mtb;
    this.mtb = mtb;
    const frameMat = new THREE.MeshPhysicalMaterial({ color: colors.frame, roughness: 0.38, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 });
    // 0.22.24 : vernis presque nul plutôt que nul : un cadre mat ou brut gardait sinon son propre
    // programme (sans vernis) à compiler au chargement.
    if (fl.finish === 'mat') Object.assign(frameMat, { roughness: 0.62, metalness: 0.05, clearcoat: 0.002, clearcoatRoughness: 1 });
    else if (fl.finish === 'satin') Object.assign(frameMat, { roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.35 });
    else if (fl.finish === 'brut') {
      // Titane ou alu brossé, sans peinture : la couleur choisie ne sert qu'aux décors.
      frameMat.color.set(0x9a9ea4);
      Object.assign(frameMat, { roughness: 0.34, metalness: 0.82, clearcoat: 0.002, clearcoatRoughness: 1 });
    }
    const accentMat = new THREE.MeshPhysicalMaterial({ color: colors.frameAccent, roughness: 0.35, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.15 });
    const alu = new THREE.MeshStandardMaterial({ color: 0xaeb3b9, roughness: 0.28, metalness: 0.9 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.4, metalness: 0.7 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.92 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.32, metalness: 0.25 });
    // Tube horizontal plongeant (0.20.0) : le nœud de selle descend le long du tube de selle.
    const seat0 = P(0, 0.79, -0.2);
    const seatAxis = seat0.clone().sub(BB).normalize();
    const seatCluster = seat0.clone().addScaledVector(seatAxis, -(fl.slope ?? 0) / seatAxis.y);
    // Géométrie route classique : douille à 73°, fourche de 37 cm (la roue avant ne touche
    // plus le tube oblique), bases de 40 cm, empattement ≈ 1,0 m.
    const headTop = P(0, 0.84, 0.395);
    const headBottom = P(0, 0.7, 0.437);
    const rearAxle = P(0, WHEEL_R, -0.46);
    const frontAxle = P(0, WHEEL_R, 0.565);
    const R = fl.r;
    const SX = fl.sx;
    // Tube de selle : les haubans s'y attachent plus bas sur les cadres aéro.
    const seatDir = seatCluster.clone().sub(BB).normalize();
    const stayTop = seatCluster.clone().addScaledVector(seatDir, -fl.drop);
    const dtR = 0.03 * Math.max(1, R * 0.95);
    // Cadres aéro (0.8.27) : tubes en aile tronquée, un peu plus profonds que l'ancienne ellipse.
    const ft = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, seg = 10, sx = 1): THREE.BufferGeometry =>
      SX < 1 && sx < 1 ? aeroTube(a, b, 2.2 * r0, 2.2 * r1, 2.3 * r0 * sx, 2.3 * r1 * sx) : tube(a, b, r0, r1, seg, sx);
    // 0.8.30 : cadre d'une seule pièce (`frameTube` : bouts arrondis noyés dans le voisin) et
    // décor peint au pixel (`frameDecor`) ; plus de manchons ni de logo superposés.
    const AE = SX < 1;
    // Section : profondeur d (sens de la marche) et largeur w, d'après l'ancien rayon r et sx.
    // Tubes posés (pour les soudures et raccords de 0.20.0) : id, bouts, sections au départ et à l'arrivée.
    const laid: { id: number; a: THREE.Vector3; b: THREE.Vector3; d0: number; d1: number; w0: number; w1: number; ae: boolean }[] = [];
    const fx = (id: number, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sx: number) => {
      const ae = AE && sx < 1;
      const t = ae ? { d0: 2.2 * r0, d1: 2.2 * r1, w0: 2.3 * r0 * sx, w1: 2.3 * r1 * sx } : { d0: 2 * r0, d1: 2 * r1, w0: 2 * r0 * sx, w1: 2 * r1 * sx };
      laid.push({ id, a: a.clone(), b: b.clone(), ...t, ae });
      return frameTube(id, a, b, t.d0, t.d1, t.w0, t.w1, ae);
    };
    const htR = 0.026 * Math.max(R * 0.9, 0.9);
    const ttR0 = 0.019 * R;
    const ttR1 = 0.021 * R;
    // Tube horizontal affleurant le haut de la douille (il dépassait au-dessus sur les cadres aéro).
    const ttDepth1 = AE ? 2.2 * ttR1 : 2 * ttR1;
    const ttFront = headTop.clone().add(P(0, Math.min(0, 0.018 - ttDepth1 / 2), -0.004));
    const htA = headBottom.clone().add(P(0, -0.02, 0.005));
    const htB = headTop.clone().add(P(0, 0.02, -0.005));
    const frameParts: THREE.BufferGeometry[] = [
      fx(TUBE.tt, seatCluster.clone().add(P(0, -0.005, 0.004)), ttFront, ttR0, ttR1, SX),
      fx(TUBE.dt, BB, headBottom.clone().add(P(0, 0.01, -0.006)), dtR, dtR * 0.87, SX * 0.9),
      fx(TUBE.st, BB, seatCluster.clone().addScaledVector(seatDir, 0.012), 0.024 * Math.max(R, 0.85), 0.019 * R, SX),
      fx(TUBE.ht, htA, htB, htR, htR * 0.885, AE ? 0.62 : 1),
      // Boîtier de pédalier : cylindre transversal arrondi.
      frameTube(TUBE.bb, BB.clone().add(P(0.042, 0, 0)), BB.clone().add(P(-0.042, 0, 0)), 0.064 * Math.max(R * 0.7, 0.9), 0.064 * Math.max(R * 0.7, 0.9), 0.064 * Math.max(R * 0.7, 0.9), 0.064 * Math.max(R * 0.7, 0.9), false),
    ];
    if (fl.stem) frameParts.push(fx(TUBE.stem, headTop.clone().add(P(0, 0.012, 0)), P(0, 0.855, 0.48), 0.021, 0.018, 0.62));
    // Chrono : carénage devant la douille (nez profond qui descend sur la fourche).
    if (fl.tt) frameParts.push(frameTube(TUBE.nose, headBottom.clone().add(P(0, -0.06, 0.03)), headTop.clone().add(P(0, 0.012, 0.012)), 0.1, 0.085, 0.044, 0.04, true));
    const forkR = AE ? 1.3 : R < 1 ? 0.85 : 1;
    // Tête de fourche : barre transversale sous la douille, où les fourreaux se rejoignent.
    const crownC = headBottom.clone().add(P(0, -0.012, 0.004));
    const crownD = AE ? 0.075 : 0.05;
    frameParts.push(frameTube(TUBE.crown, crownC.clone().add(P(0.05, 0, 0)), crownC.clone().add(P(-0.05, 0, 0)), crownD, crownD, 0.034, 0.034, AE));
    for (const s of [-1, 1]) {
      frameParts.push(frameTube(TUBE.cs, BB.clone().add(P(0.03 * s, -0.004, 0)), rearAxle.clone().add(P(0.062 * s, 0, 0)), 0.03 * Math.min(R, 1.15), 0.018, 0.026 * Math.min(R, 1.15), 0.017, false));
      frameParts.push(fx(TUBE.ss, stayTop.clone().add(P(0.016 * s, -0.025, -0.004)), rearAxle.clone().add(P(0.062 * s, 0.01, 0)), 0.01 * Math.min(R, 1), 0.008, AE ? 0.7 : 1));
      if (!mtb) frameParts.push(fx(TUBE.fork, crownC.clone().add(P(0.045 * s, -0.004, 0)), frontAxle.clone().add(P(0.052 * s, 0, 0.01)), 0.017 * forkR, 0.009 * forkR, AE ? 0.6 : 1));
    }
    // Soudures alu (cordons lisses aux jonctions) ou raccords d'acier brasés (manchons chromés), 0.20.0.
    const lugParts: THREE.BufferGeometry[] = [];
    if (fl.welds || fl.lugs) {
      for (const t of laid) {
        const ends: ('a' | 'b')[] = t.id === TUBE.tt || t.id === TUBE.dt || t.id === TUBE.st ? ['a', 'b'] : t.id === TUBE.ss || t.id === TUBE.cs ? ['a'] : [];
        const dir = t.b.clone().sub(t.a).normalize();
        for (const e of ends) {
          const sg = e === 'a' ? 1 : -1;
          const end = e === 'a' ? t.a : t.b;
          const d = e === 'a' ? t.d0 : t.d1, w = e === 'a' ? t.w0 : t.w1;
          if (fl.lugs) {
            const c0 = end.clone().addScaledVector(dir, sg * 0.012), c1 = end.clone().addScaledVector(dir, sg * 0.05);
            lugParts.push(frameTube(t.id, c0, c1, d * 1.22, d * 1.12, w * 1.22, w * 1.12, t.ae));
          } else {
            const c = end.clone().addScaledVector(dir, sg * 0.016);
            frameParts.push(frameTube(t.id, c.clone().addScaledVector(dir, -0.005), c.clone().addScaledVector(dir, 0.005), d * 1.09, d * 1.09, w * 1.09, w * 1.09, t.ae));
          }
        }
      }
    }
    const frame = new THREE.Mesh(sharedGeo(look ? 'cadre:' + fSpec.id : null, frameParts), frameMat);
    if (lugParts.length) {
      const lm = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.16, metalness: 1 });
      frame.add(new THREE.Mesh(sharedGeo(look ? 'manchons:' + fSpec.id : null, lugParts), lm));
    }
    // Logo lisible (0.20.0) : blanc sur cadre sombre ; sur cadre clair, couleur de rappel si elle est foncée, sinon presque noir.
    const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const acc = new THREE.Color(colors.frameAccent);
    const logoCol = lum(frameMat.color) > 0.32 ? (lum(acc) < 0.12 ? acc.clone() : new THREE.Color(0.02, 0.02, 0.025)) : new THREE.Color(0.96, 0.96, 0.96);
    frameDecor(frameMat, acc, fl.decor, textTexture(brandOf(fSpec.brand).name, '#ffffff'), logoCol);
    // Fourche, potence, tige de selle, selle.
    const seatTop = P(0, 0.925, -0.265);
    const cockpitParts: THREE.BufferGeometry[] = [
      fl.stem ? ft(seatCluster.clone().add(P(0, -0.01, 0)), seatTop, 0.0175, 0.0175, 10, 0.55) : tube(seatCluster.clone().add(P(0, -0.01, 0)), seatTop, 0.0145, 0.0145, 10, 1.2),
    ];
    if (!fl.stem) cockpitParts.push(tube(headTop.clone().add(P(0, 0.015, 0)), P(0, 0.86, 0.48), 0.017, 0.016));
    // Prolongateurs : intégrés au Chrono, ou à pinces sur le cintre de n'importe quel cadre
    // (accessoire 0.8.31, seulement pour le vélo de l'utilisateur).
    const clip = !look && !fl.tt && ((own && garagePreview.aerobars !== null) ? garagePreview.aerobars : !!rideBike().aerobars);
    this.aerobars = !look && (fl.tt || clip);
    // Pièces construites sous les coudes et les mains du cycliste une fois son corps chargé
    // (`attachAvatar`) ; d'ici là, position type.
    this.barsClip = clip;
    // 0.22.20 : géométrie vide mais avec position et normale : sans elles, le matériau carbone
    // recevait un second programme (ombrage plat, sans normales) compilé au chargement pour rien.
    const none = new THREE.BufferGeometry();
    none.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    none.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
    this.bars = new THREE.Mesh(none, carbon);
    this.bars.visible = this.aerobars;
    if (this.aerobars) this.bars.geometry = aerobarGeometry(P(0.075, 0.93, 0.47), P(0.068, 0.975, 0.72), clip);
    // Selle (0.8.22) : coque galbée par sections, bec étroit vers l'avant, arrière large et un peu
    // relevé, rembourrage arrondi ; rails dessous jusqu'au chariot de la tige. L'ancienne plaque
    // extrudée était à l'envers (bec vers l'arrière).
    // 0.8.25 : selle reculée de 6 cm (demandé) : le chariot de la tige tombe au milieu des rails.
    // 0.20.0 : forme selon la selle montée (vélo de l'utilisateur), couleur du profil (maillage à part).
    const saddleId = look ? 'confort' : gearOf('saddle', progress().gear?.saddle).id;
    const saddleCol = look ? null : profile.saddleColor;
    const saddle = saddleGeometry(-0.25, 0.958, SADDLE_SHAPES[saddleId] ?? SADDLE_SHAPES.confort);
    cockpitParts.push(tube(P(0, 0.925, -0.265), P(0, 0.935, -0.265), 0.02, 0.02, 10));
    for (const s of [-1, 1]) cockpitParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([P(0.012 * s, 0.948, -0.14), P(0.02 * s, 0.936, -0.18), P(0.022 * s, 0.934, -0.32), P(0.03 * s, 0.944, -0.36), P(0.04 * s, 0.952, -0.37)]), 12, 0.0035, 5));
    if (!saddleCol) cockpitParts.push(saddle);
    // Cadres aéro : cintre plat intégré (aile entre les cocottes) ; chrono : repose-bras en aile.
    if (fl.stem) cockpitParts.push(aeroTube(P(-0.19, 0.852, 0.49), P(0.19, 0.852, 0.49), fl.tt ? 0.06 : 0.048, fl.tt ? 0.06 : 0.048, 0.016, 0.016, 24));
    // Cintre en courbe : centre → cocotte → courbe vers le bas et l'arrière.
    if (mtb) {
      // Potence courte et cintre plat relevé, poignées et leviers ; fourche suspendue.
      cockpitParts.push(tube(headTop.clone().add(P(0, 0.015, 0)), P(0, 0.925, 0.43), 0.019, 0.018));
      for (const s of [-1, 1]) {
        cockpitParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([P(0, 0.925, 0.43), P(0.1 * s, 0.93, 0.432), P(0.2 * s, 0.948, 0.425), P(0.37 * s, 0.95, 0.41)]), 16, 0.012, 8));
        cockpitParts.push(tube(P(0.27 * s, 0.949, 0.418), P(0.375 * s, 0.95, 0.41), 0.019, 0.019, 10));
        cockpitParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([P(0.25 * s, 0.945, 0.43), P(0.27 * s, 0.93, 0.475), P(0.34 * s, 0.928, 0.47)]), 10, 0.006, 6));
        const top = headBottom.clone().add(P(0.055 * s, -0.016, 0.004));
        const axle = frontAxle.clone().add(P(0.066 * s, 0, 0.012));
        const mid = top.clone().lerp(axle, 0.45);
        cockpitParts.push(tube(mid, axle, 0.027, 0.024, 10));
        const stanchion = new THREE.Mesh(tube(top, mid, 0.017, 0.017, 10), alu);
        stanchion.castShadow = true;
        this.group.add(stanchion);
      }
      cockpitParts.push(new THREE.TorusGeometry(0.062, 0.012, 6, 16, Math.PI).translate(0, frontAxle.y + 0.19, frontAxle.z - 0.05));
    } else for (const s of [-1, 1]) {
      const path = new THREE.CatmullRomCurve3([P(0, 0.85, 0.48), P(0.13 * s, 0.85, 0.48), P(0.205 * s, 0.85, 0.5), P(0.215 * s, 0.85, 0.56), P(0.215 * s, 0.8, 0.6), P(0.215 * s, 0.735, 0.575), P(0.215 * s, 0.721, 0.51), P(0.216 * s, 0.717, 0.44)]);
      // 0.9.6 : partie basse prolongée jusqu'à z 0,44 (≈ 13 cm de « bas du cintre » où tenir les mains).
      cockpitParts.push(new THREE.TubeGeometry(path, 28, 0.0125, 8));
      // Cocottes (poignées de frein).
      // Cocotte (0.9.4, photos de l'utilisateur) : profil latéral extrudé et arrondi, appui sur le
      // cintre, creux pour la paume, corne relevée à l'avant, nez qui descend vers le levier.
      cockpitParts.push(hoodGeometry(0.212 * s));
      // Levier de frein : lame courbe qui part du nez de la cocotte et descend devant le cintre.
      cockpitParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([P(0.212 * s, 0.872, 0.622), P(0.212 * s, 0.83, 0.636), P(0.213 * s, 0.785, 0.637), P(0.214 * s, 0.752, 0.626)]), 12, 0.0065, 6));
    }
    const cockpit = new THREE.Mesh(sharedGeo(look && !saddleCol ? 'poste:' + fSpec.id : null, cockpitParts, (g) => (g.index ? g.toNonIndexed() : g)), carbon);
    if (saddleCol) {
      const sc = new THREE.Color(saddleCol);
      const leather = saddleId === 'cuir';
      const sm = new THREE.Mesh(saddle, new THREE.MeshStandardMaterial({ color: sc, roughness: leather ? 0.5 : 0.62, metalness: 0 }));
      sm.castShadow = true;
      cockpit.add(sm);
    }
    // Bidon et porte-bidon.
    const bump = (dtR - 0.03) * 1.1;
    const bottleBase = BB.clone().lerp(headBottom, 0.28).add(P(0, 0.035 + bump, -0.01));
    const bottleTop = BB.clone().lerp(headBottom, 0.7).add(P(0, 0.045 + bump, -0.02));
    this.bottleTop.copy(bottleTop);
    const bottle = new THREE.Mesh(
      mergeGeometries([limb(bottleBase.distanceTo(bottleTop), [[0, 0.034], [0.85, 0.035], [0.93, 0.02], [1, 0.012]], 14).applyMatrix4(new THREE.Matrix4().compose(bottleBase, new THREE.Quaternion().setFromUnitVectors(UP, bottleTop.clone().sub(bottleBase).normalize()), P(1, 1, 1)))])!,
      new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.45 }),
    );

    // Roues : jante (hauteur selon les roues montées, 0.8.8), pneu, rayons ou disque, moyeu.
    // Autres cyclistes : jantes de 45 mm ; aperçu de « Mon cycliste » : roues essayées.
    const picked = wheelOf(look ? 'carbone45' : (own && garagePreview.wheels) || progress().wheels);
    const wheelSpec = mtb ? { ...picked, id: 'vtt', depth: 0.028, disc: false, neon: false } : picked;
    const rin = 0.334 - wheelSpec.depth;
    const rimProfile = [P(rin, -0.0105, 0), P((rin + 0.334) / 2, -0.0125, 0), P(0.334, -0.011, 0), P(0.334, 0.011, 0), P((rin + 0.334) / 2, 0.0125, 0), P(rin, 0.0105, 0)].map((v) => new THREE.Vector2(v.x, v.y));
    const rimDecal = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.4, metalness: 0.1 });
    // Couleur fluo : accent du vélo poussé en saturation et en lumière, sans éclairage ni tonalité.
    const neonCol = new THREE.Color(colors.frameAccent);
    {
      const hsl = { h: 0, s: 0, l: 0 };
      neonCol.getHSL(hsl);
      neonCol.setHSL(hsl.h, 1, Math.min(0.6, Math.max(0.52, hsl.l)));
    }
    const neonMat = new THREE.MeshBasicMaterial({ color: neonCol.clone().multiplyScalar(2.2), toneMapped: false, side: THREE.DoubleSide });
    const neonHalo = new THREE.MeshBasicMaterial({ color: neonCol, transparent: true, opacity: 0.5, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const tanWall = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    // 0.22.3 : pièces de révolution (jante, pneu, roue pleine, décor) hors des groupes qui tournent :
    // leur rotation ne change rien à l'image. Elles sont réunies par matériau pour les deux roues
    // (3 appels de dessin et 2 d'ombre de moins par cycliste) ; rayons et moyeu tournent seuls.
    const still = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; front: boolean[] }>();
    let stillFront = false;
    const keep = (g: THREE.BufferGeometry, m: THREE.Material) => {
      if (!still.has(m)) still.set(m, { geos: [], front: [] });
      const e = still.get(m)!;
      e.geos.push(g);
      e.front.push(stillFront);
    };
    const makeWheel = (g: THREE.Group, withCassette: boolean) => {
      stillFront = !withCassette;
      const rim = new THREE.Mesh(new THREE.LatheGeometry([...rimProfile, rimProfile[0]], 48).rotateZ(Math.PI / 2), carbon);
      // Pneus larges (0.21.0) : Terre 35 et pneus de 32 mm et plus, un peu plus épais, flancs beiges.
      const tSpec = look ? null : tireOf((own && garagePreview.tires) || rideBike().tires);
      const wide = mtb ? 0.028 : tSpec?.id === 'gravel' ? 0.0185 : 0.0135;
      const tg = new THREE.TorusGeometry(WHEEL_R - 0.0125 - (wide - 0.0135), wide, 10, 56).rotateY(Math.PI / 2);
      if (wide > 0.014) {
        // Bande de roulement noire, flancs beiges.
        const ps = tg.attributes.position, ns = tg.attributes.normal;
        const col = new Float32Array(ps.count * 3);
        for (let k = 0; k < ps.count; k++) {
          const ry = ps.getY(k), rz = ps.getZ(k), L = Math.hypot(ry, rz) || 1;
          const out = (ns.getY(k) * ry + ns.getZ(k) * rz) / L;
          const c = out > 0.55 || mtb ? [0.05, 0.05, 0.05] : [0.55, 0.42, 0.27];
          col.set(c, k * 3);
        }
        tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      const tire = new THREE.Mesh(tg, wide > 0.014 ? tanWall : rubber);
      const spokes: THREE.BufferGeometry[] = [];
      if (withCassette && wheelSpec.disc) {
        // Roue pleine : deux flasques légèrement bombées.
        keep(new THREE.LatheGeometry([new THREE.Vector2(0.001, -0.022), new THREE.Vector2(rin * 0.5, -0.018), new THREE.Vector2(rin + 0.002, -0.0105), new THREE.Vector2(rin + 0.002, 0.0105), new THREE.Vector2(rin * 0.5, 0.018), new THREE.Vector2(0.001, 0.022)], 48).rotateZ(Math.PI / 2), carbon);
      } else {
        const n = wheelSpec.depth > 0.05 ? 18 : 20;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const side = i % 2 ? 0.028 : -0.028;
          spokes.push(tube(P(side, 0, 0), P(0, Math.cos(a) * (rin + 0.002), Math.sin(a) * (rin + 0.002)), 0.0016, 0.0016, 3));
        }
      }
      spokes.push(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 12).rotateZ(Math.PI / 2));
      if (mtb) {
        // Disque de frein et crampons (deux rangées en quinconce).
        spokes.push(new THREE.RingGeometry(0.055, 0.082, 24).rotateY(Math.PI / 2).translate(0.052, 0, 0), new THREE.RingGeometry(0.055, 0.082, 24).rotateY(-Math.PI / 2).translate(0.052, 0, 0));
        const knobs: THREE.BufferGeometry[] = [];
        for (let i = 0; i < 72; i++) knobs.push(new THREE.BoxGeometry(0.02, 0.012, 0.016).translate(i % 2 ? 0.014 : -0.014, WHEEL_R + 0.003, 0).rotateX((i / 72) * Math.PI * 2));
        g.add(new THREE.Mesh(mergeGeometries(knobs)!, rubber));
      }
      if (withCassette) for (let k = 0; k < 7; k++) spokes.push(new THREE.CylinderGeometry(0.05 - k * 0.004, 0.05 - k * 0.004, 0.003, 20).rotateZ(Math.PI / 2).translate(-0.03 - k * 0.0045, 0, 0));
      const sp = new THREE.Mesh(sharedGeo(look ? `rayons:${wheelSpec.id}:${withCassette ? 1 : 0}` : null, spokes), alu);
      keep(rim.geometry, rim.material as THREE.Material);
      keep(tire.geometry, tire.material as THREE.Material);
      g.add(sp);
      // Décor des jantes (0.8.22) : bande claire, ou couleur d'accent au-delà de 80 mm ;
      // anneau sur la roue pleine.
      const disc = withCassette && wheelSpec.disc;
      {
        const d = wheelSpec.depth;
        const deco: THREE.BufferGeometry[] = [];
        for (const s of [-1, 1]) {
          deco.push(new THREE.RingGeometry(rin + d * 0.32, rin + d * 0.62, 48).rotateY((s * Math.PI) / 2).translate(0.0131 * s, 0, 0));
          if (disc) deco.push(new THREE.RingGeometry(rin * 0.6, rin * 0.66, 48).rotateY((s * Math.PI) / 2).translate(0.0168 * s, 0, 0));
        }
        keep(mergeGeometries(deco)!, wheelSpec.neon ? neonMat : d >= 0.08 ? accentMat : rimDecal);
      }
      // Néon (0.8.22) : bande pleine sur la jante, liseré autour du pneu et halo additif.
      if (wheelSpec.neon) {
        const d = wheelSpec.depth;
        const glow: THREE.BufferGeometry[] = [];
        const halo: THREE.BufferGeometry[] = [];
        for (const s of [-1, 1]) {
          glow.push(new THREE.RingGeometry(rin + d * 0.1, rin + d * 0.22, 48).rotateY((s * Math.PI) / 2).translate(0.0121 * s, 0, 0));
          glow.push(new THREE.RingGeometry(WHEEL_R - 0.006, WHEEL_R + 0.0005, 56).rotateY((s * Math.PI) / 2).translate(0.0105 * s, 0, 0));
          halo.push(new THREE.RingGeometry(WHEEL_R - 0.03, WHEEL_R + 0.035, 56, 4).rotateY((s * Math.PI) / 2).translate(0.016 * s, 0, 0));
          halo.push(new THREE.RingGeometry(rin - 0.025, rin + d * 0.45, 48, 4).rotateY((s * Math.PI) / 2).translate(0.016 * s, 0, 0));
        }
        g.add(new THREE.Mesh(mergeGeometries(glow)!, neonMat));
        // Fondu : couleur nulle aux bords des anneaux du halo (mélange additif → rien).
        for (const hg of halo) {
          const ps = hg.getAttribute('position');
          const col = new Float32Array(ps.count * 3);
          let lo = Infinity;
          let hi = 0;
          for (let i = 0; i < ps.count; i++) {
            const r = Math.hypot(ps.getY(i), ps.getZ(i));
            lo = Math.min(lo, r);
            hi = Math.max(hi, r);
          }
          for (let i = 0; i < ps.count; i++) {
            const r = Math.hypot(ps.getY(i), ps.getZ(i));
            const k = 1 - Math.abs((r - (lo + hi) / 2) / ((hi - lo) / 2));
            col.fill(k * k, i * 3, i * 3 + 3);
          }
          hg.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        const h = new THREE.Mesh(mergeGeometries(halo)!, neonHalo);
        h.renderOrder = 4;
        g.add(h);
      }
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
    const wheelsStill: THREE.Mesh[] = [];
    for (const [mat, e] of still) {
      const geos = e.geos.map((g, k) => {
        const at = e.front[k] ? frontAxle : rearAxle;
        return g.clone().translate(at.x, at.y, at.z);
      });
      const merged = mergeGeometries(geos);
      const made = merged ? [new THREE.Mesh(merged, mat)] : geos.map((g) => new THREE.Mesh(g, mat));
      // Décors posés sur la jante (anneaux plats) : sans ombre, comme avant leur réunion.
      for (const w of made) {
        w.userData.noShadow = mat === rimDecal || mat === accentMat || mat === neonMat;
        wheelsStill.push(w);
      }
    }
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
      // Manivelle gauche (+x) vers l'avant à l'angle 0, comme le pied gauche de l'avatar (0.8.22 :
      // elles étaient inversées, chaque pied tournait sur la manivelle d'en face).
      new THREE.BoxGeometry(0.016, 0.03, CRANK + 0.025).translate(0.088, 0, CRANK / 2),
      new THREE.BoxGeometry(0.016, 0.03, CRANK + 0.025).translate(-0.088, 0, -CRANK / 2),
      new THREE.CylinderGeometry(0.013, 0.013, 0.19, 8).rotateZ(Math.PI / 2),
    ];
    this.crank.add(new THREE.Mesh(mergeGeometries(crankParts.map((g) => (g.index ? g.toNonIndexed() : g)))!, darkMetal));
    this.crank.position.copy(BB);
    // Pédales automatiques (0.8.30, il n'y en avait pas) : corps profilé, plaque d'appui, axe ;
    // elles tournent sur l'axe pour suivre la semelle (`placePedals`).
    {
      const body = [
        new THREE.BoxGeometry(0.062, 0.012, 0.08).translate(0, -0.004, 0.006),
        new THREE.CylinderGeometry(0.009, 0.009, 0.062, 10).rotateZ(Math.PI / 2).translate(0, -0.004, 0.046),
        new THREE.CylinderGeometry(0.011, 0.011, 0.07, 10).rotateZ(Math.PI / 2).translate(0, -0.006, -0.03),
      ];
      const plate = new THREE.BoxGeometry(0.05, 0.004, 0.05).translate(0, 0.0035, 0.004);
      const axle = new THREE.CylinderGeometry(0.0055, 0.0055, 0.03, 8).rotateZ(Math.PI / 2);
      // 0.22.0 : une pédale = un seul maillage en couleurs de sommets (3 appels de dessin avant).
      const paint = (g: THREE.BufferGeometry, hex: number) => {
        const c = new THREE.Color(hex);
        const n = g.attributes.position.count;
        const col = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) col.set([c.r, c.g, c.b], k * 3);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.deleteAttribute('uv');
        return g.index ? g.toNonIndexed() : g;
      };
      const pedalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 });
      for (const s of [1, -1]) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(mergeGeometries([
          ...body.map((x) => paint(x.clone(), 0x1a1b1e)),
          paint(plate.clone(), 0xb8bcc2),
          paint(axle.clone().translate(-0.032 * s, 0, 0), 0x3a3c40),
        ])!, pedalMat));
        g.position.set(0.128 * s, 0, CRANK * s);
        g.userData.side = s;
        g.traverse((o) => { o.castShadow = true; });
        this.crank.add(g);
        this.pedals.push(g);
      }
    }
    this.bottle = bottle;
    this.handBottle = new THREE.Mesh(
      limb(0.2, [[0, 0.034], [0.85, 0.035], [0.93, 0.02], [1, 0.012]], 14),
      bottle.material as THREE.Material,
    );
    this.handBottle.visible = false;
    this.group.add(this.handBottle);
    this.group.add(frame, cockpit, this.bars, bottle, this.rear, this.front, ...wheelsStill, drivetrain, this.crank);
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
      unit.position.set(0, mtb ? 0.952 : 0.882, mtb ? 0.45 : 0.555);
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
    // 0.13.5 : le corps simplifié ne sert que si le vrai corps ne se charge pas (sinon on voyait
    // l'ancien cycliste « tout carré », puis le nouveau par-dessus).
    for (const o of this.legacy) o.visible = false;
    this.update(0, 0, 0);
    // Corps réaliste (MakeHuman) : remplace le corps simplifié dès qu'il est chargé.
    loadAvatarData()
      .then((data) => {
        // Autre cycliste : couleurs propres, donc géométrie copiée (le maillot est peint dans les sommets).
        if (this.look || this.own) {
          // 0.22.10 : seules les couleurs changent d'un cycliste à l'autre (positions, normales,
          // os et index partagés) ; `clone()` recopiait 1,9 Mo par cycliste.
          const src = data.geometry;
          const geometry = new THREE.BufferGeometry();
          for (const [k, at] of Object.entries(src.attributes)) geometry.setAttribute(k, k === 'color' ? (at as THREE.BufferAttribute).clone() : at);
          geometry.setIndex(src.index);
          for (const gr of src.groups) geometry.addGroup(gr.start, gr.count, gr.materialIndex);
          if (src.boundingSphere) geometry.boundingSphere = src.boundingSphere.clone();
          if (src.boundingBox) geometry.boundingBox = src.boundingBox.clone();
          geometry.userData = { ...src.userData };
          data = { header: data.header, geometry };
        }
        this.attachAvatar(data, colors, helmetGeo, shiny, glasses.material as THREE.Material);
      })
      .catch((e) => {
        console.warn('avatar indisponible', e);
        for (const o of this.legacy) o.visible = true;
      });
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
    const av = new Avatar(data, mat, { hip: HIP, hood: this.mtb ? P(0.3, 0.94, 0.45) : P(0.212, 0.9, 0.57), bb: BB, crank: CRANK, pedalX: 0.118, bottle: this.bottleTop.clone() });
    const hs = av.headSize;
    const look = this.look ?? profileLook();
    if (this.aerobars) {
      const ap = av.aeroPoints();
      this.bars.geometry.dispose();
      this.bars.geometry = aerobarGeometry(ap.elbow, ap.wrist, this.barsClip);
    }
    av.setJersey(look.jersey, look.jerseyPattern, look.jersey2);
    if (this.jerseyOverride) av.setJersey(this.jerseyOverride.color, this.jerseyOverride.pattern, this.jerseyOverride.color2);
    if (look.bib) av.setBib(look.bib);
    // Combinaison : cuissard de la couleur du maillot (une seule pièce).
    av.setCut(look.kitCut);
    if (look.kitCut === 'combi') av.setBib(this.jerseyOverride?.color ?? look.jersey);
    // Casque essayé dans « Mon cycliste » (0.8.55), sinon celui du profil.
    const helmetId = (!this.look && this.own && garagePreview.helmet) || look.helmet;
    const shape = helmetShape(helmetId);
    if (shape) {
      const hm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05, side: THREE.DoubleSide, alphaTest: shape.earHole ? 0.5 : 0 });
      // 0.22.25 : découpe seulement avec le trou d'oreille (un programme d'ombre de moins sinon).
      av.headGroup.add(av.helmet(shape, look.helmetColor, hm, look.lensColor ?? '#2a3a55', look.helmetPattern, look.helmetColor2));
    }
    void helmetGeo;
    void hs;
    av.setSkin(look.skin ?? '#8f5b3f');
    av.setGloves(look.gloveColor ?? '#141414', look.gloveStyle ?? 'mitaines', look.skin ?? '#8f5b3f', look.gloveAccent);
    av.setSocks(look.sockColor ?? '#f2f2f2', look.sockHeight ?? 'moyennes');
    av.hair(look.hair);
    // Yeux, puis lunettes enveloppantes ajustées au visage.
    av.headGroup.add(av.eyeballs());
    // Verres teintés et brillants (reflet du ciel), monture sombre en haut.
    const lensMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, envMapIntensity: 2.2, iridescence: 0.6 });
    // Sous la visière du casque CLM, pas de lunettes.
    if (look.glasses !== false && helmetAllowsGlasses(helmetId)) av.headGroup.add(av.glasses(lensMat, look.glassesModel ?? 'ecran', look.lensColor ?? '#4a6f96'));
    // Avatar reconstruit pendant la vue guidon (maillot, casque changés) : tête de nouveau masquée.
    if (this.firstPerson) av.hideHead(true);
    void glassMat;
    // Chaussures : coque blanche, semelle noire, à la taille du pied.
    const lo = av.footMin;
    const hi = av.footMax;
    const len = hi.z - lo.z + 0.02;
    const w = hi.x - lo.x + 0.006;
    const sole = lo.y - 0.006;
    const z0 = lo.z - 0.012;
    const shoeStyle = this.look ? 'scratch' : gearOf('shoes', progress().gear?.shoes).style ?? 'scratch';
    const shoeGeo = shoeGeometry(len + 0.025, w + 0.008, sole, hi.y - sole, z0 - 0.004, look.shoeColor ?? '#f4f4f2', look.shoeAccent ?? '#2a2f36', shoeStyle);
    const cx = (lo.x + hi.x) / 2;
    av.feet.forEach((g, k) => {
      const shoe = new THREE.Mesh(shoeGeo, shiny);
      shoe.position.x = k === 0 ? cx : -cx;
      shoe.castShadow = true;
      shoe.userData.keepShadow = true;
      g.add(shoe);
    });
    void colors;
    for (const o of this.legacy) o.visible = false;
    this.group.add(av.mesh);
    this.avatar = av;
    av.pose(this.angle);
    // 0.22.0 : petites pièces sans ombre portée (`noShadowPart`).
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.castShadow && noShadowPart(m)) m.castShadow = false;
    });
    this.lodParts = null;
  }

  /**
   * Gestes au hasard pour ne pas rester figé : coups d'œil à gauche / à droite, tête qui
   * se lève ou se baisse, et de temps en temps une gorgée au bidon (pas en sprint).
   */
  /** Le coach vient de dire de boire (0.13.6) : gorgée dans les secondes qui suivent. */
  drinkSoon(): void {
    const g = this.gest;
    if (g.drinkT < 0) g.drinkAt = Math.min(g.drinkAt, g.t + 1.5);
  }

  /** Regard imposé (0.18.5) : lacet de la tête vers un cycliste voisin, null = gestes habituels. */
  private glanceYaw: number | null = null;
  glance(yaw: number | null): void {
    this.glanceYaw = yaw;
  }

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
    } else if (g.t > g.drinkAt && cadence < 105 && this.dropT === 0) {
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
    // Un voisin à hauteur : on le regarde (sauf en buvant), tête un peu relevée.
    const look = this.glanceYaw !== null && act.drink === 0;
    const k2 = 1 - Math.exp(-dt * 2.5);
    act.yaw += ((look ? this.glanceYaw! : g.yaw) - act.yaw) * (look ? k2 : k);
    act.pitch += ((look ? -0.06 : wantPitch) - act.pitch) * k;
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
    // Dans le poing (0.9.5) : axe du bidon = axe auriculaire → index de la main droite, prise au
    // tiers bas, goulot côté pouce (l'avatar tourne la main vers la bouche pendant la gorgée).
    const dir = av.handAxis.clone().normalize();
    this.handBottle.quaternion.setFromUnitVectors(UP, dir);
    this.handBottle.position.copy(av.handGrip).addScaledVector(dir, -0.075);
  }

  /**
   * Aperçu de « Mon cycliste » (0.8.22) : debout à côté du vélo qu'il tient par la cocotte ; il
   * regarde autour de lui et inspecte le vélo (roue avant, roue arrière, cadre).
   */
  beside = false;
  private gaze = { t: 0, i: 0, until: 2.5, yaw: 0, pitch: 0, twist: 0 };
  private static LOOKS: [number, number, number, number][] = [
    // lacet (> 0 : vers sa gauche, l'arrière du vélo), tangage (> 0 : tête baissée), rotation du buste, durée (s)
    [0, 0, 0, 3],
    [-0.9, 0.5, -0.3, 2.4],
    [-0.5, 0.25, -0.15, 1.6],
    [1.05, 0.4, 0.3, 2.6],
    [0.6, 0.55, 0.15, 2],
    [0.15, -0.05, 0, 2.6],
    [-0.4, 0.05, 0, 2],
    [0, 0.1, 0, 2.5],
  ];
  private updateBeside(dt: number): void {
    const L = this.gaze;
    L.t += dt;
    if (L.t > L.until) {
      L.i = (L.i + 1) % Rider.LOOKS.length;
      L.until = L.t + Rider.LOOKS[L.i][3] * (0.85 + Math.random() * 0.3);
    }
    const [y, p, tw] = Rider.LOOKS[L.i];
    // Mouvement de tête rapide puis lent (ressort amorti simplifié).
    const k = Math.min(1, dt * 3.2);
    L.yaw += (y - L.yaw) * k;
    L.pitch += (p - L.pitch) * k;
    L.twist += (tw - L.twist) * Math.min(1, dt * 1.6);
    this.angle = 0.35;
    this.crank.rotation.x = this.angle;
    this.placePedals(() => 0);
    for (const b of this.blurs) b.visible = false;
    const av = this.avatar!;
    av.act.yaw = L.yaw + Math.sin(L.t * 0.9) * 0.03;
    av.act.pitch = L.pitch;
    av.poseBeside(L.t, L.twist);
    this.handBottle.visible = false;
  }

  /** Niveau de détail (0.18.4) : 0 tout, 1 (≥ `LOD_MID` m) pièces de moins de 500 triangles retirées,
   *  ombre des grandes pièces seulement, 2 (≥ `LOD_FAR` m) pièces de plus de 1 000 triangles (corps,
   *  cadre, jantes, casque), ombre du corps seulement. Les pièces sont mises sur le calque 1 (ni la caméra ni l'ombre ne le dessinent),
   *  ce qui ne touche pas à `visible`, déjà réglé par le pédalage, la gorgée et les prolongateurs. */
  private lod = 0;
  private lodParts: { o: THREE.Mesh; tri: number; shadow: boolean }[] | null = null;
  private lodScan = 0;
  setDetail(distance: number): void {
    const want = distance >= LOD_FAR ? 2 : distance >= LOD_MID ? 1 : 0;
    if (want === this.lod && (want === 0 || ++this.lodScan % 240 !== 0)) return;
    if (!this.lodParts || want !== this.lod) {
      // Liste refaite à chaque changement de niveau (le corps réaliste peut arriver plus tard).
      const parts: { o: THREE.Mesh; tri: number; shadow: boolean }[] = [];
      this.group.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const m = o as THREE.Mesh;
        const g = m.geometry;
        const tri = (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
        const old = this.lodParts?.find((q) => q.o === m);
        // Petites pièces sans ombre portée (`noShadowPart`, 0.22.0).
        parts.push({ o: m, tri, shadow: old ? old.shadow : m.castShadow && !noShadowPart(m) });
      });
      this.lodParts = parts;
    }
    for (const q of this.lodParts) {
      const keep = want === 0 || q.tri >= (want === 1 ? 500 : 1000);
      if (keep) q.o.layers.enable(0);
      else q.o.layers.disable(0);
      q.o.castShadow = q.shadow && (want === 0 || q.tri >= (want === 1 ? 2500 : 20000));
    }
    this.lod = want;
  }

  /** Avance le pédalage (cadence en tr/min) et les roues (vitesse en km/h). */
  update(dt: number, cadenceRpm: number, speedKmh: number): void {
    if (this.beside && this.avatar) {
      this.updateBeside(dt);
      return;
    }
    // Cadence lissée (≈ 1 s) : les mesures arrivent par à-coups, le pédalage reste régulier.
    this.cad += (cadenceRpm - this.cad) * Math.min(1, dt * 1.2);
    if (cadenceRpm < 3 && this.cad < 15) this.cad = Math.max(0, this.cad - dt * 30);
    this.angle = (this.angle + (this.cad / 60) * Math.PI * 2 * dt) % (Math.PI * 2);
    const half = Math.floor(this.angle / Math.PI);
    if (half !== this.rockHalf) {
      this.rockHalf = half;
      this.rockWant = 0.9 + Math.random() * 0.2;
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
      const a = this.angle + (leg.side > 0 ? 0 : Math.PI);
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
      // 0.8.28 : lever et rassoir en ≈ 0,5 s (lissés par smooth01).
      this.stand += Math.sign(want - this.stand) * Math.min(Math.abs(want - this.stand), dt * 2);
      this.danceI += (danceIntensity(this.grade, this.cad) - this.danceI) * Math.min(1, dt * 0.5);
    }
    // Position couchée sur les prolongateurs (0.8.31) : même règle que la physique (motion.ts).
    this.tucked = this.aerobars && this.stand === 0 && this.stop === 0 && tuckNext(this.tucked, this.grade, speedKmh, this.draft);
    this.tuck += Math.sign(+this.tucked - this.tuck) * Math.min(Math.abs(+this.tucked - this.tuck), dt * 1.2);
    // Bas du cintre (0.9.6) : pas couché, pas en danseuse, pas pendant une gorgée ; ≈ 0,6 s pour descendre.
    const dropWant = this.drops && !this.tucked && this.tuck === 0 && this.stand === 0 && this.stop === 0 && !(this.avatar && this.avatar.act.drink > 0) ? 1 : 0;
    this.dropT += Math.sign(dropWant - this.dropT) * Math.min(Math.abs(dropWant - this.dropT), dt * 1.7);
    this.placePedals(this.avatar ? ankling : (a) => -0.25 + Math.sin(a + 0.6) * 0.18);
    if (this.avatar) {
      this.avatar.act.aero = this.tuck;
      this.avatar.act.drops = this.dropT;
      // Vue cockpit (0.13.3) : mains sur le plat du cintre, poings fermés (demandé « comme sur un VTT »).
      this.avatar.act.tops = this.firstPerson ? 1 : 0;
      this.avatar.act.stand = this.stand;
      this.avatar.act.rock = this.rock;
      this.avatar.act.dance = this.danceI;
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
 * Prolongateurs (0.8.32) : repose-coudes sous les coudes du cycliste couché, barres sous les
 * avant-bras jusqu'au bout des mains (pointe relevée), montants jusqu'au cintre (y 0,85 ; z 0,48).
 * `elbow`, `wrist` : articulations gauches (repère du vélo) ; clip : pinces sur un cintre rond.
 */
function aerobarGeometry(elbow: THREE.Vector3, wrist: THREE.Vector3, clip: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const fore = wrist.clone().sub(elbow).normalize();
  for (const s of [-1, 1]) {
    const X = (v: THREE.Vector3) => new THREE.Vector3(v.x * s, v.y, v.z);
    // Repose-coude : coque sous le coude (avant-bras ≈ 4,5 cm de rayon), coussin dessus.
    const padTop = elbow.y - 0.038;
    const padC = new THREE.Vector3(elbow.x, padTop - 0.008, elbow.z + 0.02);
    parts.push(new THREE.BoxGeometry(0.075, 0.016, 0.12).translate(padC.x * s, padC.y, padC.z));
    parts.push(new THREE.BoxGeometry(0.068, 0.012, 0.11).translate(padC.x * s, padTop + 0.004, padC.z));
    // Barre : sous l'avant-bras, du repose-coude au bout des doigts, pointe relevée.
    const b0 = new THREE.Vector3(elbow.x - 0.008, padTop - 0.02, elbow.z + 0.04);
    const end = wrist.clone().addScaledVector(fore, 0.1);
    const b1 = new THREE.Vector3(wrist.x - 0.012, end.y - 0.045, end.z);
    const b2 = b1.clone().add(new THREE.Vector3(0, 0.035, 0.03));
    parts.push(tube(X(b0), X(b1), 0.011, 0.011, 10));
    parts.push(tube(X(b1), X(b2), 0.011, 0.011, 10));
    // Montant du repose-coude jusqu'au cintre, et pince.
    const clampP = new THREE.Vector3(elbow.x, 0.85, 0.48);
    parts.push(tube(X(clampP), X(new THREE.Vector3(padC.x, padC.y - 0.008, Math.max(padC.z - 0.03, Math.min(padC.z + 0.03, 0.48)))), 0.012, 0.012, 10));
    if (clip) parts.push(tube(X(clampP.clone().add(new THREE.Vector3(0, 0, -0.018))), X(clampP.clone().add(new THREE.Vector3(0, 0, 0.018))), 0.017, 0.017, 10));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/**
 * Chaussure de vélo par sections (repère du pied : z vers l'avant, y vers le haut) : bout effilé,
 * semelle plate et rigide, tige plus haute au talon, cale sous l'avant-pied.
 */
function shoeGeometry(len: number, width: number, sole: number, height: number, z0: number, main = '#f4f4f2', trim = '#2a2f36', style = 'scratch'): THREE.BufferGeometry {
  // 0.20.0 : modèles. Montante : tige plus haute ; gravel : semelle épaisse et crantée ; couvre : housse lisse.
  if (style === 'montante') height *= 1.28;
  if (style === 'couvre') height *= 1.18;
  const soleH = style === 'gravel' ? 0.016 : 0.009;
  const NS = 22; // sections du talon au bout
  const NR = 18; // points par section
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const white = new THREE.Color(main);
  // Semelle : noire, ou blanc cassé sous une chaussure sombre.
  const black = new THREE.Color(white.getHSL({ h: 0, s: 0, l: 0 }).l < 0.12 ? 0xdedcd6 : 0x141414);
  const accent = new THREE.Color(trim);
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
      const top = sn > 0.55;
      let c = y < sole + soleH && style !== 'couvre' ? black : white;
      if (c === white && top) {
        if (style === 'scratch') { if ((t > 0.36 && t < 0.42) || (t > 0.46 && t < 0.52) || (t > 0.56 && t < 0.62)) c = accent; }
        else if (style === 'molette') { if (t > 0.34 && t < 0.62 && Math.abs(cs) < 0.55) c = accent; }
        else if (style === 'double') { if ((t > 0.3 && t < 0.38) || (t > 0.5 && t < 0.58)) c = accent; }
        else if (style === 'lacets' || style === 'cuir') { if (t > 0.38 && t < 0.66 && Math.abs(cs) < 0.32 && Math.floor(t * 46) % 2 === 0) c = accent; }
        else if (style === 'montante') { if (t < 0.3 || (t > 0.4 && t < 0.6 && Math.abs(cs) < 0.2)) c = accent; }
        else if (style === 'gravel') { if (t > 0.4 && t < 0.6) c = accent; }
      } else if (style === 'couvre' && c === white && t > 0.85 && sn > -0.2) c = accent;
      if (style === 'gravel' && y < sole + soleH && Math.floor(t * 30) % 2 === 0) c = accent.clone().multiplyScalar(0.2);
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
  // 0.22.20 : disque plat vu d'un seul côté à la fois : une passe suffit (image identique, un
  // programme et un dessin de moins par roue).
  return new THREE.MeshBasicMaterial({ map: blurTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: true });
}

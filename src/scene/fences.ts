// RiderBike — clôtures des terrains bâtis (0.8.47), placées d'après le cadastre (clotures.bin) :
// murs enduits à piliers, haies taillées, plaques béton, murets surmontés d'une grille, portails.
// Idées tirées des photos de l'utilisateur (lotissement de Castres-Gironde), rien de copié.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { noiseTexture } from './noisetex';
import { halfAttr, normalAttr } from './compact';
import type { PbrSet } from './pbr';
import type { Fence } from './course';
import { valueNoise } from './noise';

const CELL = 300; // m : un maillage par case
const PIECE = 3; // m : longueur max d'un élément (il suit le sol)

const WALLS = [0xebe2cb, 0xf1eadb, 0xe3d6b8, 0xf4f1ea, 0xe8d9bd];
const CAPS = [0xf6f2e8, 0xc27a4e, 0xefe7d6];
const GATES = [0xf3f3ef, 0xf3f3ef, 0x3d4146, 0xe9e4d8];

/** Hachage d'entiers → [0, 1). */
export function hash01(a: number, b = 0): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Hauteur d'une clôture selon son genre et sa graine (m). */
export function fenceHeight(kind: number, seed: number): number {
  const r = hash01(seed, 7);
  if (kind === 1) return 1.7 + r * 0.6;
  if (kind === 2) return 1.5 + r * 0.4;
  if (kind === 3) return 1.5;
  if (kind === 4) return 1.55;
  return 1.35 + r * 0.45;
}

class Builder {
  pos: number[] = [];
  idx: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  /** Uv en mètres / 1,6 (murs de moellons, 0.8.53). */
  uv: number[] = [];
  private c = new THREE.Color();
  /** Pavé orienté : centre (x, z), base y0, axe (ux, uz), longueur, hauteur, épaisseur. */
  box(x: number, y0: number, z: number, ux: number, uz: number, len: number, h: number, th: number, color: number, shade = 1): void {
    this.c.setHex(color).multiplyScalar(shade);
    const vx = -uz, vz = ux; // normale horizontale
    const a = len / 2, b = th / 2;
    const P = (s: number, t: number, y: number) => [x + ux * a * s + vx * b * t, y, z + uz * a * s + vz * b * t];
    const y1 = y0 + h;
    const quad = (p: number[][], n: number[], k = 1) => {
      // u : le long de la face (horizontal), v : hauteur ; dessus : u le long du mur, v en travers.
      const top = n[1] > 0.5;
      const tx = top ? ux : -n[2], tz = top ? uz : n[0];
      // Face indexée (0.22.10) : 4 sommets au lieu de 6.
      const base = this.pos.length / 3;
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      for (let i = 0; i < 4; i++) {
        this.pos.push(...p[i]);
        this.nrm.push(...n);
        this.col.push(this.c.r * k, this.c.g * k, this.c.b * k);
        this.uv.push((p[i][0] * tx + p[i][2] * tz) / 1.6, (top ? p[i][0] * vx + p[i][2] * vz : p[i][1]) / 1.6);
      }
    };
    // Côtés (vers +v, −v), bouts (+u, −u), dessus.
    quad([P(-1, 1, y0), P(1, 1, y0), P(1, 1, y1), P(-1, 1, y1)], [vx, 0, vz]);
    quad([P(1, -1, y0), P(-1, -1, y0), P(-1, -1, y1), P(1, -1, y1)], [-vx, 0, -vz]);
    quad([P(1, 1, y0), P(1, -1, y0), P(1, -1, y1), P(1, 1, y1)], [ux, 0, uz], 0.95);
    quad([P(-1, -1, y0), P(-1, 1, y0), P(-1, 1, y1), P(-1, -1, y1)], [-ux, 0, -uz], 0.95);
    quad([P(-1, 1, y1), P(1, 1, y1), P(1, -1, y1), P(-1, -1, y1)], [0, 1, 0], 1.08);
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', normalAttr(this.nrm));
    g.setAttribute('color', halfAttr(this.col, 3));
    // uv en mètres (jusqu'à des milliers) : précision des flottants gardée.
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    return m;
  }
}

/** Grille blanche (barreaux) sur fond transparent. */
function grilleTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#f4f4f0';
  g.fillRect(0, 0, 64, 5);
  g.fillRect(0, 59, 64, 5);
  for (let x = 2; x < 64; x += 12) g.fillRect(x, 0, 4, 64);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Feuillage de haie (0.8.48) : petites feuilles calculées au pixel d'après la position monde,
 * touffes claires et sombres à grande échelle (pas de texture : elle se fondait en vert uni dès 5 m).
 */
/** Teinte d'hiver (0.23.30) : feuillage terni et roussi selon `bare` (0 à 1), à la dose `amt`. */
function winterTint(sh: THREE.WebGLProgramParametersWithUniforms, bare: { value: number }, amt: number): void {
  sh.uniforms.uHgBare = bare;
  sh.uniforms.uHgAmt = { value: amt };
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uHgBare;\nuniform float uHgAmt;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))) * vec3(1.3, 0.95, 0.62), uHgBare * uHgAmt);');
}

/** Branchages nus (0.23.33) : texture raccordable de rameaux, fond transparent. */
let twigMemo: THREE.CanvasTexture | null = null;
function twigTexture(): THREE.CanvasTexture {
  if (twigMemo) return twigMemo;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.lineCap = 'round';
  const colors = ['#5a4a3a', '#6b5844', '#4a3d31', '#7a6650', '#57503f'];
  for (let k = 0; k < 520; k++) {
    const x = rnd() * S, y = rnd() * S;
    // Surtout montants : des troncs épais et rares, puis beaucoup de rameaux fins.
    const thick = k < 40;
    const len = thick ? 60 + rnd() * 60 : 14 + rnd() * 30;
    const ang = -Math.PI / 2 + (rnd() - 0.5) * (thick ? 0.8 : 2.2);
    const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
    const mx = (x + ex) / 2 + (rnd() - 0.5) * len * 0.5, my = (y + ey) / 2 + (rnd() - 0.5) * len * 0.3;
    g.strokeStyle = colors[Math.floor(rnd() * colors.length)];
    g.lineWidth = thick ? 3.5 + rnd() * 2 : 1.3 + rnd() * 1.4;
    // Redessiné aux bords opposés : la texture se raccorde.
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(mx + ox, my + oy, ex + ox, ey + oy);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (twigMemo = t);
}

function hedgeMaterial(bare: { value: number }, amt: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    winterTint(sh, bare, amt);
    sh.uniforms.uHgNz = { value: noiseTexture() };
    sh.uniforms.uTwig = { value: twigTexture() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aT;\nvarying float vHt;\nvarying vec3 vHw;\nvarying vec3 vHn;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvHw = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvHn = normalize(mat3(modelMatrix) * objectNormal);\nvHt = aT;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vHw;
        varying vec3 vHn;
        uniform sampler2D uHgNz;
        uniform sampler2D uTwig;
        varying float vHt;
                float hgH(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float hgN(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hgH(i), hgH(i + vec3(1,0,0)), f.x), mix(hgH(i + vec3(0,1,0)), hgH(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hgH(i + vec3(0,0,1)), hgH(i + vec3(1,0,1)), f.x), mix(hgH(i + vec3(0,1,1)), hgH(i + vec3(1,1,1)), f.x), f.y), f.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // 0.22.37 : touffes lues dans la texture de bruit partagée (noisetex.ts) ; feuilles (Voronoï, 27
        // hachages) calculées seulement là où elles ne sont pas encore fondues (près de la caméra).
        // 0.23.64 : plan le plus en face (la projection oblique xz + y s'étirait en rayures droites).
        vec3 hgA = abs(vHn);
        vec2 hgQ = hgA.y > 0.6 ? vHw.xz : (hgA.x > hgA.z ? vHw.zy : vHw.xy);
        vec2 hgQx = dFdx(hgQ) * 0.1031, hgQy = dFdy(hgQ) * 0.1031;
        float hgC = texture2D(uHgNz, hgQ * 0.0531).r * 0.6 + texture2D(uHgNz, hgQ * 0.1344 + 0.37).g * 0.4;
        diffuseColor.rgb *= 0.8 + 0.45 * hgC;
        vec3 ha = abs(vHn);
        // 0.23.37 : en hiver, les feuilles des haies champêtres ne sont plus calculées puis remplacées
        // (Voronoï et bruits perdus) ; la cime se lit dans la texture de bruit partagée.
        if (uHgAmt > 0.5 && uHgBare > 0.5) {
          // Haie champêtre en hiver : branchages nus (texture), serrés au pied, clairs à la cime.
          vec2 tq = (ha.y > 0.6 ? vHw.xz : vec2(ha.x > ha.z ? vHw.z : vHw.x, vHw.y)) / 2.1;
          vec4 t1 = texture2D(uTwig, tq), t2 = texture2D(uTwig, tq * 0.63 + vec2(0.43, 0.17));
          float crest = 0.5 + 0.75 * texture2D(uHgNz, vHw.xz * 0.047).r + 0.3 * (texture2D(uHgNz, vHw.xz * 0.15 + 0.29).g - 0.5);
          if (vHt > crest) discard;
          if (max(t1.a, t2.a) < 0.2 + 0.35 * vHt + 0.3 * smoothstep(crest - 0.25, crest, vHt)) discard;
          diffuseColor.rgb = (t1.a > 0.35 ? t1.rgb : t2.rgb * 0.55) * (0.55 + 0.85 * vHt);
        } else {
        // Feuilles : cellules de ~9 cm sur le plan le plus en face (clarté tirée par cellule, bord
        // sombre entre deux feuilles), fondues vers leur moyenne quand une cellule devient plus petite qu'un pixel.
        vec2 hp = ha.y > 0.6 ? vHw.xz : (ha.x > ha.z ? vHw.zy : vHw.xy);
        hp *= 16.0;
        // Fondu mesuré avant la déformation (sinon le bruit fait croire à un détail trop fin).
        float fade = clamp(length(fwidth(hp)) * 1.6 - 0.4, 0.0, 1.0);
        // 0.23.14 : contours déformés par le bruit (les cellules droites faisaient « mosaïque »).
        hp += (textureGrad(uHgNz, hgQ * 0.21, dFdx(hgQ) * 0.21, dFdy(hgQ) * 0.21).rg - 0.5) * 2.2;
        float leafL = 0.8;
        if (fade < 1.0) {
          vec2 hi = floor(hp), hf = fract(hp);
          float d1 = 9.0, d2 = 9.0, hv = 0.0; vec2 hd = vec2(0.0);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = vec2(float(i), float(j));
            vec2 c = hi + o;
            float r1 = hgH(vec3(c, 3.7)), r2 = hgH(vec3(c, 9.1));
            vec2 dd = o + vec2(r1, r2) - hf;
            float dl = dot(dd, dd);
            if (dl < d1) { d2 = d1; d1 = dl; hv = hgH(vec3(c, 5.3)); hd = dd; } else if (dl < d2) d2 = dl;
          }
          float edge = smoothstep(0.0, 0.18, sqrt(d2) - sqrt(d1));
          // Feuille bombée : plus claire du côté du ciel, creux sombre au bord ; touffes à 30 cm.
          float bulge = clamp(0.5 - hd.y * 0.9, 0.0, 1.0);
          leafL = (0.62 + 0.6 * hv * hv) * (0.8 + 0.2 * edge) * (0.86 + 0.28 * bulge) * (0.55 + 0.95 * textureGrad(uHgNz, hgQ * 0.1031 + 0.71, hgQx, hgQy).b);
        }
        diffuseColor.rgb *= mix(leafL, 0.8, fade);
        // 0.29.3 : cime des haies champêtres déchiquetée en touffes (contour lisse : grosses boules).
        if (uHgAmt > 0.5 && uHgBare < 0.5 && vHt > 0.62 && hgN(vHw * 2.3) * 0.65 + hgN(vHw * 5.7) * 0.35 < (vHt - 0.62) * 1.55) discard;
        if (uHgAmt > 0.5) {
          // 0.23.62 : haie champêtre en grosses boules lisses de loin ; arbustes d'essences mêlées
          // (teintes par touffes de 2 m) et trouées d'ombre au mètre, plus sombres vers le pied.
          float sp = texture2D(uHgNz, hgQ * 0.0157 + 0.61).b;
          float hole = texture2D(uHgNz, hgQ * 0.036 + 0.83).a * 0.55 + texture2D(uHgNz, hgQ * 0.097 + 0.19).r * 0.45;
          diffuseColor.rgb *= mix(vec3(0.72, 0.82, 0.8), vec3(1.18, 1.04, 0.8), smoothstep(0.3, 0.72, sp));
          diffuseColor.rgb *= mix(0.3 + 0.3 * vHt, 1.08, smoothstep(0.38, 0.58, hole));
        }
        }`,
      );
  };
  m.customProgramCacheKey = () => 'hedge15';
  return m;
}

/** Verts des haies champêtres (aubépine, prunellier, charme, noisetier, ronces). */
const WILD = [0x4a6e30, 0x3f6329, 0x557534, 0x46682f, 0x5b7a38];

/** Profil d'une haie taillée (décalage latéral en demi-épaisseurs, hauteur en part de la hauteur). */
const HEDGE_PROF: [number, number][] = [
  [1, 0], [1.02, 0.3], [0.99, 0.62], [0.93, 0.86], [0.7, 0.97], [0.3, 1.01], [-0.3, 1.01], [-0.7, 0.97], [-0.93, 0.86], [-0.99, 0.62], [-1.02, 0.3], [-1, 0],
];

/** Haie taillée (0.23.85) : flancs droits et dessus plat (le profil rond faisait des arches). */
const HEDGE_BOX: [number, number][] = [
  [1, 0], [1.02, 0.3], [1.01, 0.62], [0.99, 0.9], [0.92, 0.99], [0.45, 1.01], [-0.45, 1.01], [-0.92, 0.99], [-0.99, 0.9], [-1.01, 0.62], [-1.02, 0.3], [-1, 0],
];

/** Haie : profil extrudé le long du côté, bosselé (bruit continu en coordonnées monde), bouts fermés. */
class HedgeBuilder {
  pos: number[] = [];
  col: number[] = [];
  /** Hauteur relative de chaque sommet (0 au pied, 1 à la cime). */
  ht: number[] = [];
  idx: number[] = [];
  /** Cartes de feuilles qui dépassent : position, normale, couleur, uv. */
  cp: number[] = [];
  cn: number[] = [];
  cc: number[] = [];
  cu: number[] = [];
  private c = new THREE.Color();
  /** `wild` (0.18.8) : haie champêtre de la BD TOPO (plus haute, plus large, libre, verts variés). */
  add(f: Fence, ux: number, uz: number, L: number, H: number, ground: (x: number, z: number) => number, cards: boolean, step: number, wild = false): void {
    const vx = -uz, vz = ux;
    const b = wild ? 0.55 + H * 0.15 + hash01(f.seed, 21) * 0.35 : 0.42 + hash01(f.seed, 21) * 0.12;
    const st = Math.max(1, Math.ceil(L / step));
    const base = new THREE.Color(wild ? WILD[Math.floor(hash01(f.seed, 23) * WILD.length)] : 0x52793a).multiplyScalar(0.88 + hash01(f.seed, 22) * 0.22);
    const amp = wild ? 2.6 : 1;
    const prof = wild ? HEDGE_PROF : HEDGE_BOX;
    const P = prof.length;
    // Normales approchées du profil (pour bosseler le long de la normale).
    const pn = prof.map((_, i) => {
      const a = prof[Math.max(0, i - 1)], c = prof[Math.min(P - 1, i + 1)];
      const dv = (c[0] - a[0]) * b, dy = (c[1] - a[1]) * H;
      const l = Math.hypot(dv, dy) || 1;
      return [dy / l, -dv / l] as [number, number]; // (latéral, vertical), vers l'extérieur
    });
    const ring0 = this.pos.length / 3;
    for (let k = 0; k <= st; k++) {
      const a = Math.min(L, (k / st) * L + (k > 0 && k < st ? (hash01(f.seed, k + 40) - 0.5) * step * 0.4 : 0));
      const ex = k === 0 ? -0.06 : k === st ? 0.06 : 0; // les bouts débordent un peu, arrondis par la suite
      const x = f.x1 + ux * (a + ex), z = f.z1 + uz * (a + ex);
      const g = ground(x, z);
      const y0 = g - 0.15;
      // 0.22.29 : bouts arrondis (la haie finissait en mur vertical, Mont-Saint-Michel).
      // 0.23.83 : haie taillée aux bouts presque francs (les courtes sortaient en « œufs » verts).
      const tR = wild ? Math.min(b * 1.3 + 0.3, L * 0.3) : Math.min(0.35, L * 0.15);
      const te = Math.min(1, Math.max(0, Math.min(a, L - a) / tR));
      const tp = Math.sqrt(te * (2 - te));
      const hh = (H + 0.15) * (wild ? 0.45 + 0.55 * tp : 0.86 + 0.14 * tp);
      const bw = b * (wild ? 0.3 + 0.7 * tp : 0.78 + 0.22 * tp);
      // 0.22.38 : pied de chaque flanc posé sur le sol de son côté (en pente, le flanc aval flottait
      // et laissait voir le creux de la haie, Tourmalet).
      const gP = Math.min(g, ground(x + vx * bw, z + vz * bw)) - 0.25;
      const gM = Math.min(g, ground(x - vx * bw, z - vz * bw)) - 0.25;
      const top = y0 + hh;
      for (let p = 0; p < P; p++) {
        const [v, t] = prof[p];
        const [nv, ny] = pn[p];
        const foot = Math.min(y0, v >= 0 ? y0 + (gP - y0) * v : y0 + (gM - y0) * -v);
        let px = x + vx * v * bw, pz = z + vz * v * bw, py = foot + t * (top - foot);
        const bump = t < 0.05 ? 0 : wild
          ? (valueNoise(px * 0.33 + pz * 0.11, py * 0.4 + pz * 0.07) - 0.5) * 0.26 * amp * (0.6 + t) + (valueNoise(px * 1.1 + pz * 0.37, py * 1.3 + pz * 0.21) - 0.5) * 0.5
          : (valueNoise(px * 1.1 + pz * 0.37, py * 1.3 + pz * 0.21) - 0.5) * 0.26 + (valueNoise(px * 3.1 - pz * 1.3, py * 2.9) - 0.5) * 0.1;
        // 0.23.30 : cime hérissée (arbustes de hauteurs inégales), pas un bloc arrondi.
        if (wild && t > 0.8) py += (hash01(f.seed * 7 + k, p) - 0.45) * Math.min(1.1, H * 0.3) * te;
        px += vx * nv * bump;
        pz += vz * nv * bump;
        py += ny * bump;
        this.pos.push(px, py, pz);
        this.ht.push(Math.min(1, t));
        const sh = (0.68 + 0.42 * Math.min(1, t * 1.15)) * (0.92 + bump * 0.9);
        this.c.copy(base).multiplyScalar(sh);
        if (t > 0.9) this.c.offsetHSL(0.015, 0.03, 0.025);
        this.col.push(this.c.r, this.c.g, this.c.b);
        // Touffes qui dépassent du flanc et du dessus.
        // 0.23.64 : haies champêtres plus hérissées, bouts compris (petites haies en dômes lisses).
        if (cards && t > 0.2 && k < st && te > (wild ? 0.1 : 0.5) && hash01(f.seed * 31 + k, p) < (wild ? 0.8 : 0.72)) {
          this.card(px, py, pz, vx * nv, ny, vz * nv, ux, uz, this.c, hash01(k * 7 + p, f.seed), wild ? Math.max(1, Math.min(2.2, H / 2.6)) : 1);
        }
      }
    }
    for (let k = 0; k < st; k++) {
      for (let p = 0; p < P - 1; p++) {
        const a = ring0 + k * P + p, c = a + P;
        this.idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
    // Bouts : éventail fermé. 0.22.38 : sens des triangles inversé (les deux bouts regardaient
    // vers l'intérieur : invisibles de dehors, la haie vue de face montrait son creux en arche) et
    // dernier triangle ajouté.
    for (const k of [0, st]) {
      const r = ring0 + k * P;
      for (let p = 1; p < P - 1; p++) {
        if (k === 0) this.idx.push(r, r + p, r + p + 1);
        else this.idx.push(r, r + p + 1, r + p);
      }
      // 0.23.85 : rameaux aussi sur les bouts (vus de face, ils restaient lisses, en arche).
      if (cards) {
        const s0 = k === 0 ? -1 : 1;
        for (let p = 1; p < P - 1; p++) {
          for (const m of [0.55, 0.92]) {
            const i = r + p, j = r + P - 1 - p;
            const at = (axis: number) => {
              const mid = (this.pos[i * 3 + axis]! + this.pos[j * 3 + axis]!) / 2;
              return mid + (this.pos[i * 3 + axis]! - mid) * m;
            };
            if (hash01(f.seed * 17 + k + p, m * 10) < 0.6) this.card(at(0), at(1) - 0.05, at(2), ux * s0, 0.15, uz * s0, -uz, ux, this.c, hash01(p + k, f.seed), 1);
          }
        }
      }
    }
  }
  private card(x: number, y: number, z: number, nx: number, ny: number, nz: number, ux: number, uz: number, col: THREE.Color, r: number, big = 1): void {
    const s = (0.32 + r * 0.22) * big;
    // Plan presque tangent, incliné vers l'extérieur.
    const tx = ux, tz = uz;
    const bx = ny * tz - 0, by = nz * tx - nx * tz, bz = -ny * tx; // b = n × t
    const lift = 0.35 + r * 0.4;
    const ox = x + nx * 0.05, oy = y + ny * 0.05, oz = z + nz * 0.05;
    const ang = (r - 0.5) * 2.4;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const ax = (tx * ca + bx * sa) * s, ay = (by * sa) * s, az = (tz * ca + bz * sa) * s;
    const dx = (-tx * sa + bx * ca) * s + nx * lift * s, dy = by * ca * s + ny * lift * s, dz = (-tz * sa + bz * ca) * s + nz * lift * s;
    const q = Math.floor(r * 4) % 4;
    const u0 = (q % 2) * 0.5, v0 = Math.floor(q / 2) * 0.5;
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (const [i, j] of pts) {
      this.cp.push(ox + ax * i + dx * (j + 1) * 0.5, oy + ay * i + dy * (j + 1) * 0.5, oz + az * i + dz * (j + 1) * 0.5);
      this.cn.push(nx, ny, nz);
      this.cc.push(col.r * 1.6, col.g * 1.6, col.b * 1.6);
      this.cu.push(u0 + (i + 1) * 0.25, v0 + (j + 1) * 0.25);
    }
  }
  meshes(body: THREE.Material, cards: THREE.Material | null, name = 'haies'): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    if (!this.pos.length) return out;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.setAttribute('normal', normalAttr(g.attributes.normal.array as Float32Array));
    g.setAttribute('color', halfAttr(this.col, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.ht, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, body);
    m.name = name;
    out.push(m);
    if (cards && this.cp.length) {
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(this.cp, 3));
      cg.setAttribute('normal', normalAttr(this.cn));
      cg.setAttribute('color', halfAttr(this.cc, 3));
      cg.setAttribute('uv', halfAttr(this.cu, 2));
      cg.computeBoundingSphere();
      const cm = new THREE.Mesh(cg, cards);
      cm.name = `${name}-feuilles`;
      out.push(cm);
    }
    return out;
  }
}

/**
 * Clôtures : un maillage par case de 300 m et par matériau (enduits et portails, haies, grilles).
 * `ground` : sol tel qu'il est dessiné.
 */
export function buildFences(
  fences: Fence[],
  ground: (x: number, z: number) => number,
  opts: { near?: (f: Fence) => boolean; leaf?: THREE.Texture | null; detail?: boolean; stone?: PbrSet | null; stoneLow?: THREE.Texture | null; bare?: { value: number } } = {},
): THREE.Mesh[] {
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
  // 0.23.34 : enduit nuancé et coulures (les grands murs clairs faisaient un aplat blanc).
  solid.onBeforeCompile = (sh) => {
    sh.uniforms.uWn = { value: noiseTexture() };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uWn;\nvarying vec3 vWw;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float wu = vWw.x * 0.707 + vWw.z * 0.707;
        diffuseColor.rgb *= (0.72 + 0.16 * texture2D(uWn, vec2(wu, vWw.y) * 0.13).r) * (0.93 + 0.14 * texture2D(uWn, vec2(wu * 0.7, vWw.y * 0.06)).g);`,
      );
  };
  solid.customProgramCacheKey = () => 'wall-grime1';
  // Murs de moellons (0.8.53, photos de Beautiran et Castres) : pierre brute photo ramenée à la
  // teinte des sommets (gris-brun), relief par la normal map.
  const rubble = new THREE.MeshLambertMaterial({ vertexColors: true, map: opts.stone?.c ?? null });
  if (opts.stone) {
    rubble.normalMap = opts.stone.n;
    const mean = opts.stone.mean;
    const meanL = (mean.x + mean.y + mean.z) / 3;
    rubble.onBeforeCompile = (sh) => {
      sh.uniforms.uRbL = { value: meanL };
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRbL;')
        .replace(
          '#include <map_fragment>',
          `vec3 rbT = texture2D(map, vMapUv).rgb;
          diffuseColor.rgb *= mix(vec3(dot(rbT, vec3(0.333))), rbT, 0.45) / uRbL;`,
        );
    };
    rubble.customProgramCacheKey = () => 'rubble1';
  } else if (opts.stoneLow) {
    // 0.23.42 : qualité Basse, pierres dessinées (le mur était un aplat beige) ; éclairci car la
    // texture assombrit la teinte des sommets.
    rubble.map = opts.stoneLow;
    rubble.color.setRGB(2.2, 2.4, 2.65); // 0.23.53 : moins jaune (effet briques de jouet).
  }
  const leaf = opts.leaf ?? null;
  const detail = !!opts.detail && !!leaf;
  const bare = opts.bare ?? { value: 0 };
  const hedge = hedgeMaterial(bare, 0.3);
  const wild = hedgeMaterial(bare, 0.75);
  const cardFor = (amt: number) => {
    if (!detail) return null;
    const cm = new THREE.MeshLambertMaterial({ vertexColors: true, map: leaf, alphaTest: 0.45, side: THREE.DoubleSide });
    // Touffes vues de dos : garder la normale tournée vers l'extérieur (pas de feuilles noires).
    cm.onBeforeCompile = (sh) => {
      winterTint(sh, bare, amt);
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
      );
    };
    cm.customProgramCacheKey = () => 'hedge-card2';
    return cm;
  };
  const cardMat = cardFor(0.3);
  const cardWild = cardFor(0.75);
  const grille = new THREE.MeshLambertMaterial({ map: grilleTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const cells = new Map<string, { s: Builder; h: HedgeBuilder; w: HedgeBuilder; g: Builder; r: Builder }>();
  for (const f of fences) {
    const L = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
    if (L < 0.3) continue;
    const ux = (f.x2 - f.x1) / L, uz = (f.z2 - f.z1) / L;
    const key = `${Math.floor(f.x1 / CELL)}:${Math.floor(f.z1 / CELL)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { s: new Builder(), h: new HedgeBuilder(), w: new HedgeBuilder(), g: new Builder(), r: new Builder() }));
    const H = fenceHeight(f.kind, f.seed);
    const wall = WALLS[Math.floor(hash01(f.seed, 1) * WALLS.length)];
    const cap = CAPS[Math.floor(hash01(f.seed, 2) * CAPS.length)];
    if (f.kind === 5) {
      // Haie champêtre (0.18.8, BD TOPO) : hauteur relevée si connue, sinon 2,2–4,5 m.
      const Hw = f.h && f.h > 0.8 ? Math.min(7, f.h) : 2.2 + hash01(f.seed, 24) * 2.3;
      // Touffes de feuilles et maillage fin près de la route seulement : dans le bocage du Cotentin
      // (144 km de haies), elles prenaient à elles seules 300 Mo et faisaient planter l'iPad.
      const fine = detail && (!opts.near || opts.near(f));
      c.w.add(f, ux, uz, L, Hw, ground, fine, fine ? 1 : 2.5, true);
      continue;
    }
    if (f.kind === 1) {
      if (L < 2) continue; // un bout de haie isolé faisait une boule verte au bord de la route
      // Haie taillée : profil bosselé extrudé (0.8.48 ; c'était une boîte verte unie).
      const fine = detail && (!opts.near || opts.near(f));
      c.h.add(f, ux, uz, L, H, ground, fine, fine ? 0.6 : 2);
      continue;
    }
    // Loin de la route (plus de 45 m) : un seul pan par tronçon, sans piliers, plaques ni grille
    // (Annecy, Colmar, Côte basque, Lacanau et Granit rose dépassaient 1 Go au chargement).
    if (opts.near && !opts.near(f)) {
      const ga = ground(f.x1, f.z1), gb = ground(f.x2, f.z2);
      if (Math.abs(ga - gb) > Math.max(1.5, L)) continue;
      const y0 = Math.min(ga, gb) - 0.15;
      const color = f.kind === 2 ? 0xd7ccb0 : f.kind === 4 ? GATES[Math.floor(hash01(f.seed, 3) * GATES.length)] : wall;
      c.s.box((f.x1 + f.x2) / 2, y0, (f.z1 + f.z2) / 2, ux, uz, L, Math.max(ga, gb) + H - y0, 0.2, color, 0.88 + hash01(f.seed, 12) * 0.12);
      continue;
    }
    if (f.kind === 0 && hash01(f.seed, 9) < 0.42) {
      // Mur de moellons : plus haut (1,5–2,3 m), épais, sans piliers, faîte de mortier arrondi.
      const Hr = 1.5 + hash01(f.seed, 10) * 0.8;
      const tone = 0.88 + hash01(f.seed, 11) * 0.2;
      const nr = Math.max(1, Math.ceil(L / PIECE));
      const pr = L / nr;
      for (let k = 0; k < nr; k++) {
        const x0 = f.x1 + ux * pr * k, z0 = f.z1 + uz * pr * k;
        const ga = ground(x0, z0), gb = ground(x0 + ux * pr, z0 + uz * pr);
        // 0.22.20 : pas de mur au-dessus d'une falaise (Piana : murs de 100 m de haut).
        if (Math.abs(ga - gb) > Math.max(1.5, pr)) continue;
        const y0 = Math.min(ga, gb) - 0.15;
        const h = Math.max(ga, gb) + Hr * (0.96 + 0.08 * hash01(f.seed, k + 40)) - y0;
        const x = x0 + ux * pr * 0.5, z = z0 + uz * pr * 0.5;
        c.r.box(x, y0, z, ux, uz, pr + 0.01, h, 0.45, 0xb9ab92, tone);
        c.r.box(x, y0 + h, z, ux, uz, pr + 0.01, 0.08, 0.36, 0xa39784, tone);
      }
      continue;
    }
    const n = Math.max(1, Math.ceil(L / PIECE));
    const pl = L / n;
    for (let k = 0; k < n; k++) {
      const x0 = f.x1 + ux * pl * k, z0 = f.z1 + uz * pl * k;
      const x = x0 + ux * pl * 0.5, z = z0 + uz * pl * 0.5;
      const ga = ground(x0, z0), gb = ground(x0 + ux * pl, z0 + uz * pl);
      // 0.22.20 : rien au-dessus d'une falaise (pente de plus de 45° sous le tronçon).
      if (Math.abs(ga - gb) > Math.max(1.5, pl)) continue;
      const y0 = Math.min(ga, gb) - 0.15;
      const top = Math.max(ga, gb) + H;
      const h = top - y0;
      const first = k === 0;
      if (f.kind === 2) {
        // Plaques béton entre poteaux (tous les 2 m environ) : rangées de plaques légèrement différentes.
        const rows = 3;
        const ph = (h - 0.05) / rows;
        for (let r = 0; r < rows; r++) c.s.box(x, y0 + r * ph, z, ux, uz, pl, ph - 0.03, 0.05, 0xd7ccb0, 0.94 + hash01(f.seed, k * 7 + r) * 0.1);
        c.s.box(x0, y0, z0, ux, uz, 0.13, h + 0.05, 0.13, 0xcfc4a8);
      } else if (f.kind === 3) {
        // Muret enduit, piliers, grille blanche au-dessus.
        const mh = Math.max(ga, gb) + 0.65 - y0;
        c.s.box(x, y0, z, ux, uz, pl, mh, 0.22, wall);
        c.s.box(x, y0 + mh, z, ux, uz, pl, 0.05, 0.28, cap);
        c.s.box(x0, y0, z0, ux, uz, 0.36, h + 0.12, 0.36, wall);
        c.s.box(x0, y0 + h + 0.12, z0, ux, uz, 0.44, 0.06, 0.44, cap);
        // Grille : un plan entre le muret et le haut des piliers, uv en mètres.
        const gy0 = y0 + mh + 0.05, gy1 = y0 + h - 0.05;
        const vx = x0 + ux * 0.18, vz = z0 + uz * 0.18;
        const wx = x0 + ux * (pl - 0.18), wz = z0 + uz * (pl - 0.18);
        const g = c.g;
        const u = (pl - 0.36) / 0.9;
        for (const [px, py, pz, uu, vv] of [
          [vx, gy0, vz, 0, 0], [wx, gy0, wz, u, 0], [wx, gy1, wz, u, 1],
          [vx, gy0, vz, 0, 0], [wx, gy1, wz, u, 1], [vx, gy1, vz, 0, 1],
        ]) {
          g.pos.push(px, py, pz);
          g.nrm.push(-uz, 0, ux);
          g.col.push(uu, vv, 0); // uv rangées dans « color » puis déplacées
        }
      } else if (f.kind === 4) {
        // Portail : deux piliers et un vantail à lames.
        const gate = GATES[Math.floor(hash01(f.seed, 3) * GATES.length)];
        for (const s of [-1, 1]) {
          const px = x + ux * (pl / 2) * s, pz = z + uz * (pl / 2) * s;
          c.s.box(px, y0, pz, ux, uz, 0.42, h + 0.2, 0.42, wall);
          c.s.box(px, y0 + h + 0.2, pz, ux, uz, 0.5, 0.07, 0.5, cap);
        }
        const lames = 5;
        const lh = (h - 0.25) / lames;
        for (let r = 0; r < lames; r++) c.s.box(x, y0 + 0.2 + r * lh, z, ux, uz, pl - 0.44, lh - 0.025, 0.06, gate, 0.96 + (r % 2) * 0.05);
      } else {
        // Mur enduit à piliers, chaperon. 0.23.34 : teinte par propriété, soubassement sali et
        // ombre sous le chaperon (grands aplats blancs et lisses sinon).
        const tone = 0.88 + hash01(f.seed, 12) * 0.12;
        c.s.box(x, y0, z, ux, uz, pl, h, 0.2, wall, tone);
        c.s.box(x, y0, z, ux, uz, pl + 0.01, Math.max(ga, gb) - y0 + 0.34, 0.23, wall, tone * 0.72);
        c.s.box(x, y0 + h - 0.07, z, ux, uz, pl + 0.01, 0.07, 0.22, wall, tone * 0.78);
        c.s.box(x, y0 + h, z, ux, uz, pl + 0.02, 0.06, 0.28, cap);
        if (first || hash01(f.seed, k) < 0.6) {
          c.s.box(x0, y0, z0, ux, uz, 0.38, h + 0.14, 0.38, wall, 0.97);
          c.s.box(x0, y0 + h + 0.14, z0, ux, uz, 0.46, 0.06, 0.46, cap);
        }
      }
    }
  }
  const out: THREE.Mesh[] = [];
  for (const c of cells.values()) {
    const s = c.s.mesh(solid, 'clotures');
    if (s) out.push(s);
    const r = c.r.mesh(rubble, 'murs-moellons');
    if (r) out.push(r);
    out.push(...c.h.meshes(hedge, cardMat));
    out.push(...c.w.meshes(wild, cardWild, 'haies-champetres'));
    if (c.g.pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(c.g.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(c.g.nrm, 3));
      const uv: number[] = [];
      for (let i = 0; i < c.g.col.length; i += 3) uv.push(c.g.col[i], c.g.col[i + 1]);
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, grille);
      m.name = 'grilles';
      out.push(m);
    }
  }
  return out;
}

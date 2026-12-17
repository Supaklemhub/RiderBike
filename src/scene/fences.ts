// RiderBike — clôtures des terrains bâtis (0.8.47), placées d'après le cadastre (clotures.bin) :
// murs enduits à piliers, haies taillées, plaques béton, murets surmontés d'une grille, portails.
// Idées tirées des photos de l'utilisateur (lotissement de Castres-Gironde), rien de copié.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Fence } from './course';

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
  nrm: number[] = [];
  col: number[] = [];
  private c = new THREE.Color();
  /** Pavé orienté : centre (x, z), base y0, axe (ux, uz), longueur, hauteur, épaisseur. */
  box(x: number, y0: number, z: number, ux: number, uz: number, len: number, h: number, th: number, color: number, shade = 1): void {
    this.c.setHex(color).multiplyScalar(shade);
    const vx = -uz, vz = ux; // normale horizontale
    const a = len / 2, b = th / 2;
    const P = (s: number, t: number, y: number) => [x + ux * a * s + vx * b * t, y, z + uz * a * s + vz * b * t];
    const y1 = y0 + h;
    const quad = (p: number[][], n: number[], k = 1) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        this.pos.push(...p[i]);
        this.nrm.push(...n);
        this.col.push(this.c.r * k, this.c.g * k, this.c.b * k);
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
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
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

/** Feuillage de haie : moucheture au pixel d'après la position monde (pas de texture). */
function hedgeMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHw;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvHw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vHw;
        float hgH(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float hgN(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hgH(i), hgH(i + vec3(1,0,0)), f.x), mix(hgH(i + vec3(0,1,0)), hgH(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hgH(i + vec3(0,0,1)), hgH(i + vec3(1,0,1)), f.x), mix(hgH(i + vec3(0,1,1)), hgH(i + vec3(1,1,1)), f.x), f.y), f.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Feuilles : taches claires et creux sombres à deux échelles.
        float hg = hgN(vHw * 7.0) * 0.55 + hgN(vHw * 1.9) * 0.45;
        diffuseColor.rgb *= 0.45 + 1.1 * hg * hg;`,
      );
  };
  m.customProgramCacheKey = () => 'hedge2';
  return m;
}

/**
 * Clôtures : un maillage par case de 300 m et par matériau (enduits et portails, haies, grilles).
 * `ground` : sol tel qu'il est dessiné.
 */
export function buildFences(fences: Fence[], ground: (x: number, z: number) => number): THREE.Mesh[] {
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
  const hedge = hedgeMaterial();
  const grille = new THREE.MeshLambertMaterial({ map: grilleTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const cells = new Map<string, { s: Builder; h: Builder; g: Builder }>();
  for (const f of fences) {
    const L = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
    if (L < 0.3) continue;
    const ux = (f.x2 - f.x1) / L, uz = (f.z2 - f.z1) / L;
    const key = `${Math.floor(f.x1 / CELL)}:${Math.floor(f.z1 / CELL)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { s: new Builder(), h: new Builder(), g: new Builder() }));
    const H = fenceHeight(f.kind, f.seed);
    const wall = WALLS[Math.floor(hash01(f.seed, 1) * WALLS.length)];
    const cap = CAPS[Math.floor(hash01(f.seed, 2) * CAPS.length)];
    const n = Math.max(1, Math.ceil(L / PIECE));
    const pl = L / n;
    for (let k = 0; k < n; k++) {
      const x0 = f.x1 + ux * pl * k, z0 = f.z1 + uz * pl * k;
      const x = x0 + ux * pl * 0.5, z = z0 + uz * pl * 0.5;
      const ga = ground(x0, z0), gb = ground(x0 + ux * pl, z0 + uz * pl);
      const y0 = Math.min(ga, gb) - 0.15;
      const top = Math.max(ga, gb) + H;
      const h = top - y0;
      const first = k === 0;
      if (f.kind === 1) {
        // Haie taillée : un peu plus large en bas, teinte par tronçon.
        const sh = 0.85 + hash01(f.seed, k + 11) * 0.3;
        c.h.box(x, y0, z, ux, uz, pl + 0.25, h, 0.95, 0x557a3a, sh);
        c.h.box(x, top - 0.25, z, ux, uz, pl + 0.2, 0.22, 0.8, 0x628a42, sh);
      } else if (f.kind === 2) {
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
        // Mur enduit à piliers, chaperon.
        c.s.box(x, y0, z, ux, uz, pl, h, 0.2, wall);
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
    const h = c.h.mesh(hedge, 'haies');
    if (s) out.push(s);
    if (h) out.push(h);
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

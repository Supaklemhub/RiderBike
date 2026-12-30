// RiderBike — parcours en boucle généré (lot 2) : tracé, altitude lissée, pente.
// Sert à la fois au monde 3D et au calcul de la vitesse. Déterministe (même graine = même parcours).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addSea, SEA_COURSES } from './sea';
import * as THREE from 'three';
import { fbm, valueNoise } from './noise';
import { bumpAt } from './bumps';
import { BIKE_RULE, CAR_RULE, bendLimits, bendRadii, limitAt } from '../app/bends';

/** Relief naturel de grande échelle (avant mise à l'échelle). */
export function naturalHeight(x: number, z: number): number {
  return (fbm(x / 1100 + 10, z / 1100 + 3, 3) - 0.5) * 160;
}

export interface CoursePoint {
  x: number;
  y: number;
  z: number;
  /** Direction de la route (vecteur unitaire au sol). */
  dx: number;
  dz: number;
  /** Pente en %. */
  grade: number;
}

/** Parcours réel construit par outils/parcours/construire_parcours.py (public/parcours/<id>/). */
export interface RealCourseData {
  id: string;
  nom: string;
  lieu: string;
  description: string;
  longueur: number;
  route: { pas: number; x: number[]; z: number[]; y: number[] };
  relief: { x0: number; z0: number; maille: number; nx: number; nz: number; base: number };
  /** Point d'origine du repère local (x vers l'est, z vers le sud, équirectangulaire). */
  origine?: { lon: number; lat: number };
  /** Emprise de la grille en degrés : [lon ouest, lat sud, lon est, lat nord]. */
  emprise: [number, number, number, number];
  /** Plages d'indices de `route` sur un pont (chaussée au-dessus du sol). */
  ponts?: [number, number][];
  /** Parcours en ville : trottoirs, pas d'herbe ni de bornes en bord de route. */
  ville?: boolean;
  /** Style des façades et des toits (Bordeaux : pierre blonde, toits mansardés). */
  style?: 'bordeaux' | 'gironde' | 'basque' | 'paris' | 'bretagne' | 'nord' | 'normandie' | 'champagne' | 'bourgogne' | 'pyrenees' | 'vosges' | 'lyon' | 'corse';
  /** Voie verte (piste cyclable) : chaussée étroite sans marquage, pas de voitures (0.7.0). */
  piste?: boolean;
  /** Teinte de l'eau : 'limon' = fleuve chargé (Garonne). */
  eau?: 'limon';
  /** Type de chaque pont, dans l'ordre de `ponts` : 'arches' (pierre et brique), 'levant' (pylônes). */
  ponts_type?: ('arches' | 'levant' | '')[];
  credits: string;
  /** Lieux habités (BD TOPO) près du tracé : [nom, x, z, importance 1–6] (0.8.15, `outils/parcours/lieux.py`). */
  lieux?: [string, number, number, number][];
  /** 1 si lidar.bin existe (0.8.43, `outils/parcours/lidar.py`) : vrais toits et vrais arbres. */
  lidar?: number;
  /** 1 si relief-fin.bin.gz existe (0.18.8, `outils/parcours/relief_fin.py`) : MNT LiDAR HD au pas de 2,5 m près de la route. */
  relief_fin?: number;
  /** Vrai relief lointain (0.27.0, `outils/parcours/horizon.py`) : grille n × n autour du parcours. */
  horizon?: { x0: number; z0: number; maille: number; n: number; base: number };
  /** Altitudes de cette grille (dm au-dessus de sa base), chargées avec le parcours. */
  horizonHeights?: Uint16Array;
  /** 1 si haies.bin existe (0.18.8, `outils/parcours/haies.py`) : haies champêtres de la BD TOPO. */
  haies?: number;
  /** Repères (0.8.44) : clochers, mairies, châteaux d'eau (voir `landmarks.ts`). */
  reperes?: (string | number)[][];
  /** Ouvrages BD TOPO (0.15.0, `outils/parcours/ouvrages.py`) : [genre, x, z, hauteur]. */
  ouvrages?: (string | number)[][];
  /** Secteurs pavés (0.15.0, `outils/parcours/paves.py`) : plages d'indices de la route. */
  paves?: [number, number][];
  /** Chemins de terre et de gravier (0.21.0, `paves.py --terre`, parcours gravel) : plages d'indices. */
  terre?: [number, number][];
  /** 1 si rues.bin existe (0.8.46, `outils/parcours/rues.py`) : rues voisines BD TOPO. */
  rues?: number;
  /** 1 si clotures.bin existe (0.8.47, `outils/parcours/clotures.py`) : clôtures d'après le cadastre. */
  clotures?: number;
  /** Plages [début, fin] (indices de `route`) sur une rue de desserte étroite (0.8.47, `rues.py`). */
  etroit?: [number, number][];
  /** Tronçon de Balade libre (0.9.0) : toujours un aller simple, même s'il revient près de son départ. */
  ouvert?: boolean;
}

/** Bâtiment réel (BD TOPO) : emprise au sol en m, hauteur en m. */
export interface Building {
  h: number;
  /** 0 habitation, 1 industriel/agricole, 2 monument, 3 annexe légère. */
  kind: number;
  pts: Float32Array;
  /** LiDAR HD (0.8.43) : hauteur de la gouttière et du faîtage (m), couleur du toit (0xRRGGBB), toit plat. */
  eave?: number;
  ridge?: number;
  roof?: number;
  flat?: boolean;
  /** Ensemble classé (place de la Bourse) : pierre claire ravalée, ardoise, ni volets ni commerces. */
  stately?: boolean;
  /** Palais de brique (Hôtel du Palais, Biarritz). */
  palace?: boolean;
  /** Nef d'église : murs de pierre nus (baies et contreforts posés par `landmarks.ts`). */
  church?: boolean;
}

/** Lit batiments.bin (Int16 : n, puis hauteur en dm, genre, nombre de points, x, z au pas de 0,5 m). */
export function parseBuildings(buf: ArrayBuffer): Building[] {
  const a = new Int16Array(buf);
  const out: Building[] = [];
  let o = 1;
  for (let k = 0; k < a[0] && o + 3 <= a.length; k++) {
    const h = a[o] / 10;
    const kind = a[o + 1];
    const np = a[o + 2];
    o += 3;
    const pts = new Float32Array(np * 2);
    for (let j = 0; j < np * 2; j++) pts[j] = a[o + j] / 2;
    o += np * 2;
    out.push({ h, kind, pts });
  }
  return out;
}

/**
 * Lit lidar.bin (Int16 : version 2, N, T en deux mots (bas, haut) ; N × [gouttière dm, faîtage dm, toit RGB565, drapeaux] dans
 * l'ordre de batiments.bin ; T × [x, z au pas de 0,5 m, hauteur dm, rayon du houppier dm]).
 * Complète les bâtiments et renvoie les arbres (x, z, hauteur, rayon) à plat.
 */
export function parseLidar(buf: ArrayBuffer, buildings: Building[] | undefined): Float32Array {
  const a = new Int16Array(buf);
  const u = new Uint16Array(buf);
  if (a.length < 4 || a[0] !== 2) return new Float32Array(0);
  const n = a[1];
  const t = u[2] + u[3] * 65536;
  let o = 4;
  for (let k = 0; k < n; k++, o += 4) {
    const b = buildings?.[k];
    if (!b || a[o] < 0) continue;
    b.eave = a[o] / 10;
    b.ridge = a[o + 1] / 10;
    const c = u[o + 2];
    const r = (c >> 11) & 31;
    const g = (c >> 5) & 63;
    const bl = c & 31;
    b.roof = (Math.round((r * 255) / 31) << 16) | (Math.round((g * 255) / 63) << 8) | Math.round((bl * 255) / 31);
    b.flat = (a[o + 3] & 1) === 1;
  }
  const out = new Float32Array(t * 4);
  for (let k = 0; k < t && o + 3 < a.length; k++, o += 4) {
    out[k * 4] = a[o] / 2;
    out[k * 4 + 1] = a[o + 1] / 2;
    out[k * 4 + 2] = a[o + 2] / 10;
    out[k * 4 + 3] = a[o + 3] / 10;
  }
  return out;
}

/** Rue voisine (BD TOPO) : largeur de chaussée (m), genre (0 route, 1 chemin), points x, z à la suite. */
export interface Street {
  w: number;
  kind: number;
  pts: Float32Array;
}

/** Lit rues.bin (Int16 : version 1, R ; R × [largeur dm, genre, P, P × (x, z) au pas de 0,5 m]). */
export function parseStreets(buf: ArrayBuffer): Street[] {
  const a = new Int16Array(buf);
  if (a.length < 2 || a[0] !== 1) return [];
  const out: Street[] = [];
  let o = 2;
  for (let k = 0; k < a[1] && o + 2 < a.length; k++) {
    const p = a[o + 2];
    if (o + 3 + p * 2 > a.length) break;
    const pts = new Float32Array(p * 2);
    for (let i = 0; i < p * 2; i++) pts[i] = a[o + 3 + i] / 2;
    out.push({ w: a[o] / 10, kind: a[o + 1], pts });
    o += 3 + p * 2;
  }
  return out;
}

/** Clôture d'un terrain (cadastre) : segment x1, z1 → x2, z2 ; genre 0 mur, 1 haie, 2 plaques, 3 muret et grille, 4 portail. */
export interface Fence {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  kind: number;
  seed: number;
  /** Hauteur relevée (m, haies champêtres 0.18.8 ; absente ou 0 = inconnue). */
  h?: number;
}

/** Lit haies.bin (0.18.8, `outils/parcours/haies.py`) : haies champêtres en clôtures de genre 5. */
export function parseHedges(buf: ArrayBuffer): Fence[] {
  const a = new Int16Array(buf);
  if (a.length < 3 || a[0] !== 1) return [];
  const n = (a[1] & 0xffff) + a[2] * 65536;
  const out: Fence[] = [];
  for (let k = 0, o = 3; k < n && o + 5 < a.length; k++, o += 6) {
    out.push({ x1: a[o] / 2, z1: a[o + 1] / 2, x2: a[o + 2] / 2, z2: a[o + 3] / 2, kind: 5, seed: a[o + 5], h: a[o + 4] / 10 });
  }
  return out;
}

/** Lit clotures.bin (Int16 : version 1, S ; S × [x1, z1, x2, z2 au pas de 0,5 m, genre, graine]). */
export function parseFences(buf: ArrayBuffer): Fence[] {
  const a = new Int16Array(buf);
  if (a.length < 2 || a[0] !== 1) return [];
  const out: Fence[] = [];
  for (let k = 0, o = 2; k < a[1] && o + 5 < a.length; k++, o += 6) {
    out.push({ x1: a[o] / 2, z1: a[o + 1] / 2, x2: a[o + 2] / 2, z2: a[o + 3] / 2, kind: a[o + 4], seed: a[o + 5] });
  }
  return out;
}

export interface RealCourse extends RealCourseData {
  /** Parcours au bord de la mer (0.23.80) : nappe tenue au niveau zéro. */
  mer?: boolean;
  heights: Uint16Array;
  /** Masque (rouge forêt, vert eau, bleu bâti), RGBA. */
  mask?: { w: number; h: number; data: Uint8ClampedArray };
  buildings?: Building[];
  /** Arbres relevés au LiDAR (0.8.43) : x, z, hauteur, rayon du houppier (m), à la suite. */
  trees?: Float32Array;
  /** Distance à la route jusqu'où `trees` est complet (m ; 165 par défaut, 58 pour un tronçon de Balade). */
  lidarR?: number;
  /** Rues voisines (0.8.46). */
  streets?: Street[];
  /** Clôtures des terrains bâtis (0.8.47). */
  fences?: Fence[];
  /** Relief fin (0.18.8) : écart au relief grossier par cases de 80 m. */
  fine?: FineRelief;
  /** Haies champêtres (0.18.8). */
  hedges?: Fence[];
}

/** Relief fin LiDAR HD (0.18.8) : écart au relief grossier (m), par cases de `cells` × `cells` mailles. */
export interface FineRelief {
  step: number;
  cells: number;
  tiles: Map<number, Int8Array>;
}

const fineKey = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** Lit relief-fin.bin (décompressé). */
export function parseFineRelief(buf: ArrayBuffer): FineRelief | undefined {
  const h = new Int16Array(buf, 0, 5);
  if (h[0] !== 1) return undefined;
  const step = h[1] / 100;
  const cells = h[2];
  const T = (h[3] & 0xffff) + h[4] * 65536;
  const idx = new Int16Array(buf, 10, T * 2);
  const tiles = new Map<number, Int8Array>();
  const per = cells * cells;
  const at = 10 + T * 4;
  for (let k = 0; k < T; k++) tiles.set(fineKey(idx[k * 2], idx[k * 2 + 1]), new Int8Array(buf, at + k * per, per));
  return { step, cells, tiles };
}

/** Écart du relief fin au point (m, bilinéaire ; 0 hors des cases). */
export function fineAt(f: FineRelief, x: number, z: number): number {
  const gx = x / f.step - 0.5;
  const gz = z / f.step - 0.5;
  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const fx = gx - i;
  const fz = gz - j;
  const v = (ii: number, jj: number) => {
    const ti = Math.floor(ii / f.cells);
    const tj = Math.floor(jj / f.cells);
    const t = f.tiles.get(fineKey(ti, tj));
    return t ? t[(jj - tj * f.cells) * f.cells + (ii - ti * f.cells)] : 0;
  };
  const a = v(i, j) + (v(i + 1, j) - v(i, j)) * fx;
  const b = v(i, j + 1) + (v(i + 1, j + 1) - v(i, j + 1)) * fx;
  return (a + (b - a) * fz) * 0.2;
}

/** relief-fin.bin.gz décompressé (null si le navigateur ne sait pas, ou si absent). */
async function loadFine(url: string): Promise<FineRelief | undefined> {
  const r = await fetch(url);
  if (!r.ok) return undefined;
  const raw = await r.arrayBuffer();
  const b = new Uint8Array(raw);
  // Déjà décompressé en route (serveur qui annonce le gzip) : lu tel quel.
  if (!(b[0] === 0x1f && b[1] === 0x8b)) return parseFineRelief(raw);
  if (typeof DecompressionStream === 'undefined') return undefined;
  const out = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return parseFineRelief(out);
}

export type Surface = 'champ' | 'foret' | 'eau' | 'bati' | 'vigne';

/** Écart du relief (m, 95e − 5e centile) à moins de `RELIEF_R` m du tracé (un point sur 8). */
const RELIEF_R = 1200;
/** Pays plat : sous cet écart de relief (m), pas de talus inventés au bord de la route. */
const FLAT_M = 30;
export function reliefRange(r: Pick<RealCourse, 'relief' | 'heights'>, xs: ArrayLike<number>, zs: ArrayLike<number>, n: number): number {
  const g = r.relief;
  const seen = new Uint8Array(g.nx * g.nz);
  const vals: number[] = [];
  const rc = Math.ceil(RELIEF_R / g.maille);
  for (let k = 0; k < n; k += 8) {
    const ci = Math.round((xs[k] - g.x0) / g.maille);
    const cj = Math.round((zs[k] - g.z0) / g.maille);
    for (let j = cj - rc; j <= cj + rc; j += 2)
      for (let i = ci - rc; i <= ci + rc; i += 2) {
        if (i < 0 || j < 0 || i >= g.nx || j >= g.nz || (i - ci) ** 2 + (j - cj) ** 2 > rc * rc) continue;
        const q = j * g.nx + i;
        if (seen[q]) continue;
        seen[q] = 1;
        vals.push(r.heights[q] / 10);
      }
  }
  if (vals.length < 10) return 0;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.95)] - vals[Math.floor(vals.length * 0.05)];
}

/** Accentuation du relief à l'affichage (voir `Course.vis`). */
export const VISUAL_RELIEF = 2.1;

export class Course {
  readonly n: number;
  /** Parcours réel (données IGN) ; absent pour la boucle inventée. */
  readonly real?: RealCourse;
  readonly name: string;
  readonly ds: number;
  readonly length: number;
  /**
   * Boucle (vrai) ou aller simple (parcours réel dont l'arrivée est loin du départ, « boucle »: false
   * dans l'outil, 0.7.1). Aller simple : pas de retour du dernier point au premier (avant, une ligne
   * droite fermait la courbe et décalait toutes les altitudes), lissages bornés aux extrémités.
   */
  readonly closed: boolean;
  /** Ralentisseurs (distances, posées par le monde ; 0.8.49). */
  bumps: number[] = [];
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly grade: Float32Array;
  /** 1 si l'échantillon est sur un pont (parcours réel). */
  readonly bridge: Uint8Array;
  /** Secteurs pavés (0.15.0, `paves` de parcours.json) : 1 par échantillon. */
  readonly cobbles: Uint8Array;
  /** Facteur appliqué au relief pour obtenir des pentes réalistes. */
  readonly heightScale: number;
  readonly climb: number;
  readonly minY: number;
  readonly maxY: number;
  readonly maxGrade: number;
  /**
   * Relief accentué à l'affichage (route, terrain, décor) : une pente réelle de 7 % se voit à peine
   * à l'écran. La physique et la résistance du home trainer utilisent `grade` (pente réelle) ;
   * l'altitude réelle est `alt(d)`, ou `y / vis`.
   */
  readonly vis: number = VISUAL_RELIEF;
  /** Pays plat (parcours réel). */
  flat = false;

  constructor(seed = 1, radius = 1750, maxGrade = 7, real?: RealCourse) {
    this.real = real;
    this.name = real ? real.nom : 'Boucle des Collines';
    const pts: THREE.Vector3[] = [];
    if (real) {
      const r = real.route;
      for (let i = 0; i < r.x.length; i++) pts.push(new THREE.Vector3(r.x[i], 0, r.z[i]));
    } else {
    const k = 26;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      const r = radius * (1 + (valueNoise(i * 0.61 + seed * 7.3, 3.1) - 0.5) * 0.55);
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r * 0.8));
    }
    }
    this.closed = !real || (!real.ouvert && pts[0].distanceTo(pts[pts.length - 1]) < 3 * (real.route.pas || 10));
    const curve = new THREE.CatmullRomCurve3(pts, this.closed, 'centripetal');
    // Mesure fine de la longueur : par défaut three.js n'utilise que 200 cordes, ce qui coupait les
    // lacets et raccourcissait les longs parcours (Ventoux 48,8 km au lieu de 54, pentes surestimées).
    curve.arcLengthDivisions = Math.max(200, pts.length * 6);
    const len = curve.getLength();
    // Aller simple : n points du départ à l'arrivée comprise (n − 1 intervalles).
    this.n = Math.round(len / 2) + (this.closed ? 0 : 1);
    this.ds = len / (this.closed ? this.n : this.n - 1);
    this.length = len;
    const spaced = curve.getSpacedPoints(this.closed ? this.n : this.n - 1);
    this.x = new Float32Array(this.n);
    this.y = new Float32Array(this.n);
    this.z = new Float32Array(this.n);
    this.grade = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.x[i] = spaced[i].x;
      this.z[i] = spaced[i].z;
      this.y[i] = real ? 0 : naturalHeight(spaced[i].x, spaced[i].z);
    }
    if (real) {
      // Altitudes mesurées (tous les ~10 m), reportées sur le tracé lissé puis moyennées sur ~100 m :
      // le modèle de terrain voit les talus et les ponts, pas la chaussée.
      const ry = real.route.y;
      const m = ry.length;
      // 0.23.66 : indice (fractionnaire) du point d'origine sous chaque échantillon, lu dans la courbe.
      // Une simple proportion supposait des points régulièrement espacés : les altitudes glissaient
      // jusqu'à 63 m le long du tracé (cycliste enfoncé dans le chemin, gravel de l'Aigoual).
      const last = this.closed ? m : m - 1;
      const src = (this.routeIdx = new Float32Array(this.n));
      for (let i = 0; i < this.n; i++) {
        const u = curve.getUtoTmapping(i / (this.closed ? this.n : this.n - 1), undefined as unknown as number) * last;
        src[i] = u;
        const k = Math.min(Math.floor(u), this.closed ? m - 1 : m - 2);
        this.y[i] = ry[k % m] + (ry[(k + 1) % m] - ry[k % m]) * (u - k);
      }
      const span = (a: number, b: number, set: (i: number) => void) => {
        for (let i = Math.max(0, this.sampleOf(a) - 1); i <= this.sampleOf(b) && i < this.n; i++) set(i);
      };
      // 0.22.12 : creux et bosses impossibles retirés (ravin sous un pont absent des données,
      // tunnel : Verdon −50 m sur 100 m, Lyon 78 %).
      const measured = Float32Array.from(this.y);
      despike(this.y, this.ds, this.closed);
      this.mirrorDespike(measured);
      // Altitudes mesurées avant lissage : sert à reconnaître un vrai recouvrement (même altitude)
      // d'une épingle (deux branches proches mais à des hauteurs différentes).
      this.raw = Float32Array.from(this.y);
      for (let pass = 0; pass < 2; pass++) this.smooth(25);
      this.heightScale = 1;
      this.bridge = new Uint8Array(this.n);
      for (const [a, b] of real.ponts ?? []) span(a, b, (i) => (this.bridge[i] = 1));
      this.cobbles = new Uint8Array(this.n);
      for (const [a, b] of real.paves ?? []) span(a, b, (i) => (this.cobbles[i] = 1));
      // Terre (0.21.0) : valeur 2 (le shader de la chaussée dessine un chemin).
      for (const [a, b] of real.terre ?? []) span(a, b, (i) => (this.cobbles[i] ||= 2));
      this.matchOverlaps();
      this.smooth(5);
      this.matchOverlaps();
      this.sealOverlaps();
    } else {
      // Lissage circulaire (moyenne glissante sur ~240 m, deux passes) : une route ne suit pas chaque bosse.
      for (let pass = 0; pass < 2; pass++) this.smooth(60);
      // Pentes réalistes : on met le relief à l'échelle pour une pente maximale donnée.
      let mg = 0;
      for (let i = 0; i < this.n; i++) mg = Math.max(mg, Math.abs(this.rawGrade(i)));
      this.heightScale = mg > 0 ? maxGrade / mg : 1;
      this.bridge = new Uint8Array(this.n);
      this.cobbles = new Uint8Array(this.n);
    }
    let minY = Infinity;
    let maxY = -Infinity;
    let climb = 0;
    for (let i = 0; i < this.n; i++) {
      this.y[i] *= this.heightScale;
      minY = Math.min(minY, this.y[i]);
      maxY = Math.max(maxY, this.y[i]);
    }
    let maxG = 0;
    for (let i = 0; i < this.n; i++) {
      this.grade[i] = this.rawGrade(i);
      maxG = Math.max(maxG, Math.abs(this.grade[i]));
      const dy = i + 1 < this.n || this.closed ? this.y[(i + 1) % this.n] - this.y[i] : 0;
      if (dy > 0) climb += dy;
    }
    // Montagne : relief déjà marqué, l'accentuer ferait des falaises (Alpe d'Huez, Ventoux).
    // 0.13.18 : aussi d'après le relief autour du tracé (une route plate au bord d'un lac de
    // montagne gardait ×2,1 : la montagne d'en face devenait une paroi, Aiguebelette).
    if (real) {
      const around = reliefRange(real, this.x, this.z, this.n);
      this.flat = around < FLAT_M;
      const range = Math.max(maxY - minY, around);
      this.vis = THREE.MathUtils.clamp(VISUAL_RELIEF - ((range - 150) / 300) * 0.9, 1.2, VISUAL_RELIEF);
      // Paris (0.18.4) : immeubles hauts et rues réelles ; la butte Montmartre exagérée ×2,1 devenait une falaise.
      if (real?.style === 'paris') this.vis = Math.min(this.vis, 1.3);
    }
    for (let i = 0; i < this.n; i++) this.y[i] *= this.vis;
    this.minY = minY * this.vis;
    this.maxY = maxY * this.vis;
    this.climb = climb;
    this.maxGrade = maxG;
  }

  /** Altitude réelle (m) à une distance donnée. */
  alt(d: number): number {
    return this.at(d).y / this.vis;
  }

  /**
   * Tronçons parcourus deux fois (aller-retour, départ sur une antenne) : le lissage donne deux
   * altitudes différentes au même endroit, et une chaussée recouvre l'autre (cycliste enfoui,
   * captures du Cap Ferrat). Là où le tracé repasse à moins de 12 m, on prend la moyenne.
   */
  private raw: Float32Array | null = null;
  private matchOverlaps(): void {
    const n = this.n;
    const cell = 12;
    const grid = new Map<number, number[]>();
    const key = (gx: number, gz: number) => gx * 100003 + gz;
    for (let i = 0; i < n; i++) {
      const k = key(Math.floor(this.x[i] / cell), Math.floor(this.z[i] / cell));
      const l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    }
    const src = Float32Array.from(this.y);
    const delta = new Float32Array(n);
    const far = Math.ceil(60 / this.ds);
    for (let i = 0; i < n; i++) {
      const gx = Math.floor(this.x[i] / cell);
      const gz = Math.floor(this.z[i] / cell);
      let wsum = 0;
      let ysum = 0;
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          for (const j of grid.get(key(gx + a, gz + b)) ?? []) {
            const g = this.closed ? Math.min(Math.abs(i - j), n - Math.abs(i - j)) : Math.abs(i - j);
            if (g < far) continue;
            const d = Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j]);
            // Pont ou tunnel : les deux routes se croisent à des hauteurs différentes.
            // Lacets : les deux branches d'une épingle sont proches mais pas à la même altitude.
            const raw = this.raw;
            // Poids progressifs (distance, écart d'altitude mesurée, écart le long du tracé) : un
            // voisin qui entre ou sort d'un coup crée une marche dans le profil (pente de 60 %).
            const w =
              (1 - THREE.MathUtils.smoothstep(d, 4, 12)) *
              (raw ? 1 - THREE.MathUtils.smoothstep(Math.abs(raw[i] - raw[j]), 2, 5) : 1) *
              THREE.MathUtils.smoothstep(g * this.ds, 60, 140);
            if (w > 0 && !this.bridge[i] && !this.bridge[j]) {
              wsum += w;
              ysum += w * src[j];
            }
          }
        }
      }
      if (wsum > 0) {
        // Plusieurs points voisins de l'autre passage : on en fait la moyenne pondérée.
        const other = ysum / wsum;
        const w = Math.min(1, wsum / 1.5);
        delta[i] = ((other - src[i]) / 2) * w;
      }
    }
    // Correction étalée le long du tracé (±30 m) : là où deux routes se séparent en biais, le poids
    // tombe en quelques mètres et la correction appliquée telle quelle ferait une marche.
    const half = Math.max(1, Math.round(30 / this.ds));
    for (let pass = 0; pass < 2; pass++) this.boxFilter(delta, half);
    for (let i = 0; i < n; i++) this.y[i] = src[i] + delta[i];
  }

  /** Indice d'origine (point de `route`) de chaque échantillon d'un parcours réel. */
  private routeIdx: Float32Array | null = null;

  /** Premier échantillon au point d'origine `p` de `route` ou après (ponts, pavés, rues étroites). */
  sampleOf(p: number): number {
    const src = this.routeIdx;
    if (!src) return 0;
    let lo = 0;
    let hi = this.n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (src[mid] < p) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Aller-retour : un creux retiré sur un passage l'est aussi sur l'autre (même lieu, même altitude
   * mesurée). Sinon les deux sens n'étaient plus à la même hauteur (gravel de l'Aigoual : 13 m).
   */
  private mirrorDespike(measured: Float32Array): void {
    const cell = 4;
    const grid = new Map<number, number[]>();
    const key = (gx: number, gz: number) => gx * 100003 + gz;
    const far = Math.ceil(60 / this.ds);
    const fixed = Float32Array.from(this.y);
    for (let i = 0; i < this.n; i++) {
      if (Math.abs(fixed[i] - measured[i]) < 0.5) continue;
      const k = key(Math.floor(this.x[i] / cell), Math.floor(this.z[i] / cell));
      const l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    }
    if (!grid.size) return;
    for (let j = 0; j < this.n; j++) {
      // Le passage le plus corrigé fait foi.
      const own = Math.abs(fixed[j] - measured[j]);
      const gx = Math.floor(this.x[j] / cell);
      const gz = Math.floor(this.z[j] / cell);
      let best = 3;
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          for (const i of grid.get(key(gx + a, gz + b)) ?? []) {
            const g = this.closed ? Math.min(Math.abs(i - j), this.n - Math.abs(i - j)) : Math.abs(i - j);
            const d = Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j]);
            if (g >= far && d < best && Math.abs(measured[i] - measured[j]) < 3 && Math.abs(fixed[i] - measured[i]) > own) {
              best = d;
              this.y[j] = fixed[i];
            }
          }
        }
      }
    }
  }

  /**
   * 0.23.66 : après le lissage, il restait 1 à 2 m entre deux passages sur la même chaussée (le
   * cycliste s'enfonçait dans le ruban de l'autre). Axes à moins de 3,5 m : hauteur moyenne des
   * deux, raccordée en rampe sur 25 m de part et d'autre.
   */
  private sealOverlaps(): void {
    const n = this.n;
    const cell = 4;
    const grid = new Map<number, number[]>();
    const key = (gx: number, gz: number) => gx * 100003 + gz;
    for (let i = 0; i < n; i++) {
      const k = key(Math.floor(this.x[i] / cell), Math.floor(this.z[i] / cell));
      const l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    }
    const far = Math.ceil(60 / this.ds);
    const delta = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (this.bridge[i]) continue;
      const gx = Math.floor(this.x[i] / cell);
      const gz = Math.floor(this.z[i] / cell);
      let best = 3.5;
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          for (const j of grid.get(key(gx + a, gz + b)) ?? []) {
            const g = this.closed ? Math.min(Math.abs(i - j), n - Math.abs(i - j)) : Math.abs(i - j);
            const d = Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j]);
            if (g >= far && d < best && !this.bridge[j] && Math.abs(this.y[i] - this.y[j]) < 3) {
              best = d;
              delta[i] = (this.y[j] - this.y[i]) / 2;
            }
          }
        }
      }
    }
    const reach = Math.max(1, Math.round(25 / this.ds));
    const out = Float32Array.from(delta);
    for (let i = 0; i < n; i++) {
      if (!delta[i]) continue;
      for (let k = -reach; k <= reach; k++) {
        const j = this.idx(i + k);
        const v = delta[i] * (1 - Math.abs(k) / (reach + 1));
        if (!delta[j] && Math.abs(v) > Math.abs(out[j])) out[j] = v;
      }
    }
    for (let i = 0; i < n; i++) this.y[i] += out[i];
  }

  /** Indice voisin : modulo n en boucle, borné aux extrémités en aller simple. */
  idx(i: number): number {
    const n = this.n;
    return this.closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i));
  }

  /** Moyenne glissante sur ±half échantillons (extrémités répétées en aller simple). */
  private boxFilter(arr: Float32Array, half: number): void {
    const n = this.n;
    const src = Float32Array.from(arr);
    let sum = 0;
    for (let j = -half; j <= half; j++) sum += src[this.idx(j)];
    for (let i = 0; i < n; i++) {
      arr[i] = sum / (2 * half + 1);
      sum += src[this.idx(i + half + 1)] - src[this.idx(i - half)];
    }
  }

  private smooth(half: number): void {
    this.boxFilter(this.y, half);
  }

  private rawGrade(i: number): number {
    const a = this.idx(i - 1);
    const b = this.idx(i + 1);
    return ((this.y[b] - this.y[a]) / ((b - a) * this.ds)) * 100;
  }

  /** Hauteur du relief naturel mise à la même échelle que la route (grille mesurée si parcours réel). */
  terrain(x: number, z: number): number {
    const r = this.real;
    if (!r) return naturalHeight(x, z) * this.heightScale * this.vis;
    const g = r.relief;
    const gx = Math.min(g.nx - 1.001, Math.max(0, (x - g.x0) / g.maille));
    const gz = Math.min(g.nz - 1.001, Math.max(0, (z - g.z0) / g.maille));
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const H = r.heights;
    const a = H[j * g.nx + i] + (H[j * g.nx + i + 1] - H[j * g.nx + i]) * fx;
    const b = H[(j + 1) * g.nx + i] + (H[(j + 1) * g.nx + i + 1] - H[(j + 1) * g.nx + i]) * fx;
    const fine = r.fine ? fineAt(r.fine, x, z) : 0;
    return (g.base + (a + (b - a) * fz) / 10 + fine) * this.vis;
  }

  /** Nature du sol (parcours réel : masque tiré de la photo aérienne). */
  surface(x: number, z: number): Surface | undefined {
    const r = this.real;
    if (!r?.mask) return undefined;
    const g = r.relief;
    const u = (x - g.x0) / ((g.nx - 1) * g.maille);
    const v = (z - g.z0) / ((g.nz - 1) * g.maille);
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 'champ';
    const { w, h, data } = r.mask;
    const o = (Math.floor(v * h) * w + Math.floor(u * w)) * 4;
    if (data[o + 1] > 127) return 'eau';
    if (data[o] > 127) return 'foret';
    if (data[o + 2] > 127) return 'bati';
    if (data[o] >= 6) return 'vigne';
    return 'champ';
  }

  /** Vigne (BD TOPO, 0.6.21) : code de la parcelle (8–108, 0 hors vigne). Sens des rangs : `vineAngle`. */
  vineCode(x: number, z: number): number {
    const r = this.real;
    if (!r?.mask) return 0;
    const g = r.relief;
    const u = (x - g.x0) / ((g.nx - 1) * g.maille);
    const v = (z - g.z0) / ((g.nz - 1) * g.maille);
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
    const { w, h, data } = r.mask;
    const o = (Math.floor(v * h) * w + Math.floor(u * w)) * 4;
    const red = data[o];
    return red >= 6 && red <= 127 && data[o + 1] <= 127 && data[o + 2] <= 127 ? red : 0;
  }

  /** Point du parcours à une distance donnée (m), avec interpolation. */
  private bends: { bike: { fwd: Float32Array; back: Float32Array }; car: { fwd: Float32Array; back: Float32Array } } | null = null;
  /**
   * Vitesse limite (m/s) à la distance `d` d'après les virages qui arrivent (0.19.2, `app/bends.ts`) :
   * `dir` +1 dans le sens du parcours, −1 à rebours ; règle du vélo ou de la voiture.
   */
  bendLimit(d: number, dir: number, who: 'bike' | 'car'): number {
    if (!this.bends) {
      const r = bendRadii(this.x, this.z, this.ds, this.closed);
      this.bends = { bike: bendLimits(r, this.ds, this.closed, BIKE_RULE), car: bendLimits(r, this.ds, this.closed, CAR_RULE) };
    }
    const b = this.bends[who];
    return limitAt(dir >= 0 ? b.fwd : b.back, this.ds, this.closed, d);
  }

  at(d: number, out: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 }): CoursePoint {
    const n = this.n;
    const u = ((((d % this.length) + this.length) % this.length) / this.ds);
    const i = this.closed ? Math.floor(u) % n : Math.min(n - 2, Math.floor(u));
    const j = this.closed ? (i + 1) % n : i + 1;
    const f = this.closed ? u - Math.floor(u) : Math.min(1, u - i);
    out.x = this.x[i] + (this.x[j] - this.x[i]) * f;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * f;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * f;
    out.grade = this.grade[i] + (this.grade[j] - this.grade[i]) * f;
    // Ralentisseurs (0.8.49) : la chaussée se soulève sous les roues (cycliste, autres cyclistes, voitures).
    if (this.bumps.length) out.y += bumpAt(this.bumps, u * this.ds, this.length);
    // Direction continue (pas de paliers d'un échantillon à l'autre) : différence des positions à ±4 m.
    const ax = this.px(u - 2);
    const az = this.pz(u - 2);
    const dx = this.px(u + 2) - ax;
    const dz = this.pz(u + 2) - az;
    const l = Math.hypot(dx, dz) || 1;
    out.dx = dx / l;
    out.dz = dz / l;
    return out;
  }

  private px(u: number): number {
    return this.lerp(this.x, u);
  }

  private pz(u: number): number {
    return this.lerp(this.z, u);
  }

  private lerp(arr: Float32Array, u: number): number {
    const n = this.n;
    if (!this.closed) {
      // Aller simple : extrapolation linéaire au-delà des extrémités (direction continue).
      const i = Math.min(n - 2, Math.max(0, Math.floor(u)));
      return arr[i] + (arr[i + 1] - arr[i]) * (u - i);
    }
    const f = Math.floor(u);
    const i = ((f % n) + n) % n;
    const j = (i + 1) % n;
    return arr[i] + (arr[j] - arr[i]) * (u - f);
  }

  /** Pente moyenne sur les `ahead` mètres à venir. */
  gradeAhead(d: number, ahead: number): number {
    const a = this.at(d).y;
    const b = this.at(d + ahead).y;
    return ((b - a) / ahead) * 100;
  }
}

let shared: Course | null = null;
/** Parcours partagé (monde 3D et physique). */
export function course(): Course {
  if (!shared) shared = new Course();
  return shared;
}

/** Parcours proposés : la boucle inventée et les parcours réels construits par l'outil. */
export interface CourseInfo {
  id: string;
  nom: string;
  /** Lieu (département) ou « parcours inventé ». */
  lieu: string;
  meta: string;
  /** Longueur du tour (km) et dénivelé positif (m), pour la durée estimée et les filtres. */
  km: number;
  dplus: number;
  /** Aller simple (pas de tours possibles). */
  aller?: boolean;
}

export const COURSES: CourseInfo[] = [
  { id: 'collines', nom: 'Boucle des Collines', lieu: 'parcours inventé', meta: 'parcours inventé · 11,4 km', km: 11.4, dplus: 130 },
  { id: 'graves', nom: 'Les Graves : Castres, La Brède, Saint-Morillon', lieu: 'Gironde', meta: 'Gironde · vignes et pins · 24 km · 130 m D+', km: 24, dplus: 130 },
  { id: 'bordeaux', nom: 'Bordeaux, les quais et les ponts', lieu: 'Gironde', meta: 'Gironde · ville · 6,8 km · plat', km: 6.8, dplus: 25 },
  { id: 'aiguebelette', nom: "Tour du lac d'Aiguebelette", lieu: 'Savoie', meta: 'Savoie · 16,8 km · 95 m D+', km: 16.8, dplus: 95 },
  { id: 'annecy', nom: "Tour du lac d'Annecy", lieu: 'Haute-Savoie', meta: 'Haute-Savoie · 37,4 km · 245 m D+', km: 37.4, dplus: 245 },
  { id: 'cap-ferrat', nom: "Presqu'île du Cap Ferrat", lieu: 'Alpes-Maritimes', meta: 'Alpes-Maritimes · bord de mer · 12,6 km', km: 12.6, dplus: 215 },
  { id: 'paladru', nom: 'Tour du lac de Paladru', lieu: 'Isère', meta: 'Isère · 17,7 km · 255 m D+', km: 17.7, dplus: 255 },
  { id: 'ventoux', nom: 'Mont Ventoux, Bédoin – Malaucène', lieu: 'Vaucluse', meta: 'Vaucluse · 54 km · 1 780 m D+', km: 54, dplus: 1780 },
  { id: 'alpe-huez', nom: "L'Alpe d'Huez et ses 21 virages", lieu: 'Isère', meta: 'Isère · 44,5 km · 1 235 m D+ · col', km: 44.5, dplus: 1235 },
  { id: 'oisans', nom: 'La plaine de l’Oisans, entre les parois', lieu: 'Isère', meta: 'Isère · fond de vallée presque plat · 16,3 km · 40 m D+', km: 16.3, dplus: 41 },
  { id: 'campan', nom: 'La vallée de Campan, depuis Bagnères-de-Bigorre', lieu: 'Hautes-Pyrénées', meta: 'Hautes-Pyrénées · vallée en pente douce · 12,8 km · 122 m D+', km: 12.8, dplus: 122 },
  { id: 'sarlat', nom: 'Sarlat-la-Canéda, la traversée de la vieille ville', lieu: 'Dordogne', meta: 'Dordogne · vieille ville et collines · 11,4 km · 239 m D+', km: 11.4, dplus: 239 },
  { id: 'ile-de-re', nom: 'Île de Ré, de Saint-Martin à Ars', lieu: 'Charente-Maritime', meta: 'Charente-Maritime · plat · bord de mer', km: 35.6, dplus: 50 },
  // 0.7.0 (relais) : parcours accessibles, surtout plats ou vallonnés.
  { id: 'arcachon', nom: "Bassin d'Arcachon, jusqu'à la dune du Pilat", lieu: 'Gironde', meta: 'Gironde · bord de mer et pins · 10,8 km · 85 m D+', km: 10.8, dplus: 85, aller: true },
  { id: 'saint-emilion', nom: 'Saint-Émilion et ses coteaux', lieu: 'Gironde', meta: 'Gironde · vignes · 17,3 km · 135 m D+', km: 17.3, dplus: 135 },
  { id: 'lacanau', nom: 'Lacanau et Carcans, lacs et forêt de pins', lieu: 'Gironde', meta: 'Gironde · lacs et pins · 40,5 km · 70 m D+', km: 40.5, dplus: 70, aller: true },
  { id: 'medoc', nom: 'Médoc, la route des châteaux', lieu: 'Gironde', meta: 'Gironde · vignes et châteaux · 58,6 km · 205 m D+', km: 58.6, dplus: 205 },
  { id: 'loire', nom: 'Amboise et Chenonceau, bords de Loire', lieu: 'Indre-et-Loire', meta: 'Indre-et-Loire · forêt et châteaux · 28,3 km · 265 m D+', km: 28.3, dplus: 265 },
  { id: 'alsace', nom: "Route des vins d'Alsace, de Ribeauvillé à Kaysersberg", lieu: 'Haut-Rhin', meta: 'Haut-Rhin · vignes et villages · 17,6 km · 240 m D+', km: 17.6, dplus: 240, aller: true },
  { id: 'luberon', nom: 'Luberon : Gordes, Roussillon, Goult', lieu: 'Vaucluse', meta: 'Vaucluse · villages perchés · 24,1 km · 445 m D+', km: 24.1, dplus: 445 },
  { id: 'cote-basque', nom: 'Côte basque, de Biarritz à Guéthary', lieu: 'Pyrénées-Atlantiques', meta: 'Pyrénées-Atlantiques · bord de mer · 12,8 km · 205 m D+', km: 12.8, dplus: 205, aller: true },
  { id: 'camargue', nom: "Camargue, des Saintes-Maries aux étangs", lieu: 'Bouches-du-Rhône', meta: 'Bouches-du-Rhône · étangs · 16,2 km · plat', km: 16.2, dplus: 5, aller: true },
  { id: 'piste-arcachon', nom: 'Piste cyclable de Saint-Selve à Arcachon', lieu: 'Gironde', meta: 'Gironde · voie verte dans les pins · 88,9 km · 195 m D+', km: 88.9, dplus: 195, aller: true },
  { id: 'dordogne', nom: 'Vallée de la Dordogne, Beynac et La Roque-Gageac', lieu: 'Dordogne', meta: 'Dordogne · rivière et châteaux · 18,4 km · 165 m D+', km: 18.4, dplus: 165 },
  // 0.15.0 : quinze parcours de plus, partout en France.
  { id: 'montmartre', nom: 'Paris, la butte Montmartre', lieu: 'Paris', meta: 'Paris · Pigalle, rue Lepic, place du Tertre, Sacré-Cœur · 3,6 km · 65 m D+', km: 3.6, dplus: 65 },
  { id: 'paris', nom: 'Paris, de l\'Arc de Triomphe à la tour Eiffel', lieu: 'Paris', meta: 'Paris · Champs-Élysées, Concorde, quais de Seine · 9,5 km · 65 m D+', km: 9.5, dplus: 65 },
  { id: 'chevreuse', nom: 'Vallée de Chevreuse', lieu: 'Yvelines', meta: 'Yvelines · châteaux et forêts · 16,6 km · 180 m D+', km: 16.6, dplus: 180 },
  { id: 'granit-rose', nom: 'Côte de Granit rose, Ploumanac\'h', lieu: 'Côtes-d\'Armor', meta: 'Côtes-d\'Armor · rochers roses et phare · 16,8 km · 195 m D+', km: 16.8, dplus: 195 },
  { id: 'carnac', nom: 'Carnac et La Trinité-sur-Mer', lieu: 'Morbihan', meta: 'Morbihan · menhirs et plages · 17,1 km · 120 m D+', km: 17.1, dplus: 120 },
  { id: 'arenberg', nom: 'Trouée d\'Arenberg', lieu: 'Nord', meta: 'Nord · pavés et chevalements · 11,2 km · 35 m D+', km: 11.2, dplus: 35 },
  { id: 'cote-opale', nom: 'Côte d\'Opale, cap Blanc-Nez et cap Gris-Nez', lieu: 'Pas-de-Calais', meta: 'Pas-de-Calais · falaises · 20,1 km · 315 m D+', km: 20.1, dplus: 315, aller: true },
  { id: 'mont-saint-michel', nom: 'Baie du Mont-Saint-Michel', lieu: 'Manche', meta: 'Manche · polders et abbaye · 18,5 km · 70 m D+', km: 18.5, dplus: 70 },
  { id: 'etretat', nom: 'Falaises d\'Étretat', lieu: 'Seine-Maritime', meta: 'Seine-Maritime · falaises et valleuses · 13,4 km · 155 m D+', km: 13.4, dplus: 155 },
  { id: 'champagne', nom: 'Montagne de Reims, coteaux d\'Aÿ', lieu: 'Marne', meta: 'Marne · vignes de Champagne · 21,6 km · 205 m D+', km: 21.6, dplus: 205 },
  { id: 'bourgogne', nom: 'Route des Grands Crus', lieu: 'Côte-d\'Or', meta: 'Côte-d\'Or · vignes de Bourgogne · 12,2 km · 70 m D+', km: 12.2, dplus: 70, aller: true },
  { id: 'tourmalet', nom: 'Col du Tourmalet par Barèges', lieu: 'Hautes-Pyrénées', meta: 'Hautes-Pyrénées · col mythique · 19,4 km · 1420 m D+', km: 19.4, dplus: 1420, aller: true },
  { id: 'planche-belles-filles', nom: 'La Planche des Belles Filles', lieu: 'Haute-Saône', meta: 'Haute-Saône · arrivée au sommet · 22,2 km · 645 m D+', km: 22.2, dplus: 645, aller: true },
  { id: 'aubisque-ossau', nom: "Vitesse : col d'Aubisque et vallée d'Ossau", lieu: 'Pyrénées-Atlantiques', meta: 'Pyrénées-Atlantiques · longue descente puis vallée · 27,7 km · 45 m D+', km: 27.7, dplus: 45, aller: true },
  { id: 'cotentin-moulin', nom: 'Cotentin, le moulin à vent et Carteret', lieu: 'Manche', meta: 'Manche · bocage, moulin et mer · 30 km · 280 m D+', km: 30, dplus: 280 },
  { id: 'lyon', nom: 'Lyon, Fourvière et la Croix-Rousse', lieu: 'Rhône', meta: 'Rhône · ville et collines · 13,9 km · 250 m D+', km: 13.9, dplus: 250 },
  { id: 'verdon', nom: 'Gorges du Verdon, la route des Crêtes', lieu: 'Alpes-de-Haute-Provence', meta: 'Alpes-de-Haute-Provence · belvédères · 28,4 km · 780 m D+', km: 28.4, dplus: 780 },
  // 0.21.0 : parcours gravel (rubrique à part, vélo gravel monté d'office), surtout sur chemins de terre.
  { id: 'gravel-landes', nom: 'Gravel en forêt des Landes', lieu: 'Gironde', meta: 'Gironde · chemins de sable dans les pins autour d’Hostens · 32,8 km · 65 m D+', km: 32.8, dplus: 65 },
  { id: 'gravel-vercors', nom: 'Gravel en montagne : forêt de Lente', lieu: 'Drôme', meta: 'Drôme · chemins forestiers du Vercors · 23,6 km · 655 m D+', km: 23.6, dplus: 655 },
  { id: 'gravel-donon', nom: 'Gravel dans les Vosges : massif du Donon', lieu: 'Bas-Rhin', meta: 'Bas-Rhin · longue boucle sous les sapins · 53,7 km · 1 800 m D+', km: 53.7, dplus: 1800 },
  { id: 'vtt-autrans', nom: 'VTT en montagne : forêts d’Autrans', lieu: 'Isère', meta: 'Isère · sentiers et chemins du Vercors · 23,8 km · 790 m D+', km: 23.8, dplus: 790 },
  { id: 'vtt-emparis', nom: 'VTT en haute montagne : Emparis face à la Meije', lieu: 'Oisans', meta: 'Isère · pistes d’alpage à 2 400 m · 21,7 km · 1 230 m D+', km: 21.7, dplus: 1230 },
  { id: 'gravel-aigoual', nom: 'Gravel dans les Cévennes : mont Aigoual', lieu: 'Gard', meta: 'Gard · pistes forestières et crêtes · 46,8 km · 1 590 m D+', km: 46.8, dplus: 1590 },
  { id: 'piana', nom: 'Les calanches de Piana', lieu: 'Corse-du-Sud', meta: 'Corse-du-Sud · corniche de granit rouge · 11,8 km · 490 m D+', km: 11.8, dplus: 490, aller: true },
  // 0.23.77 : sept parcours de plus (Oléron, Flandres, Somme, Alsace, Méditerranée).
  { id: 'oleron', nom: 'Île d\'Oléron, du Château à La Cotinière', lieu: 'Charente-Maritime', meta: 'Charente-Maritime · citadelle, port et pins · 39,3 km · 70 m D+', km: 39.3, dplus: 70 },
  { id: 'flandres', nom: 'Monts de Flandre, de Cassel à Bailleul', lieu: 'Nord', meta: 'Nord · monts et moulins · 27,2 km · 335 m D+', km: 27.2, dplus: 335, aller: true },
  { id: 'baie-somme', nom: 'Baie de Somme, de Saint-Valery à Quend', lieu: 'Somme', meta: 'Somme · baie et dunes · 31,4 km · 55 m D+', km: 31.4, dplus: 55, aller: true },
  { id: 'strasbourg', nom: 'Strasbourg, de la Petite France à l’Orangerie', lieu: 'Bas-Rhin', meta: 'Bas-Rhin · cathédrale et colombages · 12,6 km · 30 m D+', km: 12.6, dplus: 30 },
  { id: 'colmar', nom: 'Colmar et le vignoble, par Eguisheim', lieu: 'Haut-Rhin', meta: 'Haut-Rhin · villages alsaciens et vignes · 24,6 km · 200 m D+', km: 24.6, dplus: 200 },
  { id: 'marseille', nom: 'Marseille, du Vieux-Port aux Goudes', lieu: 'Bouches-du-Rhône', meta: 'Bouches-du-Rhône · Bonne Mère et Corniche · 14,6 km · 220 m D+', km: 14.6, dplus: 220, aller: true },
  { id: 'nice', nom: 'Nice, de la Promenade des Anglais à Èze', lieu: 'Alpes-Maritimes', meta: 'Alpes-Maritimes · Grande Corniche et village perché · 16,9 km · 570 m D+', km: 16.9, dplus: 570, aller: true },
];

const KEY = 'riderbike.parcours';

export function savedCourseId(): string {
  const id = localStorage.getItem(KEY);
  return COURSES.some((c) => c.id === id) ? id! : 'collines';
}

/** Remplace le parcours partagé (Balade libre, 0.9.0 : un tronçon à la fois). */
export function setCourse(c: Course): void {
  shared = c;
}

let loading: Promise<Course> | null = null;
let loadingId = '';

/** Charge et active un parcours (réel : fichiers dans public/parcours/<id>/). */
export function useCourse(id: string): Promise<Course> {
  if (shared && !shared.real?.ouvert && (shared.real?.id ?? 'collines') === id) return Promise.resolve(shared);
  if (loading && loadingId === id) return loading;
  loadingId = id;
  loading = (async () => {
    let c: Course;
    if (id === 'collines') c = new Course();
    else {
      const base = `${import.meta.env.BASE_URL}parcours/${id}/`;
      const [data, bin] = await Promise.all([
        fetch(`${base}parcours.json`).then((r) => {
          if (!r.ok) throw new Error(`parcours ${id} introuvable (${r.status})`);
          return r.json() as Promise<RealCourseData>;
        }),
        fetch(`${base}relief.bin`).then((r) => r.arrayBuffer()),
      ]);
      const real: RealCourse = { ...data, heights: new Uint16Array(bin) };
      try {
        const img = await createImageBitmap(await (await fetch(`${base}masque.png`)).blob());
        const cv = document.createElement('canvas');
        cv.width = img.width;
        cv.height = img.height;
        const g = cv.getContext('2d')!;
        g.drawImage(img, 0, 0);
        real.mask = { w: img.width, h: img.height, data: g.getImageData(0, 0, img.width, img.height).data };
      } catch {
        /* sans masque : sol uniforme */
      }
      if (SEA_COURSES.has(id)) {
        real.mer = true;
        addSea(real);
      }
      try {
        const r = await fetch(`${base}batiments.bin`);
        if (r.ok) real.buildings = parseBuildings(await r.arrayBuffer());
      } catch {
        /* pas de bâtiments réels : hameaux tirés du masque */
      }
      if (real.lidar) {
        try {
          const r = await fetch(`${base}lidar.bin`);
          if (r.ok) real.trees = parseLidar(await r.arrayBuffer(), real.buildings);
        } catch {
          /* sans LiDAR : toits et arbres générés */
        }
      }
      if (real.horizon) {
        try {
          const r = await fetch(`${base}horizon.bin`);
          if (r.ok) real.horizonHeights = new Uint16Array(await r.arrayBuffer());
        } catch {
          /* sans horizon réel : montagnes génériques */
        }
      }
      if (real.relief_fin) {
        try {
          real.fine = await loadFine(`${base}relief-fin.bin.gz`);
        } catch {
          /* sans relief fin */
        }
      }
      if (real.haies) {
        try {
          const r = await fetch(`${base}haies.bin`);
          if (r.ok) real.hedges = parseHedges(await r.arrayBuffer());
        } catch {
          /* sans haies champêtres */
        }
      }
      if (real.rues) {
        try {
          const r = await fetch(`${base}rues.bin`);
          if (r.ok) real.streets = parseStreets(await r.arrayBuffer());
        } catch {
          /* sans rues voisines */
        }
      }
      if (real.clotures) {
        try {
          const r = await fetch(`${base}clotures.bin`);
          if (r.ok) real.fences = parseFences(await r.arrayBuffer());
        } catch {
          /* sans clôtures */
        }
      }
      trimSpur(real);
      c = new Course(1, 1750, 7, real);
    }
    shared = c;
    localStorage.setItem(KEY, id);
    loading = null;
    return c;
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** Longest seam spur removed (route points, ≈ 10 m each). Longer ones are real out-and-back roads. */
export const SPUR_MAX = 16;

/**
 * Boucle : l'itinéraire IGN part parfois d'un point à quelques mètres de la route, y va, puis y
 * revient à la fin (petit aller-retour sur la ligne : le cycliste faisait demi-tour sous l'arche).
 * Retire ce crochet (au plus `SPUR_MAX` points) et décale `ponts` et `etroit` (indices de la route).
 * Rend le nombre de points retirés au début.
 */
export function trimSpur(real: Pick<RealCourseData, 'route' | 'ponts' | 'etroit' | 'ouvert' | 'paves' | 'terre'>): number {
  const r = real.route;
  const n = r.x.length;
  if (real.ouvert || n < 40) return 0;
  const d = (a: number, b: number) => Math.hypot(r.x[a] - r.x[b], r.z[a] - r.z[b]);
  if (d(0, n - 1) > 3 * (r.pas || 10)) return 0;
  let k = 0;
  while (k < SPUR_MAX + 1 && d(k + 1, n - 1 - k) < 8) k++;
  if (k === 0 || k > SPUR_MAX) return 0;
  // Nouveau départ p[k], nouvelle fin p[n − k] ; ce dernier est retiré s'il double le départ.
  let end = n - k;
  if (d(k, end) < 4) end--;
  const keep = (a: number[]) => a.slice(k, end + 1);
  r.x = keep(r.x);
  r.z = keep(r.z);
  r.y = keep(r.y);
  const m = r.x.length;
  // Plages bornées, jamais retirées : `ponts_type` suit l'ordre de `ponts`.
  const shift = (rs?: [number, number][]) => rs?.map(([a, b]) => [Math.max(0, a - k), Math.max(0, Math.min(m - 1, b - k))] as [number, number]);
  if (real.ponts) real.ponts = shift(real.ponts);
  if (real.etroit) real.etroit = shift(real.etroit);
  if (real.paves) real.paves = shift(real.paves);
  if (real.terre) real.terre = shift(real.terre);
  return k;
}

/** Pente au-delà de laquelle une fenêtre de 100 m est examinée (%). */
export const SPIKE_LIMIT = 16;

/**
 * Retire les creux et les bosses impossibles du profil (0.22.12) : là où la pente sur 100 m dépasse
 * `limit`, la zone est élargie (jusqu'à 200 m de part et d'autre) jusqu'à ce que la droite entre ses
 * deux bouts ait une pente ≤ 0,5 × `limit` et que le profil s'en écarte d'au moins 6 m ; la zone
 * est alors remplacée par cette droite. Une vraie rampe (la droite reste raide) est gardée.
 * Rend les zones remplacées [début, fin] (indices).
 */
export function despike(y: Float32Array | number[], ds: number, closed: boolean, limit = SPIKE_LIMIT): [number, number][] {
  const n = y.length;
  const w = Math.max(1, Math.round(100 / ds));
  const ext = Math.round(200 / ds);
  if (n < 3 * w) return [];
  const at = (i: number) => (closed ? ((i % n) + n) % n : i);
  const ok = (i: number) => closed || (i >= 0 && i < n);
  const gradeAt = (i: number) => ((y[at(i + w)] - y[at(i)]) / (w * ds)) * 100;
  const kept = new Uint8Array(n);
  const zones: [number, number][] = [];
  const last = closed ? n : n - w;
  for (let iter = 0; iter < 400; iter++) {
    let worst = -1;
    let wg = limit;
    for (let i = 0; i < last; i++) {
      if (kept[i]) continue;
      const g = Math.abs(gradeAt(i));
      if (g > wg) {
        wg = g;
        worst = i;
      }
    }
    if (worst < 0) break;
    let done = false;
    for (let e = 0; e <= ext && !done; e += Math.max(1, Math.round(w / 4))) {
      const a = worst - e;
      const b = worst + w + e;
      if (!ok(a) || !ok(b) || b - a >= n) break;
      const ya = y[at(a)];
      const yb = y[at(b)];
      if ((Math.abs(yb - ya) / ((b - a) * ds)) * 100 > limit * 0.75) continue;
      let dev = 0;
      for (let i = a + 1; i < b; i++) dev = Math.max(dev, Math.abs(y[at(i)] - (ya + ((yb - ya) * (i - a)) / (b - a))));
      if (dev < 6) continue;
      for (let i = a + 1; i < b; i++) y[at(i)] = ya + ((yb - ya) * (i - a)) / (b - a);
      zones.push([at(a), at(b)]);
      done = true;
    }
    if (!done) kept[worst] = 1;
  }
  return zones;
}

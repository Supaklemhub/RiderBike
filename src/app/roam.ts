// RiderBike — Balade libre (0.9.0) : réseau routier d'une zone, carrefours et choix de direction.
// Partie pure (testée : tests/roam.test.ts). Le réseau vient de `outils/parcours/reseau.py`.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface NetEdge {
  a: number;
  b: number;
  /** Largeur de chaussée (m). */
  w: number;
  /** 0 route, 1 chemin. */
  kind: number;
  /** Importance BD TOPO (1 grand axe → 6 desserte). */
  imp: number;
  /** Points x, z à la suite, de a vers b. */
  pts: Float32Array;
  len: number;
  /** Ouvrages (version 2) : [début m, fin m, altitude début, altitude fin, position (> 0 pont, < 0 tunnel)], de a vers b. */
  spans?: number[][];
}

export interface Network {
  nx: Float32Array;
  nz: Float32Array;
  edges: NetEdge[];
  /** Arêtes touchant chaque nœud. */
  adj: number[][];
}

/** Arête parcourue dans un sens. */
export interface DirEdge {
  e: number;
  fwd: boolean;
}

/** Lit reseau.bin (voir l'outil). */
export function parseNetwork(buf: ArrayBuffer): Network {
  const a = new Int16Array(buf);
  const two = (i: number) => (a[i] & 0xffff) + a[i + 1] * 65536;
  const ver = a[0];
  if (ver !== 1 && ver !== 2) throw new Error('réseau : version inconnue');
  const N = two(1);
  const E = two(3);
  let o = 5;
  const nx = new Float32Array(N);
  const nz = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    nx[i] = a[o++] / 2;
    nz[i] = a[o++] / 2;
  }
  const edges: NetEdge[] = [];
  const adj: number[][] = Array.from({ length: N }, () => []);
  for (let k = 0; k < E; k++) {
    const ea = two(o);
    const eb = two(o + 2);
    const w = a[o + 4] / 10;
    const kind = a[o + 5];
    const imp = a[o + 6];
    const p = a[o + 7];
    o += 8;
    const pts = new Float32Array(p * 2);
    for (let i = 0; i < p * 2; i++) pts[i] = a[o + i] / 2;
    o += p * 2;
    let len = 0;
    for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    const edge: NetEdge = { a: ea, b: eb, w, kind, imp, pts, len };
    if (ver >= 2) {
      const nb = a[o++];
      if (nb) edge.spans = [];
      for (let i = 0; i < nb; i++, o += 5) edge.spans!.push([a[o] / 2, a[o + 1] / 2, a[o + 2] / 10, a[o + 3] / 10, a[o + 4]]);
    }
    edges.push(edge);
    adj[ea].push(k);
    adj[eb].push(k);
  }
  return { nx, nz, edges, adj };
}

export function fromNode(net: Network, d: DirEdge): number {
  const e = net.edges[d.e];
  return d.fwd ? e.a : e.b;
}

export function toNode(net: Network, d: DirEdge): number {
  const e = net.edges[d.e];
  return d.fwd ? e.b : e.a;
}

/** Points de l'arête dans le sens parcouru. */
export function dirPts(net: Network, d: DirEdge): Float32Array {
  const p = net.edges[d.e].pts;
  if (d.fwd) return p;
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 2) {
    out[i] = p[p.length - 2 - i];
    out[i + 1] = p[p.length - 1 - i];
  }
  return out;
}

/** Cap (vecteur unitaire) au départ (`end` faux) ou à l'arrivée d'une arête, mesuré sur ~`span` m. */
export function heading(net: Network, d: DirEdge, end: boolean, span = 18): [number, number] {
  const p = dirPts(net, d);
  const n = p.length / 2;
  const i0 = end ? n - 1 : 0;
  const s = end ? -1 : 1;
  let i = i0;
  let L = 0;
  while (L < span && i + s >= 0 && i + s < n) {
    L += Math.hypot(p[2 * (i + s)] - p[2 * i], p[2 * (i + s) + 1] - p[2 * i + 1]);
    i += s;
  }
  let dx = p[2 * i] - p[2 * i0];
  let dz = p[2 * i + 1] - p[2 * i0 + 1];
  if (end) {
    dx = -dx;
    dz = -dz;
  }
  const m = Math.hypot(dx, dz) || 1;
  return [dx / m, dz / m];
}

/**
 * Angle signé (degrés) pour passer du cap `a` au cap `b` : positif = à droite.
 * Repère du monde : la droite du cap (dx, dz) est (−dz, dx) (voir `World`, voie croissante à droite).
 */
export function turnAngle(a: [number, number], b: [number, number]): number {
  const cross = a[0] * b[1] - a[1] * b[0];
  const dot = a[0] * b[0] + a[1] * b[1];
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

export interface Branch {
  d: DirEdge;
  /** Angle par rapport au cap d'arrivée (degrés, positif à droite). */
  angle: number;
  kind: number;
  imp: number;
  /** L'arête mène à une impasse. */
  dead: boolean;
}

/** Directions possibles au bout de `d`, de la plus à gauche à la plus à droite (sans demi-tour, sauf impasse). */
export function branches(net: Network, d: DirEdge): Branch[] {
  const node = toNode(net, d);
  const inH = heading(net, d, true);
  const out: Branch[] = [];
  for (const k of net.adj[node]) {
    const e = net.edges[k];
    const dirs: DirEdge[] = [];
    if (e.a === node) dirs.push({ e: k, fwd: true });
    if (e.b === node) dirs.push({ e: k, fwd: false });
    for (const o of dirs) {
      if (o.e === d.e && o.fwd !== d.fwd) continue; // demi-tour sur la même route
      const far = toNode(net, o);
      out.push({ d: o, angle: turnAngle(inH, heading(net, o, false)), kind: e.kind, imp: e.imp, dead: net.adj[far].length === 1 });
    }
  }
  if (!out.length) {
    // Impasse : seul le demi-tour reste.
    const e = net.edges[d.e];
    out.push({ d: { e: d.e, fwd: !d.fwd }, angle: 180, kind: e.kind, imp: e.imp, dead: false });
  }
  return out.sort((x, y) => x.angle - y.angle);
}

/** Coût de « tout droit » : angle, plus une pénalité pour les chemins, les impasses et les petites voies. */
function straightCost(b: Branch, minImp: number): number {
  return Math.abs(b.angle) + (b.kind ? 40 : 0) + (b.dead ? 70 : 0) + 6 * (b.imp - minImp);
}

/** Direction prise sans consigne : la plus droite (route plutôt que chemin, pas d'impasse). */
export function straightest(bs: Branch[]): Branch {
  const minImp = Math.min(...bs.map((b) => b.imp));
  return bs.reduce((best, b) => (straightCost(b, minImp) < straightCost(best, minImp) ? b : best));
}

/** Zone morte du guidon pour le choix au carrefour (degrés). */
export const PICK_DEAD = 6;

/**
 * Direction choisie au guidon : sans angle (ou dans la zone morte), la plus droite ; sinon celle dont
 * l'angle est le plus proche de 5 × l'angle du guidon (25° de guidon → virage à 125°), du bon côté.
 */
export function pickBranch(bs: Branch[], steerDeg: number | null): Branch {
  if (steerDeg === null || Math.abs(steerDeg) < PICK_DEAD) return straightest(bs);
  const target = Math.max(-160, Math.min(160, steerDeg * 5));
  const side = bs.filter((b) => Math.sign(b.angle) === Math.sign(steerDeg) && Math.abs(b.angle) > 12);
  const pool = side.length ? side : bs;
  return pool.reduce((best, b) => (Math.abs(b.angle - target) < Math.abs(best.angle - target) ? b : best));
}

/** Prolonge `plan` tout droit jusqu'à `meters` m après le début de l'arête `from`. */
export function extendPlan(net: Network, plan: DirEdge[], from: number, meters: number): DirEdge[] {
  const out = plan.slice();
  let ahead = 0;
  for (let i = from; i < out.length; i++) ahead += net.edges[out[i].e].len;
  let guard = 0;
  while (ahead < meters && guard++ < 400) {
    const b = straightest(branches(net, out[out.length - 1]));
    out.push(b.d);
    ahead += net.edges[b.d.e].len;
  }
  return out;
}

/** Point de départ : arête routière la plus importante touchant le nœud routier le plus proche de (x, z). */
export function startAt(net: Network, x: number, z: number): DirEdge {
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < net.nx.length; i++) {
    if (!net.adj[i].some((k) => net.edges[k].kind === 0) || net.adj[i].length < 2) continue;
    const d = (net.nx[i] - x) ** 2 + (net.nz[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  if (best < 0) return { e: 0, fwd: true };
  const ks = net.adj[best].filter((k) => net.edges[k].kind === 0);
  const k = ks.reduce((a, b) => (net.edges[b].imp < net.edges[a].imp || (net.edges[b].imp === net.edges[a].imp && net.edges[b].len > net.edges[a].len) ? b : a));
  return { e: k, fwd: net.edges[k].a === best };
}

export interface LegLine {
  x: number[];
  z: number[];
  /** Longueur brute (polyligne) à la fin de chaque arête du tronçon. */
  ends: number[];
  total: number;
  /** Ouvrages le long du tronçon : [début, fin (m), altitude début, fin, position]. */
  spans: number[][];
}

/** Polyligne d'un tronçon (arêtes à la suite, points communs fusionnés). */
export function legLine(net: Network, dirs: DirEdge[]): LegLine {
  const x: number[] = [];
  const z: number[] = [];
  const ends: number[] = [];
  const spans: number[][] = [];
  let total = 0;
  for (const d of dirs) {
    const p = dirPts(net, d);
    const e = net.edges[d.e];
    const k = total;
    for (const [d0, d1, y0, y1, pos] of e.spans ?? []) {
      spans.push(d.fwd ? [k + d0, k + d1, y0, y1, pos] : [k + e.len - d1, k + e.len - d0, y1, y0, pos]);
    }
    for (let i = 0; i < p.length; i += 2) {
      if (x.length) {
        const dd = Math.hypot(p[i] - x[x.length - 1], p[i + 1] - z[z.length - 1]);
        if (dd < 0.3) continue;
        total += dd;
      }
      x.push(p[i]);
      z.push(p[i + 1]);
    }
    ends.push(total);
  }
  spans.sort((u, v) => u[0] - v[0]);
  return { x, z, ends, total, spans };
}

/** Polyligne rééchantillonnée à pas constant (`Course` suppose des points régulièrement espacés). */
export function resample(x: number[], z: number[], step: number): { x: number[]; z: number[]; total: number } {
  let total = 0;
  for (let i = 1; i < x.length; i++) total += Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  const n = Math.max(2, Math.round(total / step) + 1);
  const ds = total / (n - 1);
  const ox: number[] = [x[0]];
  const oz: number[] = [z[0]];
  let i = 1;
  let at = 0; // distance au début du segment i − 1 → i
  for (let k = 1; k < n - 1; k++) {
    const want = k * ds;
    let seg = Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    while (at + seg < want && i < x.length - 1) {
      at += seg;
      i++;
      seg = Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
    }
    const t = seg > 0 ? Math.min(1, (want - at) / seg) : 0;
    ox.push(x[i - 1] + (x[i] - x[i - 1]) * t);
    oz.push(z[i - 1] + (z[i] - z[i - 1]) * t);
  }
  ox.push(x[x.length - 1]);
  oz.push(z[z.length - 1]);
  return { x: ox, z: oz, total };
}

/** Altitude de la chaussée sur un ouvrage à la distance `d` du tronçon, sinon null. */
export function spanAt(spans: number[][], d: number): { y: number; bridge: boolean } | null {
  for (const [d0, d1, y0, y1, pos] of spans) {
    if (d < d0) return null;
    if (d <= d1) return { y: y0 + ((y1 - y0) * (d - d0)) / Math.max(1e-6, d1 - d0), bridge: pos > 0 };
  }
  return null;
}

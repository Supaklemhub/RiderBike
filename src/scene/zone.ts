// RiderBike — zone de Balade libre (0.9.0) : données d'une zone (public/balade/<id>/, relief et masque
// du parcours de même id) et parcours d'un tronçon (`legCourse`) construit à la volée sur le réseau.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { legLine, parseNetwork, resample, spanAt, type DirEdge, type Network } from '../app/roam';
import { Course, parseBuildings, parseFences, parseLidar, type Building, type Fence, type RealCourse, type RealCourseData, type Street } from './course';

export interface ZoneInfo {
  id: string;
  nom: string;
  lieu: string;
}

/** Zones proposées (outils `reseau.py` puis `balade.py`). */
export const ZONES: ZoneInfo[] = [{ id: 'graves', nom: 'Les Graves', lieu: 'Gironde · 618 km de routes et chemins' }];

export interface Zone {
  id: string;
  nom: string;
  net: Network;
  /** Données communes à tous les tronçons (relief, masque, bâtiments de toute la zone…). */
  base: RealCourse;
  departs: [string, number, number][];
}

interface ZoneJson {
  id: string;
  nom: string;
  style?: RealCourseData['style'];
  credits: string;
  lieux: [string, number, number, number][];
  reperes: (string | number)[][];
  departs: [string, number, number][];
}

/** Arbres LiDAR de la zone : complets jusqu'à cette distance du tronçon (l'outil s'arrête à 60 m). */
const ZONE_LIDAR_R = 58;

let cache: Promise<Zone> | null = null;
let cacheId = '';

export function loadZone(id: string): Promise<Zone> {
  if (cache && cacheId === id) return cache;
  cacheId = id;
  cache = (async () => {
    const B = import.meta.env.BASE_URL;
    const zb = `${B}balade/${id}/`;
    const pb = `${B}parcours/${id}/`;
    const ok = (r: Response) => {
      if (!r.ok) throw new Error(`${r.url} : ${r.status}`);
      return r;
    };
    const [zj, pj, relief, net, bati] = await Promise.all([
      fetch(`${zb}zone.json`).then(ok).then((r) => r.json() as Promise<ZoneJson>),
      fetch(`${pb}parcours.json`).then(ok).then((r) => r.json() as Promise<RealCourseData>),
      fetch(`${pb}relief.bin`).then(ok).then((r) => r.arrayBuffer()),
      fetch(`${zb}reseau.bin`).then(ok).then((r) => r.arrayBuffer()),
      fetch(`${zb}batiments.bin`).then(ok).then((r) => r.arrayBuffer()),
    ]);
    const base: RealCourse = {
      id,
      nom: `Balade libre · ${ZONES.find((z) => z.id === id)?.nom ?? zj.nom}`,
      lieu: pj.lieu,
      description: '',
      longueur: 0,
      route: { pas: 10, x: [], z: [], y: [] },
      relief: pj.relief,
      emprise: pj.emprise,
      style: zj.style,
      credits: zj.credits,
      lieux: zj.lieux,
      reperes: zj.reperes,
      ouvert: true,
      heights: new Uint16Array(relief),
      buildings: parseBuildings(bati),
    };
    try {
      const img = await createImageBitmap(await (await fetch(`${pb}masque.png`)).blob());
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      const g = cv.getContext('2d')!;
      g.drawImage(img, 0, 0);
      base.mask = { w: img.width, h: img.height, data: g.getImageData(0, 0, img.width, img.height).data };
    } catch {
      /* sans masque */
    }
    // LiDAR HD de toute la zone (0.12.0) : vrais toits et arbres à moins de 60 m des routes.
    try {
      const r = await fetch(`${zb}lidar.bin`);
      if (r.ok) {
        base.trees = parseLidar(await r.arrayBuffer(), base.buildings);
        base.lidarR = ZONE_LIDAR_R;
      }
    } catch {
      /* sans LiDAR */
    }
    if (pj.clotures) {
      try {
        const r = await fetch(`${pb}clotures.bin`);
        if (r.ok) base.fences = parseFences(await r.arrayBuffer());
      } catch {
        /* sans clôtures */
      }
    }
    return { id, nom: ZONES.find((z) => z.id === id)?.nom ?? zj.nom, net: parseNetwork(net), base, departs: zj.departs };
  })();
  cache.catch(() => {
    cache = null;
  });
  return cache;
}

/** Grille de cases (pour « à moins de r m du tronçon »). */
class Near {
  private cells = new Set<string>();
  constructor(xs: number[], zs: number[], private r: number) {
    for (let i = 0; i < xs.length; i++) {
      const prev = i ? Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]) : 0;
      const n = Math.max(1, Math.ceil(prev / (r * 0.5)));
      for (let k = i ? 1 : 0; k <= n; k++) {
        const t = i ? k / n : 0;
        const x = i ? xs[i - 1] + (xs[i] - xs[i - 1]) * t : xs[i];
        const z = i ? zs[i - 1] + (zs[i] - zs[i - 1]) * t : zs[i];
        const cx = Math.floor(x / r);
        const cz = Math.floor(z / r);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.cells.add(`${cx + a},${cz + b}`);
      }
    }
  }
  has(x: number, z: number): boolean {
    return this.cells.has(`${Math.floor(x / this.r)},${Math.floor(z / this.r)}`);
  }
}

/** Altitude réelle du relief (m) en x, z. */
function reliefAt(r: RealCourse, x: number, z: number): number {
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
  return g.base + (a + (b - a) * fz) / 10;
}

/** Rayon du décor réel gardé autour d'un tronçon (bâtiments, rues, clôtures). */
const KEEP_R = 300;
/** Pas des points d'un tronçon (m) et longueur du raccord au relief de part et d'autre d'un pont. */
const LEG_STEP = 5;
const RAMP = 25;

export interface Leg {
  course: Course;
  dirs: DirEdge[];
  /** Distance (sur `course`) de la fin de chaque arête de `dirs`. */
  ends: number[];
}

/** Parcours d'un tronçon : arêtes `dirs` à la suite, décor réel de la zone à moins de 300 m. */
export function legCourse(zone: Zone, dirs: DirEdge[]): Leg {
  const line = legLine(zone.net, dirs);
  const near = new Near(line.x, line.z, KEEP_R);
  const b = zone.base;
  const keep = new Map<number, number>();
  const buildings: Building[] = [];
  (b.buildings ?? []).forEach((bd, i) => {
    if (near.has(bd.pts[0], bd.pts[1])) {
      keep.set(i, buildings.length);
      buildings.push(bd);
    }
  });
  const reperes = (b.reperes ?? [])
    .filter((r) => (r[0] === 'eau' ? near.has(r[1] as number, r[2] as number) : near.has(r[2] as number, r[3] as number)))
    .map((r) => (r[0] === 'mairie' ? [r[0], keep.get(r[1] as number) ?? -1, ...r.slice(2)] : r));
  const used = new Set(dirs.map((d) => d.e));
  const streets: Street[] = [];
  zone.net.edges.forEach((e, k) => {
    if (used.has(k)) return;
    for (let i = 0; i < e.pts.length; i += 2) {
      if (near.has(e.pts[i], e.pts[i + 1])) {
        streets.push({ w: e.w, kind: e.kind, pts: e.pts });
        return;
      }
    }
  });
  const fences: Fence[] = (b.fences ?? []).filter((f) => near.has(f.x1, f.z1));
  let trees: Float32Array | undefined;
  if (b.trees) {
    const keepT: number[] = [];
    for (let k = 0; k < b.trees.length; k += 4) if (near.has(b.trees[k], b.trees[k + 1])) keepT.push(k);
    trees = new Float32Array(keepT.length * 4);
    keepT.forEach((k, i) => trees!.set(b.trees!.subarray(k, k + 4), i * 4));
  }
  // Points à pas constant (Course reporte les altitudes par indice) ; ponts et tunnels du réseau :
  // altitude de la chaussée BD TOPO, raccordée au relief sur RAMP m de part et d'autre.
  const rs = resample(line.x, line.z, LEG_STEP);
  const pas = rs.total / Math.max(1, rs.x.length - 1);
  const y = rs.x.map((x, i) => reliefAt(b, x, rs.z[i]));
  const on = new Uint8Array(y.length);
  const deck = new Float32Array(y.length).fill(NaN);
  for (let i = 0; i < y.length; i++) {
    const s = spanAt(line.spans, i * pas);
    if (s) {
      deck[i] = s.y;
      on[i] = s.bridge ? 1 : 0;
    }
  }
  const R = Math.round(RAMP / pas);
  const fixed = Float32Array.from(y);
  for (let i = 0; i < y.length; i++) {
    if (!Number.isNaN(deck[i])) {
      fixed[i] = deck[i];
      continue;
    }
    // Raccord : vers l'ouvrage le plus proche à moins de RAMP m.
    for (let k = 1; k <= R; k++) {
      const j = [i - k, i + k].find((q) => q >= 0 && q < y.length && !Number.isNaN(deck[q]));
      if (j !== undefined) {
        const t = 1 - k / (R + 1);
        fixed[i] = y[i] + (deck[j] - y[i]) * t * t * (3 - 2 * t);
        break;
      }
    }
  }
  const ponts: [number, number][] = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    let j = i;
    while (j + 1 < on.length && on[j + 1]) j++;
    if (j - i >= 1) ponts.push([i, j]);
    i = j;
  }
  const real: RealCourse = {
    ...b,
    longueur: rs.total,
    route: { pas, x: rs.x, z: rs.z, y: Array.from(fixed) },
    ponts,
    buildings,
    reperes,
    streets,
    fences,
    trees,
  };
  const course = new Course(1, 1750, 7, real);
  const k = course.length / Math.max(1, line.total);
  return { course, dirs, ends: line.ends.map((d) => d * k) };
}

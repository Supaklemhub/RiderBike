// RiderBike — rues voisines d'un parcours réel (0.8.46) : chaussées BD TOPO posées sur le sol.
// Sans elles, un lotissement n'avait ni carrefours ni rues : rien de reconnaissable.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Street } from './course';
import type { PbrSet } from './pbr';

/** Pas d'échantillonnage le long d'une rue (m) : la chaussée suit le sol dessiné. */
const STEP = 2;
/** Taille des cases (m) : un maillage par case, écarté par la caméra hors du champ. */
const CELL = 700; // 0.22.0 : 400 avant (moins d’appels ; rubans peu coûteux)
const TEX_M = 5; // m par répétition de la texture

/** Points d'une rue tous les STEP m au plus (x, z à la suite). */
export function densifyStreet(pts: Float32Array, step = STEP): number[] {
  const out: number[] = [pts[0], pts[1]];
  for (let k = 2; k + 1 < pts.length; k += 2) {
    const ax = pts[k - 2], az = pts[k - 1], bx = pts[k], bz = pts[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let t = 1; t <= n; t++) out.push(ax + ((bx - ax) * t) / n, az + ((bz - az) * t) / n);
  }
  return out;
}

/** Cases de 2 m couvertes par les rues (pour ne rien planter dessus). */
export class StreetMask {
  private cells = new Set<number>();
  private static key(i: number, j: number): number {
    return (i + 20000) * 40000 + (j + 20000);
  }
  add(x: number, z: number, r: number): void {
    const i0 = Math.floor((x - r) / 2), i1 = Math.floor((x + r) / 2);
    const j0 = Math.floor((z - r) / 2), j1 = Math.floor((z + r) / 2);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this.cells.add(StreetMask.key(i, j));
  }
  has(x: number, z: number): boolean {
    return this.cells.has(StreetMask.key(Math.floor(x / 2), Math.floor(z / 2)));
  }
  get size(): number {
    return this.cells.size;
  }
}

/** Cases occupées par les rues (largeur + 0,6 m de chaque côté). */
export function streetMask(streets: Street[]): StreetMask {
  const mask = new StreetMask();
  for (const s of streets) {
    const p = densifyStreet(s.pts);
    for (let k = 0; k < p.length; k += 2) mask.add(p[k], p[k + 1], s.w / 2 + 0.6);
  }
  return mask;
}

/**
 * Coupe les clôtures qui barrent le débouché d'une rue (cadastre : un côté de parcelle traverse
 * parfois une voie) : morceaux à moins de la demi-largeur − 0,3 m d'un axe retirés.
 */
export function cutAtStreets<T extends { x1: number; z1: number; x2: number; z2: number }>(fences: T[], streets: Street[]): T[] {
  const CELL = 8;
  const grid = new Map<string, number[][]>();
  for (const s of streets) {
    const r = Math.max(0.8, s.w / 2 - 0.3);
    for (let k = 2; k + 1 < s.pts.length; k += 2) {
      const g = [s.pts[k - 2]!, s.pts[k - 1]!, s.pts[k]!, s.pts[k + 1]!, r];
      for (let i = Math.floor((Math.min(g[0]!, g[2]!) - r) / CELL); i <= Math.floor((Math.max(g[0]!, g[2]!) + r) / CELL); i++)
        for (let j = Math.floor((Math.min(g[1]!, g[3]!) - r) / CELL); j <= Math.floor((Math.max(g[1]!, g[3]!) + r) / CELL); j++) {
          const id = `${i},${j}`;
          const l = grid.get(id);
          if (l) l.push(g);
          else grid.set(id, [g]);
        }
    }
  }
  const inside = (x: number, z: number): boolean =>
    (grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some(([ax, az, bx, bz, r]) => {
      const dx = bx! - ax!, dz = bz! - az!;
      const t = Math.max(0, Math.min(1, ((x - ax!) * dx + (z - az!) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax! - dx * t, z - az! - dz * t) < r!;
    });
  const out: T[] = [];
  for (const f of fences) {
    const n = Math.max(1, Math.ceil(Math.hypot(f.x2 - f.x1, f.z2 - f.z1) / 0.5));
    const at = (k: number): [number, number] => [f.x1 + ((f.x2 - f.x1) * k) / n, f.z1 + ((f.z2 - f.z1) * k) / n];
    const free = Array.from({ length: n + 1 }, (_, k) => !inside(...at(k)));
    if (free.every(Boolean)) { out.push(f); continue; }
    for (let k = 0, from = -1; k <= n + 1; k++) {
      if (k <= n && free[k]) { if (from < 0) from = k; continue; }
      if (from >= 0 && ((k - 1 - from) / n) * Math.hypot(f.x2 - f.x1, f.z2 - f.z1) >= 1) {
        const [x1, z1] = at(from), [x2, z2] = at(k - 1);
        out.push({ ...f, x1, z1, x2, z2 });
      }
      from = -1;
    }
  }
  return out;
}

export interface StreetCtx {
  /** Sol tel qu'il est dessiné. */
  ground: (x: number, z: number) => number;
  /** Distance à l'axe du parcours et hauteur de sa chaussée au point le plus proche. */
  course: (x: number, z: number) => { d: number; y: number; half: number };
  sets: { asphalte?: PbrSet; gravillon?: PbrSet } | null;
}

// 0.22.32 : décalage de profondeur : au carrefour, le bas-côté dessiné à la même hauteur que la
// rue la perçait en pointes (île de Ré).
const OFFSET = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 };

/** Qualité Basse (0.23.56) : grain calculé, sans texture (les rues voisines étaient en aplat). */
function plain(color: THREE.Color): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color, ...OFFSET });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSt = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSt;\nfloat stH(vec2 p) { return fract(sin(dot(mod(floor(p), 289.0), vec2(12.9898, 78.233))) * 43758.5453); }\nfloat stN(vec2 p) { vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); vec2 i = floor(p); return mix(mix(stH(i), stH(i + vec2(1.0, 0.0)), f.x), mix(stH(i + vec2(0.0, 1.0)), stH(i + vec2(1.0, 1.0)), f.x), f.y); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * vSt;
        float fine = mix(0.86 + 0.28 * stN(q * 9.0), 1.0, smoothstep(0.3, 0.9, fwidth(q.x * 9.0)));
        diffuseColor.rgb *= fine * (0.9 + 0.2 * stN(q * 0.6));
      }`);
  };
  m.customProgramCacheKey = () => 'street-plain1';
  return m;
}

/** Rives des rues (0.23.81) : bord irrégulier, gravillons, au lieu d'une dalle au cordeau. */
function ragged<T extends THREE.Material>(mat: T, key: string): T {
  const inner = mat.onBeforeCompile.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    inner(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aEdge;\nvarying vec3 vEdge;\nvarying vec2 vEdW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aEdge;\nvEdW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEdge;\nvarying vec2 vEdW;\nfloat edH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat edN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(edH(i), edH(i + vec2(1.0, 0.0)), f.x), mix(edH(i + vec2(0.0, 1.0)), edH(i + vec2(1.0, 1.0)), f.x), f.y); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float edD = min(vEdge.x, 1.0 - vEdge.x) * vEdge.y;
        float edB = 0.04 + 0.3 * edN(vEdW * 1.3) + 0.08 * edN(vEdW * 7.0);
        // Jamais sur la chaussée du parcours : avec le décalage de profondeur, la rue y perçait en triangles.
        if (edD < edB || vEdge.z < -0.02) discard;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.17, 0.11), (1.0 - smoothstep(edB, edB + 0.3, edD)) * 0.55);
      }`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

function material(kind: number, set: PbrSet | undefined): THREE.Material {
  const base = kind === 0 ? new THREE.Color(0x4c4a48) : new THREE.Color(0x857660);
  if (!set) return ragged(plain(base.clone().multiplyScalar(0.8)), 'street-plain3');
  const m = new THREE.MeshStandardMaterial({ map: set.c, normalMap: set.n, roughnessMap: set.r, roughness: 1, metalness: 0, ...OFFSET });
  // Teinte voulue : la texture est divisée par sa couleur moyenne (même principe que la route).
  const lin = base.clone();
  m.color.setRGB(lin.r / set.mean.x * 0.5, lin.g / set.mean.y * 0.5, lin.b / set.mean.z * 0.5);
  m.normalScale.set(0.6, 0.6);
  return ragged(m, 'street-pbr3');
}

/**
 * Chaussées des rues voisines : rubans de la largeur BD TOPO, posés 5 cm au-dessus du sol dessiné ;
 * près du parcours, raccordés à sa chaussée (passent dessous, sans tomber dans le fossé).
 */
export function buildStreets(streets: Street[], ctx: StreetCtx): THREE.Mesh[] {
  const mats = [material(0, ctx.sets?.asphalte), material(1, ctx.sets?.gravillon)];
  const cells = new Map<string, { kind: number; pos: number[]; uv: number[]; edge: number[]; idx: number[] }>();
  for (const s of streets) {
    const p = densifyStreet(s.pts);
    const n = p.length / 2;
    if (n < 2) continue;
    const hw = s.w / 2;
    // Une rue entière va dans la case de son premier point (les rues sont courtes).
    const key = `${s.kind}:${Math.floor(p[0] / CELL)}:${Math.floor(p[1] / CELL)}`;
    let g = cells.get(key);
    if (!g) cells.set(key, (g = { kind: s.kind, pos: [], uv: [], edge: [], idx: [] }));
    const base = g.pos.length / 3;
    let nearPrev = false;
    for (let k = 0; k < n; k++) {
      let near = false;
      const x = p[k * 2], z = p[k * 2 + 1];
      const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
      let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
      const L = Math.hypot(dx, dz) || 1;
      dx /= L;
      dz /= L;
      for (const side of [-1, 1]) {
        const vx = x - dz * hw * side;
        const vz = z + dx * hw * side;
        let y = ctx.ground(vx, vz) + 0.05;
        const cr = ctx.course(vx, vz);
        // 0.22.22 : seulement si la chaussée du parcours est à peu près au niveau du sol (une rue au
        // pied d'une falaise, sous une route en corniche, montait jusqu'à elle).
        if (cr.d < 14 && Math.abs(cr.y - y) < 8) {
          near = true;
          // Au niveau de la chaussée, puis rampe jusqu'au sol à 14 m (le fossé est enjambé). 0.23.85 :
          // le sommet sur la chaussée n'est plus 9 cm dessous (la rue passait sous le bas-côté) ; ce
          // qui dépasse sur la chaussée n'est pas dessiné (aEdge).
          const t = Math.min(1, Math.max(0, (cr.d - cr.half) / (14 - cr.half)));
          // Hors chaussée, au niveau du bord (0.23.81) : 9 cm plus bas, la bordure perçait la rue en
          // carrés au débouché.
          const top = cr.y + 0.01;
          const ramp = top + (Math.max(y, ctx.ground(vx, vz) + 0.05) - top) * t * t * (3 - 2 * t);
          y = cr.d <= cr.half ? top : Math.max(y, ramp);
        }
        g.pos.push(vx, y - s.kind * 0.02, vz);
        g.uv.push(vx / TEX_M, vz / TEX_M);
        g.edge.push(side < 0 ? 0 : 1, s.w, cr.d < 14 ? cr.d - cr.half : 14);
      }
      if (k > 0) {
        const v = base + k * 2;
        // 0.22.22 : pas de quadrilatère sur une falaise (pente > 60 % le long ou en travers : à Piana,
        // une rue passait du haut au bas de la falaise et dessinait un « poteau » de 400 m dans le ciel).
        const P = g.pos, step = Math.hypot(x - p[(k - 1) * 2], z - p[(k - 1) * 2 + 1]);
        const yA = P[(v - 2) * 3 + 1], yB = P[(v - 1) * 3 + 1], yC = P[v * 3 + 1], yD = P[(v + 1) * 3 + 1];
        const lim = Math.max(1.5, 0.6 * step), cross = Math.max(1.5, 0.6 * s.w);
        if (near || nearPrev || (Math.abs(yC - yA) <= lim && Math.abs(yD - yB) <= lim && Math.abs(yB - yA) <= cross && Math.abs(yD - yC) <= cross)) g.idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
      nearPrev = near;
    }
  }
  const meshes: THREE.Mesh[] = [];
  for (const g of cells.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(g.edge, 3));
    geo.setIndex(g.idx);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mats[g.kind]);
    m.name = 'rues';
    m.receiveShadow = true;
    meshes.push(m);
  }
  return meshes;
}

/** Plaques « STOP » (octogone) et « Cédez le passage » (triangle pointe en bas), côte à côte. */
function junctionTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  // Gris du poteau (coin lu par les faces du poteau).
  g.fillStyle = '#9a9ea2';
  g.fillRect(124, 0, 8, 8);
  // STOP
  g.save();
  g.translate(64, 64);
  const oct = (r: number) => {
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
  };
  oct(60);
  g.fillStyle = '#f4f4f0';
  g.fill();
  oct(54);
  g.fillStyle = '#c2252b';
  g.fill();
  g.fillStyle = '#f4f4f0';
  g.font = 'bold 34px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('STOP', 0, 2);
  g.restore();
  // Cédez le passage
  g.save();
  g.translate(192, 64);
  const tri = (r: number) => {
    g.beginPath();
    g.moveTo(-r, -r * 0.82);
    g.lineTo(r, -r * 0.82);
    g.lineTo(0, r * 0.9);
    g.closePath();
  };
  tri(62);
  g.fillStyle = '#c2252b';
  g.fill();
  tri(44);
  g.fillStyle = '#f4f4f0';
  g.fill();
  g.restore();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Plaques : face peinte ; dos (u ≥ 1) gris, découpé par le même dessin. */
function signMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: junctionTexture(), alphaTest: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `float sgBack = step(1.0, vMapUv.x);
      vec4 sampledDiffuseColor = texture2D(map, vec2(vMapUv.x - sgBack, vMapUv.y));
      diffuseColor *= sampledDiffuseColor;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.43, 0.44), sgBack);`,
    );
  };
  m.customProgramCacheKey = () => 'jsign1';
  // 0.22.25 : ombre double face, comme les grilles et les panneaux de giratoire (même programme d'ombre).
  m.shadowSide = THREE.DoubleSide;
  return m;
}

/**
 * Panneaux au débouché des rues voisines sur le parcours : poteau gris et plaque tournée vers la
 * rue qui arrive, à droite de celle-ci, juste avant la chaussée du parcours. Stop ou « Cédez le
 * passage » selon un tirage par rue (fixe d'une ouverture à l'autre).
 */
export function junctionSigns(
  streets: Street[],
  course: (x: number, z: number) => { d: number; half: number },
  ground: (x: number, z: number) => number,
): THREE.Mesh | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const nrm: number[] = [];
  const quad = (p: number[][], u: number[][], nx: number, nz: number) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]);
      uv.push(...u[i]);
      nrm.push(nx, 0, nz);
    }
  };
  for (const [si, s] of streets.entries()) {
    if (s.kind !== 0) continue;
    const L = s.pts.length / 2;
    for (const end of [0, L - 1]) {
      const ex = s.pts[end * 2], ez = s.pts[end * 2 + 1];
      const cr = course(ex, ez);
      if (cr.d > 1.6) continue;
      // Direction de la rue en s'éloignant du parcours.
      const o = end === 0 ? 1 : L - 2;
      let dx = s.pts[o * 2] - ex, dz = s.pts[o * 2 + 1] - ez;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const back = cr.half + 2.2;
      // Droite de l'usager qui arrive (il roule en −d) : côté −(−dz, dx) = (dz, −dx)… soit à gauche de d.
      const side = s.w / 2 + 0.7;
      const x = ex + dx * back + dz * side;
      const z = ez + dz * back - dx * side;
      if (course(x, z).d < cr.half + 1) continue;
      const y0 = ground(x, z) - 0.1;
      const stop = ((si * 2654435761) >>> 0) % 100 < 45;
      // Poteau (deux faces en croix, texture : coin gris de la plaque inutilisé → couleur unie).
      const ph = 2.1;
      const G = [[0.5, 0.98], [0.5, 0.98], [0.5, 0.98], [0.5, 0.98]];
      for (const [ax, az] of [[0.04, 0], [0, 0.04]]) {
        quad([[x - ax, y0, z - az], [x + ax, y0, z + az], [x + ax, y0 + ph, z + az], [x - ax, y0 + ph, z - az]], G, az ? 1 : 0, ax ? 1 : 0);
        quad([[x + ax, y0, z + az], [x - ax, y0, z - az], [x - ax, y0 + ph, z - az], [x + ax, y0 + ph, z + az]], G, az ? -1 : 0, ax ? -1 : 0);
      }
      // Plaque : face vers l'usager (normale +d), 0,7 m, au sommet.
      const r = 0.36;
      const cx = x + dx * 0.05, cz = z + dz * 0.05;
      const yc = y0 + ph + 0.05;
      const tx = -dz, tz = dx; // horizontale de la plaque
      const u0 = stop ? 0 : 0.5;
      // Vue depuis +d, la droite de l'usager est −t.
      quad(
        [[cx + tx * r, yc - r, cz + tz * r], [cx - tx * r, yc - r, cz - tz * r], [cx - tx * r, yc + r, cz - tz * r], [cx + tx * r, yc + r, cz + tz * r]],
        [[u0, 0], [u0 + 0.5, 0], [u0 + 0.5, 1], [u0, 1]],
        dx, dz,
      );
      // Dos de la plaque : gris uni, même découpe (le dessin sert de masque).
      const bx = cx - dx * 0.01, bz = cz - dz * 0.01;
      quad(
        [[bx - tx * r, yc - r, bz - tz * r], [bx + tx * r, yc - r, bz + tz * r], [bx + tx * r, yc + r, bz + tz * r], [bx - tx * r, yc + r, bz - tz * r]],
        [[u0 + 1.5, 0], [u0 + 1, 0], [u0 + 1, 1], [u0 + 1.5, 1]],
        -dx, -dz,
      );
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, signMaterial());
  m.name = 'panneaux-carrefours';
  return m;
}

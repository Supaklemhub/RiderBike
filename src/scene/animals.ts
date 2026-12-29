// RiderBike — animaux dans les prés (0.6.16) : troupeaux de vaches (moutons en altitude), à l'écart
// de la route, qui broutent (tête qui monte et descend). Géométries simples, rien de repris.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Course, CoursePoint } from './course';
import { mulberry32 } from './noise';

export interface HerdCtx {
  c: Course;
  ground: (x: number, z: number) => number;
  /** Pré libre (pas de forêt, d'eau, de bâti, ni d'autre route proche). */
  pasture: (x: number, z: number) => boolean;
  shadows: boolean;
  time: { value: number };
  /** 0,4 à 1 selon la qualité. */
  density: number;
  /** Camargue (0.23.111) : taureaux noirs, chevaux blancs et flamants roses. */
  camargue?: boolean;
  /** Eau peu profonde (flamants). */
  water?: (x: number, z: number) => number | null;
}

export interface Herds {
  group: THREE.Group;
  /** Centres des troupeaux (cloches au passage). */
  centers: THREE.Vector3[];
}

/** Animal à quatre pattes : corps, tête (aHead = 1, pivote au garrot), pattes ; vaches ou moutons. */
function animalGeometry(kind: 'cow' | 'sheep' | 'horse' | 'flamingo'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, r: number, gr: number, b: number, head = 0) => {
    const ni = g.index ? g.toNonIndexed() : g;
    ni.deleteAttribute('uv');
    const n = ni.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) col.set([r, gr, b], k * 3);
    ni.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ni.setAttribute('aHead', new THREE.BufferAttribute(new Float32Array(n).fill(head), 1));
    parts.push(ni);
  };
  if (kind === 'horse') {
    // Encolure oblique, tête longue, crinière et queue : silhouette distincte de la vache.
    add(new THREE.SphereGeometry(0.42, 8, 6).scale(0.9, 0.95, 1.9).translate(0, 1.12, 0), 1, 1, 1);
    add(new THREE.BoxGeometry(0.22, 0.68, 0.34).rotateX(0.65).translate(0, 1.5, 0.82), 1, 1, 1, 1);
    add(new THREE.BoxGeometry(0.2, 0.22, 0.5).rotateX(0.35).translate(0, 1.76, 1.18), 0.92, 0.91, 0.89, 1);
    add(new THREE.BoxGeometry(0.07, 0.6, 0.18).rotateX(0.65).translate(0, 1.62, 0.66), 0.6, 0.58, 0.55, 1);
    for (const sx of [-1, 1]) add(new THREE.ConeGeometry(0.04, 0.13, 4).translate(sx * 0.07, 1.96, 1.0), 0.9, 0.89, 0.86, 1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.11, 0.9, 0.12).translate(sx * 0.2, 0.45, sz * 0.55), 0.85, 0.84, 0.82);
    add(new THREE.ConeGeometry(0.13, 0.8, 5).rotateX(0.35).translate(0, 0.9, -0.92), 0.72, 0.7, 0.66);
  } else if (kind === 'flamingo') {
    add(new THREE.SphereGeometry(0.19, 7, 5).scale(0.85, 0.85, 1.55).translate(0, 0.9, 0), 1, 1, 1);
    add(new THREE.BoxGeometry(0.045, 0.44, 0.045).rotateX(0.35).translate(0, 1.13, 0.31), 1, 1, 1, 1);
    add(new THREE.BoxGeometry(0.045, 0.3, 0.045).rotateX(-0.4).translate(0, 1.44, 0.33), 1, 1, 1, 1);
    add(new THREE.BoxGeometry(0.08, 0.08, 0.13).translate(0, 1.57, 0.3), 1, 1, 1, 1);
    add(new THREE.BoxGeometry(0.045, 0.06, 0.12).rotateX(0.6).translate(0, 1.52, 0.41), 0.06, 0.05, 0.05, 1);
    for (const sx of [-0.06, 0.06]) add(new THREE.BoxGeometry(0.025, 0.82, 0.025).translate(sx, 0.4, sx * 1.6), 0.85, 0.4, 0.42);
  } else if (kind === 'sheep') {
    add(new THREE.SphereGeometry(0.45, 8, 6).scale(1, 0.8, 1.45).translate(0, 0.72, 0), 1, 1, 1);
    add(new THREE.BoxGeometry(0.2, 0.24, 0.32).translate(0, 0.8, 0.72), 0.12, 0.11, 0.1, 1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.45, 0.08).translate(sx * 0.18, 0.23, sz * 0.38), 0.12, 0.11, 0.1);
  } else {
    add(new THREE.BoxGeometry(0.75, 0.72, 1.7).translate(0, 1.1, 0), 1, 1, 1);
    // Taches sombres sur les flancs (une sur deux couleurs d'instance claires les rend visibles).
    add(new THREE.BoxGeometry(0.77, 0.4, 0.55).translate(0, 1.15, -0.3), 0.55, 0.52, 0.5);
    add(new THREE.BoxGeometry(0.34, 0.36, 0.55).translate(0, 1.2, 1.05), 1, 1, 1, 1);
    add(new THREE.BoxGeometry(0.3, 0.22, 0.12).translate(0, 1.12, 1.36), 0.85, 0.6, 0.55, 1);
    for (const sx of [-1, 1]) add(new THREE.ConeGeometry(0.04, 0.16, 5).rotateZ(sx * 1.1).translate(sx * 0.2, 1.42, 0.95), 0.9, 0.88, 0.8, 1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.14, 0.78, 0.14).translate(sx * 0.25, 0.39, sz * 0.62), 0.9, 0.9, 0.9);
    add(new THREE.BoxGeometry(0.05, 0.6, 0.05).translate(0, 1.05, -0.86), 0.2, 0.18, 0.16);
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

function grazeMaterial(time: { value: number }, kind: 'cow' | 'sheep' | 'horse' | 'flamingo'): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const [pivotY, pivotZ] = kind === 'sheep' ? [0.8, 0.55] : kind === 'horse' ? [1.3, 0.7] : kind === 'flamingo' ? [0.98, 0.22] : [1.2, 0.8];
  // 0.22.24 : pivot de la tête en uniforme : vaches et moutons partagent un programme.
  const piv = { value: new THREE.Vector2(pivotY, pivotZ) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.uniforms.uPiv = piv;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aHead;\nuniform float uTime;\nuniform vec2 uPiv;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (aHead > 0.5) {
          vec3 ip = instanceMatrix[3].xyz;
          float ph = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.28;
          // Broute : la tête descend vers l'herbe la plupart du temps, se relève de temps en temps.
          float a = 0.95 * smoothstep(-0.3, 0.6, sin(uTime * 0.35 + ph)) + 0.05 * sin(uTime * 3.0 + ph);
          vec3 p = transformed - vec3(0.0, uPiv);
          float cs = cos(a);
          float sn = sin(a);
          transformed = vec3(0.0, uPiv) + vec3(p.x, p.y * cs - p.z * sn, p.y * sn + p.z * cs);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'graze2';
  return mat;
}

const COWS = [0xf1ede4, 0xe8dcc8, 0x8a5a3a, 0xb07a4a, 0x2a2624, 0xd9c7a8];

export function buildHerds(ctx: HerdCtx): Herds | null {
  const { c } = ctx;
  const rnd = mulberry32(3131);
  const pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  const lists: [THREE.Matrix4, number][][] = [[], [], [], []];
  const KINDS = ['cow', 'sheep', 'horse', 'flamingo'] as const;
  const centers: THREE.Vector3[] = [];
  const m = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const step = (ctx.camargue ? 260 : 450) / ctx.density;
  for (let d = rnd() * step; d < c.length; d += step * (0.6 + rnd() * 0.8)) {
    if (rnd() > 0.6) continue;
    c.at(d, pt);
    const alt = pt.y / c.vis;
    const sheep = !ctx.camargue && (alt > 1100 || rnd() < 0.15);
    const horse = !!ctx.camargue && rnd() < 0.5;
    const sd = rnd() < 0.5 ? -1 : 1;
    const off = ctx.camargue ? 17 + rnd() * 45 : 28 + rnd() * 70;
    const cx = pt.x - pt.dz * sd * off;
    const cz = pt.z + pt.dx * sd * off;
    if (!ctx.pasture(cx, cz)) continue;
    // Pas sur une pente trop forte.
    const h0 = ctx.ground(cx, cz);
    if (Math.abs(ctx.ground(cx + 6, cz) - h0) > 2.2 || Math.abs(ctx.ground(cx, cz + 6) - h0) > 2.2) continue;
    const count = sheep ? 6 + Math.floor(rnd() * 10) : 3 + Math.floor(rnd() * 6);
    let placed = 0;
    const heading = rnd() * Math.PI * 2;
    for (let k = 0; k < count; k++) {
      const r = Math.sqrt(rnd()) * (sheep ? 14 : 18);
      const a = rnd() * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (!ctx.pasture(x, z)) continue;
      const y = Math.min(ctx.ground(x, z), ctx.ground(x + 0.6, z), ctx.ground(x - 0.6, z), ctx.ground(x, z + 0.8), ctx.ground(x, z - 0.8));
      m.setFromAxisAngle(up, heading + (rnd() - 0.5) * 1.6);
      const sc = sheep ? 0.9 + rnd() * 0.2 : 0.92 + rnd() * 0.14;
      const col = sheep ? (rnd() < 0.1 ? 0x3a332e : 0xeae6dc) : horse ? (rnd() < 0.5 ? 0xf3f1ea : 0xc9c6bf)
        : ctx.camargue ? 0x1a1715 : COWS[Math.floor(rnd() * COWS.length)];
      lists[sheep ? 1 : horse ? 2 : 0].push([new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.04, z), m, new THREE.Vector3(sc, sc, sc)), col]);
      placed++;
    }
    if (placed) centers.push(new THREE.Vector3(cx, h0, cz));
  }
  // Flamants : par colonies dans les étangs vus de la route.
  if (ctx.water) for (let d = 60; d < c.length; d += 240 / ctx.density) {
    c.at(d, pt);
    for (const sd of [-1, 1]) {
      const off = [14, 22, 32, 45, 60].find((o) => ctx.water!(pt.x - pt.dz * sd * o, pt.z + pt.dx * sd * o) !== null);
      if (off === undefined || rnd() > 0.7) continue;
      const cx = pt.x - pt.dz * sd * (off + 5), cz = pt.z + pt.dx * sd * (off + 5);
      const count = 7 + Math.floor(rnd() * 12);
      for (let k = 0; k < count; k++) {
        const x = cx + (rnd() - 0.5) * 16, z = cz + (rnd() - 0.5) * 16;
        const y = ctx.water(x, z);
        if (y === null) continue;
        m.setFromAxisAngle(up, rnd() * Math.PI * 2);
        const sc = 0.9 + rnd() * 0.25;
        lists[3].push([new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.12, z), m, new THREE.Vector3(sc, sc, sc)), rnd() < 0.75 ? 0xf09a9c : 0xf6c4c0]);
      }
    }
  }
  if (!centers.length && !lists[3].length) return null;
  const group = new THREE.Group();
  group.name = 'animaux';
  const col = new THREE.Color();
  lists.forEach((list, k) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(animalGeometry(KINDS[k]!), grazeMaterial(ctx.time, KINDS[k]!), list.length);
    list.forEach(([mt, cc], j) => {
      mesh.setMatrixAt(j, mt);
      mesh.setColorAt(j, col.set(cc));
    });
    mesh.castShadow = ctx.shadows;
    mesh.computeBoundingSphere();
    group.add(mesh);
  });
  return { group, centers };
}

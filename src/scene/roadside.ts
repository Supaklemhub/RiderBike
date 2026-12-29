import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { masonry } from './city';
import { VEHICLES, contactShade, farParkedGeometries, parkedGeometries, shadeMatrix, vehicleMaterial, wheelGeometry } from './vehicles';

/**
 * Vie au bord de la route (0.13.10) : objets du quotidien devant les maisons et dans les bourgs,
 * tous en InstancedMesh (un appel de rendu par sorte) :
 * - boîtes aux lettres sur piquet, poubelles à roulettes (couvercle jaune ou vert) ;
 * - terrasses de café (tables, chaises, parasol) au cœur des bourgs ;
 * - voitures garées (mêmes modèles que la circulation, immobiles).
 * Repère des objets : x vers la route (−x), z le long de la route, y vers le haut.
 */

function painted(g: THREE.BufferGeometry, hex: number, k = 1): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex).multiplyScalar(k);
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, k = 1) =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, k);
const cyl = (r0: number, r1: number, h: number, seg: number, x: number, y: number, z: number, hex: number) =>
  painted(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), hex);

/** Boîte aux lettres normalisée sur piquet (porte vers la route). */
export function letterboxGeometry(hex: number): THREE.BufferGeometry {
  return mergeGeometries([
    box(0.06, 1.0, 0.06, 0, 0.5, 0, 0x5d564e),
    box(0.34, 0.26, 0.38, -0.02, 1.13, 0, hex),
    box(0.36, 0.03, 0.4, -0.02, 1.275, 0, hex, 0.8),
    box(0.01, 0.02, 0.22, -0.195, 1.2, 0, 0x1c1c1c),
  ])!;
}

/** Poubelle à roulettes 240 l : cuve grise, couvercle de couleur (tri), roues à l'arrière. */
export function binGeometry(lid: number): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.33, 0.27, 0.95, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 1.25).translate(0, 0.52, 0);
  return mergeGeometries([
    painted(body, 0x4c5055),
    box(0.62, 0.05, 0.78, 0, 1.02, 0.02, lid),
    box(0.5, 0.05, 0.06, 0, 0.98, 0.42, 0x3a3d41),
    cyl(0.1, 0.1, 0.06, 10, 0.24, 0.1, 0.36, 0x1a1a1a).rotateZ(0),
    cyl(0.1, 0.1, 0.06, 10, -0.24, 0.1, 0.36, 0x1a1a1a),
  ].map((g) => g))!;
}

/** Terrasse : trois tables rondes, six chaises, un parasol de toile (6 × 2,6 m au sol). */
export function terraceGeometry(cloth: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const metal = 0x2b2c2e;
  const wood = 0x8a5a36;
  for (const z of [-2, 0, 2]) {
    parts.push(cyl(0.035, 0.035, 0.72, 6, 0, 0.36, z, metal), cyl(0.3, 0.3, 0.03, 14, 0, 0.74, z, 0xe8e4dc), cyl(0.22, 0.24, 0.02, 10, 0, 0.01, z, metal));
    for (const s of [-1, 1]) {
      const cz = z + s * 0.55;
      parts.push(box(0.4, 0.03, 0.4, 0, 0.45, cz, wood));
      parts.push(box(0.4, 0.38, 0.03, 0, 0.66, cz + s * 0.19, wood));
      for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) parts.push(box(0.025, 0.45, 0.025, lx, 0.225, cz + lz, metal));
    }
  }
  // Parasol carré sur mât, au milieu.
  parts.push(cyl(0.03, 0.03, 2.3, 6, 0.75, 1.15, 0, 0xd9d4c8));
  const canopy = new THREE.ConeGeometry(1.75, 0.45, 4, 1, true).rotateY(Math.PI / 4).translate(0.75, 2.35, 0);
  parts.push(painted(canopy, cloth));
  const under = new THREE.ConeGeometry(1.75, 0.45, 4, 1, true).rotateY(Math.PI / 4).rotateX(Math.PI).translate(0.75, 2.35, 0);
  parts.push(painted(under, cloth, 0.7));
  parts.push(painted(new THREE.CylinderGeometry(1.24, 1.24, 0.22, 4, 1, true).rotateY(Math.PI / 4).translate(0.75, 2.05, 0), cloth, 0.92));
  return mergeGeometries(parts)!;
}

export interface Parked {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Pente de la chaussée le long de la voiture (rad, positif = l'avant monte). */
  pitch?: number;
  /** Inclinaison en travers (rad) : le côté +x de la voiture monte. */
  roll?: number;
  kind: number;
  color: number;
}

const LETTER = [0xece8df, 0x3d4f3a, 0x2e3a4f, 0xd8d0c0];
const LIDS = [0xe8c01e, 0x2f7a3a, 0x4c5055];
const CLOTH = [0xb32a2a, 0xece6d6, 0x234a6b, 0x2f6b46];

/** Côté des cases de voitures garées (m). */
const PARK_CELL = 300;

export class Roadside {
  readonly meshes: THREE.Object3D[] = [];
  /** Maillages à masquer au loin (voitures garées, par cases). */
  readonly farMeshes: THREE.Mesh[] = [];
  readonly night = { value: 0 };
  /** Voitures garées par case et par modèle : proches détaillées, les autres en version simple. */
  private readonly lodGroups: { cars: { m: THREE.Matrix4; color: THREE.Color; wheels: THREE.Matrix4[]; x: number; z: number }[]; near: THREE.InstancedMesh; far: THREE.InstancedMesh; wheels: THREE.InstancedMesh; key: string }[] = [];

  /** Répartit les voitures garées entre version détaillée (à moins de `dist` m) et version simple. */
  lod(x: number, z: number, dist: number): void {
    const d2 = dist * dist;
    for (const g of this.lodGroups) {
      let key = '';
      for (const c of g.cars) key += (c.x - x) ** 2 + (c.z - z) ** 2 < d2 ? '1' : '0';
      if (key === g.key) continue;
      g.key = key;
      let n = 0, f = 0, w = 0;
      g.cars.forEach((c, i) => {
        const mesh = key[i] === '1' ? g.near : g.far;
        const j = key[i] === '1' ? n++ : f++;
        mesh.setMatrixAt(j, c.m);
        mesh.setColorAt(j, c.color);
        if (key[i] === '1') for (const mt of c.wheels) g.wheels.setMatrixAt(w++, mt);
      });
      g.near.count = n;
      g.far.count = f;
      g.wheels.count = w;
      for (const mesh of [g.near, g.far]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      g.wheels.instanceMatrix.needsUpdate = true;
    }
  }

  /** Petits objets : listes de matrices par sorte (variantes de couleur dans `kind`). */
  constructor(
    items: { letter: THREE.Matrix4[][]; bin: THREE.Matrix4[][]; terrace: THREE.Matrix4[][] },
    cars: Parked[],
    opts: { shadows: boolean; gloss: boolean },
  ) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const add = (g: THREE.BufferGeometry, list: THREE.Matrix4[], name: string) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(g, mat, list.length);
      list.forEach((m, k) => im.setMatrixAt(k, m));
      im.computeBoundingSphere();
      im.castShadow = opts.shadows;
      im.receiveShadow = true;
      im.name = name;
      this.meshes.push(im);
    };
    void add;
    // 0.18.8 : boîtes aux lettres, poubelles et terrasses fusionnées par cases de `PARK_CELL` m
    // (un appel par case visible, masquées au loin avec les voitures garées) au lieu d'un
    // InstancedMesh par sorte et par couleur sur tout le parcours (une dizaine d'appels permanents).
    const byCell = new Map<number, THREE.BufferGeometry[]>();
    const put = (g: THREE.BufferGeometry, list: THREE.Matrix4[]) => {
      for (const m of list) {
        const key = Math.floor(m.elements[12] / PARK_CELL) * 8192 + Math.floor(m.elements[14] / PARK_CELL);
        if (!byCell.has(key)) byCell.set(key, []);
        byCell.get(key)!.push(g.clone().applyMatrix4(m));
      }
    };
    items.letter.forEach((l, k) => l.length && put(letterboxGeometry(LETTER[k % LETTER.length]), l));
    items.bin.forEach((l, k) => l.length && put(binGeometry(LIDS[k % LIDS.length]), l));
    items.terrace.forEach((l, k) => l.length && put(terraceGeometry(CLOTH[k % CLOTH.length]), l));
    for (const list of byCell.values()) {
      const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
      list.forEach((x) => x.dispose());
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = opts.shadows;
      mesh.receiveShadow = true;
      mesh.name = 'mobilier';
      this.meshes.push(mesh);
      this.farMeshes.push(mesh);
    }
    if (!cars.length) return;
    const geos = parkedGeometries();
    const m = new THREE.Matrix4(), w = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const eu = new THREE.Euler();
    const col = new THREE.Color();
    // Par cases de `PARK_CELL` m (0.13.15) : un seul InstancedMesh par modèle sur tout le parcours
    // gardait les 130 voitures (≈ 40 000 triangles chacune) dans chaque image et chaque passe
    // d'ombre (5,3 M triangles à Aiguebelette, 15 i/s sur l'ordinateur de l'utilisateur). Les
    // cases sont masquées au loin par le monde (`farMeshes`).
    const cells = new Map<string, Parked[]>();
    for (const c of cars) {
      const key = `${Math.floor(c.x / PARK_CELL)},${Math.floor(c.z / PARK_CELL)}`;
      const l = cells.get(key);
      if (l) l.push(c);
      else cells.set(key, [c]);
    }
    const mats = VEHICLES.map((md) => vehicleMaterial(this.night, md, opts.gloss));
    const wm = vehicleMaterial(this.night, null, false);
    const wheelGeos = [wheelGeometry(false, true), wheelGeometry(true, true)];
    const farGeos = farParkedGeometries();
    // 0.23.94 : ombre de contact sous chaque voiture (sans elle, elle paraît flotter).
    const { geo: shadeGeo, mat: shadeMat } = contactShade();
    for (const list of cells.values()) {
      const shade = new THREE.InstancedMesh(shadeGeo, shadeMat, list.length);
      list.forEach((c, j) => {
        m.compose(p.set(c.x, c.y + 0.02, c.z), q.setFromEuler(eu.set(-(c.pitch ?? 0), c.yaw, c.roll ?? 0, 'YXZ')), one);
        shade.setMatrixAt(j, shadeMatrix(w, VEHICLES[c.kind]!, m));
      });
      shade.computeBoundingSphere();
      shade.name = 'voitures-garees-ombre';
      shade.renderOrder = 1;
      this.meshes.push(shade);
      this.farMeshes.push(shade);
      VEHICLES.forEach((md, k) => {
        const mine = list.filter((c) => c.kind === k);
        if (!mine.length) return;
        const near = new THREE.InstancedMesh(geos[k], mats[k], mine.length);
        const far = new THREE.InstancedMesh(farGeos[k], mats[k], mine.length);
        const wheels = new THREE.InstancedMesh(wheelGeos[md.hubcap ? 1 : 0]!, wm, mine.length * md.axles.length * 2);
        const group = { cars: [] as { m: THREE.Matrix4; color: THREE.Color; wheels: THREE.Matrix4[]; x: number; z: number }[], near, far, wheels, key: '' };
        mine.forEach((c, j) => {
          m.compose(p.set(c.x, c.y + 0.02, c.z), q.setFromEuler(eu.set(-(c.pitch ?? 0), c.yaw, c.roll ?? 0, 'YXZ')), one);
          near.setMatrixAt(j, m);
          far.setMatrixAt(j, m);
          near.setColorAt(j, col.set(c.color));
          far.setColorAt(j, col);
          const wl: THREE.Matrix4[] = [];
          for (const az of md.axles) for (const sx of [-1, 1]) {
            w.makeScale(md.wheelR * 0.62, md.wheelR, md.wheelR);
            w.setPosition(sx * (md.half - 0.05), md.wheelR, az);
            wl.push(w.clone().premultiply(m));
          }
          wl.forEach((mt, i) => wheels.setMatrixAt(j * wl.length + i, mt));
          group.cars.push({ m: m.clone(), color: col.clone(), wheels: wl, x: c.x, z: c.z });
        });
        // Sphères calculées sur toutes les voitures, avant de réduire le nombre affiché.
        near.computeBoundingSphere();
        far.computeBoundingSphere();
        wheels.computeBoundingSphere();
        near.castShadow = opts.shadows;
        near.name = 'voitures-garees';
        far.name = 'voitures-garees-loin';
        wheels.name = 'roues-garees';
        far.count = 0;
        this.lodGroups.push(group);
        this.meshes.push(near, far, wheels);
        this.farMeshes.push(near, far, wheels);
      });
    }
  }
}

export { LETTER, LIDS, CLOTH };

/**
 * Glissières de sécurité (lisse à double onde galvanisée sur poteaux tous les 4 m) ou parapets en
 * pierre (murets bas des lacets), le long de suites de points du bord de route.
 * `runs` : pour chaque suite, points (x, yRoute, z, yGround) et sortie (dx, dz) vers l'extérieur.
 */
export interface RailPoint {
  x: number;
  y: number;
  z: number;
  ground: number;
  ox: number;
  oz: number;
}

export function railMeshes(runs: { pts: RailPoint[]; stone: boolean }[], shadows: boolean): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const rail = { pos: [] as number[], col: [] as number[] };
  const wall = { pos: [] as number[], col: [] as number[] };
  const posts: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  const tri = (b: { pos: number[]; col: number[] }, a: number[], c: number[], d: number[], k: number[]) => {
    b.pos.push(...a, ...c, ...d);
    for (let t = 0; t < 3; t++) b.col.push(k[0], k[1], k[2]);
  };
  // Profil (décalage vers l'extérieur, hauteur au-dessus de la route) et teinte de chaque rangée.
  const RAIL: [number, number, number][] = [[0.0, 0.78, 1.05], [0.07, 0.7, 0.8], [0.03, 0.62, 1.1], [0.07, 0.54, 0.8], [0.0, 0.46, 0.95]];
  for (const run of runs) {
    const P = run.pts;
    if (P.length < 2) continue;
    if (run.stone) {
      // Muret : dessus, face côté route, face extérieure jusqu'au sol (pierre, teinte irrégulière).
      for (let k = 0; k + 1 < P.length; k++) {
        const a = P[k], b = P[k + 1];
        const v = 0.84 + 0.16 * Math.abs(Math.sin(k * 12.9898) * 43758.5453 % 1);
        // Couleurs linéaires (≈ pierre 0x9a9282 des ponts ; 0,62 sortait presque blanc au soleil).
        const kc = [0.3 * v, 0.28 * v, 0.24 * v];
        const kt = [0.38 * v, 0.36 * v, 0.31 * v];
        const q = (p: RailPoint, o: number, y: number) => [p.x + p.ox * o, y, p.z + p.oz * o];
        const in0 = (p: RailPoint) => q(p, 0, p.ground - 0.1);
        const in1 = (p: RailPoint) => q(p, 0, p.y + 0.55);
        const out1 = (p: RailPoint) => q(p, 0.42, p.y + 0.55);
        const out0 = (p: RailPoint) => q(p, 0.42, Math.min(p.ground, p.y) - 0.6);
        tri(wall, in0(a), in0(b), in1(b), kc); tri(wall, in0(a), in1(b), in1(a), kc);
        tri(wall, in1(a), in1(b), out1(b), kt); tri(wall, in1(a), out1(b), out1(a), kt);
        tri(wall, out1(a), out1(b), out0(b), kc); tri(wall, out1(a), out0(b), out0(a), kc);
      }
      continue;
    }
    for (let k = 0; k + 1 < P.length; k++) {
      const a = P[k], b = P[k + 1];
      for (let r = 0; r + 1 < RAIL.length; r++) {
        const [o0, h0, s0] = RAIL[r];
        const [o1, h1] = RAIL[r + 1];
        const g = [0.7 * s0, 0.72 * s0, 0.74 * s0];
        const A0 = [a.x + a.ox * o0, a.y + h0, a.z + a.oz * o0], B0 = [b.x + b.ox * o0, b.y + h0, b.z + b.oz * o0];
        const A1 = [a.x + a.ox * o1, a.y + h1, a.z + a.oz * o1], B1 = [b.x + b.ox * o1, b.y + h1, b.z + b.oz * o1];
        tri(rail, A0, B0, B1, g); tri(rail, A0, B1, A1, g);
      }
    }
    let acc = 0;
    for (let k = 0; k + 1 < P.length; k++) {
      const a = P[k], b = P[k + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      for (; acc < L; acc += 4) {
        const t = acc / L;
        const x = a.x + (b.x - a.x) * t + a.ox * 0.16, z = a.z + (b.z - a.z) * t + a.oz * 0.16;
        const top = a.y + (b.y - a.y) * t + 0.74;
        const bot = Math.min(a.ground + (b.ground - a.ground) * t, top - 0.6) - 0.3;
        m.makeScale(1, top - bot, 1).setPosition(x, bot, z);
        posts.push(m.clone());
      }
      acc -= L;
    }
  }
  const strip = (b: { pos: number[]; col: number[] }, mat: THREE.Material, name: string) => {
    if (!b.pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.name = name;
    out.push(mesh);
  };
  // 0.22.28 : Lambert à couleurs de sommets double face (même programme que bordures et repères,
  // un shader de moins à compiler) ; le métal Standard ne se voyait guère sous l'éclairage du jour.
  strip(rail, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'glissieres');
  // 0.22.6 : moellons au pixel (motif des ponts) ; le muret sortait en bloc gris uni.
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  masonry(wallMat);
  strip(wall, wallMat, 'parapets');
  if (posts.length) {
    // 0.22.25 : Lambert à couleurs de sommets, comme les poteaux et les bornes (un programme de moins).
    const g = new THREE.BoxGeometry(0.1, 1, 0.12).translate(0, 0.5, 0);
    const pc = new THREE.Color(0x8e9397);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [pc.r, pc.g, pc.b]).flat(), 3));
    const im = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), posts.length);
    posts.forEach((p, k) => im.setMatrixAt(k, p));
    im.computeBoundingSphere();
    im.castShadow = shadows;
    im.name = 'glissieres-poteaux';
    out.push(im);
  }
  return out;
}

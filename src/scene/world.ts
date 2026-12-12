// RiderBike — monde 3D (lot 2) : ciel HDRI, relief raccordé à la route, champs, forêts,
// hameaux, balises, montagnes à l'horizon, cycliste et caméra de poursuite.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { course, type Course, type CoursePoint } from './course';
import { fbm, mulberry32, valueNoise } from './noise';
import type { Quality } from './quality';
import { Rider } from './rider';

export type Progress = (pct: number, step: string) => void;

const ROAD_WIDTH = 6.5;
const BANK_DROP = 2.0;
/** Décalage du cycliste vers la droite du centre de la route. */
const LANE = 1.5;

// ------------------------------------------------------------------ textures

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Herbe en niveaux de gris légèrement verts : la teinte vient des couleurs du relief. */
function groundTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(7);
  return canvasTexture(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = fbm(x / 20, y / 20, 3) * 0.5 + rnd() * 0.5;
        const v = 120 + n * 80;
        const i = (y * s + x) * 4;
        img.data[i] = v * 0.97;
        img.data[i + 1] = v;
        img.data[i + 2] = v * 0.9;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

function asphaltTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(11);
  return canvasTexture(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const wear = fbm(x / 40, y / 40, 3);
        // Bandes de roulement un peu plus claires.
        const track = Math.exp(-(((x / s - 0.3) * 9) ** 2)) + Math.exp(-(((x / s - 0.7) * 9) ** 2));
        const g = 52 + rnd() * 26 + wear * 16 + track * 8;
        const i = (y * s + x) * 4;
        img.data[i] = g;
        img.data[i + 1] = g;
        img.data[i + 2] = g + 4;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = 'rgba(230,230,220,0.92)';
    ctx.fillRect(s * 0.035, 0, s * 0.022, s);
    ctx.fillRect(s * 0.943, 0, s * 0.022, s);
    ctx.fillRect(s * 0.492, 0, s * 0.016, s * 0.4);
  });
}

// ------------------------------------------------------------------ végétation et objets

function paint(g: THREE.BufferGeometry, color: THREE.Color, vary: number, rnd: () => number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // Un peu plus sombre en bas (occlusion approchée).
    const y = g.attributes.position.getY(i);
    const k = (1 + (rnd() - 0.5) * vary) * (0.75 + Math.min(1, Math.max(0, y / 8)) * 0.35);
    col[i * 3] = color.r * k;
    col[i * 3 + 1] = color.g * k;
    col[i * 3 + 2] = color.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function jitter(g: THREE.BufferGeometry, amount: number, rnd: () => number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let v = 0; v < p.count; v++) {
    const s = 1 + (rnd() - 0.5) * amount;
    p.setXYZ(v, p.getX(v) * s, p.getY(v) * (1 + (rnd() - 0.5) * amount * 0.5), p.getZ(v) * s);
  }
  return g;
}

type Kind = 'pin' | 'feuillu' | 'cypres' | 'buisson' | 'rocher';

function objectGeometry(kind: Kind, seed: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const bark = new THREE.Color(0x4a3526);
  const N = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
  if (kind === 'pin') {
    parts.push(paint(N(new THREE.CylinderGeometry(0.12, 0.28, 7, 5).translate(0, 3.5, 0)), bark, 0.2, rnd));
    const green = new THREE.Color(0x24492b);
    for (let i = 0; i < 5; i++) {
      const r = 2.4 - i * 0.42;
      const cone = new THREE.ConeGeometry(r, 2.8, 7, 1, true).translate(0, 3 + i * 1.45, 0);
      parts.push(paint(N(jitter(cone, 0.3, rnd)), green, 0.4, rnd));
    }
  } else if (kind === 'cypres') {
    parts.push(paint(N(new THREE.CylinderGeometry(0.1, 0.18, 2, 5).translate(0, 1, 0)), bark, 0.2, rnd));
    const g = new THREE.SphereGeometry(1, 7, 6).scale(1.1, 4.6, 1.1).translate(0, 5.2, 0);
    parts.push(paint(N(jitter(g, 0.18, rnd)), new THREE.Color(0x26402a), 0.35, rnd));
  } else if (kind === 'feuillu') {
    parts.push(paint(N(new THREE.CylinderGeometry(0.16, 0.32, 4.4, 6).translate(0, 2.2, 0)), bark, 0.2, rnd));
    parts.push(paint(N(new THREE.CylinderGeometry(0.06, 0.12, 2.2, 4).rotateZ(0.7).translate(0.7, 4.2, 0)), bark, 0.2, rnd));
    parts.push(paint(N(new THREE.CylinderGeometry(0.06, 0.12, 2.2, 4).rotateZ(-0.6).rotateY(2).translate(-0.4, 4.2, 0.5)), bark, 0.2, rnd));
    const green = new THREE.Color(0x45662d);
    for (let i = 0; i < 4; i++) {
      const blob = jitter(new THREE.IcosahedronGeometry(1.6 + rnd() * 0.9, 1), 0.35, rnd);
      blob.translate((rnd() - 0.5) * 2.6, 5.2 + rnd() * 2.2, (rnd() - 0.5) * 2.6);
      parts.push(paint(N(blob), green, 0.45, rnd));
    }
  } else if (kind === 'buisson') {
    const green = new THREE.Color(0x4b6a30);
    for (let i = 0; i < 3; i++) {
      const blob = jitter(new THREE.IcosahedronGeometry(0.7 + rnd() * 0.5, 0), 0.4, rnd);
      blob.translate((rnd() - 0.5) * 1.4, 0.5 + rnd() * 0.3, (rnd() - 0.5) * 1.4);
      parts.push(paint(N(blob), green, 0.4, rnd));
    }
  } else {
    const g = jitter(new THREE.DodecahedronGeometry(1, 0), 0.5, rnd).scale(1.2, 0.7, 1).translate(0, 0.2, 0);
    parts.push(paint(N(g), new THREE.Color(0x8a8780), 0.3, rnd));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** Arbre lointain très simple (quelques triangles). */
function farTreeGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(99);
  const g = new THREE.ConeGeometry(2.8, 11, 5, 1).translate(0, 5.5, 0).toNonIndexed();
  paint(g, new THREE.Color(0x2c4a2a), 0.3, rnd);
  g.computeVertexNormals();
  return g;
}

/** Maison : murs clairs avec fenêtres sombres, toit à deux pans (couleur par instance). */
function houseGeometries(): { walls: THREE.BufferGeometry; roof: THREE.BufferGeometry } {
  const rnd = mulberry32(5);
  const w = 9;
  const d = 7;
  const hgt = 5.2;
  const walls: THREE.BufferGeometry[] = [paint(new THREE.BoxGeometry(w, hgt, d).translate(0, hgt / 2 - 0.5, 0).toNonIndexed(), new THREE.Color(1, 1, 1), 0.04, rnd)];
  const dark = new THREE.Color(0.12, 0.13, 0.15);
  for (const z of [-d / 2 - 0.02, d / 2 + 0.02]) {
    for (const x of [-2.6, 0, 2.6]) {
      for (const y of [1.3, 3.6]) {
        if (z > 0 && x === 0 && y === 1.3) {
          walls.push(paint(new THREE.BoxGeometry(1.1, 2.1, 0.06).translate(x, 0.6, z).toNonIndexed(), new THREE.Color(0.32, 0.2, 0.12), 0, rnd));
          continue;
        }
        walls.push(paint(new THREE.BoxGeometry(1.0, 1.25, 0.06).translate(x, y, z).toNonIndexed(), dark, 0, rnd));
      }
    }
  }
  const wallsGeo = mergeGeometries(walls)!;
  // Toit : prisme le long de x, débord de 0,5 m.
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2 - 0.5, 0);
  shape.lineTo(0, 2.8);
  shape.lineTo(d / 2 + 0.5, 0);
  shape.lineTo(-d / 2 - 0.5, 0);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: w + 1, bevelEnabled: false }).translate(0, 0, -(w + 1) / 2).rotateY(Math.PI / 2).translate(0, hgt - 0.5, 0).toNonIndexed();
  paint(roof, new THREE.Color(1, 1, 1), 0.08, rnd);
  roof.computeVertexNormals();
  return { walls: wallsGeo, roof };
}

/** Balise de bord de route (blanche, bande noire). */
function postGeometry(): THREE.BufferGeometry {
  const rnd = mulberry32(3);
  return mergeGeometries([
    paint(new THREE.BoxGeometry(0.12, 0.8, 0.12).translate(0, 0.4, 0).toNonIndexed(), new THREE.Color(0.95, 0.95, 0.93), 0, rnd),
    paint(new THREE.BoxGeometry(0.125, 0.18, 0.125).translate(0, 0.78, 0).toNonIndexed(), new THREE.Color(0.08, 0.08, 0.08), 0, rnd),
  ])!;
}

// ------------------------------------------------------------------ recherche de la route la plus proche

class RoadIndex {
  private grid = new Map<string, number[]>();
  constructor(
    private c: Course,
    private cell = 60,
  ) {
    for (let i = 0; i < c.n; i += 2) {
      const k = this.key(c.x[i], c.z[i]);
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(i);
    }
  }
  private key(x: number, z: number): string {
    return `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
  }
  /** Distance au point de route le plus proche (≤ portée) et son indice ; Infinity au-delà. */
  nearest(x: number, z: number, range = 4): { d: number; i: number } {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let best = Infinity;
    let bi = -1;
    for (let a = -range; a <= range; a++) {
      for (let b = -range; b <= range; b++) {
        const list = this.grid.get(`${cx + a},${cz + b}`);
        if (!list) continue;
        for (const i of list) {
          const d = (this.c.x[i] - x) ** 2 + (this.c.z[i] - z) ** 2;
          if (d < best) {
            best = d;
            bi = i;
          }
        }
      }
    }
    return { d: Math.sqrt(best), i: bi };
  }
}

// ------------------------------------------------------------------ monde

export interface WorldStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  textures: number;
  geometries: number;
  pixelRatio: number;
  heapMo?: number;
}

export interface RideState {
  distance: number;
  cadenceRpm: number;
  speedKmh: number;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly course: Course = course();
  private sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
  private rider = new Rider();
  private running = false;
  private last = 0;
  private frames = 0;
  private fpsTime = 0;
  private scale = 1;
  private slowSince = 0;
  private fastSince = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInit = false;
  private pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  private index!: RoadIndex;
  stats: WorldStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0, textures: 0, geometries: 0, pixelRatio: 1 };
  /** État du cycliste (fourni par l'appli). */
  state: () => RideState = () => ({ distance: 0, cadenceRpm: 85, speedKmh: 28 });
  dynamicResolution = true;
  envSource = 'ciel calculé';

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly quality: Quality,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality.shadows > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.4, 14000);
    this.resize();
  }

  get maxPixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(this.maxPixelRatio * this.scale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  async build(progress: Progress): Promise<void> {
    const q = this.quality;
    const c = this.course;
    const step = async (pct: number, label: string) => {
      progress(pct, label);
      await new Promise((r) => setTimeout(r, 0));
    };

    // ---------------- ciel et lumière
    await step(4, 'Préparation du ciel');
    const fogColor = new THREE.Color(0xbfcddb);
    this.scene.fog = new THREE.Fog(fogColor, q.viewDistance * 0.3, q.viewDistance);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(210));
    const sky = new Sky();
    sky.scale.setScalar(13000);
    const u = sky.material.uniforms;
    u.turbidity.value = 4;
    u.rayleigh.value = 1.2;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(sunDir);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const skyScene = new THREE.Scene();
    skyScene.add(sky);
    this.scene.environment = pmrem.fromScene(skyScene, 0, 0.1, 1000).texture;
    // Le ciel calculé est très lumineux : reflets atténués, sinon tout paraît délavé.
    this.scene.environmentIntensity = 0.35;
    sky.material.fog = false;
    this.scene.add(sky);
    try {
      const hdr = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}hdri/ciel.hdr`);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      this.scene.environment = pmrem.fromEquirectangular(hdr).texture;
      this.scene.background = hdr;
      this.scene.environmentIntensity = 0.8;
      this.scene.backgroundIntensity = 0.95;
      this.scene.remove(sky);
      this.envSource = 'HDRI Poly Haven';
    } catch {
      this.envSource = 'ciel calculé (HDRI absent)';
    }
    pmrem.dispose();
    this.sunOffset.copy(sunDir).multiplyScalar(150);
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x55623a, 0.55));
    if (q.shadows > 0) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(q.shadows, q.shadows);
      const cam = this.sun.shadow.camera;
      cam.left = cam.bottom = -45;
      cam.right = cam.top = 45;
      cam.near = 10;
      cam.far = 400;
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.4;
    }

    // ---------------- route et accotements
    await step(12, 'Construction de la route');
    this.index = new RoadIndex(c);
    const n = c.n;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const bankPos: number[] = [];
    const bankCol: number[] = [];
    const bankUv: number[] = [];
    const bankIdx: number[] = [];
    const prof: [number, number][] = [
      [ROAD_WIDTH / 2, -0.03],
      [ROAD_WIDTH / 2 + 1.2, -0.1],
      [ROAD_WIDTH / 2 + 4, -0.6],
      [ROAD_WIDTH / 2 + 14, -BANK_DROP],
    ];
    const cols = prof.length * 2;
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      c.at(i * c.ds, this.pt);
      const rx = -this.pt.dz;
      const rz = this.pt.dx;
      const y = c.y[i];
      const along = k * c.ds;
      pos.push(c.x[i] - rx * (ROAD_WIDTH / 2), y + 0.02, c.z[i] - rz * (ROAD_WIDTH / 2), c.x[i] + rx * (ROAD_WIDTH / 2), y + 0.02, c.z[i] + rz * (ROAD_WIDTH / 2));
      uv.push(0, along / 12, 1, along / 12);
      if (k < n) {
        const b = k * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
      for (const s of [-1, 1]) {
        prof.forEach(([w, dy], j) => {
          bankPos.push(c.x[i] + rx * w * s, y + dy, c.z[i] + rz * w * s);
          // Bande stabilisée claire, puis herbe.
          const g = j === 1 ? [0.66, 0.63, 0.55] : [0.44, 0.56, 0.27];
          bankCol.push(...g);
          bankUv.push((w * s) / 14, along / 14);
        });
      }
      if (k < n) {
        const b = k * cols;
        for (let side = 0; side < 2; side++) {
          for (let j = 0; j < prof.length - 1; j++) {
            const a = b + side * prof.length + j;
            const d = a + cols;
            if (side === 0) bankIdx.push(a, d, a + 1, a + 1, d, d + 1);
            else bankIdx.push(a, a + 1, d, d, a + 1, d + 1);
          }
        }
      }
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    roadGeo.setIndex(idx);
    roadGeo.computeVertexNormals();
    const asphalt = asphaltTexture();
    const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({ map: asphalt, color: 0x84878c, roughness: 0.93, metalness: 0 }));
    road.receiveShadow = true;
    this.scene.add(road);
    const ground = groundTexture();
    ground.repeat.set(1, 1);
    const groundMat = new THREE.MeshLambertMaterial({ map: ground, vertexColors: true });
    const bankGeo = new THREE.BufferGeometry();
    bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bankPos, 3));
    bankGeo.setAttribute('color', new THREE.Float32BufferAttribute(bankCol, 3));
    bankGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bankUv, 2));
    bankGeo.setIndex(bankIdx);
    bankGeo.computeVertexNormals();
    const banks = new THREE.Mesh(bankGeo, groundMat);
    banks.receiveShadow = true;
    this.scene.add(banks);

    // ---------------- relief, champs et forêts
    await step(25, 'Construction du relief');
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, c.x[i]);
      maxX = Math.max(maxX, c.x[i]);
      minZ = Math.min(minZ, c.z[i]);
      maxZ = Math.max(maxZ, c.z[i]);
    }
    const margin = 1300;
    const sizeX = maxX - minX + 2 * margin;
    const sizeZ = maxZ - minZ + 2 * margin;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const segX = Math.round(q.terrainSegments * (sizeX / Math.max(sizeX, sizeZ)) * 1.4);
    const segZ = Math.round(q.terrainSegments * (sizeZ / Math.max(sizeX, sizeZ)) * 1.4);
    const cell = Math.max(sizeX / segX, sizeZ / segZ);
    const forest = (x: number, z: number) => fbm(x / 650 + 40, z / 650 - 12, 3);
    const isForest = (x: number, z: number) => forest(x, z) > 0.56;
    const inner = ROAD_WIDTH / 2 + Math.max(14, cell * 1.5);
    /** Hauteur du sol : raccordée à la route près d'elle, relief naturel au loin. */
    const heightAt = (x: number, z: number, near = this.index.nearest(x, z)) => {
      const natural = c.terrain(x, z) + (fbm(x / 170, z / 170, 4) - 0.5) * 34 * c.heightScale;
      if (near.i < 0) return natural;
      const ry = c.y[near.i];
      if (near.d < inner) return ry - BANK_DROP - 0.4;
      const k = THREE.MathUtils.smoothstep(near.d, inner, inner + 200);
      return ry - BANK_DROP + (natural - (ry - BANK_DROP)) * k;
    };
    this.heightAt = (x, z) => heightAt(x, z);
    const palette = [
      new THREE.Color(0.44, 0.57, 0.26),
      new THREE.Color(0.55, 0.63, 0.3),
      new THREE.Color(0.76, 0.67, 0.36),
      new THREE.Color(0.5, 0.42, 0.3),
      new THREE.Color(0.37, 0.5, 0.22),
      new THREE.Color(0.66, 0.68, 0.34),
    ];
    const forestCol = new THREE.Color(0.2, 0.3, 0.15);
    const verge = new THREE.Color(0.44, 0.56, 0.27);
    const terrainGeo = new THREE.PlaneGeometry(sizeX, sizeZ, segX, segZ).rotateX(-Math.PI / 2).translate(cx, 0, cz);
    const tp = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(tp.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < tp.count; i++) {
      const x = tp.getX(i);
      const z = tp.getZ(i);
      const near = this.index.nearest(x, z);
      tp.setY(i, heightAt(x, z, near));
      // Champs : parcelles irrégulières (bruit quantifié, bords déformés).
      const wx = x + (valueNoise(x / 90, z / 90) - 0.5) * 70;
      const wz = z + (valueNoise(x / 90 + 5, z / 90 + 9) - 0.5) * 70;
      const pick = Math.floor(valueNoise(Math.floor(wx / 140) * 1.7, Math.floor(wz / 110) * 1.3) * palette.length) % palette.length;
      col.copy(palette[pick]);
      const f = forest(x, z);
      if (f > 0.53) col.lerp(forestCol, Math.min(1, (f - 0.53) / 0.05));
      if (near.d < 40) col.lerp(verge, 1 - near.d / 40);
      const shade = 0.9 + fbm(x / 60, z / 60, 2) * 0.2;
      colors[i * 3] = col.r * shade;
      colors[i * 3 + 1] = col.g * shade;
      colors[i * 3 + 2] = col.b * shade;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // UV en mètres / 12 pour la texture d'herbe.
    const tuv = terrainGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tp.getX(i) / 12, tp.getZ(i) / 12);
    terrainGeo.computeVertexNormals();
    const terrain = new THREE.Mesh(terrainGeo, groundMat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);

    // ---------------- montagnes à l'horizon (sans brouillard, teinte de lointain)
    await step(38, 'Montagnes');
    {
      const segs = 160;
      const rings = 4;
      const mpos: number[] = [];
      const mcol: number[] = [];
      const midx: number[] = [];
      const haze = new THREE.Color(0x9fb2c8);
      const rock = new THREE.Color(0x6f7f86);
      const snow = new THREE.Color(0xeef3f7);
      const R = Math.max(sizeX, sizeZ) / 2 + 2600;
      for (let r = 0; r <= rings; r++) {
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const rad = R + r * 900;
          const ridge = fbm(Math.cos(a) * 6 + 50, Math.sin(a) * 6 + 50, 4);
          const hmax = 250 + ridge * ridge * 2200;
          const prof = r === 0 ? 0 : r === rings ? 0.35 : Math.sin((r / rings) * Math.PI * 0.9);
          const hgt = hmax * prof + (r === 0 ? -30 : 0);
          mpos.push(cx + Math.cos(a) * rad, hgt, cz + Math.sin(a) * rad);
          const base = hgt > 1100 ? snow : rock;
          const k = 0.55 + (r / rings) * 0.25;
          col.copy(base).lerp(haze, k);
          mcol.push(col.r, col.g, col.b);
        }
      }
      for (let r = 0; r < rings; r++) {
        for (let s = 0; s < segs; s++) {
          const a = r * (segs + 1) + s;
          const b = a + segs + 1;
          midx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.Float32BufferAttribute(mpos, 3));
      mg.setAttribute('color', new THREE.Float32BufferAttribute(mcol, 3));
      mg.setIndex(midx);
      mg.computeVertexNormals();
      const mountains = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
      this.scene.add(mountains);
    }

    // ---------------- végétation par tronçons (seuls les tronçons visibles sont dessinés)
    await step(48, 'Plantation des forêts');
    const vegMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const kinds: Kind[] = ['pin', 'feuillu', 'cypres', 'buisson', 'rocher'];
    const geos = Object.fromEntries(kinds.map((k, i) => [k, objectGeometry(k, 10 + i)])) as Record<Kind, THREE.BufferGeometry>;
    const rnd = mulberry32(42);
    const chunkLen = 300; // échantillons (≈ 600 m)
    const m = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const p = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const treeBudget = q.trees;
    const perChunk = Math.ceil(treeBudget / Math.ceil(n / chunkLen));
    let placedTotal = 0;
    for (let start = 0; start < n; start += chunkLen) {
      const lists: Record<Kind, THREE.Matrix4[]> = { pin: [], feuillu: [], cypres: [], buisson: [], rocher: [] };
      let guard = 0;
      let placed = 0;
      while (placed < perChunk && guard++ < perChunk * 12) {
        const i = start + Math.floor(rnd() * Math.min(chunkLen, n - start));
        c.at(i * c.ds, this.pt);
        const side = rnd() < 0.5 ? -1 : 1;
        const off = ROAD_WIDTH / 2 + 7 + Math.pow(rnd(), 1.6) * 230;
        const x = c.x[i] - this.pt.dz * off * side + (rnd() - 0.5) * 8;
        const z = c.z[i] + this.pt.dx * off * side + (rnd() - 0.5) * 8;
        const near = this.index.nearest(x, z);
        if (near.d < ROAD_WIDTH / 2 + 6) continue;
        const inForest = isForest(x, z);
        let kind: Kind;
        if (inForest) kind = rnd() < 0.6 ? 'pin' : rnd() < 0.85 ? 'feuillu' : 'buisson';
        else {
          // Hors forêt : haies et arbres isolés, plus serrés près de la route.
          const hedge = valueNoise(x / 40, z / 40) > 0.72;
          const r = rnd();
          if (hedge && r < 0.7) kind = r < 0.35 ? 'feuillu' : 'buisson';
          else if (r < 0.05) kind = 'feuillu';
          else if (r < 0.07) kind = 'cypres';
          else if (r < 0.1 && near.d < 40) kind = 'rocher';
          else continue;
        }
        const y = heightAt(x, z, near) - 0.2;
        const s = kind === 'rocher' ? 0.4 + rnd() * 1.1 : kind === 'buisson' ? 0.7 + rnd() * 0.8 : 0.75 + rnd() * 0.65;
        quat.setFromAxisAngle(yAxis, rnd() * Math.PI * 2);
        lists[kind].push(m.compose(p.set(x, y, z), quat, scl.set(s, s * (0.85 + rnd() * 0.3), s)).clone());
        placed++;
      }
      placedTotal += placed;
      for (const k of kinds) {
        const list = lists[k];
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(geos[k], vegMat, list.length);
        list.forEach((mt, j) => mesh.setMatrixAt(j, mt));
        mesh.computeBoundingSphere();
        // Ombres des arbres seulement en qualité haute (le passage d'ombre redessine tout le tronçon).
        mesh.castShadow = q.shadows >= 2048 && k !== 'rocher';
        mesh.receiveShadow = false;
        this.scene.add(mesh);
      }
      if (start % (chunkLen * 4) === 0) await step(48 + (start / n) * 20, 'Plantation des forêts');
    }
    this.treeCount = placedTotal;

    // ---------------- forêts lointaines (cônes simples)
    await step(70, 'Forêts lointaines');
    {
      const far: THREE.Matrix4[] = [];
      const want = q.trees * 2;
      let guard = 0;
      while (far.length < want && guard++ < want * 30) {
        const x = cx + (rnd() - 0.5) * sizeX * 0.97;
        const z = cz + (rnd() - 0.5) * sizeZ * 0.97;
        if (forest(x, z) < 0.57) continue;
        const near = this.index.nearest(x, z, 3);
        if (near.d < 240) continue;
        const s = 0.8 + rnd() * 0.6;
        quat.setFromAxisAngle(yAxis, rnd() * Math.PI);
        far.push(m.compose(p.set(x, heightAt(x, z, near) - 0.5, z), quat, scl.set(s, s, s)).clone());
      }
      if (far.length) {
        const mesh = new THREE.InstancedMesh(farTreeGeometry(), vegMat, far.length);
        far.forEach((mt, j) => mesh.setMatrixAt(j, mt));
        mesh.computeBoundingSphere();
        this.scene.add(mesh);
      }
    }

    // ---------------- hameaux
    await step(78, 'Construction des hameaux');
    {
      const { walls, roof } = houseGeometries();
      const houses: { m: THREE.Matrix4; wall: THREE.Color; roof: THREE.Color }[] = [];
      const wallCols = [0xf1e6d2, 0xe9dcc0, 0xf4efe6, 0xd9c7a6, 0xe8d5bd];
      const roofCols = [0xa8482e, 0xb85a36, 0x8f3d29, 0x5a5f66];
      for (const frac of [0.12, 0.43, 0.71, 0.9]) {
        const base = Math.floor(frac * n);
        const count = 4 + Math.floor(rnd() * 5);
        for (let h = 0; h < count; h++) {
          const i = (base + Math.floor((rnd() - 0.5) * 120) + n) % n;
          c.at(i * c.ds, this.pt);
          const side = rnd() < 0.5 ? -1 : 1;
          const off = ROAD_WIDTH / 2 + 16 + rnd() * 30;
          const x = c.x[i] - this.pt.dz * off * side;
          const z = c.z[i] + this.pt.dx * off * side;
          const near = this.index.nearest(x, z);
          if (near.d < ROAD_WIDTH / 2 + 12) continue;
          if (houses.some((o) => new THREE.Vector3().setFromMatrixPosition(o.m).distanceTo(p.set(x, 0, z)) < 16)) continue;
          // Façade tournée vers la route.
          const yaw = Math.atan2(this.pt.dx, this.pt.dz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + (rnd() - 0.5) * 0.3;
          quat.setFromAxisAngle(yAxis, yaw);
          const s = 0.85 + rnd() * 0.35;
          houses.push({
            m: m.compose(p.set(x, heightAt(x, z, near) + 0.2, z), quat, scl.set(s, 0.9 + rnd() * 0.3, s)).clone(),
            wall: new THREE.Color(wallCols[Math.floor(rnd() * wallCols.length)]),
            roof: new THREE.Color(roofCols[Math.floor(rnd() * roofCols.length)]),
          });
        }
      }
      const hmat = new THREE.MeshLambertMaterial({ vertexColors: true });
      const wm = new THREE.InstancedMesh(walls, hmat, houses.length);
      const rm = new THREE.InstancedMesh(roof, hmat, houses.length);
      houses.forEach((hh, j) => {
        wm.setMatrixAt(j, hh.m);
        rm.setMatrixAt(j, hh.m);
        wm.setColorAt(j, hh.wall);
        rm.setColorAt(j, hh.roof);
      });
      for (const mesh of [wm, rm]) {
        mesh.computeBoundingSphere();
        mesh.castShadow = q.shadows > 0;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
      }
    }

    // ---------------- balises de bord de route (tous les 50 m, des deux côtés)
    {
      const every = Math.round(50 / c.ds);
      const count = Math.floor(n / every) * 2;
      const posts = new THREE.InstancedMesh(postGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), count);
      let j = 0;
      for (let i = 0; i < n && j < count; i += every) {
        c.at(i * c.ds, this.pt);
        for (const s of [-1, 1]) {
          const off = ROAD_WIDTH / 2 + 1.0;
          quat.setFromAxisAngle(yAxis, Math.atan2(this.pt.dx, this.pt.dz));
          posts.setMatrixAt(j++, m.compose(p.set(c.x[i] - this.pt.dz * off * s, c.y[i] - 0.1, c.z[i] + this.pt.dx * off * s), quat, scl.set(1, 1, 1)));
        }
      }
      posts.count = j;
      posts.computeBoundingSphere();
      this.scene.add(posts);
    }

    // ---------------- cycliste
    await step(86, 'Préparation du cycliste');
    this.scene.add(this.rider.group);

    await step(90, 'Compilation des shaders');
    this.place(0);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    await step(100, 'Prêt');
  }

  treeCount = 0;
  /** Caméra : 0 derrière, 1 côté, 2 face, 3 haute. */
  view = 0;

  nextView(): void {
    this.view = (this.view + 1) % 4;
    this.camInit = false;
  }
  private sunOffset = new THREE.Vector3();
  heightAt: (x: number, z: number) => number = () => 0;

  /** Distance affichée : avance à chaque image et rejoint en douceur la distance calculée (10 fois par seconde). */
  private shown = NaN;

  private place(dt: number): void {
    const st = this.state();
    const c = this.course;
    if (Number.isNaN(this.shown) || dt === 0) this.shown = st.distance;
    else {
      this.shown += (st.speedKmh / 3.6) * dt;
      let err = st.distance - this.shown;
      if (err > c.length / 2) err -= c.length;
      if (err < -c.length / 2) err += c.length;
      if (Math.abs(err) > 30) this.shown = st.distance;
      else this.shown += err * Math.min(1, dt * 1.5);
      this.shown = ((this.shown % c.length) + c.length) % c.length;
    }
    const dist = this.shown;
    c.at(dist, this.pt);
    const rx = -this.pt.dz;
    const rz = this.pt.dx;
    const r = this.rider.group;
    r.position.set(this.pt.x + rx * LANE, this.pt.y + 0.02, this.pt.z + rz * LANE);
    r.rotation.order = 'YXZ';
    r.rotation.y = Math.atan2(this.pt.dx, this.pt.dz);
    r.rotation.x = -Math.atan(this.pt.grade / 100);
    this.rider.update(dt, st.cadenceRpm, st.speedKmh);
    // Caméra de poursuite : derrière et au-dessus, regard un peu devant le cycliste.
    const back = c.at(dist - 5.5);
    const ahead = c.at(dist + 8);
    let wantPos: THREE.Vector3;
    let wantLook: THREE.Vector3;
    const rp = r.position;
    if (this.view === 1) {
      // De côté (côté droit, transmission visible).
      wantPos = new THREE.Vector3(rp.x + rx * 3.2 + this.pt.dx * 0.6, rp.y + 1.1, rp.z + rz * 3.2 + this.pt.dz * 0.6);
      wantLook = new THREE.Vector3(rp.x, rp.y + 0.75, rp.z);
    } else if (this.view === 2) {
      // De face, trois quarts.
      wantPos = new THREE.Vector3(rp.x + this.pt.dx * 3.6 + rx * 1.2, rp.y + 1.35, rp.z + this.pt.dz * 3.6 + rz * 1.2);
      wantLook = new THREE.Vector3(rp.x, rp.y + 0.9, rp.z);
    } else if (this.view === 3) {
      // Vue haute, loin derrière.
      const far = c.at(dist - 22);
      wantPos = new THREE.Vector3(far.x + rx * LANE, far.y + 11, far.z + rz * LANE);
      wantLook = new THREE.Vector3(ahead.x + rx * LANE, ahead.y, ahead.z + rz * LANE);
    } else {
      wantPos = new THREE.Vector3(back.x + rx * (LANE - 0.3), Math.max(back.y, this.pt.y) + 2.0, back.z + rz * (LANE - 0.3));
      wantLook = new THREE.Vector3(ahead.x + rx * LANE, ahead.y + 1.0, ahead.z + rz * LANE);
    }
    // Jamais sous le terrain (talus, vue de côté).
    wantPos.y = Math.max(wantPos.y, this.heightAt(wantPos.x, wantPos.z) + 0.8);
    // Lissage des décalages par rapport au cycliste (pas des positions absolues) :
    // la caméra suit sans retard et sans à-coups.
    wantPos.sub(rp);
    wantLook.sub(rp);
    if (!this.camInit || dt === 0) {
      this.camPos.copy(wantPos);
      this.camLook.copy(wantLook);
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * 4);
      this.camPos.lerp(wantPos, k);
      this.camLook.lerp(wantLook, k);
    }
    this.camera.position.copy(this.camPos).add(rp);
    this.camera.lookAt(wantLook.copy(this.camLook).add(rp));
    // L'ombre suit le cycliste.
    this.sun.target.position.copy(r.position);
    this.sun.position.copy(r.position).add(this.sunOffset);
  }

  start(onStats?: (s: WorldStats) => void): void {
    this.running = true;
    this.last = performance.now();
    this.fpsTime = this.last;
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.place(dt);
      this.renderer.render(this.scene, this.camera);
      this.frames++;
      if (now - this.fpsTime >= 1000) {
        const fps = (this.frames * 1000) / (now - this.fpsTime);
        this.frames = 0;
        this.fpsTime = now;
        this.adapt(fps, now);
        const info = this.renderer.info;
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        this.stats = {
          fps,
          frameMs: 1000 / Math.max(1, fps),
          calls: info.render.calls,
          triangles: info.render.triangles,
          textures: info.memory.textures,
          geometries: info.memory.geometries,
          pixelRatio: this.renderer.getPixelRatio(),
          heapMo: mem ? mem.usedJSHeapSize / 1e6 : undefined,
        };
        onStats?.(this.stats);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Résolution dynamique : baisse si les i/s chutent, remonte doucement sinon. */
  private adapt(fps: number, now: number): void {
    if (!this.dynamicResolution) return;
    if (fps < 50) {
      this.fastSince = 0;
      if (!this.slowSince) this.slowSince = now;
      if (now - this.slowSince > 2000 && this.scale > 0.5) {
        this.scale = Math.max(0.5, this.scale - 0.1);
        this.slowSince = now;
        this.resize();
      }
    } else if (fps > 58) {
      this.slowSince = 0;
      if (!this.fastSince) this.fastSince = now;
      if (now - this.fastSince > 5000 && this.scale < 1) {
        this.scale = Math.min(1, this.scale + 0.1);
        this.fastSince = now;
        this.resize();
      }
    } else {
      this.slowSince = this.fastSince = 0;
    }
  }

  stop(): void {
    this.running = false;
  }

  dispose(): void {
    this.stop();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      for (const mt of Array.isArray(mat) ? mat : mat ? [mat] : []) {
        for (const v of Object.values(mt)) if (v instanceof THREE.Texture) v.dispose();
        mt.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

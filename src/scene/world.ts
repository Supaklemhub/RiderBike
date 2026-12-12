// RiderBike — scène 3D de référence (lot 0) : ciel, relief, route en boucle,
// arbres instanciés. Sert à mesurer les images par seconde sur l'iPad 9.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, mulberry32, valueNoise } from './noise';
import type { Quality } from './quality';

export type Progress = (pct: number, step: string) => void;

const ROAD_WIDTH = 6.5;

/** Relief de grande échelle, suivi par la route. */
function baseHeight(x: number, z: number): number {
  return (fbm(x / 900 + 10, z / 900 + 3, 3) - 0.5) * 120;
}

const BANK_DROP = 2.5;

/**
 * Hauteur du relief : sous la route et ses talus, un couloir abaissé (le maillage du relief
 * est trop grossier pour suivre la route) ; plus loin, le détail réapparaît progressivement.
 */
function terrainHeight(x: number, z: number, distToRoad: number, cell: number): number {
  const inner = ROAD_WIDTH / 2 + cell * 1.5;
  if (distToRoad < inner) return baseHeight(x, z) - BANK_DROP - 0.5;
  const k = THREE.MathUtils.smoothstep(distToRoad, inner, inner + 150);
  return baseHeight(x, z) - BANK_DROP * (1 - k) + detailHeight(x, z) * k;
}

/** Détail du relief, effacé près de la route. */
function detailHeight(x: number, z: number): number {
  return (fbm(x / 160, z / 160, 4) - 0.5) * 40;
}

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

function grassTexture(): THREE.CanvasTexture {
  const rnd = mulberry32(7);
  return canvasTexture(256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = fbm(x / 24, y / 24, 3) * 0.6 + rnd() * 0.4;
        const i = (y * s + x) * 4;
        img.data[i] = 70 + n * 50;
        img.data[i + 1] = 95 + n * 60;
        img.data[i + 2] = 40 + n * 25;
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
        const g = 58 + rnd() * 30 + wear * 18;
        const i = (y * s + x) * 4;
        img.data[i] = g;
        img.data[i + 1] = g;
        img.data[i + 2] = g + 3;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Lignes de rive continues et ligne centrale discontinue (u = travers, v = long).
    ctx.fillStyle = 'rgba(235,235,225,0.9)';
    ctx.fillRect(s * 0.04, 0, s * 0.02, s);
    ctx.fillRect(s * 0.94, 0, s * 0.02, s);
    ctx.fillRect(s * 0.49, 0, s * 0.02, s * 0.45);
  });
}

/** Arbre : tronc + feuillage, couleurs par sommet, un seul matériau. */
function treeGeometry(kind: 'pin' | 'feuillu', seed: number): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, color: THREE.Color, vary: number) => {
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = 1 + (rnd() - 0.5) * vary;
      col[i * 3] = color.r * k;
      col[i * 3 + 1] = color.g * k;
      col[i * 3 + 2] = color.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const bark = new THREE.Color(0x4a3526);
  if (kind === 'pin') {
    const trunk = new THREE.CylinderGeometry(0.12, 0.25, 6, 6).translate(0, 3, 0);
    parts.push(paint(trunk.toNonIndexed(), bark, 0.2));
    const green = new THREE.Color(0x1f4a2a);
    for (let i = 0; i < 4; i++) {
      const r = 2.2 - i * 0.45;
      const cone = new THREE.ConeGeometry(r, 3.2, 8, 1, true).translate(0, 3.2 + i * 1.6, 0);
      parts.push(paint(cone.toNonIndexed(), green, 0.35));
    }
  } else {
    const trunk = new THREE.CylinderGeometry(0.15, 0.3, 4, 6).translate(0, 2, 0);
    parts.push(paint(trunk.toNonIndexed(), bark, 0.2));
    const green = new THREE.Color(0x3d5f2a);
    for (let i = 0; i < 5; i++) {
      const blob = new THREE.IcosahedronGeometry(1.4 + rnd() * 0.8, 1);
      const p = blob.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < p.count; v++) {
        const s = 0.8 + rnd() * 0.4;
        p.setXYZ(v, p.getX(v) * s, p.getY(v) * s, p.getZ(v) * s);
      }
      blob.computeVertexNormals();
      blob.translate((rnd() - 0.5) * 2.2, 4.5 + rnd() * 2, (rnd() - 0.5) * 2.2);
      parts.push(paint(blob.toNonIndexed(), green, 0.4));
    }
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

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

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private road!: THREE.CatmullRomCurve3;
  private roadLength = 1;
  private distance = 0;
  private sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
  private running = false;
  private last = 0;
  private frames = 0;
  private fpsTime = 0;
  private scale = 1;
  private slowSince = 0;
  private fastSince = 0;
  stats: WorldStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0, textures: 0, geometries: 0, pixelRatio: 1 };
  /** Vitesse en km/h (fournie par le trainer ou le simulateur). */
  speedKmh = () => 30;
  dynamicResolution = true;
  envSource = 'ciel calculé';

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly quality: Quality,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = quality.shadows > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, quality.viewDistance);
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
    const step = async (pct: number, label: string) => {
      progress(pct, label);
      await new Promise((r) => setTimeout(r, 0));
    };

    await step(5, 'Préparation du ciel');
    const fogColor = new THREE.Color(0xc9d6e3);
    this.scene.fog = new THREE.Fog(fogColor, q.viewDistance * 0.25, q.viewDistance * 0.95);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(58), THREE.MathUtils.degToRad(200));
    const sky = new Sky();
    sky.scale.setScalar(10000);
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
    sky.material.fog = false;
    this.scene.add(sky);

    // Ciel photographique HDRI (Poly Haven, CC0) s'il a été téléchargé au déploiement.
    try {
      const hdr = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}hdri/ciel.hdr`);
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      this.scene.environment = pmrem.fromEquirectangular(hdr).texture;
      this.scene.background = hdr;
      this.scene.backgroundIntensity = 0.9;
      this.scene.remove(sky);
      this.envSource = 'HDRI Poly Haven';
    } catch {
      this.envSource = 'ciel calculé (HDRI absent)';
    }
    pmrem.dispose();

    this.sun.position.copy(sunDir).multiplyScalar(300);
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x5a6b3a, 0.6));
    if (q.shadows > 0) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(q.shadows, q.shadows);
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -90;
      c.right = c.top = 90;
      c.near = 10;
      c.far = 700;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.6;
    }

    await step(20, 'Préparation du parcours');
    const pts: THREE.Vector3[] = [];
    const n = 24;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 1500 + (valueNoise(i * 0.7, 3.1) - 0.5) * 900;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r * 0.75;
      pts.push(new THREE.Vector3(x, 0, z));
    }
    this.road = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const samples = 3000;
    const roadPts = this.road.getSpacedPoints(samples);
    for (const p of roadPts) p.y = baseHeight(p.x, p.z) + 0.25;
    this.road = new THREE.CatmullRomCurve3(roadPts.slice(0, -1), true);
    this.roadLength = this.road.getLength();

    await step(35, 'Construction de la route');
    const roadGeo = new THREE.BufferGeometry();
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    let along = 0;
    let prev = roadPts[0];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const p = this.road.getPointAt(t % 1);
      const tan = this.road.getTangentAt(t % 1);
      const side = new THREE.Vector3().crossVectors(tan, up).normalize().multiplyScalar(ROAD_WIDTH / 2);
      along += p.distanceTo(prev);
      prev = p;
      pos.push(p.x - side.x, p.y, p.z - side.z, p.x + side.x, p.y, p.z + side.z);
      uv.push(0, along / 12, 1, along / 12);
      if (i < samples) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    // Accotements : bande stabilisée puis talus qui descend jusqu'au couloir abaissé du relief.
    const cell = 5200 / q.terrainSegments;
    const bankW = cell * 1.7;
    const bankPos: number[] = [];
    const bankUv: number[] = [];
    const bankIdx: number[] = [];
    const prof: [number, number][] = [
      [ROAD_WIDTH / 2, -0.04],
      [ROAD_WIDTH / 2 + 2.5, -0.12],
      [ROAD_WIDTH / 2 + 8, -0.9],
      [ROAD_WIDTH / 2 + bankW, -BANK_DROP],
    ];
    const cols = prof.length * 2;
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) % 1;
      const pt = this.road.getPointAt(t);
      const tan = this.road.getTangentAt(t);
      const side = new THREE.Vector3().crossVectors(tan, up).normalize();
      const base = pt.y - 0.25;
      for (const sgn of [-1, 1]) {
        for (const [w, dy] of prof) {
          const y = dy <= -BANK_DROP ? baseHeight(pt.x + side.x * w * sgn, pt.z + side.z * w * sgn) - BANK_DROP : base + 0.25 + dy;
          bankPos.push(pt.x + side.x * w * sgn, y, pt.z + side.z * w * sgn);
          bankUv.push((w * sgn) / 14, (i * this.roadLength) / samples / 14);
        }
      }
      if (i < samples) {
        const k = i * cols;
        for (let side2 = 0; side2 < 2; side2++) {
          for (let j = 0; j < prof.length - 1; j++) {
            const a = k + side2 * prof.length + j;
            const b = a + cols;
            if (side2 === 0) bankIdx.push(a, b, a + 1, a + 1, b, b + 1);
            else bankIdx.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
      }
    }
    const bankGeo = new THREE.BufferGeometry();
    bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bankPos, 3));
    bankGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bankUv, 2));
    bankGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(bankPos.length).fill(0.9), 3));
    bankGeo.setIndex(bankIdx);
    bankGeo.computeVertexNormals();

    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    roadGeo.setIndex(idx);
    roadGeo.computeVertexNormals();
    const road = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({ map: asphaltTexture(), color: 0x7d8085, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    road.receiveShadow = true;
    this.scene.add(road);

    await step(50, 'Construction du relief');
    // Distance à la route approchée sur une grille grossière.
    const coarse = roadPts.filter((_, i) => i % 6 === 0);
    const distToRoad = (x: number, z: number) => {
      let best = Infinity;
      for (const p of coarse) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };
    const size = 5200;
    const seg = q.terrainSegments;
    const terrainGeo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
    const tp = terrainGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(tp.count * 3);
    for (let i = 0; i < tp.count; i++) {
      const x = tp.getX(i);
      const z = tp.getZ(i);
      const d = distToRoad(x, z);
      tp.setY(i, terrainHeight(x, z, d, cell));
      const c = 0.85 + fbm(x / 300, z / 300, 2) * 0.3;
      colors[i * 3] = c;
      colors[i * 3 + 1] = c;
      colors[i * 3 + 2] = c * 0.95;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();
    const grass = grassTexture();
    grass.repeat.set(size / 14, size / 14);
    const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 1 }));
    terrain.receiveShadow = true;
    this.scene.add(terrain);
    const banks = new THREE.Mesh(bankGeo, terrain.material);
    banks.receiveShadow = true;
    this.scene.add(banks);

    await step(65, 'Plantation des arbres');
    const rnd = mulberry32(42);
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: false });
    const kinds: ['pin' | 'feuillu', number][] = [
      ['pin', Math.round(q.trees * 0.55)],
      ['feuillu', Math.round(q.trees * 0.45)],
    ];
    const m = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (const [kind, count] of kinds) {
      const mesh = new THREE.InstancedMesh(treeGeometry(kind, kind === 'pin' ? 1 : 2), treeMat, count);
      let placed = 0;
      let guard = 0;
      while (placed < count && guard++ < count * 20) {
        const base = roadPts[Math.floor(rnd() * samples)];
        const off = 9 + Math.pow(rnd(), 2.2) * 260;
        const ang = rnd() * Math.PI * 2;
        const x = base.x + Math.cos(ang) * off;
        const z = base.z + Math.sin(ang) * off;
        if (distToRoad(x, z) < 8) continue;
        // Bosquets : densité modulée par le bruit.
        if (fbm(x / 220, z / 220, 2) < 0.42) continue;
        const d = distToRoad(x, z);
        if (d < ROAD_WIDTH / 2 + cell * 1.8) continue;
        const y = terrainHeight(x, z, d, cell) - 0.3;
        const s = 0.75 + rnd() * 0.7;
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
        m.compose(p.set(x, y, z), quat, scl.set(s, s * (0.85 + rnd() * 0.3), s));
        mesh.setMatrixAt(placed++, m);
      }
      mesh.count = placed;
      mesh.castShadow = q.shadows > 0;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }

    await step(85, 'Compilation des shaders');
    this.placeCamera(0);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    await step(100, 'Prêt');
  }

  private placeCamera(dt: number): void {
    this.distance = (this.distance + (this.speedKmh() / 3.6) * dt) % this.roadLength;
    const t = this.distance / this.roadLength;
    const pos = this.road.getPointAt(t);
    const ahead = this.road.getPointAt((t + 25 / this.roadLength) % 1);
    const tan = this.road.getTangentAt(t);
    const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
    // Position d'un cycliste sur la voie de droite, yeux à 1,6 m.
    this.camera.position.copy(pos).addScaledVector(right, 1.6).add(new THREE.Vector3(0, 1.6, 0));
    ahead.addScaledVector(right, 1.6).add(new THREE.Vector3(0, 1.3, 0));
    this.camera.lookAt(ahead);
    // L'ombre suit le cycliste.
    this.sun.target.position.copy(this.camera.position);
    this.sun.position.copy(this.camera.position).add(new THREE.Vector3().setFromSphericalCoords(300, THREE.MathUtils.degToRad(58), THREE.MathUtils.degToRad(200)));
  }

  start(onStats?: (s: WorldStats) => void): void {
    this.running = true;
    this.last = performance.now();
    this.fpsTime = this.last;
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.placeCamera(dt);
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
  }
}

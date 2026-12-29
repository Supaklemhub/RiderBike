import * as THREE from 'three';
import { MIRROR_HOLD, screenLike } from './city';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/**
 * Quais de Bordeaux (0.13.11), d'après des photos des quais (idées seulement) :
 * - sol entre la route et la Garonne : bande de pavés multicolores, promenade en béton rosé,
 *   parterres plantés en longues bandes là où le quai est large, bordure de granit au bord ;
 * - mur de quai vertical en pierre jusque sous l'eau ;
 * - garde-corps (poteaux, main courante en bois, câbles), bittes d'amarrage noires ;
 * - plateforme du tram côté façades (rails dans un dallage gris) ;
 * - miroir d'eau devant la place de la Bourse (reflet réel en qualité moyenne et haute).
 * Un seul matériau à motifs calculés au pixel (attribut `aQ`) pour le sol, le mur et le tram.
 */

/** Une rangée du quai : bord intérieur (après le trottoir) et bord de l'eau, hauteur du sol. */
export interface QuayRow {
  /** Point de la route et direction vers l'eau (unitaire). */
  x: number;
  z: number;
  ox: number;
  oz: number;
  /** Distances depuis l'axe : début du quai, bord de l'eau. */
  a: number;
  w: number;
  y: number;
  /** Distance le long du tracé (m). */
  s: number;
  /** Parterres permis (faux autour du miroir d'eau). */
  gardens?: boolean;
  /** Bord de l'eau du masque (distance depuis l'axe) et niveau de l'eau. */
  edge: number;
  wl: number;
}

/** Bande du tram : côté opposé, de `a` à `a + 6` m. */
export interface TramRow {
  x: number;
  z: number;
  ox: number;
  oz: number;
  a: number;
  y: number;
  s: number;
}

const QUAY_GLSL_COMMON = `
varying vec3 vQ;
float qH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float qN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(qH(i), qH(i + vec2(1.0, 0.0)), f.x), mix(qH(i + vec2(0.0, 1.0)), qH(i + vec2(1.0, 1.0)), f.x), f.y); }
`;

/** Matériau du quai : x = distance au bord intérieur (m), y = distance le long (m), z = largeur
 *  (> 0 sol), −1 mur (x = profondeur), −2 plateforme du tram. */
function quayMaterial(winter = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aQ;\nvarying vec3 vQ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = aQ;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>' + QUAY_GLSL_COMMON)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float u = vQ.x, v = vQ.y, W = vQ.z;
          // W + 10000 : quai sans parterres (abords du miroir d'eau).
          float noG = step(9000.0, W);
          W -= 10000.0 * noG;
          float px = max(fwidth(u), fwidth(v));
          float far = smoothstep(0.03, 0.12, px);
          vec3 col;
          if (W < -1.5) {
            // Plateforme du tram : dallage gris clair, deux voies (rails brillants, gorge sombre).
            vec2 c = floor(vec2(u / 0.6, v / 1.2 + 0.5 * floor(u / 0.6)));
            col = vec3(0.5, 0.5, 0.49) * (0.9 + 0.14 * qH(c));
            float j = max(1.0 - smoothstep(0.0, 0.025, min(fract(u / 0.6), 1.0 - fract(u / 0.6)) * 0.6),
                          1.0 - smoothstep(0.0, 0.025, min(fract(v / 1.2 + 0.5 * floor(u / 0.6)), 1.0 - fract(v / 1.2 + 0.5 * floor(u / 0.6))) * 1.2));
            col *= 1.0 - 0.25 * j * (1.0 - far);
            for (int k = 0; k < 4; k++) {
              float r = (k < 2 ? 1.4 : 4.6) + (k == 0 || k == 2 ? -0.72 : 0.72);
              float d = abs(u - r);
              col = mix(col, vec3(0.16), 1.0 - smoothstep(0.05, 0.08 + px, d));
              col = mix(col, vec3(0.62, 0.62, 0.64), (1.0 - smoothstep(0.02, 0.035 + px, abs(d - 0.065))) * (1.0 - far));
            }
          } else if (W < -0.5) {
            // Mur de quai : moellons de pierre en assises décalées, coulures, algues sous l'eau.
            float row = floor(u / 0.42);
            float cu = v / 1.1 + 0.5 * mod(row, 2.0);
            vec2 c = vec2(floor(cu), row);
            col = vec3(0.74, 0.69, 0.58) * (0.85 + 0.22 * qH(c));
            float j = max(1.0 - smoothstep(0.0, 0.05, min(fract(cu), 1.0 - fract(cu))), 1.0 - smoothstep(0.0, 0.1, min(fract(u / 0.42), 1.0 - fract(u / 0.42))));
            col *= 1.0 - 0.35 * j * (1.0 - far);
            col *= 1.0 - 0.3 * smoothstep(0.4, 0.8, qN(vec2(v * 0.6, u * 0.12)));
            // Marque de marée verdâtre juste au-dessus de l'eau (4,2 m sous le quai).
            col = mix(col, vec3(0.36, 0.38, 0.27), smoothstep(3.0, 4.0, u + qN(vec2(v * 0.3, 1.0)) * 0.6));
          } else if (u < 6.0) {
            // Pavés de granit multicolores (gris, rose, beige, bleuté), en rangs décalés.
            float row = floor(v / 0.14);
            float cu = u / 0.15 + qH(vec2(row, 3.0)) * 0.7;
            vec2 c = vec2(floor(cu), row);
            float h = qH(c);
            col = h < 0.35 ? vec3(0.55, 0.55, 0.55) : h < 0.55 ? vec3(0.58, 0.52, 0.5) : h < 0.85 ? vec3(0.6, 0.57, 0.52) : vec3(0.52, 0.54, 0.57);
            col *= 0.9 + 0.16 * qH(c + 7.0);
            col *= 0.85 + 0.25 * qH(c + 7.1);
            float j = max(1.0 - smoothstep(0.0, 0.12, min(fract(cu), 1.0 - fract(cu))), 1.0 - smoothstep(0.0, 0.12, min(fract(v / 0.14), 1.0 - fract(v / 0.14))));
            col = mix(col * (1.0 - 0.45 * j), vec3(0.54, 0.52, 0.5), far);
          } else if (u > W - 0.7) {
            // Bordure de granit au bord de l'eau.
            col = vec3(0.7, 0.69, 0.66) * (0.92 + 0.1 * qH(vec2(floor(v / 1.3), 1.0)));
            col *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.04, min(fract(v / 1.3), 1.0 - fract(v / 1.3)))) * (1.0 - far);
          } else if (noG < 0.5 && W > 46.0 && u > 8.0 && u < W - 16.0 && qN(vec2(v / 90.0, 5.0)) > 0.35) {
            // Parterres en longues bandes parallèles au fleuve : herbe, fleurs, graminées, terre ;
            // allées claires tous les 4 rangs et coupures transversales.
            float k = floor((u - 8.0) / 2.3);
            float h = qH(vec2(k, floor(v / 60.0)));
            float path = step(3.5, mod(k, 5.0)) + step(0.92, fract(v / 38.0));
            vec3 g = vec3(0.24, 0.36, 0.14) * (0.8 + 0.4 * qN(vec2(u, v) * 1.7));
            float hf = qH(vec2(k, 9.0)); vec3 fl = hf < 0.25 ? vec3(0.95, 0.5, 0.1) : hf < 0.5 ? vec3(0.85, 0.4, 0.66) : hf < 0.72 ? vec3(0.86, 0.14, 0.12) : hf < 0.86 ? vec3(0.96, 0.9, 0.3) : vec3(0.55, 0.4, 0.82);
            vec3 bed = h < 0.3 ? g : h < 0.72 ? mix(g, fl, smoothstep(0.45, 0.68, qN(vec2(u, v) * 4.0)) * (1.0 - far * 0.5)) : h < 0.85 ? vec3(0.45, 0.48, 0.3) : vec3(0.3, 0.22, 0.15);
${winter ? `            // Hiver : massifs défleuris (terre et quelques touffes), herbe ternie.
            bed = h < 0.3 ? g * vec3(1.15, 0.92, 0.8) : h < 0.85 ? mix(vec3(0.31, 0.24, 0.17), vec3(0.3, 0.34, 0.2), smoothstep(0.52, 0.72, qN(vec2(u, v) * 3.0)) * (1.0 - far * 0.6)) : vec3(0.3, 0.22, 0.15);
` : ''}            col = path > 0.5 ? vec3(0.7, 0.66, 0.58) : bed;
          } else {
            // Promenade en béton désactivé rosé, joints tous les 6 m, plaques plus claires.
            col = vec3(0.71, 0.66, 0.55) * (0.92 + 0.1 * qN(vec2(u, v) * 0.35));
            float j = 1.0 - smoothstep(0.0, 0.02, min(fract(v / 6.0), 1.0 - fract(v / 6.0)) * 6.0);
            col *= 1.0 - 0.2 * j * (1.0 - far);
            col *= 0.96 + 0.08 * qH(floor(vec2(u, v) * 4.0)) * (1.0 - far);
          }
          // Teintes écrites en sRGB : ramenées en linéaire (sinon tout sort délavé).
          diffuseColor.rgb = col * col;
        }`,
      );
  };
  mat.customProgramCacheKey = () => (winter ? 'quay7-hiver' : 'quay7');
  return mat;
}

/** Objets fins (câbles, poteaux) : fondus de 0,7 × `far` à `far`, où ils se cassent en pointillés
 *  sombres (capture de l'utilisateur, garde-corps de la rive d'en face). */
function nearOnly<M extends THREE.Material>(mat: M, far: number): M {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  {
    float nfD = smoothstep(${(far * 0.7).toFixed(1)}, ${far.toFixed(1)}, length(vViewPosition));
    if (nfD > fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453)) discard;
  }`);
  };
  mat.customProgramCacheKey = () => `near-only3-${far}`;
  return mat;
}

/** Suites de rangées consécutives (écart ≤ 2 pas) → maillages. */
function runsOf<T extends { s: number }>(rows: T[], step: number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const r of rows) {
    if (cur.length && r.s - cur[cur.length - 1].s > step * 2.5) {
      if (cur.length > 2) out.push(cur);
      cur = [];
    }
    cur.push(r);
  }
  if (cur.length > 2) out.push(cur);
  return out;
}

export interface QuayOpts {
  step: number;
  ground: (x: number, z: number) => number;
  terrain: (x: number, z: number) => number;
  /** Couleur de l'eau du fleuve (limon). */
  water: number;
  shadows: boolean;
  winter?: boolean;
  /** Miroir d'eau : centre (x, z), demi-longueur le long du quai, demi-largeur, angle. */
  mirror?: { x: number; z: number; y: number; hl: number; hw: number; yaw: number } | null;
  reflect: number;
}

export function buildQuays(quays: QuayRow[][], trams: TramRow[], o: QuayOpts): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const mat = quayMaterial(o.winter);
  const pos: number[] = [];
  const q: number[] = [];
  const idx: number[] = [];
  const COLS = 7;
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  // Garde-corps et bittes.
  const rail = { pos: [] as number[], col: [] as number[] };
  const bank = { pos: [] as number[], idx: [] as number[] };
  const posts: THREE.Matrix4[] = [];
  const bitts: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  const strip = (pa: number[], pb: number[], h0: number, h1: number, k: number[]) => {
    rail.pos.push(pa[0], pa[1] + h0, pa[2], pb[0], pb[1] + h0, pb[2], pb[0], pb[1] + h1, pb[2], pa[0], pa[1] + h0, pa[2], pb[0], pb[1] + h1, pb[2], pa[0], pa[1] + h1, pa[2]);
    for (let t = 0; t < 6; t++) rail.col.push(k[0], k[1], k[2]);
  };
  for (const side of quays) {
    for (const run of runsOf(side, o.step)) {
      // Sol : COLS colonnes du bord intérieur au bord de l'eau.
      const base = pos.length / 3;
      for (const r of run) {
        const W = r.w - r.a;
        for (let k = 0; k < COLS; k++) {
          const t = k / (COLS - 1);
          const d = r.a + W * t;
          const x = r.x + r.ox * d, z = r.z + r.oz * d;
          const y = Math.max(r.y, o.ground(x, z) + 0.04);
          pos.push(x, y, z);
          q.push(W * t, r.s, r.gardens === false ? W + 10000 : W);
        }
      }
      for (let j = 0; j + 1 < run.length; j++) for (let k = 0; k + 1 < COLS; k++) {
        const a = base + j * COLS + k, b = a + COLS;
        quad(a, b, b + 1, a + 1);
      }
      // Mur de quai : du bord jusqu'à 7 m plus bas.
      const wb = pos.length / 3;
      for (const r of run) {
        const x = r.x + r.ox * r.w, z = r.z + r.oz * r.w;
        const y = Math.max(r.y, o.ground(x, z) + 0.04);
        pos.push(x, y, z, x, y - 7, z);
        q.push(0, r.s, -1, 7, r.s, -1);
      }
      for (let j = 0; j + 1 < run.length; j++) quad(wb + j * 2, wb + j * 2 + 2, wb + j * 2 + 3, wb + j * 2 + 1);
      // Eau au pied du mur : nappe qui descend de 2,4 m sous le quai jusqu'au niveau du fleuve,
      // 25 m au-delà du bord du masque (le relief grossier y fait un talus).
      const bb = bank.pos.length / 3;
      for (const r of run) {
        const far = Math.max(r.w + 8, r.edge + 25);
        for (let k = 0; k < 5; k++) {
          const t = k / 4;
          const d = r.w + (far - r.w) * t;
          const x = r.x + r.ox * d, z = r.z + r.oz * d;
          // Sous le niveau du fleuve : là où l'eau de la Garonne existe, elle passe devant.
          bank.pos.push(x, r.wl - 0.06, z);
        }
      }
      for (let j = 0; j + 1 < run.length; j++) for (let k = 0; k < 4; k++) {
        const a = bb + j * 5 + k, b = a + 5;
        bank.idx.push(a, b, b + 1, a, b + 1, a + 1);
      }
      // Garde-corps à 0,25 m du bord, bittes à 1 m, tous les 2,2 m / 18 m.
      let accP = 0, accB = 9;
      for (let j = 0; j + 1 < run.length; j++) {
        const r0 = run[j], r1 = run[j + 1];
        const P = (r: QuayRow, d: number) => {
          const x = r.x + r.ox * (r.w - d), z = r.z + r.oz * (r.w - d);
          return [x, Math.max(r.y, o.ground(x, z) + 0.04), z];
        };
        const a = P(r0, 0.25), b = P(r1, 0.25);
        const wood = [0.42, 0.3, 0.2];
        strip(a, b, 1.02, 1.08, wood);
        for (const h of [0.3, 0.5, 0.7, 0.88]) strip(a, b, h, h + 0.012, [0.5, 0.52, 0.55]);
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
        for (; accP < L; accP += 2.2) {
          const t = accP / L;
          posts.push(m.makeTranslation(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t).clone());
        }
        accP -= L;
        for (; accB < L; accB += 18) {
          const t = accB / L;
          const c0 = P(r0, 1.0), c1 = P(r1, 1.0);
          bitts.push(m.makeTranslation(c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t).clone());
        }
        accB -= L;
      }
    }
  }
  // Plateforme du tram (6 m de large).
  for (const run of runsOf(trams, o.step)) {
    const base = pos.length / 3;
    for (const r of run) {
      for (const d of [0, 3, 6]) {
        const x = r.x + r.ox * (r.a + d), z = r.z + r.oz * (r.a + d);
        pos.push(x, Math.max(r.y, o.ground(x, z) + 0.04), z);
        q.push(d, r.s, -2);
      }
    }
    for (let j = 0; j + 1 < run.length; j++) for (let k = 0; k < 2; k++) {
      const a = base + j * 3 + k, b = a + 3;
      quad(a, b, b + 1, a + 1);
    }
  }
  if (idx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.name = 'quais';
    out.push(mesh);
  }
  if (bank.idx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bank.pos, 3));
    g.setIndex(bank.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: o.water, roughness: 0.18, metalness: 0, envMapIntensity: 1.1, side: THREE.DoubleSide }));
    mesh.name = 'quais-eau';
    out.push(mesh);
  }
  if (rail.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(rail.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rail.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, nearOnly(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 60));
    mesh.castShadow = o.shadows;
    mesh.name = 'garde-corps';
    out.push(mesh);
  }
  const inst = (g: THREE.BufferGeometry, mat2: THREE.Material, list: THREE.Matrix4[], name: string) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(g, mat2, list.length);
    list.forEach((mt, k) => im.setMatrixAt(k, mt));
    im.computeBoundingSphere();
    im.castShadow = o.shadows;
    im.name = name;
    out.push(im);
  };
  inst(new THREE.BoxGeometry(0.05, 1.05, 0.05).translate(0, 0.525, 0), nearOnly(new THREE.MeshLambertMaterial({ color: 0x3e4247 }), 60), posts, 'garde-corps-poteaux');
  const bitt = new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.17, 0.08], [0.13, 0.12], [0.11, 0.42], [0.2, 0.5], [0.21, 0.58], [0, 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
  inst(bitt, nearOnly(new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.5, metalness: 0.4 }), 110), bitts, 'bittes');
  if (o.mirror) out.push(mirrorMesh(o.mirror, o.reflect));
  return out;
}

/** Miroir d'eau : 2 cm d'eau sur une dalle de granit sombre. `reflect` : taille de la texture
 *  du reflet (0 : simple reflet de l'environnement, qualité basse). */
function mirrorMesh(mr: NonNullable<QuayOpts['mirror']>, reflect: number): THREE.Object3D {
  const g = new THREE.PlaneGeometry(mr.hl * 2, mr.hw * 2).rotateX(-Math.PI / 2);
  if (reflect > 0) {
    const r = new Reflector(new THREE.PlaneGeometry(mr.hl * 2, mr.hw * 2), { textureWidth: reflect, textureHeight: reflect, color: 0x868f97, clipBias: 0.003 });
    // 0.22.24 : rendu comme l'écran (`screenLike`), image décodée et sans seconde tonalité.
    screenLike(r.getRenderTarget());
    const rm = r.material as THREE.ShaderMaterial;
    rm.fragmentShader = rm.fragmentShader.replace('vec4 base = texture2DProj( tDiffuse, vUv );', 'vec4 base = sRGBTransferEOTF( texture2DProj( tDiffuse, vUv ) );');
    rm.toneMapped = false;
    r.rotation.set(-Math.PI / 2, mr.yaw, 0, 'YXZ');
    const center = new THREE.Vector3(mr.x, mr.y + 0.2, mr.z);
    r.position.copy(center);
    // Le reflet refait un rendu de la scène : seulement à moins de 320 m.
    const base = r.onBeforeRender;
    r.onBeforeRender = function (renderer, scene, camera, ...rest) {
      if (performance.now() >= MIRROR_HOLD.until && camera.position.distanceTo(center) < 320) base.call(this, renderer, scene, camera, ...rest);
    };
    r.name = 'miroir-eau';
    const grp = new THREE.Group();
    grp.add(r, slab(mr), chainPosts(mr));
    return grp;
  }
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x3d444b, roughness: 0.06, metalness: 0.0, envMapIntensity: 1.3 }));
  mesh.rotation.y = mr.yaw;
  mesh.position.set(mr.x, mr.y + 0.2, mr.z);
  mesh.name = 'miroir-eau';
  const grp = new THREE.Group();
  grp.add(mesh, slab(mr), chainPosts(mr));
  return grp;
}

/** Dalle de granit sombre sous le miroir, un peu plus grande (bord de 1 m). */
function slab(mr: NonNullable<QuayOpts['mirror']>): THREE.Mesh {
  const g = new THREE.BoxGeometry(mr.hl * 2 + 2, 0.22, mr.hw * 2 + 2);
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x9c978d }));
  m.rotation.y = mr.yaw;
  m.position.set(mr.x, mr.y + 0.08, mr.z);
  m.receiveShadow = true;
  return m;
}

/** Potelets de pierre reliés par des chaînes autour du miroir (photo de l'utilisateur), à 2,2 m du
 *  bord de la dalle, tous les 3,6 m, avec un passage de 7 m tous les 30 m environ. Pied prolongé
 *  d'un mètre sous le sol (la dalle est posée au point le plus haut). */
function chainPosts(mr: NonNullable<QuayOpts['mirror']>): THREE.Mesh {
  const post = new THREE.LatheGeometry([[0, -1], [0.14, -1], [0.14, 0.42], [0.12, 0.52], [0.07, 0.6], [0, 0.62]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, hex: number) => {
    const ng = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(hex);
    const n = ng.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ng.deleteAttribute('uv');
    return ng;
  };
  const A = mr.hl + 2.2, B = mr.hw + 2.2;
  // Contour fermé, parcouru par pas de 3,6 m ; un passage tous les 8 intervalles.
  const corners: [number, number][] = [[-A, -B], [A, -B], [A, B], [-A, B], [-A, -B]];
  const pts: ([number, number] | null)[] = [];
  let k = 0;
  for (let e = 0; e < 4; e++) {
    const [x0, z0] = corners[e], [x1, z1] = corners[e + 1];
    const L = Math.hypot(x1 - x0, z1 - z0);
    const m = Math.max(1, Math.round(L / 3.6));
    for (let j = 0; j < m; j++, k++) {
      const t = j / m;
      pts.push(k % 8 === 4 ? null : [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
  }
  pts.forEach((p) => { if (p) parts.push(paint(post.clone().translate(p[0], 0, p[1]), 0xcfc3a6)); });
  // Chaîne : 6 segments en chaînette entre deux potelets voisins (pas de part et d'autre d'un passage).
  for (let j = 0; j < pts.length; j++) {
    const a = pts[j], b = pts[(j + 1) % pts.length];
    if (!a || !b) continue;
    let prev: THREE.Vector3 | null = null;
    for (let t = 0; t <= 6; t++) {
      const u = t / 6;
      const cur = new THREE.Vector3(a[0] + (b[0] - a[0]) * u, 0.5 - 0.22 * 4 * u * (1 - u), a[1] + (b[1] - a[1]) * u);
      if (prev) {
        const len = cur.distanceTo(prev);
        const g = new THREE.BoxGeometry(0.035, 0.035, len);
        g.lookAt(cur.clone().sub(prev));
        g.translate((cur.x + prev.x) / 2, (cur.y + prev.y) / 2, (cur.z + prev.z) / 2);
        parts.push(paint(g, 0x1d1e20));
      }
      prev = cur;
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts)!, nearOnly(new THREE.MeshLambertMaterial({ vertexColors: true }), 90));
  mesh.rotation.y = mr.yaw;
  mesh.position.set(mr.x, mr.y, mr.z);
  mesh.name = 'potelets-chaines';
  return mesh;
}

// ------------------------------------------------------------------ tram

/** Rame à plancher bas de 7 caisses (≈ 44 m) : caisse bleu acier métallisé (photo de
 *  l'utilisateur), bas et portes argentés, toit arrondi, vitres à part (`glass`, matériau
 *  réfléchissant). Cabine : avant arrondi et incliné, pantographe replié. Repère : z vers l'avant. */
function tramModule(cab: boolean): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const L = 6.1;
  const parts: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, hex: number) => {
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(hex);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const nose = (g: THREE.BufferGeometry, from = 1.2) => {
    // Nez : resserré et arrondi sur le dernier mètre et demi, pare-brise incliné.
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      const t = THREE.MathUtils.clamp((z - (L / 2 - 1.6)) / 1.6, 0, 1);
      p.setX(i, p.getX(i) * (1 - 0.22 * t * t));
      const y = p.getY(i);
      if (y > from) p.setZ(i, z - 0.55 * t * ((y - from) / 2.2));
    }
  };
  const body = (y0: number, y1: number, hw: number, hex: number, top = 0) => {
    const g = new THREE.BoxGeometry(hw * 2, y1 - y0, L, 1, 1, cab ? 6 : 1).translate(0, (y0 + y1) / 2, 0);
    // Toit arrondi : arêtes du haut rentrées.
    if (top) {
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > y1 - 0.01) p.setX(i, p.getX(i) * top);
    }
    if (cab) nose(g);
    g.computeVertexNormals();
    return paint(g.toNonIndexed(), hex);
  };
  parts.push(body(0.32, 0.95, 1.2, 0x9aa2a8));
  parts.push(body(0.95, 1.08, 1.205, 0x3c5c78));
  parts.push(body(1.08, 2.5, 1.2, 0x1a2631));
  parts.push(body(2.5, 3.05, 1.2, 0x45677f, 0.9));
  parts.push(body(3.05, 3.3, 1.08, 0x8d969c, 0.75));
  // Vitres latérales : grands panneaux entre les montants, un peu en saillie de la bande sombre.
  const panes = cab ? [[-2.9, -1.95], [-0.5, 0.5], [0.7, 1.7]] : [[-3.0, -1.7], [-1.5, 0.3], [1.7, 3.0]];
  for (const s of [-1, 1]) for (const [z0, z1] of panes) {
    glass.push(paint(new THREE.BoxGeometry(0.02, 1.25, z1 - z0).translate(s * 1.212, 1.8, (z0 + z1) / 2).toNonIndexed(), 0x2a3a48));
  }
  // Portes doubles argentées à hublots vitrés, joint central sombre.
  const door = cab ? -1.2 : 0.95;
  for (const s of [-1, 1]) {
    parts.push(paint(new THREE.BoxGeometry(0.025, 2.2, 1.3).translate(s * 1.21, 1.42, door).toNonIndexed(), 0xa9b0b6));
    parts.push(paint(new THREE.BoxGeometry(0.03, 2.1, 0.03).translate(s * 1.215, 1.42, door).toNonIndexed(), 0x202428));
    for (const dz of [-0.33, 0.33]) glass.push(paint(new THREE.BoxGeometry(0.02, 1.15, 0.46).translate(s * 1.226, 1.85, door + dz).toNonIndexed(), 0x2a3a48));
  }
  // Soufflet à l'arrière, équipements de toit.
  parts.push(paint(new THREE.BoxGeometry(2.2, 2.9, 0.3).translate(0, 1.75, -L / 2 - 0.12).toNonIndexed(), 0x1a1a1c));
  parts.push(paint(new THREE.BoxGeometry(1.4, 0.32, 2.4).translate(0, 3.44, -0.6).toNonIndexed(), 0xa9afb4));
  if (cab) {
    // Feux avant, pare-chocs sombre, numéro de ligne lumineux.
    for (const s of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(0.3, 0.12, 0.05).translate(s * 0.6, 0.82, L / 2 + 0.02).toNonIndexed(), 0xf6f2e2));
    parts.push(paint(new THREE.BoxGeometry(1.75, 0.3, 0.08).translate(0, 0.45, L / 2 + 0.01).toNonIndexed(), 0x2b2f33));
    // Grand pare-brise sombre sur le nez incliné, girouette au-dessus.
    glass.push(paint(new THREE.BoxGeometry(1.72, 1.4, 0.05).rotateX(-0.25).translate(0, 1.88, L / 2 - 0.22).toNonIndexed(), 0x1e2a34));
    parts.push(paint(new THREE.BoxGeometry(1.0, 0.18, 0.05).rotateX(-0.25).translate(0, 2.72, L / 2 - 0.45).toNonIndexed(), 0xffb347));
    // Pantographe replié : socle, deux bras en V couchés, archet.
    parts.push(paint(new THREE.BoxGeometry(0.9, 0.12, 0.9).translate(0, 3.66, 0.6).toNonIndexed(), 0x3b3f44));
    for (const [zc, rot] of [[0.2, 0.2], [1.0, -0.2]] as const) {
      parts.push(paint(new THREE.BoxGeometry(0.06, 0.06, 1.0).rotateX(rot).translate(0, 3.8, zc).toNonIndexed(), 0x2a2d31));
    }
    parts.push(paint(new THREE.BoxGeometry(1.5, 0.05, 0.08).translate(0, 3.92, 0.6).toNonIndexed(), 0x2a2d31));
  }
  return { body: mergeGeometries(parts)!, glass: mergeGeometries(glass)! };
}

const MODULES = 7;
const MOD_STEP = 6.3;

/** Rames qui font la navette sur les voies du quai (bidirectionnelles : pas de demi-tour). */
export class Trams {
  readonly meshes: THREE.InstancedMesh[];
  private paths: { pts: THREE.Vector3[]; len: number[] }[] = [];
  private state: { path: number; s: number; dir: number; wait: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private y = new THREE.Vector3(0, 1, 0);

  constructor(tracks: THREE.Vector3[][], shadows: boolean) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.45, envMapIntensity: 1 });
    // Vitres : lisses et métalliques, elles renvoient le ciel et les façades (environnement).
    const glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.85, envMapIntensity: 1.3 });
    const n = tracks.length;
    const cab = tramModule(true), mid = tramModule(false);
    // Ordre : cabine, caisse, vitres de cabine, vitres de caisse (indices pairs/impairs = cabine/caisse).
    this.meshes = [cab.body, mid.body, cab.glass, mid.glass].map((g, k) => {
      const im = new THREE.InstancedMesh(g, k < 2 ? mat : glassMat, Math.max(1, n * (k % 2 === 0 ? 2 : MODULES - 2)));
      im.castShadow = shadows && k < 2;
      im.frustumCulled = false;
      im.name = k < 2 ? 'tram' : 'tram-vitres';
      return im;
    });
    tracks.forEach((pts, k) => {
      const len = [0];
      for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
      this.paths.push({ pts, len });
      const total = len[len.length - 1];
      this.state.push({ path: k, s: k % 2 ? total * 0.7 : MODULES * MOD_STEP, dir: k % 2 ? -1 : 1, wait: 0 });
    });
  }

  private at(path: number, s: number, out: THREE.Vector3): number {
    const P = this.paths[path];
    const L = P.len;
    s = THREE.MathUtils.clamp(s, 0, L[L.length - 1]);
    let lo = 0, hi = L.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (L[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = P.pts[lo], b = P.pts[hi];
    const t = (s - L[lo]) / Math.max(1e-6, L[hi] - L[lo]);
    out.lerpVectors(a, b, t);
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  update(dt: number): void {
    const counts = [0, 0];
    for (const st of this.state) {
      const P = this.paths[st.path];
      const total = P.len[P.len.length - 1];
      const train = MODULES * MOD_STEP;
      if (st.wait > 0) st.wait -= dt;
      else {
        st.s += st.dir * 7 * dt;
        if (st.s > total - 2 || st.s < train + 2) {
          st.s = THREE.MathUtils.clamp(st.s, train + 2, total - 2);
          st.dir = -st.dir;
          st.wait = 25;
        }
      }
      // La tête est en s (sens dir) ; les caisses suivent derrière.
      for (let k = 0; k < MODULES; k++) {
        const s = st.s - st.dir * (k * MOD_STEP + MOD_STEP / 2);
        const yaw = this.at(st.path, s, this.p) + (st.dir > 0 ? 0 : Math.PI);
        const cab = k === 0 || k === MODULES - 1;
        this.q.setFromAxisAngle(this.y, yaw + (k === MODULES - 1 ? Math.PI : 0));
        this.m.compose(this.p, this.q, this.one);
        const j = cab ? 0 : 1;
        this.meshes[j].setMatrixAt(counts[j], this.m);
        this.meshes[j + 2].setMatrixAt(counts[j], this.m);
        counts[j]++;
      }
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = counts[k % 2];
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}

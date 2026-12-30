// RiderBike — rangs de vigne (0.6.21) : parcelles « Vigne » de la BD TOPO, dont le masque donne aussi
// le sens des rangs (côté long de la parcelle). Chaque rang est fait de tronçons de 3 m posés bout à
// bout sur un réseau propre à la parcelle : les rangs restent droits et continus d'un bout à l'autre.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Course } from './course';

/** Longueur d'un tronçon (m) et écart entre rangs (m). */
export const VINE_LEN = 3;
export const VINE_ROW = 2.1;

/** Sens des rangs (rad, dans le plan x/z) d'après le code de la parcelle (8–108 = 0–180°). */
export function vineAngle(code: number): number {
  return (((code - 8) * 180) / 100) * (Math.PI / 180);
}

/** Point du réseau de la parcelle le plus proche de (x, z) : indices et position. */
export function vineLattice(x: number, z: number, angle: number): { a: number; k: number; x: number; z: number } {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const a = Math.round((x * dx + z * dz) / VINE_LEN);
  const k = Math.round((-x * dz + z * dx) / VINE_ROW);
  return { a, k, x: a * VINE_LEN * dx - k * VINE_ROW * dz, z: a * VINE_LEN * dz + k * VINE_ROW * dx };
}

/** Feuillage palissé : bas du cep (tronc, fil) puis haie de feuilles au bord irrégulier. */
function vineTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Ceps (troncs tordus) tous les ~1 m, fil de palissage.
  g.strokeStyle = '#5a4430';
  g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const x = (k + 0.5) * (W / 3) + (rnd() - 0.5) * 14;
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x, H);
    g.quadraticCurveTo(x + (rnd() - 0.5) * 14, H * 0.8, x + (rnd() - 0.5) * 8, H * 0.6);
    g.stroke();
  }
  g.fillStyle = '#6b6a66';
  g.fillRect(0, Math.round(H * 0.62), W, 1);
  g.fillRect(0, Math.round(H * 0.36), W, 1);
  // Sarments (bois de l'année, 0.13.23) : visibles l'hiver, une fois les feuilles tombées. Le
  // shader reconnaît le bois (rouge ≥ vert / 1,15) et les feuilles (nettement plus vertes).
  // 0.23.23 : sarments plus épais et plus clairs (l'hiver on ne voyait que des piquets noirs).
  g.strokeStyle = '#94704a';
  g.lineWidth = 2.8;
  for (let k = 0; k < 3; k++) {
    const x0 = (k + 0.5) * (W / 3);
    for (let j = 0; j < 11; j++) {
      const x = x0 + (rnd() - 0.5) * 40;
      g.beginPath();
      g.moveTo(x0 + (rnd() - 0.5) * 10, H * 0.62);
      g.quadraticCurveTo(x + (rnd() - 0.5) * 20, H * 0.4, x + (rnd() - 0.5) * 24, H * (0.12 + rnd() * 0.18));
      g.stroke();
    }
  }
  // Feuilles : ellipses de verts variés (plus clairs qu'avant 0.13.23, la haie sortait vert
  // sombre en bloc), en touffes autour des sarments, avec des jours entre elles.
  const greens = ['#557a2c', '#5f8433', '#4a6c27', '#6c8f3a', '#4f7029', '#46652a', '#7a9645'];
  // Feuillage en bosses au-dessus de chaque cep, plus bas et plus clairsemé entre deux ceps
  // (réparti également, le rang formait des pavés au dessus plat).
  for (let k = 0; k < 170; k++) {
    const cx = rnd() * W;
    const gap = Math.abs(((cx / (W / 3)) % 1) - 0.5) * 2; // 0 sur le cep, 1 entre deux
    if (gap > 0.72 && rnd() < 0.75) continue;
    // Une touffe sur dix : pampre qui dépasse.
    const shoot = k % 10 === 0;
    const cy = shoot ? H * (0.05 + rnd() * 0.08) : H * (0.13 + 0.17 * gap * gap + rnd() * 0.4);
    const r = shoot ? 5 + rnd() * 4 : 8 + rnd() * 11;
    const n = 10 + Math.floor(rnd() * 10);
    for (let j = 0; j < n; j++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * r;
      g.fillStyle = greens[Math.floor(rnd() * greens.length)];
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, 3 + rnd() * 3, 2.2 + rnd() * 2.5, rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }
  // 0.23.23 : sarments repeints par-dessus les feuilles (sinon, l'hiver, le bois caché partait
  // avec elles et il ne restait que des piquets noirs).
  g.strokeStyle = '#94704a';
  g.lineWidth = 2.6;
  for (let k = 0; k < 3; k++) {
    const x0 = (k + 0.5) * (W / 3);
    for (let j = 0; j < 7; j++) {
      const x = x0 + (j - 3) * 11 + (rnd() - 0.5) * 8;
      g.beginPath();
      g.moveTo(x0 + (rnd() - 0.5) * 10, H * 0.62);
      g.quadraticCurveTo(x0 + (x - x0) * 0.4, H * 0.44, x + (rnd() - 0.5) * 16, H * (0.14 + rnd() * 0.22));
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/**
 * Vigne taillée d'hiver (0.23.104) : ceps, baguette couchée sur le fil, coursons, piquets et fils.
 * Sans les feuilles, les longs sarments en éventail faisaient « petits palmiers morts ».
 */
function vineWinterTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.lineCap = 'round';
  // Fils de palissage.
  g.fillStyle = '#8d8a84';
  for (const y of [0.22, 0.42, 0.62]) g.fillRect(0, Math.round(H * y), W, 1);
  // Piquet (un tous les 3 m).
  g.fillStyle = '#8a7760';
  g.fillRect(8, Math.round(H * 0.14), 5, H);
  for (let k = 0; k < 3; k++) {
    const x = (k + 0.5) * (W / 3) + (rnd() - 0.5) * 12;
    const head = x + (rnd() - 0.5) * 8;
    g.strokeStyle = '#584434';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x, H);
    g.quadraticCurveTo(x + (rnd() - 0.5) * 18, H * 0.82, head, H * 0.66);
    g.stroke();
    // Baguette arquée sur le fil bas, de chaque côté une fois sur deux.
    g.strokeStyle = '#8d6a48';
    g.lineWidth = 3;
    for (const side of k % 2 ? [-1, 1] : [1]) {
      g.beginPath();
      g.moveTo(head, H * 0.66);
      g.quadraticCurveTo(head + side * 14, H * 0.53, head + side * (30 + rnd() * 8), H * 0.63);
      g.stroke();
    }
    // Coursons : deux yeux, courts.
    g.lineWidth = 2.6;
    for (let j = 0; j < 3; j++) {
      const x0 = head + (j - 1) * 7;
      g.beginPath();
      g.moveTo(x0, H * 0.64);
      g.lineTo(x0 + (rnd() - 0.5) * 8, H * (0.5 + rnd() * 0.06));
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Rangs envoyés au passage d'ombre : à moins de ce rayon de la caméra (m, 0.22.0). */
const VINE_SHADOW = 140;

/** Tronçon de rang (axe x, centré) : deux faces verticales et le dessus de la haie. */
function vineGeometry(): THREE.BufferGeometry {
  const L = VINE_LEN / 2;
  const hw = 0.2;
  const top = 1.45;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const quad = (p: number[][], n: number[], u: number[][], c: number[]) => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[k]);
      nrm.push(...n);
      uv.push(...u[k]);
      col.push(c[k], c[k], c[k]);
    }
  };
  const side = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const sz of [-1, 1]) {
    // Faces légèrement inclinées (haie plus étroite en bas).
    quad(
      [[-L, 0, sz * hw * 0.5], [L, 0, sz * hw * 0.5], [L, top, sz * hw], [-L, top, sz * hw]],
      [0, 0.2, sz],
      side,
      [0.55, 0.55, 1, 1],
    );
  }
  // Dessus plus bas et plus étroit que la haie : le bord découpé des feuilles reste visible.
  const tw = hw * 0.75;
  quad(
    [[-L, top * 0.86, -tw], [L, top * 0.86, -tw], [L, top * 0.86, tw], [-L, top * 0.86, tw]],
    [0, 1, 0],
    // u + 8 (même image, texture répétée) : marque le dessus, jeté l'hiver.
    [[8, 0.3], [9, 0.3], [9, 0.55], [8, 0.55]],
    [0.85, 0.85, 0.85, 0.85],
  );
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

export interface VineSet {
  meshes: THREE.InstancedMesh[];
  /** À appeler quand la caméra bouge (0.22.0) : ne garde que les rangs à portée. */
  update(cam: THREE.Vector3): void;
  /** Matériau des feuilles et de leur ombre : seuil de transparence réglé par la saison. */
  mats: (THREE.MeshLambertMaterial | THREE.MeshDepthMaterial)[];
  count: number;
}

/**
 * Rangs de vigne jusqu'à `maxD` m de la route, regroupés par tronçons de parcours (≈ 600 m) pour
 * que seuls ceux en vue soient dessinés. `tint` : teinte de saison partagée avec les feuillus.
 */
export function buildVines(
  c: Course,
  road: (x: number, z: number) => { d: number; i: number },
  groundAt: (x: number, z: number) => number,
  maxD: number,
  minD: number,
  tint: { value: THREE.Vector3 },
  bare: { value: number } = { value: 0 },
  /** Portée des rangs dessinés (m de la caméra, 0.22.0). */
  range = 300,
): VineSet {
  const seen = new Set<string>();
  const byChunk = new Map<number, THREE.Matrix4[]>();
  const pt = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const step = 2;
  const chunk = 300;
  let count = 0;
  for (let d = 0; d < c.length; d += step) {
    c.at(d, pt);
    for (const side of [-1, 1]) {
      for (let w = minD; w <= maxD; w += 1.2) {
        const x = pt.x - pt.dz * w * side;
        const z = pt.z + pt.dx * w * side;
        const code = c.vineCode(x, z);
        if (!code) continue;
        const ang = vineAngle(code);
        const L = vineLattice(x, z, ang);
        const key = `${code},${L.a},${L.k}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (c.vineCode(L.x, L.z) !== code) continue;
        const near = road(L.x, L.z);
        if (near.d < minD || near.d > maxD + 4) continue;
        // Bouts de rang laissés vides au hasard (rangs arrachés, tournières).
        const h = Math.sin(L.a * 12.9898 + L.k * 78.233 + code) * 43758.5453;
        const r = h - Math.floor(h);
        if (r < 0.008) continue;
        // Même hauteur tout le long d'un rang (taille mécanique), un peu différente d'un rang à l'autre.
        const hk = Math.sin(L.k * 37.719 + code * 3.1) * 24634.6345;
        q.setFromAxisAngle(yAxis, -ang);
        sc.set(1.02, 0.9 + (hk - Math.floor(hk)) * 0.15 + r * 0.04, 1);
        m.compose(p.set(L.x, groundAt(L.x, L.z) - 0.05, L.z), q, sc);
        const ck = Math.floor(near.i / chunk);
        let list = byChunk.get(ck);
        if (!list) byChunk.set(ck, (list = []));
        list.push(m.clone());
        count++;
      }
    }
  }
  const tex = vineTexture();
  const winter = vineWinterTexture();
  const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true });
  // Saisons (0.13.23) : feuilles jetées l'hiver (ceps, fil et sarments restent) ; à l'automne, du
  // jaune au rouge selon le rang. Une feuille = vert nettement au-dessus du rouge dans la texture.
  const LEAF = 'float vnLeaf = step(texelColor.r * 1.15, texelColor.g);';
  const vineR = { value: range };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLeafTint = tint;
    sh.uniforms.uWinter = { value: winter };
    sh.uniforms.uBare = bare;
    sh.uniforms.uVineR = vineR;
    // 0.22.0 : au-delà de 72 % de la portée, les rangs s'enfoncent dans le sol (pas de coupure nette).
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vVnR;\nuniform float uVineR;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvVnR = fract(sin(dot(instanceMatrix[3].xz, vec2(0.0731, 0.0217))) * 43758.5453);\n{ vec3 vnO = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float vnK = 1.0 - smoothstep(uVineR * 0.72, uVineR, distance(vnO, cameraPosition)); transformed.y = transformed.y * vnK - (1.0 - vnK) * 0.15; }\n#else\nvVnR = 0.5;\n#endif',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLeafTint;\nuniform float uBare;\nuniform sampler2D uWinter;\nvarying float vVnR;')
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 texelColor = texture2D( map, vMapUv );
  if (uBare > 0.5) { if (vMapUv.x > 4.0) discard; texelColor = texture2D( uWinter, vMapUv ); }
  ${LEAF}
  diffuseColor *= texelColor;
#endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    float autumn = step(1.5, uLeafTint.r);
    // 0.23.61 : multiplier le vert restait vert ; en automne la feuille prend la couleur, à la
    // luminosité de son dessin : or le plus souvent, roux ou encore vert-jaune par endroits.
    vec3 au = mix(vec3(1.05, 1.1, 0.14), vec3(1.6, 1.05, 0.08), smoothstep(0.1, 0.4, vVnR));
    au = mix(au, vec3(1.35, 0.36, 0.12), smoothstep(0.6, 0.85, vVnR));
    vec3 tinted = mix(diffuseColor.rgb * mix(vec3(1.0), uLeafTint, 0.85), au * diffuseColor.g, autumn);
    diffuseColor.rgb = mix(diffuseColor.rgb, tinted * 1.65, vnLeaf);
  }`,
      );
  };
  mat.customProgramCacheKey = () => 'vine-season5';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.45, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.uBare = bare;
    sh.uniforms.uWinter = { value: winter };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBare;\nuniform sampler2D uWinter;')
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 texelColor = texture2D( map, vMapUv );
  if (uBare > 0.5) { if (vMapUv.x > 4.0) discard; texelColor = texture2D( uWinter, vMapUv ); }
  ${LEAF}
  diffuseColor *= texelColor;
#endif`,
      );
  };
  depth.customProgramCacheKey = () => 'vine-depth3';
  const geo = vineGeometry();
  const meshes: THREE.InstancedMesh[] = [];
  type Kept = { mesh: THREE.InstancedMesh; m: Float32Array; p: Float32Array; main: number; shadow: number; lx: number; lz: number; d: Float32Array };
  const kept: Kept[] = [];
  for (const list of byChunk.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mt, j) => mesh.setMatrixAt(j, mt));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.name = 'vigne';
    meshes.push(mesh);
    const n = list.length;
    const mm = (mesh.instanceMatrix.array as Float32Array).slice(0, n * 16);
    const pp = new Float32Array(n * 2);
    for (let j = 0; j < n; j++) (pp[j * 2] = mm[j * 16 + 12], pp[j * 2 + 1] = mm[j * 16 + 14]);
    const k: Kept = { mesh, m: mm, p: pp, main: n, shadow: n, lx: Infinity, lz: Infinity, d: new Float32Array(n) };
    mesh.onBeforeShadow = () => { mesh.count = k.shadow; };
    mesh.onAfterShadow = () => { mesh.count = k.main; };
    kept.push(k);
  }
  // 0.22.0 : rangs recopiés en tête du tampon quand la caméra a bougé de 15 m : d'abord ceux à
  // moins de `VINE_SHADOW` m (seuls envoyés au passage d'ombre), puis les autres jusqu'à la portée.
  // Avant, tous les rangs des tronçons en vue étaient dessinés jusqu'à l'horizon (Saint-Émilion :
  // plus d'un million de triangles).
  const update = (cam: THREE.Vector3) => {
    const keepR = (range + 10) ** 2;
    const shR = VINE_SHADOW ** 2;
    for (const k of kept) {
      const bs = k.mesh.boundingSphere!;
      if (Math.hypot(bs.center.x - cam.x, bs.center.z - cam.z) - bs.radius > range + 10) {
        k.mesh.visible = false;
        k.lx = Infinity;
        continue;
      }
      k.mesh.visible = true;
      if ((cam.x - k.lx) ** 2 + (cam.z - k.lz) ** 2 < 15 * 15) continue;
      k.lx = cam.x;
      k.lz = cam.z;
      const dst = k.mesh.instanceMatrix.array as Float32Array;
      const n = k.p.length / 2;
      let q = 0;
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < n; j++) {
          const dd = pass === 0 ? (k.d[j] = (k.p[j * 2] - cam.x) ** 2 + (k.p[j * 2 + 1] - cam.z) ** 2) : k.d[j];
          if (pass === 0 ? dd >= shR : dd < shR || dd >= keepR) continue;
          dst.set(k.m.subarray(j * 16, j * 16 + 16), q * 16);
          q++;
        }
        if (pass === 0) k.shadow = q;
      }
      k.main = q;
      k.mesh.count = q;
      if (q === 0) k.mesh.visible = false;
      else {
        k.mesh.instanceMatrix.clearUpdateRanges();
        k.mesh.instanceMatrix.addUpdateRange(0, q * 16);
        k.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  };
  return { meshes, mats: [mat, depth], count, update };
}

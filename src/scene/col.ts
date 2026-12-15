/**
 * Ambiance de col (0.6.15) : public au bord de la route dans le haut des montées (il saute et lève les
 * bras au passage du cycliste), drapeaux, barrières dans les 300 derniers mètres, inscriptions peintes
 * sur la chaussée, panneaux « Sommet à 3/2/1 km », flamme au dernier kilomètre et arche au sommet.
 * Tout est généré ici (géométries simples, textures dessinées), rien n'est repris d'un autre jeu.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Course, CoursePoint } from './course';
import type { Climb } from '../app/climbs';
import { mulberry32 } from './noise';

export interface ColCtx {
  c: Course;
  halfW: Float32Array;
  /** Hauteur du sol dessiné (accotements compris). */
  ground: (x: number, z: number) => number;
  /** Place interdite (autre passage de la route, eau, bâtiment, pont). */
  blocked: (i: number, x: number, z: number, w: number) => boolean;
  /** 0,35 (basse) à 1 (haute) : densité du public. */
  density: number;
  shadows: boolean;
  time: { value: number };
  rider: { value: THREE.Vector3 };
}

export interface ColSet {
  group: THREE.Group;
  /** Distance (m) au sommet le plus proche devant, ou −1 (pour le son de la foule). */
  spectators: number;
}

const yAxis = new THREE.Vector3(0, 1, 0);

/**
 * Spectateur (≈ 560 triangles, 0.8.20 : les boîtes à facettes faisaient « bâton ») : volumes
 * arrondis à normales lisses : jambes et bras effilés, bassin, buste tourné (épaules, taille),
 * cou, tête, mains, chaussures, cheveux ou casquette. Face vers +z, bras pivotant à l'épaule
 * (aArm = ±1, pivot en (±ARM_X, ARM_Y)). aPart : 0 peau, 1 haut, 2 pantalon, 3 casquette,
 * 4 chaussures, 5 cheveux.
 */
const ARM_X = 0.235;
const ARM_Y = 1.41;
function personGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, part: number, arm: number) => {
    g.computeVertexNormals();
    const ni = g.index ? g.toNonIndexed() : g;
    const cnt = ni.getAttribute('position').count;
    ni.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(cnt).fill(part), 1));
    ni.setAttribute('aArm', new THREE.Float32BufferAttribute(new Array(cnt).fill(arm), 1));
    ni.deleteAttribute('uv');
    parts.push(ni);
  };
  // Tronc de cône d'axe vertical (rayons bas et haut), aplati en z.
  const limb = (rb: number, rt: number, y0: number, y1: number, x: number, z = 0, flat = 1, seg = 8) =>
    new THREE.CylinderGeometry(rt, rb, y1 - y0, seg, 1, true).scale(1, 1, flat).translate(x, (y0 + y1) / 2, z);
  const lathe = (prof: [number, number][], seg: number, flat: number) =>
    new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg).scale(1, 1, flat);
  // Chaussures.
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.07, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.85, 0.75, 1.75).translate(sx * 0.1, 0.0, 0.05), 4, 0);
  // Jambes (cheville → hanche, mollet et cuisse), bassin.
  for (const sx of [-1, 1]) {
    add(lathe([[0.055, 0.04], [0.062, 0.2], [0.07, 0.33], [0.066, 0.48], [0.085, 0.62], [0.1, 0.8], [0.105, 0.88]], 8, 0.92).translate(sx * 0.1, 0, 0), 2, 0);
  }
  add(lathe([[0.16, 0.8], [0.19, 0.88], [0.172, 0.96], [0.15, 1.0]], 10, 0.7), 2, 0);
  // Buste : taille, poitrine, épaules arrondies, col.
  add(lathe([[0.0, 0.93], [0.188, 0.94], [0.18, 0.98], [0.172, 1.1], [0.19, 1.24], [0.205, 1.34], [0.21, 1.4], [0.18, 1.46], [0.07, 1.5], [0.0, 1.5]], 12, 0.7), 1, 0);
  // Cou, tête (un peu ovale), cheveux / casquette.
  add(limb(0.052, 0.047, 1.46, 1.57, 0, 0.0), 0, 0);
  add(new THREE.SphereGeometry(0.1, 12, 9).scale(0.92, 1.12, 1).translate(0, 1.645, 0.01), 0, 0);
  add(new THREE.SphereGeometry(0.104, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.94, 1.12, 1.03).rotateX(-0.25).translate(0, 1.66, -0.005), 5, 0);
  add(new THREE.SphereGeometry(0.108, 12, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.95, 0.9, 1).translate(0, 1.69, 0), 3, 0);
  add(new THREE.CylinderGeometry(0.075, 0.08, 0.012, 10).scale(1, 1, 0.9).translate(0, 1.7, 0.1), 3, 0);
  // Bras (pendent le long du corps : épaule → main), manche courte, main.
  for (const sx of [-1, 1]) {
    const x = sx * ARM_X;
    add(lathe([[0.036, ARM_Y - 0.66], [0.046, ARM_Y - 0.6], [0.052, ARM_Y - 0.44], [0.055, ARM_Y - 0.3], [0.06, ARM_Y - 0.2]], 7, 1).translate(x, 0, 0), 0, sx);
    add(lathe([[0.068, ARM_Y - 0.22], [0.072, ARM_Y - 0.1], [0.065, ARM_Y + 0.02], [0.0, ARM_Y + 0.07]], 8, 1).translate(x, 0, 0), 1, sx);
    add(new THREE.SphereGeometry(0.05, 7, 5).scale(0.7, 1.25, 1).translate(x, ARM_Y - 0.71, 0), 0, sx);
  }
  return mergeGeometries(parts)!;
}

/** Drapeau tenu au-dessus de la tête : hampe et tissu (u : 0 à la hampe → 1 au bout). */
function flagGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.015, 0.015, 1.6, 4).translate(0.3, 1.75, 0).toNonIndexed();
  pole.deleteAttribute('uv');
  const pc = pole.getAttribute('position').count;
  pole.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pc * 2).fill(-1), 2));
  const cloth = new THREE.PlaneGeometry(0.9, 0.6, 6, 1).translate(0.3 + 0.45, 2.25, 0).toNonIndexed();
  const g = mergeGeometries([pole, cloth])!;
  g.computeVertexNormals();
  return g;
}

/** Quatre drapeaux (atlas 4 × 1) : tricolores et maillot à pois, motifs simples. */
function flagTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 96;
  const g = cv.getContext('2d')!;
  const tri = (x: number, cols: string[], vertical: boolean) => {
    cols.forEach((col, k) => {
      g.fillStyle = col;
      if (vertical) g.fillRect(x + (k * 128) / 3, 0, 128 / 3 + 1, 96);
      else g.fillRect(x, (k * 96) / 3, 128, 96 / 3 + 1);
    });
  };
  tri(0, ['#1f3f99', '#f4f4f4', '#d8283a'], true);
  tri(128, ['#c82230', '#f4f4f4', '#1f4aa0'], false);
  tri(256, ['#1f8f4a', '#f4f4f4', '#d02a35'], true);
  g.fillStyle = '#f6f6f2';
  g.fillRect(384, 0, 128, 96);
  g.fillStyle = '#d0202c';
  for (let y = 10; y < 96; y += 24) for (let x = 394 + ((y / 24) % 2) * 12; x < 512; x += 24) {
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Inscriptions blanches peintes sur la chaussée (atlas 2 × 4 mots). */
const WORDS = ['ALLEZ !', 'ALLEZ ALLEZ', 'COURAGE', 'VAS-Y !', 'FORZA', 'HOP HOP', 'ENCORE !', '♥ ALLEZ ♥'];
function paintTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, 1024, 512);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  WORDS.forEach((w, k) => {
    const cx = (k % 2) * 512 + 256;
    const cy = Math.floor(k / 2) * 128 + 64;
    g.font = '900 86px Arial Black, Impact, sans-serif';
    const tw = g.measureText(w).width;
    const sx = Math.min(1, 470 / tw);
    g.save();
    g.translate(cx, cy);
    g.scale(sx, 1);
    // Peinture au rouleau : bords irréguliers, blanc un peu passé.
    g.fillStyle = k % 3 === 2 ? 'rgba(250,214,70,0.92)' : 'rgba(246,246,240,0.92)';
    g.fillText(w, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    for (let s = 0; s < 260; s++) {
      g.fillStyle = `rgba(0,0,0,${0.25 + Math.random() * 0.5})`;
      g.fillRect((Math.random() - 0.5) * 500, (Math.random() - 0.5) * 110, 2 + Math.random() * 5, 2 + Math.random() * 3);
    }
    g.restore();
    g.globalCompositeOperation = 'source-over';
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Panneau texte (canvas) : fond, texte, éventuellement deux lignes. */
function textTexture(lines: string[], bg: string, fg: string, w = 512, h = 160): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((l, k) => {
    const size = k === 0 ? h * (lines.length > 1 ? 0.42 : 0.6) : h * 0.3;
    g.font = `800 ${size}px Arial, sans-serif`;
    g.fillText(l, w / 2, lines.length > 1 ? (k === 0 ? h * 0.36 : h * 0.76) : h / 2, w * 0.92);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Barrière de 2,5 m (pieds, cadre, barreaux) et panneau publicitaire neutre (couleur d'instance). */
function barrierGeometry(): { frame: THREE.BufferGeometry; panel: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  box(2.5, 0.05, 0.05, 0, 1.08, 0);
  box(2.5, 0.05, 0.05, 0, 0.18, 0);
  box(0.05, 1.0, 0.05, -1.22, 0.62, 0);
  box(0.05, 1.0, 0.05, 1.22, 0.62, 0);
  for (let k = 1; k < 12; k++) box(0.02, 0.9, 0.02, -1.22 + (k * 2.44) / 12, 0.63, 0);
  box(0.05, 0.05, 0.7, -1.0, 0.03, 0);
  box(0.05, 0.05, 0.7, 1.0, 0.03, 0);
  const frame = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
  const panel = new THREE.PlaneGeometry(2.4, 0.7).translate(0, 0.66, -0.035);
  return { frame, panel };
}

/** Matériau du public : couleurs par partie, saut et bras levés près du cycliste. */
function crowdMaterial(ctx: ColCtx): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: false });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.time;
    sh.uniforms.uRider = ctx.rider;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPart;
        attribute float aArm;
        attribute vec3 aLook;
        uniform float uTime;
        uniform vec3 uRider;
        varying vec3 vCrowd;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = aLook.x * 6.2831;
        float e = 1.0 - smoothstep(14.0, 55.0, distance(ip, uRider));
        float th = mix(0.1 + 0.05 * sin(uTime * 1.3 + ph), 2.55 + 0.35 * sin(uTime * 6.0 + ph), e * step(0.25, aLook.y));
        float cs = cos(th);
        float sn = sin(th);
        if (aArm != 0.0) {
          vec3 n0 = objectNormal;
          objectNormal = vec3(n0.x * cs - n0.y * aArm * sn, n0.x * aArm * sn + n0.y * cs, n0.z);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float jump = step(0.55, aLook.y) * e * max(0.0, sin(uTime * 7.5 + ph)) * 0.28;
        // Casquette pour un sur deux, cheveux sinon.
        float capOn = step(0.5, fract(aLook.z * 13.0));
        if (aPart > 2.5 && aPart < 3.5 && capOn < 0.5) transformed = vec3(0.0, 1.62, 0.0);
        if (aPart > 4.5 && capOn > 0.5) transformed = vec3(0.0, 1.62, 0.0);
        if (aArm != 0.0) {
          vec3 piv = vec3(aArm * ${ARM_X}, ${ARM_Y}, 0.0);
          vec3 p = transformed - piv;
          transformed = piv + vec3(p.x * cs - p.y * aArm * sn, p.x * aArm * sn + p.y * cs, p.z);
        }
        transformed.y += jump;
        // Ils se tournent un peu vers le cycliste quand il approche.
        vec3 skin = mix(vec3(0.92, 0.72, 0.58), vec3(0.42, 0.27, 0.18), aLook.z);
        vec3 pants = mix(vec3(0.08, 0.09, 0.12), vec3(0.32, 0.3, 0.26), fract(aLook.z * 7.0));
        vec3 shirt = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          shirt = instanceColor.rgb;
        #endif
        vec3 hair = mix(vec3(0.06, 0.045, 0.035), vec3(0.45, 0.32, 0.18), fract(aLook.z * 5.0) * fract(aLook.x * 3.0));
        vec3 shoe = mix(vec3(0.08), vec3(0.85), step(0.6, fract(aLook.x * 11.0)));
        vCrowd = aPart < 0.5 ? skin : aPart < 1.5 ? shirt : aPart < 2.5 ? pants : aPart < 3.5 ? shirt.bgr * 0.9 : aPart < 4.5 ? shoe : hair;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowd;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vCrowd;');
  };
  mat.customProgramCacheKey = () => 'crowd2';
  return mat;
}

/** Drapeaux : même saut que le porteur, tissu qui flotte. */
function flagMaterial(ctx: ColCtx): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: flagTexture(), side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.time;
    sh.uniforms.uRider = ctx.rider;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLook;\nattribute float aFlag;\nuniform float uTime;\nuniform vec3 uRider;\nvarying float vPole;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vPole = uv.x < 0.0 ? 1.0 : 0.0;
        #ifdef USE_MAP
          vMapUv = vec2((aFlag + clamp(uv.x, 0.0, 1.0)) * 0.25, uv.y);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = aLook.x * 6.2831;
        float e = 1.0 - smoothstep(14.0, 55.0, distance(ip, uRider));
        transformed.y += step(0.55, aLook.y) * e * max(0.0, sin(uTime * 7.5 + ph)) * 0.28;
        float u = max(0.0, uv.x);
        float wave = (1.0 + 2.0 * e);
        transformed.z += sin(uTime * 5.0 * wave + u * 5.0 + ph) * 0.12 * u;
        transformed.x -= u * u * 0.08;
        // Agité de gauche à droite quand le cycliste passe.
        transformed.x += sin(uTime * 4.0 + ph) * e * 0.35 * max(0.0, transformed.y - 1.0) * 0.5;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPole;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (vPole > 0.5) diffuseColor.rgb = vec3(0.35);');
  };
  mat.customProgramCacheKey = () => 'crowd-flag';
  return mat;
}

const SHIRTS = [0xd8283a, 0xf2c230, 0x1f4aa0, 0xf4f4f4, 0x2f9e55, 0xe56b1f, 0x222222, 0x7a2f8f, 0x3ab0d8, 0xff7aa8, 0xffffff, 0xc0d020];
const PANELS = [0xd8283a, 0x1f4aa0, 0xf2c230, 0x2f9e55, 0xf4f4f4];

export function buildCols(ctx: ColCtx, climbs: Climb[], marks: FinishMark[] = []): ColSet | null {
  const { c, halfW } = ctx;
  const n = c.n;
  if (!climbs.length && !marks.length) return null;
  const group = new THREE.Group();
  group.name = 'col';
  const rnd = mulberry32(4242);
  const pt: CoursePoint = { x: 0, y: 0, z: 0, dx: 1, dz: 0, grade: 0 };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  const L = c.length;
  const wrap = (d: number) => ((d % L) + L) % L;
  const idx = (d: number) => Math.round(wrap(d) / c.ds) % n;

  // ---- public
  const people: { mt: THREE.Matrix4; look: [number, number, number]; shirt: number; flag: number }[] = [];
  const barriers: { mt: THREE.Matrix4; col: number }[] = [];
  /** Place une personne à `off` m de l'axe (côté sd : +1 à droite), tournée vers la route. */
  const place = (d: number, sd: number, off: number) => {
    const i = idx(d);
    if (c.bridge[i]) return;
    c.at(wrap(d), pt);
    const rx = -pt.dz * sd;
    const rz = pt.dx * sd;
    const w = halfW[i] + off;
    const x = c.x[i] + rx * w + (rnd() - 0.5) * 0.5 * pt.dx;
    const z = c.z[i] + rz * w + (rnd() - 0.5) * 0.5 * pt.dz;
    if (ctx.blocked(i, x, z, w * sd)) return;
    const y = Math.min(ctx.ground(x, z), ctx.ground(x + 0.25, z), ctx.ground(x - 0.25, z), ctx.ground(x, z + 0.25), ctx.ground(x, z - 0.25));
    // Face à la route, un peu tourné vers l'arrivée du cycliste.
    const yaw = Math.atan2(-rx, -rz) + (rnd() - 0.5) * 0.7 - sd * 0.35;
    q.setFromAxisAngle(yAxis, yaw);
    const sc = 0.9 + rnd() * 0.2;
    const wide = 0.88 + rnd() * 0.3;
    const mt = new THREE.Matrix4().compose(p.set(x, y - 0.03, z), q, s.set(sc * wide, sc, sc * (0.9 + (wide - 0.88) * 0.6)));
    const look: [number, number, number] = [rnd(), rnd(), rnd()];
    const flag = rnd() < 0.16 ? Math.floor(rnd() * 4) : -1;
    people.push({ mt, look, shirt: SHIRTS[Math.floor(rnd() * SHIRTS.length)], flag });
  };

  const signs: THREE.Object3D[] = [];
  const paints: { d: number; lat: number; word: number; size: number }[] = [];
  for (const cl of climbs) {
    const len = wrap(cl.top - cl.start) || L;
    const crowdLen = Math.min(1500, len * 0.6);
    // Sur toute la montée, quelques spectateurs isolés ; puis de plus en plus dense vers le haut.
    for (let back = len; back > 0; ) {
      const t = back > crowdLen ? 0 : 1 - back / crowdLen;
      const perM = (back > crowdLen ? 1 / 70 : 0.06 + 0.75 * t * t) * ctx.density;
      back -= (1 / Math.max(1e-3, perM)) * (0.5 + rnd());
      if (back <= 0) break;
      const d = cl.top - back;
      const sd = rnd() < 0.5 ? -1 : 1;
      const behind = back < 300;
      // Derrière les barrières dans les 300 derniers mètres, sinon au bord (un ou deux rangs).
      const off = behind ? 1.6 + rnd() * (rnd() < 0.5 ? 0.3 : 1.2) : 1.0 + rnd() * (t > 0.6 ? 3.2 : 2.2);
      place(d, sd, off);
    }
    // Barrières : 300 derniers mètres et 60 m après le sommet.
    for (let d = cl.top - 300; d < cl.top + 60; d += 2.5) {
      if (Math.abs(d - cl.top) < 3) continue;
      const i = idx(d);
      if (c.bridge[i]) continue;
      c.at(wrap(d), pt);
      for (const sd of [-1, 1]) {
        const w = halfW[i] + 1.15;
        const x = c.x[i] - pt.dz * sd * w;
        const z = c.z[i] + pt.dx * sd * w;
        if (ctx.blocked(i, x, z, w * sd)) continue;
        const y = Math.min(ctx.ground(x - pt.dx, z - pt.dz), ctx.ground(x + pt.dx, z + pt.dz), ctx.ground(x, z));
        q.setFromAxisAngle(yAxis, Math.atan2(pt.dx, pt.dz) + Math.PI / 2 + (sd > 0 ? Math.PI : 0));
        barriers.push({ mt: new THREE.Matrix4().compose(p.set(x, y - 0.02, z), q, s.set(1, 1, 1)), col: PANELS[Math.floor(rnd() * PANELS.length)] });
      }
    }
    // Inscriptions : dans les 3 derniers kilomètres, une tous les 50 à 130 m.
    for (let back = Math.min(3000, len * 0.8); back > 25; back -= 50 + rnd() * 80) {
      paints.push({ d: cl.top - back, lat: (rnd() - 0.5) * 1.6, word: Math.floor(rnd() * WORDS.length), size: 0.85 + rnd() * 0.3 });
    }
    // Panneaux « Sommet à N km » (côté droit).
    for (const k of [3, 2, 1]) {
      if (k * 1000 > len - 200) continue;
      const d = cl.top - k * 1000;
      const i = idx(d);
      c.at(wrap(d), pt);
      const w = halfW[i] + 1.4;
      const x = c.x[i] - pt.dz * w;
      const z = c.z[i] + pt.dx * w;
      const sign = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6), new THREE.MeshLambertMaterial({ color: 0x8a8a8a }));
      post.position.y = 1.15;
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 0.6),
        new THREE.MeshLambertMaterial({ map: textTexture([`Sommet ${k} km`, `${Math.round(cl.topAlt).toLocaleString('fr-FR')} m`], '#f6f6f2', '#1b1b1b', 384, 192), side: THREE.DoubleSide }),
      );
      board.position.y = 2.0;
      sign.add(post, board);
      sign.position.set(x, ctx.ground(x, z) - 0.05, z);
      sign.rotation.y = Math.atan2(-pt.dx, -pt.dz);
      signs.push(sign);
    }
    // Flamme rouge au dernier kilomètre (au-dessus de la route) et arche au sommet.
    if (len > 1300) signs.push(gantry(ctx, cl.top - 1000, 'flamme', [], pt));
    signs.push(gantry(ctx, cl.top, 'arche', ['SOMMET', `${Math.round(cl.topAlt).toLocaleString('fr-FR')} m · ${cl.avg.toFixed(1).replace('.', ',')} % de moyenne`], pt));
  }

  // Départ et arrivée : arche bleue, barrières de 50 m avant à 30 m après, public derrière.
  for (const mk of marks) {
    for (let d = mk.d - 50; d < mk.d + 30; d += 2.5) {
      if (Math.abs(d - mk.d) < 3) continue;
      const i = idx(d);
      if (c.bridge[i]) continue;
      c.at(wrap(d), pt);
      for (const sd of [-1, 1]) {
        const w = halfW[i] + 1.15;
        const x = c.x[i] - pt.dz * sd * w;
        const z = c.z[i] + pt.dx * sd * w;
        if (ctx.blocked(i, x, z, w * sd)) continue;
        const y = Math.min(ctx.ground(x - pt.dx, z - pt.dz), ctx.ground(x + pt.dx, z + pt.dz), ctx.ground(x, z));
        q.setFromAxisAngle(yAxis, Math.atan2(pt.dx, pt.dz) + Math.PI / 2 + (sd > 0 ? Math.PI : 0));
        barriers.push({ mt: new THREE.Matrix4().compose(p.set(x, y - 0.02, z), q, s.set(1, 1, 1)), col: 0x1f4aa0 });
      }
    }
    for (let k = 0, nb = Math.round(70 * ctx.density); k < nb; k++) {
      const d = mk.d - 45 + rnd() * 70;
      if (Math.abs(d - mk.d) < 3) continue;
      place(d, rnd() < 0.5 ? -1 : 1, 1.6 + rnd() * (rnd() < 0.5 ? 0.3 : 1.2));
    }
    signs.push(gantry(ctx, mk.d, 'arche', mk.front, pt, mk.back, '#1f4aa0'));
  }

  // Maillages instanciés.
  const pMat = crowdMaterial(ctx);
  const pGeo = personGeometry();
  const crowd = new THREE.InstancedMesh(pGeo, pMat, Math.max(1, people.length));
  const look = new Float32Array(people.length * 3);
  people.forEach((pp, k) => {
    crowd.setMatrixAt(k, pp.mt);
    crowd.setColorAt(k, new THREE.Color(pp.shirt));
    look.set(pp.look, k * 3);
  });
  pGeo.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 3));
  crowd.count = people.length;
  crowd.castShadow = ctx.shadows;
  crowd.computeBoundingSphere();
  crowd.name = 'public';
  group.add(crowd);

  const flagged = people.filter((pp) => pp.flag >= 0);
  if (flagged.length) {
    const fGeo = flagGeometry();
    const flags = new THREE.InstancedMesh(fGeo, flagMaterial(ctx), flagged.length);
    const fl = new Float32Array(flagged.length * 3);
    const fk = new Float32Array(flagged.length);
    flagged.forEach((pp, k) => {
      flags.setMatrixAt(k, pp.mt);
      fl.set(pp.look, k * 3);
      fk[k] = pp.flag;
    });
    fGeo.setAttribute('aLook', new THREE.InstancedBufferAttribute(fl, 3));
    fGeo.setAttribute('aFlag', new THREE.InstancedBufferAttribute(fk, 1));
    flags.computeBoundingSphere();
    flags.name = 'drapeaux';
    group.add(flags);
  }

  if (barriers.length) {
    const bg = barrierGeometry();
    const frame = new THREE.InstancedMesh(bg.frame, new THREE.MeshLambertMaterial({ color: 0xb9bcc0 }), barriers.length);
    const panel = new THREE.InstancedMesh(bg.panel, new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), barriers.length);
    barriers.forEach((b, k) => {
      frame.setMatrixAt(k, b.mt);
      panel.setMatrixAt(k, b.mt);
      panel.setColorAt(k, new THREE.Color(b.col));
    });
    frame.castShadow = ctx.shadows;
    frame.computeBoundingSphere();
    panel.computeBoundingSphere();
    frame.name = 'barrieres';
    group.add(frame, panel);
  }

  if (paints.length) group.add(paintMesh(ctx, paints, pt));
  for (const sg of signs) group.add(sg);
  return { group, spectators: people.length };
}

/** Inscriptions : un quadrilatère posé sur la chaussée, lisible en arrivant. */
function paintMesh(ctx: ColCtx, paints: { d: number; lat: number; word: number; size: number }[], pt: CoursePoint): THREE.Mesh {
  const { c } = ctx;
  const pos: number[] = [];
  const uv: number[] = [];
  const L = c.length;
  for (const pp of paints) {
    const along = 1.3 * pp.size;
    const across = 3.0 * pp.size;
    const corners: [number, number, number, number][] = [
      [-along / 2, -across / 2, 0, 0],
      [-along / 2, across / 2, 1, 0],
      [along / 2, across / 2, 1, 1],
      [along / 2, -across / 2, 0, 1],
    ];
    const vs = corners.map(([a, b, u, v]) => {
      const d = (((pp.d + a) % L) + L) % L;
      c.at(d, pt);
      // Lu depuis le cycliste qui arrive : le bas du texte vers lui, la gauche du mot à sa gauche.
      const lat = pp.lat + b;
      const x = pt.x - pt.dz * lat;
      const z = pt.z + pt.dx * lat;
      const col = pp.word % 2;
      const row = Math.floor(pp.word / 2);
      return [x, pt.y + 0.035, z, (col + u) / 2, 1 - (row + 1 - v) / 4];
    });
    for (const k of [0, 1, 2, 0, 2, 3]) {
      pos.push(vs[k][0], vs[k][1], vs[k][2]);
      uv.push(vs[k][3], vs[k][4]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ map: paintTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 1;
  mesh.name = 'inscriptions';
  return mesh;
}

/** Portique au-dessus de la route : flamme rouge (dernier km) ou arche gonflable du sommet. */
/** Ligne de départ / d'arrivée (0.6.22) : arche au-dessus de la route, barrières et public autour. */
export interface FinishMark {
  d: number;
  /** Texte vu en arrivant (et, s'il existe, `back` vu en repartant). */
  front: string[];
  back?: string[];
}

function gantry(ctx: ColCtx, d: number, kind: 'flamme' | 'arche', front: string[], pt: CoursePoint, back?: string[], color = '#d8283a'): THREE.Group {
  const { c, halfW } = ctx;
  const L = c.length;
  const dd = ((d % L) + L) % L;
  const i = Math.round(dd / c.ds) % c.n;
  c.at(dd, pt);
  const g = new THREE.Group();
  const span = halfW[i] + 1.4;
  const yaw = Math.atan2(pt.dx, pt.dz);
  g.position.set(pt.x, pt.y, pt.z);
  g.rotation.y = yaw;
  // Repère local : x = travers de la route, z = sens de la marche.
  if (kind === 'arche') {
    const curve = new THREE.CatmullRomCurve3(
      Array.from({ length: 13 }, (_, k) => {
        const a = (k / 12) * Math.PI;
        return new THREE.Vector3(Math.cos(a) * span, Math.sin(a) * 5.6, 0);
      }),
    );
    const tube = new THREE.TubeGeometry(curve, 48, 0.5, 8, false);
    const stripes = document.createElement('canvas');
    stripes.width = 64;
    stripes.height = 8;
    const sg = stripes.getContext('2d')!;
    for (let k = 0; k < 8; k++) {
      sg.fillStyle = k % 2 ? '#f4f4f0' : '#d8283a';
      sg.fillRect(k * 8, 0, 8, 8);
    }
    const st = new THREE.CanvasTexture(stripes);
    st.colorSpace = THREE.SRGBColorSpace;
    st.wrapS = THREE.RepeatWrapping;
    st.repeat.set(1, 1);
    const arch = new THREE.Mesh(tube, new THREE.MeshLambertMaterial({ map: st }));
    arch.castShadow = ctx.shadows;
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 1.25, 1.0),
      new THREE.MeshLambertMaterial({ map: textTexture(front, color, '#ffffff', 768, 200), side: back ? THREE.FrontSide : THREE.DoubleSide }),
    );
    banner.position.set(0, 4.4, -0.02);
    // Le cycliste arrive par -z (repère local) : la bannière regarde vers lui.
    banner.rotation.y = Math.PI;
    g.add(arch, banner);
    if (back) {
      const rear = new THREE.Mesh(new THREE.PlaneGeometry(span * 1.25, 1.0), new THREE.MeshLambertMaterial({ map: textTexture(back, color, '#ffffff', 768, 200) }));
      rear.position.set(0, 4.4, 0.02);
      g.add(rear);
    }
    // Ligne du sommet : damier blanc et noir en travers de la route.
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 16;
    const cg = cv.getContext('2d')!;
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      cg.fillStyle = (x + y) % 2 ? '#f2f2ee' : '#151515';
      cg.fillRect(x * 8, y * 8, 8, 8);
    }
    const ct = new THREE.CanvasTexture(cv);
    ct.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(halfW[i] * 2, 0.5), new THREE.MeshLambertMaterial({ map: ct, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.04;
    g.add(line);
  } else {
    const mat = new THREE.MeshLambertMaterial({ color: 0x3a3d42 });
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.4, 6), mat);
      post.position.set(sx * span, 2.7, 0);
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.2, 0.14, 0.14), mat);
    beam.position.y = 5.35;
    const shape = new THREE.Shape();
    shape.moveTo(-1.1, 0);
    shape.lineTo(1.1, 0);
    shape.lineTo(0, -1.5);
    shape.closePath();
    const flame = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ color: 0xd61f2c, side: THREE.DoubleSide }));
    flame.position.y = 5.28;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.4), new THREE.MeshLambertMaterial({ map: textTexture(['1 km'], '#d61f2c', '#ffffff', 256, 72), side: THREE.DoubleSide }));
    label.position.set(0, 4.95, -0.01);
    label.rotation.y = Math.PI;
    g.add(beam, flame, label);
  }
  return g;
}

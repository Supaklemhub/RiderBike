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
import { solidColor } from './compact';
import { SPONSORS } from '../app/sponsors';
import { spectatorWeights, TARGETS, type SpectatorDims, type SpectatorModel } from './spectator';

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
  /** Spectateurs MakeHuman (0.13.8) ; sans eux, anciens volumes simples. */
  people?: SpectatorModel | null;
  /** Multiplie les distances d'affichage (ultra). */
  detail?: number;
}

export interface ColSet {
  group: THREE.Group;
  /** Répartit le public entre détail fin (près de la caméra) et maillage léger (0.13.8). */
  update?: (cam: THREE.Vector3, t: number) => void;
  /** Distance (m) au sommet le plus proche devant, ou −1 (pour le son de la foule). */
  spectators: number;
}

const yAxis = new THREE.Vector3(0, 1, 0);

/**
 * Spectateur (0.13.1, ≈ 1 000 triangles) : volumes arrondis à normales lisses, face vers +z.
 * Bras en deux segments (épaule en (±ARM_X, ARM_Y), coude ELBOW plus bas), pendants dans la géométrie,
 * posés dans le shader. aPart : 0 peau, 1 haut, 2 pantalon, 3 casquette, 4 chaussures, 5 cheveux
 * courts, 6 bas des jambes (pantalon ou peau en short), 7 avant-bras (manche longue ou peau),
 * 8 visage, 9 cheveux longs, 10 téléphone. aSeg : 0 corps, 1 bras, 2 avant-bras et main, 3 tête.
 */
const ARM_X = 0.235;
const ARM_Y = 1.41;
const ELBOW = 0.3;
function personGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, part: number, arm: number, seg: number) => {
    g.computeVertexNormals();
    const ni = g.index ? g.toNonIndexed() : g;
    const cnt = ni.getAttribute('position').count;
    ni.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(cnt).fill(part), 1));
    ni.setAttribute('aArm', new THREE.Float32BufferAttribute(new Array(cnt).fill(arm), 1));
    ni.setAttribute('aSeg', new THREE.Float32BufferAttribute(new Array(cnt).fill(seg), 1));
    ni.deleteAttribute('uv');
    parts.push(ni);
  };
  const lathe = (prof: [number, number][], seg: number, flat: number) =>
    new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg).scale(1, 1, flat);
  // Chaussures (semelle un peu plus longue devant).
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.07, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.85, 0.8, 1.8).translate(sx * 0.1, 0.0, 0.05), 4, 0, 0);
  // Jambes : bas (cheville → genou) et haut (genou → hanche), bassin.
  for (const sx of [-1, 1]) {
    add(lathe([[0.05, 0.035], [0.056, 0.09], [0.062, 0.2], [0.07, 0.33], [0.064, 0.47], [0.066, 0.5]], 9, 0.92).translate(sx * 0.1, 0, 0), 6, 0, 0);
    add(lathe([[0.066, 0.5], [0.074, 0.56], [0.086, 0.66], [0.1, 0.8], [0.105, 0.88]], 9, 0.92).translate(sx * 0.1, 0, 0), 2, 0, 0);
  }
  add(lathe([[0.16, 0.8], [0.19, 0.88], [0.172, 0.96], [0.15, 1.0]], 12, 0.7), 2, 0, 0);
  // Buste : taille, poitrine, épaules arrondies, col.
  add(lathe([[0.0, 0.93], [0.188, 0.94], [0.18, 0.98], [0.172, 1.1], [0.19, 1.24], [0.205, 1.34], [0.212, 1.4], [0.18, 1.46], [0.07, 1.5], [0.0, 1.5]], 14, 0.7), 1, 0, 0);
  // Cou, tête, nez, oreilles, cheveux courts, cheveux longs, casquette.
  add(new THREE.CylinderGeometry(0.047, 0.052, 0.11, 8, 1, true).translate(0, 1.515, 0), 0, 0, 3);
  add(new THREE.SphereGeometry(0.1, 16, 12).scale(0.92, 1.12, 1).translate(0, 1.645, 0.01), 8, 0, 3);
  add(new THREE.SphereGeometry(0.018, 6, 4).scale(0.8, 1.3, 1.1).translate(0, 1.632, 0.108), 0, 0, 3);
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.022, 6, 4).scale(0.5, 1.2, 0.9).translate(sx * 0.093, 1.645, 0.0), 0, 0, 3);
  add(new THREE.SphereGeometry(0.104, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.95, 1.12, 1.04).rotateX(-0.25).translate(0, 1.66, -0.006), 5, 0, 3);
  add(new THREE.CylinderGeometry(0.1, 0.082, 0.28, 12, 2, true, Math.PI * 0.55, Math.PI * 0.9).translate(0, 1.565, -0.012), 9, 0, 3);
  add(new THREE.SphereGeometry(0.108, 14, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.95, 0.9, 1).translate(0, 1.69, 0), 3, 0, 3);
  add(new THREE.CylinderGeometry(0.075, 0.08, 0.012, 12).scale(1, 1, 0.9).translate(0, 1.7, 0.1), 3, 0, 3);
  // Bras : manche, bras jusqu'au coude, avant-bras, main ; téléphone dans la main du bras +x.
  for (const sx of [-1, 1]) {
    const x = sx * ARM_X;
    const ey = ARM_Y - ELBOW;
    add(lathe([[0.068, ARM_Y - 0.2], [0.073, ARM_Y - 0.1], [0.066, ARM_Y + 0.02], [0.0, ARM_Y + 0.07]], 9, 1).translate(x, 0, 0), 1, sx, 1);
    add(lathe([[0.05, ey - 0.02], [0.056, ey + 0.04], [0.06, ARM_Y - 0.19]], 8, 1).translate(x, 0, 0), 7, sx, 1);
    add(lathe([[0.036, ey - 0.28], [0.043, ey - 0.22], [0.05, ey - 0.12], [0.052, ey - 0.03], [0.05, ey + 0.02]], 8, 1).translate(x, 0, 0), 7, sx, 2);
    add(new THREE.SphereGeometry(0.052, 8, 6).scale(0.68, 1.4, 1.05).translate(x, ey - 0.35, 0.008), 0, sx, 2);
    if (sx > 0) add(new THREE.BoxGeometry(0.075, 0.145, 0.012).translate(x, ey - 0.37, 0.05), 10, sx, 2);
  }
  return mergeGeometries(parts)!;
}

const FLAG_HAND = [0.482, 2.008, 0.065];

/** Drapeau tenu au-dessus de la tête : hampe et tissu (u : 0 à la hampe → 1 au bout). */
function flagGeometry(hand: number[] = FLAG_HAND): THREE.BufferGeometry {
  const FLAG_HAND_ = hand;
  // Main du bras +x levé (pose « drapeau » du shader : écart 2,75 rad, avancé 0,1).
  const pole = new THREE.CylinderGeometry(0.015, 0.015, 1.3, 5).translate(FLAG_HAND_[0], FLAG_HAND_[1] + 0.39, FLAG_HAND_[2]).toNonIndexed();
  pole.deleteAttribute('uv');
  const pc = pole.getAttribute('position').count;
  pole.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pc * 2).fill(-1), 2));
  const cloth = new THREE.PlaneGeometry(0.9, 0.6, 6, 1).translate(FLAG_HAND_[0] + 0.45, FLAG_HAND_[1] + 0.73, FLAG_HAND_[2]).toNonIndexed();
  const g = mergeGeometries([pole, cloth])!;
  g.computeVertexNormals();
  return g;
}

/** Quatre drapeaux (atlas 4 × 1) : tricolores et maillot à pois, motifs simples. */
function flagTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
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
  // Pancartes (0.18.6) : carton clair, lettres peintes à la main.
  const SIGNS: [string, string, string][] = [['ALLEZ !', '#f7f4ec', '#d0202c'], ['VAS-Y !', '#fff3a8', '#1b1b1b'], ['COURAGE', '#f7f4ec', '#1f4aa0'], ['♥ FONCE ♥', '#ffd9e2', '#c2185b']];
  SIGNS.forEach(([txt, bg, fg], k) => {
    const x = 512 + k * 128;
    g.fillStyle = bg;
    g.fillRect(x, 0, 128, 96);
    g.strokeStyle = fg;
    g.lineWidth = 3;
    g.strokeRect(x + 4, 4, 120, 88);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 26px "Comic Sans MS", "Chalkboard SE", Arial, sans-serif';
    g.fillText(txt, x + 64, 50, 116);
  });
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

/** Planche des sponsors fictifs (0.18.4) : 4 × 4 cases de 256 × 64 px (une marque chacune). */
let sponsorTex: THREE.CanvasTexture | null = null;
function sponsorAtlas(): THREE.CanvasTexture {
  if (sponsorTex) return sponsorTex;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 256;
  const g = cv.getContext('2d')!;
  SPONSORS.slice(0, 16).forEach((sp, k) => {
    const x = (k % 4) * 256, y = Math.floor(k / 4) * 64;
    g.fillStyle = sp.bg;
    g.fillRect(x, y, 256, 64);
    // Filet clair en haut et en bas, nom en capitales grasses, petit trait de marque.
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(x, y + 2, 256, 3);
    g.fillRect(x, y + 59, 256, 3);
    g.fillStyle = sp.fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic 900 34px Arial, sans-serif';
    g.fillText(sp.name, x + 128, y + 33, 232);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (sponsorTex = t);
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

/** Pose et orientation communes au public et aux drapeaux (GLSL). */
const CROWD_GLSL = `
  vec3 rbRotF(vec3 v, float a) { float c = cos(a); float s = sin(a); return vec3(v.x, v.y * c - v.z * s, -v.y * s + v.z * c); }
  vec3 rbRotAbd(vec3 v, float a, float side) { float c = cos(a); float s = sin(a); return vec3(v.x * c - v.y * side * s, v.x * side * s + v.y * c, v.z); }
  vec3 rbRotY(vec3 v, float a) { float c = cos(a); float s = sin(a); return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
  // Excitation (cycliste proche), cap du corps vers le cycliste, saut.
  float rbExcite(vec3 ip, vec3 rider) { return 1.0 - smoothstep(14.0, 55.0, distance(ip, rider)); }
  float rbBodyYaw(mat4 im, vec3 rider, out float headYaw) {
    vec3 ip = im[3].xyz;
    vec3 lr = transpose(mat3(im)) * (rider - ip);
    float yaw = clamp(atan(lr.x, lr.z), -1.6, 1.6);
    float near = 1.0 - smoothstep(12.0, 90.0, length(rider - ip));
    float body = clamp(yaw * 0.35, -0.45, 0.45) * near;
    headYaw = clamp(yaw - body, -0.95, 0.95) * near;
    return body;
  }
`;

/**
 * Matériau du public (0.13.1) : poses par spectateur (aLook.y : bras croisés, applaudit, bras levés,
 * salue, filme au téléphone, drapeau) plus marquées à l'approche du cycliste, tête et buste tournés
 * vers lui, visage (yeux, sourcils, bouche qui s'ouvre), manches, short, cheveux, casquette.
 */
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
        attribute float aSeg;
        attribute vec3 aLook;
        uniform float uTime;
        uniform vec3 uRider;
        varying vec3 vCrowd;
        varying vec3 vObj;
        varying float vPart;
        varying float vShout;
        varying vec3 vHair;
        varying float vStyle;
        ${CROWD_GLSL}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = aLook.x * 6.2831;
        float t = aLook.y;
        float e = rbExcite(ip, uRider);
        // Pose des bras : (écart sur le côté, avancé, flexion du coude), au repos puis excitée.
        vec3 idle = vec3(0.12 + 0.03 * sin(uTime * 1.1 + ph + aArm), 0.04, 0.22);
        vec3 act = idle;
        float shout = 0.0;
        if (t < 0.14) {
          idle = vec3(-0.42, 0.62, 1.85);
          act = idle;
        } else if (t < 0.4) {
          float k = 0.5 + 0.5 * sin(uTime * 9.0 + ph);
          act = vec3(-0.22 + 0.24 * k, 0.8, 1.55 - 0.3 * k);
          shout = 0.4;
        } else if (t < 0.68) {
          act = vec3(2.35 + 0.14 * sin(uTime * 5.0 + ph + aArm), 0.3, 0.75 + 0.45 * (0.5 + 0.5 * sin(uTime * 7.0 + ph + aArm * 1.3)));
          shout = 1.0;
        } else if (t < 0.82) {
          if (aArm > 0.0) act = vec3(2.45 + 0.3 * sin(uTime * 6.5 + ph), 0.2, 0.7 + 0.3 * sin(uTime * 6.5 + ph + 1.0));
          shout = 0.7;
        } else if (t < 0.93) {
          if (aArm > 0.0) act = vec3(0.02, 1.3, 1.5);
        } else {
          if (aArm > 0.0) { idle = vec3(2.75, 0.1, 0.0); act = idle; }
          else act = vec3(2.3 + 0.15 * sin(uTime * 5.0 + ph), 0.25, 0.6);
          shout = 1.0;
        }
        // Transition franche (pas de bras tendus « à mi-chemin »).
        float ep = smoothstep(0.12, 0.55, e);
        vec3 pose = mix(idle, act, ep);
        vShout = shout * e * (0.6 + 0.4 * sin(uTime * 3.0 + ph));
        float headYaw;
        float bodyYaw = rbBodyYaw(instanceMatrix, uRider, headYaw);
        vec3 shoulder = vec3(aArm * ${ARM_X}, ${ARM_Y}, 0.0);
        vec3 elbowP = vec3(aArm * ${ARM_X}, ${ARM_Y - ELBOW}, 0.0);
        if (aSeg > 1.5 && aSeg < 2.5) objectNormal = rbRotF(objectNormal, pose.z);
        if (aSeg > 0.5 && aSeg < 2.5) objectNormal = rbRotAbd(rbRotF(objectNormal, pose.y), pose.x, aArm);
        if (aSeg > 2.5) objectNormal = rbRotY(objectNormal, headYaw);
        objectNormal = rbRotY(objectNormal, bodyYaw);`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = transformed;
        vPart = aPart;
        vStyle = fract(aLook.x * 41.0 + aLook.y * 7.0);
        float capOn = step(0.62, fract(aLook.z * 13.0));
        float longOn = step(0.7, fract(aLook.x * 7.0 + aLook.z * 3.0));
        float sleeve = step(0.55, fract(aLook.z * 17.0));
        float shorts = step(0.72, fract(aLook.x * 23.0));
        bool phone = t >= 0.82 && t < 0.93;
        if (aPart > 2.5 && aPart < 3.5 && capOn < 0.5) transformed = vec3(0.0, 1.62, 0.0);
        if (aPart > 4.5 && aPart < 5.5 && capOn > 0.5) transformed = vec3(0.0, 1.62, 0.0);
        if (aPart > 8.5 && aPart < 9.5 && longOn < 0.5) transformed = vec3(0.0, 1.62, 0.0);
        if (aPart > 9.5 && !phone) transformed = vec3(0.0, 1.0, 0.0);
        if (aSeg > 1.5 && aSeg < 2.5) transformed = elbowP + rbRotF(transformed - elbowP, pose.z);
        if (aSeg > 0.5 && aSeg < 2.5) transformed = shoulder + rbRotAbd(rbRotF(transformed - shoulder, pose.y), pose.x, aArm);
        if (aSeg > 2.5) transformed = vec3(0.0, 1.5, 0.0) + rbRotY(transformed - vec3(0.0, 1.5, 0.0), headYaw);
        transformed = rbRotY(transformed, bodyYaw);
        transformed.y += step(0.55, t) * e * max(0.0, sin(uTime * 7.5 + ph)) * 0.22;
        vec3 skin = mix(vec3(0.93, 0.74, 0.6), vec3(0.4, 0.26, 0.17), aLook.z * aLook.z);
        float jeans = fract(aLook.z * 7.0);
        vec3 pants = jeans < 0.5 ? mix(vec3(0.12, 0.17, 0.3), vec3(0.24, 0.32, 0.46), jeans * 2.0) : jeans < 0.8 ? vec3(0.1, 0.1, 0.11) : vec3(0.52, 0.46, 0.35);
        vec3 shirt = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          shirt = instanceColor.rgb;
        #endif
        vHair = mix(vec3(0.05, 0.04, 0.03), vec3(0.5, 0.36, 0.2), fract(aLook.z * 5.0) * fract(aLook.x * 3.0));
        if (fract(aLook.x * 31.0) > 0.92) vHair = vec3(0.62, 0.6, 0.58);
        vec3 shoe = fract(aLook.x * 11.0) > 0.55 ? vec3(0.88, 0.87, 0.85) : vec3(0.09, 0.09, 0.1);
        vec3 cap = fract(aLook.y * 19.0) > 0.5 ? vec3(0.92, 0.9, 0.86) : shirt.bgr * 0.85;
        vCrowd = aPart < 0.5 ? skin : aPart < 1.5 ? shirt : aPart < 2.5 ? pants : aPart < 3.5 ? cap : aPart < 4.5 ? shoe : aPart < 5.5 ? vHair
          : aPart < 6.5 ? (shorts > 0.5 ? skin : pants) : aPart < 7.5 ? (sleeve > 0.5 ? shirt : skin) : aPart < 8.5 ? skin : aPart < 9.5 ? vHair : vec3(0.05);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowd;\nvarying vec3 vObj;\nvarying float vPart;\nvarying float vShout;\nvarying vec3 vHair;\nvarying float vStyle;')
      .replace(
        '#include <color_fragment>',
        `vec3 cc = vCrowd;
        if (vPart > 7.5 && vPart < 8.5 && vObj.z > 0.03) {
          // Visage dessiné : yeux, sourcils, bouche (ouverte quand on crie).
          vec2 q = vObj.xy;
          float ex = abs(q.x) - 0.034;
          float eye = 1.0 - smoothstep(0.009, 0.013, length(vec2(ex, (q.y - 1.664) * 1.2)));
          float white = (1.0 - smoothstep(0.013, 0.016, length(vec2(ex * 0.8, (q.y - 1.664) * 1.6)))) * (1.0 - eye);
          float brow = (1.0 - smoothstep(0.004, 0.007, abs(q.y - 1.686 + 0.004 * ex * 20.0))) * (1.0 - smoothstep(0.016, 0.022, abs(ex)));
          float mw = 0.02 + 0.006 * vShout;
          float mh = 0.0035 + 0.012 * vShout;
          float mouth = 1.0 - smoothstep(0.8, 1.0, length(vec2(q.x / mw, (q.y - 1.6) / mh)));
          cc = mix(cc, vec3(0.92, 0.9, 0.86), white * 0.7);
          cc = mix(cc, vec3(0.05, 0.04, 0.04), eye);
          cc = mix(cc, vHair * 0.8, brow);
          cc = mix(cc, vec3(0.32, 0.1, 0.1), mouth);
        }
        if (vPart > 0.5 && vPart < 1.5) {
          cc *= 0.82 + 0.18 * smoothstep(0.93, 1.05, vObj.y);
          // Veste ouverte (fermeture et t-shirt dessous) ou imprimé sur la poitrine, selon le spectateur.
          if (vStyle > 0.72 && vObj.z > 0.0) {
            float open = 1.0 - smoothstep(0.045, 0.055, abs(vObj.x));
            cc = mix(cc, vec3(0.9, 0.89, 0.86) * (0.6 + 0.4 * vStyle), open);
          } else if (vStyle < 0.25 && vObj.z > 0.0) {
            float print = (1.0 - smoothstep(0.07, 0.08, abs(vObj.x))) * (1.0 - smoothstep(0.045, 0.055, abs(vObj.y - 1.27)));
            cc = mix(cc, vec3(1.0) - cc * 0.6, print);
          }
          // Plis : léger bruit vertical.
          cc *= 0.95 + 0.05 * sin(vObj.x * 90.0 + vObj.y * 25.0);
        }
        // Ombre au pied et sous le menton.
        cc *= mix(0.62, 1.0, smoothstep(0.0, 0.45, vObj.y));
        diffuseColor.rgb *= cc;`,
      );
  };
  mat.customProgramCacheKey = () => 'crowd4';
  return mat;
}

const v3 = (a: [number, number, number]) => `vec3(${a.map((x) => x.toFixed(4)).join(', ')})`;

/**
 * Public MakeHuman (0.13.8) : les bras sont posés par les cibles de morphose (poids par instance,
 * `spectatorWeights`), la tête tourne autour du cou (poids aHead), le corps se tourne vers le
 * cycliste et saute. Vêtements de tous les jours : t-shirt, manches longues ou veste plus ample
 * (décalage le long de la normale), jean, pantalon ou short, baskets ; casquette, cheveux longs.
 */
/** Froid (0.22.35) : 0 été, 0,5 automne et printemps, 1 hiver ; posé par `World.setSeason`. */
export const CROWD_COLD = { value: 0 };

function spectatorMaterial(ctx: ColCtx, d: SpectatorDims): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: false });
  const eyes = d.eyes;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.time;
    sh.uniforms.uRider = ctx.rider;
    sh.uniforms.uCold = CROWD_COLD;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPart;
        attribute float aHead;
        attribute vec3 aLook;
        uniform float uTime;
        uniform vec3 uRider;
        uniform float uCold;
        varying vec3 vCrowd;
        varying vec3 vObj;
        varying float vPart;
        varying float vShout;
        varying vec3 vHair;
        varying float vStyle;
        varying float vJacket;
        varying float vFan;
        varying float vFace;
        ${CROWD_GLSL}`,
      )
      .replace(
        '#include <morphnormal_vertex>',
        `#include <morphnormal_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = aLook.x * 6.2831;
        float t = aLook.y;
        float e = rbExcite(ip, uRider);
        float shout = t < 0.14 ? 0.0 : t < 0.4 ? 0.4 : t < 0.68 ? 1.0 : t < 0.82 ? 0.7 : t < 0.93 ? 0.0 : 1.0;
        vShout = shout * e * (0.6 + 0.4 * sin(uTime * 3.0 + ph));
        float headYaw;
        float bodyYaw = rbBodyYaw(instanceMatrix, uRider, headYaw);
        vec3 rbN = objectNormal;
        objectNormal = rbRotY(mix(objectNormal, rbRotY(objectNormal, headYaw), aHead), bodyYaw);
        // Tenue tirée par spectateur.
        float top = fract(aLook.z * 17.0 + aLook.x * 3.0);
        float jacket = step(0.7, top);
        float longSl = step(0.45, top);
        float bottom = fract(aLook.x * 23.0 + aLook.z * 5.0);
        float shorts = step(0.74, bottom);
        // Saison : plus de short dès l'automne, manches longues et surtout des vestes l'hiver.
        if (uCold > 0.25) shorts = 0.0;
        if (uCold > 0.75) { longSl = 1.0; jacket = step(0.25, top); }`,
      )
      .replace(
        '#include <morphtarget_vertex>',
        `#include <morphtarget_vertex>
        vObj = transformed;
        vPart = aPart;
        vStyle = fract(aLook.x * 41.0 + aLook.y * 7.0);
        vJacket = jacket;
        // Maillots de supporters (0.18.6) et traits du visage, tirés par spectateur.
        vFan = fract(aLook.z * 29.0 + aLook.y * 3.7);
        vFace = fract(aLook.x * 13.0 + aLook.z * 19.0);
        float capOn = step(0.66, fract(aLook.z * 13.0));
        float longOn = step(0.62, fract(aLook.x * 7.0 + aLook.z * 3.0)) * (1.0 - capOn);
        bool phone = t >= 0.82 && t < 0.93;
        // Ampleur des vêtements (m) selon la partie.
        float loose = 0.0;
        if (aPart > 0.5 && aPart < 1.5) loose = mix(0.016, 0.028, jacket);
        else if (aPart > 6.5 && aPart < 7.5) loose = longSl * mix(0.01, 0.02, jacket);
        else if (aPart > 1.5 && aPart < 2.5) loose = 0.009;
        else if (aPart > 5.5 && aPart < 6.5) loose = (1.0 - shorts) * 0.016 * smoothstep(0.08, 0.2, transformed.y);
        else if (aPart > 3.5 && aPart < 4.5) loose = 0.009;
        transformed += rbN * loose;
        vec3 hide = vec3(0.0, 1.6, 0.0);
        // Hiver (0.22.36) : bonnet de laine sur les cheveux (sans casquette) et écharpe au cou.
        float woolT = fract(aLook.y * 23.0 + aLook.x * 5.0);
        bool beanie = uCold > 0.75 && woolT < 0.75;
        if (aPart > 2.5 && aPart < 3.5 && (capOn < 0.5 || beanie)) transformed = hide;
        if (aPart > 8.5 && aPart < 9.5 && longOn < 0.5) transformed = hide;
        if (aPart > 9.5 && aPart < 10.5 && !phone) transformed = vec3(0.0, 1.0, 0.0);
        vec3 Nk = ${v3(d.neck)};
        bool scarf = uCold > 0.75 && aPart < 0.5 && fract(aLook.z * 31.0 + aLook.y * 11.0) < 0.55 && abs(transformed.y - Nk.y + 0.025) < 0.055;
        if (scarf) transformed += rbN * 0.012;
        transformed = mix(transformed, Nk + rbRotY(transformed - Nk, headYaw), aHead);
        transformed = rbRotY(transformed, bodyYaw);
        transformed.y += step(0.55, t) * e * max(0.0, sin(uTime * 7.5 + ph)) * 0.16;
        // 0.23.105 : teintes linéaires (les anciennes donnaient des visages presque blancs, « mannequins »).
        vec3 skin = mix(vec3(0.66, 0.38, 0.24), vec3(0.16, 0.09, 0.055), aLook.z * aLook.z);
        float jk = fract(aLook.z * 7.0);
        vec3 pants = jk < 0.5 ? mix(vec3(0.12, 0.17, 0.3), vec3(0.26, 0.34, 0.48), jk * 2.0) : jk < 0.78 ? vec3(0.1, 0.1, 0.11) : jk < 0.9 ? vec3(0.3, 0.31, 0.22) : vec3(0.36, 0.36, 0.38);
        vec3 shirt = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          shirt = instanceColor.rgb;
        #endif
        // Haut bleu sur jean bleu : on aurait dit une combinaison ; pantalon sombre ou beige.
        if (jk < 0.5 && shirt.b > shirt.r * 1.25) pants = jk < 0.3 ? vec3(0.035, 0.035, 0.04) : vec3(0.3, 0.23, 0.14);
        vHair = mix(vec3(0.05, 0.04, 0.03), vec3(0.5, 0.36, 0.2), fract(aLook.z * 5.0) * fract(aLook.x * 3.0));
        if (fract(aLook.x * 31.0) > 0.9) vHair = vec3(0.6, 0.58, 0.55);
        float sh = fract(aLook.x * 11.0);
        vec3 shoe = sh > 0.5 ? vec3(0.9, 0.89, 0.87) : sh > 0.25 ? vec3(0.1, 0.1, 0.11) : vec3(0.45, 0.3, 0.2);
        vec3 cap = fract(aLook.y * 19.0) > 0.5 ? vec3(0.92, 0.9, 0.86) : shirt.bgr * 0.85;
        vCrowd = aPart < 0.5 ? skin : aPart < 1.5 ? shirt : aPart < 2.5 ? pants : aPart < 3.5 ? cap : aPart < 4.5 ? shoe : aPart < 5.5 ? vHair
          : aPart < 6.5 ? (shorts > 0.5 ? skin : pants) : aPart < 7.5 ? (longSl > 0.5 ? shirt : skin) : aPart < 8.5 ? skin : aPart < 9.5 ? vHair : aPart < 10.5 ? vec3(0.05) : skin * 0.96;
        if (beanie || scarf) {
          vec3 wool = woolT < 0.22 ? vec3(0.5, 0.07, 0.09) : woolT < 0.4 ? vec3(0.09, 0.11, 0.2) : woolT < 0.52 ? vec3(0.8, 0.77, 0.7) : woolT < 0.64 ? vec3(0.13, 0.28, 0.22) : vec3(0.55, 0.42, 0.12);
          if (beanie && aPart > 4.5 && aPart < 5.5) vCrowd = wool;
          if (scarf) vCrowd = mix(wool.gbr, wool, 0.35);
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowd;\nvarying vec3 vObj;\nvarying float vPart;\nvarying float vShout;\nvarying vec3 vHair;\nvarying float vStyle;\nvarying float vJacket;\nvarying float vFan;\nvarying float vFace;')
      .replace(
        '#include <color_fragment>',
        `vec3 cc = vCrowd;
        float fpx = length(fwidth(vObj));
        float near = 1.0 - smoothstep(0.004, 0.012, fpx);
        if (vPart > 7.5 && vPart < 8.5 && vObj.z > ${(eyes[2] - 0.035).toFixed(3)} && near > 0.0) {
          // Visage : yeux, sourcils, bouche (ouverte quand on crie), effacés au loin.
          vec2 q = vObj.xy;
          float ex = abs(q.x) - ${eyes[0].toFixed(4)};
          float ey = q.y - ${eyes[1].toFixed(4)};
          float eye = 1.0 - smoothstep(0.0055, 0.0085, length(vec2(ex, ey * 1.3)));
          float white = (1.0 - smoothstep(0.009, 0.012, length(vec2(ex * 0.75, ey * 1.7)))) * (1.0 - eye);
          cc = mix(cc, vec3(0.9, 0.88, 0.84), white * 0.7 * near);
          float brow = (1.0 - smoothstep(0.003, 0.0055, abs(ey - 0.02 + 0.03 * ex))) * (1.0 - smoothstep(0.012, 0.018, abs(ex)));
          float mw = 0.02 + 0.006 * vShout;
          float mh = 0.0025 + 0.011 * vShout;
          float mouth = 1.0 - smoothstep(0.75, 1.0, length(vec2(q.x / mw, (ey + 0.068) / mh)));
          // Lèvres, joues, ombre sous le nez, barbe (un homme sur trois environ), lunettes de soleil.
          float lips = (1.0 - smoothstep(0.75, 1.0, length(vec2(q.x / (mw + 0.004), (ey + 0.068) / (mh + 0.004))))) * (1.0 - mouth);
          cc = mix(cc, cc * vec3(0.82, 0.58, 0.55), lips * 0.8 * near);
          float cheek = 1.0 - smoothstep(0.0, 0.022, length(vec2(ex - 0.006, ey + 0.035)));
          cc = mix(cc, cc * vec3(1.06, 0.88, 0.86), cheek * 0.5 * near);
          float nose = (1.0 - smoothstep(0.0, 0.012, abs(q.x))) * (1.0 - smoothstep(0.0, 0.008, abs(ey + 0.048)));
          cc *= 1.0 - 0.25 * nose * near;
          if (vFace < 0.3) {
            float beard = smoothstep(-0.05, -0.062, ey) * (1.0 - mouth) * (1.0 - smoothstep(0.045, 0.06, abs(q.x)));
            float grain = 0.75 + 0.25 * sin(q.x * 900.0) * sin(q.y * 870.0);
            cc = mix(cc, vHair * 0.9, beard * (vFace < 0.12 ? 0.9 : 0.45) * grain);
          }
          cc = mix(cc, vec3(0.06, 0.05, 0.05), eye * near);
          cc = mix(cc, vHair * 0.8, brow * near);
          cc = mix(cc, vec3(0.38, 0.14, 0.12), mouth * near);
          if (vFace > 0.82) {
            // Lunettes de soleil : deux verres sombres reliés par un pont.
            float lens = 1.0 - smoothstep(0.013, 0.016, length(vec2(ex * 0.85, ey * 1.35)));
            float bridge = (1.0 - smoothstep(0.002, 0.004, abs(ey - 0.004))) * (1.0 - smoothstep(0.012, 0.016, abs(q.x)));
            cc = mix(cc, vec3(0.04, 0.05, 0.07) + 0.12 * vec3(0.2, 0.4, 0.6) * smoothstep(0.0, 0.01, ey), max(lens, bridge) * near);
          }
        }
        if (vPart > 0.5 && vPart < 1.5) {
          // Haut : veste ouverte sur un t-shirt clair, ou imprimé ; plis.
          if (vJacket > 0.5 && vObj.z > 0.0 && vPart < 1.5) {
            float open = 1.0 - smoothstep(0.035, 0.045, abs(vObj.x));
            cc = mix(cc, vec3(0.88, 0.87, 0.84) * (0.6 + 0.4 * vStyle), open);
            float zip = 1.0 - smoothstep(0.044, 0.05, abs(abs(vObj.x) - 0.042));
            cc *= 1.0 - 0.3 * zip;
          } else if (vFan < 0.07) {
            // Marinière : rayures bleu marine sur fond blanc.
            cc = mix(vec3(0.92, 0.91, 0.88), vec3(0.1, 0.14, 0.3), step(0.5, fract(vObj.y * 28.0)));
          } else if (vFan < 0.12) {
            // Maillot à pois rouges des supporters de la montagne.
            vec2 g = vec2(vObj.x * 22.0 + 0.5 * floor(vObj.y * 22.0), vObj.y * 22.0);
            cc = mix(vec3(0.95, 0.94, 0.92), vec3(0.82, 0.1, 0.13), 1.0 - smoothstep(0.24, 0.3, length(fract(g) - 0.5)));
          } else if (vFan < 0.16) {
            // Maillot jaune, bande sombre de sponsor sur la poitrine.
            cc = vec3(0.98, 0.8, 0.12) * (1.0 - 0.75 * (1.0 - smoothstep(0.02, 0.03, abs(vObj.y - 1.3))) * step(0.0, vObj.z));
          } else if (vStyle < 0.3 && vObj.z > 0.05 && vPart < 1.5) {
            float print = (1.0 - smoothstep(0.06, 0.07, abs(vObj.x))) * (1.0 - smoothstep(0.04, 0.05, abs(vObj.y - 1.3)));
            cc = mix(cc, vec3(1.0) - cc * 0.6, print);
          }
          cc *= 0.93 + 0.07 * sin(vObj.x * 60.0 + vObj.y * 20.0 + sin(vObj.y * 35.0));
        }
        if (vPart > 1.5 && vPart < 2.5 || vPart > 5.5 && vPart < 6.5) cc *= 0.94 + 0.06 * sin(vObj.y * 55.0 + vObj.x * 18.0);
        // Semelle claire des baskets.
        if (vPart > 3.5 && vPart < 4.5 && vObj.y < 0.025) cc = vec3(0.86, 0.85, 0.82);
        cc *= mix(0.62, 1.0, smoothstep(0.0, 0.4, vObj.y));
        diffuseColor.rgb *= cc;`,
      );
  };
  mat.customProgramCacheKey = () => 'spectator5';
  return mat;
}

/** Drapeaux : même saut que le porteur, tissu qui flotte. */
function flagMaterial(ctx: ColCtx): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: flagTexture(), side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = ctx.time;
    sh.uniforms.uRider = ctx.rider;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aLook;\nattribute float aFlag;\nuniform float uTime;\nuniform vec3 uRider;\nvarying float vPole;\n${CROWD_GLSL}`)
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vPole = uv.x < 0.0 ? 1.0 : 0.0;
        #ifdef USE_MAP
          vMapUv = vec2((aFlag + clamp(uv.x, 0.0, 1.0)) * 0.125, uv.y);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float ph = aLook.x * 6.2831;
        float e = 1.0 - smoothstep(14.0, 55.0, distance(ip, uRider));
        float u = max(0.0, uv.x);
        float wave = (1.0 + 2.0 * e);
        if (aFlag > 3.5) {
          // Pancarte rigide centrée sur le bâton, un peu plus petite, secouée quand le cycliste passe.
          if (uv.x >= 0.0) {
            transformed.x -= 0.45;
            transformed.y -= 0.12;
          }
          transformed.y += sin(uTime * 9.0 + ph) * 0.04 * e;
        } else {
          transformed.z += sin(uTime * 5.0 * wave + u * 5.0 + ph) * 0.12 * u;
          transformed.x -= u * u * 0.08;
        }
        // Agité de gauche à droite quand le cycliste passe.
        float headYaw;
        transformed = rbRotY(transformed, rbBodyYaw(instanceMatrix, uRider, headYaw));
        transformed.y += step(0.55, aLook.y) * e * max(0.0, sin(uTime * 7.5 + ph)) * 0.22;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPole;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nif (vPole > 0.5) diffuseColor.rgb = vec3(0.35);');
  };
  mat.customProgramCacheKey = () => 'crowd-flag3';
  return mat;
}

// Vêtements du public : surtout des teintes de tous les jours, quelques couleurs vives de supporters.
const SHIRTS = [0x1d2a44, 0x2b3a55, 0x6b7a8f, 0xe9e6df, 0xf4f4f2, 0x3d3d40, 0x8a2f35, 0x5a6b3a, 0xb59a6a, 0x2f5f8a, 0x7c8b99, 0x9b4a2f, 0xd8283a, 0xf2c230, 0x1f4aa0, 0x2f9e55, 0xe56b1f, 0xff7aa8];
const PANELS = [0xd8283a, 0x1f4aa0, 0xf2c230, 0x2f9e55, 0xf4f4f4];

/**
 * 0.22.24 : panneau lisible des deux côtés, en deux faces simples (la seconde tournée d'un
 * demi-tour) : le texte n'est plus à l'envers vu de dos, et le matériau simple face partage son
 * programme avec les autres panneaux au lieu d'en compiler un en double face.
 */
function twoFaced(w: number, h: number): THREE.BufferGeometry {
  const a = new THREE.PlaneGeometry(w, h);
  return mergeGeometries([a, a.clone().rotateY(Math.PI)])!;
}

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
  const spots: number[] = [];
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
    // Pas deux spectateurs l'un dans l'autre (0,8 m au moins).
    for (let k = Math.max(0, spots.length - 300); k < spots.length; k += 2) if (Math.hypot(spots[k] - x, spots[k + 1] - z) < 0.8) return;
    spots.push(x, z);
    const y = Math.min(ctx.ground(x, z), ctx.ground(x + 0.25, z), ctx.ground(x - 0.25, z), ctx.ground(x, z + 0.25), ctx.ground(x, z - 0.25));
    // Face à la route, un peu tourné vers l'arrivée du cycliste.
    const yaw = Math.atan2(-rx, -rz) + (rnd() - 0.5) * 0.7 - sd * 0.35;
    q.setFromAxisAngle(yAxis, yaw);
    // Tailles variées, quelques enfants (0.18.6) au premier rang.
    const kid = off < 1.6 && rnd() < 0.08;
    const sc = kid ? 0.6 + rnd() * 0.12 : 0.88 + rnd() * 0.24;
    const wide = kid ? 0.92 : 0.86 + rnd() * 0.34;
    const mt = new THREE.Matrix4().compose(p.set(x, y - 0.03, z), q, s.set(sc * wide, sc, sc * (0.9 + (wide - 0.88) * 0.6)));
    // Drapeaux (0–3) ou pancartes (4–7).
    const flag = !kid && rnd() < 0.2 ? Math.floor(rnd() * 8) : -1;
    // aLook.y = attitude (voir crowdMaterial) : ≥ 0,93 réservé aux porteurs de drapeau.
    const look: [number, number, number] = [rnd(), flag >= 0 ? 0.94 + rnd() * 0.05 : rnd() * 0.93, rnd()];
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
      // 0.13.8 : moitié moins de monde qu'avant, mais des corps détaillés.
      const perM = (back > crowdLen ? 1 / 110 : 0.03 + 0.38 * t * t) * ctx.density;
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
      const pd = cl.top - back;
      // Pas d'inscription peinte sur un chemin de terre (0.21.0).
      if (ctx.c.cobbles[((Math.round(pd / ctx.c.ds) % ctx.c.n) + ctx.c.n) % ctx.c.n] === 2) continue;
      paints.push({ d: pd, lat: (rnd() - 0.5) * 1.6, word: Math.floor(rnd() * WORDS.length), size: 0.85 + rnd() * 0.3 });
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
      const post = new THREE.Mesh(solidColor(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6), 0x8a8a8a), new THREE.MeshLambertMaterial({ vertexColors: true }));
      post.position.y = 1.15;
      const board = new THREE.Mesh(
        twoFaced(1.2, 0.6),
        new THREE.MeshLambertMaterial({ map: textTexture([`Sommet ${k} km`, `${Math.round(cl.topAlt).toLocaleString('fr-FR')} m`], '#f6f6f2', '#1b1b1b', 384, 192) }),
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
    for (let k = 0, nb = Math.round(38 * ctx.density); k < nb; k++) {
      const d = mk.d - 45 + rnd() * 70;
      if (Math.abs(d - mk.d) < 3) continue;
      place(d, rnd() < 0.5 ? -1 : 1, 1.6 + rnd() * (rnd() < 0.5 ? 0.3 : 1.2));
    }
    signs.push(gantry(ctx, mk.d, 'arche', mk.front, pt, mk.back, '#1f4aa0'));
  }

  // Maillages instanciés.
  let update: ColSet['update'];
  let flagHand = FLAG_HAND;
  if (ctx.people) {
    // 0.13.8 : spectateurs MakeHuman. Deux maillages (5 000 et 800 triangles) se partagent le public
    // selon la distance à la caméra (redistribué deux fois par seconde) ; poses des bras par
    // cibles de morphose, poids calculés à chaque image pour les spectateurs visibles.
    const model = ctx.people;
    const mat = spectatorMaterial(ctx, model.dims);
    const cap = Math.max(1, people.length);
    const mk = (geo: THREE.BufferGeometry, name: string) => {
      const g = geo.clone();
      g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3));
      const m = new THREE.InstancedMesh(g, mat, cap);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      // Texture des poids créée d'emblée (sinon three lit des influences absentes au premier rendu).
      const zero = { morphTargetInfluences: new Array(TARGETS.length * 2).fill(0) };
      m.morphTargetInfluences = zero.morphTargetInfluences.slice();
      for (let j = 0; j < cap; j++) m.setMorphAt(j, zero as unknown as THREE.Mesh);
      m.count = 0;
      m.frustumCulled = false;
      m.name = name;
      group.add(m);
      return m;
    };
    const nearM = mk(model.near, 'public');
    const farM = mk(model.far, 'public-loin');
    nearM.castShadow = ctx.shadows;
    const NEAR = 32 * (ctx.detail ?? 1);
    // Au-delà de FAR_CUT m, personne n'est dessiné (0.13.22 : 250 spectateurs de l'arrivée étaient
    // dessinés depuis l'autre bout du parcours, 200 000 triangles).
    const FAR_CUT = 350 * (ctx.detail ?? 1);
    const tmp = new THREE.Color();
    const cols = people.map((pp) => tmp.setHex(pp.shirt).toArray() as [number, number, number]);
    const pos = people.map((pp) => new THREE.Vector3().setFromMatrixPosition(pp.mt));
    // Ordre des spectateurs dans chaque maillage (indices de `people`).
    let inNear: number[] = [];
    let inFar: number[] = [];
    let last = -1;
    const fill = (cam: THREE.Vector3) => {
      inNear = [];
      inFar = [];
      for (let k = 0; k < people.length; k++) {
        const d2 = pos[k].distanceToSquared(cam);
        if (d2 < NEAR * NEAR) inNear.push(k);
        else if (d2 < FAR_CUT * FAR_CUT) inFar.push(k);
      }
      for (const [m, list] of [[nearM, inNear], [farM, inFar]] as const) {
        const la = m.geometry.getAttribute('aLook') as THREE.InstancedBufferAttribute;
        list.forEach((k, j) => {
          m.setMatrixAt(j, people[k].mt);
          (m.instanceColor as THREE.InstancedBufferAttribute).setXYZ(j, ...cols[k]);
          la.setXYZ(j, ...people[k].look);
        });
        m.count = list.length;
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
        la.needsUpdate = true;
      }
    };
    const w = { morphTargetInfluences: new Array(TARGETS.length * 2).fill(0) as number[] };
    const pose = (m: THREE.InstancedMesh, list: number[], t: number) => {
      const r = ctx.rider.value;
      for (let j = 0; j < list.length; j++) {
        const k = list[j];
        const lk = people[k].look;
        const x = Math.min(1, Math.max(0, (pos[k].distanceTo(r) - 14) / 41));
        const e = 1 - x * x * (3 - 2 * x);
        spectatorWeights(w.morphTargetInfluences, lk[1], lk[0] * 6.2831, e, t);
        m.setMorphAt(j, w as unknown as THREE.Mesh);
      }
      if (m.morphTexture) m.morphTexture.needsUpdate = true;
    };
    fill(new THREE.Vector3(1e9, 0, 0));
    pose(nearM, inNear, 0);
    pose(farM, inFar, 0);
    let lastPose = -1;
    update = (cam, t) => {
      if (t - last >= 0.5) {
        last = t;
        fill(cam);
      }
      // Les poses changent peu loin du cycliste : 30 fois par seconde au plus, et 10 au loin.
      if (t - lastPose < 1 / 30) return;
      pose(nearM, inNear, t);
      if (Math.floor(t * 10) !== Math.floor(lastPose * 10)) pose(farM, inFar, t);
      lastPose = t;
    };
    flagHand = model.dims.flagHand;
  } else {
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
  }

  const flagged = people.filter((pp) => pp.flag >= 0);
  if (flagged.length) {
    const fGeo = flagGeometry(flagHand);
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

  // Barrières par cases de 400 m (0.13.22), masquées au-delà de 350 m dans `update`.
  const barrierCells: THREE.InstancedMesh[] = [];
  if (barriers.length) {
    const bg = barrierGeometry();
    const fMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    solidColor(bg.frame, 0xb9bcc0);
    // Panneaux aux couleurs des sponsors fictifs : case de la planche par instance (`aSlot`),
    // texte remis à l'endroit sur la face arrière.
    const pMat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, map: sponsorAtlas() });
    pMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSlot;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + mod(aSlot, 4.0)) / 4.0, (uv.y + 3.0 - floor(aSlot / 4.0)) / 4.0);');
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `vec2 suv = vMapUv;
        if (!gl_FrontFacing) { float cx = floor(suv.x * 4.0); suv.x = (cx + 1.0 - fract(suv.x * 4.0)) / 4.0; }
        vec4 sampledDiffuseColor = texture2D(map, suv);
        diffuseColor *= sampledDiffuseColor;`,
      );
    };
    pMat.customProgramCacheKey = () => 'sponsor-panel1';
    const cells = new Map<string, { mt: THREE.Matrix4; col: number }[]>();
    const v = new THREE.Vector3();
    for (const b of barriers) {
      v.setFromMatrixPosition(b.mt);
      const key = `${Math.floor(v.x / 400)}:${Math.floor(v.z / 400)}`;
      let l = cells.get(key);
      if (!l) cells.set(key, (l = []));
      l.push(b);
    }
    for (const list of cells.values()) {
      const frame = new THREE.InstancedMesh(bg.frame, fMat, list.length);
      const pg = bg.panel.clone();
      const slots = new Float32Array(list.length);
      const panel = new THREE.InstancedMesh(pg, pMat, list.length);
      list.forEach((b, k) => {
        frame.setMatrixAt(k, b.mt);
        panel.setMatrixAt(k, b.mt);
        // Séries de 4 à 7 panneaux de la même marque, comme le long des vraies courses.
        slots[k] = Math.floor(k / 5 + (b.col % 7)) % Math.min(16, SPONSORS.length);
      });
      pg.setAttribute('aSlot', new THREE.InstancedBufferAttribute(slots, 1));
      frame.castShadow = ctx.shadows;
      frame.computeBoundingSphere();
      panel.computeBoundingSphere();
      frame.name = 'barrieres';
      panel.name = 'barrieres-panneaux';
      group.add(frame, panel);
      barrierCells.push(frame, panel);
    }
  }
  if (barrierCells.length) {
    const inner = update;
    let lastCull = -1;
    update = (cam, t) => {
      inner?.(cam, t);
      if (t - lastCull < 0.5) return;
      lastCull = t;
      for (const m of barrierCells) {
        const bs = m.boundingSphere!;
        m.visible = cam.distanceTo(bs.center) - bs.radius < 350 * (ctx.detail ?? 1);
      }
    };
  }

  if (paints.length) group.add(paintMesh(ctx, paints, pt));
  for (const sg of signs) group.add(sg);
  return { group, spectators: people.length, update };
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

let lineMat: THREE.MeshLambertMaterial | null = null;
/** Damier peint et usé (texture transparente, même programme que les inscriptions au sol). */
function lineMaterial(): THREE.MeshLambertMaterial {
  if (lineMat) return lineMat;
  const W = 512, H = 64;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const cg = cv.getContext('2d')!;
  const img = cg.createImageData(W, H);
  const rnd = mulberry(91);
  // Bruit de valeur sur une grille de 64 × 16 répétée (plaques d'environ 8 × 4 px).
  const GW = 64, GH = 16;
  const grid = Array.from({ length: GW * GH }, () => rnd());
  const noise = (x: number, y: number) => {
    const gx = x / 8, gy = y / 4;
    const ix = Math.floor(gx), iy = Math.floor(gy);
    const fx = gx - ix, fy = gy - iy;
    const v = (a: number, b: number) => grid[(b % GH) * GW + (a % GW)];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (v(ix, iy) * (1 - sx) + v(ix + 1, iy) * sx) * (1 - sy) + (v(ix, iy + 1) * (1 - sx) + v(ix + 1, iy + 1) * sx) * sy;
  };
  const cell = H / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const white = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
      // Bords des cases adoucis sur 1,5 px.
      const ex = Math.min(x % cell, cell - 1 - (x % cell)), ey = Math.min(y % cell, cell - 1 - (y % cell));
      const edge = Math.min(1, (Math.min(ex, ey) + 0.5) / 1.5);
      let a = white ? 0.8 * edge : 0;
      // Usure : grain, plaques écaillées, traces de roues, bords de chaussée.
      a *= 0.75 + 0.25 * rnd();
      a *= Math.min(1, Math.max(0, (noise(x, y) - 0.06) * 3.2));
      for (const t of [0.2, 0.36, 0.64, 0.8]) a *= 1 - 0.45 * Math.exp(-(((u - t) / 0.035) ** 2));
      a *= Math.min(1, u / 0.08, (1 - u) / 0.08);
      const k = (y * W + x) * 4;
      img.data[k] = 226;
      img.data[k + 1] = 222;
      img.data[k + 2] = 210;
      img.data[k + 3] = Math.round(a * 255);
    }
  }
  cg.putImageData(img, 0, 0);
  const ct = new THREE.CanvasTexture(cv);
  ct.colorSpace = THREE.SRGBColorSpace;
  ct.anisotropy = 4;
  lineMat = new THREE.MeshLambertMaterial({ map: ct, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  return lineMat;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
      back ? new THREE.PlaneGeometry(span * 1.25, 1.0) : twoFaced(span * 1.25, 1.0),
      new THREE.MeshLambertMaterial({ map: textTexture(front, color, '#ffffff', 768, 200) }),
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
    // Ligne du sommet ou d'arrivée (0.22.26, demandé : « plus fondu ») : damier peint sur
    // l'asphalte, cases noires = la route, peinture passée, usée sur les traces de roues (mêmes
    // places que la texture de la route) et estompée vers les bords.
    const line = new THREE.Mesh(new THREE.PlaneGeometry(halfW[i] * 2, 0.5), lineMaterial());
    line.rotation.x = -Math.PI / 2;
    // Au-dessus du bombé de la chaussée (la ligne plate disparaissait d'un côté).
    line.position.y = 0.09;
    g.add(line);
  } else {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(solidColor(new THREE.CylinderGeometry(0.08, 0.08, 5.4, 6), 0x3a3d42), mat);
      post.position.set(sx * span, 2.7, 0);
      g.add(post);
    }
    const beam = new THREE.Mesh(solidColor(new THREE.BoxGeometry(span * 2 + 0.2, 0.14, 0.14), 0x3a3d42), mat);
    beam.position.y = 5.35;
    const shape = new THREE.Shape();
    shape.moveTo(-1.1, 0);
    shape.lineTo(1.1, 0);
    shape.lineTo(0, -1.5);
    shape.closePath();
    // 0.22.21 : triangle doublé (face arrière retournée) avec le matériau du portique : un
    // programme de moins (il était seul en Lambert uni double face).
    const fl0 = new THREE.ShapeGeometry(shape);
    const fl1 = fl0.clone();
    fl1.setIndex(Array.from(fl0.index!.array).reverse());
    const fn = fl1.attributes.normal;
    for (let k = 0; k < fn.count; k++) fn.setXYZ(k, -fn.getX(k), -fn.getY(k), -fn.getZ(k));
    const flame = new THREE.Mesh(solidColor(mergeGeometries([fl0, fl1])!, 0xd61f2c), mat);
    flame.position.y = 5.28;
    const label = new THREE.Mesh(twoFaced(1.4, 0.4), new THREE.MeshLambertMaterial({ map: textTexture(['1 km'], '#d61f2c', '#ffffff', 256, 72) }));
    label.position.set(0, 4.95, -0.01);
    label.rotation.y = Math.PI;
    g.add(beam, flame, label);
  }
  return g;
}

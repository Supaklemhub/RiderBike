// RiderBike — page « Mon cycliste » : aperçu 3D qui tourne, catalogues (maillot et motif,
// cuissard, casque, lunettes, peau, cheveux, vélo). Idées de présentation tirées des captures
// montrées par l'utilisateur ; rien n'est repris d'une autre appli.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { profile, updateProfile, type JerseyPattern, type Profile } from '../app/profile';
import { FAMILIES, KITS, matchKit, patternMask, wear, type KitFamily } from '../app/kits';
import { BIKES, steadySpeed, type BikeType } from '../app/physics';
import { ico } from './icons';
import { Rider } from '../scene/rider';
import { h } from './dom';

// ------------------------------------------------------------------ aperçu 3D

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let rider: Rider | null = null;
let turntable = new THREE.Group();
let raf = 0;
let yaw = 0.9;
let dragging = false;

function setupPreview(canvas: HTMLCanvasElement): void {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 1.0, 4.4);
  camera.lookAt(0, 0.75, 0);
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -1.5;
  sun.shadow.camera.right = sun.shadow.camera.top = 1.5;
  scene.add(sun, new THREE.HemisphereLight(0xd6e6ff, 0x3a3026, 0.9));
  // Socle rond.
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 64), new THREE.MeshStandardMaterial({ color: 0x24232a, roughness: 0.9 }));
  disc.rotation.x = -Math.PI / 2;
  disc.receiveShadow = true;
  scene.add(disc, turntable);
  // Faire tourner au doigt.
  let lastX = 0;
  canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (dragging) { yaw += (e.clientX - lastX) * 0.01; lastX = e.clientX; } });
  const up = () => { dragging = false; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
}

/** Reconstruit le cycliste avec l'apparence du profil. */
function rebuild(): void {
  if (!scene) return;
  if (rider) {
    turntable.remove(rider.group);
    rider.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
  rider = new Rider(undefined, undefined, true);
  // Centré sur le socle (milieu du vélo au centre du plateau tournant).
  const box = new THREE.Box3().setFromObject(rider.group);
  const c = box.getCenter(new THREE.Vector3());
  rider.group.position.set(-c.x, 0, -c.z);
  rider.group.traverse((o) => { o.castShadow = true; });
  turntable.add(rider.group);
}

function loop(canvas: HTMLCanvasElement): void {
  let last = performance.now();
  const frame = (now: number) => {
    if (!canvas.isConnected || !renderer || !scene || !camera) {
      stopPreview();
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    if (w && hgt && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(hgt * renderer.getPixelRatio()))) {
      renderer.setSize(w, hgt, false);
      camera.aspect = w / hgt;
      camera.updateProjectionMatrix();
    }
    if (!dragging) yaw += dt * 0.35;
    turntable.rotation.y = yaw;
    rider?.update(dt, 70, 0);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

function stopPreview(): void {
  cancelAnimationFrame(raf);
  renderer?.dispose();
  renderer = null;
  scene = null;
  camera = null;
  rider = null;
  turntable = new THREE.Group();
}

// ------------------------------------------------------------------ catalogues

const JERSEYS = ['#1d4fa3', '#0f2a52', '#b3121b', '#e84a2a', '#ffa477', '#f3d37a', '#1f8a4c', '#9fdcb0', '#6a3fb5', '#f2a3b3', '#f2f2f2', '#16171b'];
const ACCENTS = ['#f2f2f2', '#16171b', '#f3d37a', '#ffa477', '#b3121b', '#1d4fa3', '#9fdcb0', '#f2a3b3'];
const BIBS: [string, string][] = [['#141518', 'Noir'], ['#16223d', 'Marine'], ['#3a3d44', 'Anthracite'], ['#f2f2f2', 'Blanc']];
const SKINS = ['#f1c7a8', '#e0ac88', '#c68e68', '#a8704c', '#8f5b3f', '#5e3a26'];
const HAIRS: [string, string][] = [['#1c1612', 'Noir'], ['#4a3424', 'Châtain'], ['#7a5232', 'Châtain clair'], ['#c9a46a', 'Blond'], ['#8a3b1e', 'Roux'], ['#b8b4ae', 'Gris']];
const LENSES: [string, string][] = [
  ['#4a6f96', 'Bleu irisé'],
  ['#2a2c30', 'Fumé'],
  ['#b8452a', 'Rouge irisé'],
  ['#c9a227', 'Or'],
  ['#8fb6c9', 'Clair'],
];
const HELMETS = ['#f2f2f2', '#16171b', '#b3121b', '#1d4fa3', '#f3d37a', '#ffa477', '#9fdcb0'];
const FRAMES: [string, string, string][] = [
  ['#1a1c21', '#d33a26', 'Carbone rouge'],
  ['#e8e8e8', '#16171b', 'Blanc'],
  ['#b3121b', '#f2f2f2', 'Rouge course'],
  ['#14325c', '#f3d37a', 'Bleu nuit'],
  ['#2f5d3a', '#e8c98a', 'Vert anglais'],
  ['#ffa477', '#16171b', 'Pêche'],
  ['#9aa3ab', '#1d4fa3', 'Alu brossé'],
  ['#16171b', '#9fdcb0', 'Noir menthe'],
];
const PATTERNS: [JerseyPattern, string][] = [['uni', 'Uni'], ['bande', 'Bande'], ['rayures', 'Rayures'], ['epaules', 'Épaules'], ['cotes', 'Côtés'], ['degrade', 'Dégradé'], ['pois', 'Pois'], ['echarpe', 'Écharpe'], ['chevrons', 'Chevrons'], ['damier', 'Damier'], ['manches', 'Manches']];

/** Petit dessin d'un maillot vu de face avec son motif (même dessin que le shader : `patternMask`). */
function patternIcon(p: JerseyPattern, c1: string, c2: string, size = 96): HTMLCanvasElement {
  const cv = h('canvas', { width: size, height: size, class: 'pat-icon' }) as HTMLCanvasElement;
  const g = cv.getContext('2d')!;
  g.scale(size / 96, size / 96);
  g.beginPath();
  // Silhouette : col, épaules, manches courtes, buste.
  g.moveTo(36, 12); g.quadraticCurveTo(48, 20, 60, 12); g.lineTo(68, 14); g.lineTo(90, 32); g.lineTo(80, 46); g.lineTo(70, 40); g.lineTo(70, 88); g.lineTo(26, 88); g.lineTo(26, 40); g.lineTo(16, 46); g.lineTo(6, 32); g.lineTo(28, 14); g.closePath();
  g.save();
  g.clip();
  // Motif pixel par pixel à la résolution du canevas (coordonnées du dessin 96 × 96) :
  // hauteur t et position z sur le buste, puis le dessin découpé par la silhouette.
  const a = new THREE.Color(c1);
  const b = new THREE.Color(c2);
  const k0 = size / 96;
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = size;
  const tg = tmp.getContext('2d')!;
  const img = tg.createImageData(size, size);
  const px = new THREE.Color();
  for (let j = 0; j < size; j++) {
    const t = 1 - ((j + 0.5) / k0 - 14) / 74;
    for (let i = 0; i < size; i++) {
      px.copy(a).lerp(b, patternMask(p, t, ((i + 0.5) / k0 - 48) / 22)).convertLinearToSRGB();
      const o = (j * size + i) * 4;
      img.data[o] = px.r * 255;
      img.data[o + 1] = px.g * 255;
      img.data[o + 2] = px.b * 255;
      img.data[o + 3] = 255;
    }
  }
  tg.putImageData(img, 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(tmp, 0, 0);
  g.scale(k0, k0);
  g.restore();
  // Ombre douce sur les côtés (volume).
  const sh = g.createLinearGradient(26, 0, 70, 0);
  sh.addColorStop(0, 'rgba(0,0,0,.22)');
  sh.addColorStop(0.3, 'rgba(0,0,0,0)');
  sh.addColorStop(0.7, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,.22)');
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = sh;
  g.fillRect(0, 0, 96, 96);
  return cv;
}

function mix(a: string, b: string, k: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
}

function swatches(values: string[], current: string, set: (v: string) => void): HTMLElement {
  return h(
    'div',
    { class: 'swatches' },
    ...values.map((v) => h('button', { class: `swatch-btn ${v.toLowerCase() === current.toLowerCase() ? 'on' : ''}`, style: `background:${v}`, 'aria-label': v, onclick: () => set(v) })),
    anyColor(values, current, set),
  );
}

/**
 * Couleur libre (toute la palette RVB) : pastille arc-en-ciel qui ouvre le sélecteur du système.
 * Entourée et remplie de la couleur choisie quand elle n'est pas dans les pastilles proposées.
 */
function anyColor(values: string[], current: string, set: (v: string) => void): HTMLElement {
  const custom = !values.some((v) => v.toLowerCase() === current.toLowerCase());
  const input = h('input', { type: 'color', value: current, class: 'any-color-in', 'aria-label': 'Autre couleur', onchange: () => set(input.value) }) as HTMLInputElement;
  return h('label', { class: `swatch-btn any-color ${custom ? 'on' : ''}`, title: 'Autre couleur', style: custom ? `--any:${current}` : '' }, input);
}

function section(title: string, ...body: (HTMLElement | null)[]): HTMLElement {
  return h('div', { class: 'card cy-sec' }, h('h3', {}, title), ...body);
}

export interface CyclisteCtx {
  render: (now?: boolean) => void;
}

type Cat = 'tenues' | 'maillot' | 'casque' | 'apparence' | 'velo';
const CATS: [Cat, string, string][] = [
  ['tenues', 'Tenues', 'jersey'],
  ['maillot', 'Sur mesure', 'palette'],
  ['casque', 'Casque', 'helmet'],
  ['apparence', 'Apparence', 'person'],
  ['velo', 'Vélo', 'bike'],
];
/** Catégorie et famille ouvertes (gardées le temps de la session). */
let cat: Cat = 'tenues';
let family: KitFamily | 'toutes' = 'toutes';

/** Note de 1 à 10 en pastilles (aéro, poids), façon fiche d'équipement. */
function dots(label: string, icon: string, score: number, ref: number): HTMLElement {
  const n = Math.max(1, Math.min(10, Math.round(score)));
  const r = Math.max(1, Math.min(10, Math.round(ref)));
  return h(
    'div',
    { class: 'bk-bar' },
    ico(icon, 16),
    h('span', { class: 'bk-l' }, label),
    h('span', { class: 'bk-dots' }, ...Array.from({ length: 10 }, (_, i) => h('i', { class: i < Math.min(n, r) ? 'on' : i < n ? 'up' : i < r ? 'down' : '' }))),
  );
}

const aeroScore = (cda: number) => 1 + ((0.345 - cda) / (0.345 - 0.245)) * 9;
const weightScore = (kg: number) => 1 + ((9.4 - kg) / (9.4 - 6.6)) * 9;

/** Vitesses à 75 % de la FTP : plat et 7 %, pour comparer les vélos. */
function bikeSpeeds(b: BikeType): [number, number] {
  const spec = BIKES[b];
  const base = { mass: profile.weightKg + spec.kg, cda: spec.cda, crr: 0.004, rho: 1.2, headwind: 0 };
  const w = profile.ftp * 0.75;
  return [steadySpeed(w, { ...base, grade: 0 }) * 3.6, steadySpeed(w, { ...base, grade: 7 }) * 3.6];
}

const kmh = (v: number) => v.toFixed(1).replace('.', ',');

export function cyclisteView(ctx: CyclisteCtx): HTMLElement {
  const set = (c: Partial<Profile>) => {
    updateProfile(c);
    rebuild();
    ctx.render(true);
  };
  // Aperçu : un seul rendu WebGL, gardé d'un affichage à l'autre de la page.
  let canvas = renderer?.domElement as HTMLCanvasElement | undefined;
  if (!canvas || !renderer) {
    canvas = h('canvas', { class: 'cy-canvas' }) as HTMLCanvasElement;
    setupPreview(canvas);
    rebuild();
    loop(canvas);
  }
  const p = profile;
  const worn = matchKit(p);

  // Fiche de ce qui est porté, sur l'aperçu (nom et description).
  let title: string;
  let desc: string;
  if (cat === 'velo') {
    const [flat, climb] = bikeSpeeds(p.bike);
    title = BIKES[p.bike].label;
    desc = `${String(BIKES[p.bike].kg).replace('.', ',')} kg · à ${Math.round(p.ftp * 0.75)} W : ${kmh(flat)} km/h sur le plat, ${kmh(climb)} km/h à 7 %.`;
  } else if (worn) {
    title = `${worn.kit.name} · ${worn.kit.ways[worn.way].name}`;
    desc = worn.kit.desc;
  } else {
    title = 'Tenue sur mesure';
    desc = 'Vos couleurs et votre motif. Choisissez une tenue du catalogue ou continuez à la régler.';
  }

  const rail = h(
    'div',
    { class: 'cy-rail' },
    ...CATS.map(([id, label, icon]) =>
      h('button', { class: `cy-tab ${cat === id ? 'on' : ''}`, onclick: () => { cat = id; ctx.render(true); } }, ico(icon, 22), h('span', {}, label)),
    ),
  );

  let body: (HTMLElement | null)[];
  if (cat === 'tenues') {
    const list = KITS.filter((k) => family === 'toutes' || k.family === family);
    body = [
      h('div', { class: 'row kit-fams' }, ...FAMILIES.map(([f, l]) => h('button', { class: `chip ${family === f ? 'on' : ''}`, onclick: () => { family = f; ctx.render(true); } }, l))),
      h(
        'div',
        { class: 'kits' },
        ...list.map((kit) => {
          const on = worn?.kit === kit;
          const way = on ? worn!.way : 0;
          const w = kit.ways[way];
          return h(
            'div',
            { class: `kit ${on ? 'on' : ''}`, role: 'button', onclick: () => set(wear(kit, way)) },
            on ? h('span', { class: 'kit-on' }, '✓ Choisie') : null,
            patternIcon(kit.pattern, w.c1, w.c2, 120),
            h('div', { class: 'kit-name' }, kit.name),
            h(
              'div',
              { class: 'kit-ways' },
              ...kit.ways.map((cw, i) =>
                h('button', {
                  class: `kit-way ${on && i === way ? 'on' : ''}`,
                  title: cw.name,
                  'aria-label': `${kit.name} ${cw.name}`,
                  style: `background:linear-gradient(135deg, ${cw.c1} 0 55%, ${cw.c2} 55% 100%)`,
                  onclick: (e: Event) => { e.stopPropagation(); set(wear(kit, i)); },
                }),
              ),
            ),
          );
        }),
      ),
      h('div', { class: 'hint' }, 'Touchez une pastille pour changer de coloris. « Sur mesure » permet ensuite de retoucher chaque couleur.'),
    ];
  } else if (cat === 'maillot') {
    body = [
      section(
        'Maillot',
        h('div', { class: 'patterns' }, ...PATTERNS.map(([id, label]) => h('button', { class: `pat ${p.jerseyPattern === id ? 'on' : ''}`, onclick: () => set({ jerseyPattern: id }) }, patternIcon(id, p.jerseyColor, p.jerseyColor2), h('span', {}, label)))),
        h('div', { class: 'cy-lbl' }, 'Couleur principale'),
        swatches(JERSEYS, p.jerseyColor, (v) => set({ jerseyColor: v })),
        p.jerseyPattern !== 'uni' ? h('div', { class: 'cy-lbl' }, 'Couleur du motif') : null,
        p.jerseyPattern !== 'uni' ? swatches(ACCENTS, p.jerseyColor2, (v) => set({ jerseyColor2: v })) : null,
      ),
      section(
        'Cuissard',
        h('div', { class: 'row' }, ...BIBS.map(([v, l]) => h('button', { class: `chip ${p.bibColor === v ? 'on' : ''}`, onclick: () => set({ bibColor: v }) }, h('i', { class: 'dot-c', style: `background:${v}` }), l)), anyColor(BIBS.map(([v]) => v), p.bibColor, (v) => set({ bibColor: v }))),
      ),
    ];
  } else if (cat === 'casque') {
    body = [
      section(
        'Casque',
        h('div', { class: 'row' }, ...([['route', 'Route'], ['aero', 'Aéro'], ['aucun', 'Sans']] as const).map(([v, l]) => h('button', { class: `chip ${p.helmet === v ? 'on' : ''}`, onclick: () => set({ helmet: v }) }, l))),
        p.helmet !== 'aucun' ? swatches(HELMETS, p.helmetColor, (v) => set({ helmetColor: v })) : null,
      ),
      section(
        'Lunettes',
        h(
          'div',
          { class: 'row' },
          ...([['ecran', 'Écran'], ['cerclees', 'Cerclées'], ['masque', 'Masque']] as const).map(([v, l]) =>
            h('button', { class: `chip ${p.glasses && p.glassesModel === v ? 'on' : ''}`, onclick: () => set({ glasses: true, glassesModel: v }) }, l),
          ),
          h('button', { class: `chip ${!p.glasses ? 'on' : ''}`, onclick: () => set({ glasses: false }) }, 'Sans lunettes'),
        ),
        p.glasses ? h('div', { class: 'cy-lbl' }, 'Verres') : null,
        p.glasses ? h('div', { class: 'row' }, ...LENSES.map(([v, l]) => h('button', { class: `chip ${p.lensColor === v ? 'on' : ''}`, onclick: () => set({ lensColor: v }) }, h('i', { class: 'dot-c', style: `background:${v}` }), l)), anyColor(LENSES.map(([v]) => v), p.lensColor, (v) => set({ lensColor: v }))) : null,
      ),
    ];
  } else if (cat === 'apparence') {
    body = [
      section(
        'Peau et cheveux',
        h('div', { class: 'cy-lbl' }, 'Teint'),
        swatches(SKINS, p.skin, (v) => set({ skin: v })),
        h('div', { class: 'cy-lbl' }, 'Cheveux'),
        h('div', { class: 'row' }, ...HAIRS.map(([v, l]) => h('button', { class: `chip ${p.hair === v ? 'on' : ''}`, onclick: () => set({ hair: v }) }, h('i', { class: 'dot-c', style: `background:${v}` }), l)), anyColor(HAIRS.map(([v]) => v), p.hair, (v) => set({ hair: v }))),
      ),
    ];
  } else {
    const cur = BIKES[p.bike];
    body = [
      section(
        'Type de vélo',
        h(
          'div',
          { class: 'bikes' },
          ...(Object.keys(BIKES) as BikeType[]).map((b) => {
            const spec = BIKES[b];
            const [flat, climb] = bikeSpeeds(b);
            const [f0, c0] = bikeSpeeds(p.bike);
            const diff = (v: number, v0: number) => (Math.abs(v - v0) < 0.05 ? '' : ` (${v > v0 ? '+' : '−'}${kmh(Math.abs(v - v0))})`);
            return h(
              'button',
              { class: `bike-card ${p.bike === b ? 'on' : ''}`, onclick: () => set({ bike: b }) },
              p.bike === b ? h('span', { class: 'kit-on' }, '✓ Choisi') : null,
              h('div', { class: 'kit-name' }, spec.label),
              dots('Aéro', 'speed', aeroScore(spec.cda), aeroScore(cur.cda)),
              dots('Poids', 'scale', weightScore(spec.kg), weightScore(cur.kg)),
              h('div', { class: 'bk-sp' }, `Plat ${kmh(flat)} km/h${diff(flat, f0)} · 7 % ${kmh(climb)} km/h${diff(climb, c0)}`),
            );
          }),
        ),
        h('div', { class: 'hint' }, `Pastilles vertes : mieux que votre vélo actuel, rouges : moins bien. Vitesses à 75 % de votre FTP (${Math.round(p.ftp * 0.75)} W) pour ${p.weightKg} kg. Le vélo change la physique de la sortie, pas encore son dessin.`),
      ),
      section(
        'Couleurs du cadre',
        h('div', { class: 'frames' }, ...FRAMES.map(([f, a, l]) => h('button', { class: `frame-btn ${p.frameColor === f && p.frameAccent === a ? 'on' : ''}`, onclick: () => set({ frameColor: f, frameAccent: a }) }, h('span', { class: 'fr', style: `background:linear-gradient(135deg, ${f} 0 62%, ${a} 62% 100%)` }), h('span', {}, l)))),
        h('div', { class: 'cy-lbl' }, 'Couleurs libres : cadre et rappel'),
        h('div', { class: 'swatches' }, anyColor([], p.frameColor, (v) => set({ frameColor: v })), anyColor([], p.frameAccent, (v) => set({ frameAccent: v }))),
      ),
    ];
  }

  return h(
    'div',
    { class: 'cycliste' },
    h(
      'div',
      { class: 'cy-stage card' },
      canvas,
      h('div', { class: 'cy-label' }, h('div', { class: 'cy-title' }, title), h('div', { class: 'cy-desc' }, desc)),
      h('div', { class: 'hint cy-tip' }, 'Glissez pour tourner. Vos choix s’appliquent au monde 3D.'),
    ),
    h('div', { class: 'cy-side' }, rail, h('div', { class: 'cy-cat' }, ...body)),
  );
}

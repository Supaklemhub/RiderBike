// RiderBike — page « Mon cycliste » : aperçu 3D qui tourne, catalogues (maillot et motif,
// cuissard, casque, lunettes, peau, cheveux, vélo). Idées de présentation tirées des captures
// montrées par l'utilisateur ; rien n'est repris d'une autre appli.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { ride } from '../app/ride';
import { loadAvatarData } from '../scene/avatar';
import { slider } from './slide';
import * as THREE from 'three';
import { GroundedSkybox } from 'three/examples/jsm/objects/GroundedSkybox.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { profile, updateProfile, type HelmetPattern, type JerseyPattern, type Profile } from '../app/profile';
import { FAMILIES, KITS, matchKit, patternMask, wear, type KitFamily } from '../app/kits';
import { sponsorOf } from '../app/sponsors';
import { AEROBAR_KG, brandOf, gravelFrameId, setGravelFrame, FRAME_FAMILIES, MATERIAL_LABEL, type FrameFamily, buildFor as buildBase, CUT_CDA, DRIVES, driveOf, TIRES, tireOf, GEAR, gearDelta, gearOf, equipGear, equipPack, packFor, PACKS, level as riderLevel, type GearSlot, gearCda, gearKg, GLASSES_CDA, equip, FRAMES, frameOf, preview as garagePreview, progress, setAerobars, setGravelRide, setMtbRide, SOCK_CDA, unlocked, unlockLevel, newUnlocks, markNewsSeen, wattGains, WHEELS, wheelOf } from '../app/garage';
import { unlockLabel, xpBar } from './xp';
import { HELMETS as HELMET_MODELS, helmetOf, helmetAllowsGlasses } from '../app/helmets';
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
// Vélo vu de côté, le cycliste debout à côté face à l'objectif (0.8.22 : plus de rotation automatique,
// on tourne au doigt).
let yaw = -1.35;
let dragging = false;
/** Orientation du décor : l'établi derrière le cycliste dans la vue de départ. */
const DECOR_YAW: number = (window as unknown as { rbDecorYaw?: number }).rbDecorYaw ?? 1.6;
/** Hauteur de prise de vue du panorama et rayon du dôme projeté (m). */
const DECOR_H = 1.4;
const DECOR_R = 9;
let decor: GroundedSkybox | null = null;
/** Décor (0.8.25) : studio aux couleurs de l'appli (par défaut) ou atelier (photo). */
type DecorKind = 'studio' | 'atelier';
const DECOR_KEY = 'riderbike.decor';
let decorKind: DecorKind = localStorage.getItem(DECOR_KEY) === 'atelier' ? 'atelier' : 'studio';
let studioFloor: THREE.Mesh | null = null;
let decorLoading = false;
/** Zoom à deux doigts (1 = vue entière, 2,8 = buste et casque). */
const ZOOM_MAX = 2.8;
let zoom = 1;
let zoomGoal = 1;
/** Vrai dans l'onglet Vélo : on zoome sur le vélo plutôt que sur le cycliste. */
let zoomBike = false;
const headAt = new THREE.Vector3();
const aim = new THREE.Vector3();
/** Point visé au zoom maximal : sous les yeux (casque et buste dans le cadre). */
const chestDrop = new THREE.Vector3(0, -0.2, 0);

/** Sol du studio : flaque de lumière chaude qui se fond dans le fond de la page, anneau pêche. */
function studioFloorMesh(): THREE.Mesh {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const c = S / 2;
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(78,54,42,1)');
  grad.addColorStop(0.22, 'rgba(46,33,28,0.96)');
  grad.addColorStop(0.55, 'rgba(22,19,20,0.7)');
  grad.addColorStop(1, 'rgba(14,14,18,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // Anneau du plateau (rayon 1,25 m sur 6 m) : rappel des anneaux de progression de l'interface.
  const ring = (r: number, w: number, a: number) => {
    g.beginPath();
    g.arc(c, c, (r / 6) * c, 0, Math.PI * 2);
    g.lineWidth = w;
    g.strokeStyle = `rgba(255,164,119,${a})`;
    g.stroke();
  };
  ring(1.25, 10, 0.12);
  ring(1.25, 3, 0.55);
  ring(1.36, 2, 0.16);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = -0.001;
  m.renderOrder = -1;
  return m;
}

/** Montre le décor choisi ; la photo de l'atelier n'est chargée qu'au premier choix. */
function applyDecor(): void {
  if (!scene) return;
  if (studioFloor) studioFloor.visible = decorKind === 'studio';
  if (decor) decor.visible = decorKind === 'atelier';
  renderer?.domElement.parentElement?.classList.toggle('studio', decorKind === 'studio');
  if (decorKind === 'atelier' && !decor && !decorLoading) {
    decorLoading = true;
    const sc = scene;
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}decor/atelier.webp`, (t) => {
      decorLoading = false;
      if (scene !== sc) return;
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      // Panorama projeté sur un sol et un dôme : le sol de l'atelier passe sous le vélo.
      decor = new GroundedSkybox(t, DECOR_H, DECOR_R);
      decor.position.y = DECOR_H - 0.002;
      (decor.material as THREE.MeshBasicMaterial).color.setScalar(0.82);
      sc.add(decor);
      applyDecor();
    }, undefined, () => { decorLoading = false; });
  }
}

function setupPreview(canvas: HTMLCanvasElement): void {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  // Sans relecture des messages de compilation : elle bloquait à chaque nouveau casque ou cadre.
  renderer.debug.checkShaderErrors = false;
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
  // Sol au-dessus de la légende posée en bas de l'aperçu.
  camera.position.set(0, 1.05, 4.35);
  camera.lookAt(0, 0.6, 0);
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -1.8;
  sun.shadow.camera.right = sun.shadow.camera.top = 1.8;
  scene.add(sun, new THREE.HemisphereLight(0xd6e6ff, 0x3a3026, 0.9));
  // Socle rond.
  // Ombres seules sur le sol de l'atelier (plan transparent).
  const disc = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.ShadowMaterial({ opacity: 0.38 }));
  disc.rotation.x = -Math.PI / 2;
  disc.receiveShadow = true;
  scene.add(disc, turntable);
  // Contre-jour pêche (couleur d'accent de l'interface) : liseré sur le casque et les épaules.
  const rim = new THREE.DirectionalLight(0xffa477, 1.1);
  rim.position.set(-3, 2.5, -4);
  scene.add(rim);
  studioFloor = studioFloorMesh();
  scene.add(studioFloor);
  applyDecor();
  // Faire tourner au doigt.
  // Un doigt : tourner ; deux doigts : zoomer (0.8.25) ; molette sur ordinateur ; double toucher : vue entière.
  let lastX = 0;
  const pts = new Map<number, { x: number; y: number }>();
  let pinch0 = 0;
  let zoom0 = 1;
  const spread = () => {
    const [a, b] = [...pts.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  let lastTap = 0;
  canvas.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (pts.size === 2) {
      dragging = false;
      pinch0 = spread();
      zoom0 = zoomGoal;
    } else if (pts.size === 1) {
      dragging = true;
      lastX = e.clientX;
      if (e.timeStamp - lastTap < 300) zoomGoal = 1;
      lastTap = e.timeStamp;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2 && pinch0 > 0) zoomGoal = Math.min(ZOOM_MAX, Math.max(1, (zoom0 * spread()) / pinch0));
    else if (dragging) {
      yaw += (e.clientX - lastX) * 0.01;
      lastX = e.clientX;
    }
  });
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    pinch0 = 0;
    dragging = false;
    // Le doigt qui reste reprend la rotation sans saut.
    const rest = [...pts.values()][0];
    if (rest) { dragging = true; lastX = rest.x; }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomGoal = Math.min(ZOOM_MAX, Math.max(1, zoomGoal * Math.exp(-e.deltaY * 0.0015)));
  }, { passive: false });
}

/** 0.24.3 : cyclistes déjà construits (essais), gardés tant qu'on reste sur la page. */
const riders = new Map<string, Rider>();
const RIDERS_MAX = 24;
let warmTimer = 0;
let warmQueue: Partial<typeof garagePreview>[] = [];
const riding = () => !!(window as unknown as { rbRiding?: boolean }).rbRiding; // essais : ?debug, rbRiding = sur le vélo
const riderKey = () => JSON.stringify([profile, progress(), garagePreview, riding()]);

function makeRider(): Rider {
  const r = new Rider(undefined, undefined, true);
  r.beside = !riding();
  // Centré sur le socle (milieu du vélo au centre du plateau tournant).
  const box = new THREE.Box3().setFromObject(r.group);
  const c = box.getCenter(new THREE.Vector3());
  // Pneu (rayon 0,346 m) posé sur le socle, pas dedans.
  r.group.position.set(-c.x, 0.004, -c.z);
  r.group.traverse((o) => { o.castShadow = true; });
  return r;
}

function dropRider(r: Rider): void {
  // Géométries et textures libérées (les textures s'accumulaient à chaque essai).
  r.group.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const mat of m.material ? [m.material].flat() : []) (mat as THREE.MeshStandardMaterial).map?.dispose();
  });
}

function keep(key: string, r: Rider): void {
  riders.delete(key);
  riders.set(key, r);
  for (const [k, old] of riders) {
    if (riders.size <= RIDERS_MAX) break;
    if (old === rider) continue;
    riders.delete(k);
    dropRider(old);
  }
}

/** Reconstruit le cycliste avec l'apparence du profil. */
function rebuild(): void {
  if (!scene) return;
  if (rider) turntable.remove(rider.group);
  const key = riderKey();
  rider = riders.get(key) ?? makeRider();
  keep(key, rider);
  turntable.add(rider.group);
}

/** Prépare un par un, sans bloquer la page, les essais de la catégorie ouverte. */
async function warm(): Promise<void> {
  if (!renderer || !scene || !camera) return;
  if (!dragging && rider?.realistic) {
    const next = warmQueue.shift();
    if (!next) return;
    // Les réglages d'essai sont remis aussitôt : le corps est posé juste après la construction, sans
    // qu'un toucher puisse s'intercaler.
    const saved = { ...garagePreview };
    Object.assign(garagePreview, next);
    try {
      const key = riderKey();
      if (!riders.has(key)) {
        const r = makeRider();
        await loadAvatarData();
        if (renderer && scene && camera) {
          renderer.compile(r.group, camera, scene);
          keep(key, r);
        }
      }
    } finally {
      Object.assign(garagePreview, saved);
    }
  }
  warmTimer = window.setTimeout(() => void warm(), 250);
}

function planWarm(): void {
  clearTimeout(warmTimer);
  const base = { wheels: null, frame: null, aerobars: null, helmet: null, tires: null };
  const list =
    cat === 'casque' ? HELMET_MODELS.map((m) => ({ ...base, helmet: m.id }))
    : cat === 'velo' && bikePart === 'frame' ? FRAMES.filter((x) => frameFam === 'toutes' || x.family === frameFam).map((x) => ({ ...base, frame: x.id }))
    : cat === 'velo' && bikePart === 'wheels' ? WHEELS.map((x) => ({ ...base, wheels: x.id }))
    : [];
  warmQueue = list.slice(0, RIDERS_MAX - 4);
  if (warmQueue.length) warmTimer = window.setTimeout(() => void warm(), 600);
}

/** Largeur (px) cachée à droite par le panneau, et dernière valeur appliquée à la caméra. */
let panelShift = 0;
let shiftDone = -1;
let lastFit = 0;
let stageHeight = '';

/**
 * Écran large (0.8.24) : l'aperçu prend toute la hauteur restante de la fenêtre, le panneau
 * des choix est posé dessus à droite. Écran étroit : aperçu puis panneau l'un sous l'autre.
 */
function fitStage(canvas: HTMLCanvasElement): void {
  const stage = canvas.parentElement;
  if (!stage) return;
  const wide = !matchMedia('(max-width: 760px)').matches;
  if (wide) {
    const top = stage.getBoundingClientRect().top + scrollY;
    // Téléphone en paysage : trop peu de place sous les onglets → l'aperçu prend toute la hauteur
    // de la fenêtre (on fait défiler la page d'un geste pour l'avoir en entier).
    let hh = Math.round(innerHeight - top - 12);
    if (hh < 320) hh = Math.max(260, innerHeight - 16);
    if (stage.style.height !== `${hh}px`) stage.style.height = `${hh}px`;
    stageHeight = stage.style.height;
    const side = stage.querySelector<HTMLElement>('.cy-side');
    panelShift = side ? side.offsetWidth + 12 : 0;
    const cx = `${Math.round((50 * (stage.clientWidth - panelShift)) / Math.max(1, stage.clientWidth))}%`;
    if (stage.style.getPropertyValue('--cx') !== cx) stage.style.setProperty('--cx', cx);
  } else {
    if (stage.style.height) stage.style.height = '';
    stage.style.removeProperty('--cx');
    panelShift = 0;
  }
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
    if (now - lastFit > 400) { lastFit = now; fitStage(canvas); }
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    if (w && hgt && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(hgt * renderer.getPixelRatio()))) {
      renderer.setSize(w, hgt, false);
      camera.aspect = w / hgt;
      shiftDone = -1;
    }
    // Panneau par-dessus l'aperçu (écran large) : le vélo est centré dans la partie visible.
    if (shiftDone !== panelShift && w && hgt) {
      shiftDone = panelShift;
      if (panelShift > 0) camera.setViewOffset(w, hgt, panelShift / 2, 0, w, hgt);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
    }
    zoom += (zoomGoal - zoom) * Math.min(1, dt * 10);
    // Zoom : la caméra avance vers le buste du cycliste (suivi de sa tête quand on tourne le plateau).
    const k = (zoom - 1) / (ZOOM_MAX - 1);
    // Onglet Vélo : le zoom vise le cadre (milieu du vélo), sinon le buste du cycliste.
    if (zoomBike) headAt.set(0, 0.62, 0);
    else if (rider && k > 0.001) rider.eyeWorld(headAt).add(chestDrop);
    else headAt.set(0, 0.6, 0);
    aim.set(0, 0.6, 0).lerp(headAt, Math.min(1, k * 1.15));
    camera.position.set(aim.x, aim.y + 0.45 * (1 - k) + 0.04 * k, aim.z + 4.35 / zoom);
    camera.lookAt(aim);
    turntable.rotation.y = yaw;
    if (decor) decor.rotation.y = yaw + DECOR_YAW;
    rider?.update(dt, 70, (window as unknown as { rbRiding?: boolean }).rbRiding ? 35 : 0);
    renderer.render(scene, camera);
    // Indicateur « Préparation du cycliste » tant que le corps n'est pas en place (0.13.5).
    const ready = !!rider?.realistic;
    if (ready !== shownReady) {
      shownReady = ready;
      canvas.parentElement?.querySelector('.cy-wait')?.classList.toggle('on', !ready);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

let shownReady = false;

function stopPreview(): void {
  cancelAnimationFrame(raf);
  clearTimeout(warmTimer);
  riders.forEach(dropRider);
  riders.clear();
  renderer?.dispose();
  renderer = null;
  scene = null;
  camera = null;
  rider = null;
  shownReady = false;
  decor = null;
  studioFloor = null;
  decorLoading = false;
  shiftDone = -1;
  turntable = new THREE.Group();
}

// ------------------------------------------------------------------ catalogues

const JERSEYS = ['#1d4fa3', '#0f2a52', '#b3121b', '#e84a2a', '#ffa477', '#f3d37a', '#1f8a4c', '#9fdcb0', '#6a3fb5', '#f2a3b3', '#f2f2f2', '#16171b'];
const ACCENTS = ['#f2f2f2', '#16171b', '#f3d37a', '#ffa477', '#b3121b', '#1d4fa3', '#9fdcb0', '#f2a3b3'];
const GLOVES = ['#141414', '#f2f2f2', '#1d4fa3', '#b3121b', '#ffa477', '#f3d37a', '#9fdcb0'];
const SOCKS = ['#f2f2f2', '#141414', '#1d4fa3', '#b3121b', '#ffa477', '#f3d37a', '#9fdcb0', '#f2a3b3'];
const SHOES: [string, string, string][] = [['#f4f4f2', '#2a2f36', 'Blanc'], ['#16171b', '#f4f4f2', 'Noir'], ['#f4f4f2', '#d33a26', 'Blanc rouge'], ['#1d3f8f', '#f4f4f2', 'Bleu'], ['#ffa477', '#16171b', 'Pêche'], ['#9fdcb0', '#16171b', 'Menthe']];
const SADDLES: [string, string][] = [['#1c1d20', 'Noire'], ['#f2f2f2', 'Blanche'], ['#8a5a32', 'Cuir miel'], ['#4a2e1c', 'Cuir foncé'], ['#b3121b', 'Rouge'], ['#1d4fa3', 'Bleue'], ['#f3d37a', 'Beurre'], ['#9fdcb0', 'Menthe']];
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
const HELMET_PATTERNS: [HelmetPattern, string][] = [['uni', 'Uni'], ['bord', 'Bord'], ['dessus', 'Dessus'], ['arriere', 'Arrière'], ['flancs', 'Flancs']];
const HELMETS2 = ['#16171b', '#f2f2f2', '#ffa477', '#f3d37a', '#b3121b', '#1d4fa3', '#9fdcb0', '#f2a3b3'];
const HELMETS = ['#f2f2f2', '#16171b', '#b3121b', '#1d4fa3', '#f3d37a', '#ffa477', '#9fdcb0'];
const FRAMES_C: [string, string, string][] = [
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
/** Défilement du panneau, rétabli après chaque rendu de la page (un choix redessine tout). */
let sideScroll = 0;
let family: KitFamily | 'toutes' = 'toutes';

/** Note de 1 à 10 en pastilles (aéro, poids) : vert = mieux que le vélo monté, rouge = moins bien. */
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

const aeroScore = (cda: number) => 1 + ((0.335 - cda) / (0.335 - 0.24)) * 9;
const weightScore = (kg: number) => 1 + ((9.4 - kg) / (9.4 - 6.7)) * 9;
const CUTS = [['club', 'Club'], ['course', 'Course'], ['aero', 'Aéro'], ['combi', 'Combinaison']] as const;
const watts = (w: number) => (Math.abs(w) < 0.5 ? '=' : `${w > 0 ? '−' : '+'}${Math.abs(w).toFixed(0)} W`);

/** Pastille « Niveau N » sur un élément verrouillé. */
function lockTag(lv: number): HTMLElement {
  return h('span', { class: 'lock-tag' }, ico('lock', 12), `Niveau ${lv}`);
}

/** Élément verrouillé (niveau insuffisant) : rend le niveau requis, sinon 0. */
function lockedLv(key: string): number {
  return unlocked(key) ? 0 : unlockLevel(key);
}

type Part = 'frame' | 'wheels' | 'tires' | 'drive' | 'equip' | 'packs' | 'acc' | 'helmet';
/** Glissades (0.8.34) : entre les catégories, et entre Cadres / Roues / Accessoires. */
const catSlide = slider();
const PARTS: Part[] = ['frame', 'wheels', 'tires', 'drive', 'equip', 'packs', 'acc', 'helmet'];
const partSlide = (p: Part) => catSlide.arm(PARTS.indexOf(bikePart), PARTS.indexOf(p));
let bikePart: Part = 'frame';
let frameFam: FrameFamily | 'toutes' = 'toutes';
/** Élément du garage montré sur l'aperçu (essai), sinon celui qui est monté. */
let focus: { part: Part; id: string } | null = null;

export function cyclisteView(ctx: CyclisteCtx): HTMLElement {
  const set = (c: Partial<Profile>) => {
    updateProfile(c);
    rebuild();
    ctx.render(true);
  };
  // Hors sortie, l'aperçu montre votre vélo et non celui du dernier parcours gravel ou VTT.
  if (!ride.active) { setGravelRide(false); setMtbRide(false); }
  // Essai de roues, de cadre ou de prolongateurs sur l'aperçu : seulement dans la catégorie Vélo.
  // Fixé avant de construire l'aperçu (0.13.5) : sinon, en revenant sur la page, le cycliste était
  // construit avec l'ancien essai puis reconstruit aussitôt (chargé deux fois).
  const wantWheels = cat === 'velo' && focus?.part === 'wheels' ? focus.id : null;
  const wantFrame = cat === 'velo' && focus?.part === 'frame' ? focus.id : null;
  const wantBars = cat === 'velo' && focus?.part === 'acc' ? true : null;
  // Casque essayé (0.8.55) : une fiche touchée, même verrouillée, se voit sur l'aperçu.
  const wantHelmet = cat === 'casque' && focus?.part === 'helmet' ? focus.id : null;
  const tried = garagePreview.wheels !== wantWheels || garagePreview.frame !== wantFrame || garagePreview.aerobars !== wantBars || garagePreview.helmet !== wantHelmet;
  garagePreview.wheels = wantWheels;
  garagePreview.frame = wantFrame;
  garagePreview.aerobars = wantBars;
  garagePreview.helmet = wantHelmet;
  // Aperçu : un seul rendu WebGL, gardé d'un affichage à l'autre de la page.
  let canvas = renderer?.domElement as HTMLCanvasElement | undefined;
  if (!canvas || !renderer) {
    canvas = h('canvas', { class: 'cy-canvas' }) as HTMLCanvasElement;
    setupPreview(canvas);
    rebuild();
    loop(canvas);
  } else if (tried) rebuild();
  zoomBike = cat === 'velo';
  const p = profile;
  const pg = progress();
  // Vélo complet avec les pneus et la transmission montés, sauf essai (0.18.4).
  const buildFor = (f: string, w: string, bars: boolean | undefined, tucked: boolean, g: number, k: number, ti = pg.tires, dr = pg.drive) => buildBase(f, w, bars, tucked, g, k, ti, dr);
  const worn = matchKit(p);
  // Comparaisons à 35 km/h sur le plat : couché sur les prolongateurs s'il y en a (0.8.31).
  const gd = gearDelta(pg.gear);
  const gear = gearCda(p) + gd.cda;
  const gk = gearKg(p) + gd.kg;
  const cur = buildFor(pg.frame, pg.wheels, pg.aerobars, true, gear, gk);

  // Écart d'un autre casque par rapport au sien (CdA et masse ; couché si prolongateurs).
  const helmetGains = (id: string) => {
    const now = helmetOf(p.helmet);
    const m = helmetOf(id);
    return wattGains({ ...cur, cda: cur.cda - now.cda + m.cda, kg: cur.kg - now.kg + m.kg }, cur, p.weightKg);
  };
  // Fiche de ce qui est montré (nom et description sur l'aperçu).
  let title: string;
  let desc: string;
  if (cat === 'velo' && (focus?.part ?? bikePart) === 'acc') {
    title = 'Prolongateurs aéro';
    desc = frameOf(pg.frame).shape.tt
      ? `Intégrés au cadre ${frameOf(pg.frame).name} : rien à ajouter.`
      : `Se fixent sur le cintre de n’importe quel cadre (${(AEROBAR_KG * 1000).toFixed(0)} g). Sur le plat, au-delà de 24 km/h et hors des roues, vous vous couchez dessus : ${watts(wattGains(buildFor(pg.frame, pg.wheels, true, true, gear, gk), buildFor(pg.frame, pg.wheels, false, false, gear, gk), p.weightKg).flat)} à 35 km/h. Vous vous relevez dans les côtes et dans le peloton.`;
  } else if (cat === 'velo' && (focus?.part ?? bikePart) === 'equip') {
    title = 'Équipement';
    desc = 'Chaussures, gants, selle et cintre : chaque pièce change le poids ou l’aérodynamisme, donc la vitesse et la résistance du home trainer.';
  } else if (cat === 'velo' && (focus?.part ?? bikePart) === 'packs') {
    title = 'Packs';
    desc = 'Un vélo complet monté d’un coup, selon le terrain. Seules les pièces de votre niveau sont montées ; les autres restent en place.';
  } else if (cat === 'velo' && ((focus?.part ?? bikePart) === 'tires' || (focus?.part ?? bikePart) === 'drive')) {
    const part = (focus?.part ?? bikePart) as 'tires' | 'drive';
    const it = part === 'tires' ? tireOf(focus?.id ?? pg.tires) : driveOf(focus?.id ?? pg.drive);
    const next = part === 'tires' ? buildFor(pg.frame, pg.wheels, pg.aerobars, true, gear, gk, it.id) : buildFor(pg.frame, pg.wheels, pg.aerobars, true, gear, gk, pg.tires, it.id);
    const g = wattGains(next, cur, p.weightKg);
    title = `${part === 'tires' ? 'Pneus' : 'Transmission'} ${sponsorOf(it.brand).name} ${it.name}`;
    const same = (part === 'tires' ? tireOf(pg.tires).id : driveOf(pg.drive).id) === it.id;
    desc = `${it.desc} ${same ? 'Monté sur votre vélo.' : `Par rapport à votre vélo : ${watts(g.flat)} à 35 km/h sur le plat, ${watts(g.climb)} dans un col à 7 %.`}`;
  } else if (cat === 'velo') {
    const part = (focus?.part ?? bikePart) as 'frame' | 'wheels';
    const id = focus?.id ?? (part === 'frame' ? pg.frame : pg.wheels);
    const it = part === 'frame' ? frameOf(id) : wheelOf(id);
    const next = part === 'frame' ? buildFor(id, pg.wheels, pg.aerobars, true, gear, gk) : buildFor(pg.frame, id, pg.aerobars, true, gear, gk);
    const g = wattGains(next, cur, p.weightKg);
    title = part === 'frame' ? `${brandOf(frameOf(id).brand).name} ${it.name}` : `Roues ${it.name}`;
    const same = (part === 'frame' ? pg.frame : pg.wheels) === id;
    desc = `${it.desc} ${same ? 'Monté sur votre vélo.' : `Par rapport à votre vélo : ${watts(g.flat)} à 35 km/h sur le plat, ${watts(g.climb)} à 14 km/h dans un col à 7 %.`}`;
  } else if (cat === 'casque') {
    const m = helmetOf(focus?.part === 'helmet' ? focus.id : p.helmet);
    const g = helmetGains(m.id);
    title = m.id === 'aucun' ? m.name : `Casque ${m.name}`;
    desc = `${m.desc} ${m.id === p.helmet ? 'C’est le vôtre.' : `Par rapport au vôtre : ${watts(g.flat)} à 35 km/h sur le plat, ${watts(g.climb)} dans un col à 7 %.`}`;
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
      h('button', { class: `cy-tab ${cat === id ? 'on' : ''}`, onclick: () => { catSlide.arm(CATS.findIndex(([c]) => c === cat), CATS.findIndex(([c]) => c === id)); cat = id; focus = null; sideScroll = 0; ctx.render(true); } }, ico(icon, 22), h('span', {}, label)),
    ),
  );

  // Pneus et transmissions (0.18.4) : résistance au roulement et rendement, marques fictives.
  const partCards = (part: 'tires' | 'drive'): HTMLElement => {
    const list: { id: string; name: string; brand: string; level: number; kg: number }[] = part === 'tires' ? TIRES : DRIVES;
    const mountedId = part === 'tires' ? tireOf(pg.tires).id : driveOf(pg.drive).id;
    return h(
      'div',
      { class: 'bikes' },
      ...list.map((it) => {
        const lock = lockedLv(`${part === 'tires' ? 'pneus' : 'transmission'}:${it.id}`);
        const mounted = mountedId === it.id;
        const next = part === 'tires' ? buildFor(pg.frame, pg.wheels, pg.aerobars, true, gear, gk, it.id) : buildFor(pg.frame, pg.wheels, pg.aerobars, true, gear, gk, pg.tires, it.id);
        const g = wattGains(next, cur, p.weightKg);
        const sp = sponsorOf(it.brand);
        const spec = part === 'tires'
          ? (() => { const t = tireOf(it.id); return `Roulement ${Math.round((t.crr - 1) * 100) > 0 ? '+' : ''}${Math.round((t.crr - 1) * 100)} % · pavés ${Math.round((t.rough - 1) * 100) > 0 ? '+' : ''}${Math.round((t.rough - 1) * 100)} %`; })()
          : `Rendement ${(driveOf(it.id).eff * 100).toFixed(1).replace('.', ',')} %`;
        return h(
          'div',
          { class: `bike-card ${mounted ? 'on' : ''} ${lock ? 'locked' : ''} ${focus?.id === it.id ? 'seen' : ''}`, role: 'button', onclick: () => { focus = { part, id: it.id }; ctx.render(true); } },
          mounted ? h('span', { class: 'kit-on' }, '✓ Monté') : lock ? lockTag(lock) : null,
          h('span', { class: 'brand-tag', style: `background:${sp.bg};color:${sp.fg}` }, sp.name),
          h('div', { class: 'kit-name' }, it.name),
          h('div', { class: 'bk-sp' }, spec),
          h('div', { class: 'bk-sp' }, mounted ? `${next.kg.toFixed(2).replace('.', ',')} kg` : `Plat 35 km/h : ${watts(g.flat)} · Col 7 % : ${watts(g.climb)}`),
          !mounted && !lock ? h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); equip(part, it.id); focus = null; rebuild(); ctx.render(true); } }, 'Monter') : null,
        );
      }),
    );
  };

  // Équipement (0.18.5) : chaussures, gants, selle, cintre ; écart de masse et de CdA de chaque pièce.
  const SLOT_LABEL: Record<GearSlot, string> = { shoes: 'Chaussures', gloves: 'Gants', saddle: 'Selles', bars: 'Cintres' };
  const gearCards = (): HTMLElement => h(
    'div',
    {},
    ...(Object.keys(GEAR) as GearSlot[]).map((slot) => {
      const mountedId = gearOf(slot, pg.gear?.[slot]).id;
      const now = gearOf(slot, mountedId);
      return section(
        SLOT_LABEL[slot],
        h(
          'div',
          { class: 'bikes' },
          ...GEAR[slot].map((it) => {
            const lock = lockedLv(`${slot}:${it.id}`);
            const mounted = mountedId === it.id;
            const next = { ...cur, kg: cur.kg - now.kg + it.kg, cda: cur.cda - now.cda + it.cda };
            const g = wattGains(next, cur, p.weightKg);
            const sp = brandOf(it.brand);
            const spec = `${it.kg === 0 ? 'poids d’origine' : `${it.kg > 0 ? '+' : '−'}${Math.round(Math.abs(it.kg) * 1000)} g`}${it.cda ? ` · CdA ${it.cda > 0 ? '+' : '−'}${Math.abs(it.cda).toFixed(4).replace('.', ',')}` : ''}`;
            return h(
              'div',
              { class: `bike-card ${mounted ? 'on' : ''} ${lock ? 'locked' : ''}`, title: it.desc },
              mounted ? h('span', { class: 'kit-on' }, '✓ Monté') : lock ? lockTag(lock) : null,
              h('span', { class: 'brand-tag', style: `background:${sp.bg};color:${sp.fg}` }, sp.name),
              h('div', { class: 'kit-name' }, it.name),
              h('div', { class: 'bk-sp' }, spec),
              h('div', { class: 'bk-sp' }, mounted ? it.desc : `Plat 35 km/h : ${watts(g.flat)} · Col 7 % : ${watts(g.climb)}`),
              !mounted && !lock ? h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); equipGear(slot, it.id); if (slot === 'gloves') set({ gloveStyle: it.style === 'longs' ? 'longs' : 'mitaines' }); else { rebuild(); ctx.render(true); } } }, 'Monter') : null,
            );
          }),
        ),
      );
    }),
  );

  // Packs (0.18.5) : gain du vélo complet par rapport au vélo actuel.
  const packCards = (): HTMLElement => h(
    'div',
    { class: 'bikes' },
    ...PACKS.map((pk) => {
      const lock = lockedLv(`pack:${pk.id}`);
      const np = packFor(pg, pk, riderLevel());
      const d2 = gearDelta(np.gear);
      const next = buildBase(np.frame, np.wheels, np.aerobars, true, gearCda(p) + d2.cda, gearKg(p) + d2.kg, np.tires, np.drive);
      const g = wattGains(next, cur, p.weightKg);
      const sameGear = (Object.keys(GEAR) as GearSlot[]).every((sl) => gearOf(sl, np.gear?.[sl]).id === gearOf(sl, pg.gear?.[sl]).id);
      const same = sameGear && np.frame === pg.frame && np.wheels === pg.wheels && tireOf(np.tires).id === tireOf(pg.tires).id && driveOf(np.drive).id === driveOf(pg.drive).id && !!np.aerobars === !!pg.aerobars;
      return h(
        'div',
        { class: `bike-card ${same ? 'on' : ''} ${lock ? 'locked' : ''}` },
        same ? h('span', { class: 'kit-on' }, '✓ Monté') : lock ? lockTag(lock) : null,
        h('div', { class: 'kit-name' }, pk.name),
        h('div', { class: 'bk-sp' }, pk.desc),
        h('div', { class: 'bk-sp' }, `${next.kg.toFixed(2).replace('.', ',')} kg · CdA ${next.cda.toFixed(3).replace('.', ',')}`),
        same ? null : h('div', { class: 'bk-sp' }, `Plat 35 km/h : ${watts(g.flat)} · Col 7 % : ${watts(g.climb)}`),
        !same && !lock ? h('button', { class: 'btn small', onclick: () => { equipPack(pk); rebuild(); ctx.render(true); } }, 'Tout monter') : null,
      );
    }),
  );

  // Prolongateurs aéro (0.8.31) : accessoire du vélo, à monter sur n'importe quel cadre.
  const aerobarCard = (): HTMLElement => {
    const lock = lockedLv('accessoire:prolongateurs');
    const integrated = frameOf(pg.frame).shape.tt;
    const mounted = integrated || !!pg.aerobars;
    const off = buildFor(pg.frame, pg.wheels, false, false, gear, gk);
    const on = buildFor(pg.frame, pg.wheels, true, true, gear, gk);
    const g = wattGains(on, off, p.weightKg);
    return h(
      'div',
      { class: 'bikes' },
      h(
        'div',
        { class: `bike-card ${mounted ? 'on' : ''} ${lock ? 'locked' : ''} seen`, role: 'button', onclick: () => { focus = { part: 'acc', id: 'prolongateurs' }; ctx.render(true); } },
        mounted ? h('span', { class: 'kit-on' }, integrated ? '✓ Intégrés' : '✓ Montés') : lock ? lockTag(lock) : null,
        h('div', { class: 'kit-name' }, 'Prolongateurs aéro'),
        dots('Aéro', 'speed', aeroScore(on.cda), aeroScore(cur.cda)),
        dots('Poids', 'scale', weightScore(on.kg), weightScore(cur.kg)),
        h('div', { class: 'bk-sp' }, integrated ? 'Intégrés au cadre Chrono' : `Couché, plat 35 km/h : ${watts(g.flat)} · +${(AEROBAR_KG * 1000).toFixed(0)} g`),
        !integrated && !lock
          ? h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); setAerobars(!pg.aerobars); rebuild(); ctx.render(true); } }, pg.aerobars ? 'Retirer' : 'Monter')
          : null,
      ),
    );
  };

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
          const lock = lockedLv(`kit:${kit.id}`);
          return h(
            'div',
            { class: `kit ${on ? 'on' : ''} ${lock ? 'locked' : ''}`, role: 'button', onclick: () => { if (!lock) set(wear(kit, way)); } },
            on ? h('span', { class: 'kit-on' }, '✓ Choisie') : lock ? lockTag(lock) : null,
            patternIcon(kit.pattern, w.c1, w.c2, 120),
            h('div', { class: 'kit-name' }, kit.name),
            h(
              'div',
              { class: 'kit-ways' },
              ...kit.ways.map((cw, i) =>
                h('button', {
                  class: `kit-way ${on && i === way ? 'on' : ''}`,
                  title: cw.name,
                  disabled: !!lock,
                  'aria-label': `${kit.name} ${cw.name}`,
                  style: `background:linear-gradient(135deg, ${cw.c1} 0 55%, ${cw.c2} 55% 100%)`,
                  onclick: (e: Event) => { e.stopPropagation(); if (!lock) set(wear(kit, i)); },
                }),
              ),
            ),
          );
        }),
      ),
      h('div', { class: 'hint' }, 'Touchez une pastille pour changer de coloris. Les tenues grisées se débloquent en montant de niveau.'),
      section(
        'Coupe',
        h('div', { class: 'row' }, ...CUTS.map(([v, l]) => {
          const lock = lockedLv(`coupe:${v}`);
          return h('button', { class: `chip ${p.kitCut === v ? 'on' : ''} ${lock ? 'locked' : ''}`, disabled: !!lock, onclick: () => set({ kitCut: v }) }, lock ? ico('lock', 12) : null, l, lock ? h('small', {}, ` niv. ${lock}`) : null);
        })),
        h('div', { class: 'hint' }, (() => {
          const g = (k: string) => wattGains({ ...cur, cda: cur.cda - (CUT_CDA[p.kitCut] ?? 0) + (CUT_CDA[k] ?? 0) }, cur, p.weightKg).flat;
          return `La coupe compte dans l’aérodynamisme, quel que soit le motif. À 35 km/h sur le plat, par rapport à la vôtre : ${CUTS.map(([v, l]) => `${l.toLowerCase()} ${watts(g(v))}`).join(', ')}.`;
        })()),
      ),
    ];
  } else if (cat === 'maillot') {
    body = [
      section(
        'Maillot',
        h(
          'div',
          { class: 'patterns' },
          ...PATTERNS.map(([id, label]) => {
            const lock = lockedLv(`motif:${id}`);
            return h('button', { class: `pat ${p.jerseyPattern === id ? 'on' : ''} ${lock ? 'locked' : ''}`, disabled: !!lock, onclick: () => set({ jerseyPattern: id }) }, patternIcon(id, p.jerseyColor, p.jerseyColor2), h('span', {}, label), lock ? lockTag(lock) : null);
          }),
        ),
        h('div', { class: 'cy-lbl' }, 'Couleur principale'),
        swatches(JERSEYS, p.jerseyColor, (v) => set({ jerseyColor: v })),
        p.jerseyPattern !== 'uni' ? h('div', { class: 'cy-lbl' }, 'Couleur du motif') : null,
        p.jerseyPattern !== 'uni' ? swatches(ACCENTS, p.jerseyColor2, (v) => set({ jerseyColor2: v })) : null,
      ),
      section(
        'Cuissard',
        h('div', { class: 'row' }, ...BIBS.map(([v, l]) => h('button', { class: `chip ${p.bibColor === v ? 'on' : ''}`, onclick: () => set({ bibColor: v }) }, h('i', { class: 'dot-c', style: `background:${v}` }), l)), anyColor(BIBS.map(([v]) => v), p.bibColor, (v) => set({ bibColor: v }))),
      ),
      // Accessoires (0.8.31) : gants, chaussettes, chaussures.
      section(
        'Accessoires',
        h('div', { class: 'cy-lbl' }, 'Gants'),
        h('div', { class: 'row' }, ...([['mitaines', 'Mitaines'], ['longs', 'Doigts longs']] as const).map(([v, l]) => h('button', { class: `chip ${p.gloveStyle === v ? 'on' : ''}`, onclick: () => set({ gloveStyle: v }) }, l))),
        swatches(GLOVES, p.gloveColor, (v) => set({ gloveColor: v })),
        h('div', { class: 'cy-lbl' }, 'Rappel sur le dos de la main'),
        h('div', { class: 'swatches' }, h('button', { class: `chip ${p.gloveAccent ? '' : 'on'}`, onclick: () => set({ gloveAccent: undefined }) }, 'Sans'), ...GLOVES.map((v) => h('button', { class: `swatch-btn ${p.gloveAccent === v ? 'on' : ''}`, style: `background:${v}`, onclick: () => set({ gloveAccent: v }) })), anyColor(GLOVES, p.gloveAccent ?? '', (v) => set({ gloveAccent: v }))),
        h('div', { class: 'cy-lbl' }, 'Selle'),
        h('div', { class: 'swatches' }, ...SADDLES.map(([v, l]) => h('button', { class: `swatch-btn ${(p.saddleColor ?? '#1c1d20') === v ? 'on' : ''}`, title: l, style: `background:${v}`, onclick: () => set({ saddleColor: v === '#1c1d20' ? undefined : v }) })), anyColor(SADDLES.map(([v]) => v), p.saddleColor ?? '#1c1d20', (v) => set({ saddleColor: v }))),
        h('div', { class: 'cy-lbl' }, 'Chaussettes'),
        h('div', { class: 'row' }, ...([['courtes', 'Courtes'], ['moyennes', 'Moyennes'], ['hautes', 'Hautes']] as const).map(([v, l]) => h('button', { class: `chip ${p.sockHeight === v ? 'on' : ''}`, onclick: () => set({ sockHeight: v }) }, l))),
        swatches(SOCKS, p.sockColor, (v) => set({ sockColor: v })),
        h('div', { class: 'hint' }, (() => {
          const g = (k: string) => wattGains({ ...cur, cda: cur.cda - (SOCK_CDA[p.sockHeight] ?? 0) + (SOCK_CDA[k] ?? 0) }, cur, p.weightKg).flat;
          return `Petit effet aéro : à 35 km/h, par rapport aux vôtres : courtes ${watts(g('courtes'))}, moyennes ${watts(g('moyennes'))}, hautes ${watts(g('hautes'))}.`;
        })()),
        h('div', { class: 'cy-lbl' }, 'Chaussures'),
        h(
          'div',
          { class: 'frames' },
          ...SHOES.map(([c, a, l]) => h('button', { class: `frame-btn ${p.shoeColor === c && p.shoeAccent === a ? 'on' : ''}`, onclick: () => set({ shoeColor: c, shoeAccent: a }) }, h('span', { class: 'fr', style: `background:linear-gradient(135deg, ${c} 0 62%, ${a} 62% 100%)` }), h('span', {}, l))),
        ),
        h('div', { class: 'cy-lbl' }, 'Couleurs libres : chaussure et rappel'),
        h('div', { class: 'swatches' }, anyColor([], p.shoeColor, (v) => set({ shoeColor: v })), anyColor([], p.shoeAccent, (v) => set({ shoeAccent: v }))),
      ),
    ];
  } else if (cat === 'casque') {
    const chipL = (on: boolean, key: string, label: string, act: () => void) => {
      const lock = lockedLv(key);
      return h('button', { class: `chip ${on ? 'on' : ''} ${lock ? 'locked' : ''}`, disabled: !!lock, onclick: act }, lock ? ico('lock', 12) : null, label, lock ? h('small', {}, ` niv. ${lock}`) : null);
    };
    body = [
      section(
        'Casque',
        h(
          'div',
          { class: 'bikes' },
          ...HELMET_MODELS.map((m) => {
            const lock = lockedLv(`casque:${m.id}`);
            const worn = p.helmet === m.id;
            const g = helmetGains(m.id);
            const next = { ...cur, cda: cur.cda - helmetOf(p.helmet).cda + m.cda, kg: cur.kg - helmetOf(p.helmet).kg + m.kg };
            return h(
              'div',
              { class: `bike-card ${worn ? 'on' : ''} ${lock ? 'locked' : ''} ${focus?.part === 'helmet' && focus.id === m.id ? 'seen' : ''}`, role: 'button', onclick: () => { focus = { part: 'helmet', id: m.id }; ctx.render(true); } },
              worn ? h('span', { class: 'kit-on' }, '✓ Porté') : lock ? lockTag(lock) : null,
              h('div', { class: 'kit-name' }, m.name),
              dots('Aéro', 'speed', aeroScore(next.cda), aeroScore(cur.cda)),
              dots('Poids', 'scale', weightScore(next.kg), weightScore(cur.kg)),
              h('div', { class: 'bk-sp' }, worn ? 'Votre casque' : `Plat 35 km/h : ${watts(g.flat)} · Col 7 % : ${watts(g.climb)}`),
              !worn && !lock ? h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); focus = null; set({ helmet: m.id }); } }, 'Porter') : null,
            );
          }),
        ),
        h('div', { class: 'hint' }, `Le casque compte dans l’aérodynamisme et un peu dans le poids. « −5 W » = 5 watts de moins pour la même vitesse. Touchez une fiche pour l’essayer sur l’aperçu.${helmetAllowsGlasses(p.helmet) ? '' : ' Sous la visière, pas de lunettes.'}`),
        p.helmet !== 'aucun' ? h('div', { class: 'cy-lbl' }, 'Décor') : null,
        p.helmet !== 'aucun' ? h('div', { class: 'row' }, ...HELMET_PATTERNS.map(([v, l]) => h('button', { class: `chip ${p.helmetPattern === v ? 'on' : ''}`, onclick: () => set({ helmetPattern: v }) }, l))) : null,
        p.helmet !== 'aucun' ? h('div', { class: 'cy-lbl' }, p.helmetPattern === 'uni' ? 'Couleur' : 'Couleur principale') : null,
        p.helmet !== 'aucun' ? swatches(HELMETS, p.helmetColor, (v) => set({ helmetColor: v })) : null,
        p.helmet !== 'aucun' && p.helmetPattern !== 'uni' ? h('div', { class: 'cy-lbl' }, 'Deuxième couleur') : null,
        p.helmet !== 'aucun' && p.helmetPattern !== 'uni' ? swatches(HELMETS2, p.helmetColor2, (v) => set({ helmetColor2: v })) : null,
      ),
      section(
        'Lunettes',
        h(
          'div',
          { class: 'row' },
          ...([['ecran', 'Écran'], ['cerclees', 'Cerclées'], ['masque', 'Masque']] as const).map(([v, l]) => chipL(p.glasses && p.glassesModel === v, `lunettes:${v}`, l, () => set({ glasses: true, glassesModel: v }))),
          h('button', { class: `chip ${!p.glasses ? 'on' : ''}`, onclick: () => set({ glasses: false }) }, 'Sans lunettes'),
        ),
        h('div', { class: 'hint' }, (() => {
          const now = GLASSES_CDA[p.glasses ? p.glassesModel : 'sans'] ?? 0;
          const g = (k: string) => wattGains({ ...cur, cda: cur.cda - now + (GLASSES_CDA[k] ?? 0) }, cur, p.weightKg).flat;
          return `Effet léger mais réel. À 35 km/h, par rapport aux vôtres : écran ${watts(g('ecran'))}, cerclées ${watts(g('cerclees'))}, masque ${watts(g('masque'))}, sans ${watts(g('sans'))}.`;
        })()),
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
    const items = bikePart === 'frame' ? FRAMES.filter((f) => frameFam === 'toutes' || f.family === frameFam).sort((a, b) => a.level - b.level) : bikePart === 'wheels' ? WHEELS : [];
    const part: 'frame' | 'wheels' = bikePart === 'wheels' ? 'wheels' : 'frame';
    body = [
      h(
        'div',
        { class: 'row kit-fams' },
        h('button', { class: `chip ${bikePart === 'frame' ? 'on' : ''}`, onclick: () => { partSlide('frame'); bikePart = 'frame'; focus = null; ctx.render(true); } }, ico('bike', 16), ' Cadres'),
        h('button', { class: `chip ${bikePart === 'wheels' ? 'on' : ''}`, onclick: () => { partSlide('wheels'); bikePart = 'wheels'; focus = null; ctx.render(true); } }, ico('wheel', 16), ' Roues'),
        h('button', { class: `chip ${bikePart === 'tires' ? 'on' : ''}`, onclick: () => { partSlide('tires'); bikePart = 'tires'; focus = null; ctx.render(true); } }, ico('wheel', 16), ' Pneus'),
        h('button', { class: `chip ${bikePart === 'drive' ? 'on' : ''}`, onclick: () => { partSlide('drive'); bikePart = 'drive'; focus = null; ctx.render(true); } }, ico('gear', 16), ' Transmission'),
        h('button', { class: `chip ${bikePart === 'equip' ? 'on' : ''}`, onclick: () => { partSlide('equip'); bikePart = 'equip'; focus = null; ctx.render(true); } }, ico('person', 16), ' Équipement'),
        h('button', { class: `chip ${bikePart === 'packs' ? 'on' : ''}`, onclick: () => { partSlide('packs'); bikePart = 'packs'; focus = null; ctx.render(true); } }, ico('bolt', 16), ' Packs'),
        h('button', { class: `chip ${bikePart === 'acc' ? 'on' : ''}`, onclick: () => { partSlide('acc'); bikePart = 'acc'; focus = { part: 'acc', id: 'prolongateurs' }; ctx.render(true); } }, ico('speed', 16), ' Accessoires'),
      ),
      bikePart === 'frame'
        ? h('div', { class: 'row kit-fams' }, ...([['toutes', 'Tous']] as [FrameFamily | 'toutes', string][]).concat(FRAME_FAMILIES).map(([f, l]) => h('button', { class: `chip ${frameFam === f ? 'on' : ''}`, onclick: () => { frameFam = f; ctx.render(true); } }, l, h('small', {}, ` ${f === 'toutes' ? FRAMES.length : FRAMES.filter((x) => x.family === f).length}`))))
        : null,
      bikePart === 'acc' ? aerobarCard() : null,
      bikePart === 'tires' || bikePart === 'drive' ? partCards(bikePart) : null,
      bikePart === 'equip' ? gearCards() : null,
      bikePart === 'packs' ? packCards() : null,
      h(
        'div',
        { class: 'bikes' },
        ...items.map((it) => {
          const key = `${part === 'frame' ? 'cadre' : 'roues'}:${it.id}`;
          const lock = lockedLv(key);
          const mounted = (part === 'frame' ? pg.frame : pg.wheels) === it.id;
          const next = part === 'frame' ? buildFor(it.id, pg.wheels, pg.aerobars, true, gear, gk) : buildFor(pg.frame, it.id, pg.aerobars, true, gear, gk);
          const g = wattGains(next, cur, p.weightKg);
          const seen = focus?.id === it.id;
          return h(
            'div',
            { class: `bike-card ${mounted ? 'on' : ''} ${lock ? 'locked' : ''} ${seen ? 'seen' : ''}`, role: 'button', onclick: () => { focus = { part, id: it.id }; ctx.render(true); } },
            mounted ? h('span', { class: 'kit-on' }, '✓ Monté') : lock ? lockTag(lock) : null,
            part === 'frame' ? (() => { const fs = frameOf(it.id); const b = brandOf(fs.brand); return h('span', { class: 'brand-tag', style: `background:${b.bg};color:${b.fg}` }, b.name); })() : null,
            h('div', { class: 'kit-name' }, it.name),
            part === 'frame' ? h('div', { class: 'bk-sp' }, `${MATERIAL_LABEL[frameOf(it.id).mat]}${frameOf(it.id).comfort ? ` · confort ${Math.round((1 - frameOf(it.id).comfort!) * 100)} %` : ''}`) : null,
            dots('Aéro', 'speed', aeroScore(next.cda), aeroScore(cur.cda)),
            dots('Poids', 'scale', weightScore(next.kg), weightScore(cur.kg)),
            h('div', { class: 'bk-sp' }, mounted ? `${next.kg.toFixed(2).replace('.', ',')} kg · CdA ${next.cda.toFixed(3).replace('.', ',')}` : `Plat 35 km/h : ${watts(g.flat)} · Col 7 % : ${watts(g.climb)}`),
            !mounted && !lock ? h('button', { class: 'btn small', onclick: (e: Event) => { e.stopPropagation(); equip(part, it.id); focus = null; rebuild(); ctx.render(true); } }, 'Monter') : null,
            // Vélo des parcours gravel (0.21.0) : monté d'office avec des pneus Terre 35.
            part === 'frame' && frameOf(it.id).family === 'gravel' && !lock
              ? gravelFrameId() === it.id
                ? h('span', { class: 'bk-sp' }, '✓ Vélo des parcours gravel')
                : h('button', { class: 'btn small ghost', onclick: (e: Event) => { e.stopPropagation(); setGravelFrame(it.id); ctx.render(true); } }, 'Pour le gravel')
              : null,
          );
        }),
      ),
      bikePart === 'frame' && (frameFam === 'gravel' || frameFam === 'toutes') ? h('div', { class: 'hint' }, `Parcours gravel : votre vélo gravel (${frameOf(gravelFrameId()).name}) est monté d’office, avec des pneus Terre 35 plus larges (+300 g) : plus lent sur l’asphalte, bien plus à l’aise sur la terre.`) : null,
      h('div', { class: 'hint' }, 'Le matériel change vraiment la sortie : poids et aérodynamisme comptent dans la vitesse virtuelle et dans la résistance du home trainer. « −12 W » = 12 watts de moins pour la même vitesse. Touchez une fiche pour la voir sur l’aperçu.'),
      section(
        'Couleurs du cadre',
        (() => {
          const fs = frameOf(pg.frame);
          const [f, a] = fs.paint;
          return h('div', { class: 'frames' }, h('button', { class: `frame-btn ${p.frameColor === f && p.frameAccent === a ? 'on' : ''}`, onclick: () => set({ frameColor: f, frameAccent: a }) }, h('span', { class: 'fr', style: `background:linear-gradient(135deg, ${f} 0 62%, ${a} 62% 100%)` }), h('span', {}, `Origine ${fs.name}`)));
        })(),
        frameOf(pg.frame).shape.finish === 'brut' ? h('div', { class: 'hint' }, 'Cadre brut, sans peinture : seule la couleur de rappel se voit (décors et logo).') : null,
        h('div', { class: 'frames' }, ...FRAMES_C.map(([f, a, l]) => h('button', { class: `frame-btn ${p.frameColor === f && p.frameAccent === a ? 'on' : ''}`, onclick: () => set({ frameColor: f, frameAccent: a }) }, h('span', { class: 'fr', style: `background:linear-gradient(135deg, ${f} 0 62%, ${a} 62% 100%)` }), h('span', {}, l)))),
        h('div', { class: 'cy-lbl' }, 'Couleurs libres : cadre et rappel'),
        h('div', { class: 'swatches' }, anyColor([], p.frameColor, (v) => set({ frameColor: v })), anyColor([], p.frameAccent, (v) => set({ frameAccent: v }))),
      ),
    ];
  }

  // Nouveautés du niveau (0.23.22, demandé) : montées d'un toucher, sans chercher la catégorie.
  const fresh = newUnlocks();
  const done = () => { focus = null; rebuild(); ctx.render(true); };
  const useNew = (key: string): { label: string; on: boolean; run: () => void } => {
    const [fam, id] = key.split(':');
    if (fam === 'cadre') return { label: 'Monter', on: pg.frame === id, run: () => { equip('frame', id); done(); } };
    if (fam === 'roues') return { label: 'Monter', on: pg.wheels === id, run: () => { equip('wheels', id); done(); } };
    if (fam === 'pneus') return { label: 'Monter', on: pg.tires === id, run: () => { equip('tires', id); done(); } };
    if (fam === 'transmission') return { label: 'Monter', on: pg.drive === id, run: () => { equip('drive', id); done(); } };
    if (fam === 'shoes' || fam === 'gloves' || fam === 'saddle' || fam === 'bars') return { label: 'Monter', on: pg.gear?.[fam] === id, run: () => { equipGear(fam, id); if (fam === 'gloves') set({ gloveStyle: gearOf('gloves', id).style === 'longs' ? 'longs' : 'mitaines' }); else done(); } };
    if (fam === 'pack') return { label: 'Monter', on: false, run: () => { const pk = PACKS.find((x) => x.id === id); if (pk) equipPack(pk); done(); } };
    if (fam === 'accessoire') return { label: 'Monter', on: !!pg.aerobars, run: () => { setAerobars(true); done(); } };
    if (fam === 'casque') return { label: 'Porter', on: p.helmet === id, run: () => { focus = null; set({ helmet: id as Profile['helmet'] }); } };
    if (fam === 'kit') {
      const kit = KITS.find((k) => k.id === id)!;
      return { label: 'Porter', on: worn?.kit.id === id, run: () => set(wear(kit, 0)) };
    }
    if (fam === 'motif') return { label: 'Porter', on: p.jerseyPattern === id, run: () => set({ jerseyPattern: id as Profile['jerseyPattern'] }) };
    if (fam === 'coupe') return { label: 'Porter', on: p.kitCut === id, run: () => set({ kitCut: id as Profile['kitCut'] }) };
    return { label: 'Porter', on: p.glasses && p.glassesModel === id, run: () => set({ glasses: true, glassesModel: id as Profile['glassesModel'] }) };
  };
  const news = fresh.length
    ? h(
        'div',
        { class: 'card cy-news' },
        h('h3', {}, `Nouveautés · niveau ${riderLevel()}`),
        ...fresh.map((key) => {
          const a = useNew(key);
          return h('div', { class: 'cy-new' }, h('span', {}, unlockLabel(key)), a.on ? h('b', {}, '✓') : h('button', { class: 'btn small', onclick: a.run }, a.label));
        }),
        h('button', { class: 'btn small ghost', onclick: () => { markNewsSeen(); ctx.render(true); } }, 'C’est vu'),
      )
    : null;
  const side = h('div', { class: 'cy-side', onscroll: () => { sideScroll = side.scrollTop; } }, xpBar(), ...(news ? [news] : []), rail, catSlide.apply(h('div', { class: 'cy-cat' }, ...body)));
  requestAnimationFrame(() => { side.scrollTop = sideScroll; });
  const stage = h(
    'div',
    { class: `cycliste ${decorKind === 'studio' ? 'studio' : ''}` },
    canvas,
    h('div', { class: 'cy-tip' }, ico('refresh', 14), ' Glissez pour tourner, pincez pour zoomer'),
    h('div', { class: `cy-wait ${rider?.realistic ? '' : 'on'}` }, h('i', {}), 'Préparation du cycliste…'),
    h(
      'div',
      { class: 'cy-decor' },
      ...([['studio', 'Studio'], ['atelier', 'Atelier']] as const).map(([k, l]) =>
        h('button', { class: `chip ${decorKind === k ? 'on' : ''}`, onclick: () => { decorKind = k; localStorage.setItem(DECOR_KEY, k); applyDecor(); ctx.render(true); } }, l),
      ),
    ),
    h('div', { class: 'cy-label' }, h('div', { class: 'cy-title' }, title), h('div', { class: 'cy-desc' }, desc)),
    side,
  );
  // Même hauteur d'un affichage à l'autre : sinon l'aperçu était redimensionné deux fois par essai.
  if (!matchMedia('(max-width: 760px)').matches) stage.style.height = stageHeight;
  requestAnimationFrame(() => { if (canvas) fitStage(canvas); });
  planWarm();
  return stage;
}

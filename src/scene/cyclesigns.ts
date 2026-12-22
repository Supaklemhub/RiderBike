import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Panneaux d'itinéraire cyclable (0.13.11), sur tous les parcours réels : plaques blanches à texte
 * vert (modèle des jalonnements vélo en France), pictogramme vélo, flèche, destination et distance.
 * Destinations : lieux du parcours (`lieux`) que le tracé atteint plus loin.
 */

export interface CyclePlate {
  name: string;
  km: number;
}

/** Destinations d'un panneau placé à l'indice `i` : le lieu le plus proche devant (au moins 600 m),
 *  puis un lieu plus important plus loin. `reach` : indice du tracé le plus proche de chaque lieu
 *  (ou −1), `imp` son importance (1 = la plus grande). Pure, testée. */
export function platesAt(i: number, n: number, ds: number, closed: boolean, names: string[], reach: number[], imp: number[]): CyclePlate[] {
  const ahead: { k: number; d: number }[] = [];
  for (let k = 0; k < names.length; k++) {
    if (reach[k] < 0) continue;
    let di = reach[k] - i;
    if (closed && di < 0) di += n;
    const d = di * ds;
    if (d >= 600) ahead.push({ k, d });
  }
  ahead.sort((a, b) => a.d - b.d);
  const out: CyclePlate[] = [];
  const km = (d: number) => Math.max(1, Math.round(d / 1000));
  if (ahead[0]) out.push({ name: names[ahead[0].k], km: km(ahead[0].d) });
  const big = ahead.find((a, j) => j > 0 && imp[a.k] < imp[ahead[0].k] && a.d > ahead[0].d + 1500);
  if (big) out.push({ name: names[big.k], km: km(big.d) });
  else if (ahead[1] && ahead[1].d > ahead[0].d + 1500) out.push({ name: names[ahead[1].k], km: km(ahead[1].d) });
  return out;
}

const SLOT_W = 512;
const SLOT_H = 112;
const COLS = 2;
export const MAX_PLATES = 32;

/** Planche des plaques : une case par texte (nom + km). */
function plateAtlas(plates: CyclePlate[]): { tex: THREE.CanvasTexture; rows: number } {
  const rows = Math.max(1, Math.ceil(plates.length / COLS));
  const cv = document.createElement('canvas');
  cv.width = SLOT_W * COLS;
  cv.height = SLOT_H * rows;
  const g = cv.getContext('2d')!;
  const green = '#1f7a3a';
  plates.forEach((p, k) => {
    const x0 = (k % COLS) * SLOT_W, y0 = Math.floor(k / COLS) * SLOT_H;
    g.fillStyle = '#f5f5f1';
    g.fillRect(x0, y0, SLOT_W, SLOT_H);
    g.strokeStyle = green;
    g.lineWidth = 5;
    g.strokeRect(x0 + 6, y0 + 6, SLOT_W - 12, SLOT_H - 12);
    // Flèche (tout droit).
    g.fillStyle = green;
    g.beginPath();
    const ax = x0 + 38, ay = y0 + 20;
    g.moveTo(ax, ay);
    g.lineTo(ax + 18, ay + 26);
    g.lineTo(ax + 7, ay + 26);
    g.lineTo(ax + 7, ay + 72);
    g.lineTo(ax - 7, ay + 72);
    g.lineTo(ax - 7, ay + 26);
    g.lineTo(ax - 18, ay + 26);
    g.closePath();
    g.fill();
    // Vélo : deux roues, cadre, selle, cintre.
    g.strokeStyle = green;
    g.lineWidth = 5;
    const bx = x0 + 74, by = y0 + 70;
    for (const wx of [0, 50]) {
      g.beginPath();
      g.arc(bx + wx, by, 16, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(bx + 18, by - 26);
    g.lineTo(bx + 42, by - 26);
    g.lineTo(bx + 50, by);
    g.moveTo(bx + 18, by - 26);
    g.lineTo(bx + 25, by);
    g.lineTo(bx + 42, by - 26);
    g.moveTo(bx + 12, by - 34);
    g.lineTo(bx + 24, by - 34);
    g.moveTo(bx + 42, by - 26);
    g.lineTo(bx + 40, by - 38);
    g.lineTo(bx + 48, by - 38);
    g.stroke();
    // Destination et distance.
    g.fillStyle = green;
    g.textBaseline = 'middle';
    const kmTxt = String(p.km);
    g.font = 'bold 50px sans-serif';
    const kw = g.measureText(kmTxt).width;
    g.fillText(kmTxt, x0 + SLOT_W - 22 - kw, y0 + SLOT_H / 2 + 2);
    let size = 46;
    const room = SLOT_W - 160 - kw - 30;
    g.font = `bold ${size}px sans-serif`;
    while (size > 22 && g.measureText(p.name).width > room) {
      size -= 2;
      g.font = `bold ${size}px sans-serif`;
    }
    g.fillText(p.name, x0 + 150, y0 + SLOT_H / 2 + 2, room);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, rows };
}

export interface CycleSignSpot {
  x: number;
  y: number;
  z: number;
  /** Direction du tracé (le panneau regarde le cycliste qui arrive). */
  dx: number;
  dz: number;
  plates: CyclePlate[];
}

/** Un seul maillage : poteau gris, plaques (face vers le cycliste, dos gris). */
export function buildCycleSigns(spots: CycleSignSpot[], shadows: boolean): THREE.Mesh | null {
  const keys: string[] = [];
  const list: CyclePlate[] = [];
  const slotOf = (p: CyclePlate) => {
    const k = `${p.name}|${p.km}`;
    let s = keys.indexOf(k);
    if (s < 0 && keys.length < MAX_PLATES) {
      keys.push(k);
      list.push(p);
      s = keys.length - 1;
    }
    return s;
  };
  const parts: THREE.BufferGeometry[] = [];
  const W = 1.0, H = W * (SLOT_H / SLOT_W);
  const colored = (g: THREE.BufferGeometry, hex: number) => {
    const ng = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(hex);
    const cnt = ng.getAttribute('position').count;
    const col = new Float32Array(cnt * 3);
    for (let k = 0; k < cnt; k++) col.set([c.r, c.g, c.b], k * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cnt * 2).fill(-1), 2));
    return ng;
  };
  const used: { spot: CycleSignSpot; slots: number[] }[] = [];
  for (const sp of spots) {
    const slots = sp.plates.map(slotOf).filter((s) => s >= 0);
    if (slots.length) used.push({ spot: sp, slots });
  }
  if (!used.length) return null;
  const atlas = plateAtlas(list);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (const { spot, slots } of used) {
    const local: THREE.BufferGeometry[] = [];
    const top = 2.35;
    local.push(colored(new THREE.CylinderGeometry(0.038, 0.038, top + 0.05, 8).translate(0, (top + 0.05) / 2, 0), 0x8e9396));
    slots.forEach((s, j) => {
      const y = top - H / 2 - j * (H + 0.04);
      // Plaque en avant du poteau (+z = vers le cycliste), décalée vers la route (−x).
      const pg = new THREE.PlaneGeometry(W, H).translate(-W * 0.38, y, 0.05).toNonIndexed();
      const uv = pg.getAttribute('uv') as THREE.BufferAttribute;
      const rows = atlas.rows;
      for (let k = 0; k < uv.count; k++) {
        const u = uv.getX(k), v = uv.getY(k);
        uv.setXY(k, ((s % COLS) + u) / COLS, 1 - (Math.floor(s / COLS) + 1 - v) / rows);
      }
      const cnt = pg.getAttribute('position').count;
      pg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cnt * 3).fill(1), 3));
      local.push(pg);
      local.push(colored(new THREE.BoxGeometry(W, H, 0.025).translate(-W * 0.38, y, 0.03), 0x9a9ea2));
    });
    const g = mergeGeometries(local)!;
    // +z local vers le cycliste qui arrive : −direction du tracé.
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-spot.dx, -spot.dz));
    m.compose(new THREE.Vector3(spot.x, spot.y, spot.z), q, new THREE.Vector3(1, 1, 1));
    parts.push(g.applyMatrix4(m));
  }
  const geo = mergeGeometries(parts)!;
  geo.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ map: atlas.tex, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\nif (vMapUv.x >= 0.0) { diffuseColor *= texture2D(map, vMapUv); }\n#endif');
  };
  mat.customProgramCacheKey = () => 'cyclesign1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = shadows;
  mesh.name = 'panneaux-velo';
  return mesh;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Décorations de Noël (0.23.51) : du 1er décembre au 6 janvier. */
export function isNoel(date: Date): boolean {
  return date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);
}

/** Une guirlande tendue en travers de la rue : points d'accroche aux façades. */
export interface Garland {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Hauteur des accroches. */
  y: number;
}

export interface Fir {
  x: number;
  y: number;
  z: number;
}

const BULBS = [0xffd27a, 0xff5a45, 0xfff1d6, 0xffd27a, 0x57d46a, 0xfff1d6];

function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  const k = new THREE.Color(hex);
  const col = new Float32Array(out.getAttribute('position').count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([k.r, k.g, k.b], i);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

const bulb = (x: number, y: number, z: number, r: number, hex: number) => paint(new THREE.OctahedronGeometry(r).translate(x, y, z), hex);

/** Fil en ventre et ampoules de couleur, une grosse étoile dorée au milieu. */
function garland(g: Garland): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const L = Math.hypot(g.bx - g.ax, g.bz - g.az);
  const n = Math.max(6, Math.round(L / 0.55));
  const at = (t: number) => new THREE.Vector3(g.ax + (g.bx - g.ax) * t, g.y - 0.7 * 4 * t * (1 - t), g.az + (g.bz - g.az) * t);
  const wire: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = at(k / n), b = at((k + 1) / n);
    wire.push(a.x, a.y, a.z, b.x, b.y, b.z, b.x, b.y - 0.025, b.z, a.x, a.y, a.z, b.x, b.y - 0.025, b.z, a.x, a.y - 0.025, a.z);
    if (k > 0) out.push(bulb(a.x, a.y - 0.14, a.z, 0.12, BULBS[k % BULBS.length]!));
  }
  const w = new THREE.BufferGeometry();
  w.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  w.computeVertexNormals();
  out.push(paint(w, 0x2b2b2b));
  // Mâts aux deux bouts : quand la façade est basse ou en retrait, le fil pendait dans le vide.
  for (const [x, z] of [[g.ax, g.az], [g.bx, g.bz]] as const) out.push(paint(new THREE.CylinderGeometry(0.05, 0.08, 6.6, 5, 1, true).translate(x, g.y - 3.2, z), 0x33383c));
  const m = at(0.5);
  out.push(bulb(m.x, m.y - 0.42, m.z, 0.3, 0xffcf5a));
  return out;
}

/** Sapin de la mairie : trois étages, boules et étoile. */
function fir(f: Fir): { tree: THREE.BufferGeometry[]; lights: THREE.BufferGeometry[] } {
  const tree = [paint(new THREE.CylinderGeometry(0.12, 0.14, 0.5, 6).translate(f.x, f.y + 0.25, f.z), 0x5a3d26)];
  const tiers: [number, number, number][] = [[1.05, 1.5, 1.05], [0.8, 1.3, 1.85], [0.52, 1.1, 2.6]];
  for (const [r, h, y] of tiers) tree.push(paint(new THREE.ConeGeometry(r, h, 9, 1, true).translate(f.x, f.y + y, f.z), 0x1f5130));
  const lights: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 28; k++) {
    const t = (k + 0.5) / 28;
    const a = k * 2.4;
    const y = 0.55 + t * 2.4;
    // Rayon du feuillage à cette hauteur (étage le plus large).
    const r = Math.max(0.08, ...tiers.map(([R, h, c]) => (Math.abs(y - c) < h / 2 ? R * (0.5 - (y - c) / h) : 0)));
    lights.push(bulb(f.x + Math.cos(a) * r, f.y + y, f.z + Math.sin(a) * r, 0.07, BULBS[k % BULBS.length]!));
  }
  lights.push(bulb(f.x, f.y + 3.3, f.z, 0.2, 0xffcf5a));
  return { tree, lights };
}

/** Un maillage par case de 300 m (masqué au loin), lumières sans éclairage pour briller le soir. */
export function buildNoel(garlands: Garland[], firs: Fir[]): THREE.Mesh[] {
  const cells = new Map<string, { lights: THREE.BufferGeometry[]; tree: THREE.BufferGeometry[] }>();
  const cell = (x: number, z: number) => {
    const k = `${Math.floor(x / 300)},${Math.floor(z / 300)}`;
    let c = cells.get(k);
    if (!c) cells.set(k, (c = { lights: [], tree: [] }));
    return c;
  };
  for (const g of garlands) cell(g.ax, g.az).lights.push(...garland(g));
  for (const f of firs) {
    const made = fir(f);
    const c = cell(f.x, f.z);
    c.lights.push(...made.lights);
    c.tree.push(...made.tree);
  }
  const lit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const out: THREE.Mesh[] = [];
  for (const c of cells.values())
    for (const [list, mat, name] of [[c.lights, lit, 'noel-lumieres'], [c.tree, solid, 'noel-sapins']] as const) {
      if (!list.length) continue;
      const geo = mergeGeometries(list);
      for (const g of list) g.dispose();
      if (!geo) continue;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      out.push(mesh);
    }
  return out;
}

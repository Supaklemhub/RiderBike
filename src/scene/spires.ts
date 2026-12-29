import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Flèches gothiques de Bordeaux (0.13.11) : repères de l'horizon vus depuis les quais.
 * Position des édifices d'après la BD TOPO (bâtiments « Eglise » et « Tour, donjon ») ; hauteurs
 * connues des monuments (la BD TOPO ne donne que la hauteur à la gouttière).
 */
export interface SpireSpec {
  /** Longitude, latitude. */
  lon: number;
  lat: number;
  /** Côté de la tour (m), hauteur de la tour, hauteur totale. */
  w: number;
  tower: number;
  total: number;
  /** Tour couronnée (Pey-Berland : balustrade, petit dôme et statue dorée) au lieu d'une flèche. */
  crown?: boolean;
  gothic?: boolean;
  color?: number;
}

/** Saint-Michel (flèche isolée, 114 m), Saint-André (deux flèches du transept nord, 81 m,
 *  position approximative), tour Pey-Berland (66 m), Saint-Louis-des-Chartrons (deux flèches,
 *  hauteur estimée). */
export const BORDEAUX_SPIRES: SpireSpec[] = [
  { lon: -0.56594, lat: 44.83437, w: 10, tower: 48, total: 114, gothic: true },
  { lon: -0.57785, lat: 44.83803, w: 6.5, tower: 46, total: 81 },
  { lon: -0.57765, lat: 44.83803, w: 6.5, tower: 46, total: 81 },
  { lon: -0.57662, lat: 44.83761, w: 11, tower: 50, total: 66, crown: true },
  { lon: -0.5655, lat: 44.85862, w: 6, tower: 34, total: 62 },
  { lon: -0.56532, lat: 44.85846, w: 6, tower: 34, total: 62 },
];

function paint(g: THREE.BufferGeometry, hex: number, k = 1): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex).multiplyScalar(k);
  const n = ng.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.deleteAttribute('uv');
  return ng;
}

/** Une flèche : tour carrée à contreforts et baies sombres, étage octogonal ajouré, flèche à
 *  huit pans, quatre pinacles, croix. Pied à y = 0. */
export function spireGeometry(sp: SpireSpec): THREE.BufferGeometry {
  if (sp.gothic) return gothicSpire(sp);
  const stone = 0xbfb194;
  const dark = 0x2a2724;
  const P: THREE.BufferGeometry[] = [];
  const w = sp.w, T = sp.tower, H = sp.total;
  P.push(paint(new THREE.BoxGeometry(w, T, w).translate(0, T / 2, 0), stone));
  // Contreforts aux angles, en retraits.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    for (let k = 0; k < 3; k++) {
      const h = T * (1 - k * 0.28);
      const b = w * (0.16 - k * 0.03);
      P.push(paint(new THREE.BoxGeometry(b, h, b).translate(sx * (w / 2 + b / 4), h / 2, sz * (w / 2 + b / 4)), stone, 0.95));
    }
  }
  // Baies hautes et étroites (lancettes) sur chaque face, à plusieurs étages.
  for (let lv = 0; lv < 3; lv++) {
    const y = T * (0.45 + lv * 0.18);
    const bh = T * 0.12;
    for (let f = 0; f < 4; f++) {
      const g = new THREE.BoxGeometry(w * 0.22, bh, 0.1).translate(0, y, w / 2 + 0.02).rotateY((f * Math.PI) / 2);
      P.push(paint(g, dark));
    }
  }
  if (sp.crown) {
    // Pey-Berland : balustrade, dôme bas et statue dorée.
    P.push(paint(new THREE.BoxGeometry(w * 1.08, 1.2, w * 1.08).translate(0, T + 0.6, 0), stone, 1.05));
    const dome = new THREE.LatheGeometry([[w * 0.42, 0], [w * 0.4, (H - T) * 0.35], [w * 0.22, (H - T) * 0.55], [0.6, (H - T) * 0.68], [0, (H - T) * 0.7]].map(([r, y]) => new THREE.Vector2(r, y)), 8).translate(0, T + 1.2, 0);
    P.push(paint(dome, 0x6b7178));
    P.push(paint(new THREE.CylinderGeometry(0.5, 0.7, (H - T) * 0.3, 8).translate(0, H - (H - T) * 0.15, 0), 0xc9a23c));
    return mergeGeometries(P)!;
  }
  // Étage octogonal ajouré, puis flèche à huit pans.
  const oct = w * 0.42;
  const og = T + (H - T) * 0.14;
  P.push(paint(new THREE.CylinderGeometry(oct, oct * 1.05, og - T, 8).translate(0, (T + og) / 2, 0), stone, 0.97));
  for (let f = 0; f < 8; f++) {
    const g = new THREE.BoxGeometry(oct * 0.45, (og - T) * 0.6, 0.1).translate(0, (T + og) / 2, oct * 0.93).rotateY((f * Math.PI) / 4 + Math.PI / 8);
    P.push(paint(g, dark));
  }
  const top = H - 2.5;
  P.push(paint(new THREE.ConeGeometry(oct, top - og, 8, 6).rotateY(Math.PI / 8).translate(0, (og + top) / 2, 0), stone, 0.92));
  // Crochets suggérés : anneaux sombres sur la flèche.
  for (let k = 1; k < 5; k++) {
    const y = og + ((top - og) * k) / 5;
    const r = oct * (1 - k / 5) + 0.15;
    P.push(paint(new THREE.CylinderGeometry(r, r + 0.12, 0.35, 8).rotateY(Math.PI / 8).translate(0, y, 0), stone, 0.75));
  }
  // Pinacles aux angles de la tour.
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const ph = (H - T) * 0.22;
    P.push(paint(new THREE.ConeGeometry(w * 0.1, ph, 4).translate(sx * w * 0.42, T + ph / 2, sz * w * 0.42), stone, 0.95));
  }
  // Croix.
  P.push(paint(new THREE.BoxGeometry(0.18, 2.6, 0.18).translate(0, top + 1.3, 0), 0x5a544c));
  P.push(paint(new THREE.BoxGeometry(1.1, 0.16, 0.16).translate(0, top + 1.9, 0), 0x5a544c));
  return mergeGeometries(P)!;
}

/** Flèche Saint-Michel (114 m) : tour isolée à contreforts étagés, grandes baies, forêt de
 *  pinacles, flèche à huit pans hérissée de crochets et percée de jours. */
function gothicSpire(sp: SpireSpec): THREE.BufferGeometry {
  const stone = sp.color ?? 0xc3ac83, shade = sp.color ? new THREE.Color(sp.color).multiplyScalar(0.82).getHex() : 0xa89470, dark = sp.color ? 0x4a2e28 : 0x57493a;
  const P: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex = stone) => P.push(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex));
  const pin = (x: number, y: number, z: number, b: number, h: number) => {
    box(b, h * 0.45, b, x, y + h * 0.22, z);
    P.push(paint(new THREE.ConeGeometry(b * 0.72, h * 0.6, 4).translate(x, y + h * 0.74, z), stone));
  };
  const w = sp.w, T = sp.tower, H = sp.total;
  const r = w * 0.4;
  P.push(paint(new THREE.CylinderGeometry(r, r * 1.04, T, 8).rotateY(Math.PI / 8).translate(0, T / 2, 0), shade));
  // Contreforts rayonnants en trois retraits, chacun coiffé d'un pinacle.
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    for (const [out, h, b] of [[0.62, 0.46, 0.22], [0.52, 0.72, 0.18], [0.43, 1.0, 0.15]] as const) {
      const x = Math.cos(a) * w * out, z = Math.sin(a) * w * out;
      box(w * b, T * h, w * b, x, (T * h) / 2, z);
      pin(x, T * h, z, w * b * 0.6, T * 0.16);
    }
  }
  // Hautes baies en ogive sur quatre faces, à trois étages.
  for (const [y0, bh] of [[0.06, 0.2], [0.36, 0.24], [0.7, 0.22]] as const) {
    for (let f = 0; f < 4; f++) {
      const g = new THREE.BoxGeometry(w * 0.11, T * bh, 0.2).translate(0, T * (y0 + bh / 2), r * 0.93).rotateY((f * Math.PI) / 2);
      P.push(paint(g, dark));
      P.push(paint(new THREE.ConeGeometry(w * 0.11, T * 0.05, 3).translate(0, T * (y0 + bh) + T * 0.022, r * 0.94).rotateY((f * Math.PI) / 2), dark));
    }
  }
  for (const y of [T * 0.31, T * 0.64, T]) P.push(paint(new THREE.CylinderGeometry(r * 1.14, r * 1.14, 0.7, 8).rotateY(Math.PI / 8).translate(0, y, 0), stone, 1.05));
  for (let f = 0; f < 8; f++) {
    const a = (f * Math.PI) / 4;
    pin(Math.cos(a) * r * 1.02, T, Math.sin(a) * r * 1.02, 0.75, (H - T) * (f % 2 ? 0.13 : 0.19));
  }
  const oct = r * 0.82;
  const top = H - 2.5;
  P.push(paint(new THREE.ConeGeometry(oct, top - T, 8, 1).rotateY(Math.PI / 8).translate(0, (T + top) / 2, 0), stone));
  // Jours de la flèche (points sombres) et crochets sur les arêtes.
  for (let k = 1; k < 16; k++) {
    const t = k / 16, y = T + (top - T) * t, rr = oct * (1 - t);
    for (let f = 0; f < 8; f++) {
      const a = (f * Math.PI) / 4 + Math.PI / 8;
      box(0.34, 0.34, 0.34, Math.cos(a) * (rr + 0.1), y, Math.sin(a) * (rr + 0.1), shade);
      if (k % 2 === 0 && f % 2 === 0 && k < 12) box(0.45, 1.1, 0.45, Math.cos(a - Math.PI / 8) * rr * 0.93, y, Math.sin(a - Math.PI / 8) * rr * 0.93, dark);
    }
  }
  box(0.18, 2.6, 0.18, 0, top + 1.3, 0, 0x5a544c);
  box(1.1, 0.16, 0.16, 0, top + 1.9, 0, 0x5a544c);
  return mergeGeometries(P.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** Fronton triangulaire sculpté des pavillons de la place de la Bourse : largeur 11 m, face +z. */
export function pediment(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const tri = new THREE.Shape([new THREE.Vector2(-5.5, 0), new THREE.Vector2(5.5, 0), new THREE.Vector2(0, 3)]);
  P.push(paint(new THREE.ExtrudeGeometry(tri, { depth: 0.5, bevelEnabled: false }), 0xdccca6));
  P.push(paint(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-3.8, 0.35), new THREE.Vector2(3.8, 0.35), new THREE.Vector2(0, 2.4)])).translate(0, 0, 0.52), 0xb8a57f));
  P.push(paint(new THREE.BoxGeometry(11.6, 0.45, 0.8).translate(0, -0.2, 0.3), 0xe7dab8));
  for (const x of [-4.6, -2.8, 2.8, 4.6]) P.push(paint(new THREE.CylinderGeometry(0.32, 0.36, 7, 8).translate(x, -3.9, 0.35), 0xe7dab8));
  P.push(paint(new THREE.SphereGeometry(0.55, 6, 4).translate(0, 1.2, 0.55), 0xcdb98f));
  return mergeGeometries(P.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** Lanternon du pavillon central de la place de la Bourse : socle carré, dôme de plomb, lanterne
 *  ajourée, petit dôme et flèche. Pied à y = 0. */
export function bourseLantern(): THREE.BufferGeometry {
  const lead = 0x6b7178, stone = 0xcdbf9e, dark = 0x22262a;
  const P: THREE.BufferGeometry[] = [];
  P.push(paint(new THREE.BoxGeometry(5.2, 1.6, 5.2).translate(0, 0.8, 0), stone));
  const dome = new THREE.LatheGeometry([[2.5, 0], [2.45, 0.6], [2.1, 1.8], [1.4, 2.7], [0.9, 3.0], [0, 3.05]].map(([r, y]) => new THREE.Vector2(r, y)), 16).translate(0, 1.6, 0);
  P.push(paint(dome, lead));
  P.push(paint(new THREE.CylinderGeometry(0.95, 0.95, 2.1, 8).translate(0, 4.6 + 1.05, 0), lead, 0.9));
  for (let f = 0; f < 4; f++) P.push(paint(new THREE.BoxGeometry(0.75, 1.4, 0.1).translate(0, 5.6, 0.93).rotateY((f * Math.PI) / 2), dark));
  P.push(paint(new THREE.LatheGeometry([[1.15, 0], [1.0, 0.5], [0.5, 0.95], [0, 1.05]].map(([r, y]) => new THREE.Vector2(r, y)), 12).translate(0, 6.7, 0), lead));
  P.push(paint(new THREE.CylinderGeometry(0.05, 0.12, 2.6, 6).translate(0, 7.75 + 1.3, 0), 0x3c3f42));
  return mergeGeometries(P)!;
}

/** Fontaine des Trois Grâces : bassin de granit, eau, socle, groupe de bronze, vasque. */
export function fountainGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  P.push(paint(new THREE.LatheGeometry([[0, 0], [7.4, 0], [7.4, 0.55], [7.0, 0.6], [6.9, 0.35], [0, 0.35]].map(([r, y]) => new THREE.Vector2(r, y)), 40), 0xb7b2a8));
  P.push(paint(new THREE.CircleGeometry(6.9, 40).rotateX(-Math.PI / 2).translate(0, 0.45, 0), 0x55666c));
  P.push(paint(new THREE.LatheGeometry([[2.6, 0], [2.4, 0.5], [1.5, 0.9], [1.3, 2.6], [1.7, 3.0], [1.7, 3.3], [0, 3.3]].map(([r, y]) => new THREE.Vector2(r, y)), 16), 0x8d8676));
  const bronze = 0x3b3d33;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const g = new THREE.CapsuleGeometry(0.42, 1.7, 4, 8).translate(Math.cos(a) * 0.55, 3.3 + 1.3, Math.sin(a) * 0.55);
    P.push(paint(g, bronze));
    P.push(paint(new THREE.SphereGeometry(0.22, 8, 6).translate(Math.cos(a) * 0.6, 5.55, Math.sin(a) * 0.6), bronze));
  }
  P.push(paint(new THREE.LatheGeometry([[0.15, 0], [0.5, 0.35], [0.7, 0.75], [0.2, 0.8]].map(([r, y]) => new THREE.Vector2(r, y)), 12).translate(0, 5.7, 0), bronze));
  return mergeGeometries(P)!;
}

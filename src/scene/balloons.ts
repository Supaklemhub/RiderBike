// RiderBike — montgolfières (0.22.40) : trois ballons qui dérivent lentement au-dessus des régions
// où l'on en voit (Dordogne, Loire, Bourgogne…), le matin et le jour. Enveloppe tournée à fuseaux
// de couleur (couleurs de sommets), nacelle et suspentes ; Lambert (éclairé par le soleil).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { mulberry32 } from './noise';

/** Parcours où des montgolfières peuvent passer. */
export const BALLOON_COURSES = ['dordogne', 'loire', 'bourgogne', 'champagne', 'luberon', 'alsace', 'chevreuse'];

/** Couleurs des fuseaux (deux par ballon, en alternance) et de la bande du haut. */
const LOOKS: [number, number, number][] = [
  [0xd8402e, 0xf2d04a, 0x2c4f9e],
  [0x2b6cb0, 0xf4f1e8, 0xd8402e],
  [0x3f8f4e, 0xf2a33a, 0x7a2f8f],
];

/** Profil de l'enveloppe (rayon, hauteur) en mètres, de la bouche au sommet. */
const PROFILE: [number, number][] = [
  [1.6, 0], [3.6, 1.6], [6.2, 4.2], [8.3, 7.6], [9.4, 11], [9.6, 13.6], [9.0, 16.6], [7.4, 19.2], [4.8, 21.0], [2.2, 21.9], [0.01, 22.2],
];

function balloonGeometry(look: [number, number, number]): THREE.BufferGeometry {
  const pts = PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const env = new THREE.LatheGeometry(pts, 24).toNonIndexed();
  const c1 = new THREE.Color(look[0]), c2 = new THREE.Color(look[1]), c3 = new THREE.Color(look[2]);
  const p = env.attributes.position;
  const col = new Float32Array(p.count * 3);
  const tri = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    // Couleur par triangle (fuseaux nets) : angle et hauteur du centre du triangle.
    tri.set(0, 0, 0);
    for (let k = 0; k < 3; k++) tri.add(new THREE.Vector3(p.getX(i + k), p.getY(i + k), p.getZ(i + k)));
    tri.multiplyScalar(1 / 3);
    const a = (Math.atan2(tri.x, tri.z) / (Math.PI * 2) + 1) % 1;
    const gore = Math.floor(a * 12);
    c.copy(gore % 2 ? c2 : c1);
    if (tri.y > 15.5 && tri.y < 17.6) c.copy(c3);
    if (tri.y < 2.2) c.setRGB(0.12, 0.1, 0.09); // jupe brûlée près de la bouche
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  env.setAttribute('color', new THREE.BufferAttribute(col, 3));
  env.deleteAttribute('uv');
  const parts: THREE.BufferGeometry[] = [env];
  const brown = new THREE.Color(0x5a3d24), dark = new THREE.Color(0x222222);
  const paint = (g: THREE.BufferGeometry, cc: THREE.Color): THREE.BufferGeometry => {
    const n = g.toNonIndexed();
    n.deleteAttribute('uv');
    const a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([cc.r, cc.g, cc.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return n;
  };
  // Nacelle (osier) 4,6 m sous la bouche, et brûleur.
  parts.push(paint(new THREE.BoxGeometry(1.4, 1.1, 1.4).translate(0, -4.6, 0), brown));
  parts.push(paint(new THREE.BoxGeometry(0.7, 0.5, 0.7).translate(0, -2.2, 0), dark));
  // Suspentes : de chaque coin de la nacelle au bord de la bouche.
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const a = new THREE.Vector3(sx * 0.68, -4.05, sz * 0.68), b = new THREE.Vector3(sx * 1.1, 0.1, sz * 1.1);
    const len = a.distanceTo(b);
    // CylinderGeometry est le long de y : on l'oriente de a vers b.
    const cyl = new THREE.CylinderGeometry(0.035, 0.035, len, 3);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(b, a).normalize());
    cyl.applyQuaternion(q);
    cyl.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(paint(cyl, dark));
  }
  const merged = mergeAll(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Fusion simple (positions et couleurs, géométries non indexées). */
function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    col.set(g.attributes.color.array as Float32Array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

interface Flight { mesh: THREE.Mesh; vx: number; vz: number; climb: number; spin: number; ph: number }

export class Balloons {
  readonly group = new THREE.Group();
  private flights: Flight[] = [];
  private rnd = mulberry32(4242);
  private placed = false;
  constructor() {
    this.group.name = 'montgolfieres';
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const look of LOOKS) {
      const m = new THREE.Mesh(balloonGeometry(look), mat);
      m.name = 'montgolfiere';
      m.castShadow = false;
      m.receiveShadow = false;
      this.group.add(m);
      this.flights.push({ mesh: m, vx: 0, vz: 0, climb: 0, spin: 0, ph: 0 });
    }
  }
  /** Place un ballon devant la caméra (250 à 1 100 m, sur le côté), 70 à 250 m au-dessus du sol (plus loin, la brume effaçait les couleurs). */
  private spawn(f: Flight, cam: THREE.Vector3, dx: number, dz: number, ground: (x: number, z: number) => number, far: boolean): void {
    const r = this.rnd;
    const ahead = far ? 750 + r() * 350 : 250 + r() * 600;
    const side = (r() < 0.5 ? -1 : 1) * (120 + r() * 380);
    const x = cam.x + dx * ahead - dz * side, z = cam.z + dz * ahead + dx * side;
    const g = ground(x, z);
    f.mesh.position.set(x, (Number.isFinite(g) ? g : cam.y) + 70 + r() * 180, z);
    const wa = 0.6 + r() * 0.5; // vent : même cap à peu près pour tous
    const ws = 1.2 + r() * 1.3;
    f.vx = Math.cos(wa) * ws;
    f.vz = Math.sin(wa) * ws;
    f.climb = (r() - 0.5) * 0.4;
    f.spin = (r() - 0.5) * 0.02;
    f.ph = r() * 6.28;
    f.mesh.rotation.y = r() * 6.28;
  }
  update(dt: number, cam: THREE.Vector3, dx: number, dz: number, ground: (x: number, z: number) => number): void {
    for (const f of this.flights) {
      if (!this.placed) this.spawn(f, cam, dx, dz, ground, false);
      const p = f.mesh.position;
      p.x += f.vx * dt;
      p.z += f.vz * dt;
      f.ph += dt * 0.07;
      p.y += (f.climb + Math.sin(f.ph) * 0.25) * dt;
      f.mesh.rotation.y += f.spin * dt;
      const ox = p.x - cam.x, oz = p.z - cam.z;
      // Trop loin, ou passé derrière le cycliste : un autre ballon plus loin devant.
      if (Math.hypot(ox, oz) > 1500 || ox * dx + oz * dz < -350) this.spawn(f, cam, dx, dz, ground, true);
    }
    this.placed = true;
  }
}

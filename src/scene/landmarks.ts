// RiderBike — repères des villages (0.8.44) : clochers, mairies, châteaux d'eau, d'après la BD TOPO
// et le LiDAR HD (`outils/parcours/lidar.py`, champ `reperes` de parcours.json).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import type { Building } from './course';

/**
 * ['eglise', bâtiment, x, z, demi-largeur u, demi-largeur v, angle, haut des murs, pointe]
 * ['mairie', bâtiment, x, z (façade côté route), nx, nz (normale vers la route)]
 * ['eau', x, z, rayon de la cuve, hauteur]   — hauteurs depuis le sol (m).
 */
export type Landmark = (string | number)[];

type V3 = [number, number, number];

class Mesher {
  pos: number[] = [];
  col: number[] = [];
  tri(a: V3, b: V3, c: V3, k: THREE.Color): void {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(k.r, k.g, k.b);
  }
  quad(a: V3, b: V3, c: V3, d: V3, k: THREE.Color): void {
    this.tri(a, b, c, k);
    this.tri(a, c, d, k);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** Points d'un clocher (tour, abat-sons, corniche, flèche) dans le repère monde. Pur, testé. */
export function steeple(m: Mesher, x: number, z: number, hu: number, hv: number, ang: number, y0: number, wall: number, top: number): void {
  const ux = Math.cos(ang);
  const uz = Math.sin(ang);
  const P = (a: number, b: number, y: number): V3 => [x + ux * a - uz * b, y, z + uz * a + ux * b];
  const stone = new THREE.Color(0xd8c9a8);
  const dark = new THREE.Color(0x2a2622);
  const corn = new THREE.Color(0xe6dcc4);
  const spireTall = top - wall > 3;
  const spire = new THREE.Color(spireTall ? 0x5d636b : 0xa8694c);
  // Murs (faces vers l'extérieur, sens antihoraire vu de dehors).
  const c: [number, number][] = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]];
  for (let k = 0; k < 4; k++) {
    const [a0, b0] = c[k];
    const [a1, b1] = c[(k + 1) % 4];
    m.quad(P(a0, b0, y0), P(a0, b0, wall), P(a1, b1, wall), P(a1, b1, y0), stone);
    // Abat-sons : deux baies sombres en haut de chaque face, à peine en saillie.
    const na = (b1 - b0) === 0 ? Math.sign(a0) : 0;
    const nb = (a1 - a0) === 0 ? 0 : Math.sign(b0);
    const out = 0.04;
    const len = Math.hypot(a1 - a0, b1 - b0);
    const bayH = Math.min(2.4, (wall - y0) * 0.16);
    for (const f of [0.3, 0.7]) {
      if (len < 3 && f === 0.7) continue;
      const fm = len < 3 ? 0.5 : f;
      const w = Math.min(0.9, len * 0.14);
      const ca = a0 + (a1 - a0) * fm;
      const cb = b0 + (b1 - b0) * fm;
      const da = ((a1 - a0) / len) * w;
      const db = ((b1 - b0) / len) * w;
      const yb = wall - 0.9 - bayH;
      m.quad(P(ca - da + na * out, cb - db + nb * out, yb), P(ca - da + na * out, cb - db + nb * out, yb + bayH), P(ca + da + na * out, cb + db + nb * out, yb + bayH), P(ca + da + na * out, cb + db + nb * out, yb), dark);
    }
  }
  // Corniche : bandeau débordant de 0,25 m sous la flèche.
  const e = 0.25;
  const ce: [number, number][] = [[-hu - e, -hv - e], [hu + e, -hv - e], [hu + e, hv + e], [-hu - e, hv + e]];
  for (let k = 0; k < 4; k++) {
    const [a0, b0] = ce[k];
    const [a1, b1] = ce[(k + 1) % 4];
    m.quad(P(a0, b0, wall - 0.35), P(a0, b0, wall), P(a1, b1, wall), P(a1, b1, wall - 0.35), corn);
  }
  // Flèche (ardoise) ou toit bas en tuiles : pyramide jusqu'à la pointe.
  const apex = P(0, 0, top);
  for (let k = 0; k < 4; k++) {
    const [a0, b0] = ce[k];
    const [a1, b1] = ce[(k + 1) % 4];
    m.tri(P(a0, b0, wall), apex, P(a1, b1, wall), spire);
  }
  m.quad(P(ce[0][0], ce[0][1], wall), P(ce[1][0], ce[1][1], wall), P(ce[2][0], ce[2][1], wall), P(ce[3][0], ce[3][1], wall), corn);
}

/** Château d'eau : fût, évasement, cuve, toit en dôme bas (béton clair). */
function waterTower(x: number, z: number, r: number, h: number, y0: number): THREE.BufferGeometry {
  const rc = Math.max(1.4, r * 0.34);
  const pts = [
    new THREE.Vector2(rc * 1.08, -1.5),
    new THREE.Vector2(rc, h * 0.08),
    new THREE.Vector2(rc * 0.92, h * 0.6),
    new THREE.Vector2(r * 0.98, h * 0.78),
    new THREE.Vector2(r, h * 0.8),
    new THREE.Vector2(r, h * 0.96),
    new THREE.Vector2(r * 0.94, h * 0.97),
    new THREE.Vector2(r * 0.55, h * 0.995),
    new THREE.Vector2(0.01, h),
  ];
  const g = new THREE.LatheGeometry(pts, 28).toNonIndexed();
  g.translate(x, y0, z);
  const col: number[] = [];
  const p = g.getAttribute('position');
  const base = new THREE.Color(0xd2cdc2);
  const band = new THREE.Color(0xbdb7aa);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - y0) / h;
    const k = t > 0.8 && t < 0.83 ? band : base;
    // Coulures plus sombres sous la cuve.
    const s = t < 0.78 && t > 0.5 ? 0.9 : 1;
    col.push(k.r * s, k.g * s, k.b * s);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

function canvasTex(w: number, hgt: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Repères d'un parcours : un maillage de couleurs de sommets + drapeaux et plaques des mairies. */
export function buildLandmarks(list: Landmark[], buildings: Building[] | undefined, groundAt: (x: number, z: number) => number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const m = new Mesher();
  const extra: THREE.BufferGeometry[] = [];
  let flagTex: THREE.CanvasTexture | null = null;
  let plaqueTex: THREE.CanvasTexture | null = null;
  const flags: THREE.Mesh[] = [];
  for (const L of list) {
    const kind = L[0];
    if (kind === 'eglise') {
      const [, , x, z, hu, hv, ang, wall, top] = L as [string, number, number, number, number, number, number, number, number];
      const g = groundAt(x, z);
      steeple(m, x, z, hu, hv, ang, g - 1.5, g + wall, g + top);
    } else if (kind === 'eau') {
      const [, x, z, r, h] = L as [string, number, number, number, number];
      extra.push(waterTower(x, z, r, h, groundAt(x, z)));
    } else if (kind === 'mairie') {
      const [, bi, x, z, nx, nz] = L as [string, number, number, number, number, number];
      const b = buildings?.[bi];
      const eave = b ? (b.eave ?? b.h) : 6;
      const g = groundAt(x, z);
      flagTex ??= canvasTex(96, 64, (c) => {
        c.fillStyle = '#1f3f8f';
        c.fillRect(0, 0, 32, 64);
        c.fillStyle = '#f4f4f2';
        c.fillRect(32, 0, 32, 64);
        c.fillStyle = '#d6343a';
        c.fillRect(64, 0, 32, 64);
      });
      plaqueTex ??= canvasTex(512, 112, (c) => {
        c.fillStyle = '#efe7d6';
        c.fillRect(0, 0, 512, 112);
        c.strokeStyle = '#8a7a5c';
        c.lineWidth = 6;
        c.strokeRect(6, 6, 500, 100);
        c.fillStyle = '#2b2a28';
        c.font = 'bold 72px Georgia, serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('MAIRIE', 256, 60);
      });
      // Plaque au-dessus de la porte, à 0,06 m du mur, tournée vers la route.
      const yaw = Math.atan2(nx, nz);
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.57), new THREE.MeshLambertMaterial({ map: plaqueTex }));
      plaque.position.set(x + nx * 0.06, g + Math.max(2.4, eave - 1.1), z + nz * 0.06);
      plaque.rotation.y = yaw;
      out.push(plaque);
      // Hampe inclinée vers la route depuis le haut du mur, drapeau tricolore pendant.
      const hy = g + Math.max(3, eave - 0.3);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6), new THREE.MeshLambertMaterial({ color: 0xd9d9d9 }));
      const tilt = 0.7;
      pole.position.set(x + nx * Math.sin(tilt) * 1.1, hy + Math.cos(tilt) * 1.1, z + nz * Math.sin(tilt) * 1.1);
      pole.rotation.order = 'YXZ';
      pole.rotation.y = yaw;
      pole.rotation.x = tilt;
      out.push(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.9, 6, 1), new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide }));
      const tipX = x + nx * Math.sin(tilt) * 2.1;
      const tipZ = z + nz * Math.sin(tilt) * 2.1;
      const tipY = hy + Math.cos(tilt) * 2.1;
      // Drapeau dans le plan de la façade, accroché au bout de la hampe.
      flag.position.set(tipX, tipY - 0.5, tipZ);
      flag.rotation.y = yaw + Math.PI / 2;
      flag.userData.wave = Math.random() * 6;
      flags.push(flag);
      out.push(flag);
    }
  }
  if (m.pos.length) extra.push(m.geometry());
  if (extra.length) {
    const geo = extra.length === 1 ? extra[0] : mergeColored(extra);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.name = 'reperes';
    out.unshift(mesh);
  }
  if (flags.length) {
    // Le drapeau ondule (sommets décalés selon le temps), à l'image près sans coût notable.
    const base = flags.map((f) => Float32Array.from(f.geometry.getAttribute('position').array));
    const g0 = out[0];
    g0.onBeforeRender = () => {
      const t = performance.now() / 1000;
      flags.forEach((f, k) => {
        const p = f.geometry.getAttribute('position');
        const b = base[k];
        for (let i = 0; i < p.count; i++) {
          const u = (b[i * 3] + 0.675) / 1.35;
          p.setZ(i, Math.sin(t * 3.1 + u * 5 + f.userData.wave) * 0.08 * u);
        }
        p.needsUpdate = true;
      });
    };
  }
  return out;
}

function mergeColored(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of gs) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of gs) {
    const p = g.getAttribute('position');
    pos.set(p.array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

export { Mesher };

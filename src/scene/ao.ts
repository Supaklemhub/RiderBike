import * as THREE from 'three';

/**
 * Occlusion ambiante cuite au chargement (0.18.8) : le sol s'assombrit doucement au pied des murs
 * et sous les arbres, là où le ciel est en partie caché. Bandes et disques posés sur le sol, en
 * mélange « multiplier » (rien n'est éclairé ni redessiné dans l'ombre portée), regroupés en un
 * maillage par case de `AO_CELL` m. Pas en qualité basse.
 */
export const AO_CELL = 500; // 0.22.0 : 300 avant (moitié moins d’appels pour ces disques peu coûteux)
/** Hauteur au-dessus du sol calculé (le sol dessiné en diffère de quelques dizaines de cm entre ses sommets). */
const LIFT = 0.3;

let tex: THREE.Texture | null = null;

/** Disque flou : centre sombre, bords et coins blancs (sans effet en multiplication). */
function aoTexture(): THREE.Texture {
  if (tex) return tex;
  const n = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, n, n);
  const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  r.addColorStop(0, 'rgb(160,160,160)');
  r.addColorStop(0.45, 'rgb(190,190,190)');
  r.addColorStop(1, 'rgb(255,255,255)');
  g.fillStyle = r;
  g.fillRect(0, 0, n, n);
  tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function aoMaterial(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({
    map: aoTexture(),
    vertexColors: true,
    transparent: true,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    side: THREE.DoubleSide,
    // 0.22.20 : une seule passe (three dessine sinon les faces arrière puis avant, avec un second
    // programme) ; le mélange multiplicatif ne dépend pas de l'ordre : image identique.
    forceSinglePass: true,
    // Sans tonalité : le blanc doit rester exactement 1 (sinon chaque carré assombrit le sol).
    toneMapped: false,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    // Sans brouillard : multiplié par la couleur du brouillard, le sol lointain virerait au gris.
    fog: false,
  });
  // 0.23.70 : avancé de 0,8 m vers l'œil, en profondeur seulement (même place à l'écran). Là où le
  // sol dessiné passait au-dessus du disque, l'ombre était coupée net (plaques sur les chemins).
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\ngl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.1, 0.8 / length(mvPosition.xyz))), 1.0);',
    );
  };
  mat.customProgramCacheKey = () => 'ao-near1';
  return mat;
}

/** Accumule bandes et disques par case, puis rend les maillages. */
export class AoBuilder {
  private cells = new Map<number, { p: number[]; c: number[]; u: number[] }>();
  constructor(private ground: (x: number, z: number) => number) {}

  private cell(x: number, z: number) {
    const key = Math.floor(x / AO_CELL) * 4096 + Math.floor(z / AO_CELL);
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, (c = { p: [], c: [], u: [] }));
    return c;
  }

  /** Bande au pied d'un mur (contour fermé en x, z à la suite), `w` m de large. */
  footprint(pts: ArrayLike<number>, w = 2.2, k = 0.45): void {
    const m = pts.length / 2;
    if (m < 3) return;
    let area = 0;
    let cx = 0, cz = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      area += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
      cx += pts[i * 2];
      cz += pts[i * 2 + 1];
    }
    const out = area < 0 ? -1 : 1; // côté extérieur de chaque arête (sens des sommets)
    const c = this.cell(cx / m, cz / m);
    const y = (x: number, z: number) => this.ground(x, z) + LIFT;
    const push = (x: number, z: number, v: number, yy = y(x, z)) => {
      c.p.push(x, yy, z);
      c.c.push(v, v, v);
      c.u.push(0, 0);
    };
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.2) continue;
      const nx = ((bz - az) / L) * out, nz = (-(bx - ax) / L) * out;
      const st = Math.max(1, Math.ceil(L / 3));
      for (let s = 0; s < st; s++) {
        const t0 = s / st, t1 = (s + 1) / st;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0;
        const x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        // Deux triangles : pied du mur (k) → extérieur (1). Hauteurs lues une fois par coin.
        const ya = y(x0 + nx * 0.02, z0 + nz * 0.02), yb = y(x1 + nx * 0.02, z1 + nz * 0.02);
        const yc = y(x1 + nx * w, z1 + nz * w), yd = y(x0 + nx * w, z0 + nz * w);
        // 0.22.20 : bande coupée si le sol tombe de plus de `w` m sur sa largeur (falaise).
        if (Math.abs(yd - ya) > w || Math.abs(yc - yb) > w) continue;
        push(x0 + nx * 0.02, z0 + nz * 0.02, k, ya);
        push(x1 + nx * 0.02, z1 + nz * 0.02, k, yb);
        push(x1 + nx * w, z1 + nz * w, 1, yc);
        push(x0 + nx * 0.02, z0 + nz * 0.02, k, ya);
        push(x1 + nx * w, z1 + nz * w, 1, yc);
        push(x0 + nx * w, z0 + nz * w, 1, yd);
      }
      // Coin : éventail vers l'arête suivante (pas de trou aux angles saillants).
      const k2 = (j + 1) % m;
      const cx2 = pts[k2 * 2] - bx, cz2 = pts[k2 * 2 + 1] - bz;
      const L2 = Math.hypot(cx2, cz2) || 1;
      const mx = (cz2 / L2) * out, mz = (-cx2 / L2) * out;
      push(bx, bz, k);
      push(bx + mx * w, bz + mz * w, 1);
      push(bx + nx * w, bz + nz * w, 1);
    }
  }

  /** Disque sous un houppier (rayon `r` m). */
  disc(x: number, z: number, r: number): void {
    // 0.22.20 : rien au bord d'une falaise (Piana : un coin au niveau de la mer, les autres à
    // 550 m, d'où des murs gris translucides dans le ciel) ni sur une pente de plus de 45°.
    const h = [this.ground(x - r, z - r), this.ground(x + r, z - r), this.ground(x + r, z + r), this.ground(x - r, z + r)];
    if (Math.max(...h) - Math.min(...h) > 2 * r) return;
    const c = this.cell(x, z);
    // 0.23.67 : en pente ou sur un sol creux, un seul carré plat flottait à hauteur des yeux (bande
    // sombre en travers des arbres, gravel du Vercors) : il est alors découpé pour suivre le sol.
    const mid = this.ground(x, z);
    const off = Math.max(Math.abs((h[0] + h[2]) / 2 - mid), Math.abs((h[1] + h[3]) / 2 - mid));
    const flat = off < 0.5; // une pente régulière se couvre d'un seul carré
    const n = flat ? 1 : 2;
    const y: number[] = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) y.push(flat ? h[j ? (i ? 2 : 3) : i ? 1 : 0] : this.ground(x + r * ((2 * i) / n - 1), z + r * ((2 * j) / n - 1)));
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        for (const [di, dj] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
          const u = (i + di) / n, v = (j + dj) / n;
          c.p.push(x + r * (2 * u - 1), y[(j + dj) * (n + 1) + i + di] + LIFT + 0.02, z + r * (2 * v - 1));
          c.c.push(1, 1, 1);
          c.u.push(u, v);
        }
      }
    }
  }

  meshes(mat: THREE.Material): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const c of this.cells.values()) {
      if (!c.p.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.p, 3));
      // 0.22.10 : couleurs et uv entre 0 et 1 sur un octet (normalisés).
      g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(c.c, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255)), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(Uint8Array.from(c.u, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255)), 2, true));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = 'occlusion';
      mesh.renderOrder = 1;
      out.push(mesh);
    }
    this.cells.clear();
    return out;
  }
}

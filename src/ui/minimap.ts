// SPDX-License-Identifier: AGPL-3.0-or-later
// Carte de sortie (0.8.15) : photo aérienne IGN autour du cycliste et noms des villages (BD TOPO),
// ou parcours entier sur l'aperçu. Un toucher passe d'une vue à l'autre.
import type { Network } from '../app/roam';
import type { Course } from '../scene/course';
import { fillNoData } from '../app/nodata';

export type MapMode = 'local' | 'parcours';
const KEY = 'riderbike.carte';
/** Demi-largeur de la vue rapprochée (m) et de la photo demandée autour d'elle. */
const VIEW = 1100;
const TILE = 2100;
const TILE_PX = 640;

interface Tile { img: CanvasImageSource; x: number; z: number }

/** Couleur de pente (même échelle que le profil). */
type GradeColor = (g: number) => string;

/** Photo IGN dont le blanc du large (hors couverture) est repeint couleur mer ; l'image seule en cas d'échec. */
function seaFilled(img: HTMLImageElement): CanvasImageSource {
  try {
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height);
    if (!fillNoData(d.data, cv.width, cv.height)) return img;
    g.putImageData(d, 0, 0);
    return cv;
  } catch {
    return img;
  }
}

export class MiniMap {
  mode: MapMode = localStorage.getItem(KEY) === 'parcours' ? 'parcours' : 'local';
  private tile: Tile | null = null;
  private loading = false;
  private failedAt = -1e9;
  private apercu: HTMLImageElement | null = null;
  private bounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  /** Balade (0.12.0) : réseau de la zone (boîte de chaque arête : x0, z0, x1, z1) et trace parcourue. */
  private net: Network | null = null;
  private boxes = new Float32Array(0);
  trail: number[] = [];

  constructor(private c: Course, private gradeColor: GradeColor) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < c.n; i += 10) {
      minX = Math.min(minX, c.x[i]); maxX = Math.max(maxX, c.x[i]);
      minZ = Math.min(minZ, c.z[i]); maxZ = Math.max(maxZ, c.z[i]);
    }
    this.bounds = { minX, maxX, minZ, maxZ };
    if (c.real) {
      const img = new Image();
      img.onload = () => (this.apercu = img);
      img.src = `${import.meta.env.BASE_URL}parcours/${c.real.id}/apercu.jpg`;
    }
  }

  /** Balade : routes de la zone dessinées sous le tronçon ; vue d'ensemble = toute la zone. */
  setNetwork(net: Network): void {
    this.net = net;
    this.boxes = new Float32Array(net.edges.length * 4);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    net.edges.forEach((e, k) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < e.pts.length; i += 2) {
        x0 = Math.min(x0, e.pts[i]); x1 = Math.max(x1, e.pts[i]);
        z0 = Math.min(z0, e.pts[i + 1]); z1 = Math.max(z1, e.pts[i + 1]);
      }
      this.boxes.set([x0, z0, x1, z1], k * 4);
      minX = Math.min(minX, x0); maxX = Math.max(maxX, x1);
      minZ = Math.min(minZ, z0); maxZ = Math.max(maxZ, z1);
    });
    this.bounds = { minX, maxX, minZ, maxZ };
  }

  toggle(): void {
    this.mode = this.mode === 'local' ? 'parcours' : 'local';
    localStorage.setItem(KEY, this.mode);
  }

  /** Repère du relief : x, z (m) ↔ longitude, latitude (emprise de la grille). */
  private lon(x: number): number {
    const r = this.c.real!;
    return r.emprise[0] + ((x - r.relief.x0) / ((r.relief.nx - 1) * r.relief.maille)) * (r.emprise[2] - r.emprise[0]);
  }
  private lat(z: number): number {
    const r = this.c.real!;
    return r.emprise[3] - ((z - r.relief.z0) / ((r.relief.nz - 1) * r.relief.maille)) * (r.emprise[3] - r.emprise[1]);
  }
  /** Aperçu (photo du parcours entier) : position en pixels d'un point x, z. */
  private apercuPx(x: number, z: number): [number, number] {
    const r = this.c.real!;
    const a = this.apercu!;
    return [((x - r.relief.x0) / ((r.relief.nx - 1) * r.relief.maille)) * a.width, ((z - r.relief.z0) / ((r.relief.nz - 1) * r.relief.maille)) * a.height];
  }

  /** Photo aérienne IGN (WMS) autour de x, z ; redemandée quand le cycliste approche de son bord. */
  private fetchTile(x: number, z: number): void {
    if (!this.c.real || this.loading || performance.now() - this.failedAt < 60000) return;
    const t = this.tile;
    if (t && Math.abs(x - t.x) < TILE - VIEW - 250 && Math.abs(z - t.z) < TILE - VIEW - 250) return;
    const cx = Math.round(x / 250) * 250;
    const cz = Math.round(z / 250) * 250;
    const url =
      'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS&STYLES=' +
      `&CRS=EPSG:4326&BBOX=${this.lat(cz + TILE)},${this.lon(cx - TILE)},${this.lat(cz - TILE)},${this.lon(cx + TILE)}` +
      `&WIDTH=${TILE_PX}&HEIGHT=${TILE_PX}&FORMAT=image/jpeg`;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    this.loading = true;
    img.onload = () => {
      this.tile = { img: seaFilled(img), x: cx, z: cz };
      this.loading = false;
    };
    img.onerror = () => {
      this.loading = false;
      this.failedAt = performance.now();
    };
    img.src = url;
  }

  draw(cv: HTMLCanvasElement, p: { x: number; z: number; dx: number; dz: number }): void {
    const g = cv.getContext('2d');
    if (!g) return;
    const S = cv.width;
    const c = this.c;
    const local = this.mode === 'local' && !!c.real;
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.roundRect(0, 0, S, S, S * 0.12);
    g.clip();
    g.fillStyle = 'rgba(10,14,18,.6)';
    g.fillRect(0, 0, S, S);
    // Échelle et centre : autour du cycliste (vue rapprochée) ou parcours entier.
    let k: number;
    let cx: number;
    let cz: number;
    if (local) {
      k = S / (2 * VIEW);
      cx = p.x;
      cz = p.z;
      this.fetchTile(p.x, p.z);
    } else {
      const b = this.bounds;
      k = (S * 0.84) / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
      cx = (b.minX + b.maxX) / 2;
      cz = (b.minZ + b.maxZ) / 2;
    }
    const X = (x: number) => S / 2 + (x - cx) * k;
    const Z = (z: number) => S / 2 + (z - cz) * k;
    // Fond : photo rapprochée, sinon l'aperçu recadré.
    const t = this.tile;
    if (local && t && Math.abs(p.x - t.x) < TILE && Math.abs(p.z - t.z) < TILE) {
      g.drawImage(t.img, X(t.x - TILE), Z(t.z - TILE), 2 * TILE * k, 2 * TILE * k);
    } else if (c.real && this.apercu) {
      const [ax0, az0] = this.apercuPx(cx - S / 2 / k, cz - S / 2 / k);
      const [ax1, az1] = this.apercuPx(cx + S / 2 / k, cz + S / 2 / k);
      g.drawImage(this.apercu, ax0, az0, ax1 - ax0, az1 - az0, 0, 0, S, S);
    }
    if (c.real) {
      g.fillStyle = 'rgba(0,0,0,.14)';
      g.fillRect(0, 0, S, S);
    }
    // Balade : routes de la zone (chemins plus pâles), puis la trace déjà parcourue.
    if (this.net) {
      const half = S / 2 / k;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const kind of [1, 0]) {
        g.strokeStyle = kind ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.55)';
        g.lineWidth = S * (local ? (kind ? 0.008 : 0.013) : 0.005);
        g.beginPath();
        this.net.edges.forEach((e, n) => {
          if (e.kind !== kind) return;
          const b = this.boxes;
          if (b[n * 4 + 2] < cx - half || b[n * 4] > cx + half || b[n * 4 + 3] < cz - half || b[n * 4 + 1] > cz + half) return;
          g.moveTo(X(e.pts[0]), Z(e.pts[1]));
          for (let i = 2; i < e.pts.length; i += 2) g.lineTo(X(e.pts[i]), Z(e.pts[i + 1]));
        });
        g.stroke();
      }
      const tr = this.trail;
      if (tr.length >= 4) {
        g.strokeStyle = 'rgba(255,164,119,.95)';
        g.lineWidth = S * (local ? 0.02 : 0.014);
        g.beginPath();
        g.moveTo(X(tr[0]), Z(tr[1]));
        for (let i = 2; i < tr.length; i += 2) g.lineTo(X(tr[i]), Z(tr[i + 1]));
        g.lineTo(X(p.x), Z(p.z));
        g.stroke();
      }
    }
    // Tracé : liseré sombre puis couleur de la pente.
    const step = local ? 3 : 10;
    const last = c.closed ? c.n : c.n - step;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,.55)';
    g.lineWidth = S * (local ? 0.04 : 0.05);
    g.beginPath();
    for (let i = 0; i <= last; i += step) {
      const j = i % c.n;
      if (i === 0) g.moveTo(X(c.x[j]), Z(c.z[j]));
      else g.lineTo(X(c.x[j]), Z(c.z[j]));
    }
    g.stroke();
    g.lineWidth = S * (local ? 0.022 : 0.032);
    for (let i = 0; i < last; i += step) {
      const j = (i + step) % c.n;
      const x0 = X(c.x[i]);
      const z0 = Z(c.z[i]);
      if (local && (x0 < -20 || x0 > S + 20 || z0 < -20 || z0 > S + 20)) continue;
      g.strokeStyle = this.gradeColor(c.grade[i]);
      g.beginPath();
      g.moveTo(x0, z0);
      g.lineTo(X(c.x[j]), Z(c.z[j]));
      g.stroke();
    }
    // Noms des lieux : les plus importants d'abord, sans chevauchement.
    const lieux = c.real?.lieux ?? [];
    if (lieux.length) {
      const maxImp = local ? 5 : 2;
      const fs = Math.round(S * (local ? 0.058 : 0.062));
      g.font = `700 ${fs}px system-ui, -apple-system, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const used: [number, number, number, number][] = [[S / 2 - S * 0.08, S / 2 - S * 0.08, S / 2 + S * 0.08, S / 2 + S * 0.08]];
      let shown = 0;
      for (const [nom, x, z, imp] of lieux) {
        if (imp > maxImp || shown >= (local ? 7 : 6)) continue;
        const px = X(x);
        const pz = Z(z);
        const w = g.measureText(nom).width;
        const box: [number, number, number, number] = [px - w / 2 - 3, pz - fs * 0.7, px + w / 2 + 3, pz + fs * 0.7];
        if (box[0] < 2 || box[2] > S - 2 || box[1] < 2 || box[3] > S - 2) continue;
        if (used.some((u) => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1])) continue;
        used.push(box);
        shown++;
        const big = imp <= 2;
        g.lineWidth = Math.max(2, fs * 0.28);
        g.strokeStyle = 'rgba(0,0,0,.8)';
        g.fillStyle = big ? '#fff' : 'rgba(255,255,255,.88)';
        g.strokeText(nom, px, pz);
        g.fillText(nom, px, pz);
      }
    }
    // Cycliste : flèche dans le sens de la marche.
    g.save();
    g.translate(X(p.x), Z(p.z));
    g.rotate(Math.atan2(p.dz, p.dx));
    g.fillStyle = '#fff';
    g.strokeStyle = '#000';
    g.lineWidth = Math.max(2, S * 0.01);
    g.beginPath();
    g.moveTo(S * 0.07, 0);
    g.lineTo(-S * 0.045, S * 0.042);
    g.lineTo(-S * 0.045, -S * 0.042);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    // Nord (vue rapprochée).
    if (local) {
      g.font = `800 ${Math.round(S * 0.055)}px system-ui, sans-serif`;
      g.fillStyle = 'rgba(255,255,255,.85)';
      g.textAlign = 'center';
      g.fillText('N', S * 0.9, S * 0.1);
    }
    g.restore();
  }
}

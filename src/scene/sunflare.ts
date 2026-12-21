// RiderBike — soleil (0.13.9) : halo additif posé à 7 km dans la direction du soleil, caché par ce
// qui passe devant (arbres, maisons) grâce au test de profondeur ; reflets d'objectif le long de la
// ligne soleil → centre de l'image, plus forts quand on roule face au soleil. Sans relecture de
// l'image (le Lensflare de three copie l'image deux fois par rendu). Textures dessinées ici.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

function glow(size: number, stops: [number, string][]): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function ring(size: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  gr.addColorStop(0.9, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SUN_D = 7000;

export class SunFlare {
  readonly object = new THREE.Group();
  private core: THREE.Sprite;
  private ghosts: { s: THREE.Sprite; at: number; size: number; a: number }[] = [];
  private v = new THREE.Vector3();
  private q = new THREE.Vector3();

  constructor() {
    const core = glow(256, [
      [0, 'rgba(255,255,250,1)'],
      [0.05, 'rgba(255,252,240,1)'],
      [0.12, 'rgba(255,240,205,0.55)'],
      [0.35, 'rgba(255,220,170,0.16)'],
      [1, 'rgba(255,200,140,0)'],
    ]);
    const disc = glow(64, [
      [0, 'rgba(255,255,255,0.55)'],
      [0.7, 'rgba(255,255,255,0.3)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    const rg = ring(128);
    const sprite = (tex: THREE.Texture, col: number, depth: boolean) => {
      const m = new THREE.SpriteMaterial({ map: tex, color: col, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: depth, transparent: true, fog: false, toneMapped: false });
      const sp = new THREE.Sprite(m);
      sp.frustumCulled = false;
      sp.renderOrder = depth ? 20 : 31;
      this.object.add(sp);
      return sp;
    };
    this.core = sprite(core, 0xffffff, true);
    // Reflets : position le long de la ligne (0 soleil, 1 centre, au-delà de l'autre côté).
    const g = (tex: THREE.Texture, col: number, at: number, size: number, a: number) => this.ghosts.push({ s: sprite(tex, col, false), at, size, a });
    g(disc, 0x9fc4ff, 0.45, 0.05, 0.35);
    g(rg, 0xffd9a8, 0.7, 0.12, 0.3);
    g(disc, 0xa6ffcf, 0.95, 0.035, 0.3);
    g(disc, 0x88aaff, 1.3, 0.09, 0.22);
    g(rg, 0xffb88a, 1.6, 0.2, 0.18);
    this.object.name = 'soleil';
  }

  /** `power` 0 cache tout (nuit, pluie). */
  update(camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3, power: number): void {
    this.object.visible = power > 0.02;
    if (!this.object.visible) return;
    const cam = camera.position;
    camera.updateMatrixWorld();
    this.core.position.copy(cam).addScaledVector(sunDir, SUN_D);
    // Halo d'environ 34° de large, plus serré quand le soleil est bas (lumière plus douce).
    this.core.scale.setScalar(SUN_D * 0.6 * (0.6 + 0.4 * power));
    (this.core.material as THREE.SpriteMaterial).opacity = Math.min(1, power);
    // Reflets : seulement si le soleil est devant et à l'image.
    this.v.copy(this.core.position).project(camera);
    const inView = this.v.z < 1 && Math.abs(this.v.x) < 1.15 && Math.abs(this.v.y) < 1.15;
    const facing = inView ? Math.max(0, 1 - Math.hypot(this.v.x, this.v.y) / 1.3) : 0;
    const d = 40;
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d;
    for (const gh of this.ghosts) {
      gh.s.visible = facing > 0.01;
      if (!gh.s.visible) continue;
      // Point de la ligne en coordonnées de l'écran, remis à 40 m devant l'objectif.
      this.q.set(this.v.x * (1 - gh.at), this.v.y * (1 - gh.at), 0.5).unproject(camera).sub(cam).normalize().multiplyScalar(d).add(cam);
      gh.s.position.copy(this.q);
      gh.s.scale.setScalar(gh.size * halfH * 2);
      (gh.s.material as THREE.SpriteMaterial).opacity = gh.a * facing * power;
    }
  }
}

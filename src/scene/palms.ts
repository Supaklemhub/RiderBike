import * as THREE from 'three';

/** Palmier (stipe et dix palmes retombantes, ≈ 110 triangles), couleurs par sommet. */
export function palmGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [];
  const push = (p: number[], n: number[], c: number[]) => {
    pos.push(...p);
    nrm.push(...n);
    col.push(...c);
  };
  const H = 6.2, seg = 7, rings = 3;
  // Stipe : légèrement plus large au pied, anneaux clairs et sombres.
  for (let k = 0; k < rings; k++) {
    const y0 = (k / rings) * H, y1 = ((k + 1) / rings) * H;
    const r0 = 0.24 - 0.08 * (k / rings), r1 = 0.24 - 0.08 * ((k + 1) / rings);
    const c = k % 2 ? [0.2, 0.15, 0.1] : [0.24, 0.18, 0.12];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const P = (r: number, a: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
      const N = (a: number) => [Math.cos(a), 0, Math.sin(a)];
      push(P(r0, a0, y0), N(a0), c); push(P(r1, a0, y1), N(a0), c); push(P(r1, a1, y1), N(a1), c);
      push(P(r0, a0, y0), N(a0), c); push(P(r1, a1, y1), N(a1), c); push(P(r0, a1, y0), N(a1), c);
    }
  }
  // Palmes : bandes courbées qui s'élèvent puis retombent, pointues au bout.
  for (let f = 0; f < 10; f++) {
    const a = (f / 10) * Math.PI * 2 + (f % 3) * 0.13;
    const dx = Math.cos(a), dz = Math.sin(a);
    const len = 2.6 + (f % 4) * 0.22, lift = f % 2 ? 1.15 : 0.6;
    const at = (t: number) => ({ r: len * t, y: H + lift * 2.2 * t - (lift + 1.3) * t * t * 1.5, w: 0.42 * Math.sin(Math.PI * (0.12 + 0.88 * t)) });
    const g = f % 2 ? [0.07, 0.17, 0.04] : [0.1, 0.22, 0.05];
    for (let s = 0; s < 4; s++) {
      const u = at(s / 4), v = at((s + 1) / 4);
      const L = (q: { r: number; y: number; w: number }, side: number) => [dx * q.r - dz * q.w * side, q.y - 0.12 * q.w, dz * q.r + dx * q.w * side];
      const M = (q: { r: number; y: number }) => [dx * q.r, q.y, dz * q.r];
      for (const side of [-1, 1]) {
        const n = [-dz * side * 0.4, 0.92, dx * side * 0.4];
        push(M(u), n, g); push(L(u, side), n, g); push(L(v, side), n, g);
        if (s < 3) { push(M(u), n, g); push(L(v, side), n, g); push(M(v), n, g); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Palmiers par cases de 300 m (élagage hors champ). */
export function buildPalms(spots: { x: number; y: number; z: number; turn: number; s: number }[], shadows: boolean): THREE.InstancedMesh[] {
  const cells = new Map<string, typeof spots>();
  for (const p of spots) {
    const key = `${Math.floor(p.x / 300)},${Math.floor(p.z / 300)}`;
    const l = cells.get(key);
    if (l) l.push(p);
    else cells.set(key, [p]);
  }
  const geo = palmGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  return [...cells.values()].map((list) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, k) => im.setMatrixAt(k, m.compose(new THREE.Vector3(p.x, p.y - 0.1, p.z), q.setFromAxisAngle(up, p.turn), new THREE.Vector3(p.s, p.s, p.s))));
    im.computeBoundingSphere();
    im.castShadow = shadows;
    im.name = 'palmiers';
    return im;
  });
}

// RiderBike — spectateur du public (0.13.8) : corps MakeHuman (CC0) posé os par os et simplifié par
// outils/avatar/spectateur.cjs (5 000 triangles de près, 800 au loin). Les poses des bras sont des
// cibles de morphose (10 par côté) dont les poids sont donnés par instance (`setMorphAt`).
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

export interface SpectatorDims {
  neck: [number, number, number];
  eyes: [number, number, number];
  /** Main gauche levée du porteur de drapeau. */
  flagHand: [number, number, number];
  headBox: { min: [number, number, number]; max: [number, number, number] };
}

/** Cibles par côté, dans l'ordre du fichier ; côté droit = indice + TARGETS.length. */
export const TARGETS = ['mi', 'croise', 'clapO', 'clapF', 'hautA', 'hautB', 'salueA', 'salueB', 'photo', 'drapeau'] as const;
export type Target = (typeof TARGETS)[number];

export interface SpectatorModel {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  dims: SpectatorDims;
}

function parse(buf: ArrayBuffer): { geo: THREE.BufferGeometry; dims: SpectatorDims } {
  const hl = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  let o = 4 + hl;
  const take = <T>(ctor: { new (b: ArrayBuffer): T; BYTES_PER_ELEMENT: number }, n: number): T => {
    const a = new ctor(buf.slice(o, o + n * ctor.BYTES_PER_ELEMENT));
    o += n * ctor.BYTES_PER_ELEMENT;
    return a;
  };
  const m: number = h.vertices;
  if (h.version !== 2 || (h.targets as string[]).join() !== TARGETS.join()) throw new Error('spectateur : version');
  const pos = take(Float32Array, m * 3);
  const n8 = take(Int8Array, m * 3);
  const part = take(Uint8Array, m);
  const head = take(Uint8Array, m);
  const idx = take(Uint16Array, h.triangles * 3);
  const nrm = new Float32Array(m * 3);
  for (let i = 0; i < nrm.length; i++) nrm[i] = n8[i] / 127;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(part), 1));
  geo.setAttribute('aHead', new THREE.BufferAttribute(Float32Array.from(head, (v) => v / 255), 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mp: THREE.BufferAttribute[] = [];
  const mn: THREE.BufferAttribute[] = [];
  const sc: number = h.scale;
  for (const side of [0, 1]) {
    const ids = take(Uint16Array, h.sides[side]);
    for (let t = 0; t < TARGETS.length; t++) {
      const dp = take(Int16Array, ids.length * 3);
      const dn = take(Int8Array, ids.length * 3);
      const P = new Float32Array(m * 3);
      const N = new Float32Array(m * 3);
      ids.forEach((k, j) => {
        for (let c = 0; c < 3; c++) {
          P[k * 3 + c] = dp[j * 3 + c] * sc;
          N[k * 3 + c] = dn[j * 3 + c] / 127 - nrm[k * 3 + c];
        }
      });
      mp.push(new THREE.BufferAttribute(P, 3));
      mn.push(new THREE.BufferAttribute(N, 3));
    }
  }
  geo.morphAttributes.position = mp;
  geo.morphAttributes.normal = mn;
  geo.morphTargetsRelative = true;
  geo.computeBoundingSphere();
  return { geo, dims: h as SpectatorDims };
}

let cache: Promise<SpectatorModel | null> | null = null;

/** Charge les deux niveaux de détail (une seule fois) ; null si un fichier manque. */
export function loadSpectators(): Promise<SpectatorModel | null> {
  if (!cache) {
    const get = (f: string) => fetch(`${import.meta.env.BASE_URL}avatar/${f}`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
    cache = Promise.all([get('spectateur.bin'), get('spectateur-loin.bin')])
      .then(([a, b]) => {
        const n = parse(a);
        return { near: n.geo, far: parse(b).geo, dims: n.dims };
      })
      .catch(() => null);
  }
  return cache;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Poids des cibles d'un spectateur (20 valeurs, gauche puis droite) : attitude `t` (aLook.y),
 * phase, excitation `e` (0 loin du cycliste, 1 tout près), temps. Les bras qui montent passent par la
 * pose « mi » (bras à l'horizontale) pour ne pas traverser l'épaule.
 */
export function spectatorWeights(out: number[], t: number, ph: number, e: number, time: number): void {
  out.fill(0);
  const T = TARGETS.length;
  const ep = smooth(0.12, 0.55, e);
  const id = (n: Target, side: number) => TARGETS.indexOf(n) + side * T;
  const via = (side: number, a: Target, bb: Target, k: number, w = ep) => {
    const mid = w < 0.5 ? w * 2 : 2 - 2 * w;
    const end = Math.max(0, 2 * w - 1);
    out[id('mi', side)] += mid;
    out[id(a, side)] += end * (1 - k);
    out[id(bb, side)] += end * k;
  };
  const osc = (f: number, o: number) => 0.5 + 0.5 * Math.sin(time * f + ph + o);
  if (t < 0.14) {
    out[id('croise', 0)] = 1;
    out[id('croise', 1)] = 1;
  } else if (t < 0.4) {
    const k = osc(9, 0);
    for (const s of [0, 1]) {
      out[id('clapO', s)] = ep * (1 - k);
      out[id('clapF', s)] = ep * k;
    }
  } else if (t < 0.68) {
    via(0, 'hautA', 'hautB', osc(5.5, 0));
    via(1, 'hautA', 'hautB', osc(5.5, 1.7));
  } else if (t < 0.82) {
    via(0, 'salueA', 'salueB', osc(7, 0));
  } else if (t < 0.93) {
    out[id('photo', 0)] = ep;
  } else {
    out[id('drapeau', 0)] = 1;
    via(1, 'hautA', 'hautB', osc(5, 0.5));
  }
}

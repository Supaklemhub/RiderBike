// RiderBike — spectateur du public (0.13.8), tiré du cycliste MakeHuman (CC0).
// Poses calculées os par os (squelette du modèle, peau déformée par ses poids) : pose de repos bras
// le long du corps, puis une série de poses de bras par côté (bras croisés, applaudir, bras levés,
// saluer, téléphone, drapeau…) enregistrées en cibles de morphose clairsemées (seuls les sommets des
// bras bougent). Casquette, cheveux longs et téléphone ajoutés, attachés à leur os. Simplifié par
// meshoptimizer (sommets soudés, mode « Permissive »).
//
// Usage : npm i --prefix <dossier> meshoptimizer@1.3
//         NODE_PATH=<dossier>/node_modules node outils/avatar/spectateur.cjs public/avatar/cycliste.bin <sortie.bin> <triangles>
// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';
const fs = require('fs');
const { MeshoptSimplifier } = require('meshoptimizer');

const [src, dst, tgt] = process.argv.slice(2);
const TARGET = Number(tgt || 5000);

// ---------- lecture du cycliste
const b = fs.readFileSync(src);
const hl = b.readUInt32LE(0);
const h = JSON.parse(b.slice(4, 4 + hl).toString());
let o = 4 + hl;
const take = (Ctor, n) => {
  const a = new Ctor(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + n * Ctor.BYTES_PER_ELEMENT));
  o += n * Ctor.BYTES_PER_ELEMENT;
  return a;
};
const nv0 = h.vertices;
const nt0 = h.triangles;
const pos0 = take(Float32Array, nv0 * 3);
const col0 = take(Uint8Array, nv0 * 3);
const idx0 = take(Uint16Array, nt0 * 3);
const si0 = take(Uint8Array, nv0 * 4);
const sw0 = take(Float32Array, nv0 * 4);
const B = h.bones;
const bid = (n) => {
  const i = B.findIndex((q) => q.name === n);
  if (i < 0) throw new Error(`os ${n} absent`);
  return i;
};

// ---------- algèbre
const sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
const add = (a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => mul(a, 1 / (len(a) || 1));
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const app = (m, a) => [m[0] * a[0] + m[1] * a[1] + m[2] * a[2], m[3] * a[0] + m[4] * a[1] + m[5] * a[2], m[6] * a[0] + m[7] * a[1] + m[8] * a[2]];
const mm = (m, n) => {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = m[i * 3] * n[j] + m[i * 3 + 1] * n[3 + j] + m[i * 3 + 2] * n[6 + j];
  return r;
};
const tr = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
function rotTo(u, v) {
  u = norm(u);
  v = norm(v);
  const k = cross(u, v);
  const s = len(k);
  const c = dot(u, v);
  if (s < 1e-9) return I3.slice();
  const [x, y, z] = mul(k, 1 / s);
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

// ---------- poses : directions bras (épaule → coude) et avant-bras (coude → poignet), côté gauche (+x)
const D = (x, y, z) => norm([x, y, z]);
const POSES = {
  repos: [D(0.13, -1, 0.03), D(0.08, -1, 0.2)],
  mi: [D(1, 0.05, 0.15), D(1, 0.25, 0.3)],
  croise: [D(0.1, -1, 0.32), D(-1, 0.12, 0.35)],
  clapO: [D(0.32, -0.55, 0.8), D(0.15, 0.2, 1)],
  clapF: [D(0.15, -0.55, 0.8), D(-0.62, 0.18, 0.8)],
  hautA: [D(0.4, 1, 0.1), D(0.2, 1, 0.05)],
  hautB: [D(0.62, 0.85, 0.15), D(0.75, 0.7, 0.1)],
  salueA: [D(0.8, 0.45, 0.25), D(0.05, 1, 0.15)],
  salueB: [D(0.8, 0.45, 0.25), D(0.65, 0.75, 0.15)],
  photo: [D(0.15, -0.35, 1), D(-0.22, 0.6, 0.6)],
  drapeau: [D(0.15, 1, 0.05), D(0.05, 1, 0)],
};
const TARGETS = ['mi', 'croise', 'clapO', 'clapF', 'hautA', 'hautB', 'salueA', 'salueB', 'photo', 'drapeau'];
const ARM = /^(upperarm|lowerarm|wrist|finger|metacarpal)/;

// Transformations par os (x → R x + t) pour une pose des deux bras.
function solve(poseL, poseR) {
  const Q = B.map(() => I3);
  for (const [s, sg, p] of [['L', 1, poseL], ['R', -1, poseR]]) {
    const S = B[bid(`upperarm01.${s}`)].head;
    const E = B[bid(`lowerarm01.${s}`)].head;
    const W = B[bid(`wrist.${s}`)].head;
    const m = (v) => [v[0] * sg, v[1], v[2]];
    const Qu = rotTo(sub(E, S), m(p[0]));
    Q[bid(`upperarm01.${s}`)] = Qu;
    // Avant-bras : rotation exprimée avant celle du bras (os intermédiaires sans rotation).
    Q[bid(`lowerarm01.${s}`)] = rotTo(sub(W, E), app(tr(Qu), m(p[1])));
  }
  const G = new Array(B.length);
  for (let i = 0; i < B.length; i++) {
    const hd = B[i].head;
    const L = { R: Q[i], t: sub(hd, app(Q[i], hd)) };
    const par = B[i].parent;
    G[i] = par < 0 ? L : { R: mm(G[par].R, L.R), t: add(app(G[par].R, L.t), G[par].t) };
  }
  return G;
}
const xf = (g, p) => add(app(g.R, p), g.t);

// ---------- pièces ajoutées, attachées à un os
const hb = h.headBox;
const top = hb.max[1];
const cz = (hb.min[2] + hb.max[2]) / 2;
const extra = { pos: [], idx: [], part: [], bone: [] };
function addPiece(P, T, part, bone) {
  const base = extra.pos.length + nv0;
  for (const p of P) extra.pos.push(p);
  for (const t of T) extra.idx.push(t + base);
  for (let i = 0; i < P.length; i++) {
    extra.part.push(part);
    extra.bone.push(bid(bone));
  }
}
// Téléphone : posé dans la main gauche en pose « photo », puis ramené au repère de repos du poignet.
{
  const g = solve(POSES.photo, POSES.repos)[bid('wrist.L')];
  const hand = xf(g, B[bid('finger3-1.L')].head);
  const c = add(hand, [-0.02, 0.03, 0.03]);
  const P = [];
  for (const z of [-0.005, 0.005]) for (const y of [-0.075, 0.075]) for (const x of [-0.037, 0.037]) P.push(add(c, [x, y, z]));
  const back = P.map((p) => app(tr(g.R), sub(p, g.t)));
  const T = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  addPiece(back, T, 10, 'wrist.L');
}
// Casquette : calotte et visière.
{
  const P = [];
  const T = [];
  const R = 14;
  const S = 5;
  for (let j = 0; j <= S; j++) {
    const a = (j / S) * Math.PI * 0.45;
    for (let i = 0; i < R; i++) {
      const t = (i / R) * Math.PI * 2;
      P.push([Math.sin(t) * Math.sin(a) * 0.101, top - 0.085 + Math.cos(a) * 0.094, cz - 0.004 + Math.cos(t) * Math.sin(a) * 0.111]);
    }
  }
  for (let j = 0; j < S; j++) for (let i = 0; i < R; i++) {
    const a = j * R + i;
    const c = j * R + ((i + 1) % R);
    T.push(a, c, a + R, c, c + R, a + R);
  }
  const v0 = P.length;
  P.push([0, top - 0.058, cz + 0.1]);
  for (let i = 0; i <= 8; i++) {
    const t = -Math.PI / 2 + (i / 8) * Math.PI;
    P.push([Math.sin(t) * 0.085, top - 0.062 - Math.cos(t) * 0.012, cz + 0.1 + Math.cos(t) * 0.075]);
  }
  for (let i = 0; i < 8; i++) T.push(v0, v0 + 1 + i, v0 + 2 + i, v0, v0 + 2 + i, v0 + 1 + i);
  addPiece(P, T, 3, 'head');
}
// Cheveux longs : nappe derrière la tête jusqu'aux épaules (deux faces).
{
  const P = [];
  const T = [];
  const R = 10;
  const S = 4;
  for (let j = 0; j <= S; j++) {
    const y = top - 0.06 - (j / S) * 0.27;
    const r = 0.102 - 0.012 * (j / S);
    for (let i = 0; i <= R; i++) {
      const t = Math.PI * 0.5 + (i / R) * Math.PI;
      P.push([Math.sin(t) * r, y, cz - 0.02 + Math.cos(t) * r * 1.05]);
    }
  }
  // Seconde nappe dedans, faces retournées : la chevelure a une épaisseur vue de côté.
  const n1 = P.length;
  for (let k = 0; k < n1; k++) {
    const q = P[k];
    P.push([q[0] * 0.8, q[1], cz - 0.02 + (q[2] - cz + 0.02) * 0.8]);
  }
  for (let j = 0; j < S; j++) for (let i = 0; i < R; i++) {
    const a = j * (R + 1) + i;
    T.push(a, a + R + 1, a + 1, a + 1, a + R + 1, a + R + 2);
    T.push(n1 + a, n1 + a + 1, n1 + a + R + 1, n1 + a + 1, n1 + a + R + 2, n1 + a + R + 1);
  }
  // bas fermé
  for (let i = 0; i < R; i++) {
    const a = S * (R + 1) + i;
    T.push(a, n1 + a, a + 1, a + 1, n1 + a, n1 + a + 1);
  }
  addPiece(P, T, 9, 'head');
}

const NV = nv0 + extra.pos.length;
function skinAll(G) {
  const P = new Float32Array(NV * 3);
  for (let v = 0; v < nv0; v++) {
    const p = [pos0[v * 3], pos0[v * 3 + 1], pos0[v * 3 + 2]];
    let acc = [0, 0, 0];
    let ws = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw0[v * 4 + k];
      if (w <= 0) continue;
      acc = add(acc, mul(xf(G[si0[v * 4 + k]], p), w));
      ws += w;
    }
    P.set(ws > 0 ? mul(acc, 1 / ws) : p, v * 3);
  }
  extra.pos.forEach((p, e) => P.set(xf(G[extra.bone[e]], p), (nv0 + e) * 3));
  return P;
}
const IDX = new Uint32Array(idx0.length + extra.idx.length);
IDX.set(idx0);
IDX.set(extra.idx, idx0.length);
const NT = IDX.length / 3;

// Parties : 0 peau, 1 haut, 2 bas (hanches), 3 casquette, 4 chaussures, 5 cheveux, 6 jambes,
// 7 avant-bras, 8 visage, 9 cheveux longs, 10 téléphone, 11 mains.
const knee = B[bid('lowerleg01.L')].head[1];
const part = new Uint8Array(NV);
const jersey = h.kit.jersey.join(',');
for (let v = 0; v < nv0; v++) {
  const k = `${col0[v * 3]},${col0[v * 3 + 1]},${col0[v * 3 + 2]}`;
  const x = pos0[v * 3];
  const y = pos0[v * 3 + 1];
  let p = 0;
  if (k === jersey) p = 1;
  else if (k === '12,12,15') p = 2;
  else if (k === '10,10,10' || (k === '239,239,237' && y < 0.13)) p = 4;
  else if (k === '239,239,237') p = y < 0.6 ? 6 : 1;
  else if (k === '43,30,20') p = 5;
  else if (k === '17,17,20') p = 11;
  else if (k === '198,142,109') p = y > 1.48 ? 8 : y < knee + 0.08 ? 6 : y < 1.2 && Math.abs(x) > 0.2 ? 7 : 0;
  if (p === 0 && y < 0.9 && Math.abs(x) < 0.2) p = 6;
  // Peau du bras (sous la manche courte) : manche longue possible jusqu'au poignet.
  if (p === 0 || p === 7) {
    let arm = 0;
    for (let k = 0; k < 4; k++) if (/^(upperarm|lowerarm)/.test(B[si0[v * 4 + k]].name)) arm += sw0[v * 4 + k];
    if (arm > 0.5) p = 7;
  }
  part[v] = p;
}
extra.part.forEach((p, e) => (part[nv0 + e] = p));

// Poids de la tête (tourner la tête vers le cycliste).
const headW = new Uint8Array(NV);
for (let v = 0; v < nv0; v++) {
  let w = 0;
  for (let k = 0; k < 4; k++) {
    const n = B[si0[v * 4 + k]].name;
    if (n === 'head' || n === 'neck03') w += sw0[v * 4 + k];
    else if (n === 'neck02') w += 0.5 * sw0[v * 4 + k];
  }
  headW[v] = Math.round(Math.min(1, w) * 255);
}
extra.part.forEach((p, e) => (headW[nv0 + e] = p === 10 ? 0 : 255));

// Côté de chaque sommet : bras gauche (1), droit (−1).
const sideOf = new Int8Array(NV);
for (let v = 0; v < nv0; v++) for (let k = 0; k < 4; k++) {
  const n = B[si0[v * 4 + k]].name;
  if (sw0[v * 4 + k] > 0 && ARM.test(n)) sideOf[v] = n.endsWith('.L') ? 1 : -1;
}
extra.part.forEach((p, e) => p === 10 && (sideOf[nv0 + e] = 1));

// Sommets soudés (même position de repos) : normales lisses et simplification.
const weld = new Int32Array(NV);
{
  const seen = new Map();
  for (let v = 0; v < NV; v++) {
    const p = v < nv0 ? [pos0[v * 3], pos0[v * 3 + 1], pos0[v * 3 + 2]] : extra.pos[v - nv0];
    const k = p.map((x) => Math.round(x * 1e4)).join();
    const w = seen.get(k);
    weld[v] = w === undefined ? v : w;
    if (w === undefined) seen.set(k, v);
  }
}
const IW = new Uint32Array(IDX.length);
for (let i = 0; i < IDX.length; i++) IW[i] = weld[IDX[i]];

function normals(P) {
  const N = new Float32Array(NV * 3);
  for (let t = 0; t < NT; t++) {
    const [a, c, d] = [IW[t * 3], IW[t * 3 + 1], IW[t * 3 + 2]];
    const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]];
    const n = cross(sub([P[c * 3], P[c * 3 + 1], P[c * 3 + 2]], pa), sub([P[d * 3], P[d * 3 + 1], P[d * 3 + 2]], pa));
    for (const q of [a, c, d]) for (let k = 0; k < 3; k++) N[q * 3 + k] += n[k];
  }
  for (let v = 0; v < NV; v++) {
    const w = weld[v];
    const l = Math.hypot(N[w * 3], N[w * 3 + 1], N[w * 3 + 2]) || 1;
    for (let k = 0; k < 3; k++) N[v * 3 + k] = N[w * 3 + k] / l;
  }
  return N;
}

// ---------- poses
const base = skinAll(solve(POSES.repos, POSES.repos));
const baseN = normals(base);
const poses = { L: [], R: [] };
for (const name of TARGETS) {
  const pl = skinAll(solve(POSES[name], POSES.repos));
  const pr = skinAll(solve(POSES.repos, POSES[name]));
  poses.L.push({ P: pl, N: normals(pl) });
  poses.R.push({ P: pr, N: normals(pr) });
}
const flagG = solve(POSES.drapeau, POSES.repos)[bid('wrist.L')];
const flagHand = xf(flagG, B[bid('finger3-1.L')].head);

// ---------- simplification et écriture
MeshoptSimplifier.ready.then(() => {
  const attr = new Float32Array(NV * 2);
  for (let v = 0; v < NV; v++) {
    attr[v * 2] = part[v] * 0.5;
    attr[v * 2 + 1] = sideOf[v] * 0.5;
  }
  const [res, err] = MeshoptSimplifier.simplifyWithAttributes(IW, base, 3, attr, 2, [0.3, 0.3], null, Math.min(NT, TARGET) * 3, 0.6, ['Permissive']);
  const map = new Int32Array(NV).fill(-1);
  const keep = [];
  for (const i of res) if (map[i] < 0) {
    map[i] = keep.length;
    keep.push(i);
  }
  const m = keep.length;
  const tri = res.length / 3;
  if (m > 65535) throw new Error('trop de sommets');
  const ids = { L: [], R: [] };
  keep.forEach((v, k) => {
    if (sideOf[v] > 0) ids.L.push(k);
    if (sideOf[v] < 0) ids.R.push(k);
  });
  const r4 = (a) => a.map((x) => +x.toFixed(4));
  const header = {
    version: 2,
    licence: 'CC0 (MakeHuman), posé et simplifié par RiderBike',
    vertices: m,
    triangles: tri,
    targets: TARGETS,
    sides: [ids.L.length, ids.R.length],
    scale: 1 / 16000,
    neck: r4(B[bid('neck02')].head),
    eyes: r4(h.eyeL),
    flagHand: r4(flagHand),
    headBox: h.headBox,
  };
  const out = [];
  const hj = Buffer.from(JSON.stringify(header));
  const lb = Buffer.alloc(4);
  lb.writeUInt32LE(hj.length, 0);
  out.push(lb, hj);
  const push = (a) => out.push(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  const q8 = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
  const pf = new Float32Array(m * 3);
  const nf = new Int8Array(m * 3);
  const pu = new Uint8Array(m);
  const hw = new Uint8Array(m);
  keep.forEach((v, k) => {
    pf.set(base.subarray(v * 3, v * 3 + 3), k * 3);
    for (let c = 0; c < 3; c++) nf[k * 3 + c] = q8(baseN[v * 3 + c]);
    pu[k] = part[v];
    hw[k] = headW[v];
  });
  const ix = new Uint16Array(res.length);
  for (let i = 0; i < res.length; i++) ix[i] = map[res[i]];
  for (const a of [pf, nf, pu, hw, ix]) push(a);
  let maxd = 0;
  for (const s of ['L', 'R']) {
    push(new Uint16Array(ids[s]));
    for (const pose of poses[s]) {
      const dp = new Int16Array(ids[s].length * 3);
      const dn = new Int8Array(ids[s].length * 3);
      ids[s].forEach((k, j) => {
        const v = keep[k];
        for (let c = 0; c < 3; c++) {
          const d = pose.P[v * 3 + c] - base[v * 3 + c];
          maxd = Math.max(maxd, Math.abs(d));
          dp[j * 3 + c] = Math.round(d * 16000);
          dn[j * 3 + c] = q8(pose.N[v * 3 + c]);
        }
      });
      push(dp);
      push(dn);
    }
  }
  const buf = Buffer.concat(out);
  fs.writeFileSync(dst, buf);
  console.log(`${dst} : ${m} sommets, ${tri} triangles (erreur ${err.toFixed(4)}), bras ${ids.L.length}/${ids.R.length}, écart max ${maxd.toFixed(3)} m, ${buf.length} octets`);
});

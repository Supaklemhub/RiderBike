#!/usr/bin/env python3
# RiderBike — fabrique le cycliste à partir des ressources MakeHuman (CC0).
#
# Entrée : une copie du dépôt makehumancommunity/makehuman (dossier makehuman/data).
# Sortie : public/avatar/cycliste.bin (en-tête JSON + tableaux binaires), lu par src/scene/avatar.ts.
#
#   python3 outils/avatar/construire_avatar.py <chemin>/makehuman/data public/avatar/cycliste.bin
#
# Corps : homme jeune, mince et musclé (cibles « macrodetails » mélangées).
# Squelette : réduit aux os utiles au pédalage ; les poids des os supprimés passent à leur parent conservé.
# Tenue : couleurs par sommet (maillot, cuissard, gants, chaussettes, chaussures) d'après les poids et la position.
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
import struct
import sys

import numpy as np

DATA = sys.argv[1]
OUT = sys.argv[2]

# ---------------------------------------------------------------- maillage de base
verts = []
faces = []  # (groupe, [indices])
group = None
for line in open(f'{DATA}/3dobjs/base.obj'):
    if line.startswith('v '):
        verts.append([float(t) for t in line.split()[1:4]])
    elif line.startswith('g '):
        group = line.split()[1]
    elif line.startswith('f '):
        faces.append((group, [int(t.split('/')[0]) - 1 for t in line.split()[1:]]))
V = np.array(verts, dtype=np.float64)


def target(name, w):
    if w == 0:
        return
    for line in open(f'{DATA}/targets/{name}'):
        if line.startswith('#') or not line.strip():
            continue
        t = line.split()
        V[int(t[0])] += w * np.array([float(t[1]), float(t[2]), float(t[3])])


# Homme jeune ; musculature 0,7 (entre moyenne et forte), poids 0,35 (entre minimal et moyen).
muscle = {'averagemuscle': 0.6, 'maxmuscle': 0.4}
weight = {'minweight': 0.3, 'averageweight': 0.7}
for m, wm in muscle.items():
    for p, wp in weight.items():
        target(f'macrodetails/universal-male-young-{m}-{p}.target', wm * wp)
target('macrodetails/caucasian-male-young.target', 1.0)

# ---------------------------------------------------------------- squelette réduit
skel = json.load(open(f'{DATA}/rigs/default.mhskel'))
bones = skel['bones']
joints = skel['joints']


def joint(name):
    return V[joints[name]].mean(axis=0)


SIDE = ['clavicle', 'shoulder01', 'upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist',
        'pelvis', 'upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02', 'foot']
KEEP = ['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'neck02', 'neck03', 'head']
FINGERS = [f'finger{f}-{k}' for f in range(1, 6) for k in range(1, 4)]
KEEP += [f'{b}.{s}' for s in 'LR' for b in SIDE + FINGERS]
index = {b: i for i, b in enumerate(KEEP)}


def kept(b):
    while b not in index:
        b = bones[b]['parent']
    return b


wts = json.load(open(f'{DATA}/rigs/{skel["weights_file"]}'))['weights']
nv = len(V)
infl = [dict() for _ in range(nv)]
for b, lst in wts.items():
    k = index[kept(b)]
    for v, w in lst:
        infl[v][k] = infl[v].get(k, 0) + w

# ---------------------------------------------------------------- corps seul (sans géométrie d'aide)
body = [f for g, f in faces if g == 'body']
used = sorted({v for f in body for v in f})
remap = {v: i for i, v in enumerate(used)}
tris = []
for f in body:
    r = [remap[v] for v in f]
    for k in range(1, len(r) - 1):
        tris.append((r[0], r[k], r[k + 1]))
P = V[used] * 0.1  # décimètres → mètres
# Pieds au sol, centré.
P[:, 1] -= P[:, 1].min()

skin_idx = np.zeros((len(used), 4), dtype=np.uint8)
skin_w = np.zeros((len(used), 4), dtype=np.float32)
for i, v in enumerate(used):
    items = sorted(infl[v].items(), key=lambda t: -t[1])[:4]
    tot = sum(w for _, w in items) or 1
    for k, (b, w) in enumerate(items):
        skin_idx[i, k] = b
        skin_w[i, k] = w / tot
    if not items:
        skin_idx[i, 0] = index['root']
        skin_w[i, 0] = 1

shift = V[used].min(axis=0)[1] * 0.1
heads = {b: (joint(bones[b]['head']) * 0.1 - [0, shift, 0]) for b in KEEP}
tails = {b: (joint(bones[b]['tail']) * 0.1 - [0, shift, 0]) for b in KEEP}

# ---------------------------------------------------------------- tenue (couleurs par sommet)
dom = skin_idx[:, 0]
name = [KEEP[d] for d in dom]
J = lambda b: heads[b]
knee = J('lowerleg01.L')[1]
hip = J('upperleg01.L')[1]
ankle = J('foot.L')[1]
wrist = J('wrist.L')
waist = J('spine04')[1]
neckb = J('neck01')[1]
neck_x, neck_z = J('neck02')[0], J('neck02')[2]
sh_l = J('upperarm01.L')
elbow_l = J('lowerarm01.L')

SKIN = (0.78, 0.56, 0.43)
JERSEY = (0.09, 0.30, 0.64)
JERSEY_DARK = (0.05, 0.15, 0.34)
WHITE = (0.94, 0.94, 0.93)
BIB = (0.05, 0.05, 0.06)
GLOVE = (0.07, 0.07, 0.08)
SOLE = (0.04, 0.04, 0.04)
HAIR = (0.17, 0.12, 0.08)
eye = (joint('eye.L____head') + joint('eye.R____head')) * 0.05 - [0, shift, 0]
wrist_l = J('wrist.L')
arm_vec = wrist_l - sh_l
arm_len2 = float(np.dot(arm_vec, arm_vec))
t_elbow = float(np.dot(elbow_l - sh_l, arm_vec)) / arm_len2
t_glove = 1 - 0.03 / np.sqrt(arm_len2)


def region(b):
    if b in ('foot', 'lowerleg01', 'lowerleg02', 'upperleg02'):
        return 'jambe'
    if b in ('upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist') or b.startswith('finger'):
        return 'bras'
    if b.startswith('neck'):
        return 'cou'
    if b == 'head':
        return 'tete'
    return 'tronc'


def classify(p, reg):
    """Couleur de la tenue en un point (pose de repos), selon la zone du corps.
    Les limites sont des surfaces simples (plans, distance le long du bras) :
    les triangles qui les traversent sont ensuite découpés pour un bord net."""
    x, y, z = p
    sgn = 1 if x >= 0 else -1
    if reg == 'jambe':
        if y < ankle + 0.02:
            return SOLE if y < 0.02 else WHITE  # chaussure
        if y < ankle + 0.14:
            return WHITE  # chaussette
        return SKIN if y < knee + 0.08 else BIB
    if reg == 'tronc' and y < neckb - 0.01:
        return BIB if y < waist + 0.03 else JERSEY
    if reg == 'bras':
        sh = sh_l * [sgn, 1, 1]
        t = np.dot(p - sh, arm_vec * [sgn, 1, 1]) / arm_len2
        if t < 0.5 * t_elbow:
            return JERSEY
        if t < 0.58 * t_elbow:
            return WHITE  # bord de manche
        return GLOVE if t > t_glove else SKIN
    if reg in ('cou', 'tronc', 'tete') and y > neckb - 0.01 and y < neckb + 0.09:
        # Col rond, plus bas devant : peau au-dessus du col, près de l'axe du cou. Même règle
        # pour le cou, le tronc et le bas de la tête (sinon la limite suit les os, en dents).
        r = np.hypot(x - neck_x, (z - neck_z) * 0.85)
        front = min(1.0, max(0.0, (z - neck_z) / 0.06))
        collar = neckb + 0.014 - 0.022 * front
        if reg != 'tete' or y < collar + 0.01:
            return SKIN if (y > collar and r < 0.092) else JERSEY
    if reg == 'cou':
        return JERSEY
    if reg == 'tronc':
        return JERSEY
    # Cheveux courts : ligne de front arrondie, qui descend doucement sur les tempes puis la nuque.
    back = min(1.0, max(0.0, (eye[2] - 0.02 - z) / 0.13))
    side = min(1.0, max(0.0, (abs(x) - 0.035) / 0.035))
    line = eye[1] + 0.075 - 0.02 * side * side * (3 - 2 * side) - 0.13 * back * back * (3 - 2 * back)
    # Oreilles en peau (petite zone arrondie autour du conduit).
    ear = np.hypot((y - (eye[1] - 0.005)) / 0.035, (z - (eye[2] - 0.095)) / 0.025)
    if abs(x) > 0.066 and ear < 1:
        return SKIN
    return HAIR if y > line else SKIN


regs = [region(n.split('.')[0]) for n in name]
cols = [classify(P[i], regs[i]) for i in range(len(used))]

# ------------------------------------------------ découpe des triangles le long des limites
pos = [P[i] for i in range(len(used))]
wts = [{int(skin_idx[i, k]): float(skin_w[i, k]) for k in range(4) if skin_w[i, k] > 0} for i in range(len(used))]
vreg = list(regs)


def crossing(a, b):
    """Point de changement de couleur sur l'arête a-b (dichotomie, sens canonique)."""
    if a > b:
        a, b = b, a
    ca = cols[a]
    lo, hi = 0.0, 1.0
    for _ in range(18):
        m = (lo + hi) / 2
        if classify(pos[a] * (1 - m) + pos[b] * m, vreg[a]) == ca:
            lo = m
        else:
            hi = m
    return a, b, (lo + hi) / 2


cut_cache = {}


def cut_vertex(a, b, colour):
    a2, b2, t = crossing(a, b)
    key = (a2, b2, colour)
    if key not in cut_cache:
        w = {}
        for bone, v in wts[a2].items():
            w[bone] = w.get(bone, 0) + v * (1 - t)
        for bone, v in wts[b2].items():
            w[bone] = w.get(bone, 0) + v * t
        pos.append(pos[a2] * (1 - t) + pos[b2] * t)
        wts.append(w)
        cols.append(colour)
        vreg.append(vreg[a2])
        cut_cache[key] = len(pos) - 1
    return cut_cache[key]


def colour_vertex(v, colour):
    """Sommet v avec une autre couleur (copie, partagée entre triangles voisins)."""
    if cols[v] == colour:
        return v
    key = (v, -1, colour)
    if key not in cut_cache:
        pos.append(pos[v].copy())
        wts.append(dict(wts[v]))
        cols.append(colour)
        vreg.append(vreg[v])
        cut_cache[key] = len(pos) - 1
    return cut_cache[key]


def crossing_dir(a, b):
    """Premier changement de couleur en allant de a vers b : (t, couleur au-delà)."""
    ca = cols[a]
    lo, hi = 0.0, 1.0
    for _ in range(18):
        m = (lo + hi) / 2
        if classify(pos[a] * (1 - m) + pos[b] * m, vreg[a]) == ca:
            lo = m
        else:
            hi = m
    beyond = classify(pos[a] * (1 - hi) + pos[b] * hi, vreg[a])
    return (lo + hi) / 2, beyond


def cut_dir(a, b, colour):
    t, beyond = crossing_dir(a, b)
    key = (a, b, colour, 'd')
    if key not in cut_cache:
        w = {}
        for bone, v in wts[a].items():
            w[bone] = w.get(bone, 0) + v * (1 - t)
        for bone, v in wts[b].items():
            w[bone] = w.get(bone, 0) + v * t
        pos.append(pos[a] * (1 - t) + pos[b] * t)
        wts.append(w)
        cols.append(colour)
        vreg.append(vreg[a])
        cut_cache[key] = len(pos) - 1
    return cut_cache[key], beyond


out = []
# Chaque triangle à plusieurs couleurs est découpé : le sommet isolé garde sa couleur jusqu'à la
# première limite ; le reste (quadrilatère) est retraité, ce qui gère aussi les bandes étroites
# (bord de manche) plus fines qu'un triangle.
stack = [(a, b, c, 0) for (a, b, c) in tris]
while stack:
    a, b, c, depth = stack.pop()
    ca, cb, cc = cols[a], cols[b], cols[c]
    if ca == cb == cc:
        out.append((a, b, c))
        continue
    if depth >= 4:
        out.append((a, colour_vertex(b, ca), colour_vertex(c, ca)))
        continue
    t = (a, b, c)
    if ca != cb and cb != cc and ca != cc:
        pass  # trois couleurs : on part de a
    else:
        while not (cols[t[1]] == cols[t[2]] != cols[t[0]]):
            t = (t[1], t[2], t[0])
    i0, i1, i2 = t
    A = cols[i0]
    p1, x1 = cut_dir(i0, i1, A)
    p2, x2 = cut_dir(i0, i2, A)
    q1, _ = cut_dir(i0, i1, x1)
    q2, _ = cut_dir(i0, i2, x2)
    out.append((i0, p1, p2))
    stack.append((q1, i1, i2, depth + 1))
    stack.append((q1, i2, q2, depth + 1))
tris = out
print('après découpe : sommets', len(pos), 'triangles', len(tris))

nv = len(pos)
P = np.array(pos, dtype=np.float32)
cols = np.array(cols, dtype=np.float32)
skin_idx = np.zeros((nv, 4), dtype=np.uint8)
skin_w = np.zeros((nv, 4), dtype=np.float32)
for i, w in enumerate(wts):
    items = sorted(w.items(), key=lambda t: -t[1])[:4]
    tot = sum(v for _, v in items) or 1
    for k, (bone, v) in enumerate(items):
        skin_idx[i, k] = bone
        skin_w[i, k] = v / tot
dom = skin_idx[:, 0]
used = range(nv)

# Tête (pour le casque et les lunettes) : boîte des sommets portés surtout par l'os de la tête.
hv = P[dom == index['head']]
head_box = {'min': hv.min(axis=0).tolist(), 'max': hv.max(axis=0).tolist()}

header = {
    'version': 1,
    'licence': 'CC0 (MakeHuman), assemblé par RiderBike',
    'vertices': len(used),
    'triangles': len(tris),
    'bones': [
        {'name': b, 'parent': (KEEP.index(kept(bones[b]['parent'])) if bones[b]['parent'] else -1),
         'head': heads[b].tolist(), 'tail': tails[b].tolist()}
        for b in KEEP
    ],
    'headBox': head_box,
    'eyes': eye.tolist(),
    'eyeL': (joint('eye.L____head') * 0.1 - [0, shift, 0]).tolist(),
    'kit': {'jersey': [int(v * 255) for v in JERSEY]},
    'footBox': {'min': P[[KEEP[d] == 'foot.L' for d in dom]].min(axis=0).tolist(), 'max': P[[KEEP[d] == 'foot.L' for d in dom]].max(axis=0).tolist()},
}
blob = b''.join([
    P.astype(np.float32).tobytes(),
    (np.clip(cols, 0, 1) * 255).astype(np.uint8).tobytes(),
    np.array(tris, dtype=np.uint16).tobytes(),
    skin_idx.tobytes(),
    skin_w.astype(np.float32).tobytes(),
])
hj = json.dumps(header).encode()
hj += b' ' * ((4 - len(hj) % 4) % 4)
with open(OUT, 'wb') as f:
    f.write(struct.pack('<I', len(hj)))
    f.write(hj)
    f.write(blob)
print('sommets', len(used), 'triangles', len(tris), 'octets', 4 + len(hj) + len(blob))
print('hauteur', P[:, 1].max(), 'genou', knee, 'hanche', hip, 'cheville', ankle)

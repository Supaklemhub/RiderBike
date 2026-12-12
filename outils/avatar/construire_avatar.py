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
cols = np.zeros((len(used), 3), dtype=np.float32)
for i in range(len(used)):
    x, y, z = P[i]
    ax = abs(x)
    b = name[i].split('.')[0]
    sgn = 1 if x >= 0 else -1
    if b == 'foot' or (b.startswith('lowerleg') and y < ankle + 0.02):
        c = SOLE if y < 0.02 else WHITE  # chaussure
    elif b.startswith('lowerleg'):
        c = WHITE if y < ankle + 0.14 else SKIN  # chaussette
    elif b == 'upperleg02':
        c = SKIN if y < knee + 0.08 else BIB
    elif b in ('upperleg01', 'pelvis', 'root'):
        c = BIB if y < waist + 0.03 else JERSEY
    elif b in ('wrist',) or b.startswith('finger'):
        c = GLOVE
    elif b.startswith('lowerarm'):
        c = GLOVE if np.linalg.norm(P[i] - wrist * [sgn, 1, 1]) < 0.035 else SKIN
    elif b.startswith('upperarm'):
        sh = sh_l * [sgn, 1, 1]
        arm = elbow_l * [sgn, 1, 1] - sh
        t = np.dot(P[i] - sh, arm) / np.dot(arm, arm)
        c = JERSEY if t < 0.5 else WHITE if t < 0.57 else SKIN
    elif b.startswith('spine') or b in ('clavicle', 'shoulder01', 'breast'):
        if y < waist + 0.03:
            c = BIB
        else:
            c = JERSEY
    elif b.startswith('neck'):
        c = JERSEY if y < neckb + 0.01 else SKIN
    elif b == 'head' and ((y > eye[1] + 0.045) or (z < eye[2] - 0.085 and y > eye[1] - 0.06)):
        c = HAIR  # cheveux courts
    else:
        c = SKIN
    cols[i] = c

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

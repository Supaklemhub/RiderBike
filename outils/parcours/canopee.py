#!/usr/bin/env python3
# RiderBike — retire la hauteur des arbres du relief (0.7.1).
#
# Le relief Terrarium (EU-DEM) est un modèle de surface : dans les grandes forêts (Landes), il
# compte la cime des pins (15–20 m), alors que la route suit l'altitude du sol (RGE ALTI). Le
# terrain dessiné formait une tranchée autour de la chaussée, avec des pans plus hauts que le
# cycliste (piste Saint-Selve – Arcachon, km 20).
#
# Seulement en pays plat (dénivelé du parcours < 160 m) : le sol sous la forêt y est au niveau de
# la route voisine (voir `sans_canopee`). Part de forêt : masque BD TOPO, rouge > 127.
#
# Usage seul, sur un parcours déjà construit : canopee.py public/parcours/<id>
# (relit parcours.json, relief.bin et masque.png, réécrit relief.bin).
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
import math
import os
import re
import struct
import sys

from PIL import Image

RAYON_M = 600
CANOPEE_MAX = 25.0
# Au-delà de ce dénivelé sur le parcours, la route ne donne pas le niveau du sol voisin.
PLAT_M = 160


def part_foret(masque, nx, nz):
    """Part de forêt (0–1) de chaque maille : masque réduit à la grille du relief."""
    rouge = masque.convert('RGB').split()[0].point(lambda v: 255 if v > 127 else 0)
    return [v / 255 for v in rouge.resize((nx, nz), Image.BOX).get_flattened_data()]


def sans_canopee(H, nx, nz, x0, z0, maille, foret, route):
    """Relief H (mètres, ligne par ligne) sans la hauteur estimée des arbres.

    En pays plat, le sol sous la forêt est au niveau de la route voisine : la canopée d'un point
    de la route est la médiane de (relief − altitude de la route) sur les mailles boisées d'une
    fenêtre de ~1,2 km ; ces valeurs sont lissées dans l'espace (gaussienne de 1,2 km, médiane
    générale loin du tracé) puis retirées en proportion de la part de forêt de chaque maille.
    `route` : liste (x, z, y). Rend (H', canopée médiane).
    """
    r = max(2, round(RAYON_M / maille))
    pts = []
    for k in range(0, len(route), 5):
        x, z, y = route[k]
        gi = round((x - x0) / maille)
        gj = round((z - z0) / maille)
        v = []
        for j in range(max(0, gj - r), min(nz, gj + r + 1), 2):
            for i in range(max(0, gi - r), min(nx, gi + r + 1), 2):
                if foret[j * nx + i] > 0.8:
                    v.append(H[j * nx + i] - y)
        if len(v) >= 20:
            v.sort()
            pts.append((x, z, min(CANOPEE_MAX, max(0.0, v[len(v) // 2]))))
    if not pts:
        return list(H), 0.0
    med = sorted(p[2] for p in pts)[len(pts) // 2]
    # Champ grossier (mailles de 400 m), puis interpolation bilinéaire.
    cell = 400.0
    sig = 1200.0
    cx = int((nx - 1) * maille / cell) + 2
    cz = int((nz - 1) * maille / cell) + 2
    C = [med] * (cx * cz)
    for b in range(cz):
        for a in range(cx):
            px = x0 + a * cell
            pz = z0 + b * cell
            sw = 0.0
            sv = 0.0
            for (x, z, c) in pts:
                d2 = (x - px) ** 2 + (z - pz) ** 2
                if d2 < 9 * sig * sig:
                    w = 2.718281828 ** (-d2 / (2 * sig * sig))
                    sw += w
                    sv += w * c
            # Loin du tracé (invisible de toute façon) : vers la médiane générale.
            C[b * cx + a] = (sv + med * 0.05) / (sw + 0.05)
    out = list(H)
    for j in range(nz):
        fz = j * maille / cell
        b = min(cz - 2, int(fz))
        tz = fz - b
        for i in range(nx):
            f = foret[j * nx + i]
            if f <= 0:
                continue
            fx = i * maille / cell
            a = min(cx - 2, int(fx))
            tx = fx - a
            c0 = C[b * cx + a] + (C[b * cx + a + 1] - C[b * cx + a]) * tx
            c1 = C[(b + 1) * cx + a] + (C[(b + 1) * cx + a + 1] - C[(b + 1) * cx + a]) * tx
            out[j * nx + i] = H[j * nx + i] - f * (c0 + (c1 - c0) * tz)
    return out, med


def main(dossier):
    data = json.load(open(os.path.join(dossier, 'parcours.json')))
    g = data['relief']
    nx, nz, base = g['nx'], g['nz'], g['base']
    raw = open(os.path.join(dossier, 'relief.bin'), 'rb').read()
    H = [base + v / 10 for v in struct.unpack(f'<{nx * nz}H', raw)]
    r = data['route']
    route = list(zip(r['x'], r['z'], r['y']))
    if max(r['y']) - min(r['y']) > PLAT_M:
        print(f'{data["id"]} : relief marqué, pas de correction (la route ne donne pas le niveau du sol)')
        return
    foret = part_foret(Image.open(os.path.join(dossier, 'masque.png')), nx, nz)
    H2, med = sans_canopee(H, nx, nz, g['x0'], g['z0'], g['maille'], foret, route)
    print(f'{data["id"]} : canopée médiane retirée {med:.1f} m')
    # Le relief corrigé peut descendre sous l'ancienne base (sinon écrêté à 0) : base abaissée,
    # parcours.json mis à jour d'abord (si l'écriture échoue, relief.bin reste intact).
    nb = base if min(H2) >= base + 0.05 else math.floor(min(H2)) - 5
    if nb != base:
        chemin = os.path.join(dossier, 'parcours.json')
        texte = open(chemin).read()
        motif = re.compile(r'("base"\s*:\s*)' + re.escape(str(base)) + r'(?![0-9.])')
        if len(motif.findall(texte)) != 1:
            raise SystemExit(f'base {base} introuvable dans parcours.json : rien écrit')
        open(chemin, 'w').write(motif.sub(lambda m: m.group(1) + str(nb), texte))
        print(f'  base du relief : {base} → {nb}')
        base = nb
    with open(os.path.join(dossier, 'relief.bin'), 'wb') as f:
        f.write(struct.pack(f'<{len(H2)}H', *[max(0, min(65535, round((h - base) * 10))) for h in H2]))


if __name__ == '__main__':
    main(sys.argv[1])

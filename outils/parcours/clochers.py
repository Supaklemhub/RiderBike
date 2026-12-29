#!/usr/bin/env python3
# RiderBike — clochers des églises que le LiDAR n'a pas lues (hors couloir, ou parcours sans LiDAR).
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Usage : clochers.py public/parcours/<id> …

Pour chaque « Église » de la BD TOPO dont la nef est déjà dessinée (batiments.bin) et qui n'a pas encore de
repère, ajoute un clocher à l'extrémité ouest du grand axe (orientation usuelle). Emprise et hauteur de la
nef : BD TOPO ; hauteur de la tour et de la flèche : estimées d'après la nef.
"""
import json
import math
import os
import sys

import numpy as np

from construire_parcours import Projection, anneaux, wfs
from lidar import centroid, match, read_buildings


def clocher(poly, h):
    """Repère ['eglise', -1, x, z, hu, hv, angle, haut des murs, pointe, 'fleche'] d'une emprise (n, 2)."""
    c = poly - poly.mean(0)
    # Grand axe : direction du rectangle englobant de plus petite aire (arêtes de l'emprise).
    best = None
    for k in range(len(poly)):
        d = poly[(k + 1) % len(poly)] - poly[k]
        if math.hypot(*d) < 1:
            continue
        a = math.atan2(d[1], d[0])
        u = c @ np.array([math.cos(a), math.sin(a)])
        v = c @ np.array([-math.sin(a), math.cos(a)])
        area = (u.max() - u.min()) * (v.max() - v.min())
        if best is None or area < best[0]:
            best = (area, a, u, v)
    if best is None:
        return None
    _, a, u, v = best
    if u.max() - u.min() < v.max() - v.min():
        a += math.pi / 2
        u, v = v, -u
    length, width = u.max() - u.min(), v.max() - v.min()
    if length < 14 or width < 6:
        return None
    half = max(2.0, min(4.0, width * 0.22))
    ex, ez = math.cos(a), math.sin(a)
    # Extrémité ouest (x décroissant vers l'ouest).
    end = u.min() + half if ex >= 0 else u.max() - half
    mid = (v.max() + v.min()) / 2
    o = poly.mean(0)
    x = o[0] + ex * end - ez * mid
    z = o[1] + ez * end + ex * mid
    nave = max(8.0, min(22.0, h or 10.0))
    return ['eglise', -1, round(float(x), 2), round(float(z), 2), round(half, 2), round(half, 2), round(a, 3),
            round(nave + 6, 1), round(nave + 6 + max(7.0, nave * 0.8), 1), 'fleche']


def main():
    for d in sys.argv[1:]:
        pj = os.path.join(d, 'parcours.json')
        data = json.load(open(pj))
        proj = Projection(data['origine']['lon'], data['origine']['lat'])
        blds = read_buildings(os.path.join(d, 'batiments.bin'))
        rep = data.get('reperes') or []
        have = [(r[2], r[3]) for r in rep if r[0] == 'eglise']
        n = 0
        for f in wfs('batiment', data['emprise'], ['nature', 'hauteur'], 0.02):
            if f['properties'].get('nature') != 'Eglise':
                continue
            polys = anneaux(f['geometry'])
            if not polys:
                continue
            ring = max(polys, key=lambda q: len(q[0]))[0]
            poly = np.array([proj.xz(c[0], c[1]) for c in ring])[:-1]
            cx, cz = centroid(poly)
            bi, dist = match(blds, cx, cz)
            if bi < 0 or dist > 4 or any(math.hypot(x - cx, z - cz) < 45 for x, z in have):
                continue
            t = clocher(poly, f['properties'].get('hauteur'))
            if t:
                rep.append(t)
                have.append((cx, cz))
                n += 1
        if n:
            data['reperes'] = rep
            with open(pj, 'w') as out:
                json.dump(data, out, separators=(',', ':'), ensure_ascii=False)
        print(f"{data['id']} : {n} clocher(s) ajouté(s)", flush=True)


if __name__ == '__main__':
    main()

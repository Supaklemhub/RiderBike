#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Secteurs pavés (0.15.0) : tronçons BD TOPO de nature « Route empierrée » sous le tracé.

Usage : paves.py [--terre] public/parcours/<id> [...]
--terre (0.21.0, parcours gravel) : chemins et routes empierrées → `terre` (même format).
Ajoute à parcours.json `paves` = [[début, fin], ...] (indices de la route, plages d'au moins 60 m).
À ne lancer que sur des parcours où ces routes sont réellement pavées (Nord : Trouée d'Arenberg).
Source : IGN BD TOPO (Licence Ouverte 2.0), WFS data.geopf.fr.
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import wfs  # noqa: E402

R = 6378137.0


def main(d, terre=False):
    path = os.path.join(d, 'parcours.json')
    P = json.load(open(path, encoding='utf-8'))
    lon0, lat0 = P['origine']['lon'], P['origine']['lat']
    kx = math.pi / 180 * R * math.cos(math.radians(lat0))
    ky = math.pi / 180 * R
    xs, zs = P['route']['x'], P['route']['z']
    fs = wfs('troncon_de_route', P['emprise'], ['nature'], 0.04)
    segs = []
    for f in fs:
        if f['properties'].get('nature') not in (('Route empierrée', 'Chemin', 'Sentier') if terre else ('Route empierrée',)):
            continue
        g = f['geometry']
        lines = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
        for ln in lines:
            pts = [((c[0] - lon0) * kx, -(c[1] - lat0) * ky) for c in ln]
            segs += list(zip(pts, pts[1:]))

    def dseg(p, a, b):
        vx, vz = b[0] - a[0], b[1] - a[1]
        L = vx * vx + vz * vz
        t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / L))
        return math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vz)

    on = [any(dseg((x, z), a, b) < 6 for a, b in segs) for x, z in zip(xs, zs)]
    ds = P['longueur'] / max(1, len(xs) - 1)
    out, k = [], 0
    while k < len(on):
        if on[k]:
            j = k
            while j + 1 < len(on) and on[j + 1]:
                j += 1
            if (j - k) * ds >= 60:
                out.append([k, j])
            k = j + 1
        else:
            k += 1
    P['terre' if terre else 'paves'] = out
    json.dump(P, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(d, out, [round((b - a) * ds) for a, b in out])


if __name__ == '__main__':
    terre = '--terre' in sys.argv
    for d in sys.argv[1:]:
        if d != '--terre':
            main(d.rstrip('/'), terre)

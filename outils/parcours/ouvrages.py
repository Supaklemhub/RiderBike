#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Ouvrages ponctuels remarquables (0.15.0) : phares, chevalements de mines, cheminées d'usine,
calvaires et croix de bord de route, antennes-relais, puits de pétrole, transformateurs (0.22.42), d'après la BD TOPO (couche construction_ponctuelle).

Usage : ouvrages.py public/parcours/<id> [...]
Ajoute à parcours.json `ouvrages` = [[genre, x, z, hauteur], ...] (x, z en m dans le repère du
parcours ; genre 'phare' | 'chevalement' | 'cheminee' | 'croix' | 'antenne' | 'puits' | 'transfo'). Seul ajout au fichier.
Source : IGN BD TOPO (Licence Ouverte 2.0), WFS data.geopf.fr.
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import wfs  # noqa: E402

R = 6378137.0
# Genre, distance maximale au tracé (m), hauteur par défaut (m), nombre maximal.
GENRES = {
    'phare': (4000, 25, 6),
    'chevalement': (3000, 40, 8),
    'cheminee': (1500, 30, 10),
    'croix': (35, 3, 60),
    # 0.22.42 : antennes-relais, puits de pétrole à balancier, postes de transformation.
    'antenne': (3000, 30, 10),
    'puits': (2500, 7, 24),
    'transfo': (60, 3, 40),
}


# Ouvrages absents de la BD TOPO, posés à la main d'après une position vérifiable :
# (genre, lon, lat, hauteur). Moulin à vent du Cotentin : point IGN « Moulin à Vent du Cotentin »
# (géocodage data.geopf.fr) et photo aérienne BD ORTHO.
MANUELS = {
    'cotentin-moulin': [('moulin', -1.67386, 49.404564, 9)],
}


def genre(p):
    nat, det = p.get('nature'), p.get('nature_detaillee')
    if nat == 'Phare':
        return 'phare'
    if det == 'Chevalement':
        return 'chevalement'
    if nat == 'Antenne' and det in (None, 'Antenne-relais', 'Tour hertzienne'):
        return 'antenne'
    if nat == "Puits d'hydrocarbures":
        return 'puits'
    if nat == 'Transformateur':
        return 'transfo'
    if nat == 'Cheminée':
        return 'cheminee'
    if nat in ('Croix', 'Calvaire') and det not in ('Statue', 'Vierge', 'Oratoire'):
        return 'croix'
    return None


def main(d):
    path = os.path.join(d, 'parcours.json')
    P = json.load(open(path, encoding='utf-8'))
    lon0, lat0 = P['origine']['lon'], P['origine']['lat']
    kx = math.pi / 180 * R * math.cos(math.radians(lat0))
    ky = math.pi / 180 * R
    xs, zs = P['route']['x'], P['route']['z']
    pts = list(zip(xs[::3], zs[::3]))

    def dist(x, z):
        return min(math.hypot(x - a, z - b) for a, b in pts)

    w, s, e, n = P['emprise']
    fs = wfs('construction_ponctuelle', [w, s, e, n], ['nature', 'nature_detaillee', 'hauteur'], 0.04)
    found = {k: [] for k in GENRES}
    for f in fs:
        g = genre(f['properties'])
        if not g:
            continue
        c = f['geometry']['coordinates']
        while isinstance(c[0], list):
            c = c[0]
        x, z = (c[0] - lon0) * kx, -(c[1] - lat0) * ky
        lim, h0, _ = GENRES[g]
        dd = dist(x, z)
        if dd > lim:
            continue
        h = f['properties'].get('hauteur') or h0
        if g == 'cheminee' and h < 15:
            continue
        found[g].append((dd, [g, round(x, 1), round(z, 1), round(float(h), 1)]))
    out = []
    for g, lst in found.items():
        lst.sort(key=lambda v: v[0])
        out += [v for _, v in lst[:GENRES[g][2]]]
    for g, lo, la, h in MANUELS.get(P['id'], []):
        x, z = (lo - lon0) * kx, -(la - lat0) * ky
        # 5e valeur : cap vers la route, un peu avant (le moulin présente ses ailes à qui arrive).
        i = min(range(len(xs)), key=lambda i: math.hypot(xs[i] - x, zs[i] - z))
        j = max(0, i - 8)
        out.append([g, round(x, 1), round(z, 1), float(h), round(math.atan2(xs[j] - x, zs[j] - z), 2)])
    P['ouvrages'] = out
    json.dump(P, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(d, {g: sum(1 for o in out if o[0] == g) for g in GENRES})


if __name__ == '__main__':
    for d in sys.argv[1:]:
        main(d.rstrip('/'))

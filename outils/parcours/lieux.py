#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Noms des lieux habités (BD TOPO, zones d'habitation) pour la carte de sortie.

Usage : lieux.py public/parcours/<id> [...]
Ajoute à parcours.json `lieux` = [[nom, x, z, importance], ...] (x, z en m dans le repère du parcours,
importance BD TOPO 1 = grande ville … 6 = écart), seulement à moins de 3 km du tracé.
Source : IGN BD TOPO (Licence Ouverte 2.0), WFS data.geopf.fr.
"""
import json
import math
import sys
import urllib.parse
import urllib.request

WFS = 'https://data.geopf.fr/wfs/ows'
NATURES = {'Lieu-dit habité', 'Quartier', 'Château'}


def features(w, s, e, n):
    out, start = [], 0
    while True:
        q = urllib.parse.urlencode({
            'SERVICE': 'WFS', 'VERSION': '2.0.0', 'REQUEST': 'GetFeature',
            'TYPENAMES': 'BDTOPO_V3:zone_d_habitation', 'COUNT': 5000, 'STARTINDEX': start,
            'OUTPUTFORMAT': 'application/json', 'PROPERTYNAME': 'toponyme,nature,importance,geometrie',
            # Attention : en EPSG:4326, BBOX est en lat, lon.
            'BBOX': f'{s},{w},{n},{e},urn:ogc:def:crs:EPSG::4326',
        })
        with urllib.request.urlopen(f'{WFS}?{q}', timeout=120) as r:
            page = json.load(r)['features']
        out += page
        if len(page) < 5000:
            return out
        start += 5000


def centre(geom):
    """Centre de gravité de l'anneau extérieur le plus grand (lon, lat)."""
    best, ba = None, -1.0
    polys = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
    for poly in polys:
        ring = poly[0]
        a = cx = cy = 0.0
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            c = x0 * y1 - x1 * y0
            a += c
            cx += (x0 + x1) * c
            cy += (y0 + y1) * c
        if abs(a) > ba and a != 0:
            ba, best = abs(a), (cx / (3 * a), cy / (3 * a))
    if best is None:
        ring = polys[0][0]
        best = (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    return best


def main(d):
    path = f'{d}/parcours.json'
    P = json.load(open(path, encoding='utf-8'))
    w, s, e, n = P['emprise']
    R = P['relief']
    W = (R['nx'] - 1) * R['maille']
    H = (R['nz'] - 1) * R['maille']
    rx, rz = P['route']['x'], P['route']['z']
    pts = [(rx[i], rz[i]) for i in range(0, len(rx), 5)]
    seen = {}
    for f in features(w, s, e, n):
        p = f['properties']
        nom = (p.get('toponyme') or '').strip()
        if not nom or p.get('nature') not in NATURES or not f.get('geometry'):
            continue
        imp = int(p.get('importance') or 8)
        if imp > 6 or (p['nature'] == 'Château' and imp > 4):
            continue
        if nom.startswith('Commune de '):
            nom = nom[len('Commune de '):]
        lon, lat = centre(f['geometry'])
        x = R['x0'] + (lon - w) / (e - w) * W
        z = R['z0'] + (n - lat) / (n - s) * H
        dmin = min(math.hypot(x - a, z - b) for a, b in pts)
        if dmin > 3000:
            continue
        k = nom.lower()
        if k not in seen or seen[k][3] > imp:
            seen[k] = [nom, round(x), round(z), imp]
    P['lieux'] = sorted(seen.values(), key=lambda v: (v[3], v[0]))
    json.dump(P, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(d, len(P['lieux']), 'lieux', [v[0] for v in P['lieux'][:8]])


if __name__ == '__main__':
    for d in sys.argv[1:]:
        main(d.rstrip('/'))

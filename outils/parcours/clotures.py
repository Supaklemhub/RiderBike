#!/usr/bin/env python3
"""RiderBike — clôtures des terrains bâtis le long des rues (0.8.47), d'après le cadastre.

Usage : python3 outils/parcours/clotures.py public/parcours/<id>
(après construire_parcours.py et rues.py : lit parcours.json, batiments.bin et rues.bin).

Télécharge les parcelles du Parcellaire Express (cadastre IGN, WFS Géoplateforme ; seule la géométrie
sert, aucun identifiant n'est gardé) à moins de RAYON m du tracé. Pour chaque parcelle bâtie, les
côtés qui longent une rue (parallèles, à moins de 14 m de son axe) deviennent une clôture, avec un
portail en face de la maison. Écrit clotures.bin :

  Int16 LE : version (1), nb de segments S,
  puis S × [x1, z1, x2, z2 (pas de 0,5 m), genre, graine].

Genres : 0 mur enduit à piliers, 1 haie, 2 plaques béton, 3 muret et grille, 4 portail.
Ajoute « clotures »: 1 dans parcours.json (rien d'autre n'y change). Cadastre : Licence Ouverte 2.0.
"""
import hashlib
import json
import math
import os
import struct
import sys
import urllib.parse

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import GEOPF, Projection, get  # noqa: E402
from lidar import read_buildings  # noqa: E402
from rues import densify  # noqa: E402

RAYON = 140.0  # m autour du tracé
PAS = 0.006  # degrés par carreau de requête
COUCHE = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle'


def read_streets(path):
    a = np.fromfile(path, '<i2')
    out = []
    k = 2
    for _ in range(int(a[1])):
        w, p = a[k] / 10, int(a[k + 2])
        out.append((w, (a[k + 3:k + 3 + 2 * p].astype(float) / 2).reshape(-1, 2)))
        k += 3 + 2 * p
    return out


def parcelles(bbox_tiles, cid):
    """Polygones (lon, lat) des parcelles, par carreaux, en cache (sans les identifiants)."""
    cache = os.path.join(os.path.dirname(__file__), '.cache', f'cadastre-{cid}')
    os.makedirs(cache, exist_ok=True)
    vus, out = set(), []
    for n, (a, b, c, d) in enumerate(bbox_tiles):
        f = os.path.join(cache, f'{a:.4f}_{b:.4f}.json')
        if os.path.exists(f):
            fs = json.load(open(f))
        else:
            fs, debut = [], 0
            while True:
                q = dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature', TYPENAMES=COUCHE,
                         BBOX=f'{b},{a},{d},{c},urn:ogc:def:crs:EPSG::4326', OUTPUTFORMAT='application/json',
                         COUNT=1000, STARTINDEX=debut)
                got = json.loads(get(f'{GEOPF}/wfs/ows?' + urllib.parse.urlencode(q)))['features']
                for g in got:
                    if g['geometry']:
                        key = hashlib.sha1(json.dumps(g['geometry']['coordinates'])[:400].encode()).hexdigest()
                        fs.append([key, g['geometry']])
                if len(got) < 1000:
                    break
                debut += 1000
            json.dump(fs, open(f, 'w'))
        for key, geom in fs:
            if key in vus:
                continue
            vus.add(key)
            polys = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
            for poly in polys:
                out.append(poly[0])
        if n % 10 == 0:
            print(f'  cadastre : {n + 1}/{len(bbox_tiles)} carreaux, {len(out)} parcelles')
    return out


def inside(poly, x, z):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
            c = not c
        j = i
    return c


def main():
    d = sys.argv[1]
    pj = os.path.join(d, 'parcours.json')
    data = json.load(open(pj))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    route = densify(list(zip(data['route']['x'], data['route']['z'])))
    kd_route = cKDTree(np.array(route))
    # Axes des rues (parcours compris) : points tous les 2 m, demi-largeur et direction.
    pts, hws, dirs = [], [], []

    def add(line, hw):
        p = densify([tuple(v) for v in line])
        for k in range(len(p)):
            a, b = p[max(0, k - 1)], p[min(len(p) - 1, k + 1)]
            L = math.dist(a, b) or 1
            pts.append(p[k])
            hws.append(hw)
            dirs.append(((b[0] - a[0]) / L, (b[1] - a[1]) / L))

    add(list(zip(data['route']['x'], data['route']['z'])), 2.6)
    if os.path.exists(os.path.join(d, 'rues.bin')):
        for w, line in read_streets(os.path.join(d, 'rues.bin')):
            add(line, w / 2)
    kd = cKDTree(np.array(pts))
    hws, dirs = np.array(hws), np.array(dirs)
    # Bâtiments : centres (parcelle bâtie = contient un centre).
    blds = read_buildings(os.path.join(d, 'batiments.bin'))
    cent = np.array([b[2].mean(axis=0) for b in blds]) if blds else np.zeros((0, 2))
    # Contours des bâtiments tous les 0,5 m : pas de clôture devant une façade alignée sur la rue.
    wallpts = []
    for b in blds:
        ring = [tuple(v) for v in b[2]]
        for a, c in zip(ring, ring[1:] + ring[:1]):
            m = max(1, int(math.dist(a, c) / 0.5))
            for t in range(m):
                wallpts.append((a[0] + (c[0] - a[0]) * t / m, a[1] + (c[1] - a[1]) * t / m))
    kd_w = cKDTree(np.array(wallpts)) if wallpts else None
    kd_b = cKDTree(cent) if len(cent) else None
    # Carreaux de requête qui touchent le couloir.
    lon1, lat1, lon2, lat2 = data['emprise']
    tiles = []
    for i in range(int((lon2 - lon1) / PAS) + 1):
        for j in range(int((lat2 - lat1) / PAS) + 1):
            a, b = lon1 + i * PAS, lat1 + j * PAS
            cx, cz = proj.xz(a + PAS / 2, b + PAS / 2)
            if kd_route.query((cx, cz))[0] < RAYON + 420:
                tiles.append((a, b, a + PAS, b + PAS))
    print(f'Cadastre : {len(tiles)} carreaux…')
    polys = parcelles(tiles, data['id'])
    segs = []
    for ring in polys:
        poly = [proj.xz(c[0], c[1]) for c in ring]
        if len(poly) < 4:
            continue
        P = np.array(poly)
        mn, mx = P.min(axis=0), P.max(axis=0)
        ctr = P.mean(axis=0)
        if kd_route.query(ctr)[0] > RAYON + 60:
            continue
        # Bâtie ?
        house = None
        if kd_b is not None:
            for k in kd_b.query_ball_point(ctr, max(mx - mn) * 0.75 + 5):
                if inside(poly, *cent[k]):
                    house = cent[k]
                    break
        if house is None:
            continue
        seed = int(hashlib.sha1(f'{ctr[0]:.1f},{ctr[1]:.1f}'.encode()).hexdigest()[:6], 16)
        r = (seed % 1000) / 1000
        kind = 0 if r < 0.38 else 1 if r < 0.68 else 2 if r < 0.82 else 3
        front = []
        for a, b in zip(poly, poly[1:]):
            L = math.dist(a, b)
            if L < 1.2:
                continue
            ux, uz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            ok = True
            for t in (0.15, 0.5, 0.85):
                q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                dist, k = kd.query(q)
                hw = hws[k]
                if not (hw + 0.6 <= dist <= hw + 12) or abs(ux * dirs[k][0] + uz * dirs[k][1]) < 0.87:
                    ok = False
                    break
            if ok and kd_w is not None:
                # Façade sur la rue : la moitié du côté longe un bâtiment à moins de 1,5 m.
                near = sum(kd_w.query((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))[0] < 1.5 for t in (0.1, 0.3, 0.5, 0.7, 0.9))
                ok = near < 3
            if ok:
                front.append((a, b, L))
        if not front:
            continue
        # Portail : sur le plus long côté sur rue, en face de la maison.
        gi = max(range(len(front)), key=lambda i: front[i][2])
        for i, (a, b, L) in enumerate(front):
            if i == gi and L > 6:
                ux, uz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
                t = min(L - 2.2, max(2.2, (house[0] - a[0]) * ux + (house[1] - a[1]) * uz))
                g0 = (a[0] + ux * (t - 1.6), a[1] + uz * (t - 1.6))
                g1 = (a[0] + ux * (t + 1.6), a[1] + uz * (t + 1.6))
                segs += [(a, g0, kind, seed), (g0, g1, 4, seed), (g1, b, kind, seed)]
            else:
                segs.append((a, b, kind, seed))
    segs = segs[:32767]  # compte sur un mot Int16
    vals = [1, len(segs)]
    for a, b, kind, seed in segs:
        vals += [round(a[0] * 2), round(a[1] * 2), round(b[0] * 2), round(b[1] * 2), kind, seed & 0x7fff]
    vals = [max(-32768, min(32767, int(v))) for v in vals]
    out = os.path.join(d, 'clotures.bin')
    with open(out, 'wb') as fh:
        fh.write(struct.pack(f'<{len(vals)}h', *vals))
    km = sum(math.dist(a, b) for a, b, _, _ in segs) / 1000
    print(f'  {out} : {len(segs)} segments, {km:.1f} km, {os.path.getsize(out) // 1024} Ko')
    data['clotures'] = 1
    if 'cadastre' not in data.get('credits', ''):
        data['credits'] = data.get('credits', '') + ' ; IGN – Parcellaire Express (cadastre), Licence Ouverte 2.0'
    with open(pj, 'w') as fh:
        json.dump(data, fh, separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    main()

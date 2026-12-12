#!/usr/bin/env python3
# RiderBike — construit un parcours réel à partir de données ouvertes.
#
#   python3 outils/parcours/construire_parcours.py outils/parcours/aiguebelette.json
#
# Sources :
#  - tracé : calcul d'itinéraire IGN Géoplateforme (BD TOPO), Licence Ouverte 2.0 ;
#  - altitude de la route : IGN RGE ALTI (service d'altimétrie de la Géoplateforme), Licence Ouverte 2.0 ;
#  - relief alentour : tuiles « Terrarium » (Mapzen / Tilezen, AWS Open Data ; en Europe EU-DEM, Copernicus) ;
#  - masque forêt / eau : déduit de la BD ORTHO IGN (Licence Ouverte 2.0).
# La photo aérienne elle-même n'est pas versionnée : l'appli la demande au service WMS de l'IGN.
#
# Sorties dans public/parcours/<id>/ : parcours.json, relief.bin (Uint16, décimètres au-dessus de
# « base »), masque.png (rouge = forêt, vert = eau, bleu = bâti).
# SPDX-License-Identifier: AGPL-3.0-or-later

import io
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

from PIL import Image

R = 6378137.0
GEOPF = 'https://data.geopf.fr'
UA = {'User-Agent': 'RiderBike-outils/1.0'}


def get(url, data=None, timeout=120, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers=UA)
            return urllib.request.urlopen(req, timeout=timeout).read()
        except Exception as e:  # réseau capricieux : on réessaie
            if k == tries - 1:
                raise
            print(f'  nouvel essai ({e})')
            time.sleep(2 + 3 * k)


def itineraire(wps):
    a = wps[0]
    q = dict(resource='bdtopo-osrm', profile='car', optimization='shortest',
             start=f'{a[0]},{a[1]}', end=f'{a[0]},{a[1]}',
             intermediates='|'.join(f'{x},{y}' for x, y in wps[1:]),
             geometryFormat='geojson', getSteps='false')
    d = json.loads(get(f'{GEOPF}/navigation/itineraire?' + urllib.parse.urlencode(q)))
    return [tuple(c) for c in d['geometry']['coordinates']], d['distance']


def sans_impasses(pts):
    """Retire les allers-retours (A, B, A) laissés par le calage des points de passage."""
    pts = [p for i, p in enumerate(pts) if i == 0 or p != pts[i - 1]]
    changed = True
    while changed:
        changed = False
        out = []
        for p in pts:
            if len(out) >= 2 and out[-2] == p:
                out.pop()
                changed = True
                continue
            out.append(p)
        pts = out
    if pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


class Projection:
    """Équirectangulaire locale : x vers l'est, z vers le sud (m)."""

    def __init__(self, lon0, lat0):
        self.lon0, self.lat0 = lon0, lat0
        self.k = math.cos(math.radians(lat0))

    def xz(self, lon, lat):
        return (math.radians(lon - self.lon0) * R * self.k, -math.radians(lat - self.lat0) * R)

    def lonlat(self, x, z):
        return (self.lon0 + math.degrees(x / (R * self.k)), self.lat0 - math.degrees(z / R))


def reechantillonne(xz, pas):
    """Points régulièrement espacés de « pas » mètres le long de la boucle fermée."""
    pts = xz + [xz[0]]
    seg = [math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    total = sum(seg)
    n = max(8, round(total / pas))
    step = total / n
    out, i, acc = [], 0, 0.0
    for k in range(n):
        d = k * step
        while acc + seg[i] < d and i < len(seg) - 1:
            acc += seg[i]
            i += 1
        t = (d - acc) / seg[i] if seg[i] else 0
        out.append((pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t))
    return out, total


def altitudes_ign(lonlat):
    out = []
    for s in range(0, len(lonlat), 150):
        part = lonlat[s:s + 150]
        q = dict(lon='|'.join(f'{a:.6f}' for a, _ in part), lat='|'.join(f'{b:.6f}' for _, b in part),
                 resource='ign_rge_alti_wld', zonly='true')
        d = json.loads(get(f'{GEOPF}/altimetrie/1.0/calcul/alti/rest/elevation.json?' + urllib.parse.urlencode(q)))
        out += d['elevations']
        print(f'  altitude route {len(out)}/{len(lonlat)}')
    return out


class Terrarium:
    """Relief mondial en tuiles PNG (h = R×256 + V + B/256 − 32768)."""

    def __init__(self, z):
        self.z = z
        self.cache = {}

    def tile(self, tx, ty):
        key = (tx, ty)
        if key not in self.cache:
            b = get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{self.z}/{tx}/{ty}.png')
            self.cache[key] = Image.open(io.BytesIO(b)).convert('RGB').load()
        return self.cache[key]

    def h(self, lon, lat):
        n = 2 ** self.z
        x = (lon + 180) / 360 * n * 256
        la = math.radians(lat)
        y = (1 - math.log(math.tan(la) + 1 / math.cos(la)) / math.pi) / 2 * n * 256
        x0, y0 = math.floor(x - 0.5), math.floor(y - 0.5)
        fx, fy = x - 0.5 - x0, y - 0.5 - y0

        def at(px, py):
            p = self.tile(px // 256, py // 256)[px % 256, py % 256]
            return p[0] * 256 + p[1] + p[2] / 256 - 32768

        a, b = at(x0, y0), at(x0 + 1, y0)
        c, d = at(x0, y0 + 1), at(x0 + 1, y0 + 1)
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def ortho(bbox, size):
    lon1, lat1, lon2, lat2 = bbox
    q = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS='ORTHOIMAGERY.ORTHOPHOTOS',
             CRS='EPSG:4326', BBOX=f'{lat1},{lon1},{lat2},{lon2}', WIDTH=size, HEIGHT=size,
             FORMAT='image/jpeg', STYLES='')
    return Image.open(io.BytesIO(get(f'{GEOPF}/wms-r?' + urllib.parse.urlencode(q)))).convert('RGB')


def masque(img, size):
    """Forêt (vert sombre), eau (bleu-vert franc), bâti (gris clair) : seuils mesurés sur la BD ORTHO."""
    from PIL import ImageFilter
    small = img.resize((size, size), Image.BOX).filter(ImageFilter.MedianFilter(3))
    px = small.load()
    out = Image.new('RGB', (size, size))
    po = out.load()
    for j in range(size):
        for i in range(size):
            r, g, b = px[i, j]
            lum = 0.3 * r + 0.59 * g + 0.11 * b
            water = g - r > 30 and b - r > 30
            forest = not water and lum < 82
            built = not water and lum > 165 and max(r, g, b) - min(r, g, b) < 30
            po[i, j] = (255 if forest else 0, 255 if water else 0, 255 if built else 0)
    return out.filter(ImageFilter.ModeFilter(3))


def main():
    cfg_path = sys.argv[1]
    cfg = json.load(open(cfg_path))
    out_dir = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'parcours', cfg['id'])
    os.makedirs(out_dir, exist_ok=True)

    print('Itinéraire IGN…')
    pts, dist = itineraire(cfg['waypoints'])
    pts = sans_impasses(pts)
    lons = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    proj = Projection((min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2)
    xz = [proj.xz(*p) for p in pts]
    route, total = reechantillonne(xz, cfg.get('pas', 10))
    print(f'  {total:.0f} m (IGN : {dist:.0f} m), {len(route)} points')

    print('Altitude de la route (RGE ALTI)…')
    alt = altitudes_ign([proj.lonlat(x, z) for x, z in route])

    # Grille du relief : emprise de la route + marge.
    m = cfg.get('marge', 2200)
    sp = cfg.get('maille', 20)
    xs = [p[0] for p in route]
    zs = [p[1] for p in route]
    gx0, gz0 = min(xs) - m, min(zs) - m
    nx = int((max(xs) + m - gx0) / sp) + 1
    nz = int((max(zs) + m - gz0) / sp) + 1
    print(f'Relief {nx} × {nz} (maille {sp} m)…')
    ter = Terrarium(cfg.get('zoom_relief', 13))
    H = []
    for j in range(nz):
        for i in range(nx):
            H.append(ter.h(*proj.lonlat(gx0 + i * sp, gz0 + j * sp)))
        if j % 50 == 0:
            print(f'  ligne {j}/{nz}')
    base = math.floor(min(H)) - 5
    import struct
    with open(os.path.join(out_dir, 'relief.bin'), 'wb') as f:
        f.write(struct.pack(f'<{len(H)}H', *[max(0, min(65535, round((h - base) * 10))) for h in H]))

    # Emprise en degrés (coins de la grille) : sert à demander la photo aérienne et à la placer.
    lon1, lat2 = proj.lonlat(gx0, gz0)
    lon2, lat1 = proj.lonlat(gx0 + (nx - 1) * sp, gz0 + (nz - 1) * sp)
    bbox = [lon1, lat1, lon2, lat2]
    print('Photo aérienne (masque forêt / eau)…')
    img = ortho(bbox, 2048) if not os.environ.get('ORTHO') else Image.open(os.environ['ORTHO']).convert('RGB')
    masque(img, cfg.get('masque', 512)).save(os.path.join(out_dir, 'masque.png'), optimize=True)
    img.resize((512, 512), Image.LANCZOS).save(os.path.join(out_dir, 'apercu.jpg'), quality=80)

    data = {
        'id': cfg['id'],
        'nom': cfg['nom'],
        'lieu': cfg.get('lieu', ''),
        'description': cfg.get('description', ''),
        'origine': {'lon': proj.lon0, 'lat': proj.lat0},
        'longueur': round(total, 1),
        'route': {'pas': total / len(route), 'x': [round(x, 2) for x in xs], 'z': [round(z, 2) for z in zs],
                  'y': [round(a, 2) for a in alt]},
        'relief': {'x0': gx0, 'z0': gz0, 'maille': sp, 'nx': nx, 'nz': nz, 'base': base},
        'emprise': bbox,
        'credits': 'IGN – BD TOPO, RGE ALTI, BD ORTHO (Licence Ouverte 2.0) ; relief Mapzen/Tilezen (EU-DEM, Copernicus)',
    }
    with open(os.path.join(out_dir, 'parcours.json'), 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    print('Fait :', out_dir)


if __name__ == '__main__':
    main()

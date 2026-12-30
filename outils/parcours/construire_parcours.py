#!/usr/bin/env python3
# RiderBike — construit un parcours réel à partir de données ouvertes.
#
#   python3 outils/parcours/construire_parcours.py outils/parcours/aiguebelette.json
#
# Sources :
#  - tracé : calcul d'itinéraire IGN Géoplateforme (BD TOPO), Licence Ouverte 2.0 ;
#  - altitude de la route : IGN RGE ALTI (service d'altimétrie de la Géoplateforme), Licence Ouverte 2.0 ;
#  - relief alentour : tuiles « Terrarium » (Mapzen / Tilezen, AWS Open Data ; en Europe EU-DEM, Copernicus) ;
#  - masque forêt / eau / bâti et bâtiments (emprise, hauteur), ponts : BD TOPO IGN (WFS), Licence Ouverte 2.0.
# La photo aérienne elle-même n'est pas versionnée : l'appli la demande au service WMS de l'IGN.
#
# Sorties dans public/parcours/<id>/ : parcours.json, relief.bin (Uint16, décimètres au-dessus de
# « base »), masque.png (rouge = forêt, vert = eau, bleu = bâti), batiments.bin, apercu.jpg.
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

import canopee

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


def itineraire(wps, profil='car', optimisation='shortest', boucle=True):
    """Boucle : retour au premier point. Sinon (« boucle »: false) : du premier au dernier point."""
    a = wps[0]
    b = a if boucle else wps[-1]
    mid = wps[1:] if boucle else wps[1:-1]
    q = dict(resource='bdtopo-osrm', profile=profil, optimization=optimisation,
             start=f'{a[0]},{a[1]}', end=f'{b[0]},{b[1]}',
             intermediates='|'.join(f'{x},{y}' for x, y in mid),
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


def reechantillonne(xz, pas, boucle=True):
    """Points régulièrement espacés de « pas » mètres le long de la boucle fermée (ou du tracé ouvert)."""
    pts = xz + [xz[0]] if boucle else list(xz)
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


def trous_altitude(alt, mini=-100):
    """Remplace les altitudes invalides (< mini) par l'interpolation linéaire des voisins valides."""
    ok = [i for i, a in enumerate(alt) if a is not None and a > mini]
    if not ok or len(ok) == len(alt):
        return alt
    out = list(alt)
    for i in range(len(out)):
        if out[i] is not None and out[i] > mini:
            continue
        g = max((k for k in ok if k < i), default=None)
        d = min((k for k in ok if k > i), default=None)
        if g is None:
            out[i] = alt[d]
        elif d is None:
            out[i] = alt[g]
        else:
            out[i] = alt[g] + (alt[d] - alt[g]) * (i - g) / (d - g)
    print(f'  {len(alt) - len(ok)} altitude(s) manquante(s) interpolée(s)')
    return out


def lisse(alt, k):
    """Moyenne glissante à ± k points, deux passes ; les extrémités gardent leur altitude."""
    for _ in range(2):
        n = len(alt)
        alt = [sum(alt[i - h:i + h + 1]) / (2 * h + 1) for i in range(n) for h in [min(k, i, n - 1 - i)]]
    return alt


def altitudes_ign(lonlat, lot=100):
    """Altitudes RGE ALTI, par lots envoyés en parallèle (le service est lent par moments)."""
    from concurrent.futures import ThreadPoolExecutor

    def un(s):
        part = lonlat[s:s + lot]
        q = dict(lon='|'.join(f'{a:.6f}' for a, _ in part), lat='|'.join(f'{b:.6f}' for _, b in part),
                 resource='ign_rge_alti_wld', zonly='true')
        return json.loads(get(f'{GEOPF}/altimetrie/1.0/calcul/alti/rest/elevation.json?' + urllib.parse.urlencode(q),
                              timeout=60, tries=6))['elevations']

    with ThreadPoolExecutor(2) as ex:
        parts = list(ex.map(un, range(0, len(lonlat), lot)))
    out = [e for p in parts for e in p]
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



def wfs(couche, bbox, props, pas=0.04):
    """Objets BD TOPO (WFS Géoplateforme) dans l'emprise [lon1, lat1, lon2, lat2], par carreaux.
    Gardés en cache (outils/parcours/.cache/, non versionné) : le service est lent."""
    import hashlib
    cle = hashlib.sha1(json.dumps([couche, [round(v, 6) for v in bbox], props, pas]).encode()).hexdigest()[:16]
    cache = os.path.join(os.path.dirname(__file__), '.cache', f'wfs-{couche}-{cle}.json')
    if os.path.exists(cache):
        with open(cache) as f:
            out = json.load(f)
        print(f'  {couche} : {len(out)} objets (cache)')
        return out
    lon1, lat1, lon2, lat2 = bbox
    vus, out = set(), []
    nx = max(1, math.ceil((lon2 - lon1) / pas))
    ny = max(1, math.ceil((lat2 - lat1) / pas))
    for j in range(ny):
        for i in range(nx):
            a, b = lon1 + i * (lon2 - lon1) / nx, lat1 + j * (lat2 - lat1) / ny
            c, d = lon1 + (i + 1) * (lon2 - lon1) / nx, lat1 + (j + 1) * (lat2 - lat1) / ny
            debut = 0
            while True:
                q = dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature', TYPENAMES=f'BDTOPO_V3:{couche}',
                         BBOX=f'{b},{a},{d},{c},urn:ogc:def:crs:EPSG::4326', OUTPUTFORMAT='application/json',
                         COUNT=5000, STARTINDEX=debut, PROPERTYNAME=','.join(['cleabs', 'geometrie'] + props))
                fs = json.loads(get(f'{GEOPF}/wfs/ows?' + urllib.parse.urlencode(q)))['features']
                for f in fs:
                    k = f['properties']['cleabs']
                    if k not in vus and f['geometry']:
                        vus.add(k)
                        out.append(f)
                if len(fs) < 5000:
                    break
                debut += 5000
    print(f'  {couche} : {len(out)} objets')
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    with open(cache, 'w') as f:
        json.dump(out, f)
    return out


def anneaux(geom):
    """Anneaux (extérieur, trous) de chaque polygone d'une géométrie GeoJSON."""
    t, c = geom['type'], geom['coordinates']
    if t == 'Polygon':
        return [c]
    if t == 'MultiPolygon':
        return c
    return []


FORET = {'Bois', 'Forêt fermée de feuillus', 'Forêt fermée de conifères', 'Forêt fermée mixte', 'Forêt ouverte',
         'Peupleraie', 'Haie', 'Lande ligneuse', 'Verger'}


def sens_des_rangs(ring, k):
    """Direction des rangs d'une parcelle de vigne (degrés, 0–180, depuis l'est vers le sud) :
    côté le plus long du rectangle d'aire minimale de l'enveloppe convexe."""
    pts = sorted(set((x * k, -y) for x, y in ring))
    if len(pts) < 3:
        return 0.0

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for q in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0:
            lo.pop()
        lo.append(q)
    for q in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], q) <= 0:
            hi.pop()
        hi.append(q)
    hull = lo[:-1] + hi[:-1]
    best = None
    for i in range(len(hull)):
        a, b = hull[i], hull[(i + 1) % len(hull)]
        l = math.hypot(b[0] - a[0], b[1] - a[1])
        if l == 0:
            continue
        ux, uy = (b[0] - a[0]) / l, (b[1] - a[1]) / l
        us = [p[0] * ux + p[1] * uy for p in hull]
        vs = [-p[0] * uy + p[1] * ux for p in hull]
        lu, lv = max(us) - min(us), max(vs) - min(vs)
        if best is None or lu * lv < best[0]:
            ang = math.atan2(uy, ux) if lu >= lv else math.atan2(ux, -uy)
            best = (lu * lv, ang)
    return math.degrees(best[1]) % 180 if best else 0.0


def masque_bdtopo(bbox, size, veg, eau, bati, vignes=()):
    """Masque exact (rouge = végétation arborée, vert = eau, bleu = bâti) dessiné depuis la BD TOPO.
    Vignes : rouge entre 8 et 108 = 8 + sens des rangs (0–180°) × 100/180, sous le seuil de la forêt."""
    from PIL import ImageDraw
    lon1, lat1, lon2, lat2 = bbox
    k = math.cos(math.radians((lat1 + lat2) / 2))

    def px(p):
        return ((p[0] - lon1) / (lon2 - lon1) * size, (lat2 - p[1]) / (lat2 - lat1) * size)

    canaux = []
    for n, objs in enumerate((veg, eau, bati)):
        im = Image.new('L', (size, size), 0)
        dr = ImageDraw.Draw(im)
        if n == 0:
            for f in vignes:
                for poly in anneaux(f['geometry']):
                    if len(poly[0]) >= 3:
                        code = 8 + round(sens_des_rangs(poly[0], k) / 180 * 100) % 101
                        for j, ring in enumerate(poly):
                            dr.polygon([px(p) for p in ring], fill=0 if j else code)
        for f in objs:
            for poly in anneaux(f['geometry']):
                for k, ring in enumerate(poly):
                    if len(ring) >= 3:
                        dr.polygon([px(p) for p in ring], fill=0 if k else 255)
        canaux.append(im)
    return Image.merge('RGB', canaux)


def simplifie(pts, tol):
    """Douglas-Peucker (pts : liste de (x, z) en m)."""
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz) or 1e-9
    best, k = -1, 0
    for i in range(1, len(pts) - 1):
        d = abs((pts[i][0] - a[0]) * dz - (pts[i][1] - a[1]) * dx) / L
        if d > best:
            best, k = d, i
    if best <= tol:
        return [a, b]
    return simplifie(pts[:k + 1], tol)[:-1] + simplifie(pts[k:], tol)


class Proche:
    """Distance approchée à la route (points tous les ~10 m, grille de 50 m)."""

    def __init__(self, route, cell=50):
        self.cell = cell
        self.g = {}
        for k, (x, z) in enumerate(route):
            self.g.setdefault((int(x // cell), int(z // cell)), []).append((x, z, k))

    def __call__(self, x, z, r):
        c = self.cell
        n = int(r // c) + 1
        best, bk = r * r, -1
        cx, cz = int(x // c), int(z // c)
        for j in range(cz - n, cz + n + 1):
            for i in range(cx - n, cx + n + 1):
                for px_, pz, k in self.g.get((i, j), ()):
                    d = (px_ - x) ** 2 + (pz - z) ** 2
                    if d < best:
                        best, bk = d, k
        return math.sqrt(best), bk


def genre(p):
    """0 habitation, 1 industriel / agricole / commercial, 2 monument (église, château…), 3 annexe légère."""
    nat = p.get('nature') or ''
    if p.get('construction_legere'):
        return 3
    if nat in ('Eglise', 'Chapelle', 'Château', 'Tour, donjon', 'Monument', 'Fort, blockhaus, casemate', 'Arc de triomphe'):
        return 2
    if nat.startswith('Industriel') or nat in ('Silo', 'Serre'):
        return 1
    return 0


def batiments(objs, proj, proche, rayon, out_path):
    """batiments.bin : Int16 [n, puis par bâtiment : hauteur (dm), genre, nb points, x, z… (pas de 0,5 m)]."""
    import struct
    data = []
    n = 0
    for f in objs:
        p = f['properties']
        polys = anneaux(f['geometry'])
        if not polys:
            continue
        ring = max(polys, key=lambda q: len(q[0]))[0]
        xz = [proj.xz(c[0], c[1]) for c in ring]
        mx = sum(x for x, _ in xz) / len(xz)
        mz = sum(z for _, z in xz) / len(xz)
        if proche(mx, mz, rayon)[1] < 0:
            continue
        if xz[0] == xz[-1]:
            xz = xz[:-1]
        net = []
        for q in xz:
            if not net or math.dist(net[-1], q) > 0.4:
                net.append(q)
        # Anneau fermé : coupé au sommet le plus éloigné du premier, chaque moitié simplifiée.
        if len(net) > 4:
            k = max(range(len(net)), key=lambda i: math.dist(net[0], net[i]))
            net = simplifie(net[:k + 1], 0.35)[:-1] + simplifie(net[k:] + [net[0]], 0.35)[:-1]
        if len(net) < 3 or len(net) > 400:
            continue
        h = p.get('hauteur')
        if not h:
            h = (p.get('nombre_d_etages') or 2) * 3.0
        h = max(2.5, min(150.0, float(h)))
        pts = []
        for x, z in net:
            ix, iz = round(x * 2), round(z * 2)
            if not (-32767 <= ix <= 32767 and -32767 <= iz <= 32767):
                pts = None
                break
            pts += [ix, iz]
        if not pts:
            continue
        data += [round(h * 10), genre(p), len(net)] + pts
        n += 1
    with open(out_path, 'wb') as fh:
        fh.write(struct.pack(f'<{len(data) + 1}h', n, *data))
    print(f'  {n} bâtiments gardés ({os.path.getsize(out_path) // 1024} Ko)')


def ponts(objs, proj, route, alt, proche):
    """Altitude des ponts (géométrie 3D BD TOPO, la chaussée) ; renvoie les plages d'indices sur un pont."""
    seg = []
    for f in objs:
        p = f['properties']
        try:
            pos = int(p.get('position_par_rapport_au_sol'))
        except (TypeError, ValueError):
            continue  # « Gué ou radier » et autres : au sol
        if pos == 0:
            continue  # au sol ; sinon pont (> 0) ou tunnel (< 0) : altitude de la chaussée
        if f['geometry']['type'] != 'LineString':
            continue
        c = f['geometry']['coordinates']
        pts = [(*proj.xz(q[0], q[1]), q[2] if len(q) > 2 else None) for q in c]
        for a, b in zip(pts, pts[1:]):
            seg.append((a, b, pos))
    sur = [False] * len(route)
    for k, (x, z) in enumerate(route):
        for a, b, pos in seg:
            if a[2] is None or b[2] is None:
                continue
            dx, dz = b[0] - a[0], b[1] - a[1]
            L2 = dx * dx + dz * dz or 1e-9
            t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / L2))
            if math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < 4:
                alt[k] = a[2] + (b[2] - a[2]) * t
                sur[k] = pos >= 1
                break
    plages, k = [], 0
    while k < len(sur):
        if sur[k]:
            d = k
            while k < len(sur) and sur[k]:
                k += 1
            if k - d >= 3:
                plages.append([d, k - 1])
        else:
            k += 1
    print(f'  ponts : {plages}')
    return plages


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
    if cfg.get('trace'):
        # Tracé déjà calculé (pistes cyclables : trace_cyclable.py), [[lon, lat], ...].
        pts = [tuple(p) for p in json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', cfg['trace'])))]
        dist = sum(math.dist(Projection(*pts[0]).xz(*pts[i]), Projection(*pts[0]).xz(*pts[i + 1])) for i in range(len(pts) - 1))
    else:
        pts, dist = itineraire(cfg['waypoints'], cfg.get('profil', 'car'), cfg.get('optimisation', 'shortest'),
                               cfg.get('boucle', True))
    pts = sans_impasses(pts)
    lons = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    proj = Projection((min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2)
    xz = [proj.xz(*p) for p in pts]
    route, total = reechantillonne(xz, cfg.get('pas', 10), cfg.get('boucle', True))
    print(f'  {total:.0f} m (IGN : {dist:.0f} m), {len(route)} points')

    print('Altitude de la route (RGE ALTI)…')
    # Altitudes mémorisées entre deux essais (le service est lent) : outils/parcours/.cache/ (non versionné).
    cache = os.path.join(os.path.dirname(__file__), '.cache', f"{cfg['id']}-alt.json")
    key = [round(route[0][0], 2), round(route[0][1], 2), len(route)]
    alt = None
    if os.path.exists(cache):
        c = json.load(open(cache))
        if c.get('key') == key:
            alt = c['alt']
            print('  altitudes reprises du cache')
    if alt is None:
        alt = altitudes_ign([proj.lonlat(x, z) for x, z in route])
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        json.dump({'key': key, 'alt': alt}, open(cache, 'w'))
    # Points sans donnée (« nodata » du service, -99999) : interpolés entre les voisins valides.
    alt = trous_altitude(alt)
    # Routes en balcon : l'altitude IGN saute entre la chaussée et le ravin (pentes de −37 % et
    # +22 % dans l'Aubisque). « lissage » (m) : demi-largeur d'une moyenne glissante, passée deux fois.
    if cfg.get('lissage'):
        alt = lisse(alt, round(cfg['lissage'] / cfg.get('pas', 10)))
    proche = Proche(route)
    ll = [proj.lonlat(x, z) for x, z in route]
    mg = (cfg.get('rayon_bati', 260) + 50) / 70000
    rb = [min(a for a, _ in ll) - mg, min(b for _, b in ll) - mg, max(a for a, _ in ll) + mg, max(b for _, b in ll) + mg]
    print('Ponts (BD TOPO)…')
    plages = ponts(wfs('troncon_de_route', rb, ['position_par_rapport_au_sol'], 0.03), proj, route, alt, proche)
    # La BD TOPO note −1000 les altitudes inconnues des tronçons 3D : interpolées aussi.
    alt = trous_altitude(alt)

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

    # Emprise en degrés (coins de la grille) : sert à demander la photo aérienne et à la placer.
    lon1, lat2 = proj.lonlat(gx0, gz0)
    lon2, lat1 = proj.lonlat(gx0 + (nx - 1) * sp, gz0 + (nz - 1) * sp)
    bbox = [lon1, lat1, lon2, lat2]
    print('Photo aérienne (aperçu)…')
    img = ortho(bbox, 2048) if not os.environ.get('ORTHO') else Image.open(os.environ['ORTHO']).convert('RGB')
    img.resize((512, 512), Image.LANCZOS).save(os.path.join(out_dir, 'apercu.jpg'), quality=80)
    print('BD TOPO : végétation, eau, bâtiments…')
    zones = wfs('zone_de_vegetation', bbox, ['nature'])
    veg = [f for f in zones if f['properties'].get('nature') in FORET]
    vignes = [f for f in zones if f['properties'].get('nature') == 'Vigne']
    print(f'  {len(vignes)} parcelles de vigne')
    eau = [f for f in wfs('surface_hydrographique', bbox, ['persistance']) if f['properties'].get('persistance') != 'Intermittent']
    rayon = cfg.get('rayon_bati', 260)
    bati = wfs('batiment', rb if rayon < 600 else bbox, ['hauteur', 'nombre_d_etages', 'nature', 'construction_legere'], 0.02)
    masque = masque_bdtopo(bbox, cfg.get('masque', 1024), veg, eau, bati, vignes)
    masque.save(os.path.join(out_dir, 'masque.png'), optimize=True)
    # Pays plat : le relief Terrarium compte la cime des arbres, on la retire (canopee.py, 0.7.1).
    if cfg.get('canopee', True) and max(alt) - min(alt) <= canopee.PLAT_M:
        H, med = canopee.sans_canopee(H, nx, nz, gx0, gz0, sp, canopee.part_foret(masque, nx, nz), list(zip(xs, zs, alt)))
        print(f'  canopée retirée du relief : {med:.1f} m (médiane)')
    base = math.floor(min(H)) - 5
    import struct
    with open(os.path.join(out_dir, 'relief.bin'), 'wb') as f:
        f.write(struct.pack(f'<{len(H)}H', *[max(0, min(65535, round((h - base) * 10))) for h in H]))
    batiments(bati, proj, proche, rayon, os.path.join(out_dir, 'batiments.bin'))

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
        'ponts': plages,
        'ville': bool(cfg.get('ville')),
        # Réglages de rendu repris tels quels de la configuration (style de ville, couleur de l'eau,
        # type de chaque pont dans l'ordre des plages : 'arches', 'levant' ou '').
        **{k: cfg[k] for k in ('style', 'eau', 'ponts_type', 'piste') if k in cfg},
        'credits': 'IGN – BD TOPO (bâtiments, eau, végétation, ponts), RGE ALTI, BD ORTHO (Licence Ouverte 2.0) ; relief Mapzen/Tilezen (EU-DEM, Copernicus)',
    }
    with open(os.path.join(out_dir, 'parcours.json'), 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    print('Fait :', out_dir)


if __name__ == '__main__':
    main()

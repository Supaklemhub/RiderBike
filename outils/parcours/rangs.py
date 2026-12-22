#!/usr/bin/env python3
# RiderBike — sens des rangs de vigne mesuré sur la photo aérienne (0.13.16).
#   python3 outils/parcours/rangs.py public/parcours/<id> [...]
# Le sens était deviné par construire_parcours.py (côté le plus long de la parcelle) : souvent
# faux (capture de l'utilisateur aux Graves). Ici, pour chaque parcelle du masque (pixels rouges
# 8–108 de même valeur, reliés) à moins de RAYON m du tracé : BD ORTHO (WMS-R IGN, Licence Ouverte
# 2.0) à ~0,5 m/pixel, tenseur de structure des gradients sommé sur la parcelle (bords retirés) ;
# les rangs sont perpendiculaires au gradient dominant. Si la cohérence est trop faible (jeunes
# plants, herbe entre les rangs), l'ancienne valeur reste. Réécrit seulement les pixels de vigne de
# masque.png ; parcours.json n'est pas touché. Cache des photos : outils/parcours/.cache/rangs-<id>/.
# SPDX-License-Identifier: AGPL-3.0-or-later
import io
import json
import math
import os
import sys
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import GEOPF, get  # noqa: E402

RAYON = 400  # m autour du tracé
BLOC = 96  # pixels du masque par photo
MPX = 0.5  # m par pixel de photo
COHERENCE = 0.12
R_TERRE = 6378137


def photo(cache, w, s, e, n, pw, ph):
    f = os.path.join(cache, f'{w:.6f}_{s:.6f}_{pw}x{ph}.jpg')
    if os.path.exists(f):
        return Image.open(f).convert('L')
    q = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS='ORTHOIMAGERY.ORTHOPHOTOS',
             CRS='EPSG:4326', BBOX=f'{s},{w},{n},{e}', WIDTH=pw, HEIGHT=ph, FORMAT='image/jpeg', STYLES='')
    data = get(f'{GEOPF}/wms-r?' + urllib.parse.urlencode(q))
    with open(f, 'wb') as o:
        o.write(data)
    return Image.open(io.BytesIO(data)).convert('L')


def traite(dossier):
    d = json.load(open(os.path.join(dossier, 'parcours.json')))
    pid = d['id']
    w0, s0, e0, n0 = d['emprise']
    lon0, lat0 = d['origine']['lon'], d['origine']['lat']
    kx = math.pi / 180 * R_TERRE * math.cos(math.radians(lat0))
    kz = math.pi / 180 * R_TERRE
    img = Image.open(os.path.join(dossier, 'masque.png'))
    mode = img.mode
    m = np.array(img.convert('RGBA' if 'A' in mode else 'RGB'))
    H, W = m.shape[:2]
    r = m[..., 0].astype(np.int32)
    vigne = (r >= 8) & (r <= 108)
    if not vigne.any():
        print(f'{pid} : pas de vigne')
        return
    lon = w0 + (np.arange(W) + 0.5) / W * (e0 - w0)
    lat = n0 - (np.arange(H) + 0.5) / H * (n0 - s0)
    X = (lon - lon0) * kx
    Z = -(lat - lat0) * kz
    route = np.c_[d['route']['x'], d['route']['z']]
    tree = cKDTree(route)
    jj, ii = np.nonzero(vigne)
    dist, _ = tree.query(np.c_[X[ii], Z[jj]])
    proche = np.zeros_like(vigne)
    proche[jj[dist < RAYON], ii[dist < RAYON]] = True
    # Parcelles : pixels reliés de même code.
    lab = np.zeros((H, W), np.int32)
    nlab = 0
    for code in np.unique(r[vigne]):
        l, k = ndimage.label(vigne & (r == code))
        lab[l > 0] = l[l > 0] + nlab
        nlab += k
    garde = np.unique(lab[proche])
    garde = garde[garde > 0]
    print(f'{pid} : {nlab} parcelles, {len(garde)} à moins de {RAYON} m')
    # Tenseur sommé par pixel du masque, seulement dans les blocs utiles.
    J = np.zeros((H, W, 3), np.float64)
    utile = np.isin(lab, garde)
    blocs = [(bx, by) for by in range(0, H, BLOC) for bx in range(0, W, BLOC) if utile[by:by + BLOC, bx:bx + BLOC].any()]
    print(f'  {len(blocs)} photos')
    cache = os.path.join(os.path.dirname(__file__), '.cache', f'rangs-{pid}')
    os.makedirs(cache, exist_ok=True)
    dlon = (e0 - w0) / W
    dlat = (n0 - s0) / H

    def un(b):
        bx, by = b
        bw, bh = min(BLOC, W - bx), min(BLOC, H - by)
        w, e = w0 + bx * dlon, w0 + (bx + bw) * dlon
        n, s = n0 - by * dlat, n0 - (by + bh) * dlat
        # Taille en pixels : carrés en mètres, multiple de la taille du bloc.
        f = max(1, round(abs(e - w) * kx / MPX / bw))
        g = max(1, round(abs(n - s) * kz / MPX / bh))
        return b, bw, bh, f, g, photo(cache, w, s, e, n, bw * f, bh * g)

    with ThreadPoolExecutor(6) as ex:
        for k, (b, bw, bh, f, g, ph) in enumerate(ex.map(un, blocs)):
            a = ndimage.gaussian_filter(np.asarray(ph, np.float32), 1.0)
            gx = ndimage.sobel(a, 1)
            gy = ndimage.sobel(a, 0)
            for c, v in enumerate((gx * gx, gx * gy, gy * gy)):
                J[b[1]:b[1] + bh, b[0]:b[0] + bw, c] = v.reshape(bh, g, bw, f).sum(axis=(1, 3))
            if k % 50 == 0:
                print(f'  photo {k}/{len(blocs)}')
    changees = 0
    for L in garde:
        zone = lab == L
        coeur = ndimage.binary_erosion(zone)
        if coeur.sum() < 3:
            coeur = zone
        jxx, jxy, jyy = (J[..., c][coeur].sum() for c in range(3))
        tr = jxx + jyy
        if tr <= 0:
            continue
        coh = math.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / tr
        if coh < COHERENCE:
            continue
        # Gradient dominant (x vers l'est, y vers le sud) ; rangs à 90°.
        theta = 0.5 * math.atan2(2 * jxy, jxx - jyy) + math.pi / 2
        deg = math.degrees(theta) % 180
        code = int(round(8 + deg * 100 / 180)) % 108
        code = max(8, code)
        old = int(r[zone][0])
        if abs(old - code) > 1:
            changees += 1
        m[..., 0][zone] = code
    Image.fromarray(m).save(os.path.join(dossier, 'masque.png'), optimize=True)
    print(f'  {changees} parcelles changées')


if __name__ == '__main__':
    for dd in sys.argv[1:]:
        traite(dd)

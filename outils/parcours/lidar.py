#!/usr/bin/env python3
"""RiderBike — LiDAR HD de l'IGN (0.8.43) : vrais toits et vrais arbres le long d'un parcours réel.

Usage : python3 outils/parcours/lidar.py public/parcours/<id>

Lit parcours.json et batiments.bin (déjà construits par construire_parcours.py), télécharge le
modèle numérique de hauteur LiDAR HD (MNH : hauteur au-dessus du sol, maille 0,5 m) et la photo
aérienne BD ORTHO par dalles de 512 m dans un couloir autour du tracé, puis écrit lidar.bin :

  Int16 LE : version (2), nb bâtiments N (même ordre que batiments.bin), nb arbres T sur deux mots
  (16 bits bas, 16 bits hauts : plus de 32 767 arbres),
  puis N × [gouttière (dm, −1 inconnu), faîtage (dm), couleur du toit RGB565 (bits bruts), drapeaux]
  puis T × [x, z (pas de 0,5 m), hauteur (dm), rayon du houppier (dm)].

Drapeaux : 1 = toit plat. Ajoute « lidar »: 1 dans parcours.json (rien d'autre n'y change, à part
les crédits). Données IGN LiDAR HD et BD ORTHO : Licence Ouverte 2.0. Cache : outils/parcours/.cache/.
"""
import io
import json
import math
import os
import struct
import sys
import urllib.parse

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import GEOPF, Projection, get  # noqa: E402

TILE = 512.0  # m
PX = 0.5  # m par pixel
N = int(TILE / PX)
CORRIDOR = 260.0  # m : dalles téléchargées si la route passe à moins de cette distance
TREE_R = 170.0  # m : arbres gardés jusqu'à cette distance de la route
MNH = 'IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G'


def wms(layer, bbox, fmt):
    lon1, lat1, lon2, lat2 = bbox
    q = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS=layer, STYLES='', CRS='EPSG:4326',
             BBOX=f'{lat1},{lon1},{lat2},{lon2}', WIDTH=N, HEIGHT=N, FORMAT=fmt)
    return get(f'{GEOPF}/wms-r?' + urllib.parse.urlencode(q))


def read_buildings(path):
    a = np.fromfile(path, '<i2')
    n = int(a[0])
    out = []
    k = 1
    for _ in range(n):
        h, kind, np_ = int(a[k]), int(a[k + 1]), int(a[k + 2])
        pts = a[k + 3:k + 3 + np_ * 2].astype(np.float64) / 2
        out.append((h / 10, kind, pts.reshape(-1, 2)))
        k += 3 + np_ * 2
    return out


class Tiles:
    """Dalles de 512 m (repère local x vers l'est, z vers le sud), MNH en float32 et photo en RVB."""

    def __init__(self, cid, proj, keys):
        self.proj = proj
        self.mnh = {}
        self.rgb = {}
        cache = os.path.join(os.path.dirname(__file__), '.cache', f'lidar-{cid}')
        os.makedirs(cache, exist_ok=True)
        for n, (i, j) in enumerate(sorted(keys)):
            f = os.path.join(cache, f'{i}_{j}.npz')
            if os.path.exists(f):
                d = np.load(f)
                self.mnh[(i, j)], self.rgb[(i, j)] = d['h'], d['c']
                continue
            x0, z0 = i * TILE, j * TILE
            # Bords des pixels : x0 … x0 + TILE (ouest → est), z0 … z0 + TILE (nord → sud).
            lon1, lat2 = proj.lonlat(x0, z0)
            lon2, lat1 = proj.lonlat(x0 + TILE, z0 + TILE)
            bb = [lon1, lat1, lon2, lat2]
            h = np.frombuffer(wms(MNH, bb, 'image/x-bil;bits=32'), '<f4').reshape(N, N).copy()
            h[~np.isfinite(h) | (h < -50) | (h > 300)] = np.nan
            c = np.asarray(Image.open(io.BytesIO(wms('ORTHOIMAGERY.ORTHOPHOTOS', bb, 'image/jpeg'))).convert('RGB'))
            np.savez_compressed(f, h=h.astype(np.float32), c=c)
            self.mnh[(i, j)], self.rgb[(i, j)] = h, c
            print(f'  dalle {n + 1}/{len(keys)}', flush=True)

    def sample(self, xs, zs, rgb=False):
        """Valeurs aux points (x, z) : NaN hors des dalles."""
        i = np.floor(xs / TILE).astype(int)
        j = np.floor(zs / TILE).astype(int)
        out = np.full((len(xs), 3) if rgb else len(xs), np.nan)
        for key in set(zip(i.tolist(), j.tolist())):
            src = (self.rgb if rgb else self.mnh).get(key)
            if src is None:
                continue
            m = (i == key[0]) & (j == key[1])
            px = np.clip(((xs[m] - key[0] * TILE) / PX).astype(int), 0, N - 1)
            pz = np.clip(((zs[m] - key[1] * TILE) / PX).astype(int), 0, N - 1)
            out[m] = src[pz, px]
        return out


def inside(poly, xs, zs):
    """Points dans le polygone (règle pair-impair), vectorisé."""
    res = np.zeros(len(xs), bool)
    n = len(poly)
    for k in range(n):
        x1, z1 = poly[k]
        x2, z2 = poly[(k + 1) % n]
        c = ((z1 > zs) != (z2 > zs)) & (xs < (x2 - x1) * (zs - z1) / ((z2 - z1) or 1e-12) + x1)
        res ^= c
    return res


def edge_dist(poly, xs, zs):
    d = np.full(len(xs), np.inf)
    n = len(poly)
    for k in range(n):
        ax, az = poly[k]
        bx, bz = poly[(k + 1) % n]
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz or 1e-12
        t = np.clip(((xs - ax) * dx + (zs - az) * dz) / l2, 0, 1)
        d = np.minimum(d, np.hypot(xs - ax - t * dx, zs - az - t * dz))
    return d


def roofs(tiles, blds):
    out = []
    stats = [0, 0, 0]
    for h0, kind, poly in blds:
        x0, z0 = poly.min(0)
        x1, z1 = poly.max(0)
        gx, gz = np.meshgrid(np.arange(x0 + 0.25, x1, PX), np.arange(z0 + 0.25, z1, PX))
        gx, gz = gx.ravel(), gz.ravel()
        m = inside(poly, gx, gz)
        gx, gz = gx[m], gz[m]
        if len(gx) < 6:
            out.append((-1, -1, 0, 0))
            continue
        # Bords du toit écartés (0,6 m : pixels à cheval sur le sol ou le débord).
        e = edge_dist(poly, gx, gz) > 0.6
        if e.sum() >= 6:
            gx, gz = gx[e], gz[e]
        hs = tiles.sample(gx, gz)
        ok = np.isfinite(hs)
        if ok.sum() < 6 or np.nanpercentile(hs, 90) < 1.8:
            # Pas de donnée ou bâtiment absent du relevé (démoli, sous les arbres).
            out.append((-1, -1, 0, 0))
            stats[2] += 1
            continue
        hs = hs[ok]
        eave = float(np.percentile(hs, 12))
        ridge = float(np.percentile(hs, 97))
        flat = ridge - eave < 0.7
        c = tiles.sample(gx[ok], gz[ok], rgb=True)
        c = np.nanmedian(c, axis=0)
        r, g, b = [int(max(0, min(255, v))) for v in c]
        rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
        if rgb565 >= 32768:
            rgb565 -= 65536
        out.append((round(eave * 10), round(ridge * 10), rgb565, 1 if flat else 0))
        stats[1 if flat else 0] += 1
    print(f'  toits : {stats[0]} à pans, {stats[1]} plats, {stats[2]} sans donnée')
    return out


def trees(tiles, blds, kd):
    """Sommets d'arbres : maxima locaux du MNH lissé, hors bâtiments, ≥ 2,2 m."""
    res = []
    for (i, j), h in tiles.mnh.items():
        x0, z0 = i * TILE, j * TILE
        # Masque des bâtiments (élargi de 1 m) dans la dalle.
        mask = Image.new('L', (N, N), 0)
        dr = ImageDraw.Draw(mask)
        for _, _, poly in blds:
            if poly[:, 0].max() < x0 - 5 or poly[:, 0].min() > x0 + TILE + 5 or poly[:, 1].max() < z0 - 5 or poly[:, 1].min() > z0 + TILE + 5:
                continue
            dr.polygon([((x - x0) / PX, (z - z0) / PX) for x, z in poly], fill=255)
        bm = ndimage.binary_dilation(np.asarray(mask) > 0, iterations=2)
        hh = np.nan_to_num(h, nan=0.0)
        hh[bm] = 0
        s = ndimage.gaussian_filter(hh, 1.6)
        mx = ndimage.maximum_filter(s, size=7)
        pk = np.argwhere((s == mx) & (s > 2.2))
        if not len(pk):
            continue
        xs = x0 + (pk[:, 1] + 0.5) * PX
        zs = z0 + (pk[:, 0] + 0.5) * PX
        d, _ = kd.query(np.c_[xs, zs])
        keep = d < TREE_R
        pk, xs, zs = pk[keep], xs[keep], zs[keep]
        hv = s[pk[:, 0], pk[:, 1]]
        # Rayon du houppier : distance médiane (8 directions) où la hauteur tombe sous 55 % du sommet.
        for (pz, px), x, z, top in zip(pk, xs, zs, hv):
            rr = []
            for ang in range(8):
                ca, sa = math.cos(ang * math.pi / 4), math.sin(ang * math.pi / 4)
                r = 1
                while r < 18:
                    qx, qz = int(px + ca * r), int(pz + sa * r)
                    if not (0 <= qx < N and 0 <= qz < N) or s[qz, qx] < top * 0.55:
                        break
                    r += 1
                rr.append(r * PX)
            res.append((x, z, float(hh[pz, px] if hh[pz, px] > 0 else top), float(np.median(rr))))
    # Doublons aux bords des dalles et sommets trop proches : le plus haut gagne.
    res.sort(key=lambda t: -t[2])
    kept = []
    grid = {}
    for x, z, ht, cr in res:
        r = max(1.4, min(4.5, 0.12 * ht + 1.0))
        cx, cz = int(x // 5), int(z // 5)
        clash = False
        for a in range(cx - 1, cx + 2):
            for b in range(cz - 1, cz + 2):
                for (ox, oz) in grid.get((a, b), ()):
                    if (ox - x) ** 2 + (oz - z) ** 2 < r * r:
                        clash = True
                        break
        if clash:
            continue
        grid.setdefault((cx, cz), []).append((x, z))
        kept.append((x, z, ht, max(0.8, min(9.0, cr))))
    print(f'  {len(kept)} arbres (sur {len(res)} sommets)')
    return kept


def main():
    d = sys.argv[1]
    pj = os.path.join(d, 'parcours.json')
    data = json.load(open(pj))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    rx = np.array(data['route']['x'])
    rz = np.array(data['route']['z'])
    # Route densifiée tous les 2 m (distances au tracé).
    pts = []
    for k in range(len(rx) - 1):
        n = max(1, int(math.hypot(rx[k + 1] - rx[k], rz[k + 1] - rz[k]) / 2))
        for t in range(n):
            pts.append((rx[k] + (rx[k + 1] - rx[k]) * t / n, rz[k] + (rz[k + 1] - rz[k]) * t / n))
    kd = cKDTree(np.array(pts))
    keys = set()
    for i in range(int(math.floor((rx.min() - CORRIDOR) / TILE)), int(math.floor((rx.max() + CORRIDOR) / TILE)) + 1):
        for j in range(int(math.floor((rz.min() - CORRIDOR) / TILE)), int(math.floor((rz.max() + CORRIDOR) / TILE)) + 1):
            cx, cz = (i + 0.5) * TILE, (j + 0.5) * TILE
            if kd.query((cx, cz))[0] < CORRIDOR + TILE * 0.71:
                keys.add((i, j))
    print(f'LiDAR HD : {len(keys)} dalles de {TILE:.0f} m…')
    tiles = Tiles(data['id'], proj, keys)
    blds = read_buildings(os.path.join(d, 'batiments.bin'))
    print(f'Toits ({len(blds)} bâtiments)…')
    rf = roofs(tiles, blds)
    print('Arbres…')
    tr = trees(tiles, blds, kd)
    vals = [2, len(rf), len(tr) & 0xFFFF, len(tr) >> 16]
    for r in rf:
        vals += list(r)
    for x, z, ht, cr in tr:
        vals += [round(x * 2), round(z * 2), round(ht * 10), round(cr * 10)]
    vals[2] = vals[2] - 65536 if vals[2] >= 32768 else vals[2]
    vals = [max(-32768, min(32767, int(v))) for v in vals]
    out = os.path.join(d, 'lidar.bin')
    with open(out, 'wb') as f:
        f.write(struct.pack(f'<{len(vals)}h', *vals))
    print(f'  {out} : {os.path.getsize(out) // 1024} Ko')
    data['lidar'] = 1
    if 'LiDAR HD' not in data.get('credits', ''):
        data['credits'] = data.get('credits', '') + ' ; IGN – LiDAR HD (MNH), Licence Ouverte 2.0'
    with open(pj, 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    main()

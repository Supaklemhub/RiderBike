"""RiderBike — relief fin LiDAR HD le long de la route (0.18.8).

Usage : python3 outils/parcours/relief_fin.py public/parcours/<id> [<id> …]

Télécharge le modèle numérique de terrain LiDAR HD de l'IGN (MNT, sol nu) au pas de 2,5 m dans un
couloir de `CORR` m autour du tracé, et écrit relief-fin.bin.gz (gzip) : l'écart (pas de 0,2 m) entre ce MNT et
le relief grossier de relief.bin (maille 20–25 m, interpolé comme `Course.terrain`), par cases de
32 × 32 mailles (80 m). L'écart s'annule sur les 25 derniers mètres du couloir (raccord sans marche).

  Int16 LE : version (1), pas en cm (250), mailles par case (32), nb de cases T sur deux mots,
  puis T × [i, j] (case : x de i·80 à (i+1)·80 m, z de même), puis T × 1024 Int8 (rangées en z).

Ajoute « relief_fin »: 1 dans parcours.json (seul ajout). Données IGN LiDAR HD (MNT) : Licence
Ouverte 2.0. Cache : outils/parcours/.cache/mnt-<id>/.
"""
import gzip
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

STEP = 2.5  # m
CELLS = 32  # mailles par case
CASE = STEP * CELLS  # 80 m
CORR = 75.0  # m
FADE = 25.0  # m
WT = 640.0  # m : dalle WMS (256 px au pas de 2,5 m, alignée sur la grille fine)
WN = int(WT / STEP)
MNT = 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G'


def wms(bbox):
    lon1, lat1, lon2, lat2 = bbox
    q = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', LAYERS=MNT, STYLES='', CRS='EPSG:4326',
             BBOX=f'{lat1},{lon1},{lat2},{lon2}', WIDTH=WN, HEIGHT=WN, FORMAT='image/x-bil;bits=32')
    return get(f'{GEOPF}/wms-r?' + urllib.parse.urlencode(q))


def coarse(data, heights):
    """Relief grossier aux points (x, z), comme `Course.terrain` sans l'accentuation."""
    g = data['relief']
    nx, nz = g['nx'], g['nz']
    H = heights.reshape(nz, nx).astype(np.float64)

    def at(x, z):
        gx = np.clip((x - g['x0']) / g['maille'], 0, nx - 1.001)
        gz = np.clip((z - g['z0']) / g['maille'], 0, nz - 1.001)
        i = np.floor(gx).astype(int)
        j = np.floor(gz).astype(int)
        fx = gx - i
        fz = gz - j
        a = H[j, i] + (H[j, i + 1] - H[j, i]) * fx
        b = H[j + 1, i] + (H[j + 1, i + 1] - H[j + 1, i]) * fx
        return g['base'] + (a + (b - a) * fz) / 10

    return at


def build(d):
    pj = os.path.join(d, 'parcours.json')
    data = json.load(open(pj))
    cid = data['id']
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    heights = np.frombuffer(open(os.path.join(d, 'relief.bin'), 'rb').read(), '<u2')
    base = coarse(data, heights)
    rx, rz = data['route']['x'], data['route']['z']
    pts = []
    for k in range(len(rx) - 1):
        n = max(1, int(math.hypot(rx[k + 1] - rx[k], rz[k + 1] - rz[k]) / 2))
        for t in range(n):
            pts.append((rx[k] + (rx[k + 1] - rx[k]) * t / n, rz[k] + (rz[k + 1] - rz[k]) * t / n))
    pts.append((rx[-1], rz[-1]))
    kd = cKDTree(np.array(pts))
    # Cases de 80 m dont le centre est à moins de CORR + demi-diagonale de la route.
    xs, zs = np.array(pts)[:, 0], np.array(pts)[:, 1]
    cases = []
    for i in range(int(math.floor((xs.min() - CORR) / CASE)), int(math.floor((xs.max() + CORR) / CASE)) + 1):
        for j in range(int(math.floor((zs.min() - CORR) / CASE)), int(math.floor((zs.max() + CORR) / CASE)) + 1):
            if kd.query(((i + 0.5) * CASE, (j + 0.5) * CASE))[0] < CORR + CASE * 0.71:
                cases.append((i, j))
    # Dalles WMS nécessaires.
    wkeys = sorted({(int(math.floor(i * CASE / WT)), int(math.floor(j * CASE / WT))) for i, j in cases})
    cache = os.path.join(os.path.dirname(__file__), '.cache', f'mnt-{cid}')
    os.makedirs(cache, exist_ok=True)
    tiles = {}
    todo = []
    for k in wkeys:
        f = os.path.join(cache, f'{k[0]}_{k[1]}.npy')
        if os.path.exists(f):
            tiles[k] = np.load(f)
        else:
            todo.append((k, f))

    def fetch(job):
        (i, j), f = job
        x0, z0 = i * WT, j * WT
        lon1, lat2 = proj.lonlat(x0, z0)
        lon2, lat1 = proj.lonlat(x0 + WT, z0 + WT)
        h = np.frombuffer(wms([lon1, lat1, lon2, lat2]), '<f4').reshape(WN, WN).copy()
        h[~np.isfinite(h) | (h < -100) | (h > 5000)] = np.nan
        np.save(f, h.astype(np.float32))
        return (i, j), h

    print(f'{cid} : {len(cases)} cases de {CASE:.0f} m, {len(wkeys)} dalles MNT ({len(todo)} à télécharger)…', flush=True)
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(6) as ex:
        for n, (k, h) in enumerate(ex.map(fetch, todo)):
            tiles[k] = h
            if (n + 1) % 20 == 0:
                print(f'  dalle {n + 1}/{len(todo)}', flush=True)
    out = []
    kept = []
    nodata = 0
    for i, j in cases:
        cx = i * CASE + (np.arange(CELLS) + 0.5) * STEP
        cz = j * CASE + (np.arange(CELLS) + 0.5) * STEP
        X, Z = np.meshgrid(cx, cz)
        X, Z = X.ravel(), Z.ravel()
        dist = kd.query(np.stack([X, Z], 1))[0]
        if dist.min() > CORR:
            continue
        wi = np.floor(X / WT).astype(int)
        wj = np.floor(Z / WT).astype(int)
        h = np.full(len(X), np.nan)
        for key in set(zip(wi.tolist(), wj.tolist())):
            t = tiles.get(key)
            if t is None:
                continue
            m = (wi == key[0]) & (wj == key[1])
            px = np.clip(np.floor((X[m] - key[0] * WT) / STEP).astype(int), 0, WN - 1)
            pz = np.clip(np.floor((Z[m] - key[1] * WT) / STEP).astype(int), 0, WN - 1)
            h[m] = t[pz, px]
        off = h - base(X, Z)
        bad = ~np.isfinite(off)
        nodata += int(bad.sum())
        off[bad] = 0
        w = 1 - np.clip((dist - (CORR - FADE)) / FADE, 0, 1)
        w = w * w * (3 - 2 * w)
        q = np.clip(np.round(off * w / 0.2), -127, 127).astype(np.int8)
        if not q.any():
            continue
        kept.append((i, j))
        out.append(q.tobytes())
    head = struct.pack('<5h', 1, int(STEP * 100), CELLS, len(kept) & 0xFFFF, len(kept) >> 16)
    idx = b''.join(struct.pack('<2h', i, j) for i, j in kept)
    # Compressé (gzip, ≈ 4,5 fois plus petit) : l'appli le décompresse par DecompressionStream.
    with gzip.open(os.path.join(d, 'relief-fin.bin.gz'), 'wb', 9) as f:
        f.write(head + idx + b''.join(out))
    old = os.path.join(d, 'relief-fin.bin')
    if os.path.exists(old):
        os.remove(old)
    data['relief_fin'] = 1
    with open(pj, 'w') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    total = len(kept) * CELLS * CELLS
    print(f'{cid} : {len(kept)} cases, {total * 1.0 / 1e6:.2f} Mo, sans donnée {100 * nodata / max(1, total):.1f} %', flush=True)


if __name__ == '__main__':
    for d in sys.argv[1:]:
        build(d.rstrip('/'))

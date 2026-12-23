"""RiderBike — vraies haies champêtres (BD TOPO « haie ») le long d'un parcours (0.18.8).

Usage : python3 outils/parcours/haies.py public/parcours/<id> [<id> …]

Lit les haies linéaires de la BD TOPO (thème végétation, tracées sur l'orthophoto) dans l'emprise,
garde les morceaux à moins de `RAYON` m du tracé et à plus de `PRES` m de son axe (pas sur la
chaussée), les découpe en segments d'au plus 8 m et écrit haies.bin :

  Int16 LE : version (1), nb de segments S sur deux mots,
  puis S × [x1, z1, x2, z2 (pas de 0,5 m), hauteur (dm, 0 = inconnue), graine].

Ajoute « haies »: 1 dans parcours.json (seul ajout). Aucun identifiant n'est gardé. Données IGN
BD TOPO : Licence Ouverte 2.0. Cache : outils/parcours/.cache/.
"""
import json
import math
import os
import struct
import sys
import zlib

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import Projection, wfs  # noqa: E402

RAYON = 240.0  # m
PRES = 6.5  # m de l'axe du parcours
PIECE = 8.0  # m


def lines_of(geom):
    t, c = geom['type'], geom['coordinates']
    if t == 'LineString':
        return [c]
    if t == 'MultiLineString':
        return c
    return []


def build(d):
    pj = os.path.join(d, 'parcours.json')
    data = json.load(open(pj))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    rx, rz = data['route']['x'], data['route']['z']
    pts = []
    for k in range(len(rx) - 1):
        n = max(1, int(math.hypot(rx[k + 1] - rx[k], rz[k + 1] - rz[k]) / 2))
        for t in range(n):
            pts.append((rx[k] + (rx[k + 1] - rx[k]) * t / n, rz[k] + (rz[k + 1] - rz[k]) * t / n))
    pts.append((rx[-1], rz[-1]))
    kd = cKDTree(np.array(pts))
    feats = wfs('haie', data['emprise'], ['hauteur'])
    segs = []
    for f in feats:
        h = f['properties'].get('hauteur') or 0
        for line in lines_of(f['geometry']):
            xz = [proj.xz(p[0], p[1]) for p in line]
            for k in range(len(xz) - 1):
                (x0, z0), (x1, z1) = xz[k], xz[k + 1]
                L = math.hypot(x1 - x0, z1 - z0)
                if L < 0.5:
                    continue
                n = max(1, math.ceil(L / PIECE))
                for t in range(n):
                    a = (x0 + (x1 - x0) * t / n, z0 + (z1 - z0) * t / n)
                    b = (x0 + (x1 - x0) * (t + 1) / n, z0 + (z1 - z0) * (t + 1) / n)
                    m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
                    da, db, dm = (kd.query(p)[0] for p in (a, b, m))
                    if dm > RAYON or min(da, db, dm) < PRES:
                        continue
                    seed = zlib.crc32(f'{round(m[0])},{round(m[1])}'.encode()) & 0x7FFF
                    segs.append((a, b, float(h), seed))
    vals = []
    for a, b, h, seed in segs:
        vals += [round(a[0] * 2), round(a[1] * 2), round(b[0] * 2), round(b[1] * 2), round(h * 10), seed]
    vals = [max(-32768, min(32767, int(v))) for v in vals]
    head = [1, len(segs) & 0xFFFF, len(segs) >> 16]
    head[1] = head[1] - 65536 if head[1] >= 32768 else head[1]
    with open(os.path.join(d, 'haies.bin'), 'wb') as f:
        f.write(struct.pack(f'<{3 + len(vals)}h', *head, *vals))
    data['haies'] = 1
    with open(pj, 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    km = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b, _, _ in segs) / 1000
    print(f"{data['id']} : {len(segs)} segments, {km:.1f} km de haies", flush=True)


if __name__ == '__main__':
    for d in sys.argv[1:]:
        build(d.rstrip('/'))

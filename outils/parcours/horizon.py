#!/usr/bin/env python3
"""Vrai horizon de montagne (0.27.0) : relief réel et photo aérienne sur 13 km autour du parcours.

Usage : python3 outils/parcours/horizon.py public/parcours/<id>
Écrit horizon.bin (altitudes en dm au-dessus de la base) et horizon.jpg (photo aérienne avec
ombrage du relief et voile de distance cuits dedans), puis la clé « horizon » de parcours.json.
"""
import json, math, os, struct, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import Projection, Terrarium, ortho

DEMI_MIN, N = 13000, 201  # demi-côté minimal (m), points par côté


def main(d):
    data = json.load(open(os.path.join(d, 'parcours.json')))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    xs, zs = data['route']['x'], data['route']['z']
    cx, cz = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
    # Au moins 9 km de paysage au-delà du tracé.
    DEMI = max(DEMI_MIN, max(max(xs) - min(xs), max(zs) - min(zs)) / 2 + 9000)
    x0, z0 = cx - DEMI, cz - DEMI
    pas = 2 * DEMI / (N - 1)
    ter = Terrarium(11)
    H = np.array([[ter.h(*proj.lonlat(x0 + i * pas, z0 + j * pas)) for i in range(N)] for j in range(N)])
    base = math.floor(H.min()) - 5
    with open(os.path.join(d, 'horizon.bin'), 'wb') as f:
        f.write(np.clip(np.round((H - base) * 10), 0, 65535).astype('<u2').tobytes())
    lon1, lat2 = proj.lonlat(x0, z0)
    lon2, lat1 = proj.lonlat(x0 + 2 * DEMI, z0 + 2 * DEMI)
    T = 2048
    img = np.asarray(ortho([lon1, lat1, lon2, lat2], T), dtype=np.float32)
    # Ombrage : soleil au sud-ouest, 40° de haut.
    gz, gx = np.gradient(H, pas)
    nx, ny, nz = -gx, np.ones_like(gx), -gz
    nl = np.sqrt(nx * nx + ny * ny + nz * nz)
    s = np.array([-0.5, 0.65, 0.57])
    s /= np.linalg.norm(s)
    ombre = 0.68 + 0.55 * np.clip((nx * s[0] + ny * s[1] + nz * s[2]) / nl, 0, 1)
    ombre = np.asarray(Image.fromarray(ombre.astype(np.float32), 'F').resize((T, T), Image.BICUBIC))
    img = np.clip(img * 1.08 * ombre[..., None], 0, 255)
    # Voile bleuté qui monte avec la distance au centre du parcours.
    u = (np.arange(T) + 0.5) / T * 2 * DEMI - DEMI
    dist = np.hypot(u[None, :], u[:, None])
    k = np.clip((dist - 1500) / (DEMI - 1500), 0, 1)[..., None] * 0.5 + 0.08
    img = img * (1 - k) + np.array([159, 178, 200], np.float32) * k
    Image.fromarray(img.astype(np.uint8)).save(os.path.join(d, 'horizon.jpg'), quality=82, optimize=True)
    data['horizon'] = {'x0': round(x0, 1), 'z0': round(z0, 1), 'maille': pas, 'n': N, 'base': base}
    with open(os.path.join(d, 'parcours.json'), 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    print('horizon :', d, 'altitudes', round(H.min()), round(H.max()))


if __name__ == '__main__':
    main(sys.argv[1].rstrip('/'))

#!/usr/bin/env python3
# RiderBike — aperçu en grand (2048 px) d'un parcours réel, pour l'écran de présentation sur
# grand écran (l'apercu.jpg de 512 px y était agrandi plus de deux fois : « pixelisé »).
#   python3 outils/parcours/apercu_hd.py public/parcours/<id> [...]
# Même emprise que apercu.jpg (`emprise` de parcours.json), photo BD ORTHO (WMS IGN, Licence
# Ouverte 2.0). Au large, le service renvoie du blanc : zones blanches reliées au bord repeintes
# de la médiane de la mer voisine, lisière fondue (même idée que src/app/nodata.ts).
# Écrit apercu-hd.webp ; ne touche pas à parcours.json.
# SPDX-License-Identifier: AGPL-3.0-or-later
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import ortho  # noqa: E402

TAILLE = 2048


def bouche_mer(img):
    a = np.asarray(img).astype(np.float32)
    h, w, _ = a.shape
    blanc = (a >= 246).all(axis=2)
    lab, _ = ndimage.label(blanc)
    bord = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    zone = np.isin(lab, list(bord))
    if zone.sum() < 0.01 * h * w:
        return img, 0
    # Couleur : médiane des pixels à 16–40 px de la zone, pas clairs (liseré et vagues écartés).
    loin = ndimage.binary_dilation(zone, iterations=40) & ~ndimage.binary_dilation(zone, iterations=16)
    pris = a[loin & (a.sum(axis=2) < 540)]
    col = np.median(pris, axis=0) if len(pris) else np.array([30, 58, 70], np.float32)
    # Lisière : halo clair du JPEG compris, fondu sur ~6 px.
    m = ndimage.binary_dilation(zone, iterations=3).astype(np.float32)
    m = np.clip(ndimage.gaussian_filter(m, 3) * 1.6, 0, 1)
    m[zone] = 1
    out = a * (1 - m[..., None]) + col[None, None, :] * m[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)), int(zone.sum())


def main():
    for dossier in sys.argv[1:]:
        d = json.load(open(os.path.join(dossier, 'parcours.json')))
        w, s, e, n = d['emprise']
        print(f"{d['id']} : photo {TAILLE} px…")
        img = ortho([w, s, e, n], TAILLE)
        img, k = bouche_mer(img)
        if k:
            print(f'  mer repeinte : {k / TAILLE / TAILLE:.1%}')
        img.save(os.path.join(dossier, 'apercu-hd.webp'), quality=74, method=6)
        print(f"  {os.path.getsize(os.path.join(dossier, 'apercu-hd.webp')) // 1024} Ko")


if __name__ == '__main__':
    main()

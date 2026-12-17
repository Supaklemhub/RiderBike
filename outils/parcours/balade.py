#!/usr/bin/env python3
"""RiderBike — données de la Balade libre d'une zone (0.9.0).

Usage : python3 outils/parcours/balade.py public/parcours/<id> public/balade/<id>
(après outils/parcours/reseau.py, qui écrit reseau.bin dans le même dossier de sortie).

Le relief, le masque et la photo de la zone sont ceux du parcours <id> (même emprise, rien n'est copié).
Écrit dans le dossier de sortie :
  - batiments.bin : tous les bâtiments BD TOPO de l'emprise (même format que celui du parcours) ;
  - zone.json : id, nom, style, crédits, lieux et repères du parcours (repères « mairie » renumérotés
    dans le nouveau batiments.bin), et « departs » : [nom, x, z] des communes (importance 1).
BD TOPO : Licence Ouverte 2.0.
"""
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import Projection, batiments, wfs  # noqa: E402

MARGE = 150.0


def centres(path):
    b = open(path, 'rb').read()
    a = struct.unpack(f'<{len(b) // 2}h', b)
    o, out = 1, []
    for _ in range(a[0]):
        n = a[o + 2]
        o += 3
        xs = a[o:o + 2 * n:2]
        zs = a[o + 1:o + 2 * n:2]
        out.append((sum(xs) / n / 2, sum(zs) / n / 2))
        o += 2 * n
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    data = json.load(open(os.path.join(src, 'parcours.json')))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    e = data['emprise']
    x1, z1 = proj.xz(e[0], e[1])
    x2, z2 = proj.xz(e[2], e[3])
    xa, xb = min(x1, x2) + MARGE, max(x1, x2) - MARGE
    za, zb = min(z1, z2) + MARGE, max(z1, z2) - MARGE
    bati = wfs('batiment', e, ['hauteur', 'nombre_d_etages', 'nature', 'construction_legere'], 0.02)
    os.makedirs(dst, exist_ok=True)
    out = os.path.join(dst, 'batiments.bin')
    batiments(bati, proj, lambda x, z, r: (0, 0 if xa <= x <= xb and za <= z <= zb else -1), 0, out)
    neuf = centres(out)
    vieux = centres(os.path.join(src, 'batiments.bin'))

    def renumerote(i):
        if not (0 <= i < len(vieux)):
            return -1
        cx, cz = vieux[i]
        k = min(range(len(neuf)), key=lambda j: (neuf[j][0] - cx) ** 2 + (neuf[j][1] - cz) ** 2)
        return k if math.dist(neuf[k], (cx, cz)) < 3 else -1

    reperes = []
    for r in data.get('reperes', []):
        r = list(r)
        if r[0] == 'mairie':
            r[1] = renumerote(r[1])
        reperes.append(r)
    zone = {
        'id': data['id'],
        'nom': data['nom'],
        'style': data.get('style'),
        'credits': data['credits'] + ' ; réseau routier BD TOPO (Licence Ouverte 2.0)',
        'lieux': data.get('lieux', []),
        'reperes': reperes,
        'departs': [[n, x, z] for n, x, z, imp in data.get('lieux', []) if imp == 1],
    }
    with open(os.path.join(dst, 'zone.json'), 'w') as fh:
        json.dump(zone, fh, separators=(',', ':'), ensure_ascii=False)
    print(f'  {out} : {len(neuf)} bâtiments, {os.path.getsize(out) // 1024} Ko ; {len(zone["departs"])} départs')


if __name__ == '__main__':
    main()

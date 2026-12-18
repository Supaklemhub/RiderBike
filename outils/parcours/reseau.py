#!/usr/bin/env python3
"""RiderBike — réseau routier d'une zone, pour la Balade libre (0.9.0).

Usage : python3 outils/parcours/reseau.py public/parcours/<id> public/balade/<id>

Lit parcours.json (origine, emprise), télécharge les tronçons de route BD TOPO (WFS Géoplateforme, même
requête et même cache que rues.py) et écrit <sortie>/reseau.bin :

  Int16 LE : version (2), nb de nœuds N, nb d'arêtes E (deux mots chacun : bas, haut),
  puis N × (x, z) au pas de 0,5 m,
  puis E × [nœud a (2 mots), nœud b (2 mots), largeur (dm), genre (0 route, 1 chemin), importance (1–6),
            nb points P, P × (x, z) au pas de 0,5 m (de a vers b, bouts compris),
            nb d'ouvrages B, B × [début, fin (m le long de l'arête, pas de 0,5 m), altitude de la chaussée
            au début et à la fin (dm), position (> 0 pont, < 0 tunnel)]] (0.12.0).

Les ouvrages viennent de position_par_rapport_au_sol et de l'altitude 3D des tronçons BD TOPO ; les
distances sont ramenées à la longueur de la ligne simplifiée.

Les tronçons sont coupés aux carrefours par la BD TOPO ; les nœuds de degré 2 sont fusionnés et seule
la plus grande composante connexe est gardée. Aucun nom de rue n'est écrit. BD TOPO : Licence Ouverte 2.0.
"""
import json
import math
import os
import struct
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import Projection, wfs  # noqa: E402
from rues import ROUTES, simplify  # noqa: E402

MARGE = 150.0  # m : rien à moins de MARGE du bord de l'emprise (fin du relief)


def main():
    src, dst = sys.argv[1], sys.argv[2]
    data = json.load(open(os.path.join(src, 'parcours.json')))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    e = data['emprise']
    x1, z1 = proj.xz(e[0], e[1])
    x2, z2 = proj.xz(e[2], e[3])
    xa, xb = min(x1, x2) + MARGE, max(x1, x2) - MARGE
    za, zb = min(z1, z2) + MARGE, max(z1, z2) - MARGE
    feats = wfs('troncon_de_route', e,
                ['nature', 'largeur_de_chaussee', 'position_par_rapport_au_sol', 'etat_de_l_objet', 'importance'], 0.03)

    key = lambda p: (round(p[0] * 2), round(p[1] * 2))  # noqa: E731
    edges = []  # [ka, kb, w, kind, imp, pts]
    for f in feats:
        p = f['properties']
        nat = p.get('nature')
        if nat not in ROUTES or p.get('etat_de_l_objet') not in (None, 'En service'):
            continue
        g = f['geometry']
        lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates'] if g['type'] == 'MultiLineString' else []
        w = min(9.0, max(2.5, float(p.get('largeur_de_chaussee') or ROUTES[nat])))
        kind = 1 if nat in ('Chemin', 'Route empierrée') else 0
        imp = int(p.get('importance') or 6) if str(p.get('importance') or '6').isdigit() else 6
        try:
            pos = int(p.get('position_par_rapport_au_sol'))
        except (TypeError, ValueError):
            pos = 0
        for line in lines:
            pts = [proj.xz(c[0], c[1]) for c in line]
            if len(pts) < 2 or not all(xa <= x <= xb and za <= z <= zb for x, z in pts):
                continue
            if key(pts[0]) == key(pts[-1]):
                continue  # boucle fermée sur elle-même (rond-point d'un seul tronçon) : coupée en deux
            # Par segment : position et altitude 3D des deux bouts (None si absente).
            zs = [c[2] if len(c) > 2 else None for c in line]
            segs = [(pos, zs[i], zs[i + 1]) for i in range(len(pts) - 1)]
            edges.append([key(pts[0]), key(pts[-1]), w, kind, imp, pts, segs])

    # Plus grande composante connexe.
    adj = defaultdict(list)
    for i, ed in enumerate(edges):
        adj[ed[0]].append(i)
        adj[ed[1]].append(i)
    seen, best = set(), set()
    for k0 in adj:
        if k0 in seen:
            continue
        comp, stack = set(), [k0]
        seen.add(k0)
        while stack:
            k = stack.pop()
            comp.add(k)
            for i in adj[k]:
                for o in (edges[i][0], edges[i][1]):
                    if o not in seen:
                        seen.add(o)
                        stack.append(o)
        if len(comp) > len(best):
            best = comp
    edges = [ed for ed in edges if ed[0] in best]

    # Fusion des nœuds de degré 2 (même genre de voie de part et d'autre).
    alive = [True] * len(edges)
    adj = defaultdict(set)
    for i, ed in enumerate(edges):
        adj[ed[0]].add(i)
        adj[ed[1]].add(i)
    changed = True
    while changed:
        changed = False
        for k in list(adj):
            s = adj[k]
            if len(s) != 2:
                continue
            i, j = sorted(s)
            if i == j or edges[i][3] != edges[j][3]:
                continue
            a, b = edges[i], edges[j]
            pa = a[5] if a[1] == k else a[5][::-1]
            pb = b[5] if b[0] == k else b[5][::-1]
            sa = a[6] if a[1] == k else [(q, z1, z0) for q, z0, z1 in a[6][::-1]]
            sb = b[6] if b[0] == k else [(q, z1, z0) for q, z0, z1 in b[6][::-1]]
            ka = a[0] if a[1] == k else a[1]
            kb = b[1] if b[0] == k else b[0]
            if ka == kb:
                continue
            a[:] = [ka, kb, max(a[2], b[2]), a[3], min(a[4], b[4]), pa + pb[1:], sa + sb]
            alive[j] = False
            adj[kb].discard(j)
            adj[kb].add(i)
            del adj[k]
            changed = True

    edges = [ed for ed, ok in zip(edges, alive) if ok]
    nodes = sorted({ed[0] for ed in edges} | {ed[1] for ed in edges})
    index = {k: i for i, k in enumerate(nodes)}

    def two(v):
        return [v & 0xFFFF if (v & 0xFFFF) < 32768 else (v & 0xFFFF) - 65536, v >> 16]

    def works(pts, segs, scale):
        """Plages de segments sur pont ou en tunnel (même signe, altitudes connues), ≥ 8 m."""
        out, i = [], 0
        cum = [0.0]
        for u, v in zip(pts, pts[1:]):
            cum.append(cum[-1] + math.dist(u, v))
        while i < len(segs):
            q = segs[i][0]
            if q == 0 or segs[i][1] is None:
                i += 1
                continue
            j = i
            while j + 1 < len(segs) and (segs[j + 1][0] > 0) == (q > 0) and segs[j + 1][0] != 0 and segs[j + 1][2] is not None:
                j += 1
            d0, d1 = cum[i], cum[j + 1]
            if d1 - d0 >= 8 and segs[j][2] is not None:
                out.append([round(d0 * scale * 2), round(d1 * scale * 2), round(segs[i][1] * 10), round(segs[j][2] * 10),
                            1 if q > 0 else -1])
            i = j + 1
        return out

    vals = [2] + two(len(nodes)) + two(len(edges))
    for k in nodes:
        vals += [k[0], k[1]]
    km = 0.0
    nb = [0, 0]
    for ka, kb, w, kind, imp, full, segs in edges:
        pts = simplify(full)
        ls = sum(math.dist(u, v) for u, v in zip(pts, pts[1:]))
        lf = sum(math.dist(u, v) for u, v in zip(full, full[1:])) or 1
        km += ls / 1000
        vals += two(index[ka]) + two(index[kb]) + [round(w * 10), kind, imp, len(pts)]
        for x, z in pts:
            vals += [round(x * 2), round(z * 2)]
        ws = works(full, segs, ls / lf)
        nb[0] += sum(1 for o in ws if o[4] > 0)
        nb[1] += sum(1 for o in ws if o[4] < 0)
        vals.append(len(ws))
        for o in ws:
            vals += o
    assert all(-32768 <= v <= 32767 for v in vals)
    os.makedirs(dst, exist_ok=True)
    out = os.path.join(dst, 'reseau.bin')
    with open(out, 'wb') as fh:
        fh.write(struct.pack(f'<{len(vals)}h', *vals))
    deg = defaultdict(int)
    for ed in edges:
        deg[ed[0]] += 1
        deg[ed[1]] += 1
    print(f'  {out} : {len(nodes)} nœuds ({sum(1 for v in deg.values() if v >= 3)} carrefours), '
          f'{len(edges)} arêtes, {km:.0f} km, {nb[0]} ponts, {nb[1]} tunnels, {os.path.getsize(out) // 1024} Ko')


if __name__ == '__main__':
    main()

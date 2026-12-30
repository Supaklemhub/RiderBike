#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Tracé d'une boucle gravel (0.21.0) sur les chemins et routes empierrées de la BD TOPO (IGN,
Licence Ouverte 2.0, WFS data.geopf.fr).

  python3 outils/parcours/trace_gravel.py <config.json>

La configuration porte une clé "gravel" :
  { "points": [[lon, lat], ...]  (départ puis points de passage ; la boucle revient au départ),
    "marge": 0.03 (degrés autour des points pour la requête), "sortie": "outils/parcours/<id>-trace.json" }
Plus court chemin pondéré entre points successifs : chemins et routes empierrées au poids 1,
petites routes goudronnées × 3, autres routes × 8 ; sentiers, escaliers et tronçons hors service
exclus. Un tronçon déjà emprunté coûte × 6 (pas d'aller-retour sur le même chemin).
Le fichier de sortie ([[lon, lat], ...]) est lu par construire_parcours.py (clé "trace").
"""
import heapq
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import wfs  # noqa: E402

# 0.21.0 (demandé : « des chemins de terre, rentrer dans la forêt », au vélo de gravel, pas en VTT) :
# chemins de terre d'abord, routes forestières empierrées un peu moins, sentiers exclus (VTT).
GRAVEL = {'Chemin': 1.0, 'Route empierrée': 1.35}
EXCLU = {'Sentier', 'Escalier', 'Bac ou liaison maritime', 'Bretelle', 'Type autoroutier', 'Rond-point'}


def dist(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * 111320 * k, (a[1] - b[1]) * 110540)


def main():
    cfg = json.load(open(sys.argv[1]))
    gv = cfg['gravel']
    pts = [tuple(p) for p in gv['points']]
    # 0.25.0, VTT : "poids" remplace les poids par nature ; les natures citées ne sont plus exclues.
    poids = gv.get('poids') or GRAVEL
    exclu = EXCLU - set(poids)
    off = max(poids.values())
    m = gv.get('marge', 0.03)
    bbox = [min(p[0] for p in pts) - m, min(p[1] for p in pts) - m, max(p[0] for p in pts) + m, max(p[1] for p in pts) + m]
    fs = wfs('troncon_de_route', bbox, ['nature', 'importance', 'etat_de_l_objet', 'position_par_rapport_au_sol'], 0.04)
    key = lambda p: (round(p[0], 6), round(p[1], 6))
    adj = {}
    eid = 0
    for f in fs:
        pr = f['properties']
        nat = pr.get('nature') or ''
        if nat in exclu or (pr.get('etat_de_l_objet') or 'En service') != 'En service':
            continue
        w = poids.get(nat) or (gv.get('poids_route', 6.0) if str(pr.get('importance')) in ('5', '6') else 15.0)
        g = f['geometry']
        for ln in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates']):
            s = [tuple(p[:2]) for p in ln]
            L = sum(dist(s[i], s[i + 1]) for i in range(len(s) - 1))
            a, b = key(s[0]), key(s[-1])
            adj.setdefault(a, []).append((b, L, w, s, eid))
            adj.setdefault(b, []).append((a, L, w, s[::-1], eid))
            eid += 1
    nodes = list(adj)
    print(f'{len(fs)} tronçons, {len(nodes)} nœuds')
    used = set()

    def route(S, E):
        D, prev, pq = {S: 0}, {}, [(0, S)]
        while pq:
            c, u = heapq.heappop(pq)
            if u == E:
                break
            if c > D[u]:
                continue
            for v, L, w, g, e in adj[u]:
                nc = c + L * w * (6 if e in used else 1)
                if nc < D.get(v, 1e18):
                    D[v], prev[v] = nc, (u, g, e, L, w)
                    heapq.heappush(pq, (nc, v))
        out, u, km, kg = [], E, 0.0, 0.0
        while u != S:
            p, g, e, L, w = prev[u]
            out.append(g)
            used.add(e)
            km += L
            kg += L if w <= off else 0
            u = p
        line = []
        for g in reversed(out):
            line += g if not line else g[1:]
        return line, km, kg

    def near(p):
        # Nœud le plus proche, de préférence au bout d'un chemin.
        return min(nodes, key=lambda n: dist(n, p) * (1 if any(w <= off for _, _, w, _, _ in adj[n]) else 3))

    snap = [near(p) for p in pts]
    for p, s in zip(pts, snap):
        print(f'  point {p} → {dist(p, s):.0f} m')
    line, tot, grav = [], 0.0, 0.0
    for a, b in zip(snap, snap[1:] + snap[:1]):
        seg, km, kg = route(a, b)
        line += seg if not line else seg[1:]
        tot += km
        grav += kg
    print(f'boucle : {tot / 1000:.1f} km dont {grav / 1000:.1f} km de chemins ({100 * grav / max(1, tot):.0f} %)')
    json.dump([[round(x, 6), round(y, 6)] for x, y in line], open(gv['sortie'], 'w'))
    print('écrit :', gv['sortie'], len(line), 'points')


if __name__ == '__main__':
    main()

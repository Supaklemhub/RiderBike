#!/usr/bin/env python3
"""RiderBike — rues voisines (0.8.46) : les autres rues, chemins et ronds-points autour du tracé.

Usage : python3 outils/parcours/rues.py public/parcours/<id>

Sans elles, les maisons d'un lotissement sont posées dans un pré, sans carrefours : impossible de
reconnaître le quartier. Lit parcours.json, télécharge les tronçons de route BD TOPO (WFS Géoplateforme,
en cache dans outils/parcours/.cache/) à moins de RAYON m du tracé et écrit rues.bin :

  Int16 LE : version (1), nb de rues R,
  puis R × [largeur (dm), genre (0 route, 1 chemin), nb points P, P × (x, z) au pas de 0,5 m].

Les tronçons du parcours lui-même sont retirés ; une rue qui en part est prolongée jusqu'à son axe.
Ajoute « rues »: 1 dans parcours.json (rien d'autre n'y change). BD TOPO : Licence Ouverte 2.0.
"""
import json
import math
import os
import struct
import sys

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, os.path.dirname(__file__))
from construire_parcours import Projection, wfs  # noqa: E402

RAYON = 230.0  # m
LOIN = 7.0  # m : plus près de l'axe du parcours, le point est sur le parcours
PAS = 2.0  # m (densification pour les distances)
ROUTES = {'Route à 1 chaussée': 5.0, 'Route à 2 chaussées': 9.0, 'Rond-point': 6.5, 'Bretelle': 5.0,
          'Route empierrée': 3.5, 'Chemin': 3.0}


def densify(pts):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.dist(a, b) / PAS))
        for t in range(1, n + 1):
            out.append((a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n))
    return out


def simplify(pts, tol=0.25):
    """Douglas-Peucker (garde les virages, retire les points alignés)."""
    if len(pts) < 3:
        return pts
    a, b = np.array(pts[0]), np.array(pts[-1])
    ab = b - a
    L = np.hypot(*ab)
    best, k = -1.0, 0
    for i in range(1, len(pts) - 1):
        p = np.array(pts[i]) - a
        d = abs(ab[0] * p[1] - ab[1] * p[0]) / L if L > 1e-6 else np.hypot(*p)
        if d > best:
            best, k = d, i
    if best <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[:k + 1], tol)[:-1] + simplify(pts[k:], tol)


def etroit(data, feats, proj):
    """Plages de points du parcours sur une rue de desserte étroite (0.8.47) : chaussée ≤ 5,5 m,
    importance 5 ou 6 (rues de lotissement : sans marquage). [[début, fin], …] en indices de route."""
    pts, info = [], []
    for f in feats:
        p = f['properties']
        g = f['geometry']
        if not g or g['type'] != 'LineString' or str(p.get('position_par_rapport_au_sol', '0')) != '0':
            continue
        w = p.get('largeur_de_chaussee')
        small = str(p.get('importance')) in ('5', '6') and (w is None or float(w) <= 5.5)
        for q in densify([proj.xz(c[0], c[1]) for c in g['coordinates']]):
            pts.append(q)
            info.append(small)
    if not pts:
        return
    kd = cKDTree(np.array(pts))
    flags = []
    for x, z in zip(data['route']['x'], data['route']['z']):
        dd, k = kd.query((x, z))
        flags.append(bool(dd < 4 and info[k]))
    out, i = [], 0
    while i < len(flags):
        if flags[i]:
            j = i
            while j + 1 < len(flags) and flags[j + 1]:
                j += 1
            if j - i >= 3:
                out.append([i, j])
            i = j + 1
        else:
            i += 1
    data['etroit'] = out
    print(f'  rues étroites du parcours : {len(out)} plages, {sum(b - a + 1 for a, b in out)} points')


def main():
    d = sys.argv[1]
    pj = os.path.join(d, 'parcours.json')
    data = json.load(open(pj))
    proj = Projection(data['origine']['lon'], data['origine']['lat'])
    rx, rz = data['route']['x'], data['route']['z']
    route = densify(list(zip(rx, rz)))
    kd = cKDTree(np.array(route))
    feats = wfs('troncon_de_route', data['emprise'],
                ['nature', 'largeur_de_chaussee', 'position_par_rapport_au_sol', 'etat_de_l_objet', 'importance'], 0.03)
    etroit(data, feats, proj)
    runs = []
    for f in feats:
        p = f['properties']
        nat = p.get('nature')
        if nat not in ROUTES or str(p.get('position_par_rapport_au_sol', '0')) != '0':
            continue
        if p.get('etat_de_l_objet') not in (None, 'En service'):
            continue
        g = f['geometry']
        lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates'] if g['type'] == 'MultiLineString' else []
        w = p.get('largeur_de_chaussee') or ROUTES[nat]
        w = min(9.0, max(2.5, float(w)))
        kind = 1 if nat in ('Chemin', 'Route empierrée') else 0
        for line in lines:
            xz = [proj.xz(c[0], c[1]) for c in line]
            if len(xz) < 2:
                continue
            pts = densify(xz)
            dist, _ = kd.query(np.array(pts))
            if dist.min() > RAYON:
                continue
            keep = (dist >= LOIN) & (dist <= RAYON + 20)
            i = 0
            n = len(pts)
            while i < n:
                if not keep[i]:
                    i += 1
                    continue
                j = i
                while j + 1 < n and keep[j + 1]:
                    j += 1
                a, b = i, j
                # Rue qui part du parcours : prolongée vers son axe tant qu'elle s'en approche franchement.
                while a > 0 and dist[a - 1] < dist[a] - 0.3 and dist[a - 1] >= 0.8:
                    a -= 1
                while b < n - 1 and dist[b + 1] < dist[b] - 0.3 and dist[b + 1] >= 0.8:
                    b += 1
                seg = list(pts[a:b + 1])
                # Raccord : si la rue continue vers le parcours, on la mène jusqu'à son axe.
                if a > 0 and dist[a] < 16 and dist[a - 1] < dist[a]:
                    seg.insert(0, tuple(route[kd.query(pts[a])[1]]))
                if b < n - 1 and dist[b] < 16 and dist[b + 1] < dist[b]:
                    seg.append(tuple(route[kd.query(pts[b])[1]]))
                if sum(math.dist(u, v) for u, v in zip(seg, seg[1:])) >= 6:
                    runs.append((w, kind, simplify(seg)))
                i = j + 1
    vals = [1, len(runs)]
    for w, kind, seg in runs:
        vals += [round(w * 10), kind, len(seg)]
        for x, z in seg:
            vals += [round(x * 2), round(z * 2)]
    vals = [max(-32768, min(32767, int(v))) for v in vals]
    out = os.path.join(d, 'rues.bin')
    with open(out, 'wb') as fh:
        fh.write(struct.pack(f'<{len(vals)}h', *vals))
    km = sum(sum(math.dist(u, v) for u, v in zip(s, s[1:])) for _, _, s in runs) / 1000
    print(f'  {out} : {len(runs)} rues, {km:.1f} km, {os.path.getsize(out) // 1024} Ko')
    data['rues'] = 1
    with open(pj, 'w') as fh:
        json.dump(data, fh, separators=(',', ':'), ensure_ascii=False)


if __name__ == '__main__':
    main()

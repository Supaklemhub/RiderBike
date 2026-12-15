#!/usr/bin/env python3
"""Tracé d'un parcours le long d'itinéraires cyclables de la BD TOPO (IGN, Licence Ouverte 2.0).

Le calcul d'itinéraire IGN (profil voiture) évite les pistes cyclables : ce script chaîne les
tronçons BD TOPO dont `cpx_toponyme_itineraire_autre` contient l'un des noms donnés (plus court
chemin entre le point de la piste le plus proche du départ et celui le plus proche de l'arrivée),
puis complète éventuellement le dernier kilomètre par le calcul d'itinéraire IGN (profil piéton).

  python3 outils/parcours/trace_cyclable.py <config.json>

La configuration porte une clé "cyclable" :
  { "noms": [...], "bbox": [lat1, lon1, lat2, lon2], "depart": [lon, lat], "arrivee": [lon, lat],
    "completer_depart": true, "completer_arrivee": true, "sortie": "outils/parcours/<id>-trace.json" }
Le fichier de sortie ([[lon, lat], ...]) est lu par construire_parcours.py (clé "trace").
"""
import heapq, json, math, os, sys, urllib.parse, urllib.request

GEOPF = 'https://data.geopf.fr'
UA = {'User-Agent': 'RiderBike-parcours/1.0'}


def get(url):
    return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read())


def dist(a, b):
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * 111320 * k, (a[1] - b[1]) * 110540)


def main():
    cfg = json.load(open(sys.argv[1]))
    cy = cfg['cyclable']
    la1, lo1, la2, lo2 = cy['bbox']
    q = dict(SERVICE='WFS', VERSION='2.0.0', REQUEST='GetFeature', TYPENAMES='BDTOPO_V3:troncon_de_route',
             OUTPUTFORMAT='application/json', COUNT=20000,
             PROPERTYNAME='cleabs,geometrie,cpx_toponyme_itineraire_autre',
             CQL_FILTER=f"cpx_nature_itineraire_autre LIKE '%cyclable%' AND BBOX(geometrie,{la1},{lo1},{la2},{lo2})")
    feats = get(f'{GEOPF}/wfs/ows?' + urllib.parse.urlencode(q))['features']
    key = lambda p: (round(p[0], 6), round(p[1], 6))
    adj = {}
    for f in feats:
        t = f['properties'].get('cpx_toponyme_itineraire_autre') or ''
        if not any(n in t for n in cy['noms']) or not f['geometry']:
            continue
        g = f['geometry']
        for l in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates']):
            s = [tuple(p[:2]) for p in l]
            L = sum(dist(s[i], s[i + 1]) for i in range(len(s) - 1))
            a, b = key(s[0]), key(s[-1])
            adj.setdefault(a, []).append((b, L, s))
            adj.setdefault(b, []).append((a, L, s[::-1]))
    nodes = list(adj)
    for i, a in enumerate(nodes):  # raccords entre extrémités voisines (< 40 m)
        for b in nodes[i + 1:]:
            d = dist(a, b)
            if 0 < d < 40:
                adj[a].append((b, d, [a, b]))
                adj[b].append((a, d, [b, a]))
    near = lambda p: min(nodes, key=lambda n: dist(n, p))
    S, E = near(cy['depart']), near(cy['arrivee'])
    D, prev, pq = {S: 0}, {}, [(0, S)]
    while pq:
        w, u = heapq.heappop(pq)
        if u == E:
            break
        if w > D[u]:
            continue
        for v, l, g in adj[u]:
            if w + l < D.get(v, 1e18):
                D[v], prev[v] = w + l, (u, g)
                heapq.heappush(pq, (w + l, v))
    parts, u = [], E
    while u != S:
        p, g = prev[u]
        parts.append(g)
        u = p
    pts = []
    for g in reversed(parts):
        pts += g if not pts else g[1:]
    print(f'piste : {D[E] / 1000:.1f} km, départ à {dist(S, cy["depart"]):.0f} m du point voulu, arrivée à {dist(E, cy["arrivee"]):.0f} m')
    if cy.get('completer_depart') and dist(S, cy['depart']) > 100:
        # Du point de départ voulu (centre du bourg) jusqu'à l'entrée de la piste, par les routes.
        a, b = cy['depart'], pts[0]
        q = dict(resource='bdtopo-osrm', profile=cy.get('profil_depart', 'car'), optimization='shortest', start=f'{a[0]},{a[1]}',
                 end=f'{b[0]},{b[1]}', geometryFormat='geojson', getSteps='false')
        r = get(f'{GEOPF}/navigation/itineraire?' + urllib.parse.urlencode(q))
        pts = [tuple(c) for c in r['geometry']['coordinates']][:-1] + pts
        print(f'  + {r["distance"] / 1000:.1f} km depuis le départ (itinéraire IGN)')
    if cy.get('completer_arrivee') and dist(E, cy['arrivee']) > 100:
        a, b = pts[-1], cy['arrivee']
        q = dict(resource='bdtopo-osrm', profile='pedestrian', optimization='shortest', start=f'{a[0]},{a[1]}',
                 end=f'{b[0]},{b[1]}', geometryFormat='geojson', getSteps='false')
        r = get(f'{GEOPF}/navigation/itineraire?' + urllib.parse.urlencode(q))
        pts += [tuple(c) for c in r['geometry']['coordinates']][1:]
        print(f'  + {r["distance"] / 1000:.1f} km jusqu\'à l\'arrivée (itinéraire IGN, piéton)')
    out = cy['sortie']
    json.dump([[round(x, 6), round(y, 6)] for x, y in pts], open(out, 'w'))
    print('écrit :', out, len(pts), 'points')


if __name__ == '__main__':
    main()

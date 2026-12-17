// @ts-ignore -- module Node, utilisé seulement par les tests
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { branches, extendPlan, legLine, parseNetwork, pickBranch, startAt, straightest, toNode, turnAngle, type Network } from '../src/app/roam';

/** Carrefour en croix : arrivée par l'ouest (cap +x), droite = +z. */
function cross(): Network {
  const nx = Float32Array.from([-100, 0, 100, 0, 0]);
  const nz = Float32Array.from([0, 0, 0, 100, -100]);
  const mk = (a: number, b: number, kind = 0, imp = 4) => {
    const pts = Float32Array.from([nx[a], nz[a], nx[b], nz[b]]);
    return { a, b, w: 5, kind, imp, pts, len: Math.hypot(nx[b] - nx[a], nz[b] - nz[a]) };
  };
  const edges = [mk(0, 1), mk(1, 2), mk(1, 3), mk(1, 4, 1)];
  const adj: number[][] = [[0], [0, 1, 2, 3], [1], [2], [3]];
  return { nx, nz, edges, adj };
}

describe('balade libre : réseau et carrefours (0.9.0)', () => {
  it('angle signé : droite positive', () => {
    expect(turnAngle([1, 0], [0, 1])).toBeCloseTo(90);
    expect(turnAngle([1, 0], [0, -1])).toBeCloseTo(-90);
    expect(turnAngle([1, 0], [1, 0])).toBeCloseTo(0);
  });
  it('carrefour en croix : gauche, tout droit, droite ; choix au guidon', () => {
    const net = cross();
    const bs = branches(net, { e: 0, fwd: true });
    expect(bs.map((b) => Math.round(b.angle))).toEqual([-90, 0, 90]);
    expect(straightest(bs).d.e).toBe(1);
    expect(pickBranch(bs, null).d.e).toBe(1);
    expect(pickBranch(bs, 3).d.e).toBe(1); // zone morte
    expect(pickBranch(bs, 18).d.e).toBe(2); // droite (+z)
    expect(pickBranch(bs, -18).d.e).toBe(3); // gauche, même si c'est un chemin
    expect(toNode(net, pickBranch(bs, 18).d)).toBe(3);
  });
  it('impasse : demi-tour', () => {
    const net = cross();
    const bs = branches(net, { e: 1, fwd: true });
    expect(bs).toHaveLength(1);
    expect(bs[0].d).toEqual({ e: 1, fwd: false });
  });
  it('réseau des Graves : lecture, départ, tronçon prolongé tout droit', () => {
    const buf = readFileSync(new URL('../public/balade/graves/reseau.bin', import.meta.url));
    const net = parseNetwork((buf as Uint8Array).slice().buffer as ArrayBuffer);
    expect(net.edges.length).toBeGreaterThan(3000);
    const s = startAt(net, -2609, -870);
    expect(net.edges[s.e].kind).toBe(0);
    const plan = extendPlan(net, [s], 0, 3000);
    const line = legLine(net, plan);
    expect(line.total).toBeGreaterThan(2900);
    expect(line.ends).toHaveLength(plan.length);
    // Chaque arête commence où finit la précédente.
    for (let i = 1; i < plan.length; i++) expect(toNode(net, plan[i - 1])).toBe(net.edges[plan[i].e][plan[i].fwd ? 'a' : 'b']);
  });
});

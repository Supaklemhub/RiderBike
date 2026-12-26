import { describe, expect, it, vi } from 'vitest';
import { Trainer } from '../src/ble/trainer';
import { OP, cmdSimulation } from '../src/ble/ftms-protocol';
import { TEST_STEPS, testLine, testVerdict } from '../src/app/trainer-test';

function fake(results: number[]) {
  const t = new Trainer();
  const sent: number[] = [];
  const x = t as unknown as { cp: unknown; command: (b: Uint8Array) => Promise<number> };
  x.cp = {};
  x.command = async (b) => {
    sent.push(b[0]!);
    return results.shift() ?? 1;
  };
  return { t, sent };
}

describe('pilotage du home trainer', () => {
  it('commande acceptée : rien de plus', async () => {
    const { t, sent } = fake([1]);
    await t.setGrade(2);
    expect(sent).toEqual([OP.setSimulation]);
  });
  it('contrôle non autorisé : reprise du contrôle puis renvoi', async () => {
    const { t, sent } = fake([5]);
    await t.setGrade(2);
    expect(sent).toEqual([OP.setSimulation, OP.requestControl, OP.startResume, OP.setSimulation]);
  });
  it('consignes rapprochées : pas de file, la dernière gagne', async () => {
    const { t, sent } = fake([]);
    const all = [1, 2, 3, 4, 5].map((g) => t.setGrade(g));
    await Promise.all(all);
    expect(sent.length).toBe(2);
    expect(t.mode).toMatchObject({ grade: 5 });
  });
});

describe('test du home trainer', () => {
  const r = (w: number[], c = 80) => w.map((powerW, i) => ({ grade: TEST_STEPS[i]!, powerW, cadenceRpm: c }));
  it('obéit, ne réagit pas, ou à refaire', () => {
    expect(testVerdict(r([40, 90, 170, 260]))).toMatch(/obéit/);
    expect(testVerdict(r([150, 152, 149, 155]))).toMatch(/ne réagit pas/);
    expect(testVerdict(r([40, 90, 170, 260], 20))).toMatch(/à refaire/);
    expect(testLine(r([40, 90]))).toBe('-3 % → 40 W à 80 tr/min · 1 % → 90 W à 80 tr/min');
  });
});

describe('file des commandes', () => {
  it('deux commandes à moins de 2 s ne bloquent pas la suite (réponse de la seconde en retard)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    const t = new Trainer();
    const x = t as unknown as { cp: unknown; command: (b: Uint8Array) => Promise<number>; pending?: { op: number; resolve: (r: number) => void } };
    let writes = 0;
    x.cp = { writeValueWithResponse: async () => { writes++; } };
    const answer = () => { x.pending?.resolve(1); x.pending = undefined; };
    const a = x.command(cmdSimulation(1));
    await vi.advanceTimersByTimeAsync(50);
    answer();
    await a;
    await vi.advanceTimersByTimeAsync(1900);
    const b = x.command(cmdSimulation(2)); // en attente quand le minuteur de `a` se déclenche
    await vi.advanceTimersByTimeAsync(2500);
    await expect(b).resolves.toBe(-1);
    const c = x.command(cmdSimulation(3));
    await vi.advanceTimersByTimeAsync(2500);
    await c;
    expect(writes).toBe(3);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

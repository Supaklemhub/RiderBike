import { describe, expect, it } from 'vitest';
import { Trainer } from '../src/ble/trainer';
import { OP } from '../src/ble/ftms-protocol';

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
});

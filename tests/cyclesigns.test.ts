import { describe, expect, it } from 'vitest';
import { platesAt } from '../src/scene/cyclesigns';

describe('panneaux vélo', () => {
  const names = ['Bourg A', 'Ville B', 'Hameau C'];
  const imp = [3, 1, 5];
  it('lieu le plus proche devant, puis un lieu plus important plus loin', () => {
    const p = platesAt(100, 1000, 10, false, names, [250, 700, 150], imp);
    expect(p[0]).toEqual({ name: 'Bourg A', km: 2 });
    expect(p[1]).toEqual({ name: 'Ville B', km: 6 });
  });
  it('ignore les lieux derrière ou trop proches', () => {
    expect(platesAt(500, 1000, 10, false, names, [250, 530, 100], imp)).toEqual([]);
  });
  it('boucle : passe la fin du tour', () => {
    const p = platesAt(900, 1000, 10, true, names, [50, -1, -1], imp);
    expect(p).toEqual([{ name: 'Bourg A', km: 2 }]);
  });
});

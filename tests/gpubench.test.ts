import { describe, expect, it } from 'vitest';
import { benchLine, median } from '../src/scene/gpubench';

describe('mesure graphique', () => {
  it('prend la médiane', () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([])).toBe(0);
  });
  it('classe les gains et masque le bruit négatif', () => {
    expect(benchLine(14.25, [['herbe', -0.3], ['sol', 2.1]], 'haute')).toBe('Mesure graphique (haute) : image 14,3 ms · gain sans : sol 2,1 · herbe 0,0');
  });
});

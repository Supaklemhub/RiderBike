import { describe, expect, it } from 'vitest';
import { noiseChannel } from '../src/scene/noisetex';

describe('texture de bruit', () => {
  it('valeurs entre 0 et 1, canaux différents', () => {
    const a = noiseChannel(0, 64, 8);
    const b = noiseChannel(1, 64, 8);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...a)).toBeLessThanOrEqual(1);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
    expect(diff / a.length).toBeGreaterThan(0.1);
  });
  it('se raccorde sans couture (dernier pixel proche du premier)', () => {
    const s = 64;
    const a = noiseChannel(2, s, 8);
    for (let y = 0; y < s; y += 7) {
      expect(Math.abs(a[y * s + s - 1] - a[y * s])).toBeLessThan(0.15);
      expect(Math.abs(a[(s - 1) * s + y] - a[y])).toBeLessThan(0.15);
    }
  });
});

import { harvested } from '../src/scene/bales';
describe('balles : champs moissonnés', () => {
  it('paille oui, pré vert non', () => {
    expect(harvested(0.62, 0.55, 0.38)).toBe(true);
    expect(harvested(0.35, 0.45, 0.25)).toBe(false);
    expect(harvested(0.2, 0.18, 0.12)).toBe(false);
  });
});

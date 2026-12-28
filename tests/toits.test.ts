import { describe, expect, it } from 'vitest';
import { squareish } from '../src/scene/city';

describe('toits LiDAR', () => {
  it('une maison rectangulaire ou en L suit ses axes, un îlot d’angle non', () => {
    const l = Float32Array.from([0, 0, 10, 0, 10, 4, 4, 4, 4, 8, 0, 8]);
    expect(squareish(l, 1, 0)).toBe(true);
    const wedge = Float32Array.from([0, 0, 20, 0, 6, 9]);
    expect(squareish(wedge, 1, 0)).toBe(false);
  });
});

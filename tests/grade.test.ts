import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { gradeLinear, gradeReady } from '../src/scene/grade';

describe('étalonnage', () => {
  it("s'installe dans les morceaux de shader de three", () => {
    expect(gradeReady()).toBe(true);
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain('ACESFilmicToneMapping( color );\n}');
  });
  it('garde le gris moyen presque neutre et à la même valeur', () => {
    const [r, g, b] = gradeLinear([0.18, 0.18, 0.18]);
    expect(Math.abs(g - 0.18)).toBeLessThan(0.01);
    expect(Math.abs(r - b)).toBeLessThan(0.02);
  });
  it('réchauffe les lumières et refroidit les ombres', () => {
    const hi = gradeLinear([0.8, 0.8, 0.8]);
    const lo = gradeLinear([0.01, 0.01, 0.01]);
    expect(hi[0]).toBeGreaterThan(hi[2]);
    expect(lo[2]).toBeGreaterThan(lo[0]);
  });
  it('désature un vert vif sans changer sa teinte', () => {
    const [r, g, b] = gradeLinear([0.1, 0.4, 0.05]);
    expect(g).toBeGreaterThan(r);
    expect(r).toBeGreaterThan(b);
    expect(g / r).toBeLessThan(4);
  });
});

import { describe, expect, it } from 'vitest';
import { facadeLook, SHUTTERS } from '../src/scene/facade';

describe('facadeLook', () => {
  const base = { industrial: false, monument: false, brick: false, city: false, region: '' };
  it('varie les travées et les fenêtres d’un bâtiment à l’autre', () => {
    const bays = new Set<number>();
    for (let k = 0; k < 40; k++) bays.add(Math.round(facadeLook(k / 40, base).bay * 10));
    expect(bays.size).toBeGreaterThan(10);
  });
  it('garde des fenêtres plus étroites que la travée et plus basses que l’étage', () => {
    for (let k = 0; k < 200; k++) {
      const l = facadeLook(k / 200, base);
      expect(l.winW).toBeLessThan(l.bay);
      expect(l.winH).toBeLessThan(l.floor);
      expect(l.shutterColor).toBeLessThan(SHUTTERS.length);
    }
  });
  it('respecte la région et les cas particuliers', () => {
    for (let k = 0; k < 50; k++) {
      expect(facadeLook(k / 50, { ...base, region: 'gironde' }).material).toBeLessThan(2);
      expect([1, 3, 4]).toContain(facadeLook(k / 50, { ...base, region: 'basque' }).shutterColor);
      expect(facadeLook(k / 50, { ...base, brick: true }).material).toBe(3);
      expect(facadeLook(k / 50, { ...base, industrial: true }).shutter).toBe(3);
    }
  });
  it('est déterministe', () => {
    expect(facadeLook(0.123, base)).toEqual(facadeLook(0.123, base));
  });
});

import { sharpBends } from '../src/scene/furniture';
describe('sharpBends', () => {
  it('trouve une épingle et ignore une ligne droite', () => {
    const n = 400;
    const dx = new Float32Array(n).fill(1);
    const dz = new Float32Array(n).fill(0);
    expect(sharpBends(dx, dz, 10)).toEqual([]);
    for (let i = 200; i < n; i++) { dx[i] = -1; dz[i] = 0; }
    const b = sharpBends(dx, dz, 10);
    expect(b.length).toBe(1);
    expect(b[0]).toBeGreaterThan(190);
    expect(b[0]).toBeLessThan(200);
  });
});

import { ankling } from '../src/scene/avatar';
describe('ankling', () => {
  it('pied presque à plat en poussée, pointe basse en remontée', () => {
    const at = (deg: number) => (ankling((deg * Math.PI) / 180 - Math.PI / 2) * 180) / Math.PI;
    expect(at(110)).toBeLessThan(5);
    expect(at(290)).toBeGreaterThan(20);
    for (let d = 0; d < 360; d += 10) { expect(at(d)).toBeGreaterThanOrEqual(0); expect(at(d)).toBeLessThan(26); }
  });
});

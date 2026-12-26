import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHigh, QUALITIES, savedQuality, ultraAllowed } from '../src/scene/quality';

const env = (saved: string, mouse: boolean) => {
  vi.stubGlobal('localStorage', { getItem: () => saved });
  vi.stubGlobal('matchMedia', () => ({ matches: mouse }));
};

describe('qualité ultra', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('gardée sur un ordinateur', () => {
    env('ultra', true);
    expect(ultraAllowed()).toBe(true);
    expect(savedQuality()).toBe('ultra');
  });
  it('ramenée à haute sur un écran tactile (sauvegarde venue d’un PC)', () => {
    env('ultra', false);
    expect(savedQuality()).toBe('haute');
  });
  it('au moins aussi détaillée que haute', () => {
    const { haute, ultra } = QUALITIES;
    expect(isHigh(ultra)).toBe(true);
    for (const k of ['trees', 'shadows', 'terrainSegments', 'viewDistance', 'grass', 'detail'] as const) expect(ultra[k]).toBeGreaterThan(haute[k]);
  });
});

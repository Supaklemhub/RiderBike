import { describe, expect, it } from 'vitest';
import { coffeeAllowed, coffeeWaitS } from '../src/app/coffee';

describe('pause café', () => {
  it('une pause par heure entamée', () => {
    expect(coffeeAllowed(0)).toBe(1);
    expect(coffeeAllowed(3599)).toBe(1);
    expect(coffeeAllowed(3600)).toBe(2);
    expect(coffeeAllowed(7000)).toBe(2);
  });
  it('attente avant la prochaine', () => {
    expect(coffeeWaitS(600, 0)).toBe(0);
    expect(coffeeWaitS(600, 1)).toBe(3000);
    expect(coffeeWaitS(3700, 1)).toBe(0);
    expect(coffeeWaitS(3700, 2)).toBe(3500);
  });
});

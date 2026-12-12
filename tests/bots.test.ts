import { describe, expect, it } from 'vitest';
import { gap, initialBots, stepBot } from '../src/scene/bots';

describe('cyclistes IA', () => {
  it('écart signé sur une boucle', () => {
    expect(gap(10, 30, 1000)).toBe(20);
    expect(gap(990, 10, 1000)).toBe(20);
    expect(gap(10, 990, 1000)).toBe(-20);
  });
  it('roulent plus vite à plat qu’en côte, et doublent par la gauche', () => {
    const [b] = initialBots(1, 0, 10000);
    for (let i = 0; i < 300; i++) stepBot(b, [b], 0, 250, i * 0.1, 0.1, 10000);
    const flat = b.speedKmh;
    for (let i = 0; i < 300; i++) stepBot(b, [b], 8, 250, i * 0.1, 0.1, 10000);
    expect(b.speedKmh).toBeLessThan(flat * 0.6);
    const slow = { distance: b.distance + 5, lane: 1.5 };
    for (let i = 0; i < 50; i++) {
      slow.distance = b.distance + 5;
      stepBot(b, [b, slow], 0, 250, i * 0.1, 0.1, 10000);
    }
    expect(b.lane).toBeLessThan(0.8);
  });
});

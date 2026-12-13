import { expect, test } from 'vitest';
import { seasonOf } from '../src/scene/season';

test('saison d\'après la date', () => {
  expect(seasonOf(new Date(2026, 11, 13))).toBe('hiver');
  expect(seasonOf(new Date(2026, 1, 28))).toBe('hiver');
  expect(seasonOf(new Date(2026, 2, 1))).toBe('printemps');
  expect(seasonOf(new Date(2026, 6, 14))).toBe('ete');
  expect(seasonOf(new Date(2026, 9, 31))).toBe('automne');
});

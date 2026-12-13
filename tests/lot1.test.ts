import { describe, expect, it } from 'vitest';
import { bestAverage, ftpFromTest, testOf } from '../src/app/ftp-test';
import { monthStart, totals, weekStart } from '../src/app/history';
import { exportableLocal, makeBackup, mergedLocal, parseBackup } from '../src/app/backup';

describe('test FTP', () => {
  it('meilleure moyenne glissante', () => {
    expect(bestAverage([1, 2, 3, 4], 2)).toBe(3.5);
    expect(bestAverage([1, 2], 3)).toBeUndefined();
  });
  it('rampe : 75 % de la meilleure minute', () => {
    const p = [...Array(300).fill(150), ...Array(60).fill(400), ...Array(30).fill(0)];
    expect(ftpFromTest('rampe', p)).toEqual({ test: 'rampe', measured: 400, ftp: 300 });
  });
  it('20 min : 95 % de la meilleure moyenne', () => {
    const p = [...Array(600).fill(120), ...Array(1200).fill(260), ...Array(300).fill(100)];
    expect(ftpFromTest('20min', p)?.ftp).toBe(247);
    expect(ftpFromTest('20min', Array(900).fill(250))).toBeUndefined();
  });
  it('reconnaît les séances de test', () => {
    expect(testOf('Test rampe')).toBe('rampe');
    expect(testOf('Test 20 min')).toBe('20min');
    expect(testOf('Endurance 1 h')).toBeUndefined();
  });
});

describe('historique', () => {
  it('semaine du lundi, mois du 1er', () => {
    const t = new Date(2026, 11, 13, 15).getTime(); // dimanche 13/12
    expect(new Date(weekStart(t)).getDate()).toBe(7);
    expect(new Date(monthStart(t)).getDate()).toBe(1);
  });
  it('totaux sur une période', () => {
    const r = [
      { startedAt: 10, durationS: 3600, distanceM: 30000, tss: 60, ascentM: 200 },
      { startedAt: 20, durationS: 1800, distanceM: 15000, tss: 30 },
      { startedAt: 5, durationS: 99, distanceM: 99 },
    ];
    const s = totals(r, 10, 30);
    expect(s).toMatchObject({ rides: 2, durationS: 5400, distanceM: 45000, tss: 90, ascentM: 200 });
  });
});

describe('sauvegarde', () => {
  const entries: [string, string][] = [
    ['riderbike.profile', '{"ftp":250}'],
    ['riderbike.intervals', '{"apiKey":"SECRET","athleteId":"i123"}'],
    ['riderbike.ble.trainer', 'abc'],
    ['autre', 'x'],
  ];
  it('la clé Intervals.icu et les capteurs ne partent pas', () => {
    const b = makeBackup(entries, [{ id: 'a', startedAt: 1 }], '0.6.17', new Date(0));
    const text = JSON.stringify(b);
    expect(text).not.toContain('SECRET');
    expect(b.local['riderbike.ble.trainer']).toBeUndefined();
    expect(b.local['autre']).toBeUndefined();
    expect(JSON.parse(b.local['riderbike.intervals'])).toEqual({ athleteId: 'i123' });
    expect(exportableLocal(entries)['riderbike.profile']).toBe('{"ftp":250}');
  });
  it('relecture et fusion en gardant la clé de l’appareil', () => {
    const b = parseBackup(JSON.stringify(makeBackup(entries, [{ id: 'a', startedAt: 1 }], '0.6.17', new Date(0))));
    expect(b.rides.length).toBe(1);
    expect(JSON.parse(mergedLocal('riderbike.intervals', b.local['riderbike.intervals'], '{"apiKey":"K2"}')!)).toEqual({ apiKey: 'K2', athleteId: 'i123' });
    expect(mergedLocal('riderbike.ble.x', '1', null)).toBeUndefined();
    expect(() => parseBackup('{"app":"Autre"}')).toThrow();
    expect(() => parseBackup('pas du json')).toThrow();
  });
});

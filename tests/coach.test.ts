import { describe, expect, it } from 'vitest';
import { Coach, LINES, type CoachInput } from '../src/app/coach';

const base: CoachInput = { t: 0, moving: true, power: 200, cadence: 88, grade: 0, ftp: 250, distanceM: 0, toTop: null, block: null, hydrate: false };

function run(c: Coach, from: number, to: number, f: (t: number) => Partial<CoachInput>) {
  const out: { t: number; text: string; kind: string }[] = [];
  for (let t = from; t < to; t++) {
    const l = c.step({ ...base, t, ...f(t) });
    if (l) out.push({ t, ...l });
  }
  return out;
}

describe('coach vocal', () => {
  it('conseille une cadence trop basse après 20 s, puis félicite quand elle revient', () => {
    const c = new Coach(() => 0);
    const a = run(c, 0, 40, () => ({ cadence: 60 }));
    expect(a.length).toBe(1);
    expect(a[0].kind).toBe('cadence');
    expect(a[0].text).toBe(LINES.lowFlat(60));
    const b = run(c, 40, 120, () => ({ cadence: 90 }));
    expect(b.map((x) => x.text)).toEqual([LINES.goodCadence[0]]);
  });

  it('en côte, le seuil est plus bas et le conseil différent', () => {
    const c = new Coach(() => 0);
    expect(run(c, 0, 40, () => ({ cadence: 66, grade: 7 }))).toEqual([]);
    const a = run(c, 40, 80, () => ({ cadence: 55, grade: 7 }));
    expect(a[0].text).toBe(LINES.lowClimb(55));
  });

  it('ne parle pas plus d’une fois toutes les 25 s ni à l’arrêt', () => {
    const c = new Coach(() => 0);
    expect(run(c, 0, 100, () => ({ moving: false, cadence: 50 }))).toEqual([]);
    const a = run(c, 100, 1000, (t) => ({ cadence: t % 60 < 30 ? 50 : 125, power: 220 }));
    for (let k = 1; k < a.length; k++) expect(a[k].t - a[k - 1].t).toBeGreaterThanOrEqual(25);
  });

  it('effort tenu : félicitations ; effort raté : soutien ; bilan', () => {
    const c = new Coach(() => 0);
    const blk = (index: number, inStep: number) => ({ index, effort: true, durationS: 120, inStep, remaining: 120 - inStep, target: 300 });
    const mid = run(c, 0, 120, (t) => ({ power: 300, block: blk(0, t) }));
    expect(mid.map((x) => x.text)).toEqual([LINES.midEffort[0]]);
    expect(c.endBlock(120)).toEqual({ kind: 'bravo', text: LINES.bravo[0] });
    const low = run(c, 200, 320, (t) => ({ power: 220, block: blk(1, t - 200) }));
    expect(low.some((x) => x.text.startsWith('Accrochez-vous'))).toBe(true);
    expect(c.endBlock(320)?.kind).toBe('soutien');
    expect(c.summary()).toContain('1 sur 2');
  });

  it('presque tenu : pourcentage annoncé', () => {
    const c = new Coach(() => 0);
    run(c, 0, 60, (t) => ({ power: 276, block: { index: 0, effort: true, durationS: 60, inStep: t, remaining: 60 - t, target: 300 } }));
    expect(c.endBlock(60)?.text).toBe(LINES.almost(92));
  });

  it('côte : sommet dans 1 km, 300 m, puis atteint', () => {
    const c = new Coach(() => 0);
    const a = run(c, 0, 400, (t) => ({ toTop: t < 380 ? 1200 - t * 3.2 : null }));
    expect(a.map((x) => x.text)).toEqual([LINES.top1k, LINES.top300, LINES.summit[0]]);
  });

  it('sortie libre : palier de 5 km', () => {
    const c = new Coach(() => 0);
    const a = run(c, 0, 100, (t) => ({ distanceM: t * 60 }));
    expect(a.map((x) => x.text)).toEqual([LINES.km(5)]);
  });
});

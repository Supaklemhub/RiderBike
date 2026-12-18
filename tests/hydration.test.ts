import { describe, expect, it } from 'vitest';
import { Coach, type CoachInput } from '../src/app/coach';
import { DRINK, FIRST_S, Hydration, intervalFor, type HydraInput } from '../src/app/hydration';

const base: HydraInput = { t: 0, moving: true, power: 150, ftp: 250, effort: false, toTop: null };

/** Simule le coach qui dit chaque rappel dès qu'il est proposé. */
function run(h: Hydration, from: number, to: number, f: (t: number) => Partial<HydraInput> = () => ({})) {
  const out: { t: number; why: string; text: string }[] = [];
  for (let t = from; t < to; t++) {
    const c = h.peek({ ...base, t, ...f(t) });
    if (c) {
      h.said(t);
      out.push({ t, ...c });
    }
  }
  return out;
}

describe('conseils pour boire', () => {
  it('annonce au départ, premier rappel à 10 min puis tous les 15 min en endurance', () => {
    const a = run(new Hydration(() => 0), 0, 2401);
    expect(a[0]).toMatchObject({ t: 90, why: 'debut' });
    expect(a.slice(1).map((x) => x.t)).toEqual([FIRST_S, FIRST_S + 900, FIRST_S + 1800]);
    expect(a[1].text).toBe(DRINK.regular[0]);
  });

  it('plus souvent quand l’effort est soutenu', () => {
    expect(intervalFor(0.6)).toBe(900);
    expect(intervalFor(0.8)).toBe(720);
    expect(intervalFor(0.95)).toBe(600);
    const a = run(new Hydration(() => 0), 0, 3600, () => ({ power: 235 })).filter((x) => x.why === 'regulier');
    expect(a[a.length - 1].t - a[a.length - 2].t).toBe(600);
  });

  it('attend la fin de l’effort, puis le propose tout de suite', () => {
    const a = run(new Hydration(() => 0), 0, 800, (t) => ({ effort: t >= 500 && t < 700, power: t >= 500 && t < 700 ? 260 : 150 }));
    const r = a.filter((x) => x.why !== 'debut');
    expect(r.length).toBe(1);
    expect(r[0].t).toBe(700);
  });

  it('dans un long effort, « dès que vous pouvez » après 5 min de retard, jamais en sprint', () => {
    const h = new Hydration(() => 0);
    const a = run(h, 0, 1200, () => ({ effort: true, power: 240 })).filter((x) => x.why !== 'debut');
    expect(a[0]).toMatchObject({ t: FIRST_S + 300, why: 'retard', text: DRINK.late });
    expect(run(new Hydration(), 0, 1200, () => ({ effort: true, power: 300 })).filter((x) => x.why !== 'debut')).toEqual([]);
  });

  it('après une côte franchie ou un effort de 2 min, si le dernier rappel date de plus de 6 min', () => {
    const h = new Hydration(() => 0);
    run(h, 0, 700);
    // 2 min à 100 % FTP, puis relâché.
    const a = run(h, 700, 1100, (t) => ({ power: t >= 950 && t < 1080 ? 250 : 120 }));
    expect(a[0]).toMatchObject({ t: 1080, why: 'apres' });
    const h2 = new Hydration(() => 0);
    run(h2, 0, 700);
    const b = run(h2, 700, 1200, (t) => ({ toTop: t < 1100 ? 1200 - t : null }));
    expect(b[0]).toMatchObject({ t: 1100, why: 'apres', text: DRINK.summit });
  });

  it('glucides après une heure, sels après 1 h 30, une fois chacun', () => {
    const a = run(new Hydration(() => 0), 0, 7200);
    expect(a.filter((x) => x.text.includes(DRINK.carbs)).length).toBe(1);
    expect(a.filter((x) => x.text.includes(DRINK.salts)).length).toBe(1);
    expect(a.find((x) => x.text.includes(DRINK.carbs))!.t).toBeGreaterThanOrEqual(3600);
    expect(a.find((x) => x.text.includes(DRINK.salts))!.t).toBeGreaterThanOrEqual(5400);
  });

  it('le coach le dit (sauf si désactivé), sans le répéter s’il parle déjà', () => {
    const ci: CoachInput = { t: 0, moving: true, power: 150, cadence: 88, grade: 0, ftp: 250, distanceM: 0, toTop: null, block: null };
    const said = (hydrate: boolean) => {
      const c = new Coach(() => 0);
      const out: number[] = [];
      for (let t = 0; t < 1000; t++) {
        const l = c.step({ ...ci, t, hydrate });
        if (l?.kind === 'boire') out.push(t);
      }
      return out;
    };
    expect(said(true)).toEqual([90, FIRST_S]);
    expect(said(false)).toEqual([]);
  });
});

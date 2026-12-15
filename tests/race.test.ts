import { describe, expect, it } from 'vitest';
import { BIKE_GAP, COUNTDOWN, LEVELS, SIDE_GAP, placePrimes, SPRINT_POINTS, formatGap, makeField, ordinal, Race, wbalStep, type RaceInput } from '../src/app/race';
import { Speaker, type SpeakerInput } from '../src/app/commentary';
import { speedFromPower } from '../src/sim/simulator';

/** Course complète : l'utilisateur roule à `share` de sa FTP. */
function run(race: Race, gradeAt: (d: number) => number, share: number, maxS = 4000) {
  const ftp = 250;
  const kg = 85;
  let raced = 0;
  let v = 0;
  const dt = 0.5;
  for (let s = 0; s < maxS / dt; s++) {
    if (race.t >= 0) {
      const target = speedFromPower(ftp * share, gradeAt(raced), kg);
      v += (target - v) * Math.min(1, dt / 4);
      raced += (v / 3.6) * dt;
    }
    const inp: RaceInput = { gradeAt, user: { raced, speedKmh: v, lane: 1.5, finishT: null }, ftp, userKg: kg };
    race.step(dt, inp);
    if (race.over && race.racers.every((b) => b.finishT !== null)) break;
  }
}

describe('course simulée', () => {
  it('peloton : noms uniques, grille derrière la ligne, profils variés', () => {
    const f = makeField({ laps: 1, count: 20, level: 'moyen' }, 4);
    expect(f.length).toBe(20);
    expect(new Set(f.map((b) => b.name)).size).toBe(20);
    expect(f.every((b) => b.raced <= 0)).toBe(true);
    expect(new Set(f.map((b) => b.kind)).size).toBe(4);
  });

  it('personne ne part avant la fin du compte à rebours', () => {
    const r = new Race({ laps: 1, count: 8, level: 'moyen' }, 5000, 2);
    for (let k = 0; k < (COUNTDOWN - 0.5) * 10; k++) r.step(0.1, { gradeAt: () => 0, user: { raced: 0, speedKmh: 0, lane: 1.5, finishT: null }, ftp: 250, userKg: 85 });
    expect(r.started).toBe(false);
    expect(r.racers.every((b) => b.speedKmh === 0)).toBe(true);
  });

  it('tout le monde arrive ; classement trié et écarts positifs', () => {
    const r = new Race({ laps: 1, count: 12, level: 'moyen' }, 8000, 3);
    run(r, () => 0, 0.9);
    expect(r.over).toBe(true);
    expect(r.racers.every((b) => b.finishT !== null)).toBe(true);
    const fin = r.finalRanking();
    expect(fin.length).toBe(13);
    for (let k = 1; k < fin.length; k++) expect(fin[k].finishT!).toBeGreaterThanOrEqual(fin[k - 1].finishT!);
    expect(fin[0].gapS).toBe(0);
    expect(r.events.filter((e) => e.type === 'finish').length).toBe(13);
  });

  it('un utilisateur bien plus fort gagne, un plus faible finit loin', () => {
    const fort = new Race({ laps: 1, count: 8, level: 'facile' }, 6000, 5);
    run(fort, () => 0, 1.15);
    expect(fort.userRank(fort.finalRanking())).toBe(1);
    const faible = new Race({ laps: 1, count: 8, level: 'costaud' }, 6000, 5);
    run(faible, () => 0, 0.7);
    expect(faible.userRank(faible.finalRanking())).toBeGreaterThan(6);
  });

  it('sur le plat le peloton reste groupé (aspiration) ; en côte les grimpeurs passent devant', () => {
    // Paquets : sur 4 tirages, au moins 4 coureurs à moins de 30 m les uns des autres après 10 min.
    for (const seed of [1, 2, 3, 4]) {
      const plat = new Race({ laps: 1, count: 16, level: 'moyen' }, 20000, seed);
      run(plat, () => 0, 0.9, 600);
      const ds = plat.racers.map((b) => b.raced).sort((a, b) => b - a);
      let best = 0;
      for (let i = 0; i < ds.length; i++) best = Math.max(best, ds.filter((d) => d <= ds[i] && d > ds[i] - 30).length);
      expect(best).toBeGreaterThanOrEqual(4);
    }
    const col = new Race({ laps: 1, count: 16, level: 'moyen' }, 6000, 7);
    run(col, () => 7, 0.9);
    const avg = (k: string) => {
      const l = col.racers.filter((b) => b.kind === k);
      return l.reduce((s, b) => s + b.finishT!, 0) / l.length;
    };
    expect(avg('grimpeur')).toBeLessThan(avg('sprinteur'));
  });

  it('réserve W′ : se vide au-dessus de la FTP, se recharge en dessous', () => {
    let w = 80 * 250;
    for (let k = 0; k < 60; k++) w = wbalStep(w, 400, 250, 1);
    expect(w).toBe(80 * 250 - 150 * 60);
    const low = w;
    for (let k = 0; k < 300; k++) w = wbalStep(w, 150, 250, 1);
    expect(w).toBeGreaterThan(low + 3000);
  });

  it('textes : rangs et écarts', () => {
    expect(ordinal(4)).toBe('quatrième');
    expect(formatGap(12.3)).toBe('+12 s');
    expect(formatGap(65)).toBe('+1 min 05');
    expect(formatGap(0.2)).toBe('');
  });
});

describe('commentateur', () => {
  const base: SpeakerInput = {
    t: 0, rank: 5, field: 13, toGo: 8000, lap: 1, laps: 1, leaderName: 'Léo Fabre', ahead: { name: 'Emma Rey', gapS: 10 }, behind: { name: 'Hugo Vidal', gapS: 3 },
    gapLeadS: 20, leadGroup: 1, draft: 0, effort: 0.9, reserve: 1, toTop: null, grade: 0, events: [], names: () => ({ name: 'Zoé Morin', kind: 'grimpeur' }), courseName: 'Graves', finished: false,
  };
  it('annonce le départ, puis la flamme rouge et le sprint au bon moment', () => {
    const s = new Speaker(() => 0);
    expect(s.step(base)?.text).toContain('13 coureurs');
    expect(s.step({ ...base, t: 20, toGo: 1100 })?.text).toContain('Deux kilomètres');
    expect(s.step({ ...base, t: 21, toGo: 990 })?.text).toContain('Flamme rouge');
    expect(s.step({ ...base, t: 60, toGo: 290 })?.text).toContain('300 derniers');
  });
  it('places gagnées et attaques, sans parler sans arrêt', () => {
    const s = new Speaker(() => 0);
    s.step(base);
    const a = s.step({ ...base, t: 30, events: [{ type: 'attack', id: 2, climb: true }] });
    expect(a?.text).toContain('Zoé Morin');
    expect(s.step({ ...base, t: 32, rank: 4 })).toBeNull();
    expect(s.step({ ...base, t: 40, rank: 3 })?.text).toContain('troisième');
  });
  it('victoire et podium', () => {
    const w = new Speaker(() => 0);
    w.step(base);
    expect(w.step({ ...base, t: 900, rank: 1, finished: true })?.text).toContain('VICTOIRE');
    const p = new Speaker(() => 0);
    p.step(base);
    expect(p.step({ ...base, t: 900, rank: 2, finished: true })?.text).toContain('deuxième');
  });
});

describe('sprints intermédiaires et sommets', () => {
  it('place un sprint par tour et un sommet par montée et par tour', () => {
    const p = placePrimes(3 * 10000, 10000, 3, 0, [{ top: 7000, gain: 80 }]);
    expect(p.filter((x) => x.kind === 'sprint').map((x) => x.at)).toEqual([5000, 15000, 25000]);
    expect(p.filter((x) => x.kind === 'kom').map((x) => x.at)).toEqual([7000, 17000, 27000]);
    expect(p.every((x, i) => i === 0 || x.at >= p[i - 1].at)).toBe(true);
  });

  it('écarte le sprint d’un sommet trop proche et ne met rien près de l’arrivée', () => {
    const p = placePrimes(10000, 10000, 1, 0, [{ top: 4600, gain: 150 }]);
    const s = p.find((x) => x.kind === 'sprint')!;
    expect(Math.abs(s.at - 4600)).toBeGreaterThanOrEqual(400);
    expect(placePrimes(3000, 3000, 1, 0, []).length).toBe(0);
  });

  it('compte les passages dans l’ordre et donne les maillots', () => {
    const race = new Race({ laps: 1, count: 8, level: 'moyen' }, 8000, 2);
    race.setPrimes([{ kind: 'sprint', at: 3000, points: SPRINT_POINTS, order: [] }, { kind: 'kom', at: 5000, points: [3, 2, 1], order: [] }]);
    // L'utilisateur roule bien plus vite que le peloton : il passe premier partout.
    let raced = 0;
    for (let i = 0; i < 4000; i++) {
      const t = i * 0.25;
      raced = t > COUNTDOWN ? (t - COUNTDOWN) * 14 : 0;
      race.step(0.25, { gradeAt: () => 0, user: { raced, speedKmh: 50, lane: 1.5, finishT: null }, ftp: 250, userKg: 75 });
      if (race.over) break;
    }
    expect(race.primes[0].order[0]).toBe('user');
    expect(race.primes[1].order[0]).toBe('user');
    expect(race.points('sprint').get('user')).toBe(SPRINT_POINTS[0]);
    expect(race.leaderOf('kom')).toBe('user');
    expect(race.primes[0].order.length).toBe(9);
  });
});

describe('commentateur : sprints et sommets', () => {
  it('annonce le sprint à 1 km, la victoire au sprint et le maillot vert', () => {
    const sp = new Speaker(() => 0);
    const base: SpeakerInput = {
      t: 0, rank: 5, field: 13, toGo: 8000, lap: 1, laps: 1, leaderName: 'Léo Fabre', ahead: null, behind: null,
      gapLeadS: 20, leadGroup: 1, draft: 0, effort: 0.9, reserve: 1, toTop: null, grade: 0, events: [], names: () => ({ name: 'Zoé Morin', kind: 'grimpeur' }), courseName: 'Graves', finished: false,
    };
    sp.step({ ...base, t: 0 });
    let l = sp.step({ ...base, t: 60, prime: { kind: 'sprint', inM: 1200 } });
    l = sp.step({ ...base, t: 61, prime: { kind: 'sprint', inM: 990 } });
    expect(l?.text).toContain('Sprint intermédiaire');
    l = sp.step({ ...base, t: 90, primeKinds: ['sprint'], events: [{ type: 'prime', prime: 0, id: 'user', place: 1, points: 6 }] });
    expect(l?.text).toContain('6 points');
    l = sp.step({ ...base, t: 91, green: true });
    expect(l?.text).toContain('maillot vert');
  });
});

describe('contre-la-montre', () => {
  it('départs décalés, moitié déjà en route, pas d’aspiration, classement aux pointages', () => {
    const race = new Race({ laps: 1, count: 8, level: 'moyen', mode: 'clm' }, 12000, 5);
    expect(race.clm).toBe(true);
    const starts = race.racers.map((b) => b.startT!).sort((a, b) => a - b);
    expect(starts).toEqual([-120, -90, -60, -30, 30, 60, 90, 120]);
    expect(race.checks).toEqual([4000, 8000]);
    run(race, () => 0, 1.0, 3000);
    expect(race.racers.every((b) => b.draft === 0)).toBe(true);
    const checks = race.events.filter((e) => e.type === 'check');
    expect(checks.length).toBe(2);
    // Tout le monde finit ; temps = arrivée − départ ; à 100 % de la FTP contre un niveau « moyen » (90 %), sur le podium.
    expect(race.racers.every((b) => b.finishT !== null)).toBe(true);
    const fin = race.finalRanking();
    expect(fin.every((e, i) => i === 0 || e.finishT! >= fin[i - 1].finishT!)).toBe(true);
    expect(fin.findIndex((e) => e.id === 'user')).toBeLessThan(3);
    const best = fin[0].finishT!;
    expect(best).toBeGreaterThan(900);
    expect(best).toBeLessThan(1500);
    // Ceux qui ont été repris ou ont repris l'utilisateur : événements cohérents.
    expect(race.events.some((e) => e.type === 'catch')).toBe(true);
  });

  it('classement en route : ceux qui ne sont pas encore passés attendent leur temps', () => {
    const race = new Race({ laps: 1, count: 8, level: 'moyen', mode: 'clm' }, 12000, 5);
    run(race, () => 0, 0.9, 400);
    const list = race.clmRanking(race.user.raced);
    const firstPending = list.findIndex((e) => e.pending);
    expect(firstPending).toBeGreaterThan(0);
    expect(list.slice(firstPending).every((e) => e.pending)).toBe(true);
    expect(list.slice(0, firstPending).some((e) => e.id === 'user')).toBe(true);
  });
});

describe('commentateur : contre-la-montre', () => {
  it('départ, pointage, reprise, arrivée', () => {
    const sp = new Speaker(() => 0);
    const base: SpeakerInput = {
      t: 0, rank: 2, field: 9, toGo: 8000, lap: 1, laps: 1, leaderName: 'Léo Fabre', ahead: null, behind: null, clm: true,
      gapLeadS: 4, leadGroup: 1, draft: 0, effort: 1, reserve: 1, toTop: null, grade: 0, events: [], names: () => ({ name: 'Zoé Morin', kind: 'rouleur' }), courseName: 'Graves', finished: false,
    };
    expect(sp.step(base)?.text).toContain('chrono');
    expect(sp.step({ ...base, t: 100, events: [{ type: 'check', index: 0, rank: 2, of: 5, gapS: 4.2, bestName: 'Léo Fabre' }] })?.text).toContain('4 secondes');
    expect(sp.step({ ...base, t: 130, events: [{ type: 'catch', id: 1 }] })?.text).toContain('Zoé Morin');
    expect(sp.step({ ...base, t: 140, rank: 1, events: [{ type: 'check', index: 1, rank: 1, of: 6, gapS: 0, bestName: 'Vous' }] })?.text).toContain('meilleur temps');
    expect(sp.step({ ...base, t: 900, rank: 1, finished: true })?.text).toContain('eilleur temps');
  });
});

describe('espacement du peloton (0.8.16)', () => {
  it('après le départ, deux coureurs ne se chevauchent presque jamais', () => {
    const race = new Race({ laps: 1, count: 20, level: 'moyen' }, 8000, 7);
    const ftp = 250;
    const kg = 85;
    let raced = 0;
    let v = 0;
    const dt = 1 / 30;
    let bad = 0;
    let checks = 0;
    for (let s = 0; s < 240 / dt; s++) {
      if (race.t >= 0) {
        const target = speedFromPower(ftp * 0.75, 0, kg);
        v += (target - v) * Math.min(1, dt / 4);
        raced += (v / 3.6) * dt;
      }
      race.step(dt, { gradeAt: (d) => 3 * Math.sin(d / 900), user: { raced, speedKmh: v, lane: 1.5, finishT: null }, ftp, userKg: kg });
      if (race.t > 20 && s % 30 === 0) {
        const all = [...race.racers, { raced, lane: 1.5 }];
        for (let i = 0; i < all.length; i++)
          for (let j = i + 1; j < all.length; j++) {
            checks++;
            if (Math.abs(all[i].raced - all[j].raced) < BIKE_GAP * 0.8 && Math.abs(all[i].lane - all[j].lane) < SIDE_GAP * 0.6) bad++;
          }
      }
    }
    expect(checks).toBeGreaterThan(1000);
    // Avant 0.8.16 : environ 5 % des paires se chevauchaient.
    expect(bad / checks).toBeLessThan(0.0005);
  });
});

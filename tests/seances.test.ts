// RiderBike — tests des séances : lecteurs .zwo / .erg / .mrc / texte Intervals.icu, position dans la séance.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { parseErgMrc } from '../src/workout/erg';
import { parseIntervalsText } from '../src/workout/intervals-text';
import { isLastRep, positionAt, totalDuration, workoutTss } from '../src/workout/model';
import { parseZwo } from '../src/workout/zwo';

const ZWO = `<?xml version="1.0"?>
<workout_file>
  <author>test</author>
  <name>Seuil &amp; VO2</name>
  <description>Essai</description>
  <sportType>bike</sportType>
  <workout>
    <Warmup Duration="600" PowerLow="0.50" PowerHigh="0.75"/>
    <IntervalsT Repeat="3" OnDuration="60" OffDuration="120" OnPower="1.20" OffPower="0.55" Cadence="100"/>
    <SteadyState Duration="300" Power="0.95">
      <textevent timeoffset="0" message="Allez"/>
    </SteadyState>
    <FreeRide Duration="120"/>
    <Cooldown Duration="300" PowerLow="0.65" PowerHigh="0.40"/>
  </workout>
</workout_file>`;

describe('.zwo', () => {
  const w = parseZwo(ZWO);
  it('lit le nom et les blocs', () => {
    expect(w.name).toBe('Seuil & VO2');
    expect(w.steps.map((s) => s.kind)).toEqual(['echauffement', 'effort', 'recup', 'effort', 'recup', 'effort', 'recup', 'effort', 'libre', 'retour']);
    expect(totalDuration(w)).toBe(600 + 3 * 180 + 300 + 120 + 300);
  });
  it('répétitions et cadence', () => {
    expect(w.steps[5]).toMatchObject({ rep: 3, reps: 3, start: 1.2, cadence: 100 });
    expect(isLastRep(w.steps[5])).toBe(true);
    expect(isLastRep(w.steps[1])).toBe(false);
  });
  it('retour au calme décroissant', () => {
    expect(w.steps[9]).toMatchObject({ start: 0.65, end: 0.4 });
  });
  it('refuse un fichier sans séance', () => {
    expect(() => parseZwo('<workout_file></workout_file>')).toThrow();
  });
});

describe('.erg / .mrc', () => {
  it('.mrc en % avec un saut', () => {
    const w = parseErgMrc(`[COURSE HEADER]
VERSION = 2
UNITS = ENGLISH
DESCRIPTION = Test
FILE NAME = essai.mrc
MINUTES PERCENT
[END COURSE HEADER]
[COURSE DATA]
0.00	50
10.00	75
10.00	100
15.00	100
[END COURSE DATA]`, 250);
    expect(w.name).toBe('essai');
    expect(w.steps).toHaveLength(2);
    expect(w.steps[0]).toMatchObject({ durationS: 600, start: 0.5, end: 0.75, kind: 'rampe' });
    expect(w.steps[1]).toMatchObject({ durationS: 300, start: 1, end: 1, kind: 'effort' });
  });
  it('.erg en watts, FTP du fichier', () => {
    const w = parseErgMrc(`[COURSE HEADER]
FTP = 200
MINUTES WATTS
[END COURSE HEADER]
[COURSE DATA]
0 100
5 100
5 200
6 200
[END COURSE DATA]`, 300);
    expect(w.steps.map((s) => s.start)).toEqual([0.5, 1]);
  });
});

describe('texte Intervals.icu (Cycling Coach)', () => {
  const w = parseIntervalsText(`Échauffement
- 10m ramp 50-75%
Série 4x
- 30s 120% 95rpm
- 1m30s 55%
Retour au calme
- 5m 50%`);
  it('déplie les séries', () => {
    expect(w.steps).toHaveLength(1 + 8 + 1);
    expect(w.steps[0]).toMatchObject({ durationS: 600, start: 0.5, end: 0.75, kind: 'echauffement' });
    expect(w.steps[1]).toMatchObject({ durationS: 30, start: 1.2, cadence: 95, kind: 'effort', rep: 1, reps: 4 });
    expect(w.steps[2]).toMatchObject({ durationS: 90, start: 0.55, kind: 'recup' });
    expect(isLastRep(w.steps[7])).toBe(true);
    expect(w.steps[9].kind).toBe('retour');
  });
  it('plage de % : vise le milieu', () => {
    expect(parseIntervalsText('- 20m 88-92%').steps[0].start).toBeCloseTo(0.9);
  });
});

describe('position dans la séance', () => {
  const w = parseIntervalsText(`- 10m ramp 50-70%
- 5m 100%`);
  it('interpole la rampe et compte le temps restant', () => {
    const p = positionAt(w, 300);
    expect(p.index).toBe(0);
    expect(p.power).toBeCloseTo(0.6);
    expect(p.remaining).toBe(300);
    expect(positionAt(w, 660)).toMatchObject({ index: 1, remaining: 240, power: 1 });
    expect(positionAt(w, 2000).done).toBe(true);
  });
  it('charge plausible', () => {
    expect(workoutTss(parseIntervalsText('- 60m 100%'))).toBeCloseTo(100);
  });
});

// RiderBike — séances intégrées (pour essayer sans Intervals.icu ni fichier).
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout } from './model';
import { parseIntervalsText } from './intervals-text';

export const BUILTIN: Workout[] = [
  {
    ...parseIntervalsText(
      `Échauffement
- 3m ramp 45-65%
Série 3x
- 1m 105%
- 1m 55%
Retour au calme
- 2m ramp 60-45%`,
      'Essai court (11 min)',
    ),
    source: 'séance intégrée',
  },
  {
    ...parseIntervalsText(
      `Échauffement
- 10m ramp 50-75%
Seuil 3x
- 8m 95%
- 4m 55%
Retour au calme
- 8m ramp 65-45%`,
      'Seuil 3 × 8 min (54 min)',
    ),
    source: 'séance intégrée',
  },
  {
    ...parseIntervalsText(
      `Échauffement
- 10m ramp 50-70%
Endurance
- 40m 68% 90rpm
Retour au calme
- 10m ramp 65-45%`,
      'Endurance 1 h',
    ),
    source: 'séance intégrée',
  },
];

// RiderBike — bibliothèque de séances classiques, rangées par type (comme on en trouve dans
// les applis d'entraînement ; structures d'entraînement usuelles, écrites ici pour RiderBike).
// Format : texte Intervals.icu (voir intervals-text.ts), puissances en % de la FTP.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout } from './model';
import { parseIntervalsText } from './intervals-text';

export interface LibraryGroup {
  id: string;
  name: string;
  /** Une phrase : à quoi ça sert. */
  about: string;
  workouts: Workout[];
}

const W = (name: string, description: string, text: string): Workout => ({ ...parseIntervalsText(text, name), description, source: 'bibliothèque RiderBike' });

export const LIBRARY: LibraryGroup[] = [
  {
    id: 'recup',
    name: 'Récupération',
    about: 'Tourner les jambes sans fatigue, le lendemain d’un effort.',
    workouts: [
      W('Récupération active 30 min', 'Très facile, cadence souple.', `Échauffement
- 5m ramp 40-52%
Souple
- 20m 50% 90rpm
Retour au calme
- 5m ramp 52-40%`),
      W('Décrassage 45 min', 'Facile avec quelques petites relances.', `Échauffement
- 8m ramp 40-55%
Relances 4x
- 5m 55%
- 30s 75% 100rpm
Retour au calme
- 15m ramp 55-40%`),
    ],
  },
  {
    id: 'endurance',
    name: 'Endurance',
    about: 'La base : long, régulier, en zone 2.',
    workouts: [
      W('Endurance 45 min', 'Zone 2 continue.', `Échauffement
- 8m ramp 50-68%
Endurance
- 30m 68%
Retour au calme
- 7m ramp 65-45%`),
      W('Endurance 1 h', 'Zone 2 continue, cadence 90.', `Échauffement
- 10m ramp 50-70%
Endurance
- 40m 68% 90rpm
Retour au calme
- 10m ramp 65-45%`),
      W('Endurance 1 h 30 · cadence', 'Zone 2 avec blocs de vélocité.', `Échauffement
- 10m ramp 50-70%
Endurance
- 20m 70%
Vélocité 5x
- 2m 70% 105rpm
- 3m 68% 88rpm
Endurance
- 25m 70%
Retour au calme
- 10m ramp 65-45%`),
      W('Endurance 2 h', 'Sortie longue en zone 2.', `Échauffement
- 15m ramp 50-70%
Endurance
- 95m 70%
Retour au calme
- 10m ramp 65-45%`),
    ],
  },
  {
    id: 'tempo',
    name: 'Tempo · Sweet spot',
    about: 'Soutenu mais tenable longtemps : le meilleur rapport effort / progrès.',
    workouts: [
      W('Tempo 2 × 15 min', 'Zone 3, récupération 5 min.', `Échauffement
- 10m ramp 50-75%
Tempo 2x
- 15m 82%
- 5m 55%
Retour au calme
- 10m ramp 65-45%`),
      W('Sweet spot 3 × 12 min', '88 à 92 % de la FTP.', `Échauffement
- 10m ramp 50-80%
Sweet spot 3x
- 12m 90%
- 4m 55%
Retour au calme
- 8m ramp 65-45%`),
      W('Sweet spot 2 × 20 min', 'Le classique pour monter la FTP.', `Échauffement
- 12m ramp 50-80%
Sweet spot 2x
- 20m 90%
- 6m 55%
Retour au calme
- 10m ramp 65-45%`),
    ],
  },
  {
    id: 'seuil',
    name: 'Seuil',
    about: 'Autour de la FTP : l’effort d’un contre-la-montre d’une heure.',
    workouts: [
      W('Seuil 3 × 8 min', 'Récupération 4 min.', `Échauffement
- 10m ramp 50-75%
Seuil 3x
- 8m 95%
- 4m 55%
Retour au calme
- 8m ramp 65-45%`),
      W('Seuil 2 × 15 min', 'À la FTP, récupération 8 min.', `Échauffement
- 12m ramp 50-80%
Seuil 2x
- 15m 100%
- 8m 55%
Retour au calme
- 10m ramp 65-45%`),
      W('Over-unders 3 × 9 min', 'Alterner sous et au-dessus du seuil.', `Échauffement
- 12m ramp 50-80%
Bloc 1 3x
- 2m 95%
- 1m 108%
Récupération
- 5m 55%
Bloc 2 3x
- 2m 95%
- 1m 108%
Récupération
- 5m 55%
Bloc 3 3x
- 2m 95%
- 1m 108%
Retour au calme
- 10m ramp 65-45%`),
    ],
  },
  {
    id: 'vo2',
    name: 'VO2max',
    about: 'Efforts courts et durs pour le moteur : 3 à 5 min très intenses.',
    workouts: [
      W('VO2max 5 × 3 min', '115 %, récupération 3 min.', `Échauffement
- 12m ramp 50-80%
VO2 5x
- 3m 115%
- 3m 50%
Retour au calme
- 10m ramp 60-45%`),
      W('VO2max 4 × 4 min', '110 %, récupération 4 min.', `Échauffement
- 12m ramp 50-80%
VO2 4x
- 4m 110%
- 4m 50%
Retour au calme
- 10m ramp 60-45%`),
      W('30/30 · 2 séries de 10', '30 s fort, 30 s facile.', `Échauffement
- 12m ramp 50-80%
Série 1 10x
- 30s 120%
- 30s 50%
Récupération
- 6m 50%
Série 2 10x
- 30s 120%
- 30s 50%
Retour au calme
- 10m ramp 60-45%`),
    ],
  },
  {
    id: 'sprint',
    name: 'Anaérobie · Sprint',
    about: 'Puissance maximale sur quelques secondes.',
    workouts: [
      W('8 × 30 s', '150 %, récupération 4 min 30.', `Échauffement
- 12m ramp 50-80%
Efforts 8x
- 30s 150%
- 4m30s 50%
Retour au calme
- 8m ramp 60-45%`),
      W('Sprints 6 × 15 s', 'Départs lancés à fond, longue récupération.', `Échauffement
- 15m ramp 50-80%
Sprints 6x
- 15s 200% 110rpm
- 5m 50%
Retour au calme
- 8m ramp 60-45%`),
    ],
  },
  {
    id: 'tests',
    name: 'Tests',
    about: 'Mesurer sa forme. La nouvelle FTP est proposée à la fin du test.',
    workouts: [
      W('Test rampe', '+ 6 % chaque minute jusqu’à l’épuisement, puis Terminer ; la FTP (75 % de la meilleure minute) est proposée à la fin.', `Échauffement
- 5m 45%
Rampe
- 1m 50%
- 1m 56%
- 1m 62%
- 1m 68%
- 1m 74%
- 1m 80%
- 1m 86%
- 1m 92%
- 1m 98%
- 1m 104%
- 1m 110%
- 1m 116%
- 1m 122%
- 1m 128%
- 1m 134%
- 1m 140%
- 1m 146%
- 1m 152%
- 1m 158%
- 1m 164%
- 1m 170%
Retour au calme
- 8m 45%`),
      W('Test 20 min', '20 min à fond en libre (braquets) ; la FTP (95 % de la moyenne) est proposée à la fin.', `Échauffement
- 15m ramp 50-75%
Ouverture 3x
- 1m 110%
- 1m 55%
Récupération
- 5m 55%
Test
- 20m
Retour au calme
- 10m ramp 60-45%`),
    ],
  },
];

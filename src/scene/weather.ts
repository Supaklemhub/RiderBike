/**
 * Météo et heure automatiques : tirées au sort au départ, elles évoluent pendant la sortie
 * (le soir tombe, la pluie arrive puis repart). Fonction pure : même graine, même plan.
 */
import { mulberry32 } from './noise';

// La nuit reste possible à la main (?meteo=nuit) mais n'est plus tirée au sort : on n'y voyait
// rien (demande du 13/12). Le jour peut commencer à l'aube et finir au soir.
export type Ambiance = 'jour' | 'aube' | 'soir' | 'nuit' | 'pluie';
export interface WeatherStep {
  /** Secondes depuis l'ouverture du monde. */
  at: number;
  ambiance: Ambiance;
}

type Sky = 'aube' | 'jour' | 'soir';

export function planWeather(seed: number, durationS = 4 * 3600): WeatherStep[] {
  const rnd = mulberry32(seed);
  const r = rnd();
  let sky: Sky = r < 0.55 ? 'jour' : r < 0.77 ? 'aube' : 'soir';
  let rain = rnd() < 0.2;
  const amb = (): Ambiance => (rain ? 'pluie' : sky);
  const steps: WeatherStep[] = [{ at: 0, ambiance: amb() }];
  // Premier changement possible après 8 min, puis toutes les 10 à 25 min.
  let t = 480 + rnd() * 600;
  while (t < durationS) {
    const e = rnd();
    // L'heure avance (aube → jour → soir, sans retour) ; la pluie va et vient.
    if (sky === 'aube' && e < 0.45) sky = 'jour';
    else if (sky === 'jour' && e < 0.2) sky = 'soir';
    else if (e < 0.5) rain = !rain;
    const a = amb();
    if (a !== steps[steps.length - 1].ambiance) steps.push({ at: Math.round(t), ambiance: a });
    t += 600 + rnd() * 900;
  }
  return steps;
}

/** Ambiance prévue à l'instant t. */
export function weatherAt(plan: WeatherStep[], t: number): Ambiance {
  let a = plan[0].ambiance;
  for (const s of plan) if (s.at <= t) a = s.ambiance;
  return a;
}

export const WEATHER_LABEL: Record<Ambiance, string> = {
  jour: 'Beau temps',
  soir: 'Le soir tombe',
  aube: 'Lever du jour',
  nuit: 'La nuit tombe',
  pluie: 'La pluie arrive',
};

/** Icône (src/ui/icons.ts) de chaque ambiance. */
export const WEATHER_ICON: Record<Ambiance, string> = { jour: 'sun', soir: 'sunset', aube: 'sunrise', nuit: 'moon', pluie: 'rain' };

/**
 * Météo et heure automatiques : tirées au sort au départ, elles évoluent pendant la sortie
 * (le soir tombe, la pluie arrive puis repart). Fonction pure : même graine, même plan.
 */
import { mulberry32 } from './noise';

export type Ambiance = 'jour' | 'soir' | 'nuit' | 'pluie';
export interface WeatherStep {
  /** Secondes depuis l'ouverture du monde. */
  at: number;
  ambiance: Ambiance;
}

type Sky = 'jour' | 'soir' | 'nuit';

export function planWeather(seed: number, durationS = 4 * 3600): WeatherStep[] {
  const rnd = mulberry32(seed);
  const r = rnd();
  let sky: Sky = r < 0.6 ? 'jour' : r < 0.85 ? 'soir' : 'nuit';
  let rain = sky !== 'nuit' && rnd() < 0.2;
  const amb = (): Ambiance => (rain && sky !== 'nuit' ? 'pluie' : sky);
  const steps: WeatherStep[] = [{ at: 0, ambiance: amb() }];
  // Premier changement possible après 8 min, puis toutes les 10 à 25 min.
  let t = 480 + rnd() * 600;
  while (t < durationS) {
    const e = rnd();
    if (sky === 'jour') {
      if (e < 0.25) sky = 'soir';
      else if (e < 0.55) rain = !rain;
    } else if (sky === 'soir') {
      if (e < 0.35) {
        sky = 'nuit';
        rain = false;
      } else if (e < 0.6) rain = !rain;
    }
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
  jour: '☀️ Beau temps',
  soir: '🌇 Le soir tombe',
  nuit: '🌙 La nuit tombe',
  pluie: '🌧️ La pluie arrive',
};

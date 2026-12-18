// RiderBike — conseils de l'écran de présentation (0.13.0), propres au parcours et au mode.
// Fonctions pures (tests/intro-tips.test.ts). Textes originaux.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Climb } from './climbs';

export type IntroMode = 'libre' | 'seance' | 'course' | 'clm' | 'balade' | 'survol';

export interface IntroTipInput {
  mode: IntroMode;
  /** Longueur à parcourir (km) et dénivelé positif (m). */
  km: number;
  dplus: number;
  /** Montées (distances en m depuis le départ). */
  climbs: Climb[];
  /** Pente maximale (%) et plus longue descente (m, pente moyenne ≤ −3 %). */
  maxGrade: number;
  /** Villages et lieux traversés (dans l'ordre). */
  places: string[];
  /** Piste cyclable (pas de voitures). */
  piste?: boolean;
  /** Durée estimée (min). */
  minutes: number;
  /** Course : nombre de tours. */
  laps?: number;
  /** Longueur d'un tour (m) : une montée peut passer la ligne d'une boucle. */
  lapM?: number;
  /** Temps du fantôme (s), s'il y en a un. */
  ghostS?: number;
}

const n1 = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const km = (m: number) => n1(Math.round(m / 100) / 10);

export function clock(s: number): string {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = t % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
}

/** Longueur d'une montée (m), y compris quand elle passe la ligne d'une boucle. */
export function climbLength(k: Climb, lapM = 0): number {
  return k.top >= k.start ? k.top - k.start : k.top - k.start + lapM;
}

/** « A, B et C ». */
export function listFr(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
}

/** Conseils propres au parcours, les plus utiles d'abord. */
export function introTips(t: IntroTipInput): string[] {
  const out: string[] = [];
  if (t.ghostS) out.push(`Votre fantôme vous attend : ${clock(t.ghostS)} à battre.`);
  if (t.mode === 'course') {
    out.push('Restez dans les roues : l’aspiration vous économise jusqu’à un tiers de l’effort.');
    out.push('Les sprints rapportent des points pour le maillot vert, les sommets pour les pois.');
    if (t.laps && t.laps > 1) out.push(`${t.laps} tours : gardez des forces pour le dernier.`);
  } else if (t.mode === 'clm') {
    out.push('Contre-la-montre : partez à 95 % de votre FTP, et accélérez dans le dernier tiers.');
    out.push('Pas d’aspiration ici : chaque watt compte, restez bien aérodynamique.');
  } else if (t.mode === 'balade') {
    out.push('Balade libre : tournez le guidon avant un carrefour pour choisir la route.');
    out.push('Le bouton demi-tour, à côté de la carte, vous ramène en arrière.');
  } else if (t.mode === 'survol') {
    out.push('Survol : glissez le doigt pour tourner autour, pincez pour zoomer.');
  }
  const big = [...t.climbs].sort((a, b) => b.gain - a.gain)[0];
  if (big) {
    const len = climbLength(big, t.lapM);
    out.push(`Grosse difficulté au km ${km(big.start)} : ${km(len)} km à ${n1(Math.round(big.avg * 10) / 10)} %. Montez à votre rythme.`);
    if (t.climbs.length > 1) out.push(`${t.climbs.length} montées au programme, ${Math.round(t.dplus)} m de dénivelé en tout.`);
    out.push(`Après le sommet du km ${km(big.top)}, profitez de la descente pour boire.`);
  } else if (t.km > 0 && t.dplus / t.km < 6) {
    out.push('Parcours roulant : cadence régulière, buste bas, et ça file tout seul.');
  }
  if (t.maxGrade >= 8) out.push(`Passage à ${Math.round(t.maxGrade)} % : passez tôt sur le petit plateau.`);
  if (t.places.length) out.push(`Vous passerez par ${listFr(t.places.slice(0, 4))}.`);
  if (t.piste) out.push('Piste cyclable : pas de voitures, la route est à vous.');
  if (t.minutes >= 45 && t.mode !== 'survol') {
    const b = Math.max(1, Math.ceil(t.minutes / 60));
    out.push(`Environ ${t.minutes >= 60 ? `${Math.floor(t.minutes / 60)} h ${String(Math.round(t.minutes % 60)).padStart(2, '0')}` : `${Math.round(t.minutes)} min`} d’effort : prévoyez ${b} bidon${b > 1 ? 's' : ''}.`);
  }
  return out;
}

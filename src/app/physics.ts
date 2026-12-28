// RiderBike — physique du vélo virtuel (fonctions pures, testées dans tests/physics.test.ts).
// Équation du mouvement : (m + inertie des roues) dv/dt = η·P/v − (gravité + roulement + air).
// Air : densité selon l'altitude, vent relatif (de face > 0). Roulement selon le revêtement.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type BikeType = 'route' | 'aero' | 'grimpeur' | 'clm';

export interface BikeSpec {
  label: string;
  /** Masse du vélo (kg). */
  kg: number;
  /** Surface frontale × coefficient de traînée, cycliste compris (m²). */
  cda: number;
}

export const BIKES: Record<BikeType, BikeSpec> = {
  route: { label: 'Route (mains sur les cocottes)', kg: 8.2, cda: 0.32 },
  aero: { label: 'Aéro (roues de 55 mm)', kg: 8.0, cda: 0.29 },
  grimpeur: { label: 'Grimpeur léger', kg: 6.9, cda: 0.335 },
  clm: { label: 'Contre-la-montre (prolongateurs)', kg: 9.0, cda: 0.25 },
};

export type RoadKind = 'route' | 'petite' | 'bourg' | 'pont' | 'paves' | 'terre';

/** Coefficient de roulement : pneus de route 25 mm. Route mouillée : un peu plus. */
export function crrFor(kind: RoadKind, wet = false): number {
  // Pavés du Nord (0.15.0) : environ deux fois l'asphalte, davantage mouillés.
  if (kind === 'paves') return 0.0095 + (wet ? 0.0015 : 0);
  // Chemin de terre et gravier compacté (0.21.0) : un peu moins que les pavés, bien plus mouillé.
  if (kind === 'terre') return 0.0085 + (wet ? 0.003 : 0);
  const base = kind === 'petite' ? 0.0052 : kind === 'bourg' ? 0.0045 : 0.004;
  return base + (wet ? 0.0006 : 0);
}

/** Part de la vitesse en virage gardée selon l'adhérence : route mouillée ou chemin de terre. */
export function cornerGrip(kind: RoadKind, wet = false): number {
  const dry = kind === 'terre' ? 0.9 : kind === 'paves' ? 0.93 : 1;
  return dry * (wet ? 0.86 : 1);
}

/** Densité de l'air (kg/m³) à l'altitude donnée (atmosphère type, 15 °C au niveau de la mer). */
export function airDensity(altM: number): number {
  return 1.225 * Math.exp(-Math.max(-500, altM) / 8434);
}

/** Rendement de la transmission (chaîne propre, dérailleur). */
export const DRIVETRAIN = 0.976;
/** Masse équivalente de l'inertie des roues (kg). */
export const WHEEL_INERTIA = 1.2;
const G = 9.81;

export interface RideParams {
  /** Masse cycliste + vélo (kg). */
  mass: number;
  cda: number;
  crr: number;
  rho: number;
  /** Pente (%). */
  grade: number;
  /** Vent dans l'axe de la route (m/s), positif de face. */
  headwind: number;
  /** Inertie des roues en kg équivalents (0.8.8 : selon les roues montées ; défaut WHEEL_INERTIA). */
  inertia?: number;
  /** Rendement de la transmission (0.18.4 ; absent = `DRIVETRAIN`). */
  eff?: number;
}

/** Résistance totale à l'avancement (N) à la vitesse v (m/s). */
export function resistance(v: number, p: RideParams): number {
  const a = Math.atan(p.grade / 100);
  const air = v + p.headwind;
  return p.mass * G * (Math.sin(a) + p.crr * Math.cos(a)) + 0.5 * p.rho * p.cda * air * Math.abs(air);
}

/** Marge de poussée (N) au-dessus de la résistance pour repartir à basse vitesse. */
export const RESTART_N = 40;

/**
 * Un pas de temps : nouvelle vitesse (m/s). La poussée η·P/v est plafonnée à basse vitesse
 * (v ≥ 2 m/s dans le calcul) sauf si cela empêche d'avancer : en côte, on doit toujours pouvoir
 * repartir et tenir P / résistance (0.23.18). Le vélo ne recule pas.
 */
export function stepSpeed(v: number, powerW: number, dt: number, p: RideParams): number {
  const watts = (p.eff ?? DRIVETRAIN) * Math.max(0, powerW);
  const drag = resistance(v, p);
  // Au-dessus de 2 m/s le second terme ne dépasse jamais le premier : rien ne change.
  const push = Math.max(watts / Math.max(2, v), Math.min(watts / Math.max(0.3, v), drag + RESTART_N));
  const acc = (push - drag) / (p.mass + (p.inertia ?? WHEEL_INERTIA));
  return Math.max(0, v + acc * dt);
}

/** Vitesse d'équilibre (m/s) pour une puissance donnée (dichotomie). */
export function steadySpeed(powerW: number, p: RideParams): number {
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 60; i++) {
    const v = (lo + hi) / 2;
    if ((p.eff ?? DRIVETRAIN) * Math.max(0, powerW) > v * resistance(v, p)) lo = v;
    else hi = v;
  }
  return lo;
}

/** Vélo de référence du home trainer (kg) : un vélo plus lourd rend la pente plus dure. */
export const REF_BIKE_KG = 8.2;

/**
 * Pente équivalente (%) de l'écart de résistance entre les conditions réelles et les conditions
 * de référence du home trainer (CdA 0,32, Crr 0,004, air 1,2, sans vent, vélo de `REF_BIKE_KG`) à
 * la vitesse v : le home trainer en mode simulation ne connaît que la pente. `refMass` = cycliste +
 * vélo de référence (0.8.27 : la masse du matériel compte aussi en côte : pente × m / m_réf).
 * Plafonnée à ±3 %.
 */
export function equivalentGrade(v: number, p: RideParams, refMass = p.mass): number {
  const ref: RideParams = { ...p, mass: refMass, cda: 0.32, crr: 0.004, rho: 1.2, headwind: 0, grade: 0 };
  const cur: RideParams = { ...p, grade: 0 };
  const d = ((resistance(v, cur) - resistance(v, ref)) / (refMass * G)) * 100 + p.grade * (p.mass / refMass - 1);
  return Math.max(-3, Math.min(3, d));
}

/** Bruit lisse 1D (valeurs entre 0 et 1), pour le vent. */
function smoothNoise(t: number, seed: number): number {
  const h = (i: number) => {
    const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

export interface Wind {
  /** Vitesse (m/s). */
  speed: number;
  /** Direction d'où il souffle… vers laquelle il va : vecteur unitaire (x, z) du monde. */
  dx: number;
  dz: number;
}

/**
 * Vent du moment (t en secondes depuis le début de la sortie) : 0 à 12 km/h par beau temps,
 * 8 à 25 km/h sous la pluie ; direction qui tourne lentement ; rafales de ± 20 %.
 */
export function windAt(t: number, seed: number, rainy = false): Wind {
  const base = rainy ? 2.2 + smoothNoise(t / 600, seed) * 4.7 : smoothNoise(t / 600, seed) * 3.3;
  const gust = 1 + (smoothNoise(t / 7, seed + 3) - 0.5) * 0.4;
  const dir = smoothNoise(t / 1500, seed + 7) * Math.PI * 4;
  return { speed: base * gust, dx: Math.cos(dir), dz: Math.sin(dir) };
}

/** Part du vent ressentie selon le lieu : abrité entre les maisons, exposé sur un pont. */
export const windExposure = (kind: RoadKind): number => (kind === 'bourg' ? 0.45 : kind === 'pont' ? 1.25 : 1);

/** Vent de face (m/s, négatif = de dos) pour une route orientée selon (dx, dz). */
export function headwindOf(w: Wind, dx: number, dz: number): number {
  return -(w.dx * dx + w.dz * dz) * w.speed;
}

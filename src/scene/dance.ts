/**
 * Danseuse (en côte, debout sur les pédales) : cinématique pure, sans Three.js.
 *
 * Repère : x vers la gauche, y vers le haut, z vers l'avant ; un roulis négatif (rotation.z du
 * vélo) penche le haut du vélo vers la gauche. Le vélo pivote autour du contact des pneus au sol
 * (y = 0). θ = 0 quand la manivelle droite est en haut ; sin θ > 0 = la jambe droite pousse.
 *
 * Le vélo part à l'opposé de la jambe qui pousse, le bassin glisse un peu au-dessus d'elle, les
 * épaules restent presque horizontales et la tête fixe : c'est le vélo qui bouge sous le corps.
 */

const DEG = Math.PI / 180;
/** Retard du roulis sur la manivelle (inertie du vélo et du corps). */
export const DANCE_LAG = 0.15;

export interface DancePose {
  /** Roulis du vélo (rad, rotation.z ; < 0 = vers la gauche). */
  roll: number;
  /** Décalage latéral du bassin dans le repère du sol (m, > 0 = gauche). */
  hipX: number;
  /** Enfoncement du bassin sous sa hauteur la plus haute (m, ≤ 0), deux fois par tour. */
  hipBob: number;
  /** Roulis des épaules dans le repère du sol (rad, même convention que `roll`). */
  shoulderRoll: number;
}

/** θ (0 = manivelle droite en haut) depuis l'angle du pédalier de `rider.ts` (0 = gauche en avant). */
export function crankTheta(angle: number): number {
  return angle - Math.PI / 2;
}

/**
 * Pose de la danseuse pour un angle de pédalier, une intensité (0 à 1, effort ou pente) et le
 * mélange assis → debout (0 à 1, déjà lissé). Toutes les amplitudes sont multipliées par `blend`.
 */
export function dancePose(angle: number, intensity: number, blend: number): DancePose {
  const i = Math.min(1, Math.max(0, intensity));
  const b = Math.min(1, Math.max(0, blend));
  const th = crankTheta(angle);
  const s = Math.sin(th - DANCE_LAG);
  const bob = 0.02 + 0.015 * i;
  return {
    // 0.13.4 (capture iPad : « il penche beaucoup trop ») : roulis divisé par deux.
    roll: -(5 + 3 * i) * DEG * b * s,
    hipX: -0.015 * i * b * s,
    hipBob: bob * (Math.cos(2 * th) - 1) * b,
    shoulderRoll: 2.5 * DEG * b * s,
  };
}

/** Intensité de la danseuse selon la pente (%) et la cadence (tr/min) : plus forte quand ça monte raide et lentement. */
export function danceIntensity(grade: number, cadence: number): number {
  const g = Math.min(1, Math.max(0, (grade - 4) / 8));
  const c = Math.min(1, Math.max(0, (85 - cadence) / 30));
  return Math.min(1, 0.35 + 0.45 * g + 0.2 * c);
}

/**
 * Point du repère du sol (x, y), exprimé dans le repère du vélo penché de `roll` autour de l'origine
 * (contact au sol) : ce qu'il faut donner à un objet attaché au vélo pour qu'il reste à cette place.
 */
export function groundToBike(x: number, y: number, roll: number): { x: number; y: number } {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return { x: x * c + y * s, y: -x * s + y * c };
}

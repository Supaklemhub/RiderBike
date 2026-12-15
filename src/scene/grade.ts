// RiderBike — étalonnage des couleurs (0.7.1), sans passe de post-traitement : il remplace la
// fonction « CustomToneMapping » de three, déjà calculée pour chaque pixel de chaque matériau.
// Légère désaturation, ombres un peu froides et lumières chaudes (lumière d'été), petite courbe
// en S autour du gris moyen, puis la courbe filmique ACES habituelle.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

/** Réglages de l'étalonnage (partagés par le shader et la version JS testée). */
export const GRADE = {
  /** Saturation (1 = inchangée). */
  sat: 0.9,
  /** Teinte des ombres et des hautes lumières (multiplicateurs RVB linéaires). */
  shadow: [0.965, 1.0, 1.045] as const,
  high: [1.04, 1.0, 0.95] as const,
  /** Luminances (linéaires) du passage ombres → lumières. */
  split: [0.02, 0.5] as const,
  /** Contraste autour du gris moyen 0,18 (exposant). */
  contrast: 1.06,
};

const f = (v: number) => v.toFixed(4);
const v3 = (a: readonly number[]) => `vec3(${a.map(f).join(', ')})`;

const GLSL = `vec3 CustomToneMapping( vec3 color ) {
  float gL = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
  color = max( mix( vec3( gL ), color, ${f(GRADE.sat)} ), 0.0 );
  float gT = smoothstep( ${f(GRADE.split[0])}, ${f(GRADE.split[1])}, gL * toneMappingExposure );
  color *= mix( ${v3(GRADE.shadow)}, ${v3(GRADE.high)}, gT );
  color = 0.18 * pow( color / 0.18 + 1e-6, vec3( ${f(GRADE.contrast)} ) );
  return ACESFilmicToneMapping( color );
}`;

let installed = false;

/** Remplace CustomToneMapping dans les morceaux de shader de three (une seule fois). */
export function installGrade(): void {
  if (installed) return;
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  const re = /vec3 CustomToneMapping\( vec3 color \) \{[^}]*\}/;
  if (!re.test(chunk)) return;
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(re, GLSL);
  installed = true;
}

/** Vrai si l'étalonnage a pu être installé (sinon garder ACESFilmicToneMapping). */
export function gradeReady(): boolean {
  installGrade();
  return installed;
}

/** Même calcul que le shader avant ACES (linéaire), pour les tests. */
export function gradeLinear(rgb: [number, number, number], exposure = 1): [number, number, number] {
  const L = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const s = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const t = s(GRADE.split[0], GRADE.split[1], L * exposure);
  return rgb.map((c, k) => {
    let v = Math.max(0, L + (c - L) * GRADE.sat);
    v *= GRADE.shadow[k] + (GRADE.high[k] - GRADE.shadow[k]) * t;
    return 0.18 * Math.pow(v / 0.18 + 1e-6, GRADE.contrast);
  }) as [number, number, number];
}

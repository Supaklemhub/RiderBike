// RiderBike — brume (perspective atmosphérique, 0.7.4), sans passe de post-traitement : elle
// remplace le brouillard linéaire de three dans les morceaux de shader communs (« fog_* »).
// - Brume exponentielle : `fogNear` devient la distance caractéristique (≈ 63 % de la brume
//   maximale), plafonnée à HAZE.max ; plus dense sous la caméra (vallées), plus claire au-dessus
//   (sommets), selon la hauteur relative du point.
// - Fondu complet à la limite de vue (`fogFar`) : le bout du monde reste caché.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

export const HAZE = {
  /** Brume maximale (part de la couleur du brouillard) avant le fondu final. */
  max: 0.58,
  /** Hauteur d'échelle (m) : la brume diminue d'un facteur e tous les `scale` m au-dessus de la caméra. */
  scale: 260,
  /** Bornes du facteur de hauteur. */
  low: 0.35,
  high: 1.6,
  /** Début du fondu final (part de `fogFar`). */
  cut: 0.72,
};

const f = (v: number) => v.toFixed(4);

/** Part de la couleur du brouillard (même calcul que le shader ; testé). */
export function hazeFactor(depth: number, relHeight: number, near: number, far: number): number {
  const hk = Math.min(HAZE.high, Math.max(HAZE.low, Math.exp(-relHeight / HAZE.scale)));
  const hz = Math.min(HAZE.max, (1 - Math.exp(-depth / Math.max(1, near))) * HAZE.max * hk);
  const t = Math.min(1, Math.max(0, (depth - far * HAZE.cut) / (far * (1 - HAZE.cut))));
  const cut = t * t * (3 - 2 * t);
  return 1 - (1 - hz) * (1 - cut);
}

let installed = false;

/** Remplace les morceaux « fog_* » de three (une seule fois, avant la compilation des shaders). */
export function installHaze(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying float vFogH;
#endif`;
  // Hauteur relative du point : rotation inverse de la vue (transposée) appliquée à mvPosition.
  C.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogH = ( mvPosition.xyz * mat3( viewMatrix ) ).y;
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying float vFogH;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  C.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float hzK = clamp( exp( - vFogH / ${f(HAZE.scale)} ), ${f(HAZE.low)}, ${f(HAZE.high)} );
    float hzA = min( ${f(HAZE.max)}, ( 1.0 - exp( - vFogDepth / max( fogNear, 1.0 ) ) ) * ${f(HAZE.max)} * hzK );
    float hzC = smoothstep( fogFar * ${f(HAZE.cut)}, fogFar, vFogDepth );
    float fogFactor = 1.0 - ( 1.0 - hzA ) * ( 1.0 - hzC );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
}

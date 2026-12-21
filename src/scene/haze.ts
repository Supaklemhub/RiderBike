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

/**
 * Ombres de nuages (0.8.38) : taches qui glissent sur le sol, calculées dans les morceaux de shader
 * communs (aucune passe ni texture). `x`, `y` : décalage (m) qui dérive avec le vent ; `z` : force
 * (0 = rien, la nuit et sous la pluie). Objet simple : partagé tel quel par tous les matériaux
 * (`cloneUniforms` ne copie que les objets three).
 */
export const CLOUD = { x: 0, y: 0, z: 0 };
/** Taille des nuages : une maille de bruit tous les `CLOUD_CELL` m. */
export const CLOUD_CELL = 620;

let installed = false;

/** Remplace les morceaux « fog_* » de three (une seule fois, avant la compilation des shaders). */
export function installHaze(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying float vFogH;
  varying vec2 vRbW;
#endif`;
  // Hauteur relative du point : rotation inverse de la vue (transposée) appliquée à mvPosition.
  C.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vec3 rbRel = mvPosition.xyz * mat3( viewMatrix );
  vFogH = rbRel.y;
  vRbW = cameraPosition.xz + rbRel.xz;
#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying float vFogH;
  varying vec2 vRbW;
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
  installClouds(C);
}

/** Ombres de nuages : la lumière directe (soleil) est atténuée sous les taches de bruit. */
function installClouds(C: Record<string, string>): void {
  // Uniforme ajouté aux matériaux éclairés de three (copié à la création de chaque programme).
  const L = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, THREE.IUniform> }>;
  for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon']) if (L[k]) L[k].uniforms.rbCloud = { value: CLOUD };
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform vec3 rbCloud;
  // Hachage sans sinus (exact sur les entiers, même sur le GPU de l'iPad).
  float rbHash( vec2 p ) {
    vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
    p3 += dot( p3, p3.yzx + 33.33 );
    return fract( ( p3.x + p3.y ) * p3.z );
  }
  float rbNoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( rbHash( i ), rbHash( i + vec2( 1.0, 0.0 ) ), f.x ),
                mix( rbHash( i + vec2( 0.0, 1.0 ) ), rbHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
#endif`;
  C.lights_fragment_end += `
#ifdef USE_FOG
  if ( rbCloud.z > 0.0 ) {
    vec2 rbP = ( vRbW + rbCloud.xy ) * ${(1 / CLOUD_CELL).toFixed(6)};
    float rbN = rbNoise( rbP ) * 0.68 + rbNoise( rbP * 2.37 + 17.3 ) * 0.32;
    float rbC = rbCloud.z * smoothstep( 0.5, 0.66, rbN );
    // Sous le nuage : plus de soleil direct, et le ciel lui-même éclaire un peu moins.
    reflectedLight.directDiffuse *= 1.0 - rbC;
    reflectedLight.directSpecular *= 1.0 - rbC;
    reflectedLight.indirectDiffuse *= 1.0 - 0.3 * rbC;
    reflectedLight.indirectSpecular *= 1.0 - 0.3 * rbC;
  }
#endif`;
}

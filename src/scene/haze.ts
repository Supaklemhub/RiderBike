// RiderBike — brume (perspective atmosphérique, 0.7.4), sans passe de post-traitement : elle
// remplace le brouillard linéaire de three dans les morceaux de shader communs (« fog_* »).
// - Brume exponentielle : `fogNear` devient la distance caractéristique (≈ 63 % de la brume
//   maximale), plafonnée à HAZE.max ; plus dense sous la caméra (vallées), plus claire au-dessus
//   (sommets), selon la hauteur relative du point.
// - Fondu complet à la limite de vue (`fogFar`) : le bout du monde reste caché.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { NOISE_CELLS, noiseTexture } from './noisetex';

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
  const sm = (e0: number, e1: number, x: number) => {
    const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return u * u * (3 - 2 * u);
  };
  const up = sm(40, 420, relHeight);
  const lo = far * (HAZE.cut + (0.86 - HAZE.cut) * up);
  const hi = far * (1 + 0.12 * up);
  const t = Math.min(1, Math.max(0, (depth - lo) / (hi - lo)));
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
/** Brume au sol (0.13.10) : `x` force (0–1, aube), `y` dérive lente des nappes. Objet partagé. */
export const MIST = { x: 0, y: 0 };
/** Couleurs du dôme du ciel (0.13.17), espace linéaire : zénith (`w` = part du dôme visible, 0 à 1)
 *  et horizon. Le relief que la brume efface au loin en prend la couleur dans sa direction (avant :
 *  silhouettes bleu pâle, plus claires que le ciel derrière elles). Objets partagés. */
export const SKY_ZEN = { x: 0, y: 0, z: 0, w: 0 };
export const SKY_HOR = { x: 0, y: 0, z: 0 };
/** Taille des nuages : une maille de bruit tous les `CLOUD_CELL` m. */
export const CLOUD_CELL = 620;

let installed = false;

/** Remplace les morceaux « fog_* » de three (une seule fois, avant la compilation des shaders). */
export function installHaze(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  // 0.22.7 : filtrage des ombres (PCF de three r187) : mêmes 5 points du disque de Vogel, tournés par
  // une seule rotation (un sinus, un cosinus) au lieu de 5 sinus, 5 cosinus et 5 racines par pixel.
  {
    const sp = C.shadowmap_pars_fragment;
    const tap = (k: number) => `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${k}, 5, phi ) * radius, shadowCoord.z ) )`;
    const old = [0, 1, 2, 3, 4].map(tap).join(' +\n\t\t\t\t\t');
    const at = sp.indexOf('vogelDiskSample( 0, 5, phi )');
    if (at > 0 && sp.indexOf(old) > 0) {
      const V = ['0.316228, 0.0', '-0.403874, 0.369981', '0.061819, -0.704399', '0.509056, 0.663974', '-0.934181, -0.165244'];
      const fresh = V.map((v) => `texture( shadowMap, vec3( shadowCoord.xy + rbRot * vec2( ${v} ) * radius, shadowCoord.z ) )`).join(' +\n');
      // 0.22.36 : ombres fondues sur le dernier 1/10 de la zone (elles s'arrêtaient net) ; rien
      // n'est lu au-delà (5 lectures épargnées au bord).
      const pcfEnd = sp.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
      const head = sp.slice(0, pcfEnd)
        .replace('if ( frustumTest ) {', 'vec2 rbE = abs( shadowCoord.xy * 2.0 - 1.0 );\n\t\t\tfloat rbEdge = 1.0 - smoothstep( 0.84, 0.98, max( rbE.x, rbE.y ) );\n\t\t\tif ( frustumTest && rbEdge > 0.0 ) {')
        .replace('return mix( 1.0, shadow, shadowIntensity );', 'return mix( 1.0, shadow, shadowIntensity * rbEdge );');
      const sp2 = head + sp.slice(pcfEnd);
      C.shadowmap_pars_fragment = sp2.replace(old, fresh).replace(
        'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;',
        'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;\n\t\t\t\tfloat rbC = cos( phi ), rbS = sin( phi );\n\t\t\t\tmat2 rbRot = mat2( rbC, rbS, -rbS, rbC );',
      );
    }
  }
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
  uniform vec2 rbMist;
  uniform vec4 rbSkyZ;
  uniform vec3 rbSkyH;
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
    // Sommets (0.13.10) : ce qui dépasse nettement la caméra garde sa silhouette un peu plus
    // loin (le terrain est construit jusqu'à 1,15 × la vue + 300 m), et la brume y tire sur le bleu.
    float hzUp = smoothstep( 40.0, 420.0, vFogH );
    float hzC = smoothstep( fogFar * mix( ${f(HAZE.cut)}, 0.86, hzUp ), fogFar * mix( 1.0, 1.12, hzUp ), vFogDepth );
    float fogFactor = 1.0 - ( 1.0 - hzA ) * ( 1.0 - hzC );
    vec3 rbFogC = mix( fogColor, fogColor * vec3( 0.8, 0.9, 1.05 ), hzUp * ( 1.0 - hzC ) * 0.85 );
    // Au bout de la vue : couleur du dôme du ciel dans cette direction (même dégradé que skyDome).
    if ( rbSkyZ.w > 0.0 ) {
      float rbHd = length( vRbW - cameraPosition.xz );
      float rbEl = clamp( vFogH / max( 1.0, length( vec2( rbHd, vFogH ) ) ), 0.0, 1.0 );
      // 0.22.48 : au couchant et à l'aube (horizon chaud), le dôme passe plus vite au mauve ; avec 0,45 les
      // sommets lointains devenaient des aplats orange vif devant un ciel mauve (Tourmalet, soir).
      float rbWarm = clamp( ( rbSkyH.r - rbSkyH.b ) * 2.0, 0.0, 1.0 );
      vec3 rbSk = mix( rbSkyH, rbSkyZ.xyz, pow( rbEl, 0.38 ) * mix( 0.45, 0.85, rbWarm ) );
      // Voile de poussière : le rose lointain tire vers un gris-mauve plutôt que vers le rouge.
      rbSk = mix( rbSk, dot( rbSk, vec3( 0.3, 0.59, 0.11 ) ) * vec3( 1.1, 0.98, 1.12 ), 0.35 * rbWarm );
      rbFogC = mix( rbFogC, rbSk, hzC * rbSkyZ.w );
    } else {
      // 0.22.39 : sans ciel calculé (qualité basse : fond photo), la coupure blanche détachait les
      // collines lointaines en aplat pâle ; bleu de lointain (perspective aérienne).
      rbFogC = mix( rbFogC, fogColor * vec3( 0.66, 0.76, 0.9 ), hzC * 0.8 );
    }
    // Brume au ras du sol (aube surtout) : sous la caméra, au-delà de 15 m, en nappes, plus
    // épaisse dans les creux (vFogH très négatif) ; claire, un peu plus blanche que le brouillard.
    if ( rbMist.x > 0.0 ) {
      float rbM = rbMist.x * smoothstep( 15.0, 180.0, vFogDepth ) * ( 1.0 - smoothstep( -1.5, 9.0, vFogH ) );
      rbM *= 0.55 + 0.45 * rbNoise( vRbW * 0.011 + rbMist.y );
      rbM = min( 0.8, rbM * ( 1.0 + 0.6 * ( 1.0 - smoothstep( -30.0, -4.0, vFogH ) ) ) );
      fogFactor = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - rbM );
      rbFogC = mix( rbFogC, min( vec3( 1.0 ), fogColor * 1.08 + 0.04 ), rbM );
    }
  #endif
  #ifdef FOG_EXP2
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #else
  #ifndef FOG_EXP2
    // 0.22.49 : les sommets lointains gardent 14 % de leur éclairage : ravines et versants restent lisibles
    // au lieu d'un aplat bleu uni (Alpe d'Huez).
    fogFactor = min( fogFactor, 1.0 - 0.14 * hzUp );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, rbFogC, fogFactor );
  #endif
#endif`;
  installClouds(C);
}

/** Ombres de nuages : la lumière directe (soleil) est atténuée sous les taches de bruit. */
function installClouds(C: Record<string, string>): void {
  // Uniforme ajouté aux matériaux éclairés de three (copié à la création de chaque programme).
  const L = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, THREE.IUniform> }>;
  for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon']) if (L[k]) {
    L[k].uniforms.rbCloud = { value: CLOUD };
    // 0.22.37 : bruit lu dans une texture (même lecture que la couche de nuages, clouds.ts).
    L[k].uniforms.rbNz = { value: noiseTexture() };
  }
  for (const k of ['basic', 'lambert', 'phong', 'standard', 'physical', 'toon']) if (L[k]) {
    L[k].uniforms.rbMist = { value: MIST };
    L[k].uniforms.rbSkyZ = { value: SKY_ZEN };
    L[k].uniforms.rbSkyH = { value: SKY_HOR };
  }
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform vec3 rbCloud;
  uniform sampler2D rbNz;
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
    float rbN = texture2D( rbNz, rbP * ${(1 / NOISE_CELLS).toFixed(6)} ).r * 0.68 + texture2D( rbNz, ( rbP * 2.37 + 17.3 ) * ${(1 / NOISE_CELLS).toFixed(6)} ).g * 0.32;
    float rbC = rbCloud.z * smoothstep( 0.5, 0.66, rbN );
    // Sous le nuage : plus de soleil direct, et le ciel lui-même éclaire un peu moins.
    reflectedLight.directDiffuse *= 1.0 - rbC;
    reflectedLight.directSpecular *= 1.0 - rbC;
    reflectedLight.indirectDiffuse *= 1.0 - 0.3 * rbC;
    reflectedLight.indirectSpecular *= 1.0 - 0.3 * rbC;
  }
#endif`;
}

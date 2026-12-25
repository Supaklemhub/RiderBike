// RiderBike — neige sur les objets (0.13.27) : sapins, toits, au-dessus de la limite de la neige de
// la saison (hauteur affichée, partagée avec le sol). Ajoutée au shader existant d'un matériau.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

/** Limite de la neige (m, hauteur affichée) ; 1e9 = pas de neige. Partagée avec le sol. */
export const SNOW_Y = { value: 1e9 };

/**
 * Couvre de neige les faces tournées vers le ciel au-dessus de `SNOW_Y` (bord irrégulier).
 * `cover` : part maximale (cartes d'aiguilles : moins que sur un toit). `clumps` (0.22.35) : neige
 * par paquets de 20–25 cm (0 = partout ; 0,4 sur les sapins, qui sortaient blancs). Le `onBeforeCompile`
 * déjà posé est gardé ; la clé du programme est complétée.
 */
export function addSnow(mat: THREE.Material, cover = 0.9, minUp = 0.25, clumps = 0): void {
  const prev = mat.onBeforeCompile.bind(mat);
  const key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.uniforms.uSnowY = SNOW_Y;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnP;\nvarying float vSnUp;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 snW = vec4(transformed, 1.0);
          vec3 snN = objectNormal;
          #ifdef USE_INSTANCING
            snW = instanceMatrix * snW;
            snN = mat3(instanceMatrix) * snN;
          #endif
          vSnP = (modelMatrix * snW).xyz;
          vSnUp = normalize(mat3(modelMatrix) * snN).y;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnowY;
        varying vec3 vSnP;
        varying float vSnUp;
        float snH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float snN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(snH(i), snH(i + vec2(1, 0)), f.x), mix(snH(i + vec2(0, 1)), snH(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
        if (uSnowY < 1e8) {
          float snL = smoothstep(uSnowY - 30.0, uSnowY + 20.0, vSnP.y + (snN(vSnP.xz * 0.02) - 0.5) * 70.0);
          float snU = smoothstep(${minUp.toFixed(2)}, ${(minUp + 0.35).toFixed(2)}, gl_FrontFacing ? vSnUp : -vSnUp);
          float snP = 0.75 + 0.25 * snN(vSnP.xz * 3.1 + vSnP.y);
          float sn = snL * snU * smoothstep(0.25, 0.55, snN(vSnP.xz * 1.3 + vSnP.y * 0.7) + 0.35) * ${cover.toFixed(2)};
          ${clumps > 0 ? `sn *= smoothstep(${(0.5 - clumps * 0.25).toFixed(2)}, ${(0.72 - clumps * 0.25).toFixed(2)}, snN(vSnP.xz * 4.5 + vSnP.y * 3.7) * 0.7 + snN(vSnP.xz * 11.0 - vSnP.y * 9.0) * 0.3);` : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.58, 0.62) * snP, sn);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `${key()}-snow1-${clumps}`;
}

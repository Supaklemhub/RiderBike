// RiderBike — couche de nuages (0.13.9) : cumulus dessinés sur un plafond à `CLOUD_ALT` m au-dessus
// de la caméra, avec le même bruit que leurs ombres au sol (haze.ts : `CLOUD_CELL`, décalage `CLOUD`),
// donc un nuage passe au-dessus de l'ombre qu'il fait. Éclairage : ombre propre (densité vers le
// soleil), liseré argenté à contre-jour, ventre gris ; fondu vers l'horizon.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';
import { CLOUD, CLOUD_CELL } from './haze';
import { NOISE_CELLS, noiseTexture } from './noisetex';

export const CLOUD_ALT = 1500;

export function cloudLayer(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCloud: { value: CLOUD },
      uCam: { value: new THREE.Vector3() },
      uSun: { value: new THREE.Vector3(0, 0.5, 1) },
      uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
      uZen: { value: new THREE.Color(0x5a7fb5) },
      uHor: { value: new THREE.Color(0xc9d6e2) },
      uCover: { value: 0.6 },
      uLight: { value: 1 },
      uNz: { value: noiseTexture() },
    },
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `uniform vec3 uCloud; uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uSunCol;
      uniform vec3 uZen; uniform vec3 uHor; uniform float uCover; uniform float uLight;
      varying vec3 vDir;
      // 0.22.37 : bruit lu dans la texture partagée (noisetex.ts), comme les ombres (haze.ts).
      uniform sampler2D uNz;
      // Dérivées données (textureGrad) : dens() est lue après un discard et dans des conditions.
      vec2 gX, gY;
      vec4 nz(vec2 p, float s) { return textureGrad(uNz, p * ${(1 / NOISE_CELLS).toFixed(6)}, gX * s, gY * s); }
      // Même forme que les ombres (haze.ts), plus du détail fin pour les bords cotonneux.
      float dens(vec2 w, float detail) {
        vec2 p = (w + uCloud.xy) * ${(1 / CLOUD_CELL).toFixed(6)};
        float n = nz(p, 1.0).r * 0.68 + nz(p * 2.37 + 17.3, 2.37).g * 0.32;
        float d = detail > 0.0 ? nz(p * 6.1 + 3.7, 6.1).b * 0.6 + nz(p * 13.7 - 9.1, 13.7).a * 0.4 : 0.5;
        n += (d - 0.5) * 0.2 * detail;
        float lo = mix(0.62, 0.48, uCover);
        return smoothstep(lo, lo + 0.17, n);
      }
      void main() {
        vec3 d = normalize(vDir);
        if (d.y < 0.015) discard;
        float t = ${CLOUD_ALT.toFixed(1)} / d.y;
        vec2 w = uCam.xz + d.xz * t;
        // Quart de la dérivée : niveau de mipmap baissé de 2 (au loin, la moyenne du bruit passait
        // sous le seuil des nuages).
        gX = dFdx(w) * ${(0.25 / CLOUD_CELL / NOISE_CELLS).toExponential(6)};
        gY = dFdy(w) * ${(0.25 / CLOUD_CELL / NOISE_CELLS).toExponential(6)};
        float far = smoothstep(4000.0, 26000.0, t);
        float a = dens(w, 1.0 - far);
        if (a < 0.003) discard;
        vec3 s = normalize(uSun);
        // Ombre propre : épaisseur rencontrée en allant vers le soleil.
        vec2 ts = normalize(s.xz + 1e-4) * 140.0;
        float occ = dens(w + ts, 0.5) * 0.55 + dens(w + ts * 2.6, 0.0) * 0.45;
        float sd = max(dot(d, s), 0.0);
        float lit = mix(1.0, 0.42, occ) ;
        // Bord fin du nuage traversé par le soleil : liseré clair.
        float silver = pow(sd, 6.0) * (1.0 - a) * 1.6;
        // Blanc au soleil (à peine teinté par lui), gris bleuté à l'ombre et au ventre.
        vec3 shade = mix(vec3(0.58, 0.63, 0.72), uZen, 0.25);
        vec3 sunW = mix(vec3(1.0), uSunCol, 0.35) * uLight;
        vec3 col = mix(shade, sunW, lit * (0.75 + 0.25 * (1.0 - a))) + sunW * silver * 0.5;
        // Loin : brume de l'horizon, nuages aplatis.
        col = mix(col, uHor * 1.02, far * 0.75);
        float alpha = a * (1.0 - far * 0.55) * smoothstep(0.015, 0.09, d.y);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.5), mat);
  m.frustumCulled = false;
  m.renderOrder = -9;
  m.name = 'nuages';
  return m;
}

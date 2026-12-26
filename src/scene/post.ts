// RiderBike — effets d'image de la qualité Ultra (ordinateur seulement, 0.23.1) : ombres de contact
// d'après la profondeur (pied des arbres, des murs, du cycliste) et halo des zones très lumineuses.
// La scène est dessinée dans une image intermédiaire (MSAA ×4) exactement comme à l'écran
// (étalonnage et sRGB par matériau, brume après : drapeau `isXRRenderTarget` de three), sinon la
// brume, appliquée après la conversion, changeait de teinte.
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as THREE from 'three';

const VERT = `varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

/** Occlusion ambiante d'écran, à demi-résolution. */
const AO = `uniform sampler2D tDepth;
uniform mat4 uProj;
uniform mat4 uProjInv;
varying vec2 vUv;
uniform vec2 uDepthSize;
// Profondeur lue au centre d'un texel exact (entre deux, les normales faisaient des traînées).
vec3 viewAt( vec2 uv ) {
  // Le quart de texel retiré évite de tomber pile sur une limite (lignes sombres en travers).
  uv = ( floor( uv * uDepthSize - 0.25 ) + 0.5 ) / uDepthSize;
  vec4 p = uProjInv * vec4( vec3( uv, texture2D( tDepth, uv ).x ) * 2.0 - 1.0, 1.0 );
  return p.xyz / p.w;
}
void main() {
  float d = texture2D( tDepth, vUv ).x;
  vec3 P = viewAt( vUv );
  // Normale : de chaque côté, le voisin le plus proche en profondeur (bords francs).
  vec2 tx = vec2( 1.0 / uDepthSize.x, 0.0 ), ty = vec2( 0.0, 1.0 / uDepthSize.y );
  vec3 r = viewAt( vUv + tx ) - P, l = P - viewAt( vUv - tx );
  vec3 u = viewAt( vUv + ty ) - P, b = P - viewAt( vUv - ty );
  vec3 N = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
  float far = 1.0 - smoothstep( 45.0, 80.0, -P.z );
  if ( d >= 1.0 || far <= 0.0 ) { gl_FragColor = vec4( 1.0 ); return; }
  const float R = 1.1; // rayon (m)
  float rUv = min( 0.09, R * uProj[1][1] / ( -P.z ) * 0.5 );
  float aspect = uProj[1][1] / uProj[0][0];
  float rot = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
  float occ = 0.0;
  for ( int i = 0; i < 12; i++ ) {
    float k = ( float( i ) + 0.5 ) / 12.0;
    float a = rot + float( i ) * 2.3999632;
    vec3 v = viewAt( vUv + vec2( cos( a ) / aspect, sin( a ) ) * rUv * sqrt( k ) ) - P;
    float l2 = dot( v, v );
    occ += max( 0.0, dot( N, v ) - 0.04 - 0.004 * -P.z ) / ( l2 + 0.15 ) * ( 1.0 - smoothstep( R, R * 2.0, sqrt( l2 ) ) );
  }
  float ao = clamp( 1.0 - occ * 0.24, 0.35, 1.0 );
  gl_FragColor = vec4( vec3( mix( 1.0, ao, far ) ), 1.0 );
}`;

/** Zones très lumineuses (ciel près du soleil, reflets, lampes), au quart de la résolution. */
const BRIGHT = `uniform sampler2D tColor;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = vec3( 0.0 );
  for ( int x = 0; x < 2; x++ ) for ( int y = 0; y < 2; y++ )
    c += texture2D( tColor, vUv + ( vec2( x, y ) * 2.0 - 1.0 ) * uTexel ).rgb;
  c *= 0.25;
  float l = max( c.r, max( c.g, c.b ) );
  gl_FragColor = vec4( c * max( 0.0, l - uThreshold ) / max( l, 1e-4 ), 1.0 );
}`;

const BLUR = `uniform sampler2D tColor;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec3 c = texture2D( tColor, vUv ).rgb * 0.227;
  c += ( texture2D( tColor, vUv + uStep * 1.385 ).rgb + texture2D( tColor, vUv - uStep * 1.385 ).rgb ) * 0.316;
  c += ( texture2D( tColor, vUv + uStep * 3.231 ).rgb + texture2D( tColor, vUv - uStep * 3.231 ).rgb ) * 0.070;
  gl_FragColor = vec4( c, 1.0 );
}`;

/** Ciel autour du soleil (là où rien n'est dessiné devant), source des rayons. */
const SKY = `uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uSun;
uniform float uAspect;
varying vec2 vUv;
void main() {
  float sky = step( 0.999999, texture2D( tDepth, vUv ).x );
  vec3 c = texture2D( tColor, vUv ).rgb;
  float near = 1.0 - smoothstep( 0.05, 0.55, length( ( vUv - uSun ) * vec2( uAspect, 1.0 ) ) );
  gl_FragColor = vec4( c * sky * near * near * smoothstep( 0.45, 0.95, dot( c, vec3( 0.3, 0.59, 0.11 ) ) ), 1.0 );
}`;

/** Flou depuis le soleil : les arbres et les toits découpent des rayons. */
const RAYS = `uniform sampler2D tColor;
uniform vec2 uSun;
varying vec2 vUv;
void main() {
  vec2 step = ( uSun - vUv ) / 32.0;
  // Départ décalé d'un pixel à l'autre : pas de marches visibles entre les échantillons.
  vec2 uv = vUv + step * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  vec3 c = vec3( 0.0 );
  float w = 1.0;
  for ( int i = 0; i < 32; i++ ) {
    c += texture2D( tColor, uv ).rgb * w;
    uv += step;
    w *= 0.95;
  }
  gl_FragColor = vec4( c / 16.0, 1.0 );
}`;

const COMPOSE = `uniform sampler2D tRays;
uniform float uRays;
uniform sampler2D tColor;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform vec2 uTexel;
uniform float uBloom;
varying vec2 vUv;
void main() {
  vec3 c = texture2D( tColor, vUv ).rgb;
  // Moyenne de 4 × 4 valeurs : efface le bruit de l'occlusion.
  float ao = 0.0;
  for ( int x = -1; x < 2; x++ ) for ( int y = -1; y < 2; y++ )
    ao += texture2D( tAo, vUv + vec2( x, y ) * uTexel * 1.5 ).r;
  // Valeurs d'écran (gamma) : occlusion adoucie de même.
  c *= pow( ao / 9.0, 0.6 );
  vec3 b = texture2D( tBloom, vUv ).rgb * uBloom;
  if ( uRays > 0.0 ) b += texture2D( tRays, vUv ).rgb * uRays;
  gl_FragColor = vec4( c + min( b, vec3( 1.0 ) ) * ( 1.0 - c ), 1.0 );
}`;

export class UltraPost {
  /** Image de la scène (compiler les shaders avec cette cible : ils diffèrent de ceux de l'écran). */
  readonly target: THREE.WebGLRenderTarget;
  private readonly ao: THREE.WebGLRenderTarget;
  private readonly bloomA: THREE.WebGLRenderTarget;
  private readonly bloomB: THREE.WebGLRenderTarget;
  private readonly quad: THREE.Mesh;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly size = new THREE.Vector2();
  private readonly aoMat: THREE.ShaderMaterial;
  private readonly brightMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly composeMat: THREE.ShaderMaterial;
  private readonly sky: THREE.WebGLRenderTarget;
  private readonly rays: THREE.WebGLRenderTarget;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly raysMat: THREE.ShaderMaterial;
  private readonly sunPos = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const half = { depthBuffer: false } as const;
    this.target = new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8' });
    (this.target as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
    this.target.depthTexture = new THREE.DepthTexture(4, 4);
    this.ao = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false });
    this.bloomA = new THREE.WebGLRenderTarget(1, 1, half);
    this.bloomB = new THREE.WebGLRenderTarget(1, 1, half);
    const mat = (frag: string, uniforms: Record<string, { value: unknown }>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.sky = new THREE.WebGLRenderTarget(1, 1, half);
    this.rays = new THREE.WebGLRenderTarget(1, 1, half);
    const sun = { value: new THREE.Vector2() };
    this.skyMat = mat(SKY, { tColor: { value: this.target.texture }, tDepth: { value: this.target.depthTexture }, uSun: sun, uAspect: { value: 1 } });
    this.raysMat = mat(RAYS, { tColor: { value: this.sky.texture }, uSun: sun });
    this.aoMat = mat(AO, { tDepth: { value: this.target.depthTexture }, uDepthSize: { value: new THREE.Vector2(1, 1) }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() } });
    this.brightMat = mat(BRIGHT, { tColor: { value: this.target.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.86 } });
    this.blurMat = mat(BLUR, { tColor: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.composeMat = mat(COMPOSE, { tColor: { value: this.target.texture }, tAo: { value: this.ao.texture }, tBloom: { value: this.bloomA.texture }, uTexel: { value: new THREE.Vector2() }, uBloom: { value: 0.6 }, tRays: { value: this.rays.texture }, uRays: { value: 0 } });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g, this.composeMat);
    this.quad.frustumCulled = false;
  }

  private pass(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.cam);
  }

  /** `sun` : direction du soleil (monde) ; `power` 0 sans rayons (pluie, nuit). */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun?: THREE.Vector3, power = 0): void {
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const w = this.size.x;
    const h = this.size.y;
    if (this.target.width !== w || this.target.height !== h) {
      this.target.setSize(w, h);
      (this.aoMat.uniforms.uDepthSize!.value as THREE.Vector2).set(w, h);
      this.ao.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
      this.bloomA.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
      this.bloomB.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
      this.sky.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
      this.rays.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
      this.skyMat.uniforms.uAspect!.value = w / h;
      (this.brightMat.uniforms.uTexel!.value as THREE.Vector2).set(1 / w, 1 / h);
      (this.composeMat.uniforms.uTexel!.value as THREE.Vector2).set(1 / this.ao.width, 1 / this.ao.height);
    }
    // Compteurs d'appels et de triangles (Journal) : toute l'image, pas seulement la dernière passe.
    r.info.autoReset = false;
    r.info.reset();
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    (this.aoMat.uniforms.uProj!.value as THREE.Matrix4).copy(camera.projectionMatrix);
    (this.aoMat.uniforms.uProjInv!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    this.pass(this.aoMat, this.ao);
    this.pass(this.brightMat, this.bloomA);
    const step = this.blurMat.uniforms.uStep!.value as THREE.Vector2;
    for (const k of [1, 2]) {
      this.blurMat.uniforms.tColor!.value = this.bloomA.texture;
      step.set(k / this.bloomA.width, 0);
      this.pass(this.blurMat, this.bloomB);
      this.blurMat.uniforms.tColor!.value = this.bloomB.texture;
      step.set(0, k / this.bloomA.height);
      this.pass(this.blurMat, this.bloomA);
    }
    // Rayons : seulement si le soleil est devant et pas trop loin du cadre.
    let k = 0;
    if (sun && power > 0.01) {
      const v = this.sunPos.copy(sun).multiplyScalar(1000).add(camera.position).applyMatrix4(camera.matrixWorldInverse);
      if (v.z < 0) {
        v.applyMatrix4(camera.projectionMatrix);
        k = power * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(v.x), Math.abs(v.y)), 1.1, 1.9));
        (this.skyMat.uniforms.uSun!.value as THREE.Vector2).set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
      }
    }
    if (k > 0.01) {
      this.pass(this.skyMat, this.sky);
      this.pass(this.raysMat, this.rays);
    }
    this.composeMat.uniforms.uRays!.value = k > 0.01 ? 0.55 * k : 0;
    this.pass(this.composeMat, null);
  }

  dispose(): void {
    this.renderer.info.autoReset = true;
    for (const t of [this.target, this.ao, this.bloomA, this.bloomB, this.sky, this.rays]) t.dispose();
    this.target.depthTexture?.dispose();
    for (const m of [this.aoMat, this.brightMat, this.blurMat, this.composeMat, this.skyMat, this.raysMat]) m.dispose();
    this.quad.geometry.dispose();
  }
}

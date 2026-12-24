import * as THREE from 'three';
import { CLOUD, MIST } from './haze';

/**
 * Arbres lointains en images (0.18.8, « imposteurs ») : chaque essence est photographiée une fois
 * sous `FRAMES` angles (caméra orthographique, légèrement en plongée) dans une planche ; au loin,
 * chaque arbre est un rectangle tourné vers la caméra qui montre la vue la plus proche de l'angle
 * réel. Deux triangles par arbre au lieu d'une silhouette de 100 à 200 triangles, et l'image vient
 * du vrai arbre détaillé (feuilles, branches, teinte de la saison).
 */
export const FRAMES = 8;

export interface ImpostorSource {
  solid?: THREE.BufferGeometry;
  leaves?: THREE.BufferGeometry;
  needles?: THREE.BufferGeometry;
}

export interface ImpostorAtlas {
  texture: THREE.Texture;
  /** Par essence : demi-largeur et hauteur du cadre (m), pour la taille du rectangle. */
  dims: THREE.Vector2[];
  /** Colonnes et rangées de la planche. */
  grid: THREE.Vector2;
  /** Repeint la planche (changement de saison) avec les mêmes cadres. */
  rebake: () => void;
  /** Soumet les programmes de la peinture (sans rendu). */
  warm: () => void;
  dispose: () => void;
}

/** Cadre de chaque essence : rayon horizontal max et hauteur max de ses géométries. */
function frameOf(src: ImpostorSource): THREE.Vector2 {
  let r = 0.5;
  let h = 1;
  for (const g of [src.solid, src.leaves, src.needles]) {
    if (!g) continue;
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
      h = Math.max(h, p.getY(i));
    }
  }
  return new THREE.Vector2(r * 1.04, h * 1.03);
}

export function bakeImpostors(
  renderer: THREE.WebGLRenderer,
  sources: ImpostorSource[],
  mats: { solid: THREE.Material; leaves: THREE.Material; needles: THREE.Material },
  frameW = 128,
  defer = false,
): ImpostorAtlas {
  const frameH = frameW * 2;
  const n = sources.length * FRAMES;
  const cols = Math.max(1, Math.floor(2048 / frameW));
  const rows = Math.ceil(n / cols);
  const rt = new THREE.WebGLRenderTarget(cols * frameW, rows * frameH, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
  rt.texture.anisotropy = 4;
  const dims = sources.map(frameOf);
  const scene = new THREE.Scene();
  // Brouillard sans effet : les morceaux de shader des ombres de nuages ont besoin de USE_FOG.
  scene.fog = new THREE.Fog(0x000000, 1e6, 2e6);
  scene.add(new THREE.AmbientLight(0xffffff, 0.95));
  const sun = new THREE.DirectionalLight(0xffffff, 0.55);
  scene.add(sun, sun.target);
  const holders = sources.map((s) => {
    const g = new THREE.Group();
    if (s.solid) g.add(new THREE.Mesh(s.solid, mats.solid));
    if (s.leaves) g.add(new THREE.Mesh(s.leaves, mats.leaves));
    if (s.needles) g.add(new THREE.Mesh(s.needles, mats.needles));
    g.visible = false;
    scene.add(g);
    return g;
  });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, 0, 0.1, 200);
  const bake = () => {
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevShadow = renderer.shadowMap.enabled;
    const cloud = CLOUD.z;
    const mist = MIST.x;
    CLOUD.z = 0;
    MIST.x = 0;
    renderer.shadowMap.enabled = false;
    // Fond de la couleur moyenne d'un feuillage, transparent : les bords filtrés ne virent pas au noir.
    renderer.setClearColor(0x3c4a2c, 0);
    rt.scissorTest = false;
    rt.viewport.set(0, 0, rt.width, rt.height);
    renderer.setRenderTarget(rt);
    renderer.clear(true, true, true);
    // Cadres par le viewport de la cible (le viewport de l'écran n'est pas touché).
    rt.scissorTest = true;
    sources.forEach((_, k) => {
      holders.forEach((h, j) => (h.visible = j === k));
      const d = dims[k];
      cam.left = -d.x;
      cam.right = d.x;
      cam.top = d.y * 0.5;
      cam.bottom = -d.y * 0.5;
      cam.updateProjectionMatrix();
      for (let f = 0; f < FRAMES; f++) {
        const a = (f / FRAMES) * Math.PI * 2;
        const dist = 60;
        // Légère plongée (8°) : on voit les arbres un peu d'en haut depuis la route.
        cam.position.set(Math.sin(a) * dist, d.y * 0.5 + Math.tan(0.14) * dist, Math.cos(a) * dist);
        cam.lookAt(0, d.y * 0.5, 0);
        sun.position.set(Math.sin(a + 0.6) * 30, 40, Math.cos(a + 0.6) * 30);
        const idx = k * FRAMES + f;
        const x = (idx % cols) * frameW;
        const y = Math.floor(idx / cols) * frameH;
        rt.viewport.set(x, y, frameW, frameH);
        rt.scissor.set(x, y, frameW, frameH);
        renderer.setRenderTarget(rt);
        renderer.render(scene, cam);
      }
    });
    holders.forEach((h) => (h.visible = false));
    rt.scissorTest = false;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.shadowMap.enabled = prevShadow;
    CLOUD.z = cloud;
    MIST.x = mist;
  };
  // 0.22.13 : `defer` = la planche sera peinte par `rebake` (le monde l'appelle dans `setSeason`
  // à la fin du chargement : elle était peinte deux fois).
  if (!defer) bake();
  // 0.22.19 : programmes de la planche soumis tout de suite (même cible, ombres coupées), sans
  // rendu : la peinture à la fin du chargement ne les compile plus au point d'attente.
  const warm = () => {
    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;
    renderer.setRenderTarget(rt);
    try {
      renderer.compile(scene, cam);
    } catch {
      /* sans gravité : compilé au premier rendu */
    }
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.enabled = prevShadow;
  };
  return {
    texture: rt.texture,
    dims,
    grid: new THREE.Vector2(cols, rows),
    rebake: bake,
    warm,
    dispose: () => rt.dispose(),
  };
}

/** Rectangle unité : x de −1 à 1, y de 0 à 1 ; normale vers le haut (éclairé comme un sol). */
export function impostorGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * Matériau des imposteurs. Attribut d'instance `aImp` = numéro d'essence dans la planche.
 * `near` : instances plus proches repliées (les arbres détaillés y sont) ; `fade` : teinte de la
 * canopée au loin (comme les anciennes silhouettes).
 */
export function impostorMaterial(atlas: ImpostorAtlas, near: { value: number } | null, key: string): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: atlas.texture, alphaTest: 0.5 });
  const nk = atlas.dims.length;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uImpDim = { value: atlas.dims };
    sh.uniforms.uImpGrid = { value: atlas.grid };
    if (near) sh.uniforms.uLodNear = near;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aImp;
        uniform vec2 uImpDim[${nk}];
        uniform vec2 uImpGrid;
        ${near ? 'uniform float uLodNear;' : ''}
        vec3 rbImpW;
        vec2 rbImpUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float sx = length(instanceMatrix[0].xyz);
          float sy = length(instanceMatrix[1].xyz);
          int ik = int(aImp + 0.5);
          vec2 dim = uImpDim[ik];
          vec3 tc = cameraPosition - ip;
          tc.y = 0.0;
          vec3 fw = normalize(tc + vec3(1e-4, 0.0, 0.0));
          vec3 rt = vec3(fw.z, 0.0, -fw.x);
          rbImpW = ip + rt * position.x * dim.x * sx + vec3(0.0, position.y * dim.y * sy, 0.0);
          // Vue la plus proche : angle de la caméra dans le repère de l'arbre.
          vec3 c2 = instanceMatrix[2].xyz;
          float rel = atan(fw.x, fw.z) - atan(c2.x, c2.z);
          float fr = mod(floor(rel / ${((2 * Math.PI) / FRAMES).toFixed(6)} + 0.5), ${FRAMES}.0);
          float idx = float(ik) * ${FRAMES}.0 + fr;
          vec2 cell = vec2(mod(idx, uImpGrid.x), floor(idx / uImpGrid.x));
          rbImpUv = (cell + uv) / uImpGrid;
        }`,
      )
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(rbImpW, 1.0);')
      .replace(
        '#include <project_vertex>',
        `#ifdef USE_MAP
        vMapUv = rbImpUv;
        #endif
        vec4 mvPosition = viewMatrix * vec4(rbImpW, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        ${near ? 'if (distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition) < uLodNear) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);' : ''}`,
      );
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `// Bords nets à toutes les distances (les mipmaps adoucissent l'alpha) ; teinte de la
      // canopée au loin, comme les forêts lointaines.
      // Éclairé comme un sol (normale vers le haut) : un peu plus sombre que les vrais arbres de côté.
      diffuseColor.rgb *= 1.3;
      diffuseColor.a = clamp((diffuseColor.a - 0.42) / max(fwidth(diffuseColor.a), 1e-3) + 0.5, 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.068, 0.038), smoothstep(220.0, 750.0, length(vViewPosition)) * 0.6);
      #include <alphatest_fragment>`,
    );
  };
  mat.customProgramCacheKey = () => `impostor2-${key}-${nk}`;
  return mat;
}

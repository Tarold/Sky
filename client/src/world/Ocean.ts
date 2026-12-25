import * as THREE from 'three';
import {
  DEFAULT_VISUAL_THEME,
  computeSunDirection,
  type VisualTheme,
} from '@sky/shared';

const OCEAN_SIZE = 18000;
const OCEAN_SEGMENTS = 32;
const CAUSTICS_TEX_SIZE = 256;

/**
 * Clean, band-limited 4-wave analytical swell function used on the CPU for Rapier
 * buoyancy so it matches the GLSL ocean shader's smooth waves centered around Y = 0.
 */
export function sampleOceanWaveHeight(
  worldX: number,
  worldZ: number,
  timeSec: number,
  waveScale = 1.0
): number {
  if (waveScale === 0) return 0;

  const p1 = worldX * 0.048 + worldZ * 0.026 + timeSec * 1.15;
  const p2 = worldX * -0.062 + worldZ * 0.068 + timeSec * 1.35;
  const p3 = worldX * 0.145 + worldZ * -0.095 + timeSec * 1.7;
  const p4 = worldX * -0.24 + worldZ * -0.25 + timeSec * 2.1;

  const h1 = 0.42 * (Math.sin(p1) + 0.22 * Math.sin(2.0 * p1));
  const h2 = 0.26 * (Math.sin(p2) + 0.22 * Math.sin(2.0 * p2));
  const h3 = 0.13 * Math.sin(p3);
  const h4 = 0.055 * Math.sin(p4);

  return (h1 + h2 + h3 + h4) * waveScale;
}

function buildOceanGeometry(): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE, OCEAN_SEGMENTS, OCEAN_SEGMENTS);
  geom.rotateX(-Math.PI / 2);
  geom.computeBoundingSphere();
  return geom;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates a seamlessly tileable 256x256 procedural caustics/foam DataTexture using
 * periodic 8x8 cellular Voronoi ridge distances (F2 - F1 bright web + subtle glow).
 * Works cleanly in Node/Vitest without requiring a DOM canvas.
 */
function createCausticsTexture(): THREE.DataTexture {
  const size = CAUSTICS_TEX_SIZE;
  const cells = 8;
  const rng = seededRand(4219);
  const ptsX = new Float32Array(cells * cells);
  const ptsY = new Float32Array(cells * cells);

  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const idx = cy * cells + cx;
      ptsX[idx] = cx + 0.15 + rng() * 0.7;
      ptsY[idx] = cy + 0.15 + rng() * 0.7;
    }
  }

  const data = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    const gy = (py / size) * cells;
    const baseY = Math.floor(gy);
    for (let px = 0; px < size; px++) {
      const gx = (px / size) * cells;
      const baseX = Math.floor(gx);

      let f1 = 1e9;
      let f2 = 1e9;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = (baseY + oy + cells) % cells;
        const wrapY = Math.floor((baseY + oy) / cells) * cells;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (baseX + ox + cells) % cells;
          const wrapX = Math.floor((baseX + ox) / cells) * cells;
          const cIdx = ny * cells + nx;
          const dx = ptsX[cIdx] + wrapX - gx;
          const dy = ptsY[cIdx] + wrapY - gy;
          const d = Math.hypot(dx, dy);
          if (d < f1) {
            f2 = f1;
            f1 = d;
          } else if (d < f2) {
            f2 = d;
          }
        }
      }

      const edgeDist = f2 - f1;
      const web = Math.pow(Math.max(0, 1.0 - edgeDist * 3.2), 2.4);
      const cellGlow = Math.pow(Math.max(0, Math.min(1, f1 * 0.95)), 2.2) * 0.35;
      const val = Math.max(0, Math.min(255, Math.round(Math.min(1, web + cellGlow) * 255)));

      const out = (py * size + px) * 4;
      data[out] = val;
      data[out + 1] = val;
      data[out + 2] = val;
      data[out + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createFallbackTexture(r: number, g: number, b: number, a: number): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const VERTEX_SHADER = /* glsl */ `
  uniform vec2 uWorldOffset;
  uniform vec2 uMeshCenter;

  varying vec3 vWorldPos;
  varying vec3 vViewPos;

  void main() {
    vec3 pos = position;
    pos.y = 0.0;
    vec2 localXZ = pos.xz + uMeshCenter;
    vec2 worldXZ = localXZ + uWorldOffset;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    vWorldPos = vec3(worldXZ.x, 0.0, worldXZ.y);
    vViewPos = mvPosition.xyz;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec2 uResolution;
  uniform mat4 uInvProjectionMatrix;
  uniform vec3 uCameraWorldPos;

  uniform sampler2D uScreenTex;
  uniform sampler2D uDepthTex;
  uniform sampler2D uCausticsTex;

  // Wave & depth parameters
  uniform float uWaveScale;
  uniform float uMaxDepth;
  uniform float uFadeStartDepth;
  uniform vec3 uBaseTintColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uUnderwaterFogColor;
  uniform vec3 uWaterAbsorption;

  // Stylized PBR lighting
  uniform float uRoughness;
  uniform float uSpecular;
  uniform float uSpecularStrength;
  uniform float uCelDiffuseStrength;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uHemiSkyColor;
  uniform vec3 uHemiGroundColor;
  uniform float uHemiIntensity;
  uniform vec3 uSkyZenithColor;
  uniform vec3 uSkyMidColor;
  uniform vec3 uSkyHorizonColor;

  // Caustics & shoreline foam
  uniform float uCausticsScale;
  uniform float uCausticsSpeed;
  uniform float uCausticsIntensity;
  uniform float uCausticsDepthFade;
  uniform vec3 uFoamColor;
  uniform vec3 uFoamEdgeColor;
  uniform float uFoamDepthStart;
  uniform float uFoamDepthEnd;

  // Fog
  uniform vec3 uFogColor;
  uniform vec3 uHorizonFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying vec3 vViewPos;

  float linearizeDepth(float rawDepth, vec2 uv) {
    vec3 ndc = vec3(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0);
    vec4 view = uInvProjectionMatrix * vec4(ndc, 1.0);
    return -view.z / max(1e-5, view.w);
  }

  vec3 sampleSkyColor(vec3 reflDir) {
    float h = clamp(reflDir.y, 0.0, 1.0);
    vec3 col = mix(uSkyHorizonColor, uSkyMidColor, smoothstep(0.0, 0.28, h));
    col = mix(col, uSkyZenithColor, smoothstep(0.22, 0.85, h));
    return col;
  }

  void main() {
    vec2 wpXZ = vWorldPos.xz;
    vec3 camToFrag = uCameraWorldPos - vWorldPos;
    float distToCam = max(0.001, length(camToFrag));
    vec3 viewDirWorld = camToFrag / distToCam;

    // 1. Clean analytical 4-wave swells + smooth distant shimmer (100% camera-rotation invariant)
    float w1 = 1.0 - smoothstep(1200.0, 2600.0, distToCam);
    float w2 = 1.0 - smoothstep(650.0, 1500.0, distToCam);
    float w3 = 1.0 - smoothstep(260.0, 680.0, distToCam);
    float w4 = 1.0 - smoothstep(90.0, 260.0, distToCam);
    float wS = 1.0 - smoothstep(2400.0, 5200.0, distToCam);

    // Smooth low-frequency domain warp breaks repeating wave-train stripes (zero aliasing)
    float warpA = sin(dot(wpXZ, vec2(0.019, -0.011)) + uTime * 0.25);
    float warpB = cos(dot(wpXZ, vec2(0.009, 0.016)) - uTime * 0.19);
    vec2 warpedXZ = wpXZ + vec2(warpA, warpB) * 18.0;

    vec2 k1 = vec2(0.048, 0.026);
    float p1 = dot(warpedXZ, k1) + uTime * 1.15;
    float a1 = 0.42 * uWaveScale * w1;
    float h1 = a1 * (sin(p1) + 0.22 * sin(2.0 * p1));
    vec2 g1 = k1 * (a1 * (cos(p1) + 0.44 * cos(2.0 * p1)));

    vec2 k2 = vec2(-0.062, 0.068);
    float p2 = dot(warpedXZ, k2) + uTime * 1.35;
    float a2 = 0.26 * uWaveScale * w2;
    float h2 = a2 * (sin(p2) + 0.22 * sin(2.0 * p2));
    vec2 g2 = k2 * (a2 * (cos(p2) + 0.44 * cos(2.0 * p2)));

    vec2 k3 = vec2(0.145, -0.095);
    float p3 = dot(warpedXZ, k3) + uTime * 1.7;
    float a3 = 0.13 * uWaveScale * w3;
    float h3 = a3 * sin(p3);
    vec2 g3 = k3 * (a3 * cos(p3));

    vec2 k4 = vec2(-0.21, -0.29);
    float p4 = dot(warpedXZ, k4) + uTime * 2.1;
    float a4 = 0.055 * uWaveScale * w4;
    float h4 = a4 * sin(p4);
    vec2 g4 = k4 * (a4 * cos(p4));

    // Broad analytical shimmer swell gliding smoothly across far distances
    vec2 kS = vec2(0.024, 0.016);
    float pS = dot(warpedXZ, kS) + uTime * 0.55;
    float aS = 0.55 * uWaveScale * wS;
    float shimmerWave = sin(pS) * wS;
    vec2 gS = kS * (aS * cos(pS));

    float waveHeight = h1 + h2 + h3 + h4;
    vec2 totalGrad = (g1 + g2 + g3 + g4 + gS) * 2.6;
    vec3 finalNormal = normalize(vec3(-totalGrad.x, 1.0, -totalGrad.y));

    // 2. Exact Euclidean underwater ray thickness (no screen-space UV distortion)
    vec2 screenUV = clamp(gl_FragCoord.xy / max(vec2(1.0), uResolution), vec2(0.001), vec2(0.999));
    float waterLinearDepth = max(0.001, -vViewPos.z);
    float bgRawDepth = texture(uDepthTex, screenUV).x;
    float bgLinearDepth = linearizeDepth(bgRawDepth, screenUV);
    float isBehindWater = step(waterLinearDepth + 0.001, bgLinearDepth);
    float thickness = max(0.0, bgLinearDepth - waterLinearDepth) * (distToCam / waterLinearDepth) * isBehindWater;

    vec3 screenColor = texture(uScreenTex, screenUV).rgb;

    // 3. Distance-gated seabed caustics reconstructed directly along the world ray
    if (distToCam < 600.0 && thickness > 0.01 && thickness < uMaxDepth && uCausticsIntensity > 0.001) {
      vec3 bgWorldPos = uCameraWorldPos - viewDirWorld * (distToCam + thickness);
      vec2 causticsUv1 = bgWorldPos.xz * uCausticsScale + vec2(uTime * uCausticsSpeed, 0.0);
      vec2 causticsUv2 = bgWorldPos.xz * uCausticsScale * 0.7 - vec2(0.0, uTime * uCausticsSpeed * 0.8);

      float c1 = texture(uCausticsTex, causticsUv1).r;
      float c2 = texture(uCausticsTex, causticsUv2).r;
      float causticsFade = (1.0 - clamp(thickness * uCausticsDepthFade, 0.0, 1.0))
        * (1.0 - smoothstep(300.0, 600.0, distToCam));
      screenColor += uSunColor * (c1 * c2 * uCausticsIntensity * causticsFade);
    }

    // 4. Water volume color & Beer-Lambert absorption
    float fadeRange = max(0.001, uMaxDepth - uFadeStartDepth);
    float depthRatio = clamp((thickness - uFadeStartDepth) / fadeRange, 0.0, 1.0);
    float skirtFade = 1.0 - smoothstep(uMaxDepth * 0.65, uMaxDepth, thickness);
    vec3 transmittance = exp(-thickness * uWaterAbsorption) * skirtFade;
    vec3 waterVolumeColor = mix(uBaseTintColor, uDeepColor, depthRatio);
    vec3 apparentSeabedColor = screenColor * waterVolumeColor;
    vec3 albedo = mix(uUnderwaterFogColor, apparentSeabedColor, transmittance);

    // Subtle turquoise crest lift & smooth distant shimmer sheen
    vec3 sunDir = normalize(uSunDir);
    float crestTint = smoothstep(-0.2, 0.75, waveHeight / max(0.25, uWaveScale)) * w1;
    albedo = mix(albedo, uShallowColor, crestTint * 0.22);
    float farShimmerMask = 1.0 - w1 * 0.65;
    albedo *= 1.0 + shimmerWave * 0.055 * farShimmerMask;

    // 5. Lightweight mipmapped shoreline foam (2 hardware-filtered texture taps, zero flicker)
    float foamCoverage = 0.0;
    float shoreMask = smoothstep(uFoamDepthStart, uFoamDepthEnd, thickness)
      * isBehindWater
      * (1.0 - smoothstep(900.0, 1500.0, distToCam));
    if (shoreMask > 0.001) {
      float f1 = texture(uCausticsTex, wpXZ * 0.065 + vec2(uTime * 0.03, -uTime * 0.02)).r;
      float f2 = texture(uCausticsTex, wpXZ * 0.11 + vec2(-uTime * 0.022, uTime * 0.028)).r;
      float foamNoise = 0.5 * (f1 + f2);
      float edgeMask = smoothstep(0.18, 0.52, shoreMask + foamNoise * 0.35) * shoreMask;
      float primaryMask = smoothstep(0.42, 0.72, shoreMask + foamNoise * 0.45) * shoreMask;
      albedo = mix(albedo, uFoamEdgeColor, clamp(edgeMask - primaryMask, 0.0, 1.0) * 0.75);
      albedo = mix(albedo, uFoamColor, primaryMask);
      foamCoverage = primaryMask;
    }

    float roughness = mix(uRoughness, 0.8, foamCoverage);
    float effectiveRoughness = clamp(mix(roughness, 0.42, smoothstep(180.0, 1400.0, distToCam)), 0.16, 0.88);

    // 6. Stylized PBR lighting (hemisphere + sun diffuse/cel + distance-broadened GGX specular)
    float hemiMix = 0.5 * finalNormal.y + 0.5;
    vec3 ambient = mix(uHemiGroundColor, uHemiSkyColor, hemiMix) * uHemiIntensity * 0.55;

    float ndl = max(dot(finalNormal, sunDir), 0.0);
    float ndv = max(dot(finalNormal, viewDirWorld), 0.0);
    float celDiff = smoothstep(0.15, 0.55, ndl) * uCelDiffuseStrength;
    vec3 diffuseLight = ambient + uSunColor * (ndl * uSunIntensity * 0.55 + celDiff * 1.15);

    vec3 color = albedo * mix(vec3(1.0), diffuseLight, 0.9);

    vec3 halfVec = normalize(sunDir + viewDirWorld);
    float ndh = max(dot(finalNormal, halfVec), 0.0);
    float vdh = max(dot(viewDirWorld, halfVec), 0.0);

    float alpha = max(0.025, effectiveRoughness * effectiveRoughness);
    float alpha2 = alpha * alpha;
    float denom = ndh * ndh * (alpha2 - 1.0) + 1.0;
    float D = alpha2 / max(1e-5, 3.14159265 * denom * denom);
    float k = (effectiveRoughness + 1.0) * (effectiveRoughness + 1.0) * 0.125;
    float gV = ndv / max(1e-5, ndv * (1.0 - k) + k);
    float gL = ndl / max(1e-5, ndl * (1.0 - k) + k);
    float f0 = 0.08 * uSpecular;
    float F = f0 + (1.0 - f0) * pow(max(0.0, 1.0 - vdh), 5.0);
    float ggxSpec = (D * gV * gL * F) / max(1e-4, 4.0 * ndv * ndl + 0.001);
    float specTerm = min(ggxSpec * ndl, 2.2);
    color += uSunColor * (specTerm * uSunIntensity * uSpecularStrength * 0.42);

    // Rich blue Schlick water Fresnel capped to avoid chalky horizon glare
    float fresnel = 0.02 + 0.98 * pow(max(0.0, 1.0 - ndv), 5.0);
    vec3 reflDir = reflect(-viewDirWorld, finalNormal);
    vec3 deepSkyRefl = mix(uSkyZenithColor, uSkyMidColor, 0.5);
    vec3 skyRefl = mix(deepSkyRefl, sampleSkyColor(reflDir), 0.30);
    float reflStrength = fresnel * (1.0 - effectiveRoughness * 0.72) * 0.36 * mix(1.0, 0.15, foamCoverage);
    color = mix(color, skyRefl, clamp(reflStrength, 0.0, 0.28));

    // Radial world-space distance fog matched to SkyAndClouds rendered horizon
    float fogDist = max(0.0, distToCam - 400.0);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * fogDist * fogDist * 0.75);
    vec3 finalColor = mix(color, uHorizonFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(finalColor, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Ocean {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  private readonly causticsTexture: THREE.DataTexture;
  private readonly fallbackScreenTex: THREE.DataTexture;
  private readonly fallbackDepthTex: THREE.DataTexture;
  private backdropTarget: THREE.WebGLRenderTarget | null = null;
  private readonly drawingSize = new THREE.Vector2();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpColor2 = new THREE.Color();

  constructor(
    sunDir: THREE.Vector3,
    fogColor: THREE.Color,
    fogDensity: number,
    theme: VisualTheme = DEFAULT_VISUAL_THEME
  ) {
    const geom = buildOceanGeometry();
    this.causticsTexture = createCausticsTexture();
    this.fallbackScreenTex = createFallbackTexture(12, 74, 122, 255);
    this.fallbackDepthTex = createFallbackTexture(255, 255, 255, 255);

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uWorldOffset: { value: new THREE.Vector2(0, 0) },
        uMeshCenter: { value: new THREE.Vector2(0, 0) },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uInvProjectionMatrix: { value: new THREE.Matrix4() },
        uCameraWorldPos: { value: new THREE.Vector3() },

        uScreenTex: { value: this.fallbackScreenTex },
        uDepthTex: { value: this.fallbackDepthTex },
        uCausticsTex: { value: this.causticsTexture },

        uWaveScale: { value: theme.ocean.waveAmplitudeScale },
        uMaxDepth: { value: 10.0 },
        uFadeStartDepth: { value: 0.5 },
        uBaseTintColor: { value: new THREE.Color(theme.ocean.shallowColor) },
        uDeepColor: { value: new THREE.Color(theme.ocean.deepColor) },
        uShallowColor: { value: new THREE.Color(theme.ocean.shallowColor) },
        uUnderwaterFogColor: { value: new THREE.Color(theme.ocean.deepColor) },
        uWaterAbsorption: { value: new THREE.Vector3(0.3, 0.06, 0.02) },

        uRoughness: { value: 0.16 },
        uSpecular: { value: 0.5 },
        uSpecularStrength: { value: theme.ocean.specularStrength },
        uCelDiffuseStrength: { value: theme.ocean.celDiffuseStrength },
        uSunDir: { value: sunDir.clone().normalize() },
        uSunColor: { value: new THREE.Color(theme.ocean.sunColor) },
        uSunIntensity: { value: theme.lighting.sunIntensity },
        uHemiSkyColor: { value: new THREE.Color(theme.lighting.hemiSkyColor) },
        uHemiGroundColor: { value: new THREE.Color(theme.lighting.hemiGroundColor) },
        uHemiIntensity: { value: theme.lighting.hemiIntensity },
        uSkyZenithColor: { value: new THREE.Color(theme.sky.zenithColor) },
        uSkyMidColor: { value: new THREE.Color(theme.sky.midColor) },
        uSkyHorizonColor: { value: new THREE.Color(theme.sky.horizonColor) },

        uCausticsScale: { value: 0.14 },
        uCausticsSpeed: { value: 0.1 },
        uCausticsIntensity: { value: 0.8 },
        uCausticsDepthFade: { value: 0.14 },

        uFoamColor: { value: new THREE.Color(theme.ocean.foamColor) },
        uFoamEdgeColor: { value: new THREE.Color(theme.ocean.deepColor) },
        uFoamDepthStart: { value: 3.2 },
        uFoamDepthEnd: { value: 0.0 },

        uFogColor: { value: fogColor.clone() },
        uHorizonFogColor: { value: fogColor.clone() },
        uFogDensity: { value: fogDensity },
      },
    });

    this.mesh = new THREE.Mesh(geom, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = false;

    this.applyTheme(theme, sunDir);
  }

  public applyTheme(theme: VisualTheme, sunDir?: THREE.Vector3): void {
    const dir = sunDir ? sunDir : computeSunDirection(theme.lighting);
    const u = this.material.uniforms;

    u.uSunDir.value.set(dir.x, dir.y, dir.z).normalize();
    u.uSunColor.value.set(theme.ocean.sunColor);
    u.uSunIntensity.value = theme.lighting.sunIntensity;

    u.uHemiSkyColor.value.set(theme.lighting.hemiSkyColor);
    u.uHemiGroundColor.value.set(theme.lighting.hemiGroundColor);
    u.uHemiIntensity.value = theme.lighting.hemiIntensity;

    u.uSkyZenithColor.value.set(theme.sky.zenithColor);
    u.uSkyMidColor.value.set(theme.sky.midColor);
    u.uSkyHorizonColor.value.set(theme.sky.horizonColor);

    u.uDeepColor.value.set(theme.ocean.deepColor);
    u.uShallowColor.value.set(theme.ocean.shallowColor);

    // Brightened shallow tint so sunlit seabed retains stylized turquoise vibrance
    this.tmpColor.set(theme.ocean.shallowColor).lerp(new THREE.Color('#e6ffff'), 0.25);
    u.uBaseTintColor.value.copy(this.tmpColor);

    // Rich blue-teal deep ocean body
    u.uUnderwaterFogColor.value.set(theme.ocean.deepColor).multiplyScalar(0.72);
    u.uFoamEdgeColor.value.set(theme.ocean.deepColor).multiplyScalar(0.24);
    u.uFoamColor.value.set(theme.ocean.foamColor);

    u.uFogColor.value.set(theme.fog.color);
    u.uFogDensity.value = theme.fog.density;

    // SkyAndClouds writes raw linear RGB without sRGB encoding, whereas Ocean runs
    // <tonemapping_fragment> + <colorspace_fragment>. Apply inverse sRGB gamma (2.2)
    // to the blended sky horizon so distant ocean matches the rendered sky seamlessly.
    const skyHorizon = this.tmpColor.set(theme.sky.horizonColor);
    const skyBelow = this.tmpColor2.set(theme.sky.belowHorizonColor);
    const hr = skyBelow.r + (skyHorizon.r - skyBelow.r) * 0.55;
    const hg = skyBelow.g + (skyHorizon.g - skyBelow.g) * 0.55;
    const hb = skyBelow.b + (skyHorizon.b - skyBelow.b) * 0.55;
    u.uHorizonFogColor.value.setRGB(
      Math.pow(Math.max(0, hr), 2.2),
      Math.pow(Math.max(0, hg), 2.2),
      Math.pow(Math.max(0, hb), 2.2)
    );

    u.uWaveScale.value = theme.ocean.waveAmplitudeScale;
    u.uSpecularStrength.value = theme.ocean.specularStrength;
    u.uCelDiffuseStrength.value = theme.ocean.celDiffuseStrength;
  }

  public update(
    timeSec: number,
    cameraLocalPos: THREE.Vector3,
    originOffset: { x: number; z: number }
  ): void {
    this.mesh.position.set(cameraLocalPos.x, 0, cameraLocalPos.z);
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uMeshCenter.value.set(cameraLocalPos.x, cameraLocalPos.z);
    this.material.uniforms.uWorldOffset.value.set(originOffset.x, originOffset.z);
    this.material.uniforms.uCameraWorldPos.value.set(
      cameraLocalPos.x + originOffset.x,
      cameraLocalPos.y,
      cameraLocalPos.z + originOffset.z
    );
  }

  /**
   * Renders the scene (without the ocean mesh) into a color + float-depth WebGLRenderTarget
   * so the water shader can compute exact Beer-Lambert depth absorption, seabed caustics,
   * and shoreline foam.
   */
  public renderBackdrop(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera
  ): void {
    camera.updateMatrixWorld();
    renderer.getDrawingBufferSize(this.drawingSize);
    const width = Math.max(1, Math.floor(this.drawingSize.x));
    const height = Math.max(1, Math.floor(this.drawingSize.y));

    if (
      !this.backdropTarget ||
      this.backdropTarget.width !== width ||
      this.backdropTarget.height !== height
    ) {
      if (this.backdropTarget) {
        this.backdropTarget.depthTexture?.dispose();
        this.backdropTarget.dispose();
      }

      const supportsFloatColor =
        renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float');

      const depthTexture = new THREE.DepthTexture(width, height, THREE.FloatType);
      depthTexture.format = THREE.DepthFormat;
      depthTexture.minFilter = THREE.NearestFilter;
      depthTexture.magFilter = THREE.NearestFilter;
      depthTexture.generateMipmaps = false;

      this.backdropTarget = new THREE.WebGLRenderTarget(width, height, {
        type: supportsFloatColor ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
        depthBuffer: true,
        stencilBuffer: false,
        depthTexture,
      });

      this.material.uniforms.uScreenTex.value = this.backdropTarget.texture;
      this.material.uniforms.uDepthTex.value = depthTexture;
    }

    const u = this.material.uniforms;
    u.uResolution.value.set(width, height);
    u.uInvProjectionMatrix.value.copy(camera.projectionMatrixInverse);

    const prevTarget = renderer.getRenderTarget();
    const wasVisible = this.mesh.visible;
    this.mesh.visible = false;
    renderer.setRenderTarget(this.backdropTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prevTarget);
    this.mesh.visible = wasVisible;
  }

  public dispose(): void {
    if (this.backdropTarget) {
      this.backdropTarget.depthTexture?.dispose();
      this.backdropTarget.dispose();
      this.backdropTarget = null;
    }
    this.causticsTexture.dispose();
    this.fallbackScreenTex.dispose();
    this.fallbackDepthTex.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

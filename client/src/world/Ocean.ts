import * as THREE from 'three';
import {
  DEFAULT_VISUAL_THEME,
  computeSunDirection,
  type VisualTheme,
} from '@sky/shared';

const OCEAN_SIZE = 12000;
const OCEAN_SEGMENTS = 150;
const GRID_STEP = OCEAN_SIZE / OCEAN_SEGMENTS; // 80m

/**
 * Shared wave height function used on the CPU for water buoyancy/collision
 * so it matches the GLSL ocean vertex shader displacement.
 */
export function sampleOceanWaveHeight(
  worldX: number,
  worldZ: number,
  timeSec: number,
  waveScale = 1.0
): number {
  const w1 = Math.sin(worldX * 0.018 + timeSec * 1.15) * 0.55;
  const w2 = Math.sin(worldZ * 0.023 - timeSec * 0.92 + worldX * 0.008) * 0.42;
  const w3 = Math.cos((worldX - worldZ) * 0.041 + timeSec * 1.65) * 0.22;
  return (w1 + w2 + w3) * waveScale;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec2 uWorldOffset;
  uniform vec2 uMeshCenter;
  uniform float uWaveScale;

  varying vec3 vWorldPos;
  varying float vWaveHeight;
  varying float vFogDepth;

  float getWave(vec2 wp, float t) {
    float w1 = sin(wp.x * 0.018 + t * 1.15) * 0.55;
    float w2 = sin(wp.y * 0.023 - t * 0.92 + wp.x * 0.008) * 0.42;
    float w3 = cos((wp.x - wp.y) * 0.041 + t * 1.65) * 0.22;
    float w4 = sin(wp.x * 0.075 + wp.y * 0.062 + t * 2.1) * 0.08;
    return (w1 + w2 + w3 + w4) * uWaveScale;
  }

  void main() {
    vec3 pos = position;
    // Rotate geometry during construction so pos.xz is horizontal.
    vec2 localXZ = pos.xz + uMeshCenter;
    vec2 worldXZ = localXZ + uWorldOffset;

    float h = getWave(worldXZ, uTime);
    pos.y += h;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    vWorldPos = vec3(worldXZ.x, pos.y, worldXZ.y);
    vWaveHeight = h;
    vFogDepth = -mvPosition.z;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFoamColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uWaveScale;
  uniform float uSpecularStrength;
  uniform float uCelDiffuseStrength;
  uniform vec3 uCameraWorldPos;

  varying vec3 vWorldPos;
  varying float vWaveHeight;
  varying float vFogDepth;

  float getWave(vec2 wp, float t) {
    float w1 = sin(wp.x * 0.018 + t * 1.15) * 0.55;
    float w2 = sin(wp.y * 0.023 - t * 0.92 + wp.x * 0.008) * 0.42;
    float w3 = cos((wp.x - wp.y) * 0.041 + t * 1.65) * 0.22;
    float w4 = sin(wp.x * 0.075 + wp.y * 0.062 + t * 2.1) * 0.08;
    return (w1 + w2 + w3 + w4) * uWaveScale;
  }

  // Stylized wave ripple normal from finite differences
  vec3 computeNormal(vec2 wp, float t) {
    float eps = 1.6;
    float hC = getWave(wp, t);
    float hX = getWave(wp + vec2(eps, 0.0), t);
    float hZ = getWave(wp + vec2(0.0, eps), t);
    vec3 n = normalize(vec3(hC - hX, eps, hC - hZ));
    // Subtle high-frequency shimmer
    float rip = sin(wp.x * 0.22 + t * 1.9) * cos(wp.y * 0.19 - t * 1.6) * 0.045;
    n.x += rip;
    n.z -= rip * 0.8;
    return normalize(n);
  }

  void main() {
    vec2 wp = vWorldPos.xz;
    vec3 normal = computeNormal(wp, uTime);
    vec3 viewDir = normalize(uCameraWorldPos - vWorldPos);
    vec3 sunDir = normalize(uSunDir);

    // Fresnel term for sky/shallow tint
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);

    // Stylized cel-like depth/crest banding
    float crest = smoothstep(-0.75, 1.05, vWaveHeight);
    vec3 waterColor = mix(uDeepColor, uShallowColor, crest * 0.65 + fresnel * 0.35);

    // Crisp sun diffuse & cel highlight
    float ndl = max(dot(normal, sunDir), 0.0);
    float celDiff = smoothstep(0.15, 0.55, ndl) * uCelDiffuseStrength;
    waterColor += uSunColor * celDiff;

    // Animated wave crest foam lines
    float foamMask = smoothstep(0.76, 0.96, vWaveHeight + sin(wp.x * 0.11 - uTime * 1.4) * 0.12 * cos(wp.y * 0.13 + uTime * 1.1));
    // Fade fine foam slightly at far distances to avoid shimmering noise
    float distFade = 1.0 - smoothstep(1400.0, 4200.0, vFogDepth);
    waterColor = mix(waterColor, uFoamColor, foamMask * 0.52 * distFade);

    // Specular sun glint
    vec3 halfVec = normalize(sunDir + viewDir);
    float spec = pow(max(dot(normal, halfVec), 0.0), 120.0);
    float crispSpec = smoothstep(0.35, 0.65, spec);
    waterColor += uSunColor * crispSpec * uSpecularStrength;

    // Exponential-squared fog matching Three.js FogExp2
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    vec3 finalColor = mix(waterColor, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

export class Ocean {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  constructor(
    sunDir: THREE.Vector3,
    fogColor: THREE.Color,
    fogDensity: number,
    theme: VisualTheme = DEFAULT_VISUAL_THEME
  ) {
    const geom = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE, OCEAN_SEGMENTS, OCEAN_SEGMENTS);
    geom.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uWorldOffset: { value: new THREE.Vector2(0, 0) },
        uMeshCenter: { value: new THREE.Vector2(0, 0) },
        uSunDir: { value: sunDir.clone().normalize() },
        uSunColor: { value: new THREE.Color(theme.ocean.sunColor) },
        uDeepColor: { value: new THREE.Color(theme.ocean.deepColor) },
        uShallowColor: { value: new THREE.Color(theme.ocean.shallowColor) },
        uFoamColor: { value: new THREE.Color(theme.ocean.foamColor) },
        uFogColor: { value: fogColor.clone() },
        uFogDensity: { value: fogDensity },
        uWaveScale: { value: theme.ocean.waveAmplitudeScale },
        uSpecularStrength: { value: theme.ocean.specularStrength },
        uCelDiffuseStrength: { value: theme.ocean.celDiffuseStrength },
        uCameraWorldPos: { value: new THREE.Vector3() },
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
    u.uDeepColor.value.set(theme.ocean.deepColor);
    u.uShallowColor.value.set(theme.ocean.shallowColor);
    u.uFoamColor.value.set(theme.ocean.foamColor);
    u.uFogColor.value.set(theme.fog.color);
    u.uFogDensity.value = theme.fog.density;
    u.uWaveScale.value = theme.ocean.waveAmplitudeScale;
    u.uSpecularStrength.value = theme.ocean.specularStrength;
    u.uCelDiffuseStrength.value = theme.ocean.celDiffuseStrength;
  }

  public update(
    timeSec: number,
    cameraLocalPos: THREE.Vector3,
    originOffset: { x: number; z: number }
  ): void {
    // Snap ocean mesh to grid spacing so vertices never swim when following the player
    const snapX = Math.round(cameraLocalPos.x / GRID_STEP) * GRID_STEP;
    const snapZ = Math.round(cameraLocalPos.z / GRID_STEP) * GRID_STEP;

    this.mesh.position.set(snapX, 0, snapZ);
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uMeshCenter.value.set(snapX, snapZ);
    this.material.uniforms.uWorldOffset.value.set(originOffset.x, originOffset.z);
    this.material.uniforms.uCameraWorldPos.value.set(
      cameraLocalPos.x + originOffset.x,
      cameraLocalPos.y,
      cameraLocalPos.z + originOffset.z
    );
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BUILTIN_VISUAL_THEMES, DEFAULT_VISUAL_THEME, computeSunDirection } from '@sky/shared';
import { Ocean, sampleOceanWaveHeight } from '../Ocean';

describe('Ocean simplified camera-invariant shader & CPU wave sync', () => {
  it('computes deterministic, finite zero-centered wave heights across normal and large FloatingOrigin coords', () => {
    const h1 = sampleOceanWaveHeight(12.5, -34.2, 4.75, 1.0);
    const h2 = sampleOceanWaveHeight(12.5, -34.2, 4.75, 1.0);
    expect(h1).toBe(h2);
    expect(Number.isFinite(h1)).toBe(true);
    expect(Math.abs(h1)).toBeLessThan(2.0);

    // Varies across space and time
    const hOtherSpace = sampleOceanWaveHeight(48.1, 19.3, 4.75, 1.0);
    const hOtherTime = sampleOceanWaveHeight(12.5, -34.2, 6.1, 1.0);
    expect(hOtherSpace).not.toBeCloseTo(h1, 5);
    expect(hOtherTime).not.toBeCloseTo(h1, 5);

    // Large FloatingOrigin world coordinates remain finite and bounded around sea level
    const hFar = sampleOceanWaveHeight(14250.5, -28120.75, 123.4, 1.0);
    expect(Number.isFinite(hFar)).toBe(true);
    expect(Math.abs(hFar)).toBeLessThan(2.0);

    // Negative world coordinates also work cleanly
    const hNeg = sampleOceanWaveHeight(-5400.25, -3100.5, 8.2, 1.0);
    expect(Number.isFinite(hNeg)).toBe(true);
    expect(Math.abs(hNeg)).toBeLessThan(2.0);
  });

  it('scales wave height linearly with waveScale and returns 0 at waveScale 0', () => {
    const base = sampleOceanWaveHeight(77.3, -112.9, 9.4, 1.0);
    expect(Math.abs(base)).toBeGreaterThan(0.001);
    expect(sampleOceanWaveHeight(77.3, -112.9, 9.4, 0)).toBe(0);
    expect(sampleOceanWaveHeight(77.3, -112.9, 9.4, 0.5)).toBeCloseTo(base * 0.5, 10);
    expect(sampleOceanWaveHeight(77.3, -112.9, 9.4, 2.25)).toBeCloseTo(base * 2.25, 10);
  });

  it('constructs flat 18000x18000 plane with upward winding, camera-invariant shader, and theme sync', () => {
    const sun = computeSunDirection(DEFAULT_VISUAL_THEME.lighting);
    const sunDir = new THREE.Vector3(sun.x, sun.y, sun.z).normalize();
    const fogColor = new THREE.Color(DEFAULT_VISUAL_THEME.fog.color);

    const ocean = new Ocean(sunDir, fogColor, DEFAULT_VISUAL_THEME.fog.density, DEFAULT_VISUAL_THEME);

    const posAttr = ocean.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const indexAttr = ocean.mesh.geometry.getIndex()!;
    expect(posAttr.count).toBe(33 * 33);
    expect(indexAttr.count).toBe(32 * 32 * 6);
    expect(ocean.mesh.frustumCulled).toBe(false);
    expect(ocean.material.transparent).toBe(false);
    expect(ocean.material.depthWrite).toBe(true);
    expect(ocean.material.side).toBe(THREE.FrontSide);

    // Plane spans ±9000m in X and Z
    let maxExtent = 0;
    for (let i = 0; i < posAttr.count; i++) {
      maxExtent = Math.max(maxExtent, Math.abs(posAttr.getX(i)), Math.abs(posAttr.getZ(i)));
    }
    expect(maxExtent).toBeCloseTo(9000, 3);

    // Upward-facing (+Y) triangle winding
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const normal = new THREE.Vector3();
    for (const triIdx of [0, 1, 512, 2047]) {
      a.fromBufferAttribute(posAttr, indexAttr.getX(triIdx * 3));
      b.fromBufferAttribute(posAttr, indexAttr.getX(triIdx * 3 + 1));
      c.fromBufferAttribute(posAttr, indexAttr.getX(triIdx * 3 + 2));
      e1.subVectors(b, a);
      e2.subVectors(c, a);
      normal.crossVectors(e1, e2);
      expect(normal.y).toBeGreaterThan(0);
    }

    // Procedural tileable 256x256 caustics/foam DataTexture with non-empty variation
    const causticsTex = ocean.material.uniforms.uCausticsTex.value as THREE.DataTexture;
    expect(causticsTex).toBeInstanceOf(THREE.DataTexture);
    expect(causticsTex.image.width).toBe(256);
    expect(causticsTex.image.height).toBe(256);
    const pixels = causticsTex.image.data as Uint8Array;
    let minVal = 255;
    let maxVal = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] < minVal) minVal = pixels[i];
      if (pixels[i] > maxVal) maxVal = pixels[i];
    }
    expect(maxVal).toBeGreaterThan(minVal + 50);

    // All 4 built-in themes apply cleanly
    const deepColor = new THREE.Color();
    const luminance = (col: THREE.Color) => 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b;
    for (const theme of BUILTIN_VISUAL_THEMES) {
      ocean.applyTheme(theme);
      deepColor.set(theme.ocean.deepColor);
      expect(ocean.material.uniforms.uDeepColor.value.r).toBeCloseTo(deepColor.r, 5);
      expect(ocean.material.uniforms.uDeepColor.value.g).toBeCloseTo(deepColor.g, 5);
      expect(ocean.material.uniforms.uDeepColor.value.b).toBeCloseTo(deepColor.b, 5);
      expect(ocean.material.uniforms.uWaveScale.value).toBe(theme.ocean.waveAmplitudeScale);
      expect(ocean.material.uniforms.uSpecularStrength.value).toBe(theme.ocean.specularStrength);
      expect(ocean.material.uniforms.uCelDiffuseStrength.value).toBe(theme.ocean.celDiffuseStrength);
      expect(ocean.material.uniforms.uFogDensity.value).toBe(theme.fog.density);
      expect(ocean.material.uniforms.uSunIntensity.value).toBe(theme.lighting.sunIntensity);

      const horizonFog = ocean.material.uniforms.uHorizonFogColor.value as THREE.Color;
      const rawFog = ocean.material.uniforms.uFogColor.value as THREE.Color;
      expect(luminance(horizonFog)).toBeLessThan(luminance(rawFog));
    }

    // Mesh tracks camera smoothly and populates uCameraWorldPos
    ocean.update(14.5, new THREE.Vector3(19.2, 120, -29.8), { x: 2000, z: -4000 });
    expect(ocean.mesh.position.x).toBe(19.2);
    expect(ocean.mesh.position.y).toBe(0);
    expect(ocean.mesh.position.z).toBe(-29.8);
    expect(ocean.material.uniforms.uTime.value).toBe(14.5);
    expect(ocean.material.uniforms.uMeshCenter.value.x).toBe(19.2);
    expect(ocean.material.uniforms.uMeshCenter.value.y).toBe(-29.8);
    expect(ocean.material.uniforms.uWorldOffset.value.x).toBe(2000);
    expect(ocean.material.uniforms.uWorldOffset.value.y).toBe(-4000);
    expect(ocean.material.uniforms.uCameraWorldPos.value.x).toBe(2019.2);
    expect(ocean.material.uniforms.uCameraWorldPos.value.y).toBe(120);
    expect(ocean.material.uniforms.uCameraWorldPos.value.z).toBe(-4029.8);

    // Ensure simple camera-rotation-invariant shader (no vertex wobble, no dFdx/dFdy, no heavy Voronoi, no discard)
    expect(ocean.material.vertexShader).toContain('pos.y = 0.0;');
    expect(ocean.material.fragmentShader).not.toContain('dFdx');
    expect(ocean.material.fragmentShader).not.toContain('dFdy');
    expect(ocean.material.fragmentShader).not.toContain('fbm_voronoi');
    expect(ocean.material.fragmentShader).not.toContain('discard');
    expect(ocean.material.fragmentShader).toContain('uCameraWorldPos');
    expect(ocean.material.fragmentShader).toContain('uHorizonFogColor');

    ocean.dispose();
  });
});

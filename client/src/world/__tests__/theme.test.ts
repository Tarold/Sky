import { describe, expect, it } from 'vitest';
import {
  BUILTIN_VISUAL_THEMES,
  DEFAULT_VISUAL_THEME,
  MAX_VISUAL_THEME_JSON_LENGTH,
  computeSunDirection,
  parseVisualThemeJson,
  sanitizeVisualTheme,
  serializeVisualTheme,
} from '@sky/shared';
import { sampleOceanWaveHeight } from '../Ocean';

describe('VisualTheme schema & helpers', () => {
  it('defines four valid built-in presets with unique IDs', () => {
    expect(BUILTIN_VISUAL_THEMES).toHaveLength(4);
    const ids = new Set(BUILTIN_VISUAL_THEMES.map((t) => t.id));
    expect(ids.size).toBe(4);
    for (const preset of BUILTIN_VISUAL_THEMES) {
      const sanitized = sanitizeVisualTheme(preset);
      expect(sanitized.id).toBe(preset.id);
      expect(sanitized.name).toBe(preset.name);
      expect(sanitized.renderer.exposure).toBeGreaterThan(0);
      expect(sanitized.fog.density).toBeGreaterThanOrEqual(0);
      expect(sanitized.ocean.waveAmplitudeScale).toBeGreaterThanOrEqual(0);
    }
  });

  it('azure-day sun direction matches baseline Vector3(0.55, 0.65, -0.45).normalize()', () => {
    const dir = computeSunDirection(DEFAULT_VISUAL_THEME.lighting);
    const len = Math.hypot(0.55, 0.65, -0.45);
    expect(dir.x).toBeCloseTo(0.55 / len, 3);
    expect(dir.y).toBeCloseTo(0.65 / len, 3);
    expect(dir.z).toBeCloseTo(-0.45 / len, 3);
    expect(Math.hypot(dir.x, dir.y, dir.z)).toBeCloseTo(1, 6);
  });

  it('sanitizes out-of-range numbers, invalid hex/enums, NaN, and control characters', () => {
    const clean = sanitizeVisualTheme({
      id: 'my\u0007 theme!!',
      name: '  Golden\u0000 Sky  ',
      renderer: {
        toneMapping: 'InvalidMode',
        exposure: 99,
      },
      lighting: {
        sunAzimuthDeg: -45,
        sunElevationDeg: Number.NaN,
        sunColor: '#AABBCC',
        sunIntensity: -10,
        hemiSkyColor: 'not-a-hex',
        hemiGroundColor: '#112233',
        hemiIntensity: 100,
      },
      fog: {
        color: '#DDEEFF',
        density: 1.5,
      },
      sky: {
        sunGlowPower: 0,
        sunGlowIntensity: 9,
      },
      clouds: {
        emissiveIntensity: -1,
        opacity: 0,
        scaleMultiplier: 10,
      },
      ocean: {
        specularStrength: 10,
        celDiffuseStrength: -2,
        waveAmplitudeScale: 99,
      },
      terrain: {
        flatShading: 'yes',
        roughness: 2,
        metalness: -1,
        foamRingOpacity: 5,
        biomes: {
          hub: { lowColor: '#12AB34' },
        },
      },
    });

    expect(clean.id).toBe('mytheme');
    expect(clean.name).toBe('Golden Sky');
    expect(clean.renderer.toneMapping).toBe(DEFAULT_VISUAL_THEME.renderer.toneMapping);
    expect(clean.renderer.exposure).toBe(3.0);
    expect(clean.lighting.sunAzimuthDeg).toBe(315);
    expect(clean.lighting.sunElevationDeg).toBe(DEFAULT_VISUAL_THEME.lighting.sunElevationDeg);
    expect(clean.lighting.sunColor).toBe('#aabbcc');
    expect(clean.lighting.sunIntensity).toBe(0);
    expect(clean.lighting.hemiSkyColor).toBe(DEFAULT_VISUAL_THEME.lighting.hemiSkyColor);
    expect(clean.lighting.hemiGroundColor).toBe('#112233');
    expect(clean.lighting.hemiIntensity).toBe(3);
    expect(clean.fog.color).toBe('#ddeeff');
    expect(clean.fog.density).toBe(0.003);
    expect(clean.sky.sunGlowPower).toBe(1);
    expect(clean.sky.sunGlowIntensity).toBe(2);
    expect(clean.clouds.emissiveIntensity).toBe(0);
    expect(clean.clouds.opacity).toBe(0.05);
    expect(clean.clouds.scaleMultiplier).toBe(3);
    expect(clean.ocean.specularStrength).toBe(3);
    expect(clean.ocean.celDiffuseStrength).toBe(0);
    expect(clean.ocean.waveAmplitudeScale).toBe(3);
    expect(clean.terrain.flatShading).toBe(DEFAULT_VISUAL_THEME.terrain.flatShading);
    expect(clean.terrain.roughness).toBe(1);
    expect(clean.terrain.metalness).toBe(0);
    expect(clean.terrain.foamRingOpacity).toBe(1);
    expect(clean.terrain.biomes.hub.lowColor).toBe('#12ab34');
  });

  it('round-trips JSON cleanly and rejects malformed or oversized payloads', () => {
    for (const preset of BUILTIN_VISUAL_THEMES) {
      const json = serializeVisualTheme(preset, true);
      const parsed = parseVisualThemeJson(json);
      expect(parsed).not.toBeNull();
      expect(parsed).toEqual(preset);
    }

    expect(parseVisualThemeJson('')).toBeNull();
    expect(parseVisualThemeJson('not json')).toBeNull();
    expect(parseVisualThemeJson('[1,2,3]')).toBeNull();
    expect(parseVisualThemeJson('x'.repeat(MAX_VISUAL_THEME_JSON_LENGTH + 1))).toBeNull();
  });

  it('sampleOceanWaveHeight scales linearly with waveScale', () => {
    const base = sampleOceanWaveHeight(123.4, -567.8, 12.5, 1.0);
    expect(Math.abs(base)).toBeGreaterThan(0.001);
    expect(sampleOceanWaveHeight(123.4, -567.8, 12.5, 0)).toBe(0);
    expect(sampleOceanWaveHeight(123.4, -567.8, 12.5, 2.0)).toBeCloseTo(base * 2.0, 10);
  });
});

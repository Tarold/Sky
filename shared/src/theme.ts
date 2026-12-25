import type { Vec3 } from './types';

export type ToneMappingMode = 'ACESFilmic' | 'Reinhard' | 'Neutral' | 'Linear';

export interface VisualThemeRenderer {
  toneMapping: ToneMappingMode;
  exposure: number;
}

export interface VisualThemeLighting {
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
}

export interface VisualThemeFog {
  color: string;
  density: number;
}

export interface VisualThemeSky {
  zenithColor: string;
  midColor: string;
  horizonColor: string;
  belowHorizonColor: string;
  sunGlowColor: string;
  sunGlowPower: number;
  sunGlowIntensity: number;
}

export interface VisualThemeClouds {
  color: string;
  emissiveColor: string;
  emissiveIntensity: number;
  opacity: number;
  scaleMultiplier: number;
}

export interface VisualThemeOcean {
  deepColor: string;
  shallowColor: string;
  foamColor: string;
  sunColor: string;
  specularStrength: number;
  celDiffuseStrength: number;
  waveAmplitudeScale: number;
}

export interface VisualThemeTerrainBiomes {
  hub: { lowColor: string; midColor: string; highColor: string };
  volcano: { lowColor: string; midColor: string; highColor: string; craterColor: string };
  lighthouse: { lowColor: string; midColor: string; highColor: string };
  atoll: { duneColor: string; foliageColor: string };
}

export interface VisualThemeTerrain {
  flatShading: boolean;
  roughness: number;
  metalness: number;
  foamRingColor: string;
  foamRingOpacity: number;
  deepWaterColor: string;
  shallowWaterColor: string;
  sandColor: string;
  biomes: VisualThemeTerrainBiomes;
}

export interface VisualTheme {
  id: string;
  name: string;
  builtIn?: boolean;
  renderer: VisualThemeRenderer;
  lighting: VisualThemeLighting;
  fog: VisualThemeFog;
  sky: VisualThemeSky;
  clouds: VisualThemeClouds;
  ocean: VisualThemeOcean;
  terrain: VisualThemeTerrain;
}

export const MAX_VISUAL_THEME_JSON_LENGTH = 16384;
export const MAX_THEME_ID_LENGTH = 48;
export const MAX_THEME_NAME_LENGTH = 40;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const THEME_ID_INVALID_REGEX = /[^a-zA-Z0-9_-]/g;
const VALID_TONE_MAPPINGS: readonly ToneMappingMode[] = [
  'ACESFilmic',
  'Reinhard',
  'Neutral',
  'Linear',
];

function clampNum(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, raw));
}

function normalizeAzimuth(raw: unknown, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  let deg = raw % 360;
  if (deg < 0) deg += 360;
  return deg;
}

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && HEX_COLOR_REGEX.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  return fallback;
}

function sanitizeText(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeThemeId(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(CONTROL_CHAR_REGEX, '')
    .trim()
    .replace(THEME_ID_INVALID_REGEX, '')
    .slice(0, MAX_THEME_ID_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Converts sun azimuth (0° = North / -Z, 90° = East / +X) and elevation above horizon
 * into a normalized right-handed Y-up direction vector.
 */
export function computeSunDirection(
  lighting: Pick<VisualThemeLighting, 'sunAzimuthDeg' | 'sunElevationDeg'>
): Vec3 {
  const az = (lighting.sunAzimuthDeg * Math.PI) / 180;
  const el = (lighting.sunElevationDeg * Math.PI) / 180;
  const cosEl = Math.cos(el);
  const x = Math.sin(az) * cosEl;
  const y = Math.sin(el);
  const z = -Math.cos(az) * cosEl;
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

export const BUILTIN_VISUAL_THEMES: VisualTheme[] = [
  {
    id: 'azure-day',
    name: 'Azure Day',
    builtIn: true,
    renderer: {
      toneMapping: 'ACESFilmic',
      exposure: 1.05,
    },
    lighting: {
      sunAzimuthDeg: 50.71,
      sunElevationDeg: 42.45,
      sunColor: '#fff5db',
      sunIntensity: 2.0,
      hemiSkyColor: '#c4e8ff',
      hemiGroundColor: '#2b5e4c',
      hemiIntensity: 0.85,
    },
    fog: {
      color: '#c2e7ff',
      density: 0.00024,
    },
    sky: {
      zenithColor: '#1d6fd6',
      midColor: '#5fb2f0',
      horizonColor: '#c9ecff',
      belowHorizonColor: '#73b8e0',
      sunGlowColor: '#ffe5a8',
      sunGlowPower: 12.0,
      sunGlowIntensity: 0.26,
    },
    clouds: {
      color: '#f8fcff',
      emissiveColor: '#cce4f5',
      emissiveIntensity: 0.25,
      opacity: 1.0,
      scaleMultiplier: 1.0,
    },
    ocean: {
      deepColor: '#0c4a7a',
      shallowColor: '#1ca3c4',
      foamColor: '#e0f7ff',
      sunColor: '#fff5dc',
      specularStrength: 0.85,
      celDiffuseStrength: 0.18,
      waveAmplitudeScale: 1.0,
    },
    terrain: {
      flatShading: true,
      roughness: 0.88,
      metalness: 0.04,
      foamRingColor: '#e0f7ff',
      foamRingOpacity: 0.32,
      deepWaterColor: '#0f5e85',
      shallowWaterColor: '#38b5c4',
      sandColor: '#eed8a4',
      biomes: {
        hub: {
          lowColor: '#6cb85b',
          midColor: '#58a654',
          highColor: '#7a877d',
        },
        volcano: {
          lowColor: '#5a8f49',
          midColor: '#6b5e54',
          highColor: '#4a4341',
          craterColor: '#2d1e1c',
        },
        lighthouse: {
          lowColor: '#a49f92',
          midColor: '#7a7d80',
          highColor: '#68b058',
        },
        atoll: {
          duneColor: '#f0dfb2',
          foliageColor: '#4fb865',
        },
      },
    },
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    builtIn: true,
    renderer: {
      toneMapping: 'ACESFilmic',
      exposure: 1.08,
    },
    lighting: {
      sunAzimuthDeg: 252,
      sunElevationDeg: 14,
      sunColor: '#ffbe7b',
      sunIntensity: 2.3,
      hemiSkyColor: '#ffd6b0',
      hemiGroundColor: '#3a2d32',
      hemiIntensity: 0.78,
    },
    fog: {
      color: '#f7c59f',
      density: 0.00028,
    },
    sky: {
      zenithColor: '#2b3d78',
      midColor: '#b86b77',
      horizonColor: '#ffd1a3',
      belowHorizonColor: '#c98e7c',
      sunGlowColor: '#ff9e5e',
      sunGlowPower: 8.0,
      sunGlowIntensity: 0.42,
    },
    clouds: {
      color: '#fff0e0',
      emissiveColor: '#f0a375',
      emissiveIntensity: 0.32,
      opacity: 1.0,
      scaleMultiplier: 1.05,
    },
    ocean: {
      deepColor: '#083654',
      shallowColor: '#1c7c8c',
      foamColor: '#ffe9cf',
      sunColor: '#ffb870',
      specularStrength: 1.15,
      celDiffuseStrength: 0.24,
      waveAmplitudeScale: 1.05,
    },
    terrain: {
      flatShading: true,
      roughness: 0.86,
      metalness: 0.05,
      foamRingColor: '#ffe8cc',
      foamRingOpacity: 0.34,
      deepWaterColor: '#0c435e',
      shallowWaterColor: '#2d8e99',
      sandColor: '#f2cc92',
      biomes: {
        hub: {
          lowColor: '#75a84c',
          midColor: '#5c9146',
          highColor: '#8c7a6e',
        },
        volcano: {
          lowColor: '#668740',
          midColor: '#785a4a',
          highColor: '#52403c',
          craterColor: '#361a16',
        },
        lighthouse: {
          lowColor: '#b89f86',
          midColor: '#8a7c73',
          highColor: '#74a150',
        },
        atoll: {
          duneColor: '#f5d7a3',
          foliageColor: '#5da651',
        },
      },
    },
  },
  {
    id: 'pastel-ghibli',
    name: 'Pastel Ghibli',
    builtIn: true,
    renderer: {
      toneMapping: 'ACESFilmic',
      exposure: 1.12,
    },
    lighting: {
      sunAzimuthDeg: 64,
      sunElevationDeg: 52,
      sunColor: '#fff9e6',
      sunIntensity: 1.95,
      hemiSkyColor: '#dff4ff',
      hemiGroundColor: '#4b7d63',
      hemiIntensity: 1.0,
    },
    fog: {
      color: '#dcf4ff',
      density: 0.00019,
    },
    sky: {
      zenithColor: '#2f83e4',
      midColor: '#82ccf7',
      horizonColor: '#e8f8ff',
      belowHorizonColor: '#9fd8eb',
      sunGlowColor: '#fff0c4',
      sunGlowPower: 10.0,
      sunGlowIntensity: 0.22,
    },
    clouds: {
      color: '#ffffff',
      emissiveColor: '#dff2ff',
      emissiveIntensity: 0.36,
      opacity: 1.0,
      scaleMultiplier: 1.16,
    },
    ocean: {
      deepColor: '#12618f',
      shallowColor: '#38c9d4',
      foamColor: '#f5fdff',
      sunColor: '#fff8e1',
      specularStrength: 0.72,
      celDiffuseStrength: 0.22,
      waveAmplitudeScale: 0.85,
    },
    terrain: {
      flatShading: true,
      roughness: 0.9,
      metalness: 0.02,
      foamRingColor: '#f2fcff',
      foamRingOpacity: 0.38,
      deepWaterColor: '#1b82ab',
      shallowWaterColor: '#56d9dc',
      sandColor: '#f7eac4',
      biomes: {
        hub: {
          lowColor: '#76cc68',
          midColor: '#5cb85f',
          highColor: '#8ea395',
        },
        volcano: {
          lowColor: '#66ad5a',
          midColor: '#85786c',
          highColor: '#66605d',
          craterColor: '#3d2a26',
        },
        lighthouse: {
          lowColor: '#c9c2b2',
          midColor: '#9aa1a3',
          highColor: '#7cc76b',
        },
        atoll: {
          duneColor: '#faf0d0',
          foliageColor: '#61cf75',
        },
      },
    },
  },
  {
    id: 'stormy-dusk',
    name: 'Stormy Dusk',
    builtIn: true,
    renderer: {
      toneMapping: 'ACESFilmic',
      exposure: 0.96,
    },
    lighting: {
      sunAzimuthDeg: 285,
      sunElevationDeg: 9,
      sunColor: '#ff9d5c',
      sunIntensity: 1.35,
      hemiSkyColor: '#6c8299',
      hemiGroundColor: '#1d2930',
      hemiIntensity: 0.65,
    },
    fog: {
      color: '#55697a',
      density: 0.00046,
    },
    sky: {
      zenithColor: '#172233',
      midColor: '#33475b',
      horizonColor: '#687d8c',
      belowHorizonColor: '#3a4c5a',
      sunGlowColor: '#ff8c4a',
      sunGlowPower: 16.0,
      sunGlowIntensity: 0.34,
    },
    clouds: {
      color: '#9fb0bf',
      emissiveColor: '#495a6b',
      emissiveIntensity: 0.22,
      opacity: 0.94,
      scaleMultiplier: 1.25,
    },
    ocean: {
      deepColor: '#072338',
      shallowColor: '#165368',
      foamColor: '#c9e2ec',
      sunColor: '#ffb178',
      specularStrength: 0.65,
      celDiffuseStrength: 0.14,
      waveAmplitudeScale: 1.55,
    },
    terrain: {
      flatShading: true,
      roughness: 0.84,
      metalness: 0.08,
      foamRingColor: '#b7d4e0',
      foamRingOpacity: 0.42,
      deepWaterColor: '#0b324a',
      shallowWaterColor: '#236b78',
      sandColor: '#b3a384',
      biomes: {
        hub: {
          lowColor: '#467047',
          midColor: '#395e3f',
          highColor: '#566166',
        },
        volcano: {
          lowColor: '#3f5c3d',
          midColor: '#4d4644',
          highColor: '#332f30',
          craterColor: '#261412',
        },
        lighthouse: {
          lowColor: '#6e6f6c',
          midColor: '#52585e',
          highColor: '#486e49',
        },
        atoll: {
          duneColor: '#b8aa8a',
          foliageColor: '#3b734e',
        },
      },
    },
  },
];

export const DEFAULT_VISUAL_THEME: VisualTheme = BUILTIN_VISUAL_THEMES[0];

export function getVisualThemeById(id: string | null | undefined): VisualTheme {
  if (!id) return DEFAULT_VISUAL_THEME;
  const match = BUILTIN_VISUAL_THEMES.find((t) => t.id === id);
  return match ?? DEFAULT_VISUAL_THEME;
}

export function cloneVisualTheme(theme: VisualTheme): VisualTheme {
  return {
    id: theme.id,
    name: theme.name,
    ...(theme.builtIn ? { builtIn: true } : {}),
    renderer: { ...theme.renderer },
    lighting: { ...theme.lighting },
    fog: { ...theme.fog },
    sky: { ...theme.sky },
    clouds: { ...theme.clouds },
    ocean: { ...theme.ocean },
    terrain: {
      flatShading: theme.terrain.flatShading,
      roughness: theme.terrain.roughness,
      metalness: theme.terrain.metalness,
      foamRingColor: theme.terrain.foamRingColor,
      foamRingOpacity: theme.terrain.foamRingOpacity,
      deepWaterColor: theme.terrain.deepWaterColor,
      shallowWaterColor: theme.terrain.shallowWaterColor,
      sandColor: theme.terrain.sandColor,
      biomes: {
        hub: { ...theme.terrain.biomes.hub },
        volcano: { ...theme.terrain.biomes.volcano },
        lighthouse: { ...theme.terrain.biomes.lighthouse },
        atoll: { ...theme.terrain.biomes.atoll },
      },
    },
  };
}

export function sanitizeVisualTheme(
  raw: unknown,
  fallback: VisualTheme = DEFAULT_VISUAL_THEME
): VisualTheme {
  const base = cloneVisualTheme(fallback);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const r = raw as Record<string, unknown>;
  const renderer = (r.renderer ?? {}) as Record<string, unknown>;
  const lighting = (r.lighting ?? {}) as Record<string, unknown>;
  const fog = (r.fog ?? {}) as Record<string, unknown>;
  const sky = (r.sky ?? {}) as Record<string, unknown>;
  const clouds = (r.clouds ?? {}) as Record<string, unknown>;
  const ocean = (r.ocean ?? {}) as Record<string, unknown>;
  const terrain = (r.terrain ?? {}) as Record<string, unknown>;
  const biomes = (terrain.biomes ?? {}) as Record<string, unknown>;
  const hub = (biomes.hub ?? {}) as Record<string, unknown>;
  const volcano = (biomes.volcano ?? {}) as Record<string, unknown>;
  const lighthouse = (biomes.lighthouse ?? {}) as Record<string, unknown>;
  const atoll = (biomes.atoll ?? {}) as Record<string, unknown>;

  return {
    id: sanitizeThemeId(r.id, base.id),
    name: sanitizeText(r.name, base.name, MAX_THEME_NAME_LENGTH),
    ...(r.builtIn === true ? { builtIn: true } : {}),
    renderer: {
      toneMapping: VALID_TONE_MAPPINGS.includes(renderer.toneMapping as ToneMappingMode)
        ? (renderer.toneMapping as ToneMappingMode)
        : base.renderer.toneMapping,
      exposure: clampNum(renderer.exposure, base.renderer.exposure, 0.2, 3.0),
    },
    lighting: {
      sunAzimuthDeg: normalizeAzimuth(lighting.sunAzimuthDeg, base.lighting.sunAzimuthDeg),
      sunElevationDeg: clampNum(lighting.sunElevationDeg, base.lighting.sunElevationDeg, -10, 89.5),
      sunColor: sanitizeHex(lighting.sunColor, base.lighting.sunColor),
      sunIntensity: clampNum(lighting.sunIntensity, base.lighting.sunIntensity, 0, 6),
      hemiSkyColor: sanitizeHex(lighting.hemiSkyColor, base.lighting.hemiSkyColor),
      hemiGroundColor: sanitizeHex(lighting.hemiGroundColor, base.lighting.hemiGroundColor),
      hemiIntensity: clampNum(lighting.hemiIntensity, base.lighting.hemiIntensity, 0, 3),
    },
    fog: {
      color: sanitizeHex(fog.color, base.fog.color),
      density: clampNum(fog.density, base.fog.density, 0, 0.003),
    },
    sky: {
      zenithColor: sanitizeHex(sky.zenithColor, base.sky.zenithColor),
      midColor: sanitizeHex(sky.midColor, base.sky.midColor),
      horizonColor: sanitizeHex(sky.horizonColor, base.sky.horizonColor),
      belowHorizonColor: sanitizeHex(sky.belowHorizonColor, base.sky.belowHorizonColor),
      sunGlowColor: sanitizeHex(sky.sunGlowColor, base.sky.sunGlowColor),
      sunGlowPower: clampNum(sky.sunGlowPower, base.sky.sunGlowPower, 1, 64),
      sunGlowIntensity: clampNum(sky.sunGlowIntensity, base.sky.sunGlowIntensity, 0, 2),
    },
    clouds: {
      color: sanitizeHex(clouds.color, base.clouds.color),
      emissiveColor: sanitizeHex(clouds.emissiveColor, base.clouds.emissiveColor),
      emissiveIntensity: clampNum(clouds.emissiveIntensity, base.clouds.emissiveIntensity, 0, 2),
      opacity: clampNum(clouds.opacity, base.clouds.opacity, 0.05, 1),
      scaleMultiplier: clampNum(clouds.scaleMultiplier, base.clouds.scaleMultiplier, 0.25, 3),
    },
    ocean: {
      deepColor: sanitizeHex(ocean.deepColor, base.ocean.deepColor),
      shallowColor: sanitizeHex(ocean.shallowColor, base.ocean.shallowColor),
      foamColor: sanitizeHex(ocean.foamColor, base.ocean.foamColor),
      sunColor: sanitizeHex(ocean.sunColor, base.ocean.sunColor),
      specularStrength: clampNum(ocean.specularStrength, base.ocean.specularStrength, 0, 3),
      celDiffuseStrength: clampNum(ocean.celDiffuseStrength, base.ocean.celDiffuseStrength, 0, 1.5),
      waveAmplitudeScale: clampNum(ocean.waveAmplitudeScale, base.ocean.waveAmplitudeScale, 0, 3),
    },
    terrain: {
      flatShading:
        typeof terrain.flatShading === 'boolean' ? terrain.flatShading : base.terrain.flatShading,
      roughness: clampNum(terrain.roughness, base.terrain.roughness, 0, 1),
      metalness: clampNum(terrain.metalness, base.terrain.metalness, 0, 1),
      foamRingColor: sanitizeHex(terrain.foamRingColor, base.terrain.foamRingColor),
      foamRingOpacity: clampNum(terrain.foamRingOpacity, base.terrain.foamRingOpacity, 0, 1),
      deepWaterColor: sanitizeHex(terrain.deepWaterColor, base.terrain.deepWaterColor),
      shallowWaterColor: sanitizeHex(terrain.shallowWaterColor, base.terrain.shallowWaterColor),
      sandColor: sanitizeHex(terrain.sandColor, base.terrain.sandColor),
      biomes: {
        hub: {
          lowColor: sanitizeHex(hub.lowColor, base.terrain.biomes.hub.lowColor),
          midColor: sanitizeHex(hub.midColor, base.terrain.biomes.hub.midColor),
          highColor: sanitizeHex(hub.highColor, base.terrain.biomes.hub.highColor),
        },
        volcano: {
          lowColor: sanitizeHex(volcano.lowColor, base.terrain.biomes.volcano.lowColor),
          midColor: sanitizeHex(volcano.midColor, base.terrain.biomes.volcano.midColor),
          highColor: sanitizeHex(volcano.highColor, base.terrain.biomes.volcano.highColor),
          craterColor: sanitizeHex(volcano.craterColor, base.terrain.biomes.volcano.craterColor),
        },
        lighthouse: {
          lowColor: sanitizeHex(lighthouse.lowColor, base.terrain.biomes.lighthouse.lowColor),
          midColor: sanitizeHex(lighthouse.midColor, base.terrain.biomes.lighthouse.midColor),
          highColor: sanitizeHex(lighthouse.highColor, base.terrain.biomes.lighthouse.highColor),
        },
        atoll: {
          duneColor: sanitizeHex(atoll.duneColor, base.terrain.biomes.atoll.duneColor),
          foliageColor: sanitizeHex(atoll.foliageColor, base.terrain.biomes.atoll.foliageColor),
        },
      },
    },
  };
}

export function serializeVisualTheme(theme: VisualTheme, pretty = true): string {
  const clean = sanitizeVisualTheme(theme);
  return pretty ? JSON.stringify(clean, null, 2) : JSON.stringify(clean);
}

export function parseVisualThemeJson(raw: unknown): VisualTheme | null {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_VISUAL_THEME_JSON_LENGTH) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return sanitizeVisualTheme(parsed);
  } catch {
    return null;
  }
}

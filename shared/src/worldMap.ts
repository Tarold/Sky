import { DEFAULT_WORLD_MAP } from './maps/defaultWorld';
import type {
  GltfIslandVisual,
  IslandBiome,
  IslandDefinition,
  IslandVisualConfig,
  RunwayDefinition,
  TreeClearZone,
  Vec3,
  WorldColliderMode,
} from './types';

export type WorldPropCategory =
  | 'airport'
  | 'building'
  | 'nature'
  | 'navigation'
  | 'race'
  | 'prop';

export interface WorldPropAsset {
  id: string;
  name: string;
  category: WorldPropCategory;
  modelUrl: string;
  defaultScale: Vec3;
  collidable: boolean;
  colliderMode: WorldColliderMode;
}

export interface WorldPropPlacement {
  id: string;
  assetId: string;
  modelUrl?: string;
  islandId?: string;
  position: Vec3;
  rotationDeg: Vec3;
  scale: Vec3;
  collidable?: boolean;
  colliderMode?: WorldColliderMode;
}

export interface WorldPointOfInterest {
  id: string;
  name: string;
  kind: 'landmark' | 'spawn' | 'hangar' | 'viewpoint';
  position: Vec3;
  islandId?: string;
}

export interface WorldRaceCheckpoint {
  id: string;
  position: Vec3;
  rotationDeg: Vec3;
  radius: number;
}

export interface WorldRaceCourse {
  id: string;
  name: string;
  laps: number;
  checkpoints: WorldRaceCheckpoint[];
}

export interface WorldMapDefinition {
  version: 1;
  id: string;
  name: string;
  defaultThemeId: string;
  islands: IslandDefinition[];
  props: WorldPropPlacement[];
  pointsOfInterest?: WorldPointOfInterest[];
  raceCourses?: WorldRaceCourse[];
}

export const WORLD_PROP_CATALOG: WorldPropAsset[] = [
  {
    id: 'airport-terminal',
    name: 'Airport Terminal',
    category: 'airport',
    modelUrl: '/world/models/airport-terminal.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'control-tower',
    name: 'Control Tower',
    category: 'airport',
    modelUrl: '/world/models/control-tower.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'hangar-arch',
    name: 'Arch Hangar',
    category: 'airport',
    modelUrl: '/world/models/hangar-arch.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'fuel-depot',
    name: 'Fuel Tank Depot',
    category: 'airport',
    modelUrl: '/world/models/fuel-depot.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'windsock',
    name: 'Airfield Windsock',
    category: 'airport',
    modelUrl: '/world/models/windsock.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: false,
    colliderMode: 'none',
  },
  {
    id: 'lighthouse',
    name: 'Coastal Lighthouse',
    category: 'navigation',
    modelUrl: '/world/models/lighthouse.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'beacon-pylon',
    name: 'Beacon Pylon',
    category: 'navigation',
    modelUrl: '/world/models/beacon-pylon.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'radar-dish',
    name: 'Radar Dish Tower',
    category: 'navigation',
    modelUrl: '/world/models/radar-dish.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'race-pylon',
    name: 'Air Race Pylon',
    category: 'race',
    modelUrl: '/world/models/race-pylon.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
  {
    id: 'dock-pier',
    name: 'Wooden Seaplane Pier',
    category: 'building',
    modelUrl: '/world/models/dock-pier.glb',
    defaultScale: { x: 1, y: 1, z: 1 },
    collidable: true,
    colliderMode: 'named_collider',
  },
];

export const MAX_WORLD_ISLANDS = 64;
export const MAX_WORLD_PROPS = 1024;
export const MAX_TREE_CLEAR_ZONES_PER_ISLAND = 32;
export const MAX_WORLD_POIS = 128;
export const MAX_WORLD_RACE_COURSES = 32;
export const MAX_WORLD_RACE_CHECKPOINTS = 64;
export const MAX_WORLD_MAP_JSON_LENGTH = 524288;
const MAX_WORLD_ID_LEN = 48;
const MAX_WORLD_NAME_LEN = 48;
const MAX_MODEL_URL_LEN = 260;

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const ID_INVALID_REGEX = /[^a-zA-Z0-9_-]/g;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const VALID_BIOMES: readonly IslandBiome[] = ['hub', 'volcano', 'lighthouse', 'atoll'];
const VALID_COLLIDER_MODES: readonly WorldColliderMode[] = [
  'named_collider',
  'visual_mesh',
  'none',
];
const VALID_POI_KINDS: readonly WorldPointOfInterest['kind'][] = [
  'landmark',
  'spawn',
  'hangar',
  'viewpoint',
];

function clampNum(raw: unknown, fallback: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, raw));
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

function sanitizeId(raw: unknown, fallback: string, maxLen = MAX_WORLD_ID_LEN): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(CONTROL_CHAR_REGEX, '')
    .trim()
    .replace(ID_INVALID_REGEX, '')
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeModelUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, MAX_MODEL_URL_LEN);
}

function sanitizeVec3(
  raw: unknown,
  fallback: Vec3,
  minX: number,
  maxX: number,
  minY = minX,
  maxY = maxX,
  minZ = minX,
  maxZ = maxX
): Vec3 {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const v = raw as Record<string, unknown>;
  return {
    x: clampNum(v.x, fallback.x, minX, maxX),
    y: clampNum(v.y, fallback.y, minY, maxY),
    z: clampNum(v.z, fallback.z, minZ, maxZ),
  };
}

function ensureUniqueId(baseId: string, used: Set<string>): string {
  if (!used.has(baseId)) {
    used.add(baseId);
    return baseId;
  }
  let n = 2;
  while (used.has(`${baseId}-${n}`)) {
    n++;
  }
  const unique = `${baseId}-${n}`;
  used.add(unique);
  return unique;
}

export function getWorldPropAssetById(id: string): WorldPropAsset | undefined {
  return WORLD_PROP_CATALOG.find((a) => a.id === id);
}

export function findHubIsland(map: Pick<WorldMapDefinition, 'islands'>): IslandDefinition {
  const hubWithRunway = map.islands.find((i) => i.biome === 'hub' && i.runway);
  if (hubWithRunway) return hubWithRunway;
  const anyWithRunway = map.islands.find((i) => i.runway);
  if (anyWithRunway) return anyWithRunway;
  return map.islands[0] ?? DEFAULT_WORLD_MAP.islands[0];
}

function cloneIslandVisual(visual: IslandVisualConfig | undefined): IslandVisualConfig | undefined {
  if (!visual) return undefined;
  if (visual.type === 'procedural') return { type: 'procedural' };
  return {
    type: 'gltf',
    modelUrl: visual.modelUrl,
    ...(visual.scale !== undefined
      ? { scale: typeof visual.scale === 'number' ? visual.scale : { ...visual.scale } }
      : {}),
    ...(visual.offset ? { offset: { ...visual.offset } } : {}),
    ...(visual.rotationDeg ? { rotationDeg: { ...visual.rotationDeg } } : {}),
    ...(visual.colliderMode ? { colliderMode: visual.colliderMode } : {}),
  };
}

export function cloneIslandDefinition(island: IslandDefinition): IslandDefinition {
  return {
    ...island,
    position: { ...island.position },
    ...(island.runway
      ? {
          runway: {
            ...island.runway,
            center: { ...island.runway.center },
          },
        }
      : {}),
    ...(island.visual ? { visual: cloneIslandVisual(island.visual) } : {}),
    ...(island.treeClearZones
      ? {
          treeClearZones: island.treeClearZones.map((z) => ({
            id: z.id,
            center: { ...z.center },
            radius: z.radius,
          })),
        }
      : {}),
  };
}

export function cloneWorldMap(map: WorldMapDefinition): WorldMapDefinition {
  return {
    version: 1,
    id: map.id,
    name: map.name,
    defaultThemeId: map.defaultThemeId,
    islands: map.islands.map(cloneIslandDefinition),
    props: map.props.map((p) => ({
      ...p,
      position: { ...p.position },
      rotationDeg: { ...p.rotationDeg },
      scale: { ...p.scale },
    })),
    ...(map.pointsOfInterest
      ? {
          pointsOfInterest: map.pointsOfInterest.map((poi) => ({
            ...poi,
            position: { ...poi.position },
          })),
        }
      : {}),
    ...(map.raceCourses
      ? {
          raceCourses: map.raceCourses.map((course) => ({
            ...course,
            checkpoints: course.checkpoints.map((cp) => ({
              ...cp,
              position: { ...cp.position },
              rotationDeg: { ...cp.rotationDeg },
            })),
          })),
        }
      : {}),
  };
}

function sanitizeRunway(raw: unknown): RunwayDefinition | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rw = raw as Record<string, unknown>;
  const center = sanitizeVec3(rw.center, { x: 0, y: 12, z: 0 }, -50000, 50000, -500, 5000);
  const elevation = clampNum(rw.elevation, center.y, -100, 5000);
  return {
    center: { x: center.x, y: elevation, z: center.z },
    length: clampNum(rw.length, 320, 60, 4000),
    width: clampNum(rw.width, 24, 8, 160),
    headingRad: clampNum(rw.headingRad, 0, -Math.PI * 2, Math.PI * 2),
    elevation,
    surface: rw.surface === 'dirt' ? 'dirt' : 'paved',
  };
}

function sanitizeIslandVisual(raw: unknown): IslandVisualConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  if (v.type === 'procedural') {
    return { type: 'procedural' };
  }
  if (v.type === 'gltf') {
    const modelUrl = sanitizeModelUrl(v.modelUrl);
    if (!modelUrl) return { type: 'procedural' };
    const gltf: GltfIslandVisual = {
      type: 'gltf',
      modelUrl,
    };
    if (typeof v.scale === 'number' && Number.isFinite(v.scale)) {
      gltf.scale = clampNum(v.scale, 1, 0.01, 200);
    } else if (v.scale && typeof v.scale === 'object') {
      gltf.scale = sanitizeVec3(v.scale, { x: 1, y: 1, z: 1 }, 0.01, 200);
    }
    if (v.offset && typeof v.offset === 'object') {
      gltf.offset = sanitizeVec3(v.offset, { x: 0, y: 0, z: 0 }, -5000, 5000);
    }
    if (v.rotationDeg && typeof v.rotationDeg === 'object') {
      gltf.rotationDeg = sanitizeVec3(v.rotationDeg, { x: 0, y: 0, z: 0 }, -360, 360);
    }
    if (VALID_COLLIDER_MODES.includes(v.colliderMode as WorldColliderMode)) {
      gltf.colliderMode = v.colliderMode as WorldColliderMode;
    }
    return gltf;
  }
  return undefined;
}

export function sanitizeIslandDefinition(
  raw: unknown,
  index = 0
): IslandDefinition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = sanitizeId(r.id, `island-${index + 1}`);
  const name = sanitizeText(r.name, `Island ${index + 1}`, MAX_WORLD_NAME_LEN);
  const biome = VALID_BIOMES.includes(r.biome as IslandBiome)
    ? (r.biome as IslandBiome)
    : 'hub';
  const position = sanitizeVec3(r.position, { x: 0, y: 0, z: 0 }, -50000, 50000, -500, 5000);
  const runway = sanitizeRunway(r.runway);
  const visual = sanitizeIslandVisual(r.visual);

  const treeClearZones: TreeClearZone[] = [];
  if (Array.isArray(r.treeClearZones)) {
    const usedZoneIds = new Set<string>();
    for (let i = 0; i < Math.min(r.treeClearZones.length, MAX_TREE_CLEAR_ZONES_PER_ISLAND); i++) {
      const zr = r.treeClearZones[i];
      if (!zr || typeof zr !== 'object' || Array.isArray(zr)) continue;
      const zObj = zr as Record<string, unknown>;
      const zId = ensureUniqueId(sanitizeId(zObj.id, `clear-${i + 1}`), usedZoneIds);
      treeClearZones.push({
        id: zId,
        center: sanitizeVec3(zObj.center, position, -50000, 50000, -500, 5000),
        radius: clampNum(zObj.radius, 50, 5, 2000),
      });
    }
  }

  const island: IslandDefinition = {
    id,
    name,
    biome,
    position,
    radius: clampNum(r.radius, 300, 30, 5000),
    peakHeight: clampNum(r.peakHeight, 50, 2, 2000),
    seed: Math.round(clampNum(r.seed, 101 + index * 37, 1, 9999999)),
    color: sanitizeHex(r.color, '#38bdf8'),
    ...(runway ? { runway } : {}),
    ...(visual ? { visual } : {}),
    ...(typeof r.proceduralDetails === 'boolean'
      ? { proceduralDetails: r.proceduralDetails }
      : {}),
    ...(typeof r.treeDensity === 'number'
      ? { treeDensity: clampNum(r.treeDensity, 1, 0, 4) }
      : {}),
    ...(treeClearZones.length > 0 ? { treeClearZones } : {}),
  };
  return island;
}

export function sanitizeWorldPropPlacement(
  raw: unknown,
  index = 0
): WorldPropPlacement | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = sanitizeId(r.id, `prop-${index + 1}`);
  const assetId = sanitizeId(r.assetId, 'beacon-pylon');
  const modelUrl = sanitizeModelUrl(r.modelUrl);
  const islandId = typeof r.islandId === 'string' ? sanitizeId(r.islandId, '') : '';

  const placement: WorldPropPlacement = {
    id,
    assetId,
    ...(modelUrl ? { modelUrl } : {}),
    ...(islandId ? { islandId } : {}),
    position: sanitizeVec3(r.position, { x: 0, y: 0, z: 0 }, -50000, 50000, -500, 5000),
    rotationDeg: sanitizeVec3(r.rotationDeg, { x: 0, y: 0, z: 0 }, -360, 360),
    scale: sanitizeVec3(r.scale, { x: 1, y: 1, z: 1 }, 0.02, 200),
    ...(typeof r.collidable === 'boolean' ? { collidable: r.collidable } : {}),
    ...(VALID_COLLIDER_MODES.includes(r.colliderMode as WorldColliderMode)
      ? { colliderMode: r.colliderMode as WorldColliderMode }
      : {}),
  };
  return placement;
}

function sanitizePoi(raw: unknown, index: number): WorldPointOfInterest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const islandId = typeof r.islandId === 'string' ? sanitizeId(r.islandId, '') : '';
  return {
    id: sanitizeId(r.id, `poi-${index + 1}`),
    name: sanitizeText(r.name, `POI ${index + 1}`, MAX_WORLD_NAME_LEN),
    kind: VALID_POI_KINDS.includes(r.kind as WorldPointOfInterest['kind'])
      ? (r.kind as WorldPointOfInterest['kind'])
      : 'landmark',
    position: sanitizeVec3(r.position, { x: 0, y: 0, z: 0 }, -50000, 50000, -500, 10000),
    ...(islandId ? { islandId } : {}),
  };
}

function sanitizeRaceCourse(raw: unknown, index: number): WorldRaceCourse | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const rawCheckpoints = Array.isArray(r.checkpoints) ? r.checkpoints : [];
  const checkpoints: WorldRaceCheckpoint[] = [];
  for (let i = 0; i < Math.min(rawCheckpoints.length, MAX_WORLD_RACE_CHECKPOINTS); i++) {
    const cpRaw = rawCheckpoints[i];
    if (!cpRaw || typeof cpRaw !== 'object' || Array.isArray(cpRaw)) continue;
    const cp = cpRaw as Record<string, unknown>;
    checkpoints.push({
      id: sanitizeId(cp.id, `cp-${i + 1}`),
      position: sanitizeVec3(cp.position, { x: 0, y: 120, z: 0 }, -50000, 50000, 5, 10000),
      rotationDeg: sanitizeVec3(cp.rotationDeg, { x: 0, y: 0, z: 0 }, -360, 360),
      radius: clampNum(cp.radius, 28, 6, 200),
    });
  }
  return {
    id: sanitizeId(r.id, `course-${index + 1}`),
    name: sanitizeText(r.name, `Course ${index + 1}`, MAX_WORLD_NAME_LEN),
    laps: Math.round(clampNum(r.laps, 1, 1, 20)),
    checkpoints,
  };
}

export function sanitizeWorldMap(
  raw: unknown,
  fallback: WorldMapDefinition = DEFAULT_WORLD_MAP
): WorldMapDefinition {
  const base = cloneWorldMap(fallback);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const r = raw as Record<string, unknown>;
  const rawIslands = Array.isArray(r.islands) ? r.islands : [];
  const islands: IslandDefinition[] = [];
  const usedIslandIds = new Set<string>();
  for (let i = 0; i < Math.min(rawIslands.length, MAX_WORLD_ISLANDS); i++) {
    const island = sanitizeIslandDefinition(rawIslands[i], i);
    if (!island) continue;
    island.id = ensureUniqueId(island.id, usedIslandIds);
    islands.push(island);
  }

  const finalIslands = islands.length > 0 ? islands : base.islands;

  const rawProps = Array.isArray(r.props) ? r.props : [];
  const props: WorldPropPlacement[] = [];
  const usedPropIds = new Set<string>();
  for (let i = 0; i < Math.min(rawProps.length, MAX_WORLD_PROPS); i++) {
    const prop = sanitizeWorldPropPlacement(rawProps[i], i);
    if (!prop) continue;
    prop.id = ensureUniqueId(prop.id, usedPropIds);
    props.push(prop);
  }

  const pointsOfInterest: WorldPointOfInterest[] = [];
  if (Array.isArray(r.pointsOfInterest)) {
    for (let i = 0; i < Math.min(r.pointsOfInterest.length, MAX_WORLD_POIS); i++) {
      const poi = sanitizePoi(r.pointsOfInterest[i], i);
      if (poi) pointsOfInterest.push(poi);
    }
  }

  const raceCourses: WorldRaceCourse[] = [];
  if (Array.isArray(r.raceCourses)) {
    for (let i = 0; i < Math.min(r.raceCourses.length, MAX_WORLD_RACE_COURSES); i++) {
      const course = sanitizeRaceCourse(r.raceCourses[i], i);
      if (course) raceCourses.push(course);
    }
  }

  return {
    version: 1,
    id: sanitizeId(r.id, base.id),
    name: sanitizeText(r.name, base.name, MAX_WORLD_NAME_LEN),
    defaultThemeId: sanitizeId(r.defaultThemeId, base.defaultThemeId),
    islands: finalIslands,
    props,
    pointsOfInterest,
    raceCourses,
  };
}

export function serializeWorldMap(map: WorldMapDefinition, pretty = true): string {
  const clean = sanitizeWorldMap(map);
  return pretty ? JSON.stringify(clean, null, 2) : JSON.stringify(clean);
}

export function parseWorldMapJson(raw: unknown): WorldMapDefinition | null {
  if (typeof raw !== 'string') return null;
  if (raw.length === 0 || raw.length > MAX_WORLD_MAP_JSON_LENGTH) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!Array.isArray((parsed as Record<string, unknown>).islands)) return null;
    return sanitizeWorldMap(parsed);
  } catch {
    return null;
  }
}

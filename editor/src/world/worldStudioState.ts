import {
  DEFAULT_WORLD_MAP,
  cloneWorldMap,
  getWorldPropAssetById,
  sanitizeWorldMap,
  serializeWorldMap,
  type IslandDefinition,
  type RunwayDefinition,
  type TreeClearZone,
  type Vec3,
  type WorldMapDefinition,
  type WorldPropPlacement,
} from '@sky/shared';

export type WorldSelection =
  | { kind: 'island'; islandId: string }
  | { kind: 'runway'; islandId: string }
  | { kind: 'clearZone'; islandId: string; zoneId: string }
  | { kind: 'prop'; propId: string }
  | null;

export type GizmoMode = 'translate' | 'rotate' | 'scale';

export interface WorldHistoryState {
  past: WorldMapDefinition[];
  present: WorldMapDefinition;
  future: WorldMapDefinition[];
}

export const MAX_WORLD_HISTORY = 50;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function createWorldHistory(
  initial: WorldMapDefinition = DEFAULT_WORLD_MAP
): WorldHistoryState {
  return {
    past: [],
    present: cloneWorldMap(initial),
    future: [],
  };
}

export function pushWorldHistory(
  state: WorldHistoryState,
  next: WorldMapDefinition
): WorldHistoryState {
  const clean = sanitizeWorldMap(next, state.present);
  if (serializeWorldMap(clean, false) === serializeWorldMap(state.present, false)) {
    return state;
  }
  const past = [...state.past, cloneWorldMap(state.present)];
  if (past.length > MAX_WORLD_HISTORY) {
    past.splice(0, past.length - MAX_WORLD_HISTORY);
  }
  return {
    past,
    present: clean,
    future: [],
  };
}

export function replaceWorldPresent(
  state: WorldHistoryState,
  liveNext: WorldMapDefinition
): WorldHistoryState {
  return {
    past: state.past,
    present: cloneWorldMap(liveNext),
    future: state.future,
  };
}

export function commitGestureHistory(
  state: WorldHistoryState,
  gestureStartMap: WorldMapDefinition,
  finalMap: WorldMapDefinition
): WorldHistoryState {
  const startClean = sanitizeWorldMap(gestureStartMap, state.present);
  const finalClean = sanitizeWorldMap(finalMap, state.present);
  if (serializeWorldMap(startClean, false) === serializeWorldMap(finalClean, false)) {
    return {
      past: state.past,
      present: finalClean,
      future: state.future,
    };
  }
  const past = [...state.past, startClean];
  if (past.length > MAX_WORLD_HISTORY) {
    past.splice(0, past.length - MAX_WORLD_HISTORY);
  }
  return {
    past,
    present: finalClean,
    future: [],
  };
}

export function undoWorldHistory(state: WorldHistoryState): WorldHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: cloneWorldMap(previous),
    future: [cloneWorldMap(state.present), ...state.future].slice(0, MAX_WORLD_HISTORY),
  };
}

export function redoWorldHistory(state: WorldHistoryState): WorldHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, cloneWorldMap(state.present)].slice(-MAX_WORLD_HISTORY),
    present: cloneWorldMap(next),
    future: state.future.slice(1),
  };
}

export function translateIslandInMap(
  map: WorldMapDefinition,
  islandId: string,
  newPos: Vec3,
  moveAttachedChildren = true
): WorldMapDefinition {
  const next = cloneWorldMap(map);
  const island = next.islands.find((i) => i.id === islandId);
  if (!island) return next;

  const dx = round2(newPos.x - island.position.x);
  const dy = round2(newPos.y - island.position.y);
  const dz = round2(newPos.z - island.position.z);

  island.position = {
    x: round2(newPos.x),
    y: round2(newPos.y),
    z: round2(newPos.z),
  };

  if (moveAttachedChildren) {
    if (island.runway) {
      const nextElev = round2(island.runway.elevation + dy);
      island.runway.center = {
        x: round2(island.runway.center.x + dx),
        y: nextElev,
        z: round2(island.runway.center.z + dz),
      };
      island.runway.elevation = nextElev;
    }
    if (island.treeClearZones) {
      for (const zone of island.treeClearZones) {
        zone.center = {
          x: round2(zone.center.x + dx),
          y: round2(zone.center.y + dy),
          z: round2(zone.center.z + dz),
        };
      }
    }
    for (const prop of next.props) {
      if (prop.islandId === islandId) {
        prop.position = {
          x: round2(prop.position.x + dx),
          y: round2(prop.position.y + dy),
          z: round2(prop.position.z + dz),
        };
      }
    }
  }

  return next;
}

export function createDefaultProceduralIsland(
  existingCount: number,
  focusXZ: { x: number; z: number }
): IslandDefinition {
  const n = existingCount + 1;
  return {
    id: `island-${n}`,
    name: `New Island ${n}`,
    biome: 'atoll',
    position: { x: round2(focusXZ.x), y: 0, z: round2(focusXZ.z) },
    radius: 260,
    peakHeight: 42,
    seed: 500 + n * 73,
    color: '#34d399',
    visual: { type: 'procedural' },
    proceduralDetails: true,
  };
}

export function createDefaultGltfIsland(
  existingCount: number,
  focusXZ: { x: number; z: number },
  modelUrl = '/world/models/hangar-arch.glb'
): IslandDefinition {
  const n = existingCount + 1;
  return {
    id: `glb-island-${n}`,
    name: `GLB Island ${n}`,
    biome: 'hub',
    position: { x: round2(focusXZ.x), y: 0, z: round2(focusXZ.z) },
    radius: 220,
    peakHeight: 40,
    seed: 700 + n * 31,
    color: '#a78bfa',
    visual: {
      type: 'gltf',
      modelUrl,
      scale: 1,
      offset: { x: 0, y: 0, z: 0 },
      rotationDeg: { x: 0, y: 0, z: 0 },
      colliderMode: 'named_collider',
    },
    proceduralDetails: false,
  };
}

export function createDefaultRunwayForIsland(
  island: IslandDefinition,
  groundY: number
): RunwayDefinition {
  const elevation = round2(Math.max(2, groundY));
  return {
    center: {
      x: round2(island.position.x),
      y: elevation,
      z: round2(island.position.z),
    },
    length: Math.min(360, Math.max(180, Math.round(island.radius * 0.9))),
    width: 24,
    headingRad: 0,
    elevation,
    surface: 'paved',
  };
}

export function createTreeClearZoneForIsland(
  island: IslandDefinition,
  centerXZ?: { x: number; z: number },
  groundY = island.position.y + 12
): TreeClearZone {
  const existing = island.treeClearZones?.length ?? 0;
  const cx = centerXZ ? centerXZ.x : island.position.x;
  const cz = centerXZ ? centerXZ.z : island.position.z;
  return {
    id: `clear-${existing + 1}`,
    center: {
      x: round2(cx),
      y: round2(groundY),
      z: round2(cz),
    },
    radius: Math.round(Math.min(90, Math.max(30, island.radius * 0.22))),
  };
}

export function createPropPlacement(
  assetId: string,
  position: Vec3,
  existingCount: number,
  options?: { modelUrl?: string; islandId?: string }
): WorldPropPlacement {
  const asset = getWorldPropAssetById(assetId);
  const scale = asset ? { ...asset.defaultScale } : { x: 1, y: 1, z: 1 };
  return {
    id: `${assetId}-${existingCount + 1}`,
    assetId,
    ...(options?.modelUrl ? { modelUrl: options.modelUrl } : {}),
    ...(options?.islandId ? { islandId: options.islandId } : {}),
    position: {
      x: round2(position.x),
      y: round2(position.y),
      z: round2(position.z),
    },
    rotationDeg: { x: 0, y: 0, z: 0 },
    scale,
    collidable: asset?.collidable ?? true,
    colliderMode: asset?.colliderMode ?? 'named_collider',
  };
}

export function sampleProceduralWorldGroundY(
  islands: IslandDefinition[],
  worldX: number,
  worldZ: number,
  sampleHeightFn: (def: IslandDefinition, lx: number, lz: number) => number
): { y: number; islandId?: string } {
  let bestY = -Infinity;
  let matchedIslandId: string | undefined;

  for (const island of islands) {
    if (island.visual?.type === 'gltf') continue;
    const lx = worldX - island.position.x;
    const lz = worldZ - island.position.z;
    const dist = Math.hypot(lx, lz);
    if (dist > island.radius * 1.2) continue;
    const y = sampleHeightFn(island, lx, lz) + island.position.y;
    if (y > bestY) {
      bestY = y;
      if (dist <= island.radius * 1.05) {
        matchedIslandId = island.id;
      }
    }
  }

  if (!Number.isFinite(bestY) || bestY < 0) {
    return { y: 0, islandId: matchedIslandId };
  }
  return { y: round2(bestY), islandId: matchedIslandId };
}

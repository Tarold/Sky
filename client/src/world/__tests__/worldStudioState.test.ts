import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP, cloneWorldMap } from '@sky/shared';
import { buildIsland, sampleIslandHeight } from '../IslandBuilder';
import {
  commitGestureHistory,
  createWorldHistory,
  pushWorldHistory,
  redoWorldHistory,
  replaceWorldPresent,
  sampleProceduralWorldGroundY,
  translateIslandInMap,
  undoWorldHistory,
} from '../../../../editor/src/world/worldStudioState';

describe('World Studio state & helpers', () => {
  it('supports undo/redo and coalesces live gizmo gestures into one undo step', () => {
    let h = createWorldHistory(DEFAULT_WORLD_MAP);
    expect(h.past).toHaveLength(0);
    expect(h.future).toHaveLength(0);

    const startMap = cloneWorldMap(h.present);
    const frame1 = translateIslandInMap(startMap, 'horizon-hub', { x: 10, y: 0, z: 0 });
    const frame2 = translateIslandInMap(frame1, 'horizon-hub', { x: 25, y: 0, z: -15 });
    h = replaceWorldPresent(h, frame1);
    h = replaceWorldPresent(h, frame2);
    expect(h.past).toHaveLength(0);

    h = commitGestureHistory(h, startMap, frame2);
    expect(h.past).toHaveLength(1);
    expect(h.present.islands[0].position).toEqual({ x: 25, y: 0, z: -15 });

    h = undoWorldHistory(h);
    expect(h.present.islands[0].position).toEqual({ x: 0, y: 0, z: 0 });
    expect(h.future).toHaveLength(1);

    h = redoWorldHistory(h);
    expect(h.present.islands[0].position).toEqual({ x: 25, y: 0, z: -15 });

    const next = cloneWorldMap(h.present);
    next.name = 'Updated Archipelago';
    h = pushWorldHistory(h, next);
    expect(h.past).toHaveLength(2);
    expect(h.future).toHaveLength(0);
    expect(h.present.name).toBe('Updated Archipelago');
  });

  it('translateIslandInMap moves runway and island-parented props together when enabled', () => {
    const moved = translateIslandInMap(
      DEFAULT_WORLD_MAP,
      'horizon-hub',
      { x: 100, y: 5, z: -200 },
      true
    );
    const hub = moved.islands.find((i) => i.id === 'horizon-hub')!;
    expect(hub.position).toEqual({ x: 100, y: 5, z: -200 });
    expect(hub.runway!.center).toEqual({ x: 100, y: 17, z: -200 });
    expect(hub.runway!.elevation).toBe(17);

    const hubProp = moved.props.find((p) => p.islandId === 'horizon-hub')!;
    const origHubProp = DEFAULT_WORLD_MAP.props.find((p) => p.islandId === 'horizon-hub')!;
    expect(hubProp.position.x).toBeCloseTo(origHubProp.position.x + 100, 2);
    expect(hubProp.position.y).toBeCloseTo(origHubProp.position.y + 5, 2);
    expect(hubProp.position.z).toBeCloseTo(origHubProp.position.z - 200, 2);

    // Other islands & props untouched
    const atollProp = moved.props.find((p) => p.islandId === 'coral-atoll')!;
    const origAtollProp = DEFAULT_WORLD_MAP.props.find((p) => p.islandId === 'coral-atoll')!;
    expect(atollProp.position).toEqual(origAtollProp.position);

    // When moveAttachedChildren is false, runway & props stay put
    const detached = translateIslandInMap(
      DEFAULT_WORLD_MAP,
      'horizon-hub',
      { x: 100, y: 0, z: -200 },
      false
    );
    expect(detached.islands[0].position).toEqual({ x: 100, y: 0, z: -200 });
    expect(detached.islands[0].runway!.center).toEqual(DEFAULT_WORLD_MAP.islands[0].runway!.center);
    const detachedProp = detached.props.find((p) => p.islandId === 'horizon-hub')!;
    expect(detachedProp.position).toEqual(origHubProp.position);
  });

  it('sampleProceduralWorldGroundY snaps onto Horizon Hub terrain and returns 0 over open ocean', () => {
    const hubHit = sampleProceduralWorldGroundY(
      DEFAULT_WORLD_MAP.islands,
      0,
      0,
      sampleIslandHeight
    );
    expect(hubHit.islandId).toBe('horizon-hub');
    expect(hubHit.y).toBeCloseTo(11.88, 1);

    const oceanHit = sampleProceduralWorldGroundY(
      DEFAULT_WORLD_MAP.islands,
      -5000,
      5000,
      sampleIslandHeight
    );
    expect(oceanHit.islandId).toBeUndefined();
    expect(oceanHit.y).toBe(0);
  });

  it('moves treeClearZones with parent island and enforces treeDensity & clear-zone exclusion', () => {
    const moved = translateIslandInMap(
      DEFAULT_WORLD_MAP,
      'horizon-hub',
      { x: 100, y: 0, z: -200 },
      true
    );
    const hub = moved.islands[0];
    const origZone = DEFAULT_WORLD_MAP.islands[0].treeClearZones![0];
    expect(hub.treeClearZones![0].center.x).toBeCloseTo(origZone.center.x + 100, 2);
    expect(hub.treeClearZones![0].center.z).toBeCloseTo(origZone.center.z - 200, 2);

    const countTrees = (islandDef: typeof DEFAULT_WORLD_MAP.islands[0]) => {
      const built = buildIsland(islandDef);
      let count = 0;
      built.lod.traverse((obj) => {
        if (obj.userData.isProceduralTree) count++;
      });
      built.dispose();
      return count;
    };

    const baseIsland = { ...DEFAULT_WORLD_MAP.islands[0], treeClearZones: [] };
    expect(countTrees({ ...baseIsland, treeDensity: 0 })).toBe(0);
    const c1 = countTrees({ ...baseIsland, treeDensity: 1 });
    const c2 = countTrees({ ...baseIsland, treeDensity: 2 });
    expect(c1).toBeGreaterThan(0);
    expect(c2).toBeGreaterThan(c1);

    const cleared = countTrees({
      ...baseIsland,
      treeDensity: 2,
      treeClearZones: [{ id: 'all', center: { x: 0, y: 0, z: 0 }, radius: 1000 }],
    });
    expect(cleared).toBe(0);
  });
});

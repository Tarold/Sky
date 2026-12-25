import { create } from 'zustand';
import {
  DEFAULT_WORLD_MAP,
  cloneWorldMap,
  parseWorldMapJson,
  sanitizeWorldMap,
  serializeWorldMap,
  type WorldMapDefinition,
} from '@sky/shared';

const CUSTOM_WORLD_MAP_KEY = 'sky_custom_world_map_v1';

function loadInitialWorldMap(): {
  activeMap: WorldMapDefinition;
  isCustomMap: boolean;
} {
  try {
    const saved = localStorage.getItem(CUSTOM_WORLD_MAP_KEY);
    if (saved) {
      const parsed = parseWorldMapJson(saved);
      if (parsed) {
        return { activeMap: parsed, isCustomMap: true };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    activeMap: cloneWorldMap(DEFAULT_WORLD_MAP),
    isCustomMap: false,
  };
}

function persistCustomWorldMap(map: WorldMapDefinition): void {
  try {
    localStorage.setItem(CUSTOM_WORLD_MAP_KEY, serializeWorldMap(map, false));
  } catch {
    // ignore storage errors
  }
}

function clearCustomWorldMap(): void {
  try {
    localStorage.removeItem(CUSTOM_WORLD_MAP_KEY);
  } catch {
    // ignore storage errors
  }
}

export type ApplyWorldMapCallback = (map: WorldMapDefinition) => void;

interface WorldStoreState {
  activeMap: WorldMapDefinition;
  isCustomMap: boolean;
  applyCallback: ApplyWorldMapCallback;
  setWorldMap: (map: WorldMapDefinition) => void;
  importWorldMapJson: (rawJson: string) => { ok: boolean; error?: string };
  resetWorldMap: () => void;
  registerApplyCallback: (cb: ApplyWorldMapCallback) => void;
}

const noop: ApplyWorldMapCallback = () => {};
const initial = loadInitialWorldMap();

export const useWorldStore = create<WorldStoreState>((set, get) => ({
  activeMap: initial.activeMap,
  isCustomMap: initial.isCustomMap,
  applyCallback: noop,

  setWorldMap: (map) => {
    const clean = sanitizeWorldMap(map);
    persistCustomWorldMap(clean);
    set({ activeMap: clean, isCustomMap: true });
    get().applyCallback(clean);
  },

  importWorldMapJson: (rawJson) => {
    const parsed = parseWorldMapJson(rawJson);
    if (!parsed) {
      return { ok: false, error: 'Invalid WorldMap JSON or size exceeds limit.' };
    }
    persistCustomWorldMap(parsed);
    set({ activeMap: parsed, isCustomMap: true });
    get().applyCallback(parsed);
    return { ok: true };
  },

  resetWorldMap: () => {
    const next = cloneWorldMap(DEFAULT_WORLD_MAP);
    clearCustomWorldMap();
    set({ activeMap: next, isCustomMap: false });
    get().applyCallback(next);
  },

  registerApplyCallback: (applyCallback) => set({ applyCallback }),
}));

import { create } from 'zustand';
import {
  BUILTIN_AIRCRAFT_DESIGNS,
  DEFAULT_AIRCRAFT_DESIGN,
  sanitizeAircraftDesign,
  type AircraftDesign,
} from '@sky/shared';

const CUSTOM_DESIGNS_KEY = 'sky_custom_aircraft_v1';
const ACTIVE_AIRCRAFT_KEY = 'sky_active_aircraft_id';

function loadCustomDesigns(): AircraftDesign[] {
  try {
    const raw = localStorage.getItem(CUSTOM_DESIGNS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => sanitizeAircraftDesign(item))
      .filter((d) => !BUILTIN_AIRCRAFT_DESIGNS.some((b) => b.id === d.id))
      .map((d) => ({ ...d, builtIn: false }));
  } catch {
    return [];
  }
}

function saveCustomDesignsToStorage(designs: AircraftDesign[]): void {
  try {
    localStorage.setItem(CUSTOM_DESIGNS_KEY, JSON.stringify(designs));
  } catch {
    // ignore storage errors
  }
}

function loadActiveAircraftId(customDesigns: AircraftDesign[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_AIRCRAFT_KEY);
    if (
      saved &&
      (BUILTIN_AIRCRAFT_DESIGNS.some((d) => d.id === saved) ||
        customDesigns.some((d) => d.id === saved))
    ) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_AIRCRAFT_DESIGN.id;
}

function saveActiveAircraftId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_AIRCRAFT_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export type ApplyAircraftCallback = (
  design: AircraftDesign,
  options?: { resetToRunway?: boolean }
) => void;

interface AircraftStoreState {
  customDesigns: AircraftDesign[];
  activeAircraftId: string;
  editorOpen: boolean;
  applyCallback: ApplyAircraftCallback;
  getAllDesigns: () => AircraftDesign[];
  getActiveDesign: () => AircraftDesign;
  openEditor: () => void;
  closeEditor: () => void;
  toggleEditor: () => void;
  saveCustomDesign: (design: AircraftDesign) => void;
  deleteCustomDesign: (id: string) => void;
  applyDesign: (design: AircraftDesign, options?: { resetToRunway?: boolean }) => void;
  registerApplyCallback: (cb: ApplyAircraftCallback) => void;
}

const initialCustomDesigns = loadCustomDesigns();
const initialActiveId = loadActiveAircraftId(initialCustomDesigns);

const noop: ApplyAircraftCallback = () => {};

export const useAircraftStore = create<AircraftStoreState>((set, get) => ({
  customDesigns: initialCustomDesigns,
  activeAircraftId: initialActiveId,
  editorOpen: false,
  applyCallback: noop,

  getAllDesigns: () => [...BUILTIN_AIRCRAFT_DESIGNS, ...get().customDesigns],

  getActiveDesign: () => {
    const id = get().activeAircraftId;
    return (
      BUILTIN_AIRCRAFT_DESIGNS.find((d) => d.id === id) ??
      get().customDesigns.find((d) => d.id === id) ??
      DEFAULT_AIRCRAFT_DESIGN
    );
  },

  openEditor: () => set({ editorOpen: true }),
  closeEditor: () => set({ editorOpen: false }),
  toggleEditor: () => set((s) => ({ editorOpen: !s.editorOpen })),

  saveCustomDesign: (design) => {
    const clean: AircraftDesign = { ...sanitizeAircraftDesign(design), builtIn: false };
    set((s) => {
      const idx = s.customDesigns.findIndex((d) => d.id === clean.id);
      const next =
        idx >= 0
          ? s.customDesigns.map((d, i) => (i === idx ? clean : d))
          : [...s.customDesigns, clean];
      saveCustomDesignsToStorage(next);
      return { customDesigns: next };
    });
  },

  deleteCustomDesign: (id) => {
    const isBuiltIn = BUILTIN_AIRCRAFT_DESIGNS.some((d) => d.id === id);
    if (isBuiltIn) return;
    const state = get();
    const next = state.customDesigns.filter((d) => d.id !== id);
    saveCustomDesignsToStorage(next);
    const wasActive = state.activeAircraftId === id;
    const nextActiveId = wasActive ? DEFAULT_AIRCRAFT_DESIGN.id : state.activeAircraftId;
    if (wasActive) saveActiveAircraftId(nextActiveId);
    set({ customDesigns: next, activeAircraftId: nextActiveId });
    if (wasActive) {
      state.applyCallback(DEFAULT_AIRCRAFT_DESIGN);
    }
  },

  applyDesign: (design, options) => {
    const isBuiltIn = BUILTIN_AIRCRAFT_DESIGNS.some((d) => d.id === design.id);
    const clean = sanitizeAircraftDesign(design);
    const finalDesign: AircraftDesign = isBuiltIn
      ? BUILTIN_AIRCRAFT_DESIGNS.find((d) => d.id === design.id)!
      : { ...clean, builtIn: false };

    if (!isBuiltIn) {
      get().saveCustomDesign(finalDesign);
    }
    saveActiveAircraftId(finalDesign.id);
    set({ activeAircraftId: finalDesign.id });
    get().applyCallback(finalDesign, options);
  },

  registerApplyCallback: (applyCallback) => set({ applyCallback }),
}));

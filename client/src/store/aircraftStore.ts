import { create } from 'zustand';
import {
  BUILTIN_AIRCRAFT_DESIGNS,
  DEFAULT_AIRCRAFT_DESIGN,
  getAircraftById,
  type AircraftDesign,
} from '@sky/shared';

const ACTIVE_AIRCRAFT_KEY = 'sky_active_aircraft_id';

function loadActiveAircraftId(): string {
  try {
    const saved = localStorage.getItem(ACTIVE_AIRCRAFT_KEY);
    if (saved && BUILTIN_AIRCRAFT_DESIGNS.some((d) => d.id === saved)) {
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
  catalog: AircraftDesign[];
  activeAircraftId: string;
  applyCallback: ApplyAircraftCallback;
  getActiveDesign: () => AircraftDesign;
  selectAircraft: (id: string, options?: { resetToRunway?: boolean }) => void;
  registerApplyCallback: (cb: ApplyAircraftCallback) => void;
}

const noop: ApplyAircraftCallback = () => {};

export const useAircraftStore = create<AircraftStoreState>((set, get) => ({
  catalog: BUILTIN_AIRCRAFT_DESIGNS,
  activeAircraftId: loadActiveAircraftId(),
  applyCallback: noop,

  getActiveDesign: () => getAircraftById(get().activeAircraftId),

  selectAircraft: (id, options) => {
    const design = getAircraftById(id);
    saveActiveAircraftId(design.id);
    set({ activeAircraftId: design.id });
    get().applyCallback(design, options);
  },

  registerApplyCallback: (applyCallback) => set({ applyCallback }),
}));

import { create } from 'zustand';
import {
  ZANBANI_CONFIG,
  sampleMothershipPose,
  type MothershipDockPhase,
  type Vec3,
} from '@sky/shared';

export interface MothershipApproachTelemetry {
  active: boolean;
  distanceM: number;
  closingSpeedMs: number;
  aligned: boolean;
  tooFast: boolean;
}

export interface MothershipActions {
  launchFromMothership: () => void;
  spawnAtMothershipHub: () => void;
  spawnAtMothershipApproach: () => void;
}

const INITIAL_POSE = sampleMothershipPose(0);

interface MothershipStoreState {
  dockPhase: MothershipDockPhase;
  dockedSlot: number;
  mothershipWorldPos: Vec3;
  mothershipHeadingDeg: number;
  approach: MothershipApproachTelemetry;
  actions: MothershipActions;
  setDockState: (dockPhase: MothershipDockPhase, dockedSlot: number) => void;
  setMothershipTelemetry: (
    dockPhase: MothershipDockPhase,
    dockedSlot: number,
    worldPos: Vec3,
    headingDeg: number,
    approach: MothershipApproachTelemetry
  ) => void;
  registerActions: (actions: MothershipActions) => void;
}

const noop = () => {};

export const useMothershipStore = create<MothershipStoreState>((set) => ({
  dockPhase: 'flying',
  dockedSlot: -1,
  mothershipWorldPos: { ...INITIAL_POSE.position },
  mothershipHeadingDeg: INITIAL_POSE.headingDeg,
  approach: {
    active: false,
    distanceM: Math.hypot(
      INITIAL_POSE.position.x - ZANBANI_CONFIG.orbitCenter.x,
      INITIAL_POSE.position.z - ZANBANI_CONFIG.orbitCenter.z
    ),
    closingSpeedMs: 0,
    aligned: false,
    tooFast: false,
  },
  actions: {
    launchFromMothership: noop,
    spawnAtMothershipHub: noop,
    spawnAtMothershipApproach: noop,
  },
  setDockState: (dockPhase, dockedSlot) => set({ dockPhase, dockedSlot }),
  setMothershipTelemetry: (
    dockPhase,
    dockedSlot,
    mothershipWorldPos,
    mothershipHeadingDeg,
    approach
  ) =>
    set({
      dockPhase,
      dockedSlot,
      mothershipWorldPos,
      mothershipHeadingDeg,
      approach,
    }),
  registerActions: (actions) => set({ actions }),
}));

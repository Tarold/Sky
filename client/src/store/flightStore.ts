import { create } from 'zustand';
import type { CameraMode, FlightTelemetry } from '@sky/shared';

export interface FlightActions {
  resetToRunway: () => void;
  resetToAirStart: () => void;
  toggleFbw: () => void;
  cycleCamera: () => void;
  toggleInvertPitch: () => void;
  toggleMute: () => void;
}

const DEFAULT_TELEMETRY: FlightTelemetry = {
  airspeedMs: 0,
  groundSpeedMs: 0,
  altitudeMsl: 13.5,
  altitudeAgl: 1.5,
  verticalSpeedMs: 0,
  headingDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  aoaDeg: 0,
  sideslipDeg: 0,
  throttle: 0,
  flaps: 0,
  brakes: 0,
  gLoad: 1,
  isGrounded: true,
  isStalling: false,
  isOverspeed: false,
  isCrashed: false,
  isOnWater: false,
  fbwEnabled: true,
  windSpeedMs: 0,
  windHeadingDeg: 0,
  worldPos: { x: 0, y: 13.5, z: 180 },
};

interface FlightStoreState {
  telemetry: FlightTelemetry;
  cameraMode: CameraMode;
  invertPitch: boolean;
  muted: boolean;
  showControls: boolean;
  ready: boolean;
  error: string | null;
  actions: FlightActions;
  setTelemetry: (telemetry: FlightTelemetry) => void;
  setCameraMode: (mode: CameraMode) => void;
  setInvertPitch: (invert: boolean) => void;
  setMuted: (muted: boolean) => void;
  toggleShowControls: () => void;
  setReady: (ready: boolean) => void;
  setError: (error: string | null) => void;
  registerActions: (actions: FlightActions) => void;
}

const noop = () => {};

export const useFlightStore = create<FlightStoreState>((set) => ({
  telemetry: DEFAULT_TELEMETRY,
  cameraMode: 'chase',
  invertPitch: false,
  muted: false,
  showControls: false,
  ready: false,
  error: null,
  actions: {
    resetToRunway: noop,
    resetToAirStart: noop,
    toggleFbw: noop,
    cycleCamera: noop,
    toggleInvertPitch: noop,
    toggleMute: noop,
  },
  setTelemetry: (telemetry) => set({ telemetry }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  setInvertPitch: (invertPitch) => set({ invertPitch }),
  setMuted: (muted) => set({ muted }),
  toggleShowControls: () => set((s) => ({ showControls: !s.showControls })),
  setReady: (ready) => set({ ready }),
  setError: (error) => set({ error }),
  registerActions: (actions) => set({ actions }),
}));

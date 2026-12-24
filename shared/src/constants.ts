import type { AircraftSpec, IslandDefinition } from './types';

export const GRAVITY = 9.81;
export const SEA_LEVEL_DENSITY = 1.225;
export const FIXED_TIMESTEP = 1 / 120;
export const FLOATING_ORIGIN_THRESHOLD = 2000;
export const WORLD_TIME_SCALE = 1;

/**
 * Balanced stylized bush/trainer monoplane.
 * Takeoff ~30-34 m/s (60 kts), cruise ~68 m/s (132 kts), stall ~24 m/s (47 kts).
 */
export const DEFAULT_AIRCRAFT_SPEC: AircraftSpec = {
  mass: 1100,
  wingArea: 16.2,
  wingspan: 11.0,
  aspectRatio: (11.0 * 11.0) / 16.2,
  maxThrust: 6400,
  cl0: 0.28,
  clAlpha: 4.8,
  stallAngleRad: (16 * Math.PI) / 180,
  cd0: 0.028,
  oswaldEfficiency: 0.82,
  flapClBonus: 0.45,
  flapCdBonus: 0.045,
  maxSpeedMs: 115,
  inertia: { x: 1650, y: 2650, z: 1400 },
  controlAuthority: {
    pitch: 3400,
    roll: 3400,
    yaw: 1900,
  },
  // Local frame: forward = -Z, right = +X, up = +Y
  gearSpecs: [
    {
      id: 'nose',
      localAttach: { x: 0, y: -0.52, z: -2.05 },
      restLength: 1.06,
      stiffness: 24000,
      damping: 4200,
      maxForce: 32000,
      wheelRadius: 0.24,
      steerable: true,
      braked: false,
    },
    {
      id: 'left',
      localAttach: { x: -1.35, y: -0.52, z: 0.22 },
      restLength: 0.94,
      stiffness: 34000,
      damping: 5200,
      maxForce: 40000,
      wheelRadius: 0.30,
      steerable: false,
      braked: true,
    },
    {
      id: 'right',
      localAttach: { x: 1.35, y: -0.52, z: 0.22 },
      restLength: 0.94,
      stiffness: 34000,
      damping: 5200,
      maxForce: 40000,
      wheelRadius: 0.30,
      steerable: false,
      braked: true,
    },
  ],
};

export const WORLD_ISLANDS: IslandDefinition[] = [
  {
    id: 'horizon-hub',
    name: 'Horizon Hub',
    biome: 'hub',
    position: { x: 0, y: 0, z: 0 },
    radius: 360,
    peakHeight: 54,
    seed: 101,
    color: '#38bdf8',
    runway: {
      center: { x: 0, y: 12, z: 0 },
      length: 450,
      width: 28,
      headingRad: 0, // Faces north (-Z)
      elevation: 12,
      surface: 'paved',
    },
  },
  {
    id: 'mt-caldera',
    name: 'Mt. Caldera',
    biome: 'volcano',
    position: { x: 950, y: 0, z: -1850 },
    radius: 320,
    peakHeight: 270,
    seed: 202,
    color: '#f97316',
  },
  {
    id: 'beacon-rock',
    name: 'Beacon Rock',
    biome: 'lighthouse',
    position: { x: -1450, y: 0, z: -900 },
    radius: 240,
    peakHeight: 68,
    seed: 303,
    color: '#f43f5e',
  },
  {
    id: 'coral-atoll',
    name: 'Coral Atoll',
    biome: 'atoll',
    position: { x: 1650, y: 0, z: 1350 },
    radius: 380,
    peakHeight: 26,
    seed: 404,
    color: '#2dd4bf',
    runway: {
      center: { x: 1650, y: 5, z: 1350 },
      length: 320,
      width: 22,
      headingRad: Math.PI * 0.18,
      elevation: 5,
      surface: 'dirt',
    },
  },
];

export const HUB_ISLAND = WORLD_ISLANDS[0];

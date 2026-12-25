import type { AircraftSpec, Quat, SpawnAtPayload, Vec3 } from './types';

export type MothershipDockPhase = 'flying' | 'docking' | 'docked' | 'launching';

export interface HangarConfig {
  widthM: number;
  heightM: number;
  deckY: number;
  zMin: number;
  zMax: number;
  launchExitZ: number;
  maxEntryRelSpeedMs: number;
  minHeadingDot: number;
}

export interface MothershipConfig {
  id: string;
  name: string;
  orbitCenter: Vec3;
  orbitRadiusM: number;
  speedMs: number;
  hullLengthM: number;
  hullWidthM: number;
  hullHeightM: number;
  hangar: HangarConfig;
  slotCount: number;
}

export interface MothershipPose {
  position: Vec3;
  quaternion: Quat;
  velocity: Vec3;
  forward: Vec3;
  right: Vec3;
  headingDeg: number;
  angleRad: number;
}

export interface HangarSlotDefinition {
  index: number;
  x: number;
  z: number;
  label: string;
}

export interface HangarApproachStatus {
  localPos: Vec3;
  distanceM: number;
  relativeSpeedMs: number;
  closingSpeedMs: number;
  headingAlignment: number;
  inApproachCone: boolean;
  canDockNow: boolean;
  tooFast: boolean;
  aligned: boolean;
}

export const ZANBANI_CONFIG: MothershipConfig = {
  id: 'zanbani-hub',
  name: 'Zanbani Hub',
  orbitCenter: { x: 0, y: 220, z: -200 },
  orbitRadiusM: 900,
  speedMs: 28,
  hullLengthM: 135,
  hullWidthM: 38,
  hullHeightM: 24,
  hangar: {
    widthM: 26,
    heightM: 11,
    deckY: -5.5,
    zMin: 16,
    zMax: 62,
    launchExitZ: 69,
    maxEntryRelSpeedMs: 45,
    minHeadingDot: 0.62,
  },
  slotCount: 6,
};

export const HANGAR_SLOTS: readonly HangarSlotDefinition[] = [
  { index: 0, x: -5.8, z: 24, label: 'BAY 01' },
  { index: 1, x: 5.8, z: 30, label: 'BAY 02' },
  { index: 2, x: -5.8, z: 36, label: 'BAY 03' },
  { index: 3, x: 5.8, z: 42, label: 'BAY 04' },
  { index: 4, x: -5.8, z: 48, label: 'BAY 05' },
  { index: 5, x: 5.8, z: 54, label: 'BAY 06' },
] as const;

export function sampleMothershipPose(
  worldTimeSec: number,
  config: MothershipConfig = ZANBANI_CONFIG
): MothershipPose {
  const omega = config.speedMs / config.orbitRadiusM;
  const angleRad = worldTimeSec * omega;
  const sinA = Math.sin(angleRad);
  const cosA = Math.cos(angleRad);

  const position: Vec3 = {
    x: config.orbitCenter.x + config.orbitRadiusM * sinA,
    y: config.orbitCenter.y,
    z: config.orbitCenter.z - config.orbitRadiusM * cosA,
  };

  // Tangent forward vector in right-handed Y-up (at t=0, forward = +X / East)
  const forward: Vec3 = { x: cosA, y: 0, z: sinA };
  // Right = forward × up = (-forward.z, 0, forward.x)
  const right: Vec3 = { x: -forward.z, y: 0, z: forward.x };
  const velocity: Vec3 = {
    x: forward.x * config.speedMs,
    y: 0,
    z: forward.z * config.speedMs,
  };

  // Local aircraft/ship forward is -Z, so yaw around Y maps (0,0,-1) -> forward
  const yaw = Math.atan2(-forward.x, -forward.z);
  const quaternion: Quat = {
    x: 0,
    y: Math.sin(yaw / 2),
    z: 0,
    w: Math.cos(yaw / 2),
  };

  // Heading: 0° = North (-Z), 90° = East (+X)
  const headingDeg = ((Math.atan2(forward.x, -forward.z) * 180) / Math.PI + 360) % 360;

  return {
    position,
    quaternion,
    velocity,
    forward,
    right,
    headingDeg,
    angleRad,
  };
}

/**
 * Converts a world-space point into the mothership's local frame
 * where local +X = right, +Y = up, -Z = forward, +Z = rear hangar.
 */
export function worldToMothershipLocal(worldPos: Vec3, pose: MothershipPose): Vec3 {
  const dx = worldPos.x - pose.position.x;
  const dy = worldPos.y - pose.position.y;
  const dz = worldPos.z - pose.position.z;

  const lx = dx * pose.right.x + dz * pose.right.z;
  const ly = dy;
  const lz = -(dx * pose.forward.x + dz * pose.forward.z);

  return { x: lx, y: ly, z: lz };
}

/**
 * Converts a point in the mothership's local frame (+Z = rear hangar) into world space.
 */
export function mothershipLocalToWorld(localPos: Vec3, pose: MothershipPose): Vec3 {
  return {
    x: pose.position.x + pose.right.x * localPos.x - pose.forward.x * localPos.z,
    y: pose.position.y + localPos.y,
    z: pose.position.z + pose.right.z * localPos.x - pose.forward.z * localPos.z,
  };
}

export function computeGearRestHeight(spec: AircraftSpec): number {
  const noseGear = spec.gearSpecs[0];
  return Math.abs(noseGear.localAttach.y) + noseGear.restLength + noseGear.wheelRadius - 0.12;
}

export function computeHangarSlotWorldTransform(
  slotIndex: number,
  pose: MothershipPose,
  gearRestHeight: number,
  config: MothershipConfig = ZANBANI_CONFIG
): { position: Vec3; quaternion: Quat; linearVelocity: Vec3 } {
  const wrapped = ((Math.floor(slotIndex) % config.slotCount) + config.slotCount) % config.slotCount;
  const slot = HANGAR_SLOTS[wrapped];

  const position = mothershipLocalToWorld(
    {
      x: slot.x,
      y: config.hangar.deckY + gearRestHeight,
      z: slot.z,
    },
    pose
  );

  // Parked aircraft face aft (+Z in ship local frame), looking out the open rear bay
  const aftYaw = Math.atan2(pose.forward.x, pose.forward.z);
  const quaternion: Quat = {
    x: 0,
    y: Math.sin(aftYaw / 2),
    z: 0,
    w: Math.cos(aftYaw / 2),
  };

  return {
    position,
    quaternion,
    linearVelocity: { ...pose.velocity },
  };
}

export function evaluateHangarApproach(
  playerWorldPos: Vec3,
  playerForward: Vec3,
  playerWorldVel: Vec3,
  pose: MothershipPose,
  config: MothershipConfig = ZANBANI_CONFIG
): HangarApproachStatus {
  const h = config.hangar;
  const localPos = worldToMothershipLocal(playerWorldPos, pose);
  const distanceM = Math.hypot(localPos.x, localPos.y, localPos.z - h.zMax);

  const relVx = playerWorldVel.x - pose.velocity.x;
  const relVy = playerWorldVel.y - pose.velocity.y;
  const relVz = playerWorldVel.z - pose.velocity.z;
  const relativeSpeedMs = Math.hypot(relVx, relVy, relVz);
  const closingSpeedMs = relVx * pose.forward.x + relVz * pose.forward.z;

  const fLen = Math.hypot(playerForward.x, playerForward.y, playerForward.z);
  const pfx = fLen > 1e-5 ? playerForward.x / fLen : 0;
  const pfy = fLen > 1e-5 ? playerForward.y / fLen : 0;
  const pfz = fLen > 1e-5 ? playerForward.z / fLen : -1;
  const headingAlignment = pfx * pose.forward.x + pfy * pose.forward.y + pfz * pose.forward.z;

  const aligned = headingAlignment >= h.minHeadingDot;
  const tooFast = relativeSpeedMs > h.maxEntryRelSpeedMs;

  const inApproachCone =
    localPos.z >= h.zMin &&
    localPos.z <= h.zMax + 340 &&
    Math.abs(localPos.x) <= 65 &&
    Math.abs(localPos.y) <= 40 &&
    headingAlignment > 0.25;

  const canDockNow =
    localPos.z >= h.zMin + 2 &&
    localPos.z <= h.zMax - 2 &&
    Math.abs(localPos.x) <= h.widthM * 0.5 - 1.5 &&
    localPos.y >= h.deckY - 0.5 &&
    localPos.y <= h.deckY + h.heightM - 0.8 &&
    aligned &&
    !tooFast;

  return {
    localPos,
    distanceM,
    relativeSpeedMs,
    closingSpeedMs,
    headingAlignment,
    inApproachCone,
    canDockNow,
    tooFast,
    aligned,
  };
}

export function computeMothershipApproachSpawn(
  pose: MothershipPose,
  targetNickname?: string,
  config: MothershipConfig = ZANBANI_CONFIG
): SpawnAtPayload {
  const position = mothershipLocalToWorld(
    {
      x: 0,
      y: 1.5,
      z: config.hangar.zMax + 220,
    },
    pose
  );
  const approachSpeed = config.speedMs + 16; // 44 m/s -> 16 m/s closing speed

  return {
    position,
    quaternion: { ...pose.quaternion },
    linearVelocity: {
      x: pose.forward.x * approachSpeed,
      y: 0,
      z: pose.forward.z * approachSpeed,
    },
    throttle: 0.55,
    reason: 'mothership_approach',
    ...(targetNickname ? { targetNickname } : {}),
  };
}

export function computeMothershipLaunchSpawn(
  pose: MothershipPose,
  config: MothershipConfig = ZANBANI_CONFIG
): SpawnAtPayload {
  const position = mothershipLocalToWorld(
    {
      x: 0,
      y: -2.2,
      z: config.hangar.launchExitZ,
    },
    pose
  );

  const aftYaw = Math.atan2(pose.forward.x, pose.forward.z);
  const quaternion: Quat = {
    x: 0,
    y: Math.sin(aftYaw / 2),
    z: 0,
    w: Math.cos(aftYaw / 2),
  };

  return {
    position,
    quaternion,
    linearVelocity: {
      x: -pose.forward.x * 62,
      y: -2.0,
      z: -pose.forward.z * 62,
    },
    throttle: 0.78,
    reason: 'mothership_launch',
  };
}

import { AOI_RADIUS_METERS, DEFAULT_AIRCRAFT_SPEC, HUB_ISLAND, WORLD_ISLANDS } from './constants';
import type { Quat, SpawnAtPayload, Vec3 } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rotateVecByQuat(q: Quat, v: Vec3): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

export function isWithinAoi(a: Vec3, b: Vec3, radiusMeters: number = AOI_RADIUS_METERS): boolean {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz <= radiusMeters * radiusMeters;
}

export function findNearestIslandName(pos: Vec3): string {
  let nearestName = 'Ocean';
  let nearestDistSq = Infinity;
  for (const island of WORLD_ISLANDS) {
    const dx = island.position.x - pos.x;
    const dz = island.position.z - pos.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < nearestDistSq) {
      nearestDistSq = dSq;
      nearestName = island.name;
    }
  }
  return nearestName;
}

export function computeHubSpawnSlot(slotIndex: number): { position: Vec3; quaternion: Quat } {
  const rw = HUB_ISLAND.runway!;
  const noseGear = DEFAULT_AIRCRAFT_SPEC.gearSpecs[0];
  const gearRestHeight = Math.abs(noseGear.localAttach.y) + noseGear.restLength + noseGear.wheelRadius;
  const startWorldY = rw.elevation + gearRestHeight - 0.12;
  const baseZ = rw.center.z + rw.length * 0.4;

  const lateral = ((slotIndex % 3) - 1) * 7;
  const longitudinal = Math.floor(slotIndex / 3) * 18;

  return {
    position: {
      x: rw.center.x + lateral,
      y: startWorldY,
      z: baseZ - longitudinal,
    },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
  };
}

export function computeJoinFriendSpawn(
  friendPos: Vec3,
  friendQuat: Quat,
  friendVel: Vec3,
  friendGrounded: boolean,
  targetNickname: string
): SpawnAtPayload {
  const rawFwd = rotateVecByQuat(friendQuat, { x: 0, y: 0, z: -1 });
  const horizLen = Math.hypot(rawFwd.x, rawFwd.z);
  const fwdX = horizLen > 1e-4 ? rawFwd.x / horizLen : 0;
  const fwdZ = horizLen > 1e-4 ? rawFwd.z / horizLen : -1;

  // Level-wings quaternion facing horizontal forward direction (local -Z)
  const yaw = Math.atan2(-fwdX, -fwdZ);
  const quaternion: Quat = {
    x: 0,
    y: Math.sin(yaw / 2),
    z: 0,
    w: Math.cos(yaw / 2),
  };

  // Right vector = fwd × up = (-fwdZ, 0, fwdX)
  const rightX = -fwdZ;
  const rightZ = fwdX;

  if (!friendGrounded && friendPos.y > 40) {
    const speed = clamp(Math.hypot(friendVel.x, friendVel.z), 55, 85);
    return {
      position: {
        x: friendPos.x - fwdX * 45 + rightX * 35,
        y: Math.max(45, friendPos.y + 8),
        z: friendPos.z - fwdZ * 45 + rightZ * 35,
      },
      quaternion,
      linearVelocity: {
        x: fwdX * speed,
        y: 0,
        z: fwdZ * speed,
      },
      throttle: 0.72,
      reason: 'join_friend',
      targetNickname,
    };
  }

  return {
    position: {
      x: friendPos.x - fwdX * 320 + rightX * 40,
      y: Math.max(130, friendPos.y + 115),
      z: friendPos.z - fwdZ * 320 + rightZ * 40,
    },
    quaternion,
    linearVelocity: {
      x: fwdX * 60,
      y: 0,
      z: fwdZ * 60,
    },
    throttle: 0.72,
    reason: 'join_friend',
    targetNickname,
  };
}

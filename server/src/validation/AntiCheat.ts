import {
  AIRCRAFT_LIVERY_COLORS,
  MAX_ALLOWED_ALTITUDE_M,
  MAX_ALLOWED_ANGULAR_SPEED_RAD,
  MAX_ALLOWED_SPEED_MS,
  MAX_CHAT_LENGTH,
  MAX_NICKNAME_LENGTH,
  MIN_ALLOWED_ALTITUDE_M,
  parseAircraftDesignJson,
  serializeAircraftDesign,
} from '@sky/shared';

export interface AircraftSnapshot {
  x: number;
  y: number;
  z: number;
  seq: number;
  serverTime: number;
}

export interface SanitizedTransform {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  avx: number;
  avy: number;
  avz: number;
  throttle: number;
  aileron: number;
  elevator: number;
  rudder: number;
  flaps: number;
  propRpm: number;
  isGrounded: boolean;
  isCrashed: boolean;
  seq: number;
}

export type TransformValidationResult =
  | { ok: true; data: SanitizedTransform; clamped: boolean; usedTeleport: boolean }
  | { ok: false; reason: string };

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampVectorMagnitude(
  x: number,
  y: number,
  z: number,
  maxMag: number
): { x: number; y: number; z: number; clamped: boolean } {
  const mag = Math.hypot(x, y, z);
  if (mag <= maxMag || mag < 1e-8) {
    return { x, y, z, clamped: false };
  }
  const scale = maxMag / mag;
  return { x: x * scale, y: y * scale, z: z * scale, clamped: true };
}

export function sanitizeNickname(raw: unknown, fallbackId: string): string {
  const fallback = `Pilot-${fallbackId.slice(0, 4).toUpperCase()}`;
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, MAX_NICKNAME_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeColor(raw: unknown, slotIndex: number): string {
  if (typeof raw === 'string' && HEX_COLOR_REGEX.test(raw.trim())) {
    return raw.trim().toLowerCase();
  }
  const idx = Math.abs(Math.floor(slotIndex)) % AIRCRAFT_LIVERY_COLORS.length;
  return AIRCRAFT_LIVERY_COLORS[idx];
}

export function sanitizeChatText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(CONTROL_CHAR_REGEX, '').trim().slice(0, MAX_CHAT_LENGTH);
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeAircraftDesignJson(raw: unknown): string {
  const parsed = parseAircraftDesignJson(raw);
  if (!parsed) return '';
  return serializeAircraftDesign(parsed);
}

const REQUIRED_NUMERIC_FIELDS = [
  'x',
  'y',
  'z',
  'qx',
  'qy',
  'qz',
  'qw',
  'vx',
  'vy',
  'vz',
  'avx',
  'avy',
  'avz',
  'throttle',
  'aileron',
  'elevator',
  'rudder',
  'flaps',
  'propRpm',
  'seq',
] as const;

export function validateTransformUpdate(
  prev: AircraftSnapshot | null,
  payload: unknown,
  nowMs: number,
  allowTeleport: boolean
): TransformValidationResult {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: 'payload_not_object' };
  }

  const p = payload as Record<string, unknown>;
  for (const field of REQUIRED_NUMERIC_FIELDS) {
    if (typeof p[field] !== 'number' || !Number.isFinite(p[field])) {
      return { ok: false, reason: `invalid_${field}` };
    }
  }

  const seq = Math.max(0, Math.floor(p.seq as number));
  if (prev && seq <= prev.seq && !allowTeleport) {
    return { ok: false, reason: 'stale_seq' };
  }

  let clamped = false;
  let usedTeleport = false;

  let x = p.x as number;
  let y = p.y as number;
  let z = p.z as number;

  if (y < MIN_ALLOWED_ALTITUDE_M || y > MAX_ALLOWED_ALTITUDE_M) {
    y = clamp(y, MIN_ALLOWED_ALTITUDE_M, MAX_ALLOWED_ALTITUDE_M);
    clamped = true;
  }

  // Teleport / speed-hack guard
  if (prev && !allowTeleport) {
    const dt = Math.max(0.02, (nowMs - prev.serverTime) / 1000);
    const maxDist = Math.max(85, dt * MAX_ALLOWED_SPEED_MS * 1.45);
    const dx = x - prev.x;
    const dy = y - prev.y;
    const dz = z - prev.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist) {
      const s = maxDist / dist;
      x = prev.x + dx * s;
      y = clamp(prev.y + dy * s, MIN_ALLOWED_ALTITUDE_M, MAX_ALLOWED_ALTITUDE_M);
      z = prev.z + dz * s;
      clamped = true;
    }
  } else if (prev && allowTeleport) {
    const dist = Math.hypot(x - prev.x, y - prev.y, z - prev.z);
    if (dist > 85) {
      usedTeleport = true;
    }
  }

  // Normalize quaternion
  let qx = p.qx as number;
  let qy = p.qy as number;
  let qz = p.qz as number;
  let qw = p.qw as number;
  const qLen = Math.hypot(qx, qy, qz, qw);
  if (qLen < 1e-6) {
    qx = 0;
    qy = 0;
    qz = 0;
    qw = 1;
    clamped = true;
  } else {
    qx /= qLen;
    qy /= qLen;
    qz /= qLen;
    qw /= qLen;
  }

  const linVel = clampVectorMagnitude(
    p.vx as number,
    p.vy as number,
    p.vz as number,
    MAX_ALLOWED_SPEED_MS
  );
  if (linVel.clamped) clamped = true;

  const angVel = clampVectorMagnitude(
    p.avx as number,
    p.avy as number,
    p.avz as number,
    MAX_ALLOWED_ANGULAR_SPEED_RAD
  );
  if (angVel.clamped) clamped = true;

  return {
    ok: true,
    clamped,
    usedTeleport,
    data: {
      x,
      y,
      z,
      qx,
      qy,
      qz,
      qw,
      vx: linVel.x,
      vy: linVel.y,
      vz: linVel.z,
      avx: angVel.x,
      avy: angVel.y,
      avz: angVel.z,
      throttle: clamp(p.throttle as number, 0, 1),
      aileron: clamp(p.aileron as number, -1, 1),
      elevator: clamp(p.elevator as number, -1, 1),
      rudder: clamp(p.rudder as number, -1, 1),
      flaps: clamp(p.flaps as number, 0, 1),
      propRpm: clamp(p.propRpm as number, 0, 4500),
      isGrounded: Boolean(p.isGrounded),
      isCrashed: Boolean(p.isCrashed),
      seq,
    },
  };
}
